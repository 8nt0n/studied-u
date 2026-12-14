<!-- Settings › Subjects: rename, hide, exclude Lernbereiche (excluded folders are not scanned or extracted). -->
<script lang="ts">
  import { LANG_INFO, LANGS, tr, type Lang } from "../../core/i18n";
  import { getServices } from "../services";
  import ActionButton from "../shared/ActionButton.svelte";
  import type { SettingsVM } from "../vm/settings";
  import TextInput from "./TextInput.svelte";
  import Toggle from "./Toggle.svelte";

  let { vm, onvm }: { vm: SettingsVM; onvm: (vm: SettingsVM) => void } = $props();
  const { settings } = getServices();

  const names: Record<string, string> = $state({});
  const nameOf = (id: string, current: string) => names[id] ?? current;

  async function rename(id: string) {
    const next = await settings.renameSubject(id, names[id] ?? "");
    delete names[id];
    onvm(next);
  }
</script>

<p class="intro">{tr("Subjects are the folders in “Fächer”, Lernbereiche the folders inside them. Tap a Lernbereich to exclude it.")}</p>
{#each vm.subjects as s (s.id)}
  <section class="subject" class:hidden-subject={s.hidden} data-subject={s.id}>
    <div class="head">
      <span class="emoji">{s.emoji ?? "📁"}</span>
      <TextInput bind:value={() => nameOf(s.id, s.name), (v) => (names[s.id] = v)} placeholder={s.folderName} label={tr("Name of {folderName}", { folderName: s.folderName })} width={380} onsubmit={() => rename(s.id)} />
      {#if names[s.id] !== undefined && names[s.id] !== s.name}
        <ActionButton size="sm" onclick={() => rename(s.id)}>{tr("Rename")}</ActionButton>
      {/if}
      <span class="spacer"></span>
      <label class="ai-lang">
        <span>{tr("AI language")}</span>
        <select
          value={s.language ?? ""}
          disabled={s.hidden}
          onchange={async (e) => onvm(await settings.setSubjectLanguage(s.id, (e.currentTarget.value || null) as Lang | null))}
        >
          <option value="">{tr("Like the app")}</option>
          {#each LANGS as l (l)}
            <option value={l}>{LANG_INFO[l].native}</option>
          {/each}
        </select>
      </label>
      <span class="shown">{s.hidden ? tr("Hidden") : tr("Shown")}</span>
      <Toggle on={!s.hidden} label={tr("Show {name}", { name: s.name })} onchange={async (on) => onvm(await settings.setSubjectHidden(s.id, !on))} />
    </div>
    {#if s.areas.length}
      <div class="areas">
        {#each s.areas as a (a.folder)}
          <button class="area" class:excluded={a.excluded} aria-pressed={!a.excluded} disabled={s.hidden} onclick={async () => onvm(await settings.setAreaExcluded(a.folder, !a.excluded))}>
            {a.name}
          </button>
        {/each}
      </div>
    {/if}
  </section>
{/each}

<style>
  .intro {
    margin-bottom: 8px;
    font-size: 18px;
    line-height: 24px;
    color: var(--su-muted);
  }

  .subject {
    padding: 18px 0;
    border-bottom: 1px solid #262b33;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .emoji {
    width: 40px;
    font-size: 30px;
    text-align: center;
  }

  .spacer {
    flex: 1;
  }

  .shown {
    font-size: 18px;
    color: var(--su-muted);
  }

  .areas {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin: 14px 0 0 54px;
  }

  .area {
    height: 38px;
    padding: 0 16px;
    border: 1px solid var(--su-muted);
    border-radius: 19px;
    font-size: 17px;
    color: var(--su-text);
  }

  .area.excluded {
    border-style: dashed;
    border-color: #3a3a3a;
    color: #5a5a5a;
    text-decoration: line-through;
  }

  .area:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .ai-lang {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-right: 18px;
    font-size: 16px;
    color: var(--su-muted);
  }

  .ai-lang select {
    height: 36px;
    padding: 0 12px;
    border: 1px solid var(--su-muted);
    border-radius: 18px;
    font-size: 16px;
    color: var(--su-text);
    cursor: pointer;
  }

  .ai-lang select:disabled {
    opacity: 0.4;
  }

  .ai-lang option {
    background: #15181d;
    color: #e8e8e8;
  }

  .hidden-subject .emoji {
    opacity: 0.4;
  }
</style>
