// Day scores, calendar square kinds, month circle, streak and the TO-DO list (plan §7.2, §8.1, §8.2), all from the
// merged log. Days are study days (the plan's `day`, which starts at SharedSettings.dayStart, default 04:00).
//
// - Day score = share of the day's planned Daily that was done (answered, skipped or timed out; tasks not reached
//   because the subject time ran out count as done once the Daily is finished). No Daily = 0 (missed).
// - Level: 0 missed · 1 some work (< 50 %, or only other sessions) · 2 ≥ 50 % · 3 Daily finished · 4 finished plus
//   an extra session that day.
// - Month circle = mean day score of the month's past days (today excluded; days before `since` don't count).
// - Streak = consecutive days with a finished Daily, ending today (if done) or yesterday. A missed day resets it.

import { addDays, weekday } from "../clock";
import type { DeviceLogEvent, LogEvent } from "../model/log";
import type { SessionKind, SessionPlan } from "../model/session";
import { dailySessionId } from "./planner";
import { tr } from "../i18n";

type AnyEvent = LogEvent | DeviceLogEvent;

export type DayLevel = 0 | 1 | 2 | 3 | 4;

export interface DayRecord {
  day: string;
  /** Daily tasks planned: the last run's plan plus what earlier (aborted) runs did. */
  planned: number;
  /** Daily tasks answered / skipped / timed out (over all runs of the day). */
  done: number;
  dailyStarted: boolean;
  /** A Daily run of that day ended with completed = true. */
  dailyFinished: boolean;
  /** Other sessions (not the Daily) with at least one task done, or completed. */
  extraSessions: number;
  /** Keys of the Daily runs of that day, in start order: the session id, or `<id>@<device>` (see sessions()). */
  dailyRuns: string[];
  /** 0–1. */
  share: number;
  level: DayLevel;
}

interface SessionInfo {
  plan: SessionPlan;
  done: number;
  completed: boolean;
  ended: boolean;
}

/**
 * Sessions by run. A run is a session id on one device, and two devices can use the same id: a device that starts
 * the Daily before it has synced another device's run of that day names its run `daily-<day>` too. The later run
 * then gets its own key, `<id>@<device>`, so it can't replace the earlier one (a Daily finished on the phone would
 * otherwise turn into the tablet's empty run and break the streak). `plan.id` stays the real session id. Events
 * without a device (not from the merged reader) keep the old rule: one run per id.
 */
function sessions(events: readonly AnyEvent[]): Map<string, SessionInfo> {
  const out = new Map<string, SessionInfo>();
  const firstDevice = new Map<string, string>(); // session id → device of its first run
  const runKey = new Map<string, string>(); // device + session id → key of that device's run
  const deviceOf = (e: object) => (e as { device?: string }).device;
  const keyOf = (e: { session: string }) => {
    const d = deviceOf(e);
    return (d !== undefined && runKey.get(`${d}\n${e.session}`)) || e.session;
  };
  for (const e of events) {
    if (e.ev === "session_start") {
      const d = deviceOf(e);
      const first = firstDevice.get(e.session);
      const key = d !== undefined && first !== undefined && first !== d ? `${e.session}@${d}` : e.session;
      if (d !== undefined) {
        if (first === undefined) firstDevice.set(e.session, d);
        runKey.set(`${d}\n${e.session}`, key);
      }
      out.set(key, { plan: { ...e.plan, id: e.session }, done: 0, completed: false, ended: false });
    } else if (e.ev === "answer" || e.ev === "skip" || e.ev === "timeout") {
      const s = out.get(keyOf(e));
      if (s) s.done++;
    } else if (e.ev === "session_end") {
      const s = out.get(keyOf(e));
      if (s) {
        s.ended = true;
        s.completed ||= e.completed;
      }
    }
  }
  return out;
}

function levelOf(r: Pick<DayRecord, "share" | "dailyFinished" | "extraSessions" | "done">): DayLevel {
  if (r.dailyFinished) return r.extraSessions > 0 ? 4 : 3;
  if (r.share >= 0.5) return 2;
  if (r.done > 0 || r.extraSessions > 0) return 1;
  return 0;
}

