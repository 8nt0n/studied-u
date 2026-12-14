<!-- Settings › Language: the app's language, which the AI also writes in (a subject can have its own). -->
<script lang="ts">
  import { LANG_INFO, LANGS, tr, type LangSetting } from "../../core/i18n";
  import { getServices } from "../services";
  import type { SettingsVM } from "../vm/settings";

  let { vm, onvm }: { vm: SettingsVM; onvm: (vm: SettingsVM) => void } = $props();
  const { settings } = getServices();

  const options = $derived<{ id: LangSetting; label: string }[]>([
    { id: "auto", label: tr("Automatic ({language})", { language: LANG_INFO[vm.language.app].native }) },
    ...LANGS.map((id) => ({ id, label: LANG_INFO[id].native })),
  ]);

  async function choose(id: LangSetting) {
    if (id !== vm.language.setting) onvm(await settings.setLanguage(id));
  }
</script>

<p class="intro">{tr("The language of Studied.u. The AI writes feedback, chat answers, lessons and podcasts in it too.")}</p>
<div class="langs" role="radiogroup" aria-label={tr("Language")}>
  {#each options as o (o.id)}
    <button class="lang" role="radio" aria-checked={vm.language.setting === o.id} class:on={vm.language.setting === o.id} onclick={() => choose(o.id)}>
      {o.label}
    </button>
  {/each}
</div>
<p class="note">{tr("A subject can have its own AI language, for a language class: Settings › Subjects. Tasks made from your notes use the language of the notes.")}</p>

<style>
  .intro,
  .note {
    font-size: 18px;
    line-height: 24px;
    color: var(--su-muted);
  }

  .langs {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin: 18px 0 22px;
  }

  .lang {
    height: 42px;
    padding: 0 18px;
    border: 1px solid var(--su-muted);
    border-radius: 21px;
    font-size: 18px;
    color: var(--su-text);
  }

  .lang.on {
    border-color: var(--su-accent);
    background: color-mix(in srgb, var(--su-accent) 18%, transparent);
  }
</style>
