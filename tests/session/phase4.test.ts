import { describe, expect, it } from "vitest";
import type { LogEvent } from "../../src/core/model/log";
import type { SessionPlan } from "../../src/core/model/session";
import type { Task } from "../../src/core/model/task";
import { dayRecords, todoList } from "../../src/core/session/calendar";
import {
  EXPLAIN_PLACEHOLDER,
  SessionStore,
  VARIANT_PLACEHOLDER,
  bankExplain,
  buildFocus,
  buildRepeatly,
  calcVariant,
  extraTodoSources,
  offlineExplainTask,
  parseRunId,
  planFocus,
  planRepeatly,
  runId,
  sessionDays,
} from "../../src/core/session/extras";
import { calcFamily } from "../../src/core/calc/generate";
import { repeatlyOffer } from "../../src/core/session/results";
import type { RunnerState } from "../../src/core/session/runner";
import { planTestPrep, prepMinutesNeeded, prepWindowDays, type TestPrepInput } from "../../src/core/session/testprep";
import { MemoryStorage } from "../../src/core/storage/memory";
import { card, mc, settings, stat } from "./helpers";

const EXAM = { id: "2026-11-02 Informatik Systeme Test", date: "2026-11-02", subject: "info", scope: [] as string[] };

function prepInput(day: string, over: Partial<TestPrepInput> = {}): TestPrepInput {
  const stats = [
    stat("n1", "info", null),
    stat("n2", "info", null),
    stat("w1", "info", 0.6, { mastery: 0.2 }),
    stat("o1", "info", 0.95, { mastery: 0.8 }),
    stat("d1", "info", 0.9, { tier: "detail", mastery: 0.9 }),
    stat("x1", "info", null), // not in scope
  ];
  const tasks: Task[] = [];
  for (const s of stats) tasks.push(mc(`m0-${s.id}`, [s.id], 40, 0), card(`c1-${s.id}`, [s.id], 30, 1), mc(`m2-${s.id}`, [s.id], 60, 2));
  tasks.push({ id: "ex-n1", type: "explain", statIds: ["n1"], level: 0, estSeconds: 45, payload: { title: "n1", markdown: "lesson" }, source: "ai" });
  return {
    day,
    exam: { ...EXAM, scope: ["n1", "n2", "w1", "o1", "d1"] },
    stats,
    tasks: { info: tasks },
    settings,
    subjectName: "Informatik Systeme LK",
    ...over,
  };
}

