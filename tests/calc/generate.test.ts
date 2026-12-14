import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scanZeros, uncoveredFinals, verifyCalc } from "../../src/core/calc/check";
import { buildGenerateCalcPrompt, isCalcSubject, mapGeneratedCalc, runGenerateCalc } from "../../src/core/calc/generate";
import { evaluate, parseExpr } from "../../src/core/calc/expr";
import type { CalcPayload, Task } from "../../src/core/model/task";
import { GENERATE_CALC_SYSTEM, type GeneratedCalc } from "../../src/core/prompts/generate-calc";
import type { JobRecord } from "../../src/core/jobs/queue";
import type { AtomicStat } from "../../src/core/model/stat";
import { MemoryStorage } from "../../src/core/storage/memory";
import { TaskBank } from "../../src/core/tasks/bank";
import { CALC_JOB, GENERATE_JOB, TaskService } from "../../src/core/tasks/service";
import { fakeRouter } from "../stats/helpers";
import { setLang } from "../../src/core/i18n";

// The recordings were made with the German prompts, which systemIn() leaves unchanged.
beforeAll(() => setLang("de"));
afterAll(() => setLang("en"));

const fn = (src: string) => {
  const r = parseExpr(src);
  if (!r.ok) throw new Error(r.error);
  return (x: number) => evaluate(r.expr, { x });
};

const PQ: GeneratedCalc = {
  stats: ["s1"],
  level: 2,
  seconds: 240,
  question: "Bestimme die Nullstellen von $f(x) = x^2 - 6x + 5$.",
  variable: null,
  steps: [
    { text: "$p = -6$, $q = 5$", points: null, stats: null },
    { text: "$x_{1,2} = 3 \\pm \\sqrt{9 - 5}$", points: 2, stats: ["s1", "s9"] },
    { text: "$x_1 = 1$, $x_2 = 5$" },
  ],
  final: [
    { label: "x_1", value: 1, expr: null, tolerance: null, unit: null, set: "x" },
    { label: "x_2", value: 5, expr: null, tolerance: null, unit: null, set: "x" },
  ],
  checks: [{ kind: "root", f: "x^2 - 6x + 5", lhs: null, rhs: null, a: null, b: null, at: null, expr: null, final: [0, 1], diverges: null, side: null }],
  traps: ["Vorzeichen von p übersehen", " "],
  hints: ["Normalform?", "pq-Formel"],
};
const DERIV: GeneratedCalc = {
  stats: ["s2"],
  level: 1,
  seconds: 120,
  question: "Leite $f(x) = 3x^4 - 2x$ ab.",
  steps: [{ text: "$f'(x) = 12x^3 - 2$" }],
  final: [{ label: "f'(x)", expr: "12x^3 - 2" }],
  checks: [{ kind: "derivative", f: "3x^4 - 2x", final: [0] }],
  traps: [],
  hints: [],
};
const stat = (id: string, text: string) => ({ stat: { id, text, kind: "methode" as const, tier: "core" as const }, source: { file: "Fächer/Mathe/pq.md", headingPath: ["pq-Formel"], text: "x = -p/2 ± sqrt((p/2)^2 - q)" }, levels: [2] as const });

