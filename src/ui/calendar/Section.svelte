<!-- A panel section: bold 32 px heading (+ grey note, e.g. "(aus Stats übernommen)") and its content. -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, note = "", gap = 8, children }: { title: string; note?: string; gap?: number; children: Snippet } =
    $props();
</script>

<section class="section">
  <h3 class="heading" style:margin-bottom="{gap}px">
    {title}{#if note}&nbsp;<span class="note">{note}</span>{/if}
  </h3>
  {@render children()}
</section>

<style>
  .heading {
    font-size: 32px;
    font-weight: 700;
    line-height: 39px;
  }

  .note {
    font-weight: 400;
    color: var(--cal-muted);
  }
</style>
