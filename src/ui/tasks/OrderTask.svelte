<!--
  order: drag the steps into the right order (pointer events + capture, so touch and mouse both work; distances in
  canvas px via the canvas scale). Graded with partial credit; afterwards each row shows its right position.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { untrack } from "svelte";
  import { getCanvasInfo } from "../canvas-context";
  import Card from "./Card.svelte";
  import { dropIndex, moveItem, shiftWhileDragging } from "./model";
  import RichText from "./RichText.svelte";
  import SubmitButton from "./SubmitButton.svelte";
  import type { RendererProps } from "./types";

  let { task, presented, result, onanswer }: RendererProps<"order"> = $props();

  const PITCH = 84;
  const canvas = getCanvasInfo();

  /** Original step indexes in the order shown now. */
  let order = $state<number[]>(untrack(() => [...presented.order]));

  let drag = $state<{ id: number; from: number; y: number; dy: number } | null>(null);
  const target = $derived(drag ? dropIndex(drag.from, drag.dy, PITCH, order.length) : -1);

  const toCanvas = (px: number) => (canvas.fit.scale > 0 ? px / canvas.fit.scale : px);

  function down(event: PointerEvent, k: number) {
    if (result || drag || event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, from: k, y: event.clientY, dy: 0 };
  }

  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    drag = { ...drag, dy: toCanvas(event.clientY - drag.y) };
  }

  function up(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    order = moveItem(order, drag.from, target);
    drag = null;
  }

  function offset(k: number): number {
    if (!drag) return 0;
    if (k === drag.from) return drag.dy;
    return shiftWhileDragging(k, drag.from, target) * PITCH;
  }
</script>

<Card>
  <p class="question"><RichText text={task.payload.prompt} /></p>
  <ol class="list" style:height="{order.length * PITCH}px">
    {#each order as original, k (original)}
      <li
        class="step"
        class:dragging={drag?.from === k}
        class:right={result?.items[k] === true}
        class:wrong={result?.items[k] === false}
        style:top="{k * PITCH}px"
        style:transform="translateY({offset(k)}px)"
        onpointerdown={(e) => down(e, k)}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={() => (drag = null)}
      >
        <span class="handle" aria-hidden="true">⋮⋮</span>
        <span class="text"><RichText text={task.payload.steps[original]!} /></span>
        {#if result && !result.items[k]}<span class="pos">{tr("should be #{0}", { "0": original + 1 })}</span>{/if}
      </li>
    {/each}
  </ol>
  {#if !result}<SubmitButton onclick={() => onanswer({ response: { type: "order", order: [...order] } })}>{tr("Check")}</SubmitButton>{/if}
</Card>

<style>
  .question {
    font-size: 28px;
    font-weight: 700;
    line-height: 1.35;
  }

  .list {
    position: relative;
    flex: none;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .step {
    position: absolute;
    left: 0;
    right: 0;
    height: 72px;
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 0 22px;
    border: 2px solid #464646;
    border-radius: 14px;
    background: #151b23;
    font-size: 24px;
    cursor: grab;
    touch-action: none;
    user-select: none;
    transition: transform 160ms ease;
  }

  .dragging {
    z-index: 2;
    border-color: #007bff;
    background: #0b2a52;
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.15);
    transition: none;
    cursor: grabbing;
  }

  .handle {
    color: #6e7681;
    font-weight: 900;
    letter-spacing: -3px;
  }

  .text {
    flex: 1;
  }

  .right {
    border-color: #4bd36f;
    background: #0d3a1c;
  }

  .wrong {
    border-color: #e5484d;
    background: #3d1214;
  }

  .pos {
    font-size: 18px;
    color: #f47067;
  }
</style>
