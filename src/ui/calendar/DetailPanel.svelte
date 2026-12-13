<!--
  The right panel of Calendar-2.png: title + date, grey rule, scrollable body. Also used for the day
  summary (days without events). Positions in canvas px as measured in the mockup.
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, dateText, children }: { title: string; dateText: string; children: Snippet } = $props();
</script>

<article class="panel" aria-label={title}>
  <h2 class="title">{title}</h2>
  <p class="date">{dateText}</p>
  <div class="rule"></div>
  <div class="body">{@render children()}</div>
</article>

<style>
  .panel {
    position: absolute;
    left: 675px;
    top: 173px;
    width: 1179px;
    height: 808px;
    border: 1px solid var(--cal-muted);
    border-radius: 11px;
    background: var(--su-panel);
    overflow: hidden;
  }

  .title {
    position: absolute;
    left: 38px;
    top: 23px;
    max-width: 840px;
    overflow: hidden;
    font-size: 32px;
    font-weight: 700;
    line-height: 39px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .date {
    position: absolute;
    right: 39px;
    top: 26px;
    font-size: 20px;
    line-height: 24px;
    color: var(--cal-muted);
    white-space: nowrap;
  }

  .rule {
    position: absolute;
    left: 37px;
    right: 22px;
    top: 78px;
    height: 2px;
    background: var(--cal-muted);
  }

  .body {
    position: absolute;
    left: 38px;
    right: 22px;
    top: 80px;
    bottom: 0;
    padding: 15px 0 40px;
    overflow-x: hidden;
    overflow-y: auto;
    scrollbar-width: none;
    -webkit-user-select: text;
    user-select: text;
  }

  .body::-webkit-scrollbar {
    display: none;
  }
</style>
