import { describe, expect, it } from "vitest";
import type { RoutedResult } from "../../src/core/ai/router";
import { checkFinals } from "../../src/core/calc/finals";
import { capButton, findExcerpt, gradeCalc, hintCap, mapCalcSteps, mapFirstError, scoreCalc, type StepVerdict } from "../../src/core/calc/grade";
import type { CalcPayload } from "../../src/core/model/task";
import { buildGradeCalcPrompt, type GradeCalcResponse } from "../../src/core/prompts/grade-calc";
import { validateTask } from "../../src/core/tasks/validate";
import { rateTask } from "../../src/core/fsrs/rating";
import { gradeTask } from "../../src/core/tasks/grade";

const P: CalcPayload = {
  question: "Bestimme $f'(x)$ und die Extremstellen von $f(x) = 2x^3 - 6x + 1$.",
  steps: [
    { text: "$f'(x) = 6x^2 - 6$", statIds: ["su-abl"] },
    { text: "$f'(x) = 0 \\Rightarrow x^2 = 1$", points: 2, statIds: ["su-ext"] },
    { text: "$x_1 = -1$, $x_2 = 1$", statIds: ["su-ext"] },
  ],
  final: [
    { label: "f'(x)", expr: "6x^2 - 6" },
    { label: "x_1", value: -1, set: "x" },
    { label: "x_2", value: 1, set: "x" },
  ],
  checks: [
    { kind: "derivative", f: "2x^3 - 6x + 1", final: 0 },
    { kind: "root", f: "6x^2 - 6", final: [1, 2] },
  ],
};
const IDS = ["su-abl", "su-ext"];

const v = (...xs: StepVerdict[]) => xs;
const finals = (...t: string[]) => checkFinals(P.final, t);

describe("scoreCalc", () => {
  it("all right = 1, parts per stat", () => {
    const s = scoreCalc(P, IDS, v("ok", "ok", "ok"), finals("6x^2-6", "1", "-1"), { hints: 0, aiFinalCorrect: true });
    expect(s).toEqual({ score: 1, parts: { "su-abl": 1, "su-ext": 1 }, caps: [] });
  });

  it("weights steps by points; other methods count", () => {
    const s = scoreCalc(P, IDS, v("ok", "wrong", "other"), finals("", "", ""), { hints: 0, aiFinalCorrect: true });
    expect(s.score).toBe(0.5);
    expect(s.parts).toEqual({ "su-abl": 1, "su-ext": 0.333 });
  });

  it("a wrong result field caps at 60 %, even when the AI says it is right", () => {
    const s = scoreCalc(P, IDS, v("ok", "ok", "ok"), finals("6x^2-6", "1", "2"), { hints: 0, aiFinalCorrect: true });
    expect(s.score).toBe(0.6);
    expect(s.caps).toEqual(["final"]);
    // The derivative step was right: its stat keeps its own part.
    expect(s.parts["su-abl"]).toBe(1);
  });

  it("without filled fields the AI's finalCorrect decides", () => {
    expect(scoreCalc(P, IDS, v("ok", "ok", "ok"), finals("", "", ""), { hints: 0, aiFinalCorrect: false }).score).toBe(0.6);
    expect(scoreCalc(P, IDS, v("ok", "ok", "ok"), finals("", "", ""), { hints: 0, aiFinalCorrect: true }).score).toBe(1);
  });

  it("hints cap the score and every part", () => {
    const s = scoreCalc(P, IDS, v("ok", "ok", "ok"), finals("6x^2-6", "-1", "1"), { hints: 1, aiFinalCorrect: true });
    expect(s.score).toBe(0.75);
    expect(s.caps).toEqual(["hints"]);
    expect(s.parts).toEqual({ "su-abl": 0.75, "su-ext": 0.75 });
    expect(hintCap(2)).toBe(0.5);
    expect(hintCap(5)).toBe(0);
  });

  it("right results with weak working still get half", () => {
    const s = scoreCalc(P, IDS, v("missing", "missing", "ok"), finals("6x^2-6", "-1", "1"), { hints: 0, aiFinalCorrect: true });
    expect(s.score).toBe(0.5);
  });
});

describe("mapping the AI answer", () => {
  const r: GradeCalcResponse = {
    steps: [
      { id: "s1", verdict: "ok" },
      { id: "[s3]", verdict: "wrong", note: " Vorzeichen " },
      { id: "s9", verdict: "ok" },
    ],
    finalCorrect: false,
    firstError: { excerpt: "x = 2", category: "Quatsch" as never, explanation: " Falsch umgeformt. " },
    feedback: "f",
  };
  it("skipped steps are missing, unknown categories become sonstiges", () => {
    expect(mapCalcSteps(P, r)).toEqual([{ verdict: "ok" }, { verdict: "missing" }, { verdict: "wrong", note: "Vorzeichen" }]);
    expect(mapFirstError(r)).toEqual({ excerpt: "x = 2", category: "sonstiges", explanation: "Falsch umgeformt." });
    expect(mapFirstError({ ...r, firstError: null })).toBeNull();
  });

  it("finds the excerpt in the working, also with other spacing", () => {
    const w = "f'(x) = 6x^2 - 6\nx^2 = -1";
    expect(findExcerpt(w, "x^2 = -1")).toEqual({ start: 17, end: 25 });
    expect(findExcerpt(w, "x^2=-1")).toEqual({ start: 17, end: 25 });
    expect(findExcerpt(w, "y = 3")).toBeNull();
    expect(findExcerpt(w, "")).toBeNull();
  });

  it("the prompt has steps, finals, traps, fields and the working", () => {
    const prompt = buildGradeCalcPrompt({ ...P, traps: ["Faktor 3 vergessen"] }, "f'(x) = 6x^2", [{ label: "x_1", typed: "2", state: "wrong" }]);
    expect(prompt).toContain("[s2] (2 P)");
    expect(prompt).toContain("- f'(x) = 6x^2 - 6");
    expect(prompt).toContain("Faktor 3 vergessen");
    expect(prompt).toContain('- x_1: "2" → wrong');
    expect(prompt).toContain("<<<\nf'(x) = 6x^2\n>>>");
  });
});

