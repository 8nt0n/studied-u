import { describe, expect, it } from "vitest";
import { classifyGesture, dragOffset } from "./swipe";

describe("toast gestures", () => {
  it("treats a short touch as a tap", () => {
    expect(classifyGesture(0, 0, 80)).toBe("tap");
    expect(classifyGesture(6, -5, 300)).toBe("tap");
  });

  it("dismisses a long drag sideways or down", () => {
    expect(classifyGesture(160, 10, 600)).toBe("dismiss");
    expect(classifyGesture(-200, 30, 900)).toBe("dismiss");
    expect(classifyGesture(20, 130, 700)).toBe("dismiss");
  });

  it("dismisses a quick flick", () => {
    expect(classifyGesture(60, 5, 80)).toBe("dismiss");
    expect(classifyGesture(60, 5, 400)).toBe("cancel");
  });

  it("snaps back on short drags and upward swipes", () => {
    expect(classifyGesture(50, 0, 500)).toBe("cancel");
    expect(classifyGesture(0, -150, 200)).toBe("cancel");
  });

  it("follows the finger and fades", () => {
    expect(dragOffset(100, 0)).toEqual({ x: 100, y: 0, opacity: 0.75 });
    expect(dragOffset(0, -40).y).toBe(-10);
    expect(dragOffset(-1000, 0).opacity).toBe(0.2);
  });
});