/** Study day → record, for every day with a session. Days without one are missed (see dayRecord). */
export function dayRecords(events: readonly AnyEvent[]): Map<string, DayRecord> {
  const out = new Map<string, DayRecord>();
  const get = (day: string) => {
    let r = out.get(day);
    if (!r) out.set(day, (r = emptyDay(day)));
    return r;
  };
  for (const [key, s] of sessions(events)) {
    const r = get(s.plan.day);
    if (s.plan.kind === "daily") {
      r.dailyStarted = true;
      r.dailyRuns.push(key);
      r.done += s.done;
      r.dailyFinished ||= s.completed;
    } else if (s.plan.kind !== "wrapup" && (s.done > 0 || s.completed)) r.extraSessions++;
  }
  const all = sessions(events);
  for (const r of out.values()) {
    const last = r.dailyRuns.length ? all.get(r.dailyRuns[r.dailyRuns.length - 1]) : undefined;
    r.planned = last ? last.plan.items.length + (r.done - last.done) : 0;
    r.share = r.dailyFinished ? 1 : r.planned > 0 ? Math.min(1, r.done / r.planned) : 0;
    r.level = levelOf(r);
  }
  return out;
}

function emptyDay(day: string): DayRecord {
  return { day, planned: 0, done: 0, dailyStarted: false, dailyFinished: false, extraSessions: 0, dailyRuns: [], share: 0, level: 0 };
}

export function dayRecord(records: ReadonlyMap<string, DayRecord>, day: string): DayRecord {
  return records.get(day) ?? emptyDay(day);
}

/** Day score 0–1 (the share; missed = 0). */
export const dayScore = (r: DayRecord) => r.share;

/** Month circle 0–100 for "YYYY-MM": mean day score of its past days; null without past days. */
export function monthScore(records: ReadonlyMap<string, DayRecord>, month: string, today: string, since?: string): number | null {
  let sum = 0;
  let n = 0;
  for (let day = `${month}-01`; day.startsWith(month); day = addDays(day, 1)) {
    if (day >= today) break;
    if (since && day < since) continue;
    sum += dayScore(dayRecord(records, day));
    n++;
  }
  return n ? Math.round((sum / n) * 100) : null;
}

/** First study day with a session (calendar days before it are not "missed"). */
export function firstActiveDay(events: readonly AnyEvent[]): string | null {
  let first: string | null = null;
  for (const e of events) if (e.ev === "session_start" && (first === null || e.plan.day < first)) first = e.plan.day;
  return first;
}

// ---- calendar squares --------------------------------------------------------------------------------------------

/** Same strings as DayKind in src/ui/vm/common.ts. */
export type SquareKind = "missed" | "g1" | "g2" | "g3" | "g4" | "grade-open" | "today" | "exam" | "future";

export interface ExamDay {
  date: string;
  /** Notenpunkte 0–15; null = not graded yet. */
  grade: number | null;
}

const LEVEL_KINDS: SquareKind[] = ["missed", "g1", "g2", "g3", "g4"];

export function levelKind(level: DayLevel): SquareKind {
  return LEVEL_KINDS[level];
}

/** Grade → the green scale: 0–6 g1, 7–9 g2, 10–12 g3, 13–15 g4. */
export function gradeKind(grade: number): SquareKind {
  return grade >= 13 ? "g4" : grade >= 10 ? "g3" : grade >= 7 ? "g2" : "g1";
}

/** Kind of one calendar square (plan §7.2). */
export function squareKind(day: string, today: string, records: ReadonlyMap<string, DayRecord>, exams: readonly ExamDay[] = []): { kind: SquareKind; graded?: boolean } {
  const exam = exams.filter((e) => e.date === day);
  // Today is blue until its Daily is finished, then it takes its green like a past day (Home's mini calendar
  // shows the finished Daily at once).
  if (day === today) {
    const rec = records.get(day);
    return rec?.dailyFinished ? { kind: levelKind(rec.level) } : { kind: "today" };
  }
  if (day > today) return { kind: exam.length ? "exam" : "future" };
  if (exam.length) {
    const graded = exam.filter((e) => e.grade !== null);
    if (graded.length < exam.length) return { kind: "grade-open" };
    const mean = graded.reduce((a, e) => a + e.grade!, 0) / graded.length;
    return { kind: gradeKind(mean), graded: true };
  }
  return { kind: levelKind(dayRecord(records, day).level) };
}

// ---- streak ------------------------------------------------------------------------------------------------------

export interface Streak {
  /** Consecutive finished Dailys up to today (or yesterday while today's is still open). */
  current: number;
  best: number;
  todayDone: boolean;
}

export function streak(records: ReadonlyMap<string, DayRecord>, today: string): Streak {
  const done = (d: string) => records.get(d)?.dailyFinished === true;
  const todayDone = done(today);
  let current = 0;
  for (let d = todayDone ? today : addDays(today, -1); done(d); d = addDays(d, -1)) current++;
  const days = [...records.values()].filter((r) => r.dailyFinished && r.day <= today).map((r) => r.day).sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of days) {
    run = prev !== null && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return { current, best, todayDone };
}

