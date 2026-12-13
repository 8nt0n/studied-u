import { describe, expect, it } from "vitest";
import { fallbackLine, jobsLine, monthLabel, usageLine } from "./format";

describe("settings format", () => {
  const s = { fallbacks: 3, byReason: { timeout: 1, http_error: 2 }, bySubject: {}, calls: 14, inTokens: 61_200, outTokens: 840, costUsd: 0.0774 };
  it("formats the AI month summary", () => {
    expect(monthLabel("2026-10")).toBe("October 2026");
    expect(usageLine(s)).toBe("14 calls · 61k in / 840 out tokens · about $0.08");
    expect(fallbackLine(s)).toBe("3 fallbacks (2 HTTP error, 1 timeout)");
    expect(usageLine({ ...s, calls: 0 })).toBe("No AI calls yet.");
    expect(jobsLine({ running: null, queued: 2, failed: 1, waitingUntil: null })).toBe("2 queued · 1 failed");
  });
});
