<!--
  label, drawn natively from the payload (not the quiz's iframe): the image with its boxes, and "Find and click"
  one term after the other like the vault's label quizzes (TODO.png). Each click fills a box with the asked term
  (green = right, red = wrong); when every term is placed the boxes are graded (core gradeLabel).
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { untrack } from "svelte";
  import { phoneLayout } from "../canvas-context";
  import { getServices } from "../services";
  import { labelOrder } from "./model";
  import type { RendererProps } from "./types";

  let { task, result, onanswer, seed }: RendererProps<"label"> = $props();

  const services = getServices();
  const phone = phoneLayout();
  const boxes = $derived(task.payload.boxes);
  /** Box indexes in the order their terms are asked for. */
  const asked = untrack(() => labelOrder(task, seed));
  let step = $state(0);
  /** Box index → the term placed there ("" = still empty). */
  let placed = $state<string[]>(untrack(() => task.payload.boxes.map(() => "")));
  let flash = $state<{ box: number; ok: boolean } | null>(null);

  const term = $derived(step < asked.length ? boxes[asked[step]!]!.answer : "");

  function click(box: number) {
    if (result || placed[box] || step >= asked.length) return;
    placed[box] = term;
    flash = { box, ok: box === asked[step] || boxes[box]!.answer === term };
    step++;
    if (step >= asked.length) onanswer({ response: { type: "label", boxes: [...placed] } });
  }

  function boxState(i: number): string {
    if (result) return result.items[i] ? "right" : "wrong";
    if (!placed[i]) return "";
    return placed[i] === boxes[i]!.answer ? "right" : "wrong";
  }
</script>

<div class="header" class:phone={phone.on}>
  {#if result}
    <p class="instruction">{tr("{n} / {n2} right", { n: result.items.filter(Boolean).length, n2: boxes.length })}</p>
  {:else}
    <p class="instruction">{tr("Find and click:")}</p>
    <span class="target">{term}</span>
  {/if}
  <p class="progress">{step} / {boxes.length}</p>
</div>
<div class="stage" class:phone={phone.on}>
  <div class="image">
    <img src={services.resourceUrl(task.payload.image)} alt="" draggable="false" />
    {#each boxes as b, i (i)}
      <button
        type="button"
        class="box {boxState(i)}"
        class:flash={flash?.box === i}
        style:left="{b.x * 100}%"
        style:top="{b.y * 100}%"
        style:width="{b.w * 100}%"
        style:height="{b.h * 100}%"
        disabled={!!result || !!placed[i]}
        aria-label={placed[i] || tr("empty box")}
        onclick={() => click(i)}
      >
        {#if result}<span class="name">{b.answer}</span>{:else if placed[i]}<span class="name">{placed[i]}</span>{:else}?{/if}
      </button>
    {/each}
  </div>
</div>

<style>
  .header {
    position: absolute;
    left: 50px;
    top: 84px;
    width: 900px;
    height: 104px;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 0 32px;
    border-radius: 14px;
    background: #151b23;
    box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05);
    color: #d0d7de;
  }

  .instruction {
    font-size: 24px;
    font-weight: 700;
  }

  .target {
    padding: 6px 16px;
    border: 2px dashed #007bff;
    border-radius: 8px;
    background: #0b2a52;
    font-size: 26px;
    font-weight: 700;
    color: #58a6ff;
  }

  .progress {
    margin-left: auto;
    font-size: 20px;
    font-weight: 700;
    color: #9a9a9a;
  }

  .stage {
    position: absolute;
    left: 50px;
    top: 206px;
    width: 900px;
    height: 594px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .image {
    position: relative;
    overflow: hidden;
    border-radius: 12px;
    background: #151b23;
    box-shadow: 0 8px 25px rgba(0, 0, 0, 0.15);
  }

  img {
    display: block;
    max-width: 900px;
    max-height: 594px;
  }

  .box {
    position: absolute;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border: 2px solid #f6a021;
    border-radius: 6px;
    background: #f3c237;
    box-shadow: 0 2px 5px rgba(0, 0, 0, 0.2);
    font-size: 18px;
    font-weight: 900;
    color: #b4701b;
  }

  .box.right {
    border-color: #4bd36f;
    background: #0d3a1c;
    color: #4bd36f;
  }

  .box.wrong {
    border-color: #e5484d;
    background: #3d1214;
    color: #f47067;
  }

  .flash {
    animation: pop 300ms ease-out;
  }

  .name {
    padding: 0 3px;
    font-size: 12px;
    font-weight: 700;
    line-height: 1.1;
    text-align: center;
  }

  @keyframes pop {
    from {
      transform: scale(1.15);
    }
    to {
      transform: scale(1);
    }
  }

  /* Phone stage (beta.7): header and image use the width of the task area; the header may wrap. */
  .header.phone {
    left: 12px;
    right: 12px;
    top: 0;
    width: auto;
    height: auto;
    min-height: 96px;
    flex-wrap: wrap;
    padding: 14px 20px;
    gap: 10px 14px;
  }

  .stage.phone {
    left: 12px;
    right: 12px;
    top: 112px;
    bottom: 0;
    width: auto;
    height: auto;
    align-items: flex-start;
    overflow: hidden auto;
  }

  .stage.phone img {
    max-width: 576px;
    max-height: 820px;
  }
</style>