describe("Test-Prep planner", () => {
  it("needs ~2 min per new, ~1 per weak, ~0.3 per okay stat (detail stats included) and sizes the window", () => {
    const p = planTestPrep(prepInput("2026-10-31"));
    expect(p.minutesNeeded).toBeCloseTo(2 + 2 + 1 + 0.3 + 0.3);
    expect(p.windowDays).toBe(2);
    expect(prepWindowDays(200, settings)).toBe(10);
    expect(prepWindowDays(1, settings)).toBe(2);
    expect(prepMinutesNeeded([{ r: null, mastery: 0 }])).toBe(2);
  });

  it("only plans inside the window (or once started), never on/after the exam day", () => {
    expect(planTestPrep(prepInput("2026-10-26")).plan).toBeNull();
    expect(planTestPrep(prepInput("2026-10-26", { started: true })).plan).not.toBeNull();
    expect(planTestPrep(prepInput("2026-11-02")).plan).toBeNull();
    const p = planTestPrep(prepInput("2026-10-31"));
    expect(p.plan?.kind).toBe("testprep");
    expect(p.title).toBe("Test Prep - Informatik Systeme LK");
    expect(p.plan?.id).toBe("testprep-2026-10-31-2026-11-02-informatik-systeme-test");
  });

  it("spreads the minutes over the days left and is deterministic", () => {
    const a = planTestPrep(prepInput("2026-10-31"));
    expect(a.plan!.minutes).toBe(Math.ceil(5.6 / 2));
    expect(planTestPrep(prepInput("2026-10-31"))).toEqual(a);
    const used = a.plan!.items.reduce((s, it) => s + it.estSeconds, 0);
    expect(used).toBeLessThanOrEqual(a.plan!.minutes * 60);
    expect(a.plan!.subjects![0]!.budgetSeconds).toBe(a.plan!.minutes * 60);
  });

  it("orders lessons + warm-up for new/weak stats first, level-2 tasks later", () => {
    const short: Task[] = [];
    for (const id of ["n1", "n2", "w1", "o1", "d1"]) short.push(mc(`m0-${id}`, [id], 10, 0), card(`c1-${id}`, [id], 10, 1), mc(`m2-${id}`, [id], 10, 2));
    short.push({ id: "ex-n1", type: "explain", statIds: ["n1"], level: 0, estSeconds: 10, payload: { title: "n1", markdown: "lesson" }, source: "ai" });
    const items = planTestPrep(prepInput("2026-10-31", { tasks: { info: short } })).plan!.items;
    const tasks = items.map((it) => it.task);
    expect(tasks[0]).toBe("ex-n1");
    // warm-up at the stats' level (new/weak → level 0) before any level-2 task; okay stats only get level 2.
    expect(tasks.slice(1, 4).sort()).toEqual(["m0-n1", "m0-n2", "m0-w1"]);
    expect(items.slice(4).every((it) => it.level === 2)).toBe(true);
    expect(tasks).toEqual(expect.arrayContaining(["m2-o1", "m2-d1"]));
    expect(tasks.indexOf("m2-o1")).toBeLessThan(tasks.indexOf("m2-n1"));
  });

  it("shrinks when the stats got better", () => {
    const bad = planTestPrep(prepInput("2026-10-31"));
    const good = planTestPrep(
      prepInput("2026-10-31", {
        stats: prepInput("x").stats.map((s) => ({ ...s, r: 0.95, mastery: 0.8 })),
      }),
    );
    expect(good.minutesNeeded).toBeLessThan(bad.minutesNeeded);
    expect(good.plan!.minutes).toBeLessThan(bad.plan!.minutes);
  });

  it("the day before: mixed recall of practised stats only, nothing new, no lessons", () => {
    const p = planTestPrep(prepInput("2026-11-01"));
    expect(p.lastDay).toBe(true);
    const ids = p.plan!.items.flatMap((it) => it.statIds);
    expect(ids).not.toContain("n1");
    expect(ids).not.toContain("n2");
    expect(p.plan!.items.some((it) => it.type === "explain")).toBe(false);
    expect(ids).toEqual(expect.arrayContaining(["w1", "o1", "d1"]));
  });
});

