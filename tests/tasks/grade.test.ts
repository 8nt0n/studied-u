import { describe, expect, it } from "vitest";
import type { Task } from "../../src/core/model/task";
import { rateTask } from "../../src/core/fsrs/rating";
import { gradeCloze, gradeMatch, gradeMc, gradeNumeric, gradeOrder, gradeTask, parseNumbers, ResponseTypeError } from "../../src/core/tasks/grade";
import { editDistance, matchText, normalizeAnswer } from "../../src/core/tasks/text";

const base = { id: "t1", statIds: ["a", "b"], level: 1 as const, estSeconds: 30, source: "ai" as const };

describe("normalization", () => {
  it("folds case, umlauts, whitespace and punctuation", () => {
    expect(normalizeAnswer("  Flüssigkeit. ")).toBe("fluessigkeit");
    expect(normalizeAnswer("FLUESSIGKEIT")).toBe("fluessigkeit");
    expect(normalizeAnswer("Straße")).toBe(normalizeAnswer("Strasse"));
    expect(normalizeAnswer("Ökosystem")).toBe("oekosystem");
    expect(normalizeAnswer("RAID  1 – Spiegelung")).toBe("raid 1-spiegelung");
    expect(normalizeAnswer("Äpfel", { caseSensitive: true })).toBe("Aepfel");
    expect(normalizeAnswer("über")).toBe("ueber"); // decomposed ü
  });
  it("matches variants and spots near misses", () => {
    expect(matchText("spiegelung", ["Mirroring", "Spiegelung"]).correct).toBe(true);
    expect(matchText("Spiegelng", ["Spiegelung"])).toEqual({ correct: false, near: true });
    expect(matchText("Bit", ["Bat"])).toEqual({ correct: false, near: false }); // too short for typo tolerance
    expect(matchText("", ["x"]).correct).toBe(false);
    expect(editDistance("kitten", "sitting")).toBe(3);
    expect(editDistance("abc", "abcdefgh", 2)).toBe(3);
  });
});

describe("mc", () => {
  const p = { question: "?", options: ["A", "B", "C", "D"], correct: [2] };
  it("single answer is all or nothing", () => {
    expect(gradeMc(p, [2]).score).toBe(1);
    expect(gradeMc(p, [1]).score).toBe(0);
    expect(gradeMc(p, [2, 1]).score).toBe(0);
  });
  it("select-all gives partial credit minus wrong picks", () => {
    const m = { ...p, correct: [0, 2] };
    expect(gradeMc(m, [0, 2]).score).toBe(1);
    expect(gradeMc(m, [0]).score).toBe(0.5);
    expect(gradeMc(m, [0, 1]).score).toBe(0);
    expect(gradeMc(m, [0, 2]).items).toEqual([true, true, true, true]);
  });
});

describe("cloze", () => {
  const p = { text: "RAID {{0}} spiegelt, RAID {{1}} verteilt.", gaps: [{ answer: "1" }, { answer: "0", variants: ["null"] }] };
  it("grades per gap with variants", () => {
    expect(gradeCloze(p, ["1", "Null"]).score).toBe(1);
    expect(gradeCloze(p, ["1", "5"]).score).toBe(0.5);
    expect(gradeCloze(p, []).score).toBe(0);
  });
  it("respects caseSensitive", () => {
    expect(gradeCloze({ text: "{{0}}", gaps: [{ answer: "pH" }], caseSensitive: true }, ["PH"]).score).toBe(0);
    expect(gradeCloze({ text: "{{0}}", gaps: [{ answer: "pH" }] }, ["PH"]).score).toBe(1);
  });
});

describe("match", () => {
  const p = { pairs: [{ left: "A", right: "1" }, { left: "B", right: "2" }, { left: "C", right: "3" }, { left: "D", right: "4" }] };
  it("grades per pair", () => {
    expect(gradeMatch(p, [0, 1, 2, 3]).score).toBe(1);
    expect(gradeMatch(p, [1, 0, 2, 3]).score).toBe(0.5);
    expect(gradeMatch(p, [0, -1, 9]).items).toEqual([true, false, false, false]);
  });
  it("treats pairs with the same right side as interchangeable", () => {
    expect(gradeMatch({ pairs: [{ left: "A", right: "x" }, { left: "B", right: "x" }] }, [1, 0]).score).toBe(1);
  });
  it("gives each stat its own pairs' score", () => {
    const t: Task = { ...base, type: "match", payload: { pairs: p.pairs.map((x, i) => ({ ...x, statId: i < 2 ? "a" : "b" })) } };
    const g = gradeTask(t, { type: "match", assign: [0, 1, 3, 2] });
    expect(g.score).toBe(0.5);
    expect(g.parts).toEqual({ a: 1, b: 0 });
    expect(rateTask({ type: "match", statIds: t.statIds, outcome: { score: g.score, ms: 1000 }, partScores: g.parts })).toEqual({ a: 3, b: 1 });
  });
});

