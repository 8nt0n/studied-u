<!--
  Stats page (plan §8.3): subject tabs, the tree Lernbereich → topic path (mastery bar, number of stats, due),
  the selected node's stats in the panel (tap → note at the block), "Focus on this" → start now / tomorrow, repeat N days
  (a Focus session file, plan §6.4; start now opens the session).
  Route params: subject=<id>, topic=<node id>. "Review" with a badge appears when proposals are waiting.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { onMount } from "svelte";
  import { getServices } from "../services";
  import ActionButton from "../shared/ActionButton.svelte";
  import CountBadge from "../shared/CountBadge.svelte";
  import Emoji from "../shared/Emoji.svelte";
  import LevelBar from "../shared/LevelBar.svelte";
  import PageHeader from "../shared/PageHeader.svelte";
  import PagePanel from "../shared/PagePanel.svelte";
  import { ancestors, breadcrumb, percent, selectedNode, selectedSubject, statGroups } from "../stats/model";
  import StatItem from "../stats/StatItem.svelte";
  import TopicRow from "../stats/TopicRow.svelte";
  import type { StatsVM } from "../vm/stats";
  import type { ScreenProps } from "./types";

  let { params }: ScreenProps = $props();

  const services = getServices();
  let vm = $state<StatsVM | null>(null);
  let focusNote = $state("");
  let focusOpen = $state(false);
  let focusDays = $state(1);
  let focusBusy = $state(false);

  onMount(() => {
    void services.stats.load().then((v) => (vm = v));
  });

  const subject = $derived(vm ? selectedSubject(vm.subjects, params.subject) : null);
  const node = $derived(selectedNode(subject, params.topic));
  const expanded = $derived(new Set(subject && node ? ancestors(subject.areas, node.id) : []));

  function go(next: Record<string, string>) {
    focusNote = "";
    focusOpen = false;
    services.navigate("stats", next);
  }

  async function focus(id: string, when: "now" | "tomorrow") {
    if (focusBusy) return;
    focusBusy = true;
    try {
      const r = await services.stats.focus(id, { when, repeatDays: focusDays });
      focusNote = r.message;
      focusOpen = false;
      if (r.sessionId) services.navigate("session", { id: r.sessionId });
    } catch (e) {
      focusNote = e instanceof Error ? e.message : String(e);
    } finally {
      focusBusy = false;
    }
  }
</script>

