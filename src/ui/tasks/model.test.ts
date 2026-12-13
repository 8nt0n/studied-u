import { describe, expect, it } from "vitest";
import { validateTask } from "../../core/tasks";
import { DEMO_TASKS } from "../fake/session";
import {
  assignPair,
  dropIndex,
  feedbackHoldMs,
  formatNumber,
  gradeAnswer,
  labelOrder,
  moveItem,
  numericAnswerText,
  parseHtmlResult,
  presentFor,
  shiftWhileDragging,
  splitCloze,
  splitMath,
  texToText,
  submitInput,
  verdict,
  verdictText,
} from "./model";

const task = (type: string) => DEMO_TASKS.find((t) => t.type === type)!;

describe("demo tasks", () => {
  it("has one valid task of every type", () => {
    expect(new Set(DEMO_TASKS.map((t) => t.type)).size).toBe(12);
    for (const t of DEMO_TASKS) expect(validateTask(t), t.id).toEqual([]);
  });
});

describe("text", () => {
  it("splits inline and display math", () => {
    expect(splitMath("f(x) = $x^2$ und $$\\int x$$ kostet \\$5")).toEqual([
      { kind: "text", text: "f(x) = " },
      { kind: "math", tex: "x^2", display: false },
      { kind: "text", text: " und " },
      { kind: "math", tex: "\\int x", display: true },
      { kind: "text", text: " kostet $5" },
    ]);
    expect(splitMath("only $5")).toEqual([{ kind: "text", text: "only $5" }]);
  });

  it("turns simple TeX into readable text", () => {
    expect(texToText("f(x) = \\frac{x^2 - x - 6}{x + 1}")).toBe("f(x) = (x² − x − 6)/(x + 1)");
    expect(texToText("\\frac{p(x)}{q(x)}")).toBe("(p(x))/(q(x))");
    expect(texToText("x_{1,2} = \\pm\\sqrt{4}")).toBe("x1,2 = ±√4");
    expect(texToText("e^{2x} \\cdot a^{-1}")).toBe("e^(2x) · a⁻¹");
  });

  it("splits cloze gaps", () => {
    expect(splitCloze("A {{0}} b {{1}}.")).toEqual([
      { kind: "text", text: "A " },
      { kind: "gap", gap: 0 },
      { kind: "text", text: " b " },
      { kind: "gap", gap: 1 },
      { kind: "text", text: "." },
    ]);
  });
});

