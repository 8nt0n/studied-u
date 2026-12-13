// Results screen (plan §6.6) and the timeline rows of the Session screen, derived from the runner state.

import { FINAL_WRONG_CAP } from "../calc/grade";
import { AGAIN, PASS_SCORE } from "../fsrs/rating";
import { fsrsMastery, replayLog, type MasteryOptions, type ReplayOptions } from "../fsrs/model";
import type { DeviceLogEvent, LogEvent } from "../model/log";
import { isLesson } from "../model/task";
import type { RunnerState } from "./runner";
import { segmentBudgetMs } from "./runner";

export interface StatChange {
  id: string;
  /** Mastery 0–1 before and after the session. */
  before: number;
  after: number;
  delta: number;
}

export interface SessionTotals {
  /** Time spent on tasks. */
  ms: number;
  planned: number;
  answered: number;
  skipped: number;
  timedOut: number;
  /** Not reached because the subject time ran out (not counted against you). */
  unreached: number;
  /** Closed with the flag button (a bad task: not counted against you). */
  flagged: number;
  /** Answers with score ≥ 0.6. */
  correct: number;
  /** correct / (answered + skipped + timed out), explain lessons left out; null when nothing was attempted. */
  accuracy: number | null;
  /** Mean score of the answered tasks; null without answers. */
  meanScore: number | null;
}

/** Data for the Repeatly offer (Phase 4 builds the session from it). */
export interface RepeatlyOffer {
  /** The skipped / timed-out tasks and the calculations with a wrong result (plan §15.6), with their stats. */
  tasks: { task: string; statIds: string[]; reason: "skip" | "timeout" | "wrong" }[];
  statIds: string[];
  fromSession: string;
}

export interface SessionResults {
  session: string;
  stats: StatChange[];
  /**
   * Stats that went up / down (|delta| ≥ 0.005), biggest change first. Stats in `again` are never in these: a first
   * Again can still lift a never-practised stat from 0, which is no success to show.
   */
  up: StatChange[];
  down: StatChange[];
  /** "Needs another look": stats of skipped / timed-out tasks or rated Again in an answer, by id. */
  again: StatChange[];
  totals: SessionTotals;
  repeatly: RepeatlyOffer | null;
}

export function sessionTotals(state: RunnerState): SessionTotals {
  const t: SessionTotals = { ms: 0, planned: state.plan.items.length, answered: 0, skipped: 0, timedOut: 0, unreached: 0, flagged: 0, correct: 0, accuracy: null, meanScore: null };
  let scoreSum = 0;
  /** Ungraded lessons (explain, podcast) count as answered but not into accuracy / mean score. */
  let lessons = 0;
  state.outcomes.forEach((o, i) => {
    if (!o) return;
    t.ms += o.ms;
    if (o.status === "answer") {
      t.answered++;
      if (isLesson(state.plan.items[i]?.type)) {
        lessons++;
        return;
      }
      scoreSum += o.score ?? 0;
      if ((o.score ?? 0) >= PASS_SCORE) t.correct++;
    } else if (o.status === "skip") t.skipped++;
    else if (o.status === "timeout") t.timedOut++;
    else if (o.status === "flag") t.flagged++;
    else t.unreached++;
  });
  const attempted = t.answered - lessons + t.skipped + t.timedOut;
  t.accuracy = attempted ? t.correct / attempted : null;
  t.meanScore = t.answered - lessons ? scoreSum / (t.answered - lessons) : null;
  return t;
}

export function repeatlyOffer(state: RunnerState): RepeatlyOffer | null {
  const tasks: RepeatlyOffer["tasks"] = [];
  state.outcomes.forEach((o, i) => {
    const it = state.plan.items[i]!;
    if (o?.status === "skip" || o?.status === "timeout") tasks.push({ task: it.task, statIds: [...it.statIds], reason: o.status });
    // A calculation with a wrong result comes back with other numbers (a variant, core/session/extras.ts).
    else if (o?.status === "answer" && it.type === "calc" && (o.score ?? 1) <= FINAL_WRONG_CAP) tasks.push({ task: it.task, statIds: [...it.statIds], reason: "wrong" });
  });
  if (!tasks.length) return null;
  return { tasks, statIds: [...new Set(tasks.flatMap((t) => t.statIds))], fromSession: state.session };
}

/**
 * Results of a session. `before` / `after` = mastery 0–1 of a stat before the session started and now
 * (masteryAroundSession does that from the log).
 */
