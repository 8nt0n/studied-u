<!--
  Manual scope editing (plan §6.2): the subject's whole topic tree with tick boxes; a topic ticks/unticks every
  stat below it. Saved as stat ids in the event note (CalendarService.setScope).
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { untrack } from "svelte";
  import ActionButton from "../shared/ActionButton.svelte";
  import type { ScopeEditorVM, ScopeOptionVM } from "../vm/calendar";
  import { scopeTick, toggleIds } from "./model";

  let {
    editor,
    onsave,
    oncancel,
    saveLabel = tr("Save scope"),
    countLabel = tr("stats in scope"),
  }: { editor: ScopeEditorVM; onsave: (statIds: string[]) => void | Promise<void>; oncancel: () => void; saveLabel?: string; countLabel?: string } = $props();

  let scope: string[] = $state(untrack(() => [...editor.scope]));
  let open: string[] = $state([]);
  let saving = $state(false);
  const set = $derived(new Set(scope));

  function toggle(node: ScopeOptionVM) {
    scope = toggleIds(scope, node.statIds, scopeTick(node, set) !== "all");
  }

  function expand(node: ScopeOptionVM) {
    open = open.includes(node.id) ? open.filter((x) => x !== node.id) : [...open, node.id];
  }

  async function save() {
    saving = true;
    try {
      await onsave(scope);
    } finally {
      saving = false;
    }
  }
</script>

{#snippet rows(nodes: ScopeOptionVM[], depth: number)}
  {#each nodes as node (node.id)}
    {@const tick = scopeTick(node, set)}
    <li class="row" class:leaf={!!node.statId} data-scope-node={node.id}>
      <div class="line" style:padding-left="{depth * 28}px">
        {#if node.children.length}
          <button class="exp" aria-label={open.includes(node.id) ? tr("Collapse") : tr("Expand")} aria-expanded={open.includes(node.id)} onclick={() => expand(node)}>
            <svg width="16" height="17" viewBox="0 0 16 17" aria-hidden="true">
              {#if open.includes(node.id)}<path d="M0 4 L16 4 L8 16 Z" />{:else}<path d="M4 0.5 L16 8.5 L4 16.5 Z" />{/if}
            </svg>
          </button>
        {:else}
          <span class="exp"></span>
        {/if}
        <button class="pick" role="checkbox" aria-checked={tick === "all" ? "true" : tick === "some" ? "mixed" : "false"} onclick={() => toggle(node)}>
          <span class="box {tick}">{#if tick === "all"}✓{:else if tick === "some"}–{/if}</span>
          <span class="label">{node.label}</span>
          {#if !node.statId}<span class="count">{node.statIds.filter((id) => set.has(id)).length}/{node.statIds.length}</span>{/if}
        </button>
      </div>
      {#if node.children.length && open.includes(node.id)}
        <ul>{@render rows(node.children, depth + 1)}</ul>
      {/if}
    </li>
  {/each}
{/snippet}

<div class="editor">
  <div class="bar">
    <span class="sum">{scope.length} {countLabel}</span>
    <ActionButton size="sm" onclick={oncancel}>{tr("Cancel")}</ActionButton>
    <ActionButton size="sm" variant="primary" disabled={saving} onclick={save}>{saveLabel}</ActionButton>
  </div>
  {#if editor.note}<p class="note">{editor.note}</p>{/if}
  <ul class="tree">{@render rows(editor.nodes, 0)}</ul>
</div>

<style>
  .bar {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 16px;
  }

  .sum {
    flex: 1;
    font-size: 22px;
    color: var(--cal-muted);
  }

  .note {
    margin-bottom: 12px;
    font-size: 22px;
    color: var(--cal-muted);
  }

  .line {
    display: flex;
    align-items: center;
    min-height: 48px;
  }

  .exp {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    fill: var(--cal-muted);
  }

  .pick {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 14px;
    min-width: 0;
    min-height: 44px;
    text-align: left;
  }

  .box {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: 2px solid var(--cal-muted);
    border-radius: 6px;
    font-size: 20px;
    font-weight: 700;
    color: #000000;
  }

  .box.all,
  .box.some {
    border-color: var(--su-accent);
    background: var(--su-accent);
  }

  .label {
    overflow: hidden;
    font-size: 26px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .leaf .label {
    font-size: 22px;
    color: var(--cal-muted);
  }

  .count {
    margin-left: auto;
    padding-right: 8px;
    font-size: 20px;
    color: var(--cal-muted);
  }
</style>
