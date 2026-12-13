<!--
  Text with $inline$ / $$display$$ formulas: Obsidian's MathJax (services.renderMath), else readable plain text (texToText).
  The text between formulas goes through inlineMarkup: entities (&uuml;) become characters, **bold**, *italic*, `code`
  and <b>/<i>/<sup>/<sub> are styled, other tags dropped. Only text nodes are rendered, never HTML.
-->
<script lang="ts">
  import { inlineMarkup, type Run } from "../../core/tasks/markup";
  import { getServices } from "../services";
  import { splitMath, texToText } from "./model";

  let { text }: { text: string } = $props();

  const services = getServices();
  const segments = $derived(splitMath(text).map((seg) => ({ ...seg, runs: seg.kind === "text" ? inlineMarkup(seg.text) : ([] as Run[]) })));

  function math(node: HTMLElement, seg: { tex: string; display: boolean }) {
    const draw = () => {
      try {
        const el = services.renderMath?.(seg.tex, seg.display);
        if (el) node.replaceChildren(el);
      } catch {
        // keep the TeX text
      }
    };
    draw();
    void services.mathReady?.then(draw);
  }
</script>

{#each segments as seg, i (i)}{#if seg.kind === "text"}{#each seg.runs as run, j (j)}{#if run.code}<code>{run.text}</code>{:else if run.sup}<sup>{run.text}</sup>{:else if run.sub}<sub>{run.text}</sub>{:else if run.strong && run.em}<strong><em>{run.text}</em></strong>{:else if run.strong}<strong>{run.text}</strong>{:else if run.em}<em>{run.text}</em>{:else}{run.text}{/if}{/each}{:else}<span class="math" class:display={seg.display} use:math={seg}>{texToText(seg.tex)}</span>{/if}{/each}

<style>
  code {
    font-family: var(--font-monospace, ui-monospace, monospace);
    font-size: 0.92em;
    padding: 0 4px;
    border-radius: 4px;
    background: rgba(127, 127, 127, 0.18);
  }

  .math {
    font-family: "Cambria Math", "STIX Two Math", serif;
    font-style: italic;
  }

  .display {
    display: block;
    margin: 8px 0;
    text-align: center;
  }
</style>
