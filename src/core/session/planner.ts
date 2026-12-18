// Daily planner (plan §6.1). Pure and deterministic: the same study day, learning states, task bank, settings and log
// give the same plan on every device (stats and tasks are sorted by id, the task choice uses a random() seeded with
// the day and subject, R is taken at a fixed moment = the study day's start, not "now").
//
//  1. Per subject: due core stats, most faded (lowest R) first, plus at most `newStatsPerDay` new core stats;
//     selectTasks (tasks/select.ts) turns them into task picks.
//  2. Subjects with at least one pick are ranked by urgency = Σ(1 − R) over the due core stats (+ a little per new
//     stat). Subjects that were not in the last 3 Dailys get a boost. The top `subjectsPerDaily` are taken.
//  3. If a Wrap-Up focus is set, 25 % of the time goes to its stats first (interface only, Wrap-Up comes later).
//  4. The rest is split into fixed subject budgets (half equal, half by urgency). Each budget keeps 30 s free for one
//     +30 s; picks are added in priority order while they fit. What doesn't fit waits (overflow / backlog).

import { studyDayStart } from "../clock";
import { masteryAt, retrievabilityAt, type ReplaySnapshot } from "../fsrs/model";
import type { DeviceLogEvent, LogEvent } from "../model/log";
import type { PlanSubject, SessionPlan, SessionPlanItem } from "../model/session";
import type { SharedSettings } from "../model/settings";
import type { AtomicStat, StatTier } from "../model/stat";
import type { Task } from "../model/task";
import { selectTasks, type DueStat, type GenerateRequest, type TaskPick } from "../tasks/select";
import { State } from "ts-fsrs";
import { byId, seededRandom } from "./random";
import { isCalcStat } from "../calc/kinds";

/** Room left in every subject budget for one +30 s. */
export const EXTEND_RESERVE_SECONDS = 30;
/** Share of the Daily for the Wrap-Up focus. */
export const FOCUS_SHARE = 0.25;
/** How many past Dailys count as "recent" for the subject boost. */
export const RECENT_DAILYS = 3;
/** Added to the score of a subject that was not in the recent Dailys (the score is also doubled). */
export const RECENCY_BOOST = 0.5;
/** Urgency per new core stat waiting (so subjects with only new stats still come up). */
export const NEW_STAT_WEIGHT = 0.1;
/** Segment id of the Wrap-Up focus in SessionPlan.subjects / items. */
export const FOCUS_SEGMENT = "focus";
/** Topic id suffix for stats without a topic. */
export const NO_TOPIC = "_none";

/** A stat as the planner sees it, evaluated at the planning moment (see planStats). */
export interface PlanStat {
  id: string;
  subject: string;
  topic?: string | null;
  tier: StatTier;
  /** Retrievability at the planning moment; null = never practised (new). */
  r: number | null;
  /** 0–1, for the task level (tasks/select.ts levelFor). */
  mastery: number;
  /** R ≤ the tier's desired retention. */
  due: boolean;
  /** Sort key for new stats (creation order); ties and absence fall back to the id. */
  order?: string;
  /** Practised by calculating (core/calc/kinds.ts isCalcStat). */
  calc?: boolean;
}

export type DailySettings = Pick<SharedSettings, "dailyMinutes" | "subjectsPerDaily" | "newStatsPerDay" | "taskLevels" | "taskRepeatDays"> &
  Partial<Pick<SharedSettings, "dayStart">>;

/** The focus the last Wrap-Up set (plan §6.5); Wrap-Up itself comes in Phase 6. */
export interface DailyFocus {
  label: string;
  statIds: readonly string[];
}

export interface DailyInput {
  /** Study day (YYYY-MM-DD). */
  day: string;
  /** Default `dailySessionId(day)`. */
  sessionId?: string;
  stats: readonly PlanStat[];
  /** Subject names (unknown subjects show their id). */
  subjects?: readonly { id: string; name: string }[];
  /** Task bank per subject id. */
  tasks: Readonly<Record<string, readonly Task[]>>;
  settings: DailySettings;
  /** Subjects of the previous Dailys, newest first (recentDailySubjects). */
  recentSubjects?: readonly (readonly string[])[];
  /** Task id → last shown (ms), tasks/bank.ts lastShown. */
  lastShown?: ReadonlyMap<string, number>;
  flagged?: { has(id: string): boolean };
  focus?: DailyFocus | null;
  /** Display name of a topic id; default: the last part of its path. */
  topicName?: (topicId: string) => string;
  /** Moment the plan is made for; default the study day's start (keeps it the same all day and on all devices). */
  at?: Date;
}

