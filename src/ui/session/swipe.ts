// Tap vs. swipe on the "Time's almost up" toast (plan §6.6: tap = +30 s, swipe = hide). Distances are in
// canvas px (pointer deltas divided by the canvas scale), so the gesture feels the same at every size.

export const SWIPE = {
  /** Up to this far it is still a tap. */
  tapSlop: 10,
  /** A slow drag must go at least this far to dismiss. */
  dismissDistance: 120,
  /** A quick flick dismisses from flickDistance on, at >= flickSpeed px/ms. */
  flickDistance: 40,
  flickSpeed: 0.5,
} as const;

export type Gesture = "tap" | "dismiss" | "cancel";

/** Sideways (either way) or downwards dismisses; up or a short wobble snaps back. */
export function classifyGesture(dx: number, dy: number, durationMs: number): Gesture {
  if (Math.hypot(dx, dy) <= SWIPE.tapSlop) return "tap";
  const sideways = Math.abs(dx) >= Math.abs(dy);
  const distance = sideways ? Math.abs(dx) : dy;
  if (distance <= 0) return "cancel";
  const speed = distance / Math.max(1, durationMs);
  if (distance >= SWIPE.dismissDistance) return "dismiss";
  if (distance >= SWIPE.flickDistance && speed >= SWIPE.flickSpeed) return "dismiss";
  return "cancel";
}

/** How the toast follows the finger while dragging: free sideways/down, resisted upwards. */
export function dragOffset(dx: number, dy: number): { x: number; y: number; opacity: number } {
  const y = dy >= 0 ? dy : dy / 4;
  const distance = Math.max(Math.abs(dx), Math.max(0, dy));
  return { x: dx, y, opacity: Math.max(0.2, 1 - distance / 400) };
}
