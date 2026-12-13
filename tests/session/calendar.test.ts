import { describe, expect, it } from "vitest";
import type { LogEvent } from "../../src/core/model/log";
import type { SessionKind, SessionPlan } from "../../src/core/model/session";
import {
  dailyRun,
  dayRecord,
  dayRecords,
  firstActiveDay,
  gradeKind,
  monthScore,
  squareKind,
  streak,
  todoList,
} from "../../src/core/session/calendar";

let n = 0;
const t = () => new Date(Date.UTC(2026, 9, 1) + n++ * 1000).toISOString();

function session(day: string, opts: { kind?: SessionKind; id?: string; items?: number; done?: number; end?: boolean | null } = {}): LogEvent[] {
  const kind = opts.kind ?? "daily";
  const id = opts.id ?? `${kind}-${day}`;
  const items = opts.items ?? 4;
  const plan: SessionPlan = { kind, day, id, minutes: 15, items: Array.from({ length: items }, (_, i) => ({ task: `t${i}`, statIds: [`s${i}`], estSeconds: 30 })) };
  const ev: LogEvent[] = [{ t: t(), ev: "session_start", session: id, plan }];
  for (let i = 0; i < (opts.done ?? items); i++) ev.push({ t: t(), ev: "answer", session: id, task: `t${i}`, ratings: { [`s${i}`]: 3 }, score: 1, ms: 1, extended: false });
  const end = opts.end === undefined ? (opts.done ?? items) >= items : opts.end;
  if (end !== null) ev.push({ t: t(), ev: "session_end", session: id, completed: end, ms: 1 });
  return ev;
}

describe("day records and levels", () => {
  it("scores the share of the planned Daily; levels 0–4", () => {
    const ev = [
      ...session("2026-10-01", { done: 1 }), // 25 % → level 1
      ...session("2026-10-02", { done: 2, end: false }), // 50 % → level 2
      ...session("2026-10-03"), // finished → 3
      ...session("2026-10-04"),
      ...session("2026-10-04", { kind: "repeatly", items: 2, done: 1, end: null }), // + extra → 4
      ...session("2026-10-05", { kind: "focus", items: 1 }), // only an extra session → 1
      ...session("2026-10-06", { items: 3, done: 1, end: true }), // finished with unreached tasks → 100 %
    ];
    const r = dayRecords(ev);
    const lv = (d: string) => dayRecord(r, d).level;
    expect([1, 2, 3, 4, 5, 6, 7].map((d) => lv(`2026-10-0${d}`))).toEqual([1, 2, 3, 4, 1, 3, 0]);
    expect(dayRecord(r, "2026-10-01").share).toBeCloseTo(0.25);
    expect(dayRecord(r, "2026-10-06").share).toBe(1);
    expect(dayRecord(r, "2026-10-07")).toMatchObject({ share: 0, level: 0, dailyStarted: false });
  });

  it("counts earlier aborted runs of the same day", () => {
    const ev = [...session("2026-10-01", { id: "daily-2026-10-01", items: 4, done: 2, end: false }), ...session("2026-10-01", { id: "daily-2026-10-01-2", items: 3, done: 1, end: null })];
    const r = dayRecord(dayRecords(ev), "2026-10-01");
    expect(r).toMatchObject({ planned: 5, done: 3, dailyRuns: ["daily-2026-10-01", "daily-2026-10-01-2"] });
    expect(dailyRun(ev, "2026-10-01")).toEqual({ resume: "daily-2026-10-01-2", nextId: "daily-2026-10-01-3" });
    expect(dailyRun([], "2026-10-01")).toEqual({ resume: null, nextId: "daily-2026-10-01" });
  });
});

describe("month score", () => {
  it("is the mean day score of the month's past days, missed = 0, today excluded", () => {
    const ev = [...session("2026-10-01"), ...session("2026-10-02", { done: 2 }), ...session("2026-10-03")];
    const r = dayRecords(ev);
    expect(monthScore(r, "2026-10", "2026-10-05")).toBe(Math.round(((1 + 0.5 + 1 + 0) / 4) * 100));
    expect(monthScore(r, "2026-10", "2026-10-01")).toBeNull();
    expect(monthScore(r, "2026-11", "2026-10-05")).toBeNull();
    expect(monthScore(r, "2026-09", "2026-10-05")).toBe(0);
    expect(monthScore(r, "2026-09", "2026-10-05", firstActiveDay(ev)!)).toBeNull();
    expect(monthScore(r, "2026-10", "2026-11-01")).toBe(Math.round((2.5 / 31) * 100));
  });
});

describe("squares", () => {
  const r = dayRecords([...session("2026-10-20")]);
  it("today, future, exams, grades, levels", () => {
    expect(squareKind("2026-10-24", "2026-10-24", r)).toEqual({ kind: "today" });
    expect(squareKind("2026-10-25", "2026-10-24", r)).toEqual({ kind: "future" });
    expect(squareKind("2026-10-26", "2026-10-24", r, [{ date: "2026-10-26", grade: null }])).toEqual({ kind: "exam" });
    expect(squareKind("2026-10-21", "2026-10-24", r, [{ date: "2026-10-21", grade: null }])).toEqual({ kind: "grade-open" });
    expect(squareKind("2026-10-21", "2026-10-24", r, [{ date: "2026-10-21", grade: 14 }])).toEqual({ kind: "g4", graded: true });
    expect(squareKind("2026-10-20", "2026-10-24", r)).toEqual({ kind: "g3" });
    expect(squareKind("2026-10-19", "2026-10-24", r)).toEqual({ kind: "missed" });
    expect([0, 6, 7, 9, 10, 12, 13, 15].map(gradeKind)).toEqual(["g1", "g1", "g2", "g2", "g3", "g3", "g4", "g4"]);
  });
});

