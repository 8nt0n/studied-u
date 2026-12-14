<!-- flashcard: front, tap to show the back, rate yourself with 4 buttons (plan §4.1). -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import type { Rating } from "../../core/model/log";
  import Card from "./Card.svelte";
  import Markdown from "./Markdown.svelte";
  import type { RendererProps } from "./types";

  let { task, result, onanswer }: RendererProps<"flashcard"> = $props();

  let revealed = $state(false);

  const BUTTONS: { rating: Rating; label: string; tone: string }[] = [
    { rating: 1, label: tr("Again"), tone: "again" },
    { rating: 2, label: tr("Hard"), tone: "hard" },
    { rating: 3, label: tr("Good"), tone: "good" },
    { rating: 4, label: tr("Easy"), tone: "easy" },
  ];
</script>

<Card>
  <div class="front"><Markdown markdown={task.payload.front} /></div>
  {#if revealed}
    <div class="back"><Markdown markdown={task.payload.back} /></div>
    <div class="rate">
      {#each BUTTONS as b (b.rating)}
        <button type="button" class="rate-btn {b.tone}" class:picked={result?.button === b.rating} disabled={!!result} onclick={() => onanswer({ response: { type: "flashcard", button: b.rating } })}>
          {b.label}
        </button>
      {/each}
    </div>
  {:else}
    <button type="button" class="reveal" onclick={() => (revealed = true)}>{tr("Show answer")}</button>
  {/if}
</Card>

<style>
  .front {
    font-size: 30px;
    font-weight: 700;
    line-height: 1.35;
  }

  .back {
    padding-top: 22px;
    border-top: 2px dashed #464646;
    font-size: 26px;
  }

  .reveal {
    display: flex;
    align-items: center;
    justify-content: center;
    margin-top: auto;
    height: 88px;
    border-radius: 14px;
    border: 2px dashed #007bff;
    background: #0b2a52;
    color: #58a6ff;
    font-size: 26px;
    font-weight: 700;
  }

  .rate {
    display: flex;
    gap: 16px;
    margin-top: auto;
  }

  .rate-btn {
    text-align: center;
    flex: 1;
    height: 84px;
    border-radius: 14px;
    font-size: 24px;
    font-weight: 700;
    color: #ffffff;
  }

  .rate-btn:disabled:not(.picked) {
    opacity: 0.3;
  }

  .again {
    background: #e74c3c;
  }
  .hard {
    background: #f39c12;
  }
  .good {
    background: #27ae60;
  }
  .easy {
    background: #2e86de;
  }
</style>