describe("zero scan and coverage", () => {
  it("finds simple, double and irrational zeros, not poles", () => {
    expect(scanZeros(fn("(x - 2)^2 (x + 1)")).map((z) => Math.round(z * 1e6) / 1e6)).toEqual([-1, 2]);
    expect(scanZeros(fn("(x - 1/3)^2"))).toHaveLength(1);
    expect(scanZeros(fn("x^2 + 1"))).toEqual([]);
    expect(scanZeros(fn("1/x"))).toEqual([]);
    expect(scanZeros(fn("x^2 - 2")).map((z) => Math.round(z * 1e6) / 1e6)).toEqual([-1.414214, 1.414214]);
    expect(scanZeros(fn("ln(x)")).map((z) => Math.round(z * 1e6) / 1e6)).toEqual([1]);
  });
  it("reports a zero the finals miss", () => {
    const p: CalcPayload = { question: "q", steps: [{ text: "s" }], final: [{ label: "x", value: 2 }], checks: [{ kind: "root", f: "x^2 - 4", final: [0] }] };
    expect(verifyCalc(p).map((i) => i.message)).toEqual([expect.stringContaining("another solution at ≈ -2")]);
    p.final.push({ label: "x_2", value: -2 });
    (p.checks![0] as { final: number[] }).final = [0, 1];
    expect(verifyCalc(p)).toEqual([]);
    // Rounded finals with a tolerance count.
    expect(verifyCalc({ question: "q", steps: [{ text: "s" }], final: [{ label: "a", value: 1.41, tolerance: 0.01 }, { label: "b", value: -1.41, tolerance: 0.01 }], checks: [{ kind: "solve", lhs: "x^2", rhs: "2", final: [0, 1] }] })).toEqual([]);
  });
  it("does not take a pole for a zero", () => {
    const pole: CalcPayload = { question: "q", steps: [{ text: "s" }], final: [{ label: "x", value: 2 }], checks: [{ kind: "root", f: "1/(x - 2)", final: [0] }] };
    expect(verifyCalc(pole).map((i) => i.message)).toEqual([expect.stringContaining("2 (final 0) is no solution")]);
    // A double zero with a decimal coefficient (eval task t04) is one.
    const twice: CalcPayload = { question: "q", steps: [{ text: "s" }], final: [{ label: "x_1", value: 0 }, { label: "x_2", value: 2 }], checks: [{ kind: "root", f: "-0.5*x^3+2*x^2-2*x", final: [0, 1] }] };
    expect(verifyCalc(twice)).toEqual([]);
  });

  it("lists finals no check names", () => {
    expect(uncoveredFinals({ question: "q", steps: [], final: [{ label: "a", value: 1 }, { label: "b", value: 2 }], checks: [{ kind: "value", expr: "1", final: 0 }] })).toEqual([1]);
  });
});

