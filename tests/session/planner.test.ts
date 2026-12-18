import { describe, expect, it } from "vitest";
import { createEmptyCard, fsrs } from "ts-fsrs";
import { replayLog } from "../../src/core/fsrs/model";
import type { AtomicStat } from "../../src/core/model/stat";
import type { Task } from "../../src/core/model/task";
import type { LogEvent } from "../../src/core/model/log";
import {
  EXTEND_RESERVE_SECONDS,
  FOCUS_SEGMENT,
  planDaily,
  planStats,
  planSubjectIds,
  recentDailySubjects,
  type DailyInput,
} from "../../src/core/session/planner";
import { bankFor, card, mc, settings, stat } from "./helpers";

const DAY = "2026-10-26";

function input(over: Partial<DailyInput> = {}): DailyInput {
  const stats = [
    stat("a1", "mathe", 0.5),
    stat("a2", "mathe", 0.8),
    stat("a3", "mathe", 0.95, { due: false }),
    stat("b1", "bio", 0.7),
    stat("c1", "info", 0.85),
    stat("d1", "chemie", 0.88),
  ];
  return { day: DAY, stats, tasks: bankFor(stats), settings, subjects: [{ id: "mathe", name: "Mathe LK" }], ...over };
}

describe("planDaily", () => {
  it("starts a subject's part with a calculation, so short questions do not crowd it out", () => {
    const stats = [
      ...Array.from({ length: 30 }, (_, i) => stat(`m${String(i).padStart(2, "0")}`, "mathe-lk", 0.3 + i * 0.01)),
      stat("calcstat", "mathe-lk", 0.85, { calc: true }),
    ];
    const calc = { ...mc("calc-task", ["calcstat"], 240, 1), type: "calc" } as unknown as Task;
    const tasks = { "mathe-lk": [...stats.filter((x) => !x.calc).map((x) => mc(`t-${x.id}`, [x.id], 40, 1)), calc] };
    const p = planDaily({ day: DAY, stats, tasks, settings, subjects: [] });
    const ids = p.plan.items.map((i) => i.task);
    expect(ids).toContain("calc-task");
    expect(ids.length).toBeLessThan(31);
  });

  it("is deterministic and independent of input order", () => {
    const a = planDaily(input());
    const shuffled = input();
    const b = planDaily({
      ...shuffled,
      stats: [...shuffled.stats].reverse(),
      tasks: Object.fromEntries(Object.entries(shuffled.tasks).reverse().map(([k, v]) => [k, [...v].reverse()])),
    });
    expect(b).toEqual(a);
    expect(a.plan.id).toBe(`daily-${DAY}`);
    expect(a.plan.kind).toBe("daily");
    expect(a.plan.minutes).toBe(15);
  });

  it("picks the most faded subjects (Σ 1−R over due core stats) and budgets sum to the Daily length", () => {
    const p = planDaily(input());
    const ids = planSubjectIds(p.plan);
    expect(ids).toHaveLength(3);
    expect(ids[0]).toBe("mathe"); // 0.5 + 0.2 = 0.7
    expect(ids).toContain("bio"); // 0.3
    expect(ids).toContain("info"); // 0.15 > chemie 0.12
    expect(p.plan.subjects!.reduce((a, s) => a + s.budgetSeconds, 0)).toBe(900);
    expect(p.plan.subjects![0]!.name).toBe("Mathe LK");
    // Urgent subject gets more time.
    expect(p.plan.subjects![0]!.budgetSeconds).toBeGreaterThan(p.plan.subjects![2]!.budgetSeconds);
    expect(p.scores.find((s) => s.subject === "chemie")!.chosen).toBe(false);
    expect(p.backlog).toBe(1); // d1 of chemie waits
  });

  it("orders due stats lowest R first and skips stats that are not due", () => {
    const p = planDaily(input());
    const mathe = p.plan.items.filter((i) => i.subject === "mathe").map((i) => i.statIds[0]);
    expect(mathe).toEqual(["a1", "a2"]);
    expect(p.plan.items.some((i) => i.statIds.includes("a3"))).toBe(false);
  });

  it("boosts subjects that were not in the last 3 Dailys", () => {
    const recent = [["mathe", "bio", "info"], ["mathe", "bio", "info"]];
    const p = planDaily(input({ recentSubjects: recent }));
    expect(planSubjectIds(p.plan)).toContain("chemie");
    expect(p.scores.find((s) => s.subject === "chemie")!.boosted).toBe(true);
    expect(p.scores.find((s) => s.subject === "mathe")!.boosted).toBe(false);
  });

  it("adds at most newStatsPerDay new core stats per subject, in creation order", () => {
    const stats = [stat("a1", "mathe", 0.5), ...["n5", "n1", "n3", "n2", "n4"].map((id) => stat(id, "mathe", null, { order: id }))];
    const p = planDaily({ ...input(), stats, tasks: bankFor(stats) });
    expect(p.newStats).toEqual(["n1", "n2", "n3"]);
    expect(p.scores[0]!.fresh).toBe(5);
    expect(p.plan.items[0]!.statIds).toEqual(["a1"]); // due first
  });

  it("ignores detail stats and leaves room for one +30 s per subject", () => {
    const stats = Array.from({ length: 40 }, (_, i) => stat(`a${String(i).padStart(2, "0")}`, "mathe", 0.5 + i / 100));
    stats.push(stat("x1", "mathe", 0.1, { tier: "detail" }));
    const p = planDaily({ ...input(), stats, tasks: bankFor(stats, 30), settings: { ...settings, subjectsPerDaily: 1 } });
    const used = p.plan.items.reduce((a, i) => a + i.estSeconds, 0);
    expect(used).toBeLessThanOrEqual(900 - EXTEND_RESERVE_SECONDS);
    expect(p.plan.items).toHaveLength(29);
    expect(p.overflow).toHaveLength(11);
    expect(p.backlog).toBe(11);
    expect(p.plan.items.some((i) => i.statIds.includes("x1"))).toBe(false);
  });

  it("fills with shorter tasks when a long one doesn't fit", () => {
    const stats = [stat("a1", "mathe", 0.1), stat("a2", "mathe", 0.2), stat("a3", "mathe", 0.3)];
    const tasks = { mathe: [card("t1", ["a1"], 50), card("t2", ["a2"], 500), card("t3", ["a3"], 20)] };
    const p = planDaily({ ...input(), stats, tasks, settings: { ...settings, dailyMinutes: 2, subjectsPerDaily: 1 } });
    expect(p.plan.items.map((i) => i.task)).toEqual(["t1", "t3"]);
    expect(p.overflow).toEqual(["a2"]);
  });

  it("groups items by topic with topic budgets and names", () => {
    const stats = [
      stat("a1", "mathe", 0.1, { topic: "mathe/_/Analysis › Ableitung" }),
      stat("a2", "mathe", 0.2, { topic: "mathe/_/Stochastik" }),
      stat("a3", "mathe", 0.3, { topic: "mathe/_/Analysis › Ableitung" }),
      stat("a4", "mathe", 0.4, { topic: null }),
    ];
    const p = planDaily({ ...input(), stats, tasks: bankFor(stats), settings: { ...settings, subjectsPerDaily: 1 } });
    expect(p.plan.items.map((i) => i.statIds[0])).toEqual(["a1", "a3", "a2", "a4"]);
    expect(p.plan.subjects![0]!.topics).toEqual([
      { id: "mathe/_/Analysis › Ableitung", name: "Ableitung", budgetSeconds: 60 },
      { id: "mathe/_/Stochastik", name: "Stochastik", budgetSeconds: 30 },
      { id: "mathe/_none", name: "Ohne Thema", budgetSeconds: 30 },
    ]);
  });

  it("bundles stats of one topic into one task and requests generation for misses", () => {
    const stats = [stat("a1", "mathe", 0.1), stat("a2", "mathe", 0.2), stat("a3", "mathe", 0.3)];
    const tasks = { mathe: [card("pair", ["a1", "a2"], 40)] };
    const p = planDaily({ ...input(), stats, tasks, settings: { ...settings, subjectsPerDaily: 1 } });
    expect(p.plan.items).toHaveLength(1);
    expect(p.plan.items[0]!.statIds).toEqual(["a1", "a2"]);
    expect(p.generate).toContainEqual({ statId: "a3", level: 1, subject: "mathe" });
  });

  it("skips subjects without any task", () => {
    const stats = [stat("a1", "mathe", 0.1), stat("b1", "bio", 0.2)];
    const p = planDaily({ ...input(), stats, tasks: { bio: [card("t", ["b1"])] } });
    expect(planSubjectIds(p.plan)).toEqual(["bio"]);
    expect(p.plan.subjects![0]!.budgetSeconds).toBe(900);
    expect(p.generate.map((g) => g.statId)).toContain("a1");
  });

  it("respects the repeat window and flagged tasks", () => {
    const stats = [stat("a1", "mathe", 0.1)];
    const tasks = { mathe: [card("old", ["a1"]), card("bad", ["a1"]), card("ok", ["a1"])] };
    const at = new Date(2026, 9, 26, 4).getTime();
    const p = planDaily({ ...input(), stats, tasks, lastShown: new Map([["old", at - 86_400_000]]), flagged: new Set(["bad"]) });
    expect(p.plan.items.map((i) => i.task)).toEqual(["ok"]);
  });

  it("gives 25 % to the Wrap-Up focus and keeps those stats out of the subjects", () => {
    const base = input();
    const p = planDaily({ ...base, focus: { label: "Ableitungen", statIds: ["a3", "b1"] } });
    const focus = p.plan.subjects![0]!;
    expect(focus).toMatchObject({ id: FOCUS_SEGMENT, name: "Ableitungen", focus: true, budgetSeconds: 225 });
    const focusItems = p.plan.items.filter((i) => i.subject === FOCUS_SEGMENT).map((i) => i.statIds[0]);
    expect(focusItems).toEqual(["b1", "a3"]); // lowest R first, not-due stats included
    expect(p.plan.items.filter((i) => i.subject !== FOCUS_SEGMENT).some((i) => i.statIds.includes("b1"))).toBe(false);
    expect(p.plan.subjects!.reduce((a, s) => a + s.budgetSeconds, 0)).toBe(900);
    expect(planSubjectIds(p.plan)).not.toContain(FOCUS_SEGMENT);
  });

  it("drops an empty focus and gives its time back", () => {
    const p = planDaily({ ...input(), focus: { label: "nothing", statIds: ["unknown"] } });
    expect(p.plan.subjects!.some((s) => s.focus)).toBe(false);
  });

  it("returns an empty plan when nothing is due", () => {
    const p = planDaily({ ...input(), stats: [stat("a", "m", 0.99, { due: false })] });
    expect(p.plan.items).toEqual([]);
    expect(p.plan.subjects).toEqual([]);
    expect(p.backlog).toBe(0);
  });
});