describe("order", () => {
  const p = { prompt: "?", steps: ["a", "b", "c", "d", "e"] };
  it("partial credit by longest correct run", () => {
    expect(gradeOrder(p, [0, 1, 2, 3, 4]).score).toBe(1);
    expect(gradeOrder(p, [1, 0, 2, 3, 4]).score).toBe(0.8);
    expect(gradeOrder(p, [4, 3, 2, 1, 0]).score).toBe(0.2);
    expect(gradeOrder(p, [0, 2, 3, 4, 1]).score).toBe(0.8); // one step moved
    expect(gradeOrder(p, [0, 0, 1]).score).toBe(0.4); // broken response
  });
});

describe("numeric", () => {
  it("parses German number formats and sets", () => {
    expect(parseNumbers("x=2; x=-3")).toEqual([2, -3]);
    expect(parseNumbers("x₁ = 2, x₂ = −3")).toEqual([2, -3]);
    expect(parseNumbers("x1=2,5 und x2=-1/2")).toEqual([2.5, -0.5]);
    expect(parseNumbers("±2")).toEqual([2, -2]);
    expect(parseNumbers("L = {2; -3}")).toEqual([2, -3]);
    expect(parseNumbers("2, 5")).toEqual([2, 5]);
    expect(parseNumbers("f(x) = 4")).toEqual([4]);
  });
  it("grades with tolerance, sets in any order", () => {
    expect(gradeNumeric({ question: "?", answers: [2, -3], set: true }, "x=-3; x=2").score).toBe(1);
    expect(gradeNumeric({ question: "?", answers: [2, -3], set: true }, "x=2").score).toBe(0.5);
    expect(gradeNumeric({ question: "?", answers: [2, -3], set: true }, "2; -3; 7").score).toBeCloseTo(2 / 3);
    expect(gradeNumeric({ question: "?", answers: [3.14], tolerance: 0.01 }, "3,141").score).toBe(1);
    expect(gradeNumeric({ question: "?", answers: [3.14], tolerance: 0.01 }, "3,2").score).toBe(0);
    expect(gradeNumeric({ question: "?", answers: [5] }, "5 6").score).toBe(0);
    expect(gradeNumeric({ question: "?", answers: [5] }, "keine Ahnung").score).toBe(0);
  });
});

describe("gradeTask", () => {
  it("flashcard and offline short answers use the button", () => {
    const t: Task = { ...base, type: "flashcard", payload: { front: "f", back: "b" } };
    expect(gradeTask(t, { type: "flashcard", button: 2 })).toMatchObject({ score: 0.6, button: 2, parts: { a: 0.6, b: 0.6 } });
    const s: Task = { ...base, type: "short", payload: { question: "q", rubric: ["x"], modelAnswer: "m" } };
    expect(gradeTask(s, { type: "short", button: 4 }).score).toBe(1);
  });
  it("label grades per box with per-stat parts", () => {
    const t: Task = {
      ...base,
      type: "label",
      payload: { image: "i.png", boxes: [{ x: 0, y: 0, w: 0.1, h: 0.1, answer: "Zellkern", statId: "a" }, { x: 0.5, y: 0.5, w: 0.1, h: 0.1, answer: "Vakuole", variants: ["Zellsaftvakuole"], statId: "b" }] },
    };
    const g = gradeTask(t, { type: "label", boxes: ["zellkern", "Vakuol"] });
    expect(g).toMatchObject({ score: 0.5, parts: { a: 1, b: 0 }, near: [false, true] });
  });
  it("html, explain and type mismatch", () => {
    const h: Task = { ...base, type: "html", payload: { html: "<p>" } };
    expect(gradeTask(h, { type: "html", correct: 3, total: 4 }).score).toBe(0.75);
    const e: Task = { ...base, type: "explain", payload: { title: "t", markdown: "m".repeat(30) } };
    expect(gradeTask(e, { type: "explain" }).ungraded).toBe(true);
    expect(() => gradeTask(h, { type: "mc", selected: [] })).toThrow(ResponseTypeError);
  });
});

describe("numeric: units and powers of ten (review fix)", () => {
  it("drops a unit's superscript power", () => {
    expect(parseNumbers("12 cm²")).toEqual([12]);
    expect(parseNumbers("V = 8 m³")).toEqual([8]);
    expect(parseNumbers("a = 9,81 m/s²")).toEqual([9.81]);
    expect(parseNumbers("a = 9,81 m/s^2")).toEqual([9.81]);
    expect(gradeNumeric({ answers: [12] } as never, "12 cm²").score).toBe(1);
  });
  it("reads a · 10^b as one number", () => {
    expect(parseNumbers("1,5 · 10^3")).toEqual([1500]);
    expect(parseNumbers("1.5×10⁻³")).toEqual([0.0015]);
    expect(parseNumbers("2*10^(-4)")).toEqual([0.0002]);
    expect(parseNumbers("1,5e3")).toEqual([1500]);
    expect(parseNumbers("x=2; x=-3")).toEqual([2, -3]);
  });
});
