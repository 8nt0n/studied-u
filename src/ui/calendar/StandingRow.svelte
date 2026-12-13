<!--
  One topic of the Standing tree: triangle (only when it has subtopics), label, mastery bar.
  Top level: white, 40 px rows. Subtopics: grey, 32 px rows, indented by 18 px (Calendar-2.png).
  The whole line is the tap target for expanding/collapsing.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import type { StandingNodeVM } from "../vm/calendar";
  import MasteryBar from "./MasteryBar.svelte";
  import Self from "./StandingRow.svelte";

  let { node, depth = 0 }: { node: StandingNodeVM; depth?: number } = $props();

  let open = $state(untrack(() => node.expanded));
  const hasChildren = $derived(node.children.length > 0);
</script>

<li class="node" class:sub={depth > 0} data-node={node.id}>
  {#if hasChildren}
    <button
      class="line"
      style:padding-left="{depth * 18}px"
      aria-expanded={open}
      onclick={() => (open = !open)}
    >
      <svg class="tri" width="16" height="17" viewBox="0 0 16 17" aria-hidden="true">
        {#if open}
          <path d="M0 4 L16 4 L8 16 Z" />
        {:else}
          <path d="M4 0.5 L16 8.5 L4 16.5 Z" />
        {/if}
      </svg>
      <span class="label">{node.label}</span>
      <MasteryBar value={node.mastery} />
    </button>
  {:else}
    <div class="line" style:padding-left="{depth * 18}px">
      <span class="tri"></span>
      <span class="label">{node.label}</span>
      <MasteryBar value={node.mastery} />
    </div>
  {/if}
  {#if open && hasChildren}
    <ul class="children">
      {#each node.children as child (child.id)}
        <Self node={child} depth={depth + 1} />
      {/each}
    </ul>
  {/if}
</li>

<style>
  .line {
    display: flex;
    align-items: center;
    width: 100%;
    height: 40px;
    font-size: 32px;
    line-height: 40px;
    color: #ffffff;
    white-space: nowrap;
  }

  .sub > .line {
    height: 32px;
    line-height: 32px;
    color: var(--cal-muted);
  }

  .tri {
    display: block;
    flex: none;
    width: 16px;
    height: 17px;
    margin: 2px 13px 0 0;
    fill: var(--cal-muted);
  }

  .label {
    margin-right: 18px;
  }

  .children {
    margin: 6px 0;
  }

  button.line:active .label {
    opacity: 0.7;
  }
</style>
