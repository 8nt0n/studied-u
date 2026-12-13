<!-- Settings › AI: API keys (only "set"/"not set" is ever shown), trigger words, this month's usage + fallbacks. -->
<script lang="ts">
  import { untrack } from "svelte";
  import { parseWordList } from "../../core/settings-ops";
  import { getServices } from "../services";
  import ActionButton from "../shared/ActionButton.svelte";
  import type { KeyProvider, SettingsVM } from "../vm/settings";
  import { fallbackLine, monthLabel, usageLine } from "./format";
  import Row from "./Row.svelte";
  import TextInput from "./TextInput.svelte";

  let { vm, onvm }: { vm: SettingsVM; onvm: (vm: SettingsVM) => void } = $props();
  const { settings } = getServices();

  const PROVIDERS: { id: KeyProvider; name: string; desc: string }[] = [
    { id: "deepseek", name: "DeepSeek key", desc: "First choice for every job (cheap, off-peak discounts)." },
    { id: "gemini", name: "Gemini key", desc: "Fallback, and the only provider for requests with trigger words." },
  ];
  // What the user types; cleared after saving. Existing keys are never read back.
  const typed: Record<KeyProvider, string> = $state({ deepseek: "", gemini: "" });
  let words = $state(untrack(() => vm.triggerWords.join(", ")));
  let wordsSaved = $state(false);

  async function saveKey(p: KeyProvider, value: string) {
    onvm(await settings.setKey(p, value));
    typed[p] = "";
  }

  async function saveWords() {
    const next = await settings.setTriggerWords(parseWordList(words));
    words = next.triggerWords.join(", ");
    wordsSaved = true;
    onvm(next);
  }
</script>

{#each PROVIDERS as p (p.id)}
  <Row label={p.name} desc="{p.desc} Stored in Obsidian's secret storage on this device, never synced.">
    <span class="key-state" class:set={vm.keys[p.id]}>{vm.keys[p.id] ? "Set" : "Not set"}</span>
    <TextInput type="password" bind:value={typed[p.id]} placeholder={vm.keys[p.id] ? "Replace key" : "Paste key"} label={p.name} width={260} onsubmit={() => typed[p.id] && saveKey(p.id, typed[p.id])} />
    <ActionButton disabled={!typed[p.id].trim()} onclick={() => saveKey(p.id, typed[p.id])}>Save</ActionButton>
    {#if vm.keys[p.id]}<ActionButton variant="danger" onclick={() => saveKey(p.id, "")}>Clear</ActionButton>{/if}
  </Row>
{/each}

<Row label="Trigger words" desc={'Requests that contain one of these go to Gemini only. Comma-separated word stems; "Mao" in quotes matches the whole word only.'}>
  <ActionButton onclick={saveWords}>{wordsSaved ? "Saved" : "Save"}</ActionButton>
</Row>
<textarea class="words" bind:value={words} oninput={() => (wordsSaved = false)} aria-label="Trigger words" spellcheck="false"></textarea>

<Row label="Usage · {monthLabel(vm.ai.month)}" desc="{usageLine(vm.ai.summary)}. {fallbackLine(vm.ai.summary)} From the logs of all devices." />

<style>
  .key-state {
    min-width: 84px;
    font-size: 18px;
    font-weight: 600;
    color: var(--su-muted);
  }

  .key-state.set {
    color: var(--su-accent);
  }

  .words {
    display: block;
    width: 100%;
    height: 120px;
    margin: 14px 0 6px;
    padding: 12px 16px;
    border: 1px solid var(--su-card-border);
    border-radius: 11px;
    background: #000000;
    resize: none;
    font-size: 19px;
    line-height: 27px;
    color: #c9c9c9;
  }
</style>