<div class="stats" data-screen="stats">
  <PageHeader title={tr("Stats")} />

  {#if vm}
    <nav class="tabs" aria-label={tr("Subjects")}>
      {#each vm.subjects as s (s.id)}
        <button class="tab" class:active={s.id === subject?.id} data-subject={s.id} onclick={() => go({ subject: s.id })}>
          {#if s.emoji}<span class="tab-emoji">{s.emoji}</span>{/if}{s.name}
        </button>
      {/each}
    </nav>
    {#if vm.reviewCount > 0}
      <button class="review-link" onclick={() => services.navigate("review")}>{tr("Review")} <CountBadge count={vm.reviewCount} /></button>
    {/if}

    {#if subject && node}
      <div class="tree">
        <div class="subject-sum">
          <span class="pct">{percent(subject.mastery)}</span>
          <LevelBar value={subject.mastery} width={180} />
          <span class="sum-text">{tr("{statCount} stats · {due} due", { statCount: subject.statCount, due: subject.due })}</span>
        </div>
        <ul>
          {#each subject.areas as area (area.id)}
            <TopicRow node={area} selected={node.id} {expanded} onselect={(id) => go({ subject: subject.id, topic: id })} />
          {/each}
        </ul>
        <p class="source">{vm.masterySource}</p>
      </div>

      {#key node.id}
        <PagePanel title={node.label} meta={[subject.name, ...breadcrumb(subject, node.id).slice(0, -1)].join(" › ")} top={196} height={785}>
          <div class="head">
            <span class="big">{percent(node.mastery)}</span>
            <div class="head-mid">
              <LevelBar value={node.mastery} width={320} />
              <span class="head-text">{tr("{statCount} stats · {due} due · {n} new", { statCount: node.statCount, due: node.due, n: statGroups(node).flatMap((g) => g.stats).filter((s) => s.isNew).length })}</span>
            </div>
            <ActionButton variant="primary" onclick={() => ((focusOpen = !focusOpen), (focusNote = ""))}>{tr("Focus on this")}</ActionButton>
          </div>
          {#if focusOpen}
            <div class="focus-row" data-focus-options>
              <ActionButton variant="primary" size="sm" disabled={focusBusy} onclick={() => focus(node.id, "now")}>{tr("Start now")}</ActionButton>
              <ActionButton size="sm" disabled={focusBusy} onclick={() => focus(node.id, "tomorrow")}>{tr("Tomorrow")}</ActionButton>
              <label class="focus-repeat">
                {tr("Repeat")}
                <select bind:value={focusDays}>
                  {#each [1, 2, 3, 5, 7] as n (n)}<option value={n}>{n === 1 ? tr("once") : tr("{n} days", { n })}</option>{/each}
                </select>
              </label>
            </div>
          {/if}
          {#if focusNote}<p class="focus-note" role="status">{focusNote}</p>{/if}
          {#each statGroups(node) as group (group.label ?? "")}
            {#if group.label}<h3 class="group">{group.label}</h3>{/if}
            <div class="group-list">
              {#each group.stats as stat (stat.id)}
                <StatItem {stat} onopen={() => services.stats.openStat(stat)} />
              {/each}
            </div>
          {/each}
        </PagePanel>
      {/key}
    {:else}
      <PagePanel title={tr("No stats yet")} top={196} height={785}>
        <div class="empty">
          <Emoji name="bar_chart_3d.png" size={96} />
          <p>{tr("Stats appear once proposals from your notes are accepted in the Review inbox.")}</p>
          <div class="empty-actions">
            <ActionButton variant="primary" onclick={() => services.navigate("review")}>{tr("Open Review")}</ActionButton>
            <ActionButton onclick={() => services.navigate("settings", { section: "maintenance" })}>{tr("Extract a subject")}</ActionButton>
          </div>
        </div>
      </PagePanel>
    {/if}
  {/if}
</div>

<style>
  .stats {
    position: absolute;
    inset: 0;
  }

  .tabs {
    position: absolute;
    left: 68px;
    top: 124px;
    width: 1560px;
    display: flex;
    gap: 6px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .tabs::-webkit-scrollbar {
    display: none;
  }

  .tab {
    flex: none;
    height: 48px;
    padding: 0 20px;
    border-bottom: 3px solid transparent;
    font-size: 22px;
    font-weight: 600;
    color: var(--su-muted);
    white-space: nowrap;
  }

  .tab.active {
    border-bottom-color: var(--su-accent);
    color: var(--su-text);
  }

  .tab-emoji {
    margin-right: 8px;
  }

  .review-link {
    position: absolute;
    right: 66px;
    top: 124px;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 48px;
    padding: 0 16px 0 20px;
    border: 1px solid var(--su-card-border);
    border-radius: 11px;
    font-size: 20px;
    font-weight: 600;
  }

  .review-link:active {
    background: #111111;
  }

  .tree {
    position: absolute;
    left: 68px;
    top: 196px;
    width: 580px;
    height: 785px;
    overflow-y: auto;
    scrollbar-width: none;
  }

  .tree::-webkit-scrollbar {
    display: none;
  }

  .subject-sum {
    display: flex;
    align-items: center;
    gap: 16px;
    height: 56px;
    padding: 0 14px 10px 20px;
  }

  .pct {
    font-size: 32px;
    font-weight: 700;
  }

  .sum-text {
    font-size: 18px;
    color: var(--su-muted);
  }

  .source {
    margin: 24px 20px 0;
    font-size: 15px;
    line-height: 20px;
    color: #5a5a5a;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 24px;
    margin-bottom: 18px;
  }

  .big {
    font-size: 48px;
    font-weight: 700;
    line-height: 58px;
  }

  .head-mid {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .head-text {
    font-size: 18px;
    color: var(--su-muted);
  }

  .focus-row {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-bottom: 14px;
  }

  .focus-repeat {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 18px;
    color: var(--su-muted);
  }

  .focus-repeat select {
    height: 40px;
    padding: 0 10px;
    font: inherit;
    font-size: 18px;
    color: var(--su-text);
    background: var(--su-panel);
    border: 2px solid var(--su-card-border);
    border-radius: 10px;
  }

  .focus-note {
    margin-bottom: 14px;
    font-size: 18px;
    color: var(--su-accent);
  }

  .group {
    margin: 20px 0 6px 16px;
    font-size: 24px;
    font-weight: 700;
    line-height: 30px;
  }

  .group-list {
    display: flex;
    flex-direction: column;
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 24px;
    padding-top: 150px;
    font-size: 22px;
    line-height: 32px;
    color: var(--su-muted);
    text-align: center;
  }

  .empty-actions {
    display: flex;
    gap: 12px;
  }
</style>
