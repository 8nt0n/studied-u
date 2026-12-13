<!-- Green mastery bar, 100 px = 100 %; the rest of the 100 % is a dotted grey line (Calendar-2.png). -->
<script lang="ts">
  let { value }: { value: number } = $props();

  const width = $derived(value > 0 ? Math.max(5, Math.round(Math.min(1, value) * 100)) : 0);
</script>

<span class="bar" role="img" aria-label="{Math.round(value * 100)} %">
  {#if width > 0}<span class="fill" style:width="{width}px"></span>{/if}
</span>

<style>
  .bar {
    position: relative;
    display: block;
    flex: none;
    width: 100px;
    height: 5px;
    background: repeating-linear-gradient(
        90deg,
        var(--cal-muted) 0 1px,
        transparent 1px 3px,
        var(--cal-muted) 3px 4px
      )
      0 2px / 100% 1px no-repeat;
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