// ---- TO-DO list (Home sidebar) ---------------------------------------------------------------------------------

export interface TodoEntry {
  id: string;
  kind: SessionKind;
  /** "Daily", "Wrap - Up", "Test Prep - Computer Science" … */
  title: string;
  minutes: number;
  day: string;
  done: boolean;
  /** Route "session", param id. */
  sessionId: string;
}

export interface TodoDay {
  label: "Today" | "Tomorrow";
  day: string;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
  items: TodoEntry[];
}

/** Entries of the Phase 4 planners (Test-Prep, Repeatly, Focus); empty until they exist. */
export interface TodoSources {
  testprep?(day: string): TodoEntry[];
  repeatly?(day: string): TodoEntry[];
  focus?(day: string): TodoEntry[];
}

export const WRAP_UP_MINUTES = 5;

export interface TodoInput {
  today: string;
  events: readonly AnyEvent[];
  settings: { dailyMinutes: number; wrapUpWeekday: number };
  /** Planner output per day (planDaily(...).plan), used when that day's Daily hasn't started. */
  plans?: Readonly<Record<string, SessionPlan | undefined>>;
  sources?: TodoSources;
}

/** Which Daily run to open for a day: an unfinished one to resume, else the id of a new run. */
export function dailyRun(events: readonly AnyEvent[], day: string): { resume: string | null; nextId: string } {
  const all = sessions(events);
  const runs = [...all.values()].filter((s) => s.plan.kind === "daily" && s.plan.day === day);
  const open = runs.filter((s) => !s.ended || !s.completed).pop();
  const finished = runs.some((s) => s.completed);
  return { resume: !finished && open ? open.plan.id! : null, nextId: dailySessionId(day, runs.length + 1) };
}

export function todoList(input: TodoInput): TodoDay[] {
  const records = dayRecords(input.events);
  const all = sessions(input.events);
  const days: [TodoDay["label"], string][] = [
    ["Today", input.today],
    ["Tomorrow", addDays(input.today, 1)],
  ];
  return days.map(([label, day]) => {
    const rec = dayRecord(records, day);
    const lastRun = rec.dailyRuns.length ? all.get(rec.dailyRuns[rec.dailyRuns.length - 1])!.plan : undefined;
    const plan = lastRun ?? input.plans?.[day];
    const run = dailyRun(input.events, day);
    const items: TodoEntry[] = [
      {
        id: `daily-${day}`,
        kind: "daily",
        title: "Daily",
        minutes: plan?.minutes ?? input.settings.dailyMinutes,
        day,
        done: rec.dailyFinished,
        sessionId: run.resume ?? (rec.dailyFinished ? lastRun!.id! : run.nextId),
      },
    ];
    const s = input.sources ?? {};
    items.push(...(s.testprep?.(day) ?? []), ...(s.repeatly?.(day) ?? []), ...(s.focus?.(day) ?? []));
    if (weekday(day) === input.settings.wrapUpWeekday) {
      const done = [...all.values()].some((x) => x.plan.kind === "wrapup" && x.plan.day === day && x.completed);
      items.push({ id: `wrapup-${day}`, kind: "wrapup", title: "Wrap - Up", minutes: WRAP_UP_MINUTES, day, done, sessionId: `wrapup-${day}` });
    }
    if (label === "Today") items.push(...missedWrapUp(input.today, input.settings.wrapUpWeekday, all, records));
    return { label, day, weekday: weekday(day), items };
  });
}

/** Last week's Wrap-Up if it was skipped: it stays on the list until the next one, for a week with anything in it. */
function missedWrapUp(today: string, wrapUpWeekday: number, all: ReturnType<typeof sessions>, records: ReadonlyMap<string, unknown>): TodoEntry[] {
  for (let i = 1; i < 7; i++) {
    const day = addDays(today, -i);
    if (weekday(day) !== wrapUpWeekday) continue;
    const done = [...all.values()].some((x) => x.plan.kind === "wrapup" && x.plan.day === day && x.completed);
    const active = [...records.keys()].some((d) => d <= day && d >= addDays(day, -6));
    return !done && active ? [{ id: `wrapup-${day}`, kind: "wrapup", title: tr("Wrap - Up (missed)"), minutes: WRAP_UP_MINUTES, day, done: false, sessionId: `wrapup-${day}` }] : [];
  }
  return [];
}
