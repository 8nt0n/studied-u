<!--
  "Time's almost up" toast of TODO-notification.png, bottom right of the task square.
  Tap = top up +30 s (once per task), swipe sideways or down = hide it (plan §6.6).
  Pointer events + pointer capture, so it works with touch on the tablet and with the mouse on the PC.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { cubicOut } from "svelte/easing";
  import { phoneLayout } from "../canvas-context";
  import { getCanvasInfo } from "../canvas-context";
  import Emoji from "../shared/Emoji.svelte";
  import { classifyGesture, dragOffset } from "./swipe";

  interface Props {
    secondsLeft: number;
    onTopUp: () => void;
    onDismiss: () => void;
  }

  let { secondsLeft, onTopUp, onDismiss }: Props = $props();
  const phone = phoneLayout();

  const canvas = getCanvasInfo();

  let drag: { id: number; x: number; y: number; t: number } | null = null;
  let dx = $state(0);
  let dy = $state(0);
  let dragging = $state(false);
  /** Direction the toast leaves in (set when it is swiped away). */
  let exit = { x: 0, y: 0 };

  const offset = $derived(dragOffset(dx, dy));

  function toCanvas(px: number): number {
    const scale = canvas.fit.scale;
    return scale > 0 ? px / scale : px;
  }

  function onpointerdown(event: PointerEvent) {
    if (event.button !== 0 || drag) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, t: event.timeStamp };
    dx = 0;
    dy = 0;
    dragging = true;
  }

  function onpointermove(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    dx = toCanvas(event.clientX - drag.x);
    dy = toCanvas(event.clientY - drag.y);
  }

  function onpointerup(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    const gesture = classifyGesture(dx, dy, event.timeStamp - drag.t);
    drag = null;
    dragging = false;
    if (gesture === "tap") {
      dx = 0;
      dy = 0;
      exit = { x: 0, y: 0 };
      onTopUp();
    } else if (gesture === "dismiss") {
      const sideways = Math.abs(dx) >= Math.abs(dy);
      exit = sideways ? { x: Math.sign(dx) * 640, y: 0 } : { x: 0, y: 220 };
      onDismiss();
    } else {
      dx = 0;
      dy = 0;
    }
  }

  function onpointercancel(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    drag = null;
    dragging = false;
    dx = 0;
    dy = 0;
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onTopUp();
    } else if (event.key === "Escape") {
      onDismiss();
    }
  }

  /** Slides in from the right. */
  function enter(_node: Element) {
    return { duration: 220, easing: cubicOut, css: (t: number) => `opacity: ${t}; transform: translateX(${(1 - t) * 48}px)` };
  }

  /** Leaves from where the finger let go: off to the side/bottom after a swipe, a short fade after a tap. */
  function leave(_node: Element) {
    const from = dragOffset(dx, dy);
    const to = { x: from.x + exit.x, y: from.y + exit.y };
    const fade = exit.x === 0 && exit.y === 0;
    return {
      duration: fade ? 160 : 200,
      easing: cubicOut,
      css: (t: number) => {
        const u = 1 - t;
        const scale = fade ? 0.96 + 0.04 * t : 1;
        return `opacity: ${from.opacity * t}; transform: translate(${from.x + (to.x - from.x) * u}px, ${from.y + (to.y - from.y) * u}px) scale(${scale})`;
      },
    };
  }
</script>

<div
  class="toast" class:phone={phone.on}
  class:dragging
  role="button"
  tabindex="0"
  aria-label={tr("Time's almost up, {secondsLeft} seconds left. Tap to add 30 seconds, swipe to hide.", { secondsLeft })}
  style:transform="translate({offset.x}px, {offset.y}px)"
  style:opacity={offset.opacity}
  {onpointerdown}
  {onpointermove}
  {onpointerup}
  {onpointercancel}
  {onkeydown}
  ontouchstart={(event) => event.stopPropagation()}
  ontouchmove={(event) => event.stopPropagation()}
  in:enter
  out:leave
>
  <div class="count">
    <span class="number">{secondsLeft}</span><span class="unit">'s</span>
  </div>
  <p class="title">{tr("Time’s almost up")}</p>
  <p class="text">{tr("Click here to Top up an extra")}</p>
  <span class="pill">+30s</span>
  <div class="clock"><Emoji name="alarm_clock_3d.png" size={136} /></div>
</div>

<style>
  .toast {
    position: absolute;
    left: 400px;
    top: 823px;
    width: 575px;
    height: 155px;
    overflow: hidden;
    border: 1px solid #2b2b2b;
    border-radius: 12px;
    background: #0b0b0b;
    cursor: pointer;
    touch-action: none;
    transition:
      transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1),
      opacity 180ms;
  }

  .toast.dragging {
    transition: none;
  }

  .count {
    position: absolute;
    left: 8px;
    top: 21px;
    width: 110px;
    height: 110px;
    border-radius: 50%;
    background: #000000;
  }

  .number {
    position: absolute;
    left: 0;
    right: 0;
    top: 19px;
    font-size: 64px;
    line-height: 74px;
    font-weight: 700;
    text-align: center;
    color: #ffffff;
  }

  .unit {
    position: absolute;
    left: 71.5px;
    top: 13px;
    font-size: 20px;
    line-height: 24px;
    font-weight: 700;
    color: #ffffff;
  }

  .title {
    position: absolute;
    left: 142px;
    top: 24px;
    font-size: 24px;
    line-height: 30px;
    font-weight: 700;
    color: #ffffff;
    white-space: nowrap;
  }

  .text {
    position: absolute;
    left: 142px;
    top: 48px;
    font-size: 20px;
    line-height: 24px;
    font-weight: 300;
    color: #656565;
    white-space: nowrap;
  }

  .pill {
    position: absolute;
    left: 144px;
    top: 73px;
    width: 63px;
    height: 23px;
    border-radius: 4px;
    background: var(--su-today);
    font-size: 20px;
    line-height: 23px;
    font-weight: 700;
    text-indent: 4px;
    color: #ffffff;
  }

  .clock {
    position: absolute;
    left: 417.5px;
    top: 13.5px;
    opacity: 0.58;
    filter: blur(2px);
    transform: rotate(-21deg);
    pointer-events: none;
  }

  /* Phone stage (beta.7): centred at the bottom of the task area (left/right, since transform is the swipe). */
  .toast.phone {
    left: 0;
    right: 0;
    top: auto;
    bottom: 14px;
    margin: 0 auto;
  }
</style>