describe("Repeatly", () => {
  const tasks: Task[] = [mc("e0", ["s1"], 30, 0), card("e1", ["s1"], 30, 1), mc("e0b", ["s1"], 20, 0), mc("hard", ["s1"], 60, 2), card("other", ["s2"], 30, 1)];
  const offer = { tasks: [{ task: "hard", statIds: ["s1"], reason: "skip" as const }], statIds: ["s1"], fromSession: "daily-2026-10-26" };

  it("explain → 1–2 easier tasks → the skipped task again", () => {
    const s = buildRepeatly({ offer, day: "2026-10-27", tasks, now: new Date("2026-10-26T10:00:00Z") });
    expect(s.id).toBe("repeatly-daily-2026-10-26");
    expect(s.scheduledFor).toBe("2026-10-27");
    expect(s.items!.map((i) => i.task)).toEqual([EXPLAIN_PLACEHOLDER + "s1", "e0b", "e0", "hard"]);
  });

  it("uses the AI lesson when the bank has one, else an offline lesson from the note block", () => {
    const s = buildRepeatly({ offer, day: "2026-10-26", tasks, now: new Date("2026-10-26T10:00:00Z") });
    const source = { file: "Fächer/Info/Spiralmodell.md", headingPath: ["Phasen"], text: "Das Spiralmodell durchläuft Zyklen." };
    const offline = planRepeatly(s, "2026-10-26", (id) => bankExplain(id, tasks) ?? offlineExplainTask({ id, text: "Spiralmodell" }, source));
    expect(offline.plan.items[0]!.task).toBe("explain-offline-s1");
    expect(offline.tasks[0]!.payload).toMatchObject({ title: "Spiralmodell" });
    expect((offline.tasks[0]!.payload as { markdown: string }).markdown).toContain("Das Spiralmodell durchläuft Zyklen.");
    expect(offline.plan.id).toBe("repeatly-daily-2026-10-26--2026-10-26");
    expect(offline.plan.subjects![0]!.budgetSeconds).toBeGreaterThanOrEqual(offline.plan.items.reduce((a, i) => a + i.estSeconds, 0));
    const ai: Task = { id: "explain-s1-abc", type: "explain", statIds: ["s1"], level: 0, estSeconds: 40, payload: { title: "AI", markdown: "AI lesson" }, source: "ai" };
    const online = planRepeatly(s, "2026-10-26", (id) => bankExplain(id, [...tasks, ai]) ?? offlineExplainTask({ id, text: "x" }, null));
    expect(online.plan.items[0]!.task).toBe("explain-s1-abc");
  });

  it("offers a calculation with a wrong result again", () => {
    const item = (task: string, type: Task["type"]) => ({ task, statIds: ["s1"], estSeconds: 100, type, level: 2 as const });
    const state = {
      session: "daily-2026-10-26",
      plan: { items: [item("c1", "calc"), item("c2", "calc"), item("m1", "mc"), item("c3", "calc")] },
      outcomes: [
        { status: "answer", ms: 1, extended: false, score: 0.6 },
        { status: "answer", ms: 1, extended: false, score: 0.9 },
        { status: "answer", ms: 1, extended: false, score: 0 },
        { status: "skip", ms: 1, extended: false },
      ],
    } as unknown as RunnerState;
    expect(repeatlyOffer(state)!.tasks.map((x) => [x.task, x.reason])).toEqual([
      ["c1", "wrong"],
      ["c3", "skip"],
    ]);
  });

  it("brings a wrong calculation back as a variant of the same family, else the task itself", () => {
    const calc = (id: string, family: string | undefined, created: string): Task => ({
      id,
      type: "calc",
      statIds: ["s1"],
      level: 2,
      estSeconds: 240,
      created,
      source: "ai",
      payload: { question: `Q ${id}`, steps: [{ text: "s" }], final: [{ label: "x", value: 1 }], ...(family ? { family } : {}) },
    });
    const now = new Date("2026-10-26T10:00:00Z");
    const bank = [...tasks, calc("c1", "ai:s1:2", "2026-10-20T10:00:00Z")];
    const offerW = { tasks: [{ task: "c1", statIds: ["s1"], reason: "wrong" as const }], statIds: ["s1"], fromSession: "daily-2026-10-26" };
    const s = buildRepeatly({ offer: offerW, day: "2026-10-26", tasks: bank, now });
    expect(s.items!.at(-1)).toMatchObject({ task: VARIANT_PLACEHOLDER + "c1", type: "calc", level: 2 });
    const plan = (b: Task[]) =>
      planRepeatly(
        s,
        "2026-10-26",
        (id) => offlineExplainTask({ id, text: "x" }, null),
        (id) => {
          const of = b.find((x) => x.id === id);
          return of ? calcVariant(of, b, { now }) : null;
        },
      );
    expect(plan(bank).plan.items.at(-1)!.task).toBe("c1");
    // The newest task of the same family; another family does not count.
    const more = [calc("c2", "ai:s1:2", "2026-10-26T09:00:00Z"), calc("c3", "ai:s1:2", "2026-10-21T09:00:00Z"), calc("c4", "pq", "2026-10-26T09:30:00Z")];
    expect(plan([...bank, ...more]).plan.items.at(-1)!.task).toBe("c2");
    // A task without a family (from a pack): its generated variants get "of:<id>".
    expect(calcFamily(calc("p1", undefined, "2026-10-01"))).toBe("of:p1");
  });

  it("is stored as sessions/<id>.json", async () => {
    const store = new SessionStore(new MemoryStorage());
    const s = buildRepeatly({ offer, day: "2026-10-26", tasks, now: new Date("2026-10-26T10:00:00Z") });
    await store.put(s);
    expect(await store.get(s.id)).toEqual(s);
    expect((await store.list()).map((x) => x.id)).toEqual([s.id]);
  });
});