describe("order drag", () => {
  it("moves and finds the drop row", () => {
    expect(moveItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(dropIndex(1, 80, 76, 5)).toBe(2);
    expect(dropIndex(1, -500, 76, 5)).toBe(0);
    expect(dropIndex(1, 30, 76, 5)).toBe(1);
    expect(dropIndex(3, 900, 76, 5)).toBe(4);
  });

  it("shifts the rows in between", () => {
    expect([0, 1, 2, 3].map((i) => shiftWhileDragging(i, 0, 2))).toEqual([0, -1, -1, 0]);
    expect([0, 1, 2, 3].map((i) => shiftWhileDragging(i, 3, 1))).toEqual([0, 1, 1, 0]);
  });
});

describe("match pairs", () => {
  it("keeps every right side next to one left side", () => {
    let a = [-1, -1, -1];
    a = assignPair(a, 0, 2);
    expect(a).toEqual([2, -1, -1]);
    a = assignPair(a, 1, 2);
    expect(a).toEqual([-1, 2, -1]);
    a = assignPair(a, 1, 2);
    expect(a).toEqual([-1, -1, -1]);
  });
});

describe("html results", () => {
  it("reads the quiz message", () => {
    expect(parseHtmlResult({ type: "studiedu:result", correct: 3, total: 4 })).toEqual({ correct: 3, total: 4, done: false });
    expect(parseHtmlResult({ type: "studiedu:result", correct: 4, total: 4 })?.done).toBe(true);
    expect(parseHtmlResult({ type: "studiedu:result", correct: 1, total: 3, done: true })?.done).toBe(true);
    expect(parseHtmlResult({ type: "other", correct: 1, total: 1 })).toBeNull();
    expect(parseHtmlResult({ type: "studiedu:result", correct: 1, total: 0 })).toBeNull();
    expect(parseHtmlResult("x")).toBeNull();
  });

  it("reads kit items: counts from the items, only an explicit done finishes", () => {
    const items = [
      { stat: "a", correct: true },
      { stat: "b", correct: false },
      { correct: true },
      { stat: "c", correct: "yes" },
    ];
    expect(parseHtmlResult({ type: "studiedu:result", correct: 99, total: 5, items })).toEqual({
      correct: 2,
      total: 5,
      done: false,
      items: [
        { stat: "a", correct: true },
        { stat: "b", correct: false },
        { stat: "", correct: true },
      ],
    });
    // One right answer of a kit quiz is not the end (old quizzes: correct >= total means done).
    expect(parseHtmlResult({ type: "studiedu:result", correct: 1, total: 1, items: [{ stat: "a", correct: true }] })?.done).toBe(false);
    expect(parseHtmlResult({ type: "studiedu:result", correct: 1, total: 1, done: true, items: [{ stat: "a", correct: true }] })?.done).toBe(true);
    // A runaway quiz is capped.
    const many = Array.from({ length: 900 }, () => ({ stat: "a", correct: true }));
    expect(parseHtmlResult({ type: "studiedu:result", total: 1e9, items: many })?.total).toBe(500);
  });
});

describe("grading glue and feedback", () => {
  it("grades responses and builds runner input", () => {
    const mc = task("mc");
    const r = gradeAnswer(mc, { response: { type: "mc", selected: [0] } });
    expect(r.score).toBe(1);
    expect(verdict("mc", r)).toBe("correct");
    expect(submitInput(r)).toMatchObject({ score: 1 });
    const ex = gradeAnswer(task("explain"), { response: { type: "explain" } });
    expect(submitInput(ex)).toEqual({ score: 1, ratings: {} });
    expect(verdict("explain", ex)).toBe("none");
    const fc = gradeAnswer(task("flashcard"), { response: { type: "flashcard", button: 2 } });
    expect(verdict("flashcard", fc)).toBe("none");
    expect(submitInput(fc).button).toBe(2);
  });

  it("names partial and wrong answers", () => {
    const g = gradeAnswer(task("numeric"), { response: { type: "numeric", text: "x = 3" } });
    expect(verdict("numeric", g)).toBe("partial");
    expect(verdictText("partial", g)).toBe("Partly right · 50 %");
    // beta.7: no graded feedback moves on by itself (time to read it and to flag the task).
    for (const t of ["mc", "cloze", "match", "order", "numeric", "label", "html"] as const)
      for (const v of ["correct", "partial", "wrong"] as const) expect(feedbackHoldMs(t, v)).toBeNull();
    expect(feedbackHoldMs("numeric", "none")).toBe(0);
  });

  it("keeps AI feedback on free text until Next, a self-rating moves on at once", () => {
    for (const v of ["correct", "partial", "wrong"] as const) expect(feedbackHoldMs("short", v)).toBeNull();
    expect(feedbackHoldMs("short", "none")).toBe(0);
  });

  it("formats numbers the German way", () => {
    expect(formatNumber(2.5)).toBe("2,5");
    expect(formatNumber(-3)).toBe("−3");
    expect(numericAnswerText({ question: "", answers: [3, -2], set: true, tolerance: 0.1, unit: "m" })).toBe("3; −2 (±0,1) m");
  });

  it("shuffles the same way for the same session", () => {
    const o = task("order");
    expect(presentFor(o, "s1").order).toEqual(presentFor(o, "s1").order);
    expect(presentFor(o, "s1").order).not.toEqual([0, 1, 2, 3, 4]);
    expect([...labelOrder(task("label"), "s1")].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
