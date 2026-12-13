import { describe, expect, it } from "vitest";
import { AGAIN, EASY, GOOD, HARD, rateExamScore, rateOutcome, rateTask } from "../../src/core/fsrs/rating";

const base = { ms: 30_000, limitMs: 60_000, extended: false, level: 1 as const };

describe("rateOutcome (plan §5.2)", () => {
  it("skipped and timed out → Again, whatever the score", () => {
    expect(rateOutcome({ ...base, score: 1, skipped: true })).toBe(AGAIN);
    expect(rateOutcome({ ...base, score: 1, timedOut: true })).toBe(AGAIN);
  });
  it("score < 60 % → Again", () => {
    expect(rateOutcome({ ...base, score: 0.59 })).toBe(AGAIN);
    expect(rateOutcome({ ...base, score: 0 })).toBe(AGAIN);
    expect(rateOutcome({ ...base, score: NaN })).toBe(AGAIN);
  });
  it("60–89 % → Hard", () => {
    expect(rateOutcome({ ...base, score: 0.6 })).toBe(HARD);
    expect(rateOutcome({ ...base, score: 0.89 })).toBe(HARD);
  });
  it("≥ 90 % only with the +30 s → Hard", () => {
    expect(rateOutcome({ ...base, score: 1, extended: true, ms: 80_000 })).toBe(HARD);
    expect(rateOutcome({ ...base, score: 1, extended: true, ms: 10_000 })).toBe(HARD);
  });
  it("≥ 90 % within the time → Good", () => {
    expect(rateOutcome({ ...base, score: 0.9 })).toBe(GOOD);
    expect(rateOutcome({ ...base, score: 1, ms: 60_000 })).toBe(GOOD);
    expect(rateOutcome({ score: 1, ms: 5_000 })).toBe(GOOD); // no limit known → no Easy
  });
  it("over the limit (+ extension) without a timeout event → Again", () => {
    expect(rateOutcome({ ...base, score: 1, ms: 61_000 })).toBe(AGAIN);
    expect(rateOutcome({ ...base, score: 1, extended: true, ms: 91_000 })).toBe(AGAIN);
  });
  it("≥ 90 % in under half the time → Easy only on level 2", () => {
    expect(rateOutcome({ ...base, score: 0.95, ms: 29_999, level: 2 })).toBe(EASY);
    expect(rateOutcome({ ...base, score: 0.95, ms: 30_000, level: 2 })).toBe(GOOD);
    expect(rateOutcome({ ...base, score: 0.95, ms: 10_000, level: 1 })).toBe(GOOD);
    expect(rateOutcome({ ...base, score: 0.95, ms: 10_000, level: 2, extended: true })).toBe(HARD);
  });
});

describe("rateTask", () => {
  it("flashcard → the user's button for every stat", () => {
    expect(rateTask({ type: "flashcard", statIds: ["a", "b"], outcome: { score: 0, ms: 1 }, button: EASY })).toEqual({ a: EASY, b: EASY });
  });
  it("skipped flashcard → Again despite a button", () => {
    expect(rateTask({ type: "flashcard", statIds: ["a"], outcome: { score: 0, ms: 1, skipped: true }, button: GOOD })).toEqual({ a: AGAIN });
  });
  it("tasks with parts rate each stat by its own parts", () => {
    const r = rateTask({ type: "match", statIds: ["a", "b", "c"], outcome: { ...base, score: 0.7 }, partScores: { a: 1, b: 0.5 } });
    expect(r).toEqual({ a: GOOD, b: AGAIN, c: HARD });
  });
  it("other tasks give all stats the same rating", () => {
    expect(rateTask({ type: "mc", statIds: ["a", "b"], outcome: { ...base, score: 1 } })).toEqual({ a: GOOD, b: GOOD });
  });
});

describe("rateExamScore", () => {
  it("maps exam results without time rules", () => {
    expect(rateExamScore(0.3)).toBe(AGAIN);
    expect(rateExamScore(0.75)).toBe(HARD);
    expect(rateExamScore(0.95)).toBe(GOOD);
  });
});

describe("self-rated short answers (review fix)", () => {
  it("use the pressed button like a flashcard", () => {
    const outcome = { score: 1, ms: 10_000, limitMs: 60_000, level: 1 as const };
    expect(rateTask({ type: "short", statIds: ["s"], outcome, button: EASY })).toEqual({ s: EASY });
    expect(rateTask({ type: "short", statIds: ["s"], outcome: { ...outcome, ms: 90_000 }, button: GOOD })).toEqual({ s: GOOD });
    expect(rateTask({ type: "short", statIds: ["s"], outcome: { ...outcome, skipped: true }, button: EASY })).toEqual({ s: AGAIN });
  });
});
