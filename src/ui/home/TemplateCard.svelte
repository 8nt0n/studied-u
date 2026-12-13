<!-- One prompt template card (180 x 180, mockup Stats 689,550): icon + title, grey template text below. -->
<script lang="ts">
  import Emoji from "../shared/Emoji.svelte";
  import type { PromptTemplateVM } from "../vm/home";
  import ProgressRing from "./ProgressRing.svelte";

  let { template, onpick }: { template: PromptTemplateVM; onpick: (t: PromptTemplateVM) => void } = $props();
</script>

<button class="template-card" data-template={template.id} onclick={() => onpick(template)}>
  <span class="head">
    {#if template.icon.type === "ring"}
      <ProgressRing value={template.icon.value} size={24} stroke={5} />
    {:else}
      <Emoji name={template.icon.file} size={25} />
    {/if}
    <span class="title">{template.title}</span>
  </span>
  <span class="text">{template.text}</span>
</button>

<style>
  .template-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: 180px;
    height: 180px;
    padding: 13px 10px 0 12px;
    border: 1px solid var(--su-card-border);
    border-radius: 10px;
    text-align: left;
    transition: background 0.12s;
  }

  .template-card:active {
    background: #0d1117;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 30px;
  }

  .title {
    font-size: 24px;
    font-weight: 600;
    color: var(--su-text);
    letter-spacing: 0.005em;
  }

  .text {
    margin-top: 8px;
    font-size: 20px;
    line-height: 24px;
    color: #797979;
    letter-spacing: 0.01em;
  }
</style>
