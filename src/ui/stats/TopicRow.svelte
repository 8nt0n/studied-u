<!--
  One row of the Stats tree (Lernbereich or topic): triangle when it has subtopics, label, number of stats,
  due count, mastery bar. Tapping selects the node (panel) and opens/closes its subtopics.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { untrack } from "svelte";
  import LevelBar from "../shared/LevelBar.svelte";
  import type { OverviewNode } from "../vm/stats";
  import Self from "./TopicRow.svelte";

  let { node, depth = 0, selected, expanded, onselect }: { node: OverviewNode; depth?: number; selected: string | null; expanded: ReadonlySet<string>; onselect: (id: string) => void } = $props();

  let open = $state(untrack(() => expanded.has(node.id)));
  const hasChildren = $derived(node.children.length > 0);

  function tap() {
    if (hasChildren && (selected === node.id || !open)) open = !open;
    onselect(node.id);
  }
</script>

<li class="topic-row" class:sub={depth > 0}>
  <button class="line" class:selected={selected === node.id} style:padding-left="{14 + depth * 22}px" aria-expanded={hasChildren ? open : undefined} data-node={node.id} onclick={tap}>
    {#if hasChildren}
      <svg class="tri" width="14" height="15" viewBox="0 0 16 17" aria-hidden="true">
        {#if open}<path d="M0 4 L16 4 L8 16 Z" />{:else}<path d="M4 0.5 L16 8.5 L4 16.5 Z" />{/if}
      </svg>
    {:else}
      <span class="tri"></span>
    {/if}
    <span class="label">{node.label}</span>
    <span class="count">{node.statCount}</span>
    <span class="due" class:none={node.due === 0}>{node.due ? tr("{due} due", { due: node.due }) : ""}</span>
    <LevelBar value={node.mastery} />
  </button>
  {#if open && hasChildren}
    <ul>
      {#each node.children as child (child.id)}
        <Self node={child} depth={depth + 1} {selected} {expanded} {onselect} />
      {/each}
    </ul>
  {/if}
</li>

<style>
  .line {
    display: flex;
    align-items: center;
    width: 100%;
    height: 46px;
    padding-right: 14px;
    border: 1px solid transparent;
    border-radius: 9px;
    font-size: 24px;
    font-weight: 600;
    color: #ffffff;
    white-space: nowrap;
  }

  .sub > .line {
    height: 38px;
    font-size: 20px;
    font-weight: 400;
    color: #b5b5b5;
  }

  .line.selected {
    border-color: var(--su-muted);
    background: var(--su-panel);
    color: #ffffff;
  }

  .line:active {
    background: #111111;
  }

  .tri {
    display: block;
    flex: none;
    width: 14px;
    height: 15px;
    margin-right: 12px;
    fill: var(--su-muted);
  }

  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .count {
    flex: none;
    width: 40px;
    font-size: 17px;
    font-weight: 400;
    color: var(--su-muted);
    text-align: right;
  }

  .due {
    flex: none;
    min-width: 72px;
    white-space: nowrap;
    margin-right: 12px;
    font-size: 17px;
    font-weight: 600;
    color: var(--su-grade-open);
    text-align: right;
  }
</style>
