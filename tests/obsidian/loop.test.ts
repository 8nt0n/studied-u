import { describe, expect, it } from "vitest";
import { pretendNow, studyDay } from "../../src/core/clock";
import { replayLog } from "../../src/core/fsrs/model";
import type { DeviceLogEvent } from "../../src/core/model/log";
import { defaultSharedSettings } from "../../src/core/model/settings";
import type { AtomicStat } from "../../src/core/model/stat";
import type { Task } from "../../src/core/model/task";
import { dayRecords, streak, todoList } from "../../src/core/session/calendar";
import { noteTitle, planDay, statTopic, type LoopData } from "../../src/core/session/loop";
import { skip, startSession, submit, tick } from "../../src/core/session/runner";
import { quizLinksFromCards } from "../../src/core/tasks/imported";
import { dateLabel, monthVM, streakVM, todoDaysVM } from "../../src/obsidian/home-vm";

const shared = defaultSharedSettings();

function stat(id: string, file: string, created = "2026-10-01T00:00:00.000Z"): AtomicStat {
  return { id, anchor: `su-${id}`, file, text: `Stat ${id}`, kind: "begriff", tier: "core", sourceHash: "h", status: "active", created, subject: "info", area: "se" };
}
const card = (id: string, statIds: string[]): Task => ({ id, type: "flashcard", statIds, level: 1, estSeconds: 20, payload: { front: id, back: id }, source: "card" });

/** Runs a planned Daily: answers everything, stamps the events on `day` (device "dev"). */
function runDaily(data: LoopData, day: string, at: number): DeviceLogEvent[] {
  const dp = planDay(day, data);
  let step = startSession(dp.plan, dp.plan.id);
  const out = [...step.events];
  while (step.state.cursor !== null) {
    step = submit(tick(step.state, 5000).state, { score: 1, button: 3 });
    out.push(...step.events);
  }
  return out.map((e, i) => ({ ...e, t: new Date(at + i * 1000).toISOString(), device: "dev" }) as DeviceLogEvent);
}

describe("pretend today is", () => {
  it("keeps the time of day, swaps the date; empty or invalid = real", () => {
    const real = new Date(2026, 9, 25, 15, 30);
    const p = pretendNow(real, "2026-10-26");
    expect([p.getFullYear(), p.getMonth(), p.getDate(), p.getHours(), p.getMinutes()]).toEqual([2026, 9, 26, 15, 30]);
    expect(studyDay(p)).toBe("2026-10-26");
    expect(pretendNow(real, "")).toBe(real);
    expect(pretendNow(real, "26.10.2026")).toBe(real);
  });
});

describe("loop inputs", () => {
  it("names topics after the note until topics.json exists", () => {
    expect(noteTitle("Fächer/X/🌀 Spiralmodell.md")).toBe("Spiralmodell");
    expect(noteTitle("a/3.1 RAID.md")).toBe("3.1 RAID");
    const s = stat("a", "F/✅ V-Modell.md");
    expect(statTopic(s)).toBe("info/se/V-Modell");
    expect(statTopic(s, { a: { subject: "info", area: "se", path: ["Modelle", "V"] } })).toBe("info/se/Modelle › V");
  });

  it("links a quiz to the stats of the cards that embed it", () => {
    const cards = [
      { key: "n.md#1", file: "n.md", quizEmbed: "q/quizzes/S/index.html" },
      { key: "m.md#2", file: "m.md", quizEmbed: "q/quizzes/S/index.html" },
      { key: "m.md#3", file: "m.md" },
    ];
    expect(quizLinksFromCards(cards, { "n.md#1": ["b", "a"], "m.md#2": ["a"], "m.md#3": ["z"] })).toEqual({ "q/quizzes/S/index.html": ["a", "b"] });
    expect(quizLinksFromCards(cards, {}, () => null)).toEqual({});
  });
});

describe("a Daily day by day", () => {
  const stats = [stat("s1", "F/🌀 Spiralmodell.md"), stat("s2", "F/✅ V-Modell.md", "2026-10-02T00:00:00.000Z")];
  const tasks = { info: [card("card-1", ["s1"]), card("card-2", ["s2"])] };
  const data = (events: DeviceLogEvent[]): LoopData => ({ stats, snapshot: replayLog(events), events, tasks, shared, subjects: [{ id: "info", name: "Informatik" }] });

  it("plans deterministically, finishes, counts the streak and colors the day", () => {
    const d0 = data([]);
    const a = planDay("2026-10-25", d0).plan;
    expect(planDay("2026-10-25", d0).plan).toEqual(a);
    expect(a.items.map((i) => i.task).sort()).toEqual(["card-1", "card-2"]);
    expect(a.items[0]!.topic).toMatch(/^info\/se\//);

    const ev1 = runDaily(d0, "2026-10-25", Date.UTC(2026, 9, 25, 10));
    expect(ev1.map((e) => e.ev)).toEqual(["session_start", "answer", "answer", "session_end"]);
    const rec = dayRecords(ev1);
    expect(streak(rec, "2026-10-25")).toEqual({ current: 1, best: 1, todayDone: true });
    expect(streakVM(streak(rec, "2026-10-25")).valueLabel).toBe("1 Day");
    const month = monthVM("2026-10-25", rec, "2026-10-25");
    expect(month.rows.map((r) => r.length)).toEqual([10, 10, 11]);
    expect(month.rows[2]![4]).toMatchObject({ date: "2026-10-25", kind: "g3" });
    expect(month.rows[0]![0]!.kind).toBe("future"); // before the first active day
    expect(month.rows[2]![5]!.kind).toBe("future");

    // Next day: FSRS made both stats not due yet, so tomorrow's plan is empty …
    const d1 = data(ev1);
    const todo = todoDaysVM(todoList({ today: "2026-10-26", events: ev1, settings: { dailyMinutes: 15, wrapUpWeekday: 6 }, plans: { "2026-10-26": planDay("2026-10-26", d1).plan } }));
    expect(todo[0]).toMatchObject({ label: "Today", dateLabel: "26.10.2026" });
    expect(todo[0]!.items[0]).toMatchObject({ kind: "daily", done: false, sessionId: "daily-2026-10-26", weekday: "Monday" });
    // … a missed day resets the streak; yesterday's finished Daily still counts while today's is open.
    expect(streak(dayRecords(ev1), "2026-10-26").current).toBe(1);
    expect(streak(dayRecords(ev1), "2026-10-27").current).toBe(0);
    const m27 = monthVM("2026-10-27", dayRecords(ev1), "2026-10-25");
    expect(m27.rows[2]![5]!.kind).toBe("missed");
    expect(dateLabel("2026-01-05")).toBe("05.01.2026");
  });

  it("a skipped task still finishes the Daily", () => {
    const d0 = data([]);
    let step = startSession(planDay("2026-10-25", d0).plan, "daily-2026-10-25");
    step = skip(step.state);
    expect(step.events.map((e) => e.ev)).toEqual(["skip"]);
  });
});
