<!--
  short: free-text answer. With AI: graded against the rubric (score + feedback + key points). Offline / no key:
  the model answer and the rubric show, and you rate yourself with the 4 buttons (plan §4.1).
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { onDestroy } from "svelte";
  import type { Rating } from "../../core/model/log";
  import type { ShortGrade } from "../../core/tasks/ai";
  import { getServices } from "../services";
  import Card from "./Card.svelte";
  import RichText from "./RichText.svelte";
  import SubmitButton from "./SubmitButton.svelte";
  import type { RendererProps } from "./types";

  let { task, result, onanswer, onbusy }: RendererProps<"short"> = $props();

  const services = getServices();
  let text = $state("");
  let checking = $state(false);
  let grade = $state<ShortGrade | null>(null);
  // The task left the screen while the AI graded: its late grade must not land on the next task.
  let gone = false;
  onDestroy(() => (gone = true));

  async function check() {
    checking = true;
    onbusy?.(true);
    try {
      grade = await services.session.gradeShort(task.payload, text, task.statIds[0]);
    } catch (e) {
      grade = { ok: false, selfRating: true, modelAnswer: task.payload.modelAnswer, rubric: [...task.payload.rubric], reason: String(e) };
    } finally {
      checking = false;
      onbusy?.(false);
    }
    if (gone) return;
    if (grade.ok) {
      const g = grade;
      onanswer({ graded: { score: g.score, parts: Object.fromEntries(task.statIds.map((id) => [id, g.score])), items: g.points.map((p) => p.verdict === "met") } });
    }
  }

  const rate = (button: Rating) => onanswer({ response: { type: "short", button } });
  const MARK = { met: "✓", partly: "◐", missing: "✗" } as const;
</script>

<Card>
  <p class="question"><RichText text={task.payload.question} /></p>
  <textarea class="answer" placeholder={tr("Your answer …")} disabled={checking || !!grade} bind:value={text}></textarea>
  {#if grade?.ok}
    <div class="feedback">
      <p><RichText text={grade.feedback} /></p>
      <ul>
        {#each grade.points as p, i (i)}<li class={p.verdict}><span>{MARK[p.verdict]}</span> <RichText text={p.rubric} /></li>{/each}
      </ul>
    </div>
  {:else if grade}
    <div class="feedback">
      <p class="label">{tr("Model answer")}</p>
      <p><RichText text={grade.modelAnswer} /></p>
      <p class="label">{tr("How did you do?")}</p>
      <div class="rate">
        {#each [[1, tr("Again")], [2, tr("Hard")], [3, tr("Good")], [4, tr("Easy")]] as const as [r, label] (r)}
          <button type="button" class="rate-btn r{r}" disabled={!!result} onclick={() => rate(r)}>{label}</button>
        {/each}
      </div>
    </div>
  {:else}
    <SubmitButton disabled={checking || !text.trim()} onclick={check}>{checking ? tr("Checking …") : tr("Check")}</SubmitButton>
  {/if}
</Card>

<style>
  .question {
    font-size: 28px;
    font-weight: 700;
    line-height: 1.35;
  }

  .answer {
    flex: none;
    height: 230px;
    padding: 16px 20px;
    border: 2px solid #464646;
    border-radius: 14px;
    background: #151b23;
    font-size: 22px;
    line-height: 1.4;
    color: #ffffff;
    resize: none;
  }

  .answer:focus {
    border-color: #007bff;
    outline: none;
  }

  .feedback {
    padding: 16px 20px;
    border-radius: 14px;
    background: #151b23;
    font-size: 21px;
  }

  .feedback ul {
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
  }

  .feedback li {
    margin: 4px 0;
  }

  .met span {
    color: #4bd36f;
  }
  .partly span {
    color: #f39c12;
  }
  .missing span {
    color: #f47067;
  }

  .label {
    margin-top: 6px;
    font-size: 16px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #9a9a9a;
  }

  .rate {
    display: flex;
    gap: 14px;
    margin-top: 10px;
  }

  .rate-btn {
    text-align: center;
    flex: 1;
    height: 72px;
    border-radius: 12px;
    font-size: 22px;
    font-weight: 700;
    color: #ffffff;
  }

  .rate-btn:disabled {
    opacity: 0.4;
  }

  .r1 {
    background: #e74c3c;
  }
  .r2 {
    background: #f39c12;
  }
  .r3 {
    background: #27ae60;
  }
  .r4 {
    background: #2e86de;
  }
</style>
