import { describe, expect, it } from "vitest";
import type { Task, TaskLevel } from "../../src/core/model/task";
import { levelFor, permutation, presentTask, selectTasks, toOriginal } from "../../src/core/tasks/select";
import { gradeTask } from "../../src/core/tasks/grade";

const NOW = new Date("2026-10-25T12:00:00Z");
const DAY = 86_400_000;
const t = (id: string, statIds: string[], level: TaskLevel, type: Task["type"] = "mc"): Task =>
  ({ id, type, statIds, level, estSeconds: 20, source: "ai", payload: { question: "q", options: ["a", "b", "c"], correct: [0] } }) as Task;
const seq = (...xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length]!;
};

describe("levelFor", () => {
  it("uses the thresholds", () => {
    expect([0, 0.39, 0.4, 0.69, 0.7, 1].map((m) => levelFor(m))).toEqual([0, 0, 1, 1, 2, 2]);
    expect(levelFor(0.5, { level1: 0.6, level2: 0.9 })).toBe(0);
  });
});

describe("selectTasks", () => {
  it("gives calculation stats a calc task, from level 1 on even while they want level 0", () => {
    const tasks = [t("mc0", ["a"], 0), t("cloze1", ["a"], 1), t("calc1", ["a"], 1, "calc"), t("short2", ["b"], 2), t("calc2", ["b"], 2, "calc"), t("mc0c", ["c"], 0)];
    const s = selectTasks(
      [
        { id: "a", mastery: 0, calc: true },
        { id: "b", mastery: 0.9, calc: true },
        { id: "c", mastery: 0, calc: false },
      ],
      tasks,
      { now: NOW, random: seq(0.5) },
    );
    expect(s.picks.map((p) => p.task.id)).toEqual(["calc1", "calc2", "mc0c"]);
    expect(s.picks[0]).toMatchObject({ wanted: 0, fallback: false });
    expect(s.generate).toEqual([]);
  });

  it("asks for a calc task when a calculation stat has none unused, and takes another task meanwhile", () => {
    const tasks = [t("mc0", ["a"], 0), t("calc1", ["a"], 1, "calc"), t("cloze1", ["b"], 1)];
    const lastShown = new Map([["calc1", NOW.getTime() - DAY]]);
    const s = selectTasks(
      [
        { id: "a", mastery: 0.1, calc: true },
        { id: "b", mastery: 0.5, calc: true },
      ],
      tasks,
      { now: NOW, lastShown, random: seq(0.5) },
    );
    expect(s.picks.map((p) => p.task.id)).toEqual(["mc0", "cloze1"]);
    expect(s.generate).toEqual([
      { statId: "a", level: 1 },
      { statId: "b", level: 1 },
    ]);
  });

  it("keeps the exam's pack tasks before calc tasks (Test-Prep)", () => {
    const tasks = [{ ...t("pack1", ["a"], 1), source: "pack" } as Task, t("calc1", ["a"], 1, "calc")];
    const s = selectTasks([{ id: "a", mastery: 0.5, calc: true }], tasks, { now: NOW, prefer: (x) => x.source === "pack", random: seq(0.5) });
    expect(s.picks[0]!.task.id).toBe("pack1");
  });

  it("picks the wanted level and prefers tasks covering several due stats of the topic", () => {
    const tasks = [t("single", ["a"], 1), t("pair", ["a", "b"], 1), t("cross", ["a", "c"], 1), t("l0", ["a"], 0)];
    const due = [
      { id: "a", mastery: 0.5, topic: "T" },
      { id: "b", mastery: 0.5, topic: "T" },
      { id: "c", mastery: 0.5, topic: "U" },
    ];
    const s = selectTasks(due, tasks, { now: NOW, random: seq(0.5) });
    expect(s.picks[0]).toMatchObject({ statIds: ["a", "b"], wanted: 1, fallback: false });
    expect(s.picks[0]!.task.id).toBe("pair");
    // c is not covered by a remaining task at its level (cross still has c).
    expect(s.picks[1]!.task.id).toBe("cross");
    expect(s.generate).toEqual([]);
  });

  it("falls back one level and asks for generation; level 0 may use level 1", () => {
    const tasks = [t("l1", ["a"], 1), t("l0", ["b"], 0)];
    const s = selectTasks(
      [
        { id: "a", mastery: 0.8 },
        { id: "b", mastery: 0.5 },
        { id: "c", mastery: 0.1 },
        { id: "d", mastery: 0 },
      ],
      [...tasks, t("c1", ["c"], 1)],
      { now: NOW },
    );
    expect(s.picks.map((p) => [p.task.id, p.fallback])).toEqual([
      ["l1", true],
      ["l0", true],
      ["c1", true],
    ]);
    expect(s.generate).toEqual([
      { statId: "a", level: 2 },
      { statId: "b", level: 1 },
      { statId: "c", level: 0 },
      { statId: "d", level: 0 },
    ]);
    expect(s.uncovered).toEqual(["d"]);
    // Two levels below is not used.
    expect(selectTasks([{ id: "a", mastery: 0.9 }], [t("x", ["a"], 0)], { now: NOW }).picks).toEqual([]);
  });

  it("skips flagged, recently shown, unlinked, explain and excluded tasks; respects max", () => {
    const tasks = [t("flag", ["a"], 0), t("recent", ["a"], 0), t("old", ["a"], 0), t("free", [], 0), t("lesson", ["b"], 0, "explain"), t("ex", ["b"], 0)];
    const s = selectTasks([{ id: "a", mastery: 0 }, { id: "b", mastery: 0 }], tasks, {
      now: NOW,
      flagged: new Set(["flag"]),
      lastShown: new Map([
        ["recent", NOW.getTime() - 6 * DAY],
        ["old", NOW.getTime() - 7 * DAY],
      ]),
      exclude: new Set(["ex"]),
    });
    expect(s.picks.map((p) => p.task.id)).toEqual(["old"]);
    expect(s.uncovered).toEqual(["b"]);
    expect(selectTasks([{ id: "a", mastery: 0 }, { id: "b", mastery: 0 }], [t("x", ["a"], 0), t("y", ["b"], 0)], { now: NOW, max: 1 }).picks).toHaveLength(1);
    expect(selectTasks([{ id: "a", mastery: 0 }], [t("recent", ["a"], 0)], { now: NOW, repeatDays: 3, lastShown: new Map([["recent", NOW.getTime() - 4 * DAY]]) }).picks).toHaveLength(1);
  });

  it("repeats a recently shown task only when the stat has nothing else (oldest first), and asks for new ones", () => {
    const lastShown = new Map([
      ["r1", NOW.getTime() - 1 * DAY],
      ["r2", NOW.getTime() - 2 * DAY],
      ["flag", NOW.getTime() - 3 * DAY],
    ]);
    const s = selectTasks([{ id: "a", mastery: 0 }], [t("r1", ["a"], 0), t("r2", ["a"], 1), t("flag", ["a"], 0)], { now: NOW, lastShown, flagged: new Set(["flag"]) });
    expect(s.picks.map((p) => [p.task.id, p.fallback])).toEqual([["r2", true]]);
    expect(s.generate).toEqual([{ statId: "a", level: 0 }]);
    expect(s.uncovered).toEqual([]);
  });
});

describe("presentTask", () => {
  it("permutation is a permutation", () => {
    expect(permutation(5, seq(0.3, 0.9, 0.1, 0.5)).sort()).toEqual([0, 1, 2, 3, 4]);
  });
  it("shuffles mc options; answers map back to the original index", () => {
    const task = t("m", ["a"], 0);
    const p = presentTask(task, seq(0)); // j = 0 every time
    expect([...p.order].sort()).toEqual([0, 1, 2]);
    const shownAt = p.order.indexOf(0);
    expect(gradeTask(task, { type: "mc", selected: toOriginal(p, [shownAt]) }).score).toBe(1);
    expect(toOriginal(p, [-1])).toEqual([-1]);
  });
  it("never shows an order task already solved", () => {
    const task = { ...t("o", ["a"], 1), type: "order", payload: { prompt: "p", steps: ["1", "2", "3"] } } as Task;
    const p = presentTask(task, () => 0.999); // identity permutation every time
    expect(p.order).not.toEqual([0, 1, 2]);
    expect(presentTask({ ...t("f", ["a"], 1), type: "flashcard", payload: { front: "f", back: "b" } } as Task).order).toEqual([]);
  });
});
