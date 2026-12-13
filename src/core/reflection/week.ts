// "The week" of the Wrap-Up (plan §6.5): time, tasks, accuracy, streak, biggest gains and losses, all from the log.
// A week = the 7 study days ending on the Wrap-Up day.

import type { Card as FsrsCard } from "ts-fsrs";
import { addDays, studyDayEnd, studyDayStart } from "../clock";
import { fsrsMastery, replayLog, type ReplaySnapshot } from "../fsrs/model";
import { PASS_SCORE } from "../fsrs/rating";
import type { DeviceLogEvent, LogEvent } from "../model/log";
import type { SessionPlanItem } from "../model/session";
import { isLesson } from "../model/task";
import type { SharedSettings } from "../model/settings";
import type { AtomicStat } from "../model/stat";
import { dayRecords, streak } from "../session/calendar";

type AnyEvent = LogEvent | DeviceLogEvent;

export interface StatChange {
  id: string;
  text: string;
  before: number;
  after: number;
}

export interface WeekSummary {
  from: string;
  to: string;
  ms: number;
  /** Answered, skipped and timed-out tasks. */
  tasks: number;
  /** Tasks that can be right or wrong (no lessons). */
  attempted: number;
  correct: number;
  /** correct / attempted, null without any. */
  accuracy: number | null;
  dailysDone: number;
  streak: number;
  bestStreak: number;
  gains: StatChange[];
  losses: StatChange[];
}

export const WEEK_DAYS = 7;
/** Smaller mastery changes aren't worth a line. */
const MIN_CHANGE = 0.01;

export function weekRange(day: string): { from: string; to: string } {
  return { from: addDays(day, -(WEEK_DAYS - 1)), to: day };
}

/** Time, tasks and accuracy of the study days from..to. A task's day is its session's planned day. */
export function weekActivity(events: readonly AnyEvent[], from: string, to: string): Pick<WeekSummary, "ms" | "tasks" | "attempted" | "correct" | "accuracy"> {
  const plans = new Map<string, { day: string; items: Map<string, SessionPlanItem> }>();
  for (const e of events) if (e.ev === "session_start") plans.set(e.session, { day: e.plan.day, items: new Map(e.plan.items.map((it) => [it.task, it])) });
  let ms = 0;
  let tasks = 0;
  let attempted = 0;
  let correct = 0;
  for (const e of events) {
    if (e.ev !== "answer" && e.ev !== "skip" && e.ev !== "timeout") continue;
    const p = plans.get(e.session);
    if (!p || p.day < from || p.day > to) continue;
    ms += e.ms;
    tasks++;
    if (e.ev === "answer" && isLesson(p.items.get(e.task)?.type)) continue;
    attempted++;
    if (e.ev === "answer" && e.score >= PASS_SCORE) correct++;
  }
  return { ms, tasks, attempted, correct, accuracy: attempted ? correct / attempted : null };
}

/** Mastery change per stat between two moments, biggest first. Stats that are gone or archived don't count. */
export function statChanges(stats: readonly AtomicStat[], before: (id: string) => number, after: (id: string) => number, limit = 5): { gains: StatChange[]; losses: StatChange[] } {
  const all = stats
    .filter((s) => s.status !== "orphaned" && s.status !== "archived")
    .map((s) => ({ id: s.id, text: s.text, before: before(s.id), after: after(s.id) }))
    .filter((c) => Math.abs(c.after - c.before) >= MIN_CHANGE);
  const delta = (c: StatChange) => c.after - c.before;
  const order = (a: StatChange, b: StatChange) => Math.abs(delta(b)) - Math.abs(delta(a)) || (a.id < b.id ? -1 : 1);
  return { gains: all.filter((c) => delta(c) > 0).sort(order).slice(0, limit), losses: all.filter((c) => delta(c) < 0).sort(order).slice(0, limit) };
}

export interface WeekInput {
  day: string;
  now: Date;
  events: readonly AnyEvent[];
  stats: readonly AtomicStat[];
  shared: Pick<SharedSettings, "dayStart" | "retention">;
  /** Replay of the whole log (the "after" side). */
  snapshot: ReplaySnapshot;
  seeds: ReadonlyMap<string, FsrsCard>;
}

export function weekSummary(input: WeekInput): WeekSummary {
  const { day, now, events, stats, shared, snapshot, seeds } = input;
  const { from, to } = weekRange(day);
  const start = studyDayStart(from, shared.dayStart);
  const tiers = new Map(stats.map((s) => [s.id, s.tier]));
  const opts = { tierOf: (id: string) => tiers.get(id), retention: shared.retention };
  const head = replayLog(events.filter((e) => new Date(e.t) < start), { seeds });
  const mb = fsrsMastery(head, { ...opts, now: start });
  // A Wrap-Up opened days later still shows its own week.
  const end = studyDayEnd(day, shared.dayStart);
  const late = now > end;
  const ma = fsrsMastery(late ? replayLog(events.filter((e) => new Date(e.t) < end), { seeds }) : snapshot, { ...opts, now: late ? end : now });
  const records = dayRecords(events);
  const s = streak(records, day);
  let dailysDone = 0;
  for (const r of records.values()) if (r.dailyFinished && r.day >= from && r.day <= to) dailysDone++;
  return {
    from,
    to,
    ...weekActivity(events, from, to),
    dailysDone,
    streak: s.current,
    bestStreak: s.best,
    ...statChanges(stats, (id) => mb.get(id)?.mastery ?? 0, (id) => ma.get(id)?.mastery ?? 0),
  };
}
