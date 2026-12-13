import { describe, expect, it } from "vitest";
import { HANDLE, HANDLE_TRAVEL, dragProgress, handlePosition, settleOpen } from "./sidebar-drag";

describe("sidebar slider", () => {
  it("dragging by the handle travel goes from closed to open, clamped", () => {
    expect(dragProgress(0, HANDLE_TRAVEL / 2)).toBeCloseTo(0.5);
    expect(dragProgress(0, HANDLE_TRAVEL * 3)).toBe(1);
    expect(dragProgress(1, -HANDLE_TRAVEL * 3)).toBe(0);
  });

  it("settles to the nearer end unless flicked", () => {
    expect(settleOpen(0.6, 0)).toBe(true);
    expect(settleOpen(0.4, 0)).toBe(false);
    expect(settleOpen(0.9, -2)).toBe(false);
    expect(settleOpen(0.1, 2)).toBe(true);
  });

  it("handle moves from the screen edge into the panel", () => {
    expect(handlePosition(0)).toEqual(HANDLE.closed);
    expect(handlePosition(1)).toEqual(HANDLE.open);
  });
});
