// Pure math for the fixed 1920x1080 canvas (plan §1 "The canvas"). No DOM access here, so it is unit-tested.

export const CANVAS_WIDTH = 1920;
export const CANVAS_HEIGHT = 1080;

export interface CanvasFit {
  /** Factor applied to the 1920x1080 stage: min(w / 1920, h / 1080). 0 while the container has no size yet. */
  scale: number;
  /** Size of the scaled stage in container pixels. */
  width: number;
  height: number;
  /** Left/top offset that centers the stage (black letterbox around it), rounded to whole pixels. */
  offsetX: number;
  offsetY: number;
  /** Container is taller than wide: the UI shows "Rotate your tablet" instead of the stage (not on the phone stage). */
  portrait: boolean;
  /** The phone stage (computePhoneFit): screens with a phone layout use it. Unset = the 1920x1080 stage. */
  phone?: boolean;
  /** Design size of the phone stage (the 1920x1080 stage leaves these unset). */
  stageWidth?: number;
  stageHeight?: number;
}

export function computeFit(
  containerWidth: number,
  containerHeight: number,
  canvasWidth: number = CANVAS_WIDTH,
  canvasHeight: number = CANVAS_HEIGHT,
): CanvasFit {
  const w = Number.isFinite(containerWidth) ? Math.max(0, containerWidth) : 0;
  const h = Number.isFinite(containerHeight) ? Math.max(0, containerHeight) : 0;
  if (w === 0 || h === 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return { scale: 0, width: 0, height: 0, offsetX: 0, offsetY: 0, portrait: false };
  }
  const scale = Math.min(w / canvasWidth, h / canvasHeight);
  const width = canvasWidth * scale;
  const height = canvasHeight * scale;
  return {
    scale,
    width,
    height,
    offsetX: Math.round((w - width) / 2),
    offsetY: Math.round((h - height) / 2),
    portrait: h > w,
  };
}

/** Phone stage (beta.7): a portrait phone gets a stage this many design px wide; its height follows the container. */
export const PHONE_WIDTH = 600;
/** A portrait container narrower than this (container px) counts as a phone; a tablet in portrait keeps "Rotate". */
export const PHONE_MAX_WIDTH = 760;

export function isPhoneContainer(containerWidth: number, containerHeight: number): boolean {
  return containerWidth > 0 && containerHeight > containerWidth && containerWidth < PHONE_MAX_WIDTH;
}

/**
 * The phone stage: PHONE_WIDTH design px wide and scaled to the container's width (a 390 px phone: 0.65, about the
 * tablet's 0.667, so text keeps its size), as tall as the container. No letterbox.
 */
export function computePhoneFit(containerWidth: number, containerHeight: number): CanvasFit {
  const w = Number.isFinite(containerWidth) ? Math.max(0, containerWidth) : 0;
  const h = Number.isFinite(containerHeight) ? Math.max(0, containerHeight) : 0;
  const scale = w === 0 || h === 0 ? 0 : w / PHONE_WIDTH;
  return { scale, width: w, height: h, offsetX: 0, offsetY: 0, portrait: true, phone: true, stageWidth: PHONE_WIDTH, stageHeight: scale ? h / scale : 0 };
}

/**
 * Converts a point in container/client pixels (e.g. a PointerEvent relative to the canvas host)
 * into canvas pixels. Use it for drag gestures such as the sidebar slider.
 */
export function toCanvasPoint(fit: CanvasFit, x: number, y: number): { x: number; y: number } {
  if (fit.scale === 0) return { x: 0, y: 0 };
  return { x: (x - fit.offsetX) / fit.scale, y: (y - fit.offsetY) / fit.scale };
}

/** Gap (container px) kept between a focused input and the top edge of the soft keyboard. */
export const KEYBOARD_MARGIN = 16;

/**
 * True when a height change looks like the soft keyboard (or Obsidian's keyboard handling) squeezing the
 * container: the width is unchanged and the height dropped by more than 20 %. Only meaningful while a text
 * field inside the canvas has focus (Canvas.svelte checks that), so a same-width split screen still rescales.
 */
export function isKeyboardSqueeze(stable: { width: number; height: number }, width: number, height: number): boolean {
  return stable.width > 0 && Math.abs(width - stable.width) < 1 && height < stable.height * 0.8;
}

/**
 * Fit while the soft keyboard is open (spike 1): keep the scale and horizontal offset from before the keyboard
 * opened (no shrinking UI) and move the stage up just enough that the focused field, given in canvas px,
 * ends KEYBOARD_MARGIN above the visible bottom (`visibleHeight`, container px). Never moves the field's top out
 * of view and never moves the stage down.
 */
export function keyboardFit(
  stable: CanvasFit,
  visibleHeight: number,
  field: { top: number; bottom: number },
  margin: number = KEYBOARD_MARGIN,
): CanvasFit {
  if (stable.scale === 0) return stable;
  const wanted = visibleHeight - margin - field.bottom * stable.scale;
  const topLimit = margin - field.top * stable.scale;
  const offsetY = Math.round(Math.min(stable.offsetY, Math.max(wanted, topLimit)));
  return { ...stable, offsetY };
}
