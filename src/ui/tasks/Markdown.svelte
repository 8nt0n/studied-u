<!--
  Markdown of a task (flashcard back, explain lesson): Obsidian's renderer when available (services.renderMarkdown,
  formulas included); in the preview a plain fallback (paragraphs, list lines, ** / * stripped).
-->
<script lang="ts">
  import { getServices } from "../services";
  import RichText from "./RichText.svelte";

  let { markdown }: { markdown: string } = $props();

  const services = getServices();
  const paragraphs = $derived(
    markdown
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/(^|[^*])\*([^*]+)\*/g, "$1$2").split("\n"))
      .filter((p) => p.some((l) => l.trim())),
  );

  function render(node: HTMLElement, md: string) {
    node.replaceChildren();
    services.renderMarkdown?.(md, node);
  }
</script>

{#if services.renderMarkdown}
  <div class="md" use:render={markdown}></div>
{:else}
  <div class="md">
    {#each paragraphs as lines, i (i)}
      <p>
        {#each lines as line, j (j)}{#if j > 0}<br />{/if}<RichText text={line} />{/each}
      </p>
    {/each}
  </div>
{/if}

<style>
  .md p {
    margin: 0 0 14px;
  }
</style>