describe("streak", () => {
  it("counts finished Dailys back from today or yesterday; a missed day resets", () => {
    const ev = ["01", "02", "03", "05", "06", "07"].map((d) => session(`2026-10-${d}`)).flat();
    ev.push(...session("2026-10-08", { done: 3 })); // not finished
    const r = dayRecords(ev);
    expect(streak(r, "2026-10-07")).toEqual({ current: 3, best: 3, todayDone: true });
    expect(streak(r, "2026-10-08")).toEqual({ current: 3, best: 3, todayDone: false });
    expect(streak(r, "2026-10-09")).toEqual({ current: 0, best: 3, todayDone: false });
    expect(streak(r, "2026-10-04")).toEqual({ current: 3, best: 3, todayDone: false });
    expect(streak(r, "2026-10-02")).toEqual({ current: 2, best: 2, todayDone: true });
  });

  it("keeps a Daily finished on one device when another device starts a run with the same id before syncing", () => {
    const on = (device: string, ev: LogEvent[]) => ev.map((e) => ({ ...e, device }));
    const ev = [
      ...on("android-phone", session("2026-10-01")),
      ...on("android-phone", session("2026-10-02")), // finished on the phone …
      ...on("android-tablet", session("2026-10-02", { done: 0, end: null })), // … the tablet starts daily-2026-10-02 later
      ...on("android-tablet", session("2026-10-02", { id: "daily-2026-10-02-2", done: 0, end: null })),
      ...on("android-phone", session("2026-10-03")),
    ];
    const r = dayRecords(ev);
    expect(dayRecord(r, "2026-10-02")).toMatchObject({ dailyFinished: true, done: 4, level: 3 });
    expect(dayRecord(r, "2026-10-02").dailyRuns).toEqual(["daily-2026-10-02", "daily-2026-10-02@android-tablet", "daily-2026-10-02-2"]);
    expect(streak(r, "2026-10-03")).toEqual({ current: 3, best: 3, todayDone: true });
    // The tablet's own open run is still the one it would resume on a day nobody finished.
    const open = [...on("android-phone", session("2026-10-05", { done: 1, end: null })), ...on("android-tablet", session("2026-10-05", { done: 2, end: null }))];
    expect(dailyRun(open, "2026-10-05").resume).toBe("daily-2026-10-05");
    expect(dayRecord(dayRecords(open), "2026-10-05").done).toBe(3);
    // Without devices (one device's own log) a restart of the same id still replaces the run.
    const local = [...session("2026-10-06"), ...session("2026-10-06", { done: 0, end: null })];
    expect(dayRecord(dayRecords(local), "2026-10-06").dailyFinished).toBe(false);
  });
});

describe("todoList", () => {
  const settings = { dailyMinutes: 15, wrapUpWeekday: 6 };
  it("Daily from the planner for today and tomorrow, Wrap-Up on its weekday, Phase 4 sources", () => {
    const tomorrow: SessionPlan = { kind: "daily", day: "2026-10-24", minutes: 12, items: [] };
    const days = todoList({
      today: "2026-10-23",
      events: [],
      settings,
      plans: { "2026-10-24": tomorrow },
      sources: { testprep: (d) => (d === "2026-10-23" ? [{ id: "tp", kind: "testprep", title: "Test Prep - Informatik", minutes: 20, day: d, done: false, sessionId: "tp" }] : []) },
    });
    expect(days.map((d) => [d.label, d.day, d.weekday])).toEqual([
      ["Today", "2026-10-23", 5],
      ["Tomorrow", "2026-10-24", 6],
    ]);
    expect(days[0]!.items.map((i) => i.kind)).toEqual(["daily", "testprep"]);
    expect(days[0]!.items[0]).toMatchObject({ title: "Daily", minutes: 15, done: false, sessionId: "daily-2026-10-23" });
    expect(days[1]!.items.map((i) => [i.kind, i.minutes])).toEqual([
      ["daily", 12],
      ["wrapup", 5],
    ]);
  });

  it("marks finished sessions done and offers an open Daily for resume", () => {
    const ev = [...session("2026-10-24"), ...session("2026-10-24", { kind: "wrapup", items: 1 }), ...session("2026-10-25", { done: 1, end: null })];
    const [sat] = todoList({ today: "2026-10-24", events: ev, settings });
    expect(sat!.items.map((i) => i.done)).toEqual([true, true]);
    expect(sat!.items[0]!.sessionId).toBe("daily-2026-10-24");
    const [sun] = todoList({ today: "2026-10-25", events: ev, settings });
    expect(sun!.items[0]).toMatchObject({ done: false, sessionId: "daily-2026-10-25" });
  });
});