export function sessionResults(state: RunnerState, before: (id: string) => number, after: (id: string) => number): SessionResults {
  const ids = new Set<string>();
  state.outcomes.forEach((o, i) => {
    // A flagged task says nothing about its stats.
    if (o && o.status !== "unreached" && o.status !== "flag") for (const id of state.plan.items[i]!.statIds) ids.add(id);
  });
  const stats = [...ids].sort().map((id) => {
    const b = before(id);
    const a = after(id);
    return { id, before: b, after: a, delta: a - b };
  });
  const failed = new Set<string>();
  state.outcomes.forEach((o, i) => {
    if (!o) return;
    for (const id of state.plan.items[i]!.statIds) {
      if (o.status === "skip" || o.status === "timeout" || (o.status === "answer" && o.ratings?.[id] === AGAIN)) failed.add(id);
    }
  });
  const again = stats.filter((s) => failed.has(s.id));
  const rest = stats.filter((s) => !failed.has(s.id));
  const up = rest.filter((s) => s.delta >= 0.005).sort((x, y) => y.delta - x.delta);
  const down = rest.filter((s) => s.delta <= -0.005).sort((x, y) => x.delta - y.delta);
  return { session: state.session, stats, up, down, again, totals: sessionTotals(state), repeatly: repeatlyOffer(state) };
}

/**
 * Mastery before and after a session from the merged log: the replay up to the session's session_start vs. the full
 * replay, both evaluated at `opts.now`'s respective moment (session start / now). Unpractised = 0.
 */
export function masteryAroundSession(
  events: readonly (LogEvent | DeviceLogEvent)[],
  session: string,
  opts: MasteryOptions & Pick<ReplayOptions, "seeds" | "scheduler">,
): { before: (id: string) => number; after: (id: string) => number } {
  const startIdx = events.findIndex((e) => e.ev === "session_start" && e.session === session);
  const head = startIdx < 0 ? events : events.slice(0, startIdx);
  const startAt = startIdx < 0 ? opts.now : new Date(events[startIdx]!.t);
  const snapBefore = replayLog(head, { seeds: opts.seeds, scheduler: opts.scheduler });
  const snapAfter = replayLog(events, { seeds: opts.seeds, scheduler: opts.scheduler, from: snapBefore });
  const mb = fsrsMastery(snapBefore, { ...opts, now: startAt });
  const ma = fsrsMastery(snapAfter, opts);
  return { before: (id) => mb.get(id)?.mastery ?? 0, after: (id) => ma.get(id)?.mastery ?? 0 };
}

// ---- timeline (Session screen, vm/session.ts TimelineSubjectVM) ------------------------------------------------

export type RowState = "done" | "active" | "pending";

/** Structurally the same as TimelineSubjectVM / TimelineTopicVM in src/ui/vm/session.ts. */
export interface TimelineRow {
  id: string;
  name: string;
  budgetSeconds: number;
  remainingSeconds: number;
  state: RowState;
}
export interface TimelineSubjectRow extends TimelineRow {
  topics: TimelineRow[];
}

/** Timeline rows of the plan with the runner's progress (time left = budget − time used, never below 0). */
export function timelineRows(state: RunnerState): TimelineSubjectRow[] {
  const { plan } = state;
  const running = state.cursor;
  const runningMs = running !== null && state.timer ? state.timer.elapsedMs : 0;
  const subjects = plan.subjects ?? [];
  return subjects.map((seg) => {
    const idx = plan.items.map((it, i) => (it.subject === seg.id ? i : -1)).filter((i) => i >= 0);
    const usedOf = (is: number[]) => is.reduce((a, i) => a + (state.outcomes[i]?.ms ?? 0) + (i === running ? runningMs : 0), 0);
    const stateOf = (is: number[]): RowState =>
      running !== null && is.includes(running) ? "active" : is.length && is.every((i) => state.outcomes[i]) ? "done" : "pending";
    const topics = seg.topics.map((t) => {
      const ti = idx.filter((i) => plan.items[i]!.topic === t.id);
      const st = stateOf(ti);
      return { id: t.id, name: t.name, budgetSeconds: t.budgetSeconds, remainingSeconds: st === "done" ? 0 : Math.max(0, Math.round(t.budgetSeconds - usedOf(ti) / 1000)), state: st };
    });
    let st = stateOf(idx);
    // A subject whose turn has passed (a later subject runs or the session is over) is done, even with unreached tasks.
    if (st === "pending" && idx.length && (running === null ? state.ended !== null : idx.every((i) => i < running))) st = "done";
    const budget = segmentBudgetMs(plan, seg.id) / 1000;
    return {
      id: seg.id,
      name: seg.name,
      budgetSeconds: seg.budgetSeconds,
      remainingSeconds: st === "done" ? 0 : Math.max(0, Math.round(budget - usedOf(idx) / 1000)),
      state: st,
      topics,
    };
  });
}
