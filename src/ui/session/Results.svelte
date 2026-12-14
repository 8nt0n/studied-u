<!--
  Results of a session (plan §6.6): totals on the left, the stats that went up/down (before → after mastery bars) in
  the square on the right, the Repeatly offer (today / tomorrow / no → stub until Phase 4) and the way back Home.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import ActionButton from "../shared/ActionButton.svelte";
  import LevelBar from "../shared/LevelBar.svelte";
  import type { RepeatlyChoice, ResultStatVM, ResultsVM } from "../vm/session";
  import { clock } from "./format";
  import TaskPanel from "./TaskPanel.svelte";
  import { phoneLayout } from "../canvas-context";

  let { results, onrepeatly, onhome }: { results: ResultsVM; onrepeatly: (c: RepeatlyChoice) => Promise<string>; onhome: () => void } = $props();
  const phone = phoneLayout();

  const t = $derived(results.totals);
  const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)} %`);
  let message = $state<string | null>(null);

  async function choose(c: RepeatlyChoice) {
    message = await onrepeatly(c);
  }

  const tiles = $derived([
    { label: tr("Time"), value: clock(t.ms / 1000) },
    { label: tr("Accuracy"), value: pct(t.accuracy) },
    { label: tr("Answered"), value: `${t.answered} / ${t.planned}` },
    t.flagged
      ? { label: tr("Skipped · timed out · flagged"), value: `${t.skipped} · ${t.timedOut} · ${t.flagged}` }
      : { label: tr("Skipped · timed out"), value: `${t.skipped} · ${t.timedOut}` },
  ]);

  /** "2 tasks were skipped or ran out of time and 1 calculation went wrong. Practise …" */
  function repeatlyText(tasks: readonly { reason: string }[]): string {
    const missed = tasks.filter((t) => t.reason !== "wrong").length;
    const wrong = tasks.length - missed;
    const parts: string[] = [];
    if (missed) parts.push(tr("{n} task was skipped or ran out of time|{n} tasks were skipped or ran out of time", { n: missed }));
    if (wrong) parts.push(tr("{n} calculation went wrong|{n} calculations went wrong", { n: wrong }));
    const s = parts.join(tr(" and "));
    return tr("{reason}. Practise it again{extra} with a short explanation first?|{reason}. Practise them again{extra} with a short explanation first?", {
      reason: `${s[0]!.toUpperCase()}${s.slice(1)}`,
      extra: wrong ? tr(" (calculations with other numbers)") : "",
      n: tasks.length,
    });
  }
</script>

{#snippet row(s: ResultStatVM, showDelta = true)}
  <li class="stat">
    <div class="names">
      <p class="name">{s.name}</p>
      <p class="where">{s.where}</p>
    </div>
    <div class="bars">
      <LevelBar value={s.before} width={phone.on ? 84 : 120} />
      <span class="arrow">→</span>
      <LevelBar value={s.after} width={phone.on ? 84 : 120} />
    </div>
    {#if showDelta}<span class="delta" class:down={s.delta < 0}>{s.delta > 0 ? "+" : "−"}{Math.abs(Math.round(s.delta * 100))} %</span>{/if}
  </li>
{/snippet}

<div class="results" class:phone={phone.on}>
<div class="tiles">
  {#each tiles as tile (tile.label)}
    <div class="tile">
      <p class="value">{tile.value}</p>
      <p class="label">{tile.label}</p>
    </div>
  {/each}
</div>
{#if t.unreached}
  <p class="note">{tr("{n} task not reached (subject time used up) – not counted against you.|{n} tasks not reached (subject time used up) – not counted against you.", { n: t.unreached })}</p>
{/if}

{#if results.repeatly}
  <section class="repeatly">
    <h3>{tr("Repeatly?")}</h3>
    <p>{repeatlyText(results.repeatly.tasks)}</p>
    {#if message}
      <p class="repeatly-note">{message}</p>
    {:else}
      <div class="buttons">
        <ActionButton variant="primary" onclick={() => choose("today")}>{tr("Today")}</ActionButton>
        <ActionButton onclick={() => choose("tomorrow")}>{tr("Tomorrow")}</ActionButton>
        <ActionButton onclick={() => choose("no")}>{tr("No")}</ActionButton>
      </div>
    {/if}
  </section>
{/if}

<div class="home"><ActionButton variant="primary" onclick={onhome}>{tr("Back to Home")}</ActionButton></div>

<TaskPanel subjectName={tr("What changed")}>
  <div class="changes">
    {#if results.up.length}
      <h4 class="up">{tr("Went up")}</h4>
      <ul>{#each results.up as s (s.id)}{@render row(s)}{/each}</ul>
    {/if}
    {#if results.down.length}
      <h4 class="dn">{tr("Went down")}</h4>
      <ul>{#each results.down as s (s.id)}{@render row(s)}{/each}</ul>
    {/if}
    {#if results.again.length}
      <h4 class="again">{tr("Needs another look")}</h4>
      <ul>{#each results.again as s (s.id)}{@render row(s, false)}{/each}</ul>
    {/if}
    {#if !results.up.length && !results.down.length && !results.again.length}<p class="empty">{tr("No stat changed visibly.")}</p>{/if}
    {#if results.same}<p class="empty">{tr("{same} more practised without a visible change.", { same: results.same })}</p>{/if}
  </div>
</TaskPanel>
</div>

<style>
  .tiles {
    position: absolute;
    left: 68px;
    top: 200px;
    width: 740px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
  }

  .tile {
    height: 132px;
    padding: 22px 26px;
    box-sizing: border-box;
    border: 1px solid var(--su-card-border);
    border-radius: 16px;
  }

  .value {
    font-size: 44px;
    font-weight: 800;
    line-height: 52px;
    color: #ffffff;
    font-variant-numeric: tabular-nums;
  }

  .label {
    font-size: 20px;
    color: var(--su-muted);
  }

  .note {
    position: absolute;
    left: 68px;
    top: 498px;
    width: 740px;
    font-size: 18px;
    color: var(--su-muted);
  }

  .repeatly {
    position: absolute;
    left: 68px;
    top: 560px;
    width: 740px;
    box-sizing: border-box;
    padding: 26px 28px;
    border: 1px solid var(--su-card-border);
    border-radius: 16px;
  }

  h3 {
    font-size: 28px;
    font-weight: 700;
    color: #ffffff;
  }

  .repeatly p {
    margin-top: 8px;
    font-size: 20px;
    line-height: 1.4;
    color: var(--su-muted);
  }

  .repeatly .repeatly-note {
    color: var(--su-accent);
  }

  .buttons {
    display: flex;
    gap: 14px;
    margin-top: 20px;
  }

  .home {
    position: absolute;
    left: 68px;
    top: 960px;
  }

  .changes {
    position: absolute;
    left: 26px;
    right: 26px;
    top: 80px;
    bottom: 24px;
    overflow: hidden auto;
  }

  h4 {
    margin: 12px 0 6px;
    font-size: 20px;
    font-weight: 700;
  }

  .up {
    color: var(--su-accent);
  }

  .dn {
    color: var(--su-danger);
  }

  .again {
    color: var(--su-grade-open);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .stat {
    display: flex;
    align-items: center;
    gap: 22px;
    min-height: 80px;
    border-bottom: 1px solid #1c1c1c;
  }

  .names {
    flex: 1;
    min-width: 0;
  }

  .name {
    font-size: 20px;
    font-weight: 600;
    color: #ffffff;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .where {
    font-size: 16px;
    color: var(--su-muted);
  }

  .bars {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .arrow {
    color: var(--su-muted);
  }

  .delta {
    width: 72px;
    font-size: 20px;
    font-weight: 700;
    text-align: right;
    color: var(--su-accent);
  }

  .delta.down {
    color: var(--su-danger);
  }

  .empty {
    margin-top: 12px;
    font-size: 18px;
    color: var(--su-muted);
  }

  /* Phone stage (beta.7): everything in one scrolling column, "Back to Home" last. */
  .results.phone {
    position: absolute;
    inset: 0;
    box-sizing: border-box;
    overflow: hidden auto;
    padding: 4px 20px 32px;
    display: flex;
    flex-direction: column;
    gap: 22px;
  }

  .phone .tiles,
  .phone .note,
  .phone .repeatly,
  .phone .home {
    position: static;
    width: auto;
  }

  .phone .home {
    order: 9;
  }

  .phone .changes {
    position: static;
  }
</style>
