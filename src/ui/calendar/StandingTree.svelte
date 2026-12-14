<!-- Scope tree of an event with mastery bars (same tree as the Stats page, plan §8.3). -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import type { StandingNodeVM } from "../vm/calendar";
  import StandingRow from "./StandingRow.svelte";

  let { nodes }: { nodes: StandingNodeVM[] } = $props();
</script>

{#if nodes.length}
  <ul class="tree">
    {#each nodes as node (node.id)}
      <StandingRow {node} />
    {/each}
  </ul>
{:else}
  <p class="empty">{tr("No topics linked to this event yet.")}</p>
{/if}

<style>
  .tree {
    margin-left: 42px;
  }

  .empty {
    font-size: 24px;
    color: var(--cal-muted);
  }
</style>
