<!--
  One proposal of the Review inbox: the source block (plain text) on the left, its proposed stats on the right.
  Every stat can be edited, deleted and switched core ↔ detail; edits are saved when a field loses focus.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { untrack } from "svelte";
  import ActionButton from "../shared/ActionButton.svelte";
  import type { ReviewBlockVM, ReviewStatVM } from "../vm/review";
  import { BLOCK_LABELS, cleanStats, KIND_LABELS, sameStats } from "./model";

  let {
    block,
    canWrite,
    disabledReason,
    onsave,
    onaccept,
    onreject,
  }: {
    block: ReviewBlockVM;
    canWrite: boolean;
    disabledReason: string;
    onsave: (stats: ReviewStatVM[]) => void;
    onaccept: () => void;
    onreject: () => void;
  } = $props();

  let stats = $state(untrack(() => $state.snapshot(block.stats)));
  let saved = untrack(() => $state.snapshot(block.stats));

  function commit() {
    const next = cleanStats(stats);
    if (sameStats(next, saved)) return;
    saved = structuredClone(next);
    onsave(next);
  }

  function toggleTier(i: number) {
    stats[i]!.tier = stats[i]!.tier === "core" ? "detail" : "core";
    commit();
  }

  function remove(i: number) {
    stats.splice(i, 1);
    commit();
  }

  const empty = $derived(cleanStats(stats).length === 0);
</script>

<section class="block-row" data-block={block.hash}>
  <div class="source">
    <p class="where">{tr(BLOCK_LABELS[block.kind] ?? block.kind)}{block.headingPath.length ? ` · ${block.headingPath.join(" › ")}` : ""}</p>
    <p class="text">{block.text}</p>
  </div>
  <div class="proposals">
    {#each stats as stat, i (i)}
      <div class="stat">
        <textarea class="stat-text" rows="2" bind:value={stat.text} onblur={commit} disabled={!canWrite} aria-label={tr("Stat text")}></textarea>
        <div class="stat-meta">
          <button class="tier" class:core={stat.tier === "core"} disabled={!canWrite} onclick={() => toggleTier(i)} aria-label={tr("Switch core / detail")}>
            {stat.tier === "core" ? tr("Core") : tr("Detail")}
          </button>
          <span class="kind">{tr(KIND_LABELS[stat.kind] ?? stat.kind)}</span>
          <button class="remove" disabled={!canWrite} onclick={() => remove(i)} aria-label={tr("Delete stat")}>{tr("Delete")}</button>
        </div>
      </div>
    {:else}
      <p class="none">{tr("No stats left: accepting rejects this block.")}</p>
    {/each}
    <div class="actions">
      <ActionButton size="sm" variant="primary" disabled={!canWrite} title={disabledReason} onclick={() => (commit(), onaccept())}>
        {empty ? tr("Done") : tr("Accept")}
      </ActionButton>
      <ActionButton size="sm" disabled={!canWrite} title={disabledReason} onclick={onreject}>{tr("Reject")}</ActionButton>
    </div>
  </div>
</section>

<style>
  .block-row {
    display: flex;
    gap: 40px;
    padding: 24px 0;
    border-bottom: 1px solid #262b33;
  }

  .block-row:first-child {
    padding-top: 4px;
  }

  .source {
    flex: none;
    width: 440px;
    -webkit-user-select: text;
    user-select: text;
  }

  .where {
    margin-bottom: 8px;
    font-size: 16px;
    line-height: 20px;
    color: var(--su-muted);
  }

  .text {
    font-size: 20px;
    line-height: 29px;
    color: #c9c9c9;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .proposals {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .stat {
    padding: 12px 16px 10px;
    border: 1px solid var(--su-card-border);
    border-radius: 11px;
  }

  .stat-text {
    display: block;
    width: 100%;
    min-height: 58px;
    field-sizing: content;
    resize: none;
    font-size: 21px;
    line-height: 29px;
    color: var(--su-text);
  }

  .stat-meta {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-top: 6px;
  }

  .tier {
    height: 30px;
    padding: 0 14px;
    border: 1px solid var(--su-muted);
    border-radius: 15px;
    font-size: 16px;
    font-weight: 600;
    color: var(--su-muted);
  }

  .tier.core {
    border-color: var(--su-accent);
    color: var(--su-accent);
  }

  .kind {
    font-size: 16px;
    color: var(--su-muted);
  }

  .remove {
    margin-left: auto;
    height: 30px;
    padding: 0 6px;
    font-size: 16px;
    color: var(--su-muted);
  }

  .remove:not(:disabled):active {
    color: var(--su-danger);
  }

  .tier:disabled,
  .remove:disabled {
    cursor: default;
    opacity: 0.5;
  }

  .none {
    font-size: 18px;
    color: var(--su-muted);
  }

  .actions {
    display: flex;
    gap: 12px;
  }
</style>
