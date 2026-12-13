// Geometry and gesture math of the Home sidebar slider (plan §8.1). Plain TS, unit-tested.
// All numbers are canvas pixels measured in Homepage-sidebar-retracted.png / -extended.png.

/** Panel box when open: left 29, top 26, 478 x 1028. */
export const PANEL = { left: 29, top: 26, width: 478, height: 1028 } as const;

/** Slider handle (6 x 224 bar): at the screen edge when closed, inside the panel's right edge when open. */
export const HANDLE = {
  width: 6,
  height: 224,
  closed: { x: 8, y: 428 },
  open: { x: 493, y: 385 },
} as const;

/** How far the handle travels; dragging it by this many canvas px goes from closed to open. */
export const HANDLE_TRAVEL = HANDLE.open.x - HANDLE.closed.x;

/** Shift of the center column (logo, title, quote, cards) and of the prompt box when the sidebar is open. */
export const CENTER_SHIFT = { x: 191, y: 7 } as const;
export const PROMPT_SHIFT = { x: 241, y: 12 } as const;

/** Panel offset when closed: fully off the canvas, including its left margin. */
export const PANEL_HIDDEN_X = -(PANEL.left + PANEL.width + 12);

/** Pointer movement (canvas px) below which a press on the handle counts as a tap. */
export const TAP_SLOP = 6;

/** A flick faster than this (canvas px per ms) decides the direction regardless of position. */
export const FLICK_SPEED = 0.5;

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Progress (0 = closed, 1 = open) while dragging: start progress + drag distance along the handle's travel. */
export function dragProgress(startProgress: number, dxCanvas: number): number {
  return clamp01(startProgress + dxCanvas / HANDLE_TRAVEL);
}

/** Where the sidebar settles when the finger lifts: a flick wins, otherwise the nearer end. */
export function settleOpen(progress: number, velocityCanvasPerMs: number): boolean {
  if (velocityCanvasPerMs > FLICK_SPEED) return true;
  if (velocityCanvasPerMs < -FLICK_SPEED) return false;
  return progress >= 0.5;
}

/** Handle position at a given progress (it slides from the screen edge into the panel). */
export function handlePosition(progress: number): { x: number; y: number } {
  return {
    x: lerp(HANDLE.closed.x, HANDLE.open.x, progress),
    y: lerp(HANDLE.closed.y, HANDLE.open.y, progress),
  };
}
