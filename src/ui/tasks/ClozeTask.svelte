<!-- cloze: text with gaps to type into; after checking, wrong gaps show the answer (plan §4.1). -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import Card from "./Card.svelte";
  import { splitCloze } from "./model";
  import RichText from "./RichText.svelte";
  import SubmitButton from "./SubmitButton.svelte";
  import type { RendererProps } from "./types";

  let { task, result, onanswer }: RendererProps<"cloze"> = $props();

  const parts = $derived(splitCloze(task.payload.text));
  let gaps = $state<string[]>([]);

  const send = () => onanswer({ response: { type: "cloze", gaps: task.payload.gaps.map((_, i) => gaps[i] ?? "") } });

  function onkeydown(event: KeyboardEvent, gap: number) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const inputs = [...((event.currentTarget as HTMLElement).closest(".text")?.querySelectorAll("input") ?? [])];
    const next = inputs[inputs.indexOf(event.currentTarget as HTMLInputElement) + 1];
    if (next) next.focus();
    else if (gap >= 0) send();
  }
</script>

<Card>
  <p class="hint">{tr("Fill in the gaps.")}</p>
  <p class="text">
    {#each parts as part, i (i)}
      {#if part.kind === "text"}<RichText text={part.text} />{:else}
        {@const ok = result?.items[part.gap]}
        <input
          class="gap"
          class:right={result && ok}
          class:wrong={result && !ok}
          type="text"
          autocomplete="off"
          spellcheck="false"
          disabled={!!result}
          bind:value={gaps[part.gap]}
          onkeydown={(e) => onkeydown(e, part.gap)}
        />{#if result && !ok}<span class="answer"><RichText text={task.payload.gaps[part.gap]?.answer ?? ""} />{#if result.near?.[part.gap]}<em> {tr("(almost)")}</em>{/if}</span>{/if}
      {/if}
    {/each}
  </p>
  {#if !result}<SubmitButton onclick={send}>{tr("Check")}</SubmitButton>{/if}
</Card>

<style>
  .hint {
    font-size: 20px;
    color: #9a9a9a;
  }

  .text {
    font-size: 28px;
    line-height: 2.3;
  }

  .gap {
    width: 220px;
    height: 52px;
    margin: 0 6px;
    padding: 0 12px;
    border: none;
    border-bottom: 3px solid #007bff;
    border-radius: 8px 8px 0 0;
    background: #0b2a52;
    font-size: 26px;
    color: #ffffff;
    vertical-align: baseline;
  }

  .right {
    border-color: #4bd36f;
    background: #0d3a1c;
  }

  .wrong {
    border-color: #e5484d;
    background: #3d1214;
    text-decoration: line-through;
  }

  .answer {
    padding: 4px 12px;
    border-radius: 8px;
    background: #0d3a1c;
    color: #4bd36f;
    font-weight: 700;
  }

  em {
    font-weight: 400;
    color: #9a9a9a;
  }
</style>
