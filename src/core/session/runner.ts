// Session runner (plan §6.6) as a pure state machine over a SessionPlan. Every action returns the new state plus the
// log events to append (LogWriter.append each of them, in order, right away): that is the crash-safe progress, and
// resumeSession() rebuilds the state from exactly those events.
//
// - Per task: the TaskTimer (timer.ts). Toast at ≤ 5 s, +30 s once (extend event), time out = timeout event (the
//   stat gets Again and becomes a Repeatly candidate), skip button = skip event, submit = answer event with ratings
//   from fsrs/rating.ts rateTask, flag button = flag_task event with the session (plan §4.3: the task is never planned
//   again; no rating, because a bad task says nothing about the stat).
// - Subject budgets (PlanSubject.budgetSeconds) are fixed: a task only starts if its estSeconds still fit into what
//   is left of its subject; tasks that don't fit are "unreached" (no event, not counted against you) and the runner
//   moves on — to a shorter task of the same subject or to the next subject.
// - pause()/resume(): while paused, tick() does nothing (app backgrounded).
// - After the last task session_end {completed: true} is emitted automatically; abort() ends with completed false.

import { rateTask } from "../fsrs/rating";
import type { DeviceLogEvent, FlagTaskEvent, LogEvent, LogEventInput, Rating } from "../model/log";
import type { SessionPlan, SessionPlanItem } from "../model/session";
import * as T from "./timer";

/** "flag": closed by the flag button, without a rating. */
export type ItemStatus = "answer" | "skip" | "timeout" | "flag" | "unreached";

export type FlagReason = NonNullable<FlagTaskEvent["reason"]>;

export interface ItemOutcome {
  status: ItemStatus;
  /** Time spent on the task (0 for unreached). */
  ms: number;
  extended: boolean;
  score?: number;
  ratings?: Record<string, Rating>;
}

export interface RunnerState {
  session: string;
  plan: SessionPlan;
  /** Per plan item; null = not done yet. */
  outcomes: (ItemOutcome | null)[];
  /** Index of the running item; null once everything is done. */
  cursor: number | null;
  timer: T.TaskTimer | null;
  paused: boolean;
  /** Segment (subject) id → ms used by finished tasks. */
  usedMs: Record<string, number>;
  /** null while running. */
  ended: "completed" | "aborted" | null;
  /** Rebuilt from the log by resumeSession. */
  resumed: boolean;
}

export interface Step {
  state: RunnerState;
  /** To append to the log, in order. */
  events: LogEventInput[];
}

const segOf = (it: SessionPlanItem) => it.subject ?? "";

/** Budget of a segment in ms; Infinity when the plan has no subject rows (e.g. a hand-made Repeatly). */
export function segmentBudgetMs(plan: SessionPlan, segment: string): number {
  const s = plan.subjects?.find((x) => x.id === segment);
  return s ? s.budgetSeconds * 1000 : Infinity;
}

/** Time left in a segment, counting the running task's elapsed time. */
export function segmentRemainingMs(state: RunnerState, segment: string): number {
  const running = state.cursor !== null && state.timer && segOf(state.plan.items[state.cursor]!) === segment ? state.timer.elapsedMs : 0;
  return Math.max(0, segmentBudgetMs(state.plan, segment) - (state.usedMs[segment] ?? 0) - running);
}

/** Moves to the first open item that still fits its subject budget; items that don't fit become unreached. */
function advanceCursor(state: RunnerState, extendedTasks: ReadonlySet<number> = new Set()): RunnerState {
  const outcomes = [...state.outcomes];
  for (let i = 0; i < outcomes.length; i++) {
    if (outcomes[i]) continue;
    const item = state.plan.items[i]!;
    const seg = segOf(item);
    const left = segmentBudgetMs(state.plan, seg) - (state.usedMs[seg] ?? 0);
    if (item.estSeconds * 1000 <= left) {
      const timer = T.createTaskTimer(item.estSeconds, { extended: extendedTasks.has(i) });
      return { ...state, outcomes, cursor: i, timer };
    }
    outcomes[i] = { status: "unreached", ms: 0, extended: false };
  }
  return { ...state, outcomes, cursor: null, timer: null };
}

function initial(plan: SessionPlan, session: string): RunnerState {
  return { session, plan, outcomes: plan.items.map(() => null), cursor: null, timer: null, paused: false, usedMs: {}, ended: null, resumed: false };
}

export function totalMs(state: RunnerState): number {
  return state.outcomes.reduce((a, o) => a + (o?.ms ?? 0), 0);
}

function finishIfDone(state: RunnerState, events: LogEventInput[]): Step {
  if (state.cursor === null && !state.ended) {
    events.push({ ev: "session_end", session: state.session, completed: true, ms: totalMs(state) });
    return { state: { ...state, ended: "completed" }, events };
  }
  return { state, events };
}