describe("generate_calc", () => {
  it("only Mathe counts as a calculation subject for now", () => {
    expect(["mathe-lk", "mathe", "mathematik", "wlr"].map(isCalcSubject)).toEqual([true, true, false, false]);
  });
  it("builds the prompt with temp ids, traps and the problems of a failed attempt", () => {
    const { prompt, ids } = buildGenerateCalcPrompt({ subject: "Mathe LK", stats: [stat("aaaaaa", "Kann die pq-Formel anwenden")], traps: ["Achtet auf Vorzeichen"], failed: new Map([["aaaaaa:2", ["final 1 is no solution"]]]) });
    expect(ids.get("s1")).toBe("aaaaaa");
    expect(prompt).toContain("[s1] Kann die pq-Formel anwenden (kind: methode, block: b1, levels: 2)");
    expect(prompt).toContain("failed the machine check: final 1 is no solution");
    expect(prompt).toContain("- Achtet auf Vorzeichen");
  });
  it("maps a checked task and rejects wrong or unchecked ones", () => {
    const ids = new Map([["s1", "aaaaaa"], ["s2", "bbbbbb"]]);
    const wrong = { ...PQ, final: [PQ.final[0]!, { ...PQ.final[1]!, value: 4 }] };
    const unchecked = { ...DERIV, checks: [] as GeneratedCalc["checks"] };
    const m = mapGeneratedCalc({ tasks: [PQ, wrong, DERIV, unchecked], skipped: [{ stat: "s2", level: 2, reason: "Beweis" }] }, ids, "2026-11-28T15:00:00Z");
    expect(m.tasks).toHaveLength(2);
    const t = m.tasks[0]!;
    expect(t).toMatchObject({ type: "calc", statIds: ["aaaaaa"], level: 2, source: "ai", created: "2026-11-28T15:00:00Z", estSeconds: 240 });
    expect(t.payload).toMatchObject({ family: "ai:aaaaaa:2", traps: ["Vorzeichen von p übersehen"], hints: ["Normalform?", "pq-Formel"] });
    // Step stats outside the task's own are dropped; points 1 is the default.
    expect((t.payload as CalcPayload).steps.map((s) => [s.points, s.statIds])).toEqual([[undefined, undefined], [2, ["aaaaaa"]], [undefined, undefined]]);
    expect(m.rejected.map((r) => [r.index, r.key])).toEqual([[1, "aaaaaa:2"], [3, "bbbbbb:1"]]);
    expect(m.rejected[0]!.problems.join(" ")).toMatch(/4 \(final 1\) is no solution|another solution at ≈ 5/);
    expect(m.skipped).toEqual([{ statId: "bbbbbb", level: 2, reason: "Beweis" }]);
  });
  it("asks once more for failed stat levels, then reports what is still missing", async () => {
    const wrong = { ...PQ, final: [PQ.final[0]!, { ...PQ.final[1]!, value: 4 }] };
    const { router, calls } = fakeRouter({ generate_calc: [{ tasks: [wrong], skipped: [{ stat: "s2", level: 2, reason: "nur Wissen" }] }, { tasks: [PQ], skipped: [] }] });
    const r = await runGenerateCalc(router, { subject: "Mathe LK", stats: [stat("aaaaaa", "pq-Formel"), stat("bbbbbb", "Begründen")] });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.system).toBe(GENERATE_CALC_SYSTEM);
    // The retry asks only for the failed one, with its problems; the skipped stat is not asked again.
    expect(calls[1]!.prompt).toContain("[s1] pq-Formel");
    expect(calls[1]!.prompt).not.toContain("Begründen");
    expect(calls[1]!.prompt).toContain("failed the machine check");
    expect(r.tasks.map((t) => t.statIds[0])).toEqual(["aaaaaa"]);
    expect(r.missing).toEqual([{ statId: "bbbbbb", level: 2 }]);

    const twice = fakeRouter({ generate_calc: [{ tasks: [wrong], skipped: [] }, { tasks: [wrong], skipped: [] }] });
    const r2 = await runGenerateCalc(twice.router, { subject: "Mathe LK", stats: [stat("aaaaaa", "pq-Formel")] });
    expect(twice.calls).toHaveLength(2);
    expect(r2.tasks).toEqual([]);
    expect(r2.missing).toEqual([{ statId: "aaaaaa", level: 2 }]);
    await expect(runGenerateCalc(fakeRouter({ generate_calc: [{ fail: "http" }] }).router, { subject: "Mathe LK", stats: [stat("aaaaaa", "pq")] })).rejects.toThrow(/generate_calc failed/);
  });
});

