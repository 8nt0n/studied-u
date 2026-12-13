// A simulated week of Dailys on two devices with a fake clock: plan → run → log → replay, day after day.
import { describe, expect, it } from "vitest";
import { createEmptyCard, fsrs, type Card } from "ts-fsrs";
import { addDays, fixedClock, studyDay, studyDayStart } from "../../src/core/clock";
import { replayLog } from "../../src/core/fsrs/model";
import type { AtomicStat } from "../../src/core/model/stat";
import type { Task } from "../../src/core/model/task";
import { LogWriter, readMergedLog } from "../../src/core/storage/log";
import { MemoryStorage } from "../../src/core/storage";
import { lastShown } from "../../src/core/tasks/bank";
import { dailyRun, dayRecord, dayRecords, firstActiveDay, monthScore, streak, todoList } from "../../src/core/session/calendar";
import { planDaily, planStats, planSubjectIds, recentDailySubjects } from "../../src/core/session/planner";
import { abort, current, extend, resumeSession, skip, startSession, submit, tick, type RunnerState, type Step } from "../../src/core/session/runner";
import { masteryAroundSession, sessionResults } from "../../src/core/session/results";
import { card, settings as baseSettings } from "./helpers";

const SUBJECTS = ["bio", "chemie", "info", "mathe"];
const settings = { ...baseSettings, taskRepeatDays: 2 };
const retention = settings.retention;

function world() {
  const stats: AtomicStat[] = [];
  const tasks: Record<string, Task[]> = {};
  const seeds = new Map<string, Card>();
  const f = fsrs({ enable_fuzz: false });
  for (const subject of SUBJECTS) {
    for (let i = 0; i < 10; i++) {
      const id = `${subject}${i}`;
      stats.push({ id, anchor: `su-${id}`, file: `${subject}.md`, text: id, kind: "begriff", tier: i < 8 ? "core" : "detail", sourceHash: "", status: "active", created: `2026-09-${10 + i}`, subject });
      for (let v = 0; v < 3; v++) (tasks[subject] ??= []).push(card(`${id}-v${v}`, [id], 30));
      // Half of them come from the SR plugin, learnt some weeks ago (faded by now, different stability per subject).
      if (i < 5) {
        const start = new Date(`2026-09-${20 + SUBJECTS.indexOf(subject)}T16:00:00Z`);
        seeds.set(id, f.next(createEmptyCard(start), start, (2 + (i % 2)) as 2 | 3).card);
      }
    }
  }
  return { stats, tasks, seeds };
}

