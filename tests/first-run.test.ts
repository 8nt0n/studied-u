import { describe, expect, it } from "vitest";
import { firstRunStep } from "../src/core/first-run";

const base = { stats: 0, pendingReview: 0, hasKey: false, isMain: false };

describe("firstRunStep", () => {
  it("walks key, main device, extraction, review", () => {
    expect(firstRunStep(base)?.id).toBe("key");
    expect(firstRunStep({ ...base, hasKey: true })?.id).toBe("main");
    expect(firstRunStep({ ...base, hasKey: true, isMain: true })?.id).toBe("extract");
    expect(firstRunStep({ ...base, hasKey: true, isMain: true, pendingReview: 2 })?.id).toBe("review");
  });

  it("disappears with the first stat", () => {
    expect(firstRunStep({ ...base, stats: 1 })).toBeNull();
  });

  it("offers Review only where accepting is allowed", () => {
    expect(firstRunStep({ ...base, hasKey: true, pendingReview: 3 })?.id).toBe("main");
  });
});