/** Starts a session: session_start with the full plan, first task running. */
export function startSession(plan: SessionPlan, session = plan.id ?? `${plan.kind}-${plan.day}`): Step {
  const fullPlan = { ...plan, id: session };
  const state = advanceCursor(initial(fullPlan, session));
  return finishIfDone(state, [{ ev: "session_start", session, plan: fullPlan }]);
}

/** Records the running task's outcome and moves on. */
function close(state: RunnerState, outcome: ItemOutcome): RunnerState {
  const i = state.cursor!;
  const seg = segOf(state.plan.items[i]!);
  const outcomes = [...state.outcomes];
  outcomes[i] = outcome;
  return advanceCursor({ ...state, outcomes, usedMs: { ...state.usedMs, [seg]: (state.usedMs[seg] ?? 0) + outcome.ms } });
}

const idle = (state: RunnerState) => state.ended !== null || state.cursor === null || !state.timer;

/** Lets time pass for the running task (no-op while paused). Running out of time = timeout. */
export function tick(state: RunnerState, deltaMs: number): Step {
  if (idle(state) || state.paused) return { state, events: [] };
  const timer = T.advance(state.timer!, deltaMs);
  if (timer.ended !== "timeout") return { state: { ...state, timer }, events: [] };
  const item = state.plan.items[state.cursor!]!;
  const events: LogEventInput[] = [{ ev: "timeout", session: state.session, task: item.task, statIds: [...item.statIds], ms: timer.elapsedMs }];
  return finishIfDone(close(state, { status: "timeout", ms: timer.elapsedMs, extended: timer.extended }), events);
}

/**
 * Passes over running tasks the device can't show (e.g. resumed from a synced log before the other device's task
 * bank arrived, or a task dropped as invalid): they become unreached without an event, so no stat is rated Again
 * for a task nobody saw.
 */
export function passUnavailable(state: RunnerState, has: (taskId: string) => boolean): Step {
  let s = state;
  while (!idle(s) && !has(s.plan.items[s.cursor!]!.task)) s = close(s, { status: "unreached", ms: 0, extended: false });
  return s === state ? { state, events: [] } : finishIfDone(s, []);
}

/** Tap on the toast: +30 s, once per task, only while the toast phase is on. */
export function extend(state: RunnerState): Step {
  if (idle(state) || !T.canTopUp(state.timer!)) return { state, events: [] };
  const timer = T.topUp(state.timer!);
  const item = state.plan.items[state.cursor!]!;
  return { state: { ...state, timer }, events: [{ ev: "extend", session: state.session, task: item.task, seconds: timer.topUpMs / 1000 }] };
}

/** Swipe on the toast (not logged). */
export function dismissToast(state: RunnerState): Step {
  if (idle(state)) return { state, events: [] };
  return { state: { ...state, timer: T.dismissToast(state.timer!) }, events: [] };
}

/** Skip button. */
export function skip(state: RunnerState): Step {
  if (idle(state)) return { state, events: [] };
  const item = state.plan.items[state.cursor!]!;
  const ms = state.timer!.elapsedMs;
  const events: LogEventInput[] = [{ ev: "skip", session: state.session, task: item.task, statIds: [...item.statIds], ms }];
  return finishIfDone(close(state, { status: "skip", ms, extended: state.timer!.extended }), events);
}

/**
 * Flag button on the running task (plan §4.3): flaggedTasks keeps it out of every later plan, and the stat level
 * that lacks a task then gets a new one at the next generation. The item closes without a rating, so it is no
 * Again and no Repeatly candidate.
 */
export function flag(state: RunnerState, reason: FlagReason): Step {
  if (idle(state)) return { state, events: [] };
  const item = state.plan.items[state.cursor!]!;
  const ms = state.timer!.elapsedMs;
  const events: LogEventInput[] = [{ ev: "flag_task", task: item.task, reason, session: state.session, ms }];
  return finishIfDone(close(state, { status: "flag", ms, extended: state.timer!.extended }), events);
}

export interface SubmitInput {
  /** 0–1 (tasks/grade.ts gradeTask). */
  score: number;
  /** Flashcards / self-rated: the button pressed. */
  button?: Rating;
  /** gradeTask's `parts`. */
  partScores?: Readonly<Record<string, number>>;
  /** Ratings computed elsewhere; default rateTask with the item's type, level and estSeconds. */
  ratings?: Record<string, Rating>;
  /** calc: category of the first mistake (goes into the answer event). */
  mistake?: string;
}

