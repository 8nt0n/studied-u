import { getContext, setContext } from "svelte";
import type { CanvasFit } from "./scale";

const CANVAS_KEY = Symbol("studied-u.canvas");

/** Live view of the current canvas fit (reactive getter, set by Canvas.svelte). */
export interface CanvasInfo {
  readonly fit: CanvasFit;
}

export function setCanvasInfo(info: CanvasInfo): void {
  setContext(CANVAS_KEY, info);
}

/**
 * Current scale/offset of the 1920x1080 stage. Screens need it only for raw pointer math
 * (e.g. dragging the sidebar slider: canvas px = client px / fit.scale); layout itself is plain px.
 */
/** Like getCanvasInfo(), but undefined outside <Canvas> (for parts that also render on their own). */
export function findCanvasInfo(): CanvasInfo | undefined {
  return getContext<CanvasInfo | undefined>(CANVAS_KEY);
}

/** True while the phone stage is up (beta.7): the parts of the Daily switch to their phone layout. Reactive getter. */
export function phoneLayout(): { readonly on: boolean } {
  const info = findCanvasInfo();
  return {
    get on() {
      return !!info?.fit.phone;
    },
  };
}

export function getCanvasInfo(): CanvasInfo {
  const info = getContext<CanvasInfo | undefined>(CANVAS_KEY);
  if (!info) throw new Error("[studied-u] getCanvasInfo() called outside <Canvas>");
  return info;
}
