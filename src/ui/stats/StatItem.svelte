<!-- One stat in the Stats panel: tier, text, mastery. Tap opens the note at its block. -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import LevelBar from "../shared/LevelBar.svelte";
  import type { OverviewStat } from "../vm/stats";
  import { percent } from "./model";

  let { stat, onopen }: { stat: OverviewStat; onopen: () => void } = $props();
</script>

<button class="stat-item" data-stat={stat.id} onclick={onopen} title={tr("Open in the note")}>
  <span class="tier" class:core={stat.tier === "core"}>{stat.tier === "core" ? tr("Core") : tr("Detail")}</span>
  <span class="text">{stat.text}{#if stat.status === "check"}<span class="check"> {tr("· source changed")}</span>{/if}</span>
  <span class="state" class:due={stat.due}>{stat.isNew ? tr("new") : stat.due ? tr("due") : percent(stat.mastery)}</span>
  <LevelBar value={stat.mastery} />
</button>

<style>
  .stat-item {
    display: flex;
    align-items: center;
    gap: 16px;
    width: 100%;
    min-height: 56px;
    padding: 10px 16px;
    border-radius: 9px;
    text-align: left;
  }

  .stat-item:active {
    background: #161b22;
  }

  .tier {
    flex: none;
    min-width: 74px;
    padding: 0 8px;
    white-space: nowrap;
    height: 28px;
    border: 1px solid var(--su-muted);
    border-radius: 14px;
    font-size: 15px;
    font-weight: 600;
    line-height: 26px;
    color: var(--su-muted);
    text-align: center;
  }

  .tier.core {
    border-color: var(--su-accent);
    color: var(--su-accent);
  }

  .text {
    flex: 1;
    min-width: 0;
    font-size: 21px;
    line-height: 28px;
  }

  .check {
    color: var(--su-grade-open);
    font-size: 17px;
  }

  .state {
    flex: none;
    min-width: 60px;
    white-space: nowrap;
    font-size: 17px;
    color: var(--su-muted);
    text-align: right;
  }

  .state.due {
    color: var(--su-grade-open);
    font-weight: 600;
  }
</style>
