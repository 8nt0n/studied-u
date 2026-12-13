<!--
  Mastery bar like Calendar-2: green fill, the rest of 100 % a dotted grey line. Same look as the Calendar's
  MasteryBar, but with a width prop (100 px there).
-->
<script lang="ts">
  let { value, width = 100 }: { value: number; width?: number } = $props();

  const fill = $derived(value > 0 ? Math.max(5, Math.round(Math.min(1, value) * width)) : 0);
</script>

<span class="level-bar" style:width="{width}px" role="img" aria-label="{Math.round(value * 100)} %">
  {#if fill > 0}<span class="fill" style:width="{fill}px"></span>{/if}
</span>

<style>
  .level-bar {
    position: relative;
    display: block;
    flex: none;
    height: 5px;
    background: repeating-linear-gradient(90deg, var(--su-muted) 0 1px, transparent 1px 3px, var(--su-muted) 3px 4px) 0 2px / 100% 1px no-repeat;
  }

  .fill {
    position: absolute;
    left: 0;
    top: 0;
    height: 5px;
    border-radius: 2.5px;
    background: var(--su-accent);
  }
</style>