export interface SubjectScore {
  subject: string;
  /** Σ(1 − R) over the due core stats. */
  urgency: number;
  due: number;
  /** New core stats waiting (all of them, not only today's). */
  fresh: number;
  /** Not in the recent Dailys. */
  boosted: boolean;
  score: number;
  /** Has at least one usable task. */
  eligible: boolean;
  chosen: boolean;
}

export interface DailyPlan {
  plan: SessionPlan;
  /** Stats without a task at their level: queue generate_tasks (TaskService.queueGenerate). */
  generate: (GenerateRequest & { subject: string })[];
  /** Due core stats of the chosen subjects that didn't fit (they wait a day). */
  overflow: string[];
  /** All due core stats (every subject) that are not in the plan: the Settings backlog counter. */
  backlog: number;
  /** New stats planned today. */
  newStats: string[];
  scores: SubjectScore[];
}

export function dailySessionId(day: string, run = 1): string {
  return run <= 1 ? `daily-${day}` : `daily-${day}-${run}`;
}

const sortTasks = (tasks: readonly Task[]) => [...tasks].sort(byId);

/** Display name of a topic id (last part of its path; "Ohne Thema" for none). */
export function defaultTopicNameOf(topicId: string): string {
  return defaultTopicName(topicId);
}

function defaultTopicName(topicId: string): string {
  if (topicId.endsWith(NO_TOPIC)) return "Ohne Thema";
  const path = topicId.split("/").slice(2).join("/");
  const parts = path.split(" › ");
  return parts[parts.length - 1] || topicId;
}