/** The task was submitted. */
export function submit(state: RunnerState, input: SubmitInput): Step {
  if (idle(state)) return { state, events: [] };
  const item = state.plan.items[state.cursor!]!;
  const timer = state.timer!;
  const ms = timer.elapsedMs;
  const ratings =
    input.ratings ??
    rateTask({
      type: item.type ?? "short",
      statIds: item.statIds,
      outcome: { score: input.score, ms, limitMs: item.estSeconds * 1000, extended: timer.extended, level: item.level },
      button: input.button,
      partScores: input.partScores,
    });
  const events: LogEventInput[] = [
    { ev: "answer", session: state.session, task: item.task, ratings, score: input.score, ms, extended: timer.extended, ...(input.mistake ? { mistake: input.mistake } : {}) },
  ];
  return finishIfDone(close(state, { status: "answer", ms, extended: timer.extended, score: input.score, ratings }), events);
}

/** App backgrounded: the timer stops. */
export function pause(state: RunnerState): RunnerState {
  return state.paused || state.ended ? state : { ...state, paused: true };
}

export function resume(state: RunnerState): RunnerState {
  return state.paused ? { ...state, paused: false } : state;
}

/** Leaves the session before the end (session_end completed false). It can be resumed later the same day. */
export function abort(state: RunnerState): Step {
  if (state.ended) return { state, events: [] };
  return {
    state: { ...state, ended: "aborted", timer: null },
    events: [{ ev: "session_end", session: state.session, completed: false, ms: totalMs(state) }],
  };
}

/** What the screen needs about the running task. */
export function current(state: RunnerState) {
  if (idle(state)) return null;
  const t = state.timer!;
  return {
    index: state.cursor!,
    item: state.plan.items[state.cursor!]!,
    secondsLeft: T.secondsLeft(t),
    phase: T.phase(t),
    toast: T.isToastVisible(t),
    canExtend: T.canTopUp(t),
    extended: t.extended,
  };
}

// ---- resume ---------------------------------------------------------------------------------------------------

type AnyEvent = LogEvent | DeviceLogEvent;

export interface ResumeOptions {
  /** Resume this session; default the newest started session without an end. */
  session?: string;
  /** Only sessions planned for this study day. */
  day?: string;
  /** Also rebuild sessions that were aborted (session_end completed false). */
  includeAborted?: boolean;
}

/** Sessions that were started and never completed (newest first). */
export function unfinishedSessions(events: readonly AnyEvent[], o: Omit<ResumeOptions, "session"> = {}): SessionPlan[] {
  const starts = new Map<string, SessionPlan>();
  const ends = new Map<string, boolean>();
  for (const e of events) {
    if (e.ev === "session_start") starts.set(e.session, { ...e.plan, id: e.session });
    else if (e.ev === "session_end") ends.set(e.session, (ends.get(e.session) ?? false) || e.completed);
  }
  return [...starts.values()]
    .filter((p) => (o.day === undefined || p.day === o.day) && (ends.has(p.id!) ? !ends.get(p.id!) && !!o.includeAborted : true))
    .reverse();
}

/**
 * Rebuilds a runner from the log (crash, app killed, or aborted earlier with includeAborted). The task that was
 * running restarts with a fresh timer (keeping its +30 s if it was used). Returns null when nothing is open; when
 * every task was already done, the returned step carries the missing session_end.
 */
export function resumeSession(events: readonly AnyEvent[], o: ResumeOptions = {}): Step | null {
  const plan = o.session
    ? unfinishedSessions(events, { ...o, includeAborted: true }).find((p) => p.id === o.session)
    : unfinishedSessions(events, o)[0];
  if (!plan) return null;
  const session = plan.id!;
  let state = advanceCursor(initial(plan, session));
  const extended = new Set<number>();
  const indexOf = (task: string) => state.outcomes.findIndex((x, i) => !x && plan.items[i]!.task === task);
  for (const e of events) {
    if (!("session" in e) || e.session !== session) continue;
    if (e.ev === "extend") {
      const i = indexOf(e.task);
      if (i >= 0) extended.add(i);
      continue;
    }
    if (e.ev !== "answer" && e.ev !== "skip" && e.ev !== "timeout" && e.ev !== "flag_task") continue;
    const i = indexOf(e.task);
    if (i < 0) continue;
    const outcome: ItemOutcome =
      e.ev === "answer"
        ? { status: "answer", ms: e.ms, extended: e.extended, score: e.score, ratings: e.ratings }
        : e.ev === "flag_task"
          ? { status: "flag", ms: e.ms ?? 0, extended: extended.has(i) }
          : { status: e.ev, ms: e.ms, extended: extended.has(i) };
    state = close({ ...state, cursor: i }, outcome);
  }
  state = { ...advanceCursor(state, extended), resumed: true };
  return finishIfDone(state, []);
}