describe("TaskService: calc routing", () => {
  const st = (id: string, kind: AtomicStat["kind"], subject: string): AtomicStat => ({ id, anchor: `su-${id}`, file: "Fächer/Mathe/x.md", text: `Stat ${id}`, kind, tier: "core", sourceHash: "h", status: "active", created: "2026-11-01", subject });
  const stats = new Map([st("mmmmmm", "methode", "mathe-lk"), st("nnnnnn", "begriff", "mathe-lk"), st("bbbbbb", "methode", "biologie")].map((s) => [s.id, s]));
  const setup = (responses: unknown[]) => {
    const enqueued: { kind: string; payload?: unknown; bulk?: boolean }[] = [];
    const queue = { enqueue: async (j: { kind: string; payload?: unknown; bulk?: boolean }) => (enqueued.push(j), j as unknown as JobRecord) };
    const bank = new TaskBank(new MemoryStorage(), "lap");
    const { router, calls } = fakeRouter({ generate_calc: responses as never[] });
    const svc = new TaskService({ bank, router, queue: () => queue, stat: (id) => stats.get(id), source: () => null, knownTraps: () => ["Achtet auf Vorzeichen"] });
    return { svc, bank, enqueued, calls };
  };

  it("sends levels 1–2 of method stats in Mathe to generate_calc, everything else to generate_tasks", async () => {
    const { svc, enqueued } = setup([]);
    await svc.queueGenerate([
      { statId: "mmmmmm", levels: [0, 1, 2] },
      { statId: "nnnnnn", levels: [0, 1, 2] },
      { statId: "bbbbbb", levels: [1] },
    ]);
    expect(enqueued.map((j) => [j.kind, j.payload])).toEqual([
      [GENERATE_JOB, { subject: "mathe-lk", stats: [{ id: "mmmmmm", levels: [0] }, { id: "nnnnnn", levels: [0, 1, 2] }] }],
      [CALC_JOB, { subject: "mathe-lk", stats: [{ id: "mmmmmm", levels: [1, 2] }] }],
      [GENERATE_JOB, { subject: "biologie", stats: [{ id: "bbbbbb", levels: [1] }] }],
    ]);
    enqueued.length = 0;
    await svc.queueGenerate([{ statId: "mmmmmm", level: 2 }], false, { calc: false });
    expect(enqueued.map((j) => j.kind)).toEqual([GENERATE_JOB]);
  });

  it("stores the checked tasks and falls back to generate_tasks for the rest", async () => {
    const { svc, bank, enqueued, calls } = setup([{ tasks: [PQ], skipped: [] }, { tasks: [], skipped: [] }]);
    const job = { kind: CALC_JOB, payload: { subject: "mathe-lk", stats: [{ id: "mmmmmm", levels: [1, 2] }] } } as unknown as JobRecord;
    await svc.handlers()[CALC_JOB]!(job);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.prompt).toContain("- Achtet auf Vorzeichen");
    expect((await bank.load("mathe-lk")).tasks.map((t) => [t.type, t.level])).toEqual([["calc", 2]]);
    expect(enqueued.map((j) => [j.kind, j.payload])).toEqual([[GENERATE_JOB, { subject: "mathe-lk", stats: [{ id: "mmmmmm", levels: [1] }] }]]);
  });

  it("writes a Repeatly variant into the original's family and does not fall back", async () => {
    const { svc, bank, enqueued, calls } = setup([{ tasks: [{ ...PQ, question: "Bestimme die Nullstellen von $f(x) = x^2 - 6x + 5$ (neu)." }], skipped: [] }]);
    const original = { id: "pack-1", type: "calc", statIds: ["mmmmmm"], level: 2, estSeconds: 240, source: "pack", payload: { question: "Bestimme die Nullstellen von $g(x) = x^2 - 4x + 3$.", steps: [{ text: "pq-Formel" }], final: [{ label: "x_1", value: 1 }, { label: "x_2", value: 3 }], family: "pq-a" } } as unknown as Task;
    await bank.upsert("mathe-lk", [original]);
    const job = (await svc.queueCalcVariant(original))!;
    expect(enqueued[0]!.payload).toEqual({ subject: "mathe-lk", stats: [{ id: "mmmmmm", levels: [2] }], variantOf: "pack-1" });
    await svc.handlers()[CALC_JOB]!(job);
    expect(calls[0]!.prompt).toContain("VARIANT");
    expect(calls[0]!.prompt).toContain("x^2 - 4x + 3");
    const made = (await bank.load("mathe-lk")).tasks.filter((t) => t.id !== "pack-1");
    expect(made.map((t) => (t.payload as CalcPayload).family)).toEqual(["pq-a"]);

    const failing = setup([{ tasks: [], skipped: [] }, { tasks: [], skipped: [] }]);
    await failing.bank.upsert("mathe-lk", [original]);
    await failing.svc.handlers()[CALC_JOB]!({ kind: CALC_JOB, payload: { subject: "mathe-lk", stats: [{ id: "mmmmmm", levels: [2] }], variantOf: "pack-1" } } as unknown as JobRecord);
    expect(failing.enqueued).toEqual([]);
  });
});

