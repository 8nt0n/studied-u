<!--
  Exam analysis in the event panel of a past exam (plan §7.3): Analyze button after an upload, progress, result summary
  (points per question, weak stats, calibration, skills). Running it again is safe: results and tasks are not doubled.
-->
<script lang="ts">
  import { tr, trk } from "../../core/i18n";
  import type { CalendarEventVM } from "../vm/calendar";
  import { percent } from "./model";
  import Section from "./Section.svelte";

  let { event, onanalyze }: { event: CalendarEventVM; onanalyze?: (id: string, onProgress: (text: string) => void) => Promise<{ ok: boolean; message: string }> } = $props();

  let running = $state(false);
  let status = $state("");
  let failed = $state(false);
  const a = $derived(event.analysis ?? null);
  const block = $derived(event.analyzeBlock ?? null);

  async function run() {
    if (running || !onanalyze) return;
    running = true;
    failed = false;
    status = tr("Starting…");
    const r = await onanalyze(event.id, (t) => (status = t));
    running = false;
    failed = !r.ok;
    status = r.ok ? "" : r.message;
  }

  const pts = (n: number | null) => (n === null ? "?" : String(n));
  const lost = (q: { got: number | null; max: number | null }) => q.got !== null && q.max !== null && q.got < q.max;
  const LEGIBILITY: Readonly<Record<string, string>> = { good: trk("good"), partial: trk("partial"), poor: trk("poor") };
</script>

<div class="analysis" data-analysis={a ? "done" : "none"}>
  <Section title={tr("Exam analysis")} gap={14}>
    <div class="bar">
      {#if block}
        <p class="note">{block}</p>
      {:else}
        <button class="go" disabled={running} onclick={run}>{a ? tr("Analyze again") : tr("Analyze")}</button>
        {#if running}<span class="note" role="status">{status}</span>
        {:else if a}<span class="note">{tr("Analyzed {dateLabel}, {n} page. Again adds no duplicates.|Analyzed {dateLabel}, {n} pages. Again adds no duplicates.", { dateLabel: a.dateLabel, n: a.pages })}</span>
        {:else if !status}<span class="note">{tr("Reads the upload: points, comments, weak stats.")}</span>{/if}
      {/if}
    </div>
    {#if failed}<p class="error" role="alert">{status}</p>{/if}
    {#if a}
      <p class="total"><strong>{a.points.got} / {a.points.max}</strong> {tr("points · Legibility: {legibility}", { legibility: tr(LEGIBILITY[a.legibility] ?? a.legibility) })}<span class="why">{a.legibilityNote}</span></p>
      {#each a.warnings as w (w)}<p class="warn">{w}</p>{/each}
      <ul class="questions">
        {#each a.questions as q, i (i)}
          <li class:lost={lost(q)}>
            <span class="label">{q.label}</span>
            <span class="points">{pts(q.got)}/{pts(q.max)}</span>
            <span class="text">{#if q.operator}<em>{q.operator}:</em> {/if}{q.summary}{#if q.comment}<span class="comment"> „{q.comment}“</span>{/if}</span>
          </li>
        {/each}
      </ul>
      {#if a.calibration.length}
        <h4>{tr("Calibration: the app was too sure")}</h4>
        <ul class="stats">{#each a.calibration as c (c.text)}<li>{c.text} <span>{tr("{0} known, {1} in the exam", { "0": percent(c.mastery), "1": percent(c.score) })}</span></li>{/each}</ul>
      {/if}
      {#if a.weak.length}
        <h4>{tr("Weak stats")}</h4>
        <ul class="stats">{#each a.weak as w (w.text)}<li>{w.text} <span>{percent(w.score)}</span></li>{/each}</ul>
      {/if}
      {#if a.skills.length}
        <h4>{tr("New skills to train")}</h4>
        <ul class="stats">{#each a.skills as s (s)}<li>{s}</li>{/each}</ul>
      {/if}
      {#if a.tasks}<p class="tasks">{tr("{n} practice task from lost points go into your Dailys.|{n} practice tasks from lost points go into your Dailys.", { n: a.tasks })}</p>{/if}
    {/if}
  </Section>
</div>

<style>
  .bar {
    display: flex;
    align-items: center;
    gap: 20px;
  }

  .go {
    flex: none;
    height: 56px;
    padding: 0 28px;
    border-radius: 10px;
    background: var(--su-accent);
    font-size: 22px;
    font-weight: 600;
    color: #ffffff;
  }

  .go:disabled {
    opacity: 0.5;
  }

  .note,
  .tasks,
  .total span {
    font-size: 20px;
    line-height: 26px;
    color: var(--cal-muted);
  }

  .error,
  .warn {
    margin-top: 12px;
    font-size: 20px;
    line-height: 26px;
    color: var(--su-danger);
  }

  .total {
    margin-top: 18px;
    font-size: 24px;
    line-height: 30px;
    color: var(--cal-muted);
  }

  .why {
    margin-left: 10px;
  }

  .total strong {
    color: #ffffff;
  }

  .questions {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 14px;
  }

  .questions li {
    display: grid;
    grid-template-columns: 76px 84px 1fr;
    font-size: 21px;
    line-height: 27px;
  }

  .label {
    font-weight: 600;
  }

  .lost .points {
    color: var(--su-danger);
    font-weight: 600;
  }

  .comment {
    color: var(--cal-muted);
  }

  h4 {
    margin-top: 22px;
    font-size: 23px;
    font-weight: 600;
  }

  .stats {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 8px;
    font-size: 21px;
    line-height: 27px;
  }

  .stats span {
    color: var(--cal-muted);
  }

  .tasks {
    margin-top: 20px;
  }
</style>