describe("Focus", () => {
  const now = new Date("2026-10-26T10:00:00Z");
  it("schedules now / a day, repeats N days, rejects past days and empty stats", () => {
    const f = buildFocus({ statIds: ["s1", "s1", "s2"], label: "Spiralmodell", when: "now", today: "2026-10-26", now });
    expect(f.scheduledFor).toBe("2026-10-26");
    expect(f.statIds).toEqual(["s1", "s2"]);
    const r = buildFocus({ statIds: ["s1"], label: "X", when: "2026-10-28", repeatDays: 3, today: "2026-10-26", now });
    expect(sessionDays(r, "2026-10-26")).toEqual(["2026-10-28", "2026-10-29", "2026-10-30"]);
    expect(() => buildFocus({ statIds: ["s1"], label: "X", when: "2026-10-20", today: "2026-10-26", now })).toThrow();
    expect(() => buildFocus({ statIds: [], label: "X", when: "now", today: "2026-10-26", now })).toThrow();
  });

  it("plans strictly the chosen stats, all levels, easiest first", () => {
    const f = buildFocus({ statIds: ["s1", "s2"], label: "Spiral", when: "now", today: "2026-10-26", now });
    const tasks = [mc("a0", ["s1"], 30, 0), card("a1", ["s1"]), mc("a2", ["s1"], 60, 2), card("b1", ["s2"]), card("z", ["s3"])];
    const plan = planFocus({ session: f, day: "2026-10-26", stats: [stat("s1", "info", null), stat("s2", "info", 0.5), stat("s3", "info", 0.1)], tasks, now });
    expect(plan.kind).toBe("focus");
    expect(plan.items.map((i) => i.task)).toEqual(["a0", "a1", "b1", "a2"]);
    expect(plan.id).toBe(runId(f.id, "2026-10-26"));
    expect(parseRunId(plan.id!)).toEqual({ session: f.id, day: "2026-10-26" });
  });
});

describe("TO-DO list with Phase 4 sources", () => {
  const now = new Date("2026-10-26T10:00:00Z");
  const settingsT = { dailyMinutes: 15, wrapUpWeekday: 6 };
  const focus = buildFocus({ statIds: ["s1"], label: "Spiralmodell", when: "now", repeatDays: 2, today: "2026-10-26", now });
  const rep = buildRepeatly({
    offer: { tasks: [{ task: "t", statIds: ["s1"], reason: "skip" }], statIds: ["s1"], fromSession: "daily-2026-10-25" },
    day: "2026-10-27",
    tasks: [card("t", ["s1"])],
    now,
  });
  const prepPlan = (day: string) => [planTestPrep(prepInput(day, { started: true }))];

  it("merges Daily, Test-Prep (minutes), Repeatly, Focus into Today/Tomorrow", () => {
    const sources = extraTodoSources({ events: [], sessions: [focus, rep], testPrep: prepPlan, today: "2026-10-26", focusMinutes: () => 7 });
    const [today, tomorrow] = todoList({ today: "2026-10-26", events: [], settings: settingsT, sources });
    expect(today!.items.map((i) => i.kind)).toEqual(["daily", "testprep", "focus"]);
    expect(today!.items[1]!.title).toBe("Test Prep - Informatik Systeme LK");
    expect(today!.items[1]!.minutes).toBeGreaterThan(0);
    expect(today!.items[2]).toMatchObject({ title: "Focus - Spiralmodell", minutes: 7, sessionId: runId(focus.id, "2026-10-26") });
    expect(tomorrow!.items.map((i) => i.kind)).toEqual(["daily", "testprep", "repeatly", "focus"]);
  });

  it("marks finished runs done and counts them as extra sessions (brightest square)", () => {
    const id = runId(focus.id, "2026-10-26");
    const plan: SessionPlan = { kind: "focus", day: "2026-10-26", id, minutes: 3, items: [] };
    const daily: SessionPlan = { kind: "daily", day: "2026-10-26", id: "daily-2026-10-26", minutes: 15, items: [] };
    const t = "2026-10-26T10:00:00.000Z";
    const events: LogEvent[] = [
      { ev: "session_start", t, session: "daily-2026-10-26", plan: daily },
      { ev: "session_end", t, session: "daily-2026-10-26", completed: true },
      { ev: "session_start", t, session: id, plan },
      { ev: "session_end", t, session: id, completed: true },
    ] as LogEvent[];
    const sources = extraTodoSources({ events, sessions: [focus], today: "2026-10-26" });
    const [today] = todoList({ today: "2026-10-26", events, settings: settingsT, sources });
    expect(today!.items.find((i) => i.kind === "focus")).toMatchObject({ done: true, minutes: 3 });
    expect(dayRecords(events).get("2026-10-26")!.level).toBe(4);
  });
});
