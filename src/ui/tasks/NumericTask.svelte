<!-- numeric: enter a value or a set ("x = 3; x = −2"); graded with tolerance (core parseNumbers). -->
<script lang="ts">
  import Card from "./Card.svelte";
  import { numericAnswerText } from "./model";
  import RichText from "./RichText.svelte";
  import SubmitButton from "./SubmitButton.svelte";
  import type { RendererProps } from "./types";

  let { task, result, onanswer }: RendererProps<"numeric"> = $props();

  let text = $state("");
  const send = () => onanswer({ response: { type: "numeric", text } });
  const several = $derived(task.payload.answers.length > 1);
</script>

<Card>
  <p class="question"><RichText text={task.payload.question} /></p>
  <p class="hint">{several ? `${task.payload.answers.length} values, separated by ";"` : "One value"}{task.payload.unit ? ` in ${task.payload.unit}` : ""}.</p>
  <div class="row">
    <input
      class="value"
      class:right={result && result.score >= 0.999}
      class:wrong={result && result.score < 0.999}
      type="text"
      inputmode="text"
      autocomplete="off"
      spellcheck="false"
      placeholder={several ? "x = …; x = …" : "…"}
      disabled={!!result}
      bind:value={text}
      onkeydown={(e) => e.key === "Enter" && text.trim() && send()}
    />
    {#if task.payload.unit}<span class="unit">{task.payload.unit}</span>{/if}
  </div>
  {#if result}
    <p class="solution">Solution: <strong>{numericAnswerText(task.payload)}</strong></p>
  {:else}
    <SubmitButton disabled={!text.trim()} onclick={send}>Check</SubmitButton>
  {/if}
</Card>

<style>
  .question {
    font-size: 30px;
    font-weight: 700;
    line-height: 1.35;
  }

  .hint {
    font-size: 20px;
    color: #9a9a9a;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .value {
    width: 520px;
    height: 76px;
    padding: 0 22px;
    border: 2px solid #464646;
    border-radius: 14px;
    background: #151b23;
    font-size: 30px;
    color: #ffffff;
  }

  .value:focus {
    border-color: #007bff;
    outline: none;
  }

  .right {
    border-color: #4bd36f;
    background: #0d3a1c;
  }

  .wrong {
    border-color: #e5484d;
    background: #3d1214;
  }

  .unit {
    font-size: 28px;
    color: #9a9a9a;
  }

  .solution {
    font-size: 26px;
  }
</style>
