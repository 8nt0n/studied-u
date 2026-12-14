<!-- mc: question + 2–5 shuffled options. One right answer: a tap answers; several: toggle, then Check. -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { toOriginal } from "../../core/tasks";
  import Card from "./Card.svelte";
  import RichText from "./RichText.svelte";
  import SubmitButton from "./SubmitButton.svelte";
  import type { RendererProps } from "./types";

  let { task, presented, result, onanswer }: RendererProps<"mc"> = $props();

  const multi = $derived(task.payload.correct.length > 1);
  let picked = $state<number[]>([]);

  function send(display: number[]) {
    onanswer({ response: { type: "mc", selected: toOriginal(presented, display) } });
  }

  function tap(k: number) {
    if (result) return;
    if (!multi) {
      picked = [k];
      send([k]);
    } else picked = picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k];
  }

  function mark(k: number): string {
    if (!result) return picked.includes(k) ? "picked" : "";
    const right = task.payload.correct.includes(presented.order[k]!);
    if (right) return "right";
    return picked.includes(k) ? "wrong" : "dim";
  }
</script>

<Card>
  <p class="question"><RichText text={task.payload.question} /></p>
  {#if multi}<p class="hint">{tr("Select all that apply.")}</p>{/if}
  <div class="options">
    {#each presented.order as original, k (original)}
      <button type="button" class="option {mark(k)}" disabled={!!result} onclick={() => tap(k)}>
        <span class="letter">{String.fromCharCode(65 + k)}</span>
        <span class="text"><RichText text={task.payload.options[original]!} /></span>
      </button>
    {/each}
  </div>
  {#if result && task.payload.explanation}
    <p class="explanation"><RichText text={task.payload.explanation} /></p>
  {/if}
  {#if multi && !result}
    <SubmitButton disabled={!picked.length} onclick={() => send(picked)}>{tr("Check")}</SubmitButton>
  {/if}
</Card>

<style>
  .question {
    font-size: 30px;
    font-weight: 700;
    line-height: 1.3;
  }

  .hint {
    margin-top: -12px;
    font-size: 20px;
    color: #9a9a9a;
  }

  .options {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .option {
    display: flex;
    align-items: center;
    gap: 20px;
    min-height: 84px;
    padding: 10px 22px;
    border: 2px solid #464646;
    border-radius: 14px;
    background: #151b23;
    text-align: left;
    font-size: 24px;
    color: #ffffff;
  }

  .letter {
    flex: none;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: #151b23;
    border: 2px solid #464646;
    font-weight: 700;
    line-height: 40px;
    text-align: center;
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

  .dim {
    opacity: 0.5;
  }

  .explanation {
    padding: 14px 18px;
    border-radius: 12px;
    background: #151b23;
    font-size: 21px;
    color: #d0d7de;
  }
</style>