describe("recentDailySubjects", () => {
  it("lists the last Dailys before the day, newest first, one per day", () => {
    const start = (day: string, subs: string[]): LogEvent => ({
      t: `${day}T10:00:00.000Z`,
      ev: "session_start",
      session: `daily-${day}`,
      plan: { kind: "daily", day, minutes: 15, items: [], subjects: subs.map((id) => ({ id, name: id, budgetSeconds: 1, topics: [] })) },
    });
    const ev = [start("2026-10-20", ["x"]), start("2026-10-21", ["a"]), start("2026-10-21", ["b"]), start("2026-10-22", ["c"]), start("2026-10-23", ["d"]), start("2026-10-24", ["e"])];
    expect(recentDailySubjects(ev, "2026-10-24")).toEqual([["d"], ["c"], ["b"]]);
  });
});

describe("planStats", () => {
  it("marks method and formula stats of a maths subject as calculation stats", () => {
    const base: Omit<AtomicStat, "id"> = { anchor: "", file: "f.md", text: "", kind: "methode", tier: "core", sourceHash: "", status: "active", created: "2026-10-01", subject: "mathe-lk" };
    const stats: AtomicStat[] = [
      { ...base, id: "s1" },
      { ...base, id: "s2", kind: "formel" },
      { ...base, id: "s3", kind: "begriff" },
      { ...base, id: "s4", subject: "biologie" },
    ];
    const ps = planStats(stats, replayLog([]), { at: new Date("2026-10-26T04:00:00"), retention: settings.retention });
    expect(ps.map((x) => x.calc)).toEqual([true, true, false, false]);
  });

  it("reads R, mastery and due from the replay; never-reviewed = new", () => {
    const base: Omit<AtomicStat, "id"> = { anchor: "", file: "f.md", text: "", kind: "begriff", tier: "core", sourceHash: "", status: "active", created: "2026-10-01", subject: "m" };
    const stats: AtomicStat[] = [
      { ...base, id: "s1" },
      { ...base, id: "s2" },
      { ...base, id: "s3", status: "orphaned" },
      { ...base, id: "s4", subject: undefined },
    ];
    const f = fsrs({ enable_fuzz: false });
    const c = f.next(createEmptyCard(new Date("2026-10-01T10:00:00Z")), new Date("2026-10-01T10:00:00Z"), 3).card;
    const snap = replayLog([], { seeds: new Map([["s1", c]]) });
    const ps = planStats(stats, snap, { at: new Date("2026-10-26T04:00:00"), retention: settings.retention, topicOf: () => "m/_/T" });
    expect(ps.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(ps[0]!.r).toBeGreaterThan(0);
    expect(ps[0]!.r).toBeLessThan(0.9);
    expect(ps[0]!.due).toBe(true);
    expect(ps[1]).toMatchObject({ r: null, due: false, mastery: 0, topic: "m/_/T" });
  });
});
