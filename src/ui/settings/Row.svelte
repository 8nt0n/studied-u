<!-- One settings line: label + grey description on the left, the control on the right. -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { label, desc = "", children }: { label: string; desc?: string; children?: Snippet } = $props();
</script>

<div class="su-row">
  <div class="text">
    <p class="label">{label}</p>
    {#if desc}<p class="desc">{desc}</p>{/if}
  </div>
  {#if children}<div class="control">{@render children()}</div>{/if}
</div>

<style>
  .su-row {
    display: flex;
    align-items: center;
    gap: 32px;
    min-height: 76px;
    padding: 14px 0;
    border-bottom: 1px solid #262b33;
  }

  .text {
    flex: 1;
    min-width: 0;
  }

  .label {
    font-size: 24px;
    font-weight: 600;
    line-height: 30px;
  }

  .desc {
    margin-top: 4px;
    font-size: 17px;
    line-height: 23px;
    color: var(--su-muted);
  }

  .control {
    flex: none;
    display: flex;
    align-items: center;
    gap: 12px;
  }
</style>