const router = (value: GradeCalcResponse | null, calls: unknown[] = []) => ({
  async generateJSON<T>(job: string, req: unknown): Promise<RoutedResult<T>> {
    calls.push({ job, req });
    if (!value) return { ok: false, reason: "network", detail: "down", attempts: [] } as unknown as RoutedResult<T>;
    return { ok: true, value, attempts: [] } as unknown as RoutedResult<T>;
  },
});

describe("gradeCalc", () => {
  const ok: GradeCalcResponse = {
    steps: [
      { id: "s1", verdict: "ok" },
      { id: "s2", verdict: "wrong" },
      { id: "s3", verdict: "ok" },
    ],
    finalCorrect: false,
    firstError: { excerpt: "x^2 = -1", category: "Vorzeichen", explanation: "Vorzeichen." },
    feedback: "  Fast.  ",
  };

  it("uses the grade_calc job and scores deterministically", async () => {
    const calls: { job: string }[] = [];
    const g = await gradeCalc(router(ok, calls), P, IDS, { working: "f'(x) = 6x^2 - 6\nx^2 = -1", finals: ["6x^2-6", "", ""], hints: 0 });
    expect(calls.map((c) => c.job)).toEqual(["grade_calc"]);
    if (!g.ok) throw new Error("graded");
    expect(g.score).toBe(0.5);
    expect(g.feedback).toBe("Fast.");
    expect(g.firstError?.category).toBe("Vorzeichen");
    expect(g.finals.map((f) => f.state)).toEqual(["ok", "empty", "empty"]);
  });

  it("no working: no AI call, half for right results", async () => {
    const calls: unknown[] = [];
    const g = await gradeCalc(router(ok, calls), P, IDS, { working: "  ", finals: ["6x^2-6", "1", "-1"], hints: 0 });
    expect(calls).toHaveLength(0);
    expect(g.ok && g.score).toBe(0.5);
    const none = await gradeCalc(router(ok), P, IDS, { working: "", finals: ["6x^2-6", "1", "3"], hints: 0 });
    expect(none.ok && none.score).toBe(0);
  });

  it("falls back to self-rating with capped buttons", async () => {
    const g = await gradeCalc(router(null), P, IDS, { working: "x", finals: ["", "", ""], hints: 0 });
    expect(g.ok).toBe(false);
    expect(!g.ok && g.maxButton).toBe(4);
    const h = await gradeCalc(router(null), P, IDS, { working: "x", finals: ["", "", ""], hints: 2 });
    expect(!h.ok && h.maxButton).toBe(1);
    const w = await gradeCalc(router(null), P, IDS, { working: "x", finals: ["1", "", ""], hints: 0 });
    expect(!w.ok && w.maxButton).toBe(2);
    expect([capButton(1), capButton(0.9), capButton(0.75), capButton(0.5)]).toEqual([4, 3, 2, 1]);
  });
});

describe("calc tasks in the bank", () => {
  const task = { id: "c1", type: "calc", level: 2, statIds: IDS, estSeconds: 300, payload: P };

  it("a checked task is valid", () => {
    expect(validateTask(task)).toEqual([]);
  });

  it("rejects a wrong reference, a final with both value and expr, foreign step stats", () => {
    const wrongRef = { ...task, payload: { ...P, final: [{ label: "f'(x)", expr: "6x^2 + 6" }, ...P.final.slice(1)] } };
    expect(validateTask(wrongRef).join()).toContain("derivative");
    const both = { ...task, payload: { ...P, final: [{ label: "x", value: 1, expr: "1" }] } };
    expect(validateTask(both).join()).toContain("exactly one of value / expr");
    const foreign = { ...task, statIds: ["su-abl"] };
    expect(validateTask(foreign).join()).toContain("step 1 names stat su-ext");
    const badCheck = { ...task, payload: { ...P, checks: [{ kind: "root", f: "x" }] } };
    expect(validateTask(badCheck).length).toBeGreaterThan(0);
    expect(validateTask({ ...task, payload: { ...P, hints: ["a", "b", "c", "d"] } }).length).toBeGreaterThan(0);
  });

  it("offline self-rating: the button is the rating", () => {
    const t = task as unknown as Parameters<typeof gradeTask>[0];
    const r = gradeTask(t, { type: "calc", button: 2 });
    expect(r.button).toBe(2);
    expect(rateTask({ type: "calc", statIds: IDS, outcome: { score: r.score, ms: 1000 }, button: 2 })).toEqual({ "su-abl": 2, "su-ext": 2 });
    // Online: the part scores rate each stat.
    expect(rateTask({ type: "calc", statIds: IDS, outcome: { score: 0.6, ms: 1000 }, partScores: { "su-abl": 1, "su-ext": 0.33 } })).toEqual({ "su-abl": 3, "su-ext": 1 });
  });
});