function byFaded(a: PlanStat, b: PlanStat): number {
  return (a.r ?? 0) - (b.r ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function byOrder(a: PlanStat, b: PlanStat): number {
  const ao = a.order ?? a.id;
  const bo = b.order ?? b.id;
  return ao < bo ? -1 : ao > bo ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

const toDue = (s: PlanStat): DueStat => ({ id: s.id, mastery: s.mastery, topic: s.topic ?? null, calc: s.calc === true });

/** Takes picks in order while they fit into `capacity` seconds; returns the rest separately. */
function fit(picks: readonly TaskPick[], capacitySeconds: number): { taken: TaskPick[]; left: TaskPick[] } {
  let free = capacitySeconds;
  const taken: TaskPick[] = [];
  const left: TaskPick[] = [];
  for (const p of picks) {
    if (p.task.estSeconds <= free) {
      taken.push(p);
      free -= p.task.estSeconds;
    } else left.push(p);
  }
  return { taken, left };
}

/**
 * Moves the first calc task that fits to the front: a calculation takes minutes, and taken in due order it would be
 * crowded out by the short questions before it (the math part of a Daily would never calculate).
 */
function calcFirst(picks: readonly TaskPick[], capacitySeconds: number): TaskPick[] {
  const i = picks.findIndex((p) => p.task.type === "calc" && p.task.estSeconds <= capacitySeconds);
  return i <= 0 ? [...picks] : [picks[i], ...picks.slice(0, i), ...picks.slice(i + 1)];
}

const capacity = (budget: number) => (budget > EXTEND_RESERVE_SECONDS * 2 ? budget - EXTEND_RESERVE_SECONDS : budget);

/** Splits `total` seconds by weights into whole seconds that add up to `total` (remainder to the first). */
function split(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const parts = weights.map((w) => Math.floor(sum > 0 ? (total * w) / sum : total / weights.length));
  if (parts.length) parts[0] += total - parts.reduce((a, b) => a + b, 0);
  return parts;
}

export function planDaily(input: DailyInput): DailyPlan {
  const { day, settings } = input;
  const sessionId = input.sessionId ?? dailySessionId(day);
  const at = input.at ?? studyDayStart(day, settings.dayStart ?? "04:00");
  const topicName = input.topicName ?? defaultTopicName;
  const names = new Map((input.subjects ?? []).map((s) => [s.id, s.name]));
  const statById = new Map(input.stats.map((s) => [s.id, s]));
  const focusIds = new Set(input.focus?.statIds.filter((id) => statById.has(id)) ?? []);
  const recent = new Set((input.recentSubjects ?? []).slice(0, RECENT_DAILYS).flat());
  const selectOpts = { now: at, levels: settings.taskLevels, repeatDays: settings.taskRepeatDays, lastShown: input.lastShown, flagged: input.flagged, boostExam: true };
  const generate: DailyPlan["generate"] = [];

  // 1. Candidates and picks per subject.
  const core = [...input.stats].filter((s) => s.tier === "core").sort(byId);
  const bySubject = new Map<string, PlanStat[]>();
  for (const s of core) bySubject.set(s.subject, [...(bySubject.get(s.subject) ?? []), s]);
  const allDue = core.filter((s) => s.due && s.r !== null);

  interface Cand {
    subject: string;
    due: PlanStat[];
    fresh: PlanStat[];
    picks: TaskPick[];
    score: SubjectScore;
  }
  const cands: Cand[] = [];
  for (const subject of [...bySubject.keys()].sort()) {
    const stats = bySubject.get(subject)!.filter((s) => !focusIds.has(s.id));
    const due = stats.filter((s) => s.due && s.r !== null).sort(byFaded);
    const freshAll = stats.filter((s) => s.r === null).sort(byOrder);
    const fresh = freshAll.slice(0, Math.max(0, settings.newStatsPerDay));
    const sel = selectTasks([...due, ...fresh].map(toDue), sortTasks(input.tasks[subject] ?? []), {
      ...selectOpts,
      random: seededRandom(`${day}|${subject}`),
    });
    for (const g of sel.generate) generate.push({ ...g, subject });
    const urgency = due.reduce((a, s) => a + (1 - (s.r ?? 0)), 0);
    const base = urgency + NEW_STAT_WEIGHT * fresh.length;
    const boosted = !recent.has(subject);
    cands.push({
      subject,
      due,
      fresh,
      picks: sel.picks,
      score: {
        subject,
        urgency,
        due: due.length,
        fresh: freshAll.length,
        boosted,
        score: boosted ? base * 2 + RECENCY_BOOST : base,
        eligible: sel.picks.length > 0 && base > 0,
        chosen: false,
      },
    });
  }

  // 2. Choose subjects.
  const chosen = cands
    .filter((c) => c.score.eligible)
    .sort((a, b) => b.score.score - a.score.score || (a.subject < b.subject ? -1 : 1))
    .slice(0, Math.max(1, settings.subjectsPerDaily));
  for (const c of chosen) c.score.chosen = true;

  const total = Math.round(settings.dailyMinutes * 60);
  const segments: { seg: PlanSubject; items: SessionPlanItem[] }[] = [];

  const toItems = (segment: string, picks: readonly TaskPick[]): SessionPlanItem[] =>
    picks.map((p) => {
      const first = statById.get(p.statIds[0]);
      const topic = first?.topic ?? `${segment}/${NO_TOPIC}`;
      return { task: p.task.id, statIds: [...p.statIds], subject: segment, topic, estSeconds: p.task.estSeconds, type: p.task.type, level: p.task.level };
    });

  // 3. Focus segment.
  let rest = total;
  if (focusIds.size) {
    const stats = [...focusIds].map((id) => statById.get(id)!).sort(byFaded);
    const tasks = sortTasks(Object.values(input.tasks).flat());
    const sel = selectTasks(stats.map(toDue), tasks, { ...selectOpts, random: seededRandom(`${day}|${FOCUS_SEGMENT}`) });
    for (const g of sel.generate) generate.push({ ...g, subject: statById.get(g.statId)!.subject });
    const budget = Math.round(total * FOCUS_SHARE);
    const { taken } = fit(calcFirst(sel.picks, capacity(budget)), capacity(budget));
    if (taken.length) {
      rest -= budget;
      segments.push({ seg: { id: FOCUS_SEGMENT, name: input.focus!.label, budgetSeconds: budget, focus: true, topics: [] }, items: toItems(FOCUS_SEGMENT, taken) });
    }
  }

  // 4. Subject budgets: half equal, half by urgency.
  const urg = chosen.map((c) => c.score.urgency);
  const urgSum = urg.reduce((a, b) => a + b, 0);
  const weights = chosen.map((_, i) => 0.5 / chosen.length + (urgSum > 0 ? (0.5 * urg[i]) / urgSum : 0.5 / chosen.length));
  const budgets = split(rest, weights);
  const overflow: string[] = [];
  const newStats: string[] = [];
  chosen.forEach((c, i) => {
    const budget = budgets[i];
    const { taken, left } = fit(calcFirst(c.picks, capacity(budget)), capacity(budget));
    const freshIds = new Set(c.fresh.map((s) => s.id));
    for (const p of taken) for (const id of p.statIds) if (freshIds.has(id)) newStats.push(id);
    for (const p of left) for (const id of p.statIds) if (!freshIds.has(id)) overflow.push(id);
    segments.push({ seg: { id: c.subject, name: names.get(c.subject) ?? c.subject, budgetSeconds: budget, topics: [] }, items: toItems(c.subject, taken) });
  });

  // Group each segment's items by topic (topics in order of their most faded stat).
  const items: SessionPlanItem[] = [];
  for (const { seg, items: segItems } of segments) {
    const order: string[] = [];
    for (const it of segItems) if (!order.includes(it.topic!)) order.push(it.topic!);
    for (const topic of order) {
      const ofTopic = segItems.filter((it) => it.topic === topic);
      items.push(...ofTopic);
      seg.topics.push({ id: topic, name: topicName(topic), budgetSeconds: ofTopic.reduce((a, it) => a + it.estSeconds, 0) });
    }
  }

  const planned = new Set(items.flatMap((it) => it.statIds));
  const backlog = allDue.filter((s) => !planned.has(s.id)).length;
  const plan: SessionPlan = { kind: "daily", day, id: sessionId, minutes: settings.dailyMinutes, items, subjects: segments.map((s) => s.seg), backlog };
  return {
    plan,
    generate,
    overflow: [...new Set(overflow)].filter((id) => !planned.has(id)),
    backlog,
    newStats,
    scores: cands.map((c) => c.score),
  };
}

// ---- inputs from the log and the memory model -------------------------------------------------------------------

/** Subjects of the Dailys before `day`, newest first, one entry per study day (its last run). */
export function recentDailySubjects(events: readonly (LogEvent | DeviceLogEvent)[], day: string, n = RECENT_DAILYS): string[][] {
  const byDay = new Map<string, SessionPlan>();
  for (const e of events) if (e.ev === "session_start" && e.plan.kind === "daily" && e.plan.day < day) byDay.set(e.plan.day, e.plan);
  return [...byDay.keys()]
    .sort()
    .reverse()
    .slice(0, n)
    .map((d) => planSubjectIds(byDay.get(d)!));
}

/** Subject ids of a plan (without the focus segment). */
export function planSubjectIds(plan: SessionPlan): string[] {
  const ids = plan.subjects ? plan.subjects.filter((s) => !s.focus).map((s) => s.id) : plan.items.map((it) => it.subject ?? "");
  return [...new Set(ids.filter((id) => id && id !== FOCUS_SEGMENT))];
}

export interface PlanStatsOptions {
  /** Planning moment (studyDayStart of the planned day). */
  at: Date;
  retention: { core: number; detail: number };
  topicOf?: (statId: string) => string | null | undefined;
  w?: readonly number[];
}

/** Active stats with a subject → PlanStats, R and mastery taken from the replay snapshot at `at`. */
export function planStats(stats: readonly AtomicStat[], snap: ReplaySnapshot, o: PlanStatsOptions): PlanStat[] {
  const out: PlanStat[] = [];
  for (const s of stats) {
    if (s.status !== "active" || !s.subject) continue;
    const mem = snap.states.get(s.id);
    const practised = !!mem && mem.card.state !== State.New;
    const r = practised ? Math.min(1, Math.max(0, retrievabilityAt(mem.card, o.at, o.w))) : null;
    out.push({
      id: s.id,
      subject: s.subject,
      topic: o.topicOf?.(s.id) ?? null,
      tier: s.tier,
      r,
      mastery: practised ? Math.min(1, Math.max(0, masteryAt(mem.card, o.at, o.w))) : 0,
      due: r !== null && r <= (s.tier === "core" ? o.retention.core : o.retention.detail),
      order: `${s.created}|${s.id}`,
      calc: isCalcStat(s),
    });
  }
  return out;
}