describe("a simulated week", () => {
  it("plans, runs, resumes and scores seven days deterministically", async () => {
    const { stats, tasks, seeds } = world();
    const storage = new MemoryStorage();
    const clock = fixedClock("2026-10-19T17:00:00");
    const devices = { desktop: new LogWriter(storage, "desktop-aaaaaa", clock), tablet: new LogWriter(storage, "tablet-bbbbbb", clock) };
    const topicOf = (id: string) => `${id.replace(/\d+$/, "")}/_/${Number(id.slice(-1)) < 5 ? "Grundlagen" : "Vertiefung"}`;
    const events = async () => (await readMergedLog(storage)).events;

    async function plan(day: string, sessionId?: string) {
      const ev = await events();
      const at = studyDayStart(day, settings.dayStart);
      const snap = replayLog(ev, { seeds });
      return planDaily({
        day,
        sessionId,
        stats: planStats(stats, snap, { at, retention, topicOf }),
        tasks,
        settings,
        subjects: SUBJECTS.map((id) => ({ id, name: id.toUpperCase() })),
        recentSubjects: recentDailySubjects(ev, day),
        lastShown: lastShown(ev),
      });
    }

    async function apply(w: LogWriter, s: Step): Promise<RunnerState> {
      for (const e of s.events) await w.append(e);
      clock.advance(1000);
      return s.state;
    }

    /** Works through the session: every 4th task skipped, one extension + timeout, otherwise Good in 8 s. */
    async function work(w: LogWriter, state: RunnerState, stopAfter = Infinity): Promise<RunnerState> {
      let k = 0;
      while (current(state) && k < stopAfter) {
        const c = current(state)!;
        k++;
        if (c.index % 4 === 3) state = await apply(w, skip(state));
        else if (c.index === 5) {
          state = await apply(w, tick(state, 26_000));
          state = await apply(w, extend(state));
          state = await apply(w, tick(state, 40_000));
        } else {
          state = await apply(w, tick(state, 8_000));
          state = await apply(w, submit(state, { score: 1, button: 3 }));
        }
      }
      return state;
    }

    const week = Array.from({ length: 7 }, (_, i) => addDays("2026-10-19", i)); // Mon 19 … Sun 25
    const chosen: string[][] = [];
    let tomorrowPlan: Awaited<ReturnType<typeof plan>> | null = null;

    for (const day of week) {
      clock.set(`${day}T17:00:00`);
      if (day === "2026-10-21") continue; // Wednesday: missed

      const run = dailyRun(await events(), day);
      const p = await plan(day, run.nextId);
      // Tomorrow's plan made the evening before is the same plan (nothing happened in between).
      if (tomorrowPlan && day !== "2026-10-22") expect(p.plan).toEqual(tomorrowPlan.plan);
      expect(p.plan.items.length).toBeGreaterThan(0);
      chosen.push(planSubjectIds(p.plan));

      const device = day === "2026-10-23" ? devices.tablet : devices.desktop;
      let state = await apply(device, startSession(p.plan, run.nextId));

      if (day === "2026-10-23") {
        // Friday: the tablet kills the app after 3 tasks; later the session is rebuilt from the log and finished.
        state = await work(device, state, 3);
        const back = resumeSession(await events(), { day })!;
        expect(back.state.outcomes).toEqual(state.outcomes);
        state = await work(device, back.state);
      } else if (day === "2026-10-24") {
        // Saturday: Daily aborted, then a new run started after midnight (01:30 still counts for Saturday).
        state = await work(device, state, 2);
        state = await apply(device, abort(state));
        clock.set("2026-10-25T01:30:00");
        expect(studyDay(clock.now(), settings.dayStart)).toBe(day);
        const again = dailyRun(await events(), day);
        expect(again.resume).toBeNull(); // aborted runs are not auto-resumed
        const p2 = await plan(day, again.nextId);
        state = await apply(device, startSession(p2.plan, again.nextId));
        state = await work(device, state);
      } else {
        state = await work(device, state);
      }
      expect(state.ended).toBe("completed");

      if (day === "2026-10-25") {
        // Sunday: an extra session on top → brightest level.
        const extra = await apply(devices.tablet, startSession({ kind: "focus", day, id: "focus-1", minutes: 5, items: [{ task: tasks.mathe![0]!.id, statIds: ["mathe0"], estSeconds: 30, type: "flashcard" }] }));
        await apply(devices.tablet, submit(extra, { score: 1, button: 4 }));
      }

      const ev = await events();
      const res = sessionResults(state, ...Object.values(masteryAroundSession(ev, state.session, { now: clock.now(), retention, seeds })) as [(id: string) => number, (id: string) => number]);
      if (state.plan.items.length) {
        expect(res.totals.answered).toBeGreaterThan(0);
        expect(res.up.length).toBeGreaterThan(0);
      }
      if (res.totals.skipped) expect(res.repeatly!.statIds.length).toBeGreaterThan(0);

      if (day !== "2026-10-20") tomorrowPlan = await plan(addDays(day, 1));
      else tomorrowPlan = null; // Wednesday is missed, nothing to compare
    }

    const ev = await events();
    expect(new Set(ev.map((e) => e.device))).toEqual(new Set(["desktop-aaaaaa", "tablet-bbbbbb"]));

    // Every subject came up during the week (boost for subjects not in the last 3 Dailys).
    expect(new Set(chosen.flat())).toEqual(new Set(SUBJECTS));
    // Detail stats never appear in a Daily.
    const planned = ev.flatMap((e) => (e.ev === "session_start" && e.plan.kind === "daily" ? e.plan.items.flatMap((i) => i.statIds) : []));
    expect(planned.some((id) => /[89]$/.test(id))).toBe(false);

    const records = dayRecords(ev);
    expect(week.map((d) => dayRecord(records, d).level)).toEqual([3, 3, 0, 3, 3, 3, 4]);
    const today = "2026-10-26";
    expect(streak(records, today)).toEqual({ current: 4, best: 4, todayDone: false });
    expect(monthScore(records, "2026-10", today, firstActiveDay(ev)!)).toBe(Math.round((6 / 7) * 100));

    const [mon, tue] = todoList({ today, events: ev, settings, plans: { [addDays(today, 1)]: (await plan(addDays(today, 1))).plan } });
    expect(mon!.items).toEqual([expect.objectContaining({ kind: "daily", done: false, sessionId: "daily-2026-10-26" }), expect.objectContaining({ kind: "wrapup", day: "2026-10-24", done: false })]);
    expect(tue!.items[0]!.minutes).toBe(15);
  });
});
