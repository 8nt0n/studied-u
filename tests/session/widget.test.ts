import { describe, expect, it } from "vitest";
import { addDays } from "../../src/core/clock";
import type { LogEvent } from "../../src/core/model/log";
import type { SessionKind, SessionPlan } from "../../src/core/model/session";
import { dayRecords, streak } from "../../src/core/session/calendar";
import { dailyLink, widgetPath, widgetStatus, writeWidgetStatus, type WidgetStatus } from "../../src/core/session/widget";
import { decodeVersioned } from "../../src/core/storage/json";
import { MemoryStorage } from "../../src/core/storage/memory";
import { streakVM } from "../../src/obsidian/home-vm";

let n = 0;
const t = () => new Date(Date.UTC(2026, 9, 20) + n++ * 1000).toISOString();

/** A session of 3 tasks on a study day: `done` answered, then session_end (completed when all are done) unless end is null. */
function session(day: string, opts: { kind?: SessionKind; id?: string; done?: number; end?: boolean | null } = {}): LogEvent[] {
  const kind = opts.kind ?? "daily";
  const id = opts.id ?? `${kind}-${day}`;
  const plan: SessionPlan = { kind, day, id, minutes: 15, items: [0, 1, 2].map((i) => ({ task: `t${i}`, statIds: [`s${i}`], estSeconds: 30 })) };
  const done = opts.done ?? 3;
  const ev: LogEvent[] = [{ t: t(), ev: "session_start", session: id, plan }];
  for (let i = 0; i < done; i++) ev.push({ t: t(), ev: "answer", session: id, task: `t${i}`, ratings: { [`s${i}`]: 3 }, score: 1, ms: 1, extended: false });
  const end = opts.end === undefined ? done >= 3 : opts.end;
  if (end !== null) ev.push({ t: t(), ev: "session_end", session: id, completed: end, ms: 1 });
  return ev;
}

const o = { dayStart: "04:00", vault: "My Vault" };

/** What the widget shows on `today` from a file written earlier (android-widget's StreakState.kt does the same). */
function shown(f: WidgetStatus, today: string): { streak: number; done: boolean } {
  if (f.lastDaily !== null && f.lastDaily >= today) return { streak: f.current, done: true };
  if (f.lastDaily === addDays(today, -1)) return { streak: f.current, done: false };
  return { streak: 0, done: false };
}

describe("widget status", () => {
  it("is empty before the first Daily", () => {
    expect(widgetStatus([], "2026-11-03", o)).toEqual({ current: 0, best: 0, todayDone: false, day: "2026-11-03", lastDaily: null, dayStart: "04:00", vault: "My Vault" });
  });

  it("has Home's streak; lastDaily is the newest finished Daily, other sessions don't count", () => {
    const ev = ["2026-10-28", "2026-10-29", "2026-10-31", "2026-11-01", "2026-11-02"].flatMap((d) => session(d));
    ev.push(...session("2026-11-03", { done: 2, end: false }), ...session("2026-11-03", { kind: "repeatly" }));
    const s = widgetStatus(ev, "2026-11-03", o);
    expect(s).toMatchObject({ current: 3, best: 3, todayDone: false, day: "2026-11-03", lastDaily: "2026-11-02" });
    expect(s.current).toBe(streakVM(streak(dayRecords(ev), "2026-11-03")).days);
    ev.push(...session("2026-11-03", { id: "daily-2026-11-03-2" }));
    expect(widgetStatus(ev, "2026-11-03", o)).toMatchObject({ current: 4, best: 4, todayDone: true, lastDaily: "2026-11-03" });
  });

  it("ignores Dailys after `day` (pretend today)", () => {
    const ev = [...session("2026-11-01"), ...session("2026-11-05")];
    expect(widgetStatus(ev, "2026-11-02", o)).toMatchObject({ current: 1, lastDaily: "2026-11-01", todayDone: false });
  });

  it("is enough for the widget on later days: it shows what a fresh file would say", () => {
    const days = ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-30", "2026-11-02", "2026-11-03"];
    const all = new Map(days.map((d) => [d, session(d)]));
    all.set("2026-10-29", session("2026-10-29", { done: 1, end: false }));
    for (let w = "2026-10-25"; w <= "2026-11-04"; w = addDays(w, 1)) {
      const ev = [...all].filter(([d]) => d <= w).flatMap(([, e]) => e);
      const file = widgetStatus(ev, w, o);
      for (let k = 0; k <= 3; k++) {
        const day = addDays(w, k);
        const fresh = widgetStatus(ev, day, o);
        expect(shown(file, day), `written ${w}, shown ${day}`).toEqual({ streak: fresh.current, done: fresh.todayDone });
      }
    }
  });
});

describe("widget status file", () => {
  it("is one file per device and written only when its content changed", async () => {
    const storage = new MemoryStorage();
    let writes = 0;
    const write = storage.writeText.bind(storage);
    storage.writeText = (path, data) => (writes++, write(path, data));
    const s = widgetStatus(session("2026-11-03"), "2026-11-03", o);
    expect(await writeWidgetStatus(storage, "android-p487uy", s)).toBe(true);
    expect(await writeWidgetStatus(storage, "android-p487uy", { ...s })).toBe(false);
    expect(writes).toBe(1);
    const next = { ...s, day: "2026-11-04", todayDone: false };
    expect(await writeWidgetStatus(storage, "android-p487uy", next)).toBe(true);
    expect(writes).toBe(2);
    expect(widgetPath("desktop-4vbzsj")).toBe("widget/desktop-4vbzsj.json");
    const text = await storage.readText("widget/android-p487uy.json");
    expect(JSON.parse(text)).toMatchObject({ version: 1, data: { current: 1, lastDaily: "2026-11-03", dayStart: "04:00", vault: "My Vault" } });
    expect(decodeVersioned(text, { version: 1, defaults: () => next }).data).toEqual(next);
  });
});

describe("tap link", () => {
  it("starts today's Daily, resumes an unfinished run, goes Home once it is done", () => {
    expect(dailyLink([], "2026-11-03")).toEqual({ route: "session", params: { id: "daily-2026-11-03" } });
    expect(dailyLink(session("2026-11-02"), "2026-11-03")).toEqual({ route: "session", params: { id: "daily-2026-11-03" } });
    const aborted = session("2026-11-03", { done: 1, end: false });
    expect(dailyLink(aborted, "2026-11-03")).toEqual({ route: "session", params: { id: "daily-2026-11-03" } });
    const open = [...aborted, ...session("2026-11-03", { id: "daily-2026-11-03-2", done: 1, end: null })];
    expect(dailyLink(open, "2026-11-03")).toEqual({ route: "session", params: { id: "daily-2026-11-03-2" } });
    expect(dailyLink([...aborted, ...session("2026-11-03", { id: "daily-2026-11-03-2" })], "2026-11-03")).toEqual({ route: "home", params: {} });
  });
});
