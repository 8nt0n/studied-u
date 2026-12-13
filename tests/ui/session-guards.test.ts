import { describe, expect, it } from "vitest";
import { inputBlocked } from "../../src/ui/session/guards";

describe("inputBlocked (review fix: no Skip while the AI grades)", () => {
  it("blocks the clock, Skip and +30 s while busy, during feedback and on the results", () => {
    expect(inputBlocked({ feedback: null, busy: false, results: null })).toBe(false);
    expect(inputBlocked({ feedback: null, busy: true, results: null })).toBe(true);
    expect(inputBlocked({ feedback: {}, busy: false, results: null })).toBe(true);
    expect(inputBlocked({ feedback: null, busy: false, results: {} })).toBe(true);
  });
});
