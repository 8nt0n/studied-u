<!--
  match: tap a term on the left, then its description on the right (or the other way round). Pairs share a color;
  tapping a pair again takes it apart. Graded per pair; wrong pairs show the right description (plan §4.1).
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { toOriginal } from "../../core/tasks";
  import { phoneLayout } from "../canvas-context";
  import Card from "./Card.svelte";
  import { assignPair } from "./model";
  import RichText from "./RichText.svelte";
  import SubmitButton from "./SubmitButton.svelte";
  import type { RendererProps } from "./types";

  let { task, presented, result, onanswer }: RendererProps<"match"> = $props();
  const phone = phoneLayout();

  // Pair colours, bright enough on the dark card.
  const COLORS = ["#58a6ff", "#f39c12", "#a371f7", "#2fbfa5", "#f0883e", "#f47067", "#d0d7de", "#4bd36f"];
  const pairs = $derived(task.payload.pairs);
  /** Left index → display index of the right side next to it (-1 = none). */
  let assign = $state<number[]>([]);
  let pickLeft = $state<number | null>(null);
  let pickRight = $state<number | null>(null);

  const rightOf = (left: number) => assign[left] ?? -1;
  const leftOf = (right: number) => assign.findIndex((r) => r === right);
  const done = $derived(pairs.every((_, i) => rightOf(i) >= 0));

  function pair(left: number, right: number) {
    const base = pairs.map((_, i) => rightOf(i));
    assign = assignPair(base, left, right);
    pickLeft = null;
    pickRight = null;
  }

  function tapLeft(i: number) {
    if (result) return;
    if (pickRight !== null) pair(i, pickRight);
    else pickLeft = pickLeft === i ? null : i;
  }

  function tapRight(k: number) {
    if (result) return;
    if (pickLeft !== null) pair(pickLeft, k);
    else if (leftOf(k) >= 0) pair(leftOf(k), k);
    else pickRight = pickRight === k ? null : k;
  }

  const send = () => onanswer({ response: { type: "match", assign: toOriginal(presented, pairs.map((_, i) => rightOf(i))) } });
</script>

<Card>
  <p class="question"><RichText text={task.payload.prompt ?? tr("Match the pairs.")} /></p>
  <div class="cols" class:phone={phone.on}>
    <div class="col">
      {#each pairs as p, i (i)}
        {@const color = rightOf(i) >= 0 ? COLORS[i % COLORS.length] : null}
        <button
          type="button"
          class="item"
          class:picked={pickLeft === i}
          class:right={result?.items[i] === true}
          class:wrong={result?.items[i] === false}
          style:border-color={!result && color ? color : null}
          disabled={!!result}
          onclick={() => tapLeft(i)}
        >
          {#if color && !result}<span class="dot" style:background={color}></span>{/if}
          <span><RichText text={p.left} /></span>
          {#if result && !result.items[i]}<span class="fix">→ <RichText text={p.right} /></span>{/if}
        </button>
      {/each}
    </div>
    <div class="col">
      {#each presented.order as original, k (original)}
        {@const left = leftOf(k)}
        {@const color = left >= 0 ? COLORS[left % COLORS.length] : null}
        <button type="button" class="item" class:picked={pickRight === k} style:border-color={color} disabled={!!result} onclick={() => tapRight(k)}>
          {#if color}<span class="dot" style:background={color}></span>{/if}
          <span><RichText text={pairs[original]!.right} /></span>
        </button>
      {/each}
    </div>
  </div>
  {#if !result}<SubmitButton disabled={!done} onclick={send}>{tr("Check")}</SubmitButton>{/if}
</Card>

<style>
  .question {
    font-size: 28px;
    font-weight: 700;
    line-height: 1.35;
  }

  /* minmax(0, …): a long word ("Elektronenaufnahme") must not widen its column past the card's edge. */
  .cols {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
    gap: 22px;
  }

  .col {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .item {
    display: flex;
    flex-direction: column;
    justify-content: center;
    position: relative;
    min-height: 88px;
    padding: 10px 18px 10px 40px;
    border: 3px solid #464646;
    border-radius: 14px;
    background: #151b23;
    text-align: left;
    font-size: 22px;
    line-height: 1.25;
    overflow-wrap: anywhere;
    hyphens: auto;
    color: #ffffff;
  }

  /* Phone stage: two narrow columns, so less padding and a smaller font (long German words). */
  .cols.phone {
    gap: 10px;
  }

  .phone .col {
    gap: 10px;
  }

  .phone .item {
    min-height: 72px;
    padding: 8px 10px 8px 30px;
    font-size: 19px;
  }

  .phone .dot {
    left: 10px;
    width: 12px;
    height: 12px;
    top: calc(50% - 6px);
  }

  .phone .fix {
    font-size: 16px;
  }

  .dot {
    position: absolute;
    left: 14px;
    top: calc(50% - 7px);
    width: 14px;
    height: 14px;
    border-radius: 50%;
  }

  .picked {
    border-color: #007bff;
    background: #0b2a52;
  }

  .right {
    border-color: #4bd36f;
    background: #0d3a1c;
  }

  .wrong {
    border-color: #e5484d;
    background: #3d1214;
  }

  .fix {
    margin-top: 6px;
    font-size: 18px;
    color: #4bd36f;
  }
</style>
