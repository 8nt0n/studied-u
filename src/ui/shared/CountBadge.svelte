<!-- Small count pill (Review inbox badge). Hidden when the count is 0. -->
<script lang="ts">
  let { count }: { count: number } = $props();
</script>

{#if count > 0}<span class="count-badge">{count > 99 ? "99+" : count}</span>{/if}

<style>
  .count-badge {
    display: inline-block;
    min-width: 28px;
    height: 28px;
    padding: 0 8px;
    border-radius: 14px;
    background: var(--su-grade-open);
    color: #000000;
    font-size: 16px;
    font-weight: 700;
    line-height: 28px;
    text-align: center;
  }
</style>
