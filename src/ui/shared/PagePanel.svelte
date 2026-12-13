<!--
  The right-hand panel of the Calendar (Calendar-2.png) as a reusable frame: title + grey meta text, grey rule,
  scrollable body. Default geometry = the Calendar detail panel (675,173 1179×808).
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    title,
    meta = "",
    left = 675,
    top = 173,
    width = 1179,
    height = 808,
    children,
  }: { title: string; meta?: string; left?: number; top?: number; width?: number; height?: number; children: Snippet } = $props();
</script>

<article class="page-panel" aria-label={title} style:left="{left}px" style:top="{top}px" style:width="{width}px" style:height="{height}px">
  <h2 class="title">{title}</h2>
  {#if meta}<p class="meta">{meta}</p>{/if}
  <div class="rule"></div>
  <div class="body">{@render children()}</div>
</article>

<style>
  .page-panel {
    position: absolute;
    border: 1px solid var(--su-muted);
    border-radius: 11px;
    background: var(--su-panel);
    overflow: hidden;
  }

  .title {
    position: absolute;
    left: 38px;
    top: 23px;
    max-width: 52%;
    overflow: hidden;
    font-size: 32px;
    font-weight: 700;
    line-height: 39px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .meta {
    position: absolute;
    right: 39px;
    top: 26px;
    max-width: 44%;
    overflow: hidden;
    font-size: 20px;
    line-height: 24px;
    color: var(--su-muted);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .rule {
    position: absolute;
    left: 37px;
    right: 22px;
    top: 78px;
    height: 2px;
    background: var(--su-muted);
  }

  .body {
    position: absolute;
    left: 38px;
    right: 22px;
    top: 80px;
    bottom: 0;
    padding: 20px 16px 40px 0;
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-width: none;
  }

  .body::-webkit-scrollbar {
    display: none;
  }
</style>
