<!--
  Weekly Wrap-Up (plan §6.5, no mockup; layout of the Calendar pages). Left: the week's numbers. Right, in steps:
  gains and losses → the questions → (optional) picking the focus from the topic tree → saved. Route param day.
  Preview: --state step=questions|pick|done.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { getServices } from "../services";
  import ScopeEditor from "../calendar/ScopeEditor.svelte";
  import ActionButton from "../shared/ActionButton.svelte";
  import Emoji from "../shared/Emoji.svelte";
  import LevelBar from "../shared/LevelBar.svelte";
  import PageHeader from "../shared/PageHeader.svelte";
  import PagePanel from "../shared/PagePanel.svelte";
  import { MOOD_ICONS, MOOD_LABELS, SCALE_POINTS } from "../wrapup/model";
  import type { WrapupInput, WrapupResult, WrapupVM } from "../vm/wrapup";
  import type { ScreenProps } from "./types";

  let { params }: ScreenProps = $props();

  type Step = "week" | "questions" | "pick" | "done";
  const services = getServices();
  let vm = $state<WrapupVM | null>(null);
  let error = $state<string | null>(null);
  let step = $state<Step>("week");
  let form = $state<WrapupInput>({ howWas: "", weakSpots: "", focusText: "", mood: null, sleep: null, stress: null, focusStatIds: [] });
  let saving = $state(false);
  let result = $state<WrapupResult | null>(null);

  $effect(() => {
    const { day, step: start } = params;
    let cancelled = false;
    services.wrapup.load(day).then(
      (v) => {
        if (cancelled) return;
        vm = v;
        form = { ...v.answers, focusStatIds: [...v.focusStatIds] };
        if (start === "questions" || start === "pick") step = start;
        if (start === "done") void finish();
      },
      (e: unknown) => (error = e instanceof Error ? e.message : String(e)),
    );
    return () => {
      cancelled = true;
    };
  });

  async function finish(): Promise<void> {
    if (!vm || saving) return;
    saving = true;
    error = null;
    try {
      result = await services.wrapup.save(vm.day, $state.snapshot(form));
      step = "done";
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      saving = false;
    }
  }

  const toggleScale = (key: "mood" | "sleep" | "stress", v: number) => (form[key] = form[key] === v ? null : v);
  const percent = (v: number) => `${Math.round(v * 100)} %`;
  const focusHint = $derived.by(() => {
    if (!vm) return "";
    const n = form.focusStatIds.length;
    if (n) return tr("{n} stat picked by hand for next week's Dailys.|{n} stats picked by hand for next week's Dailys.", { n });
    return vm.hasAiKey ? tr("The AI reads your whole journal and turns it into stats. Or pick them yourself.") : tr("No AI key: pick the stats from your topics.");
  });
</script>

{#snippet changes(title: string, list: WrapupVM["gains"])}
  <section class="changes">
    <h3 class="head">{title}</h3>
    {#each list as c (c.id)}
      <div class="change">
        <span class="text">{c.text}</span>
        <LevelBar value={c.before} width={110} />
        <span class="arrow">→</span>
        <LevelBar value={c.after} width={110} />
        <span class="num">{percent(c.after)}</span>
      </div>
    {:else}
      <p class="none">{tr("Nothing this week.")}</p>
    {/each}
  </section>
{/snippet}

{#snippet dots(key: "sleep" | "stress", label: string, low: string, high: string)}
  <div class="scale" role="group" aria-label={label}>
    <span class="scale-label">{label}</span>
    <span class="end">{low}</span>
    {#each SCALE_POINTS as v (v)}
      <button class="point" class:on={form[key] === v} aria-label="{label} {v}" aria-pressed={form[key] === v} data-scale="{key}-{v}" onclick={() => toggleScale(key, v)}>{v}</button>
    {/each}
    <span class="end">{high}</span>
  </div>
{/snippet}

<div class="wrapup" data-screen="wrapup" data-step={step}>
  <PageHeader title={tr("Wrap-Up")} />

  {#if vm}
    <div class="week">
      <p class="range">{vm.rangeLabel}</p>
      <div class="tiles">
        {#each vm.tiles as t (t.label)}
          <div class="tile">
            <span class="value">{t.value}</span>
            <span class="label">{t.label}</span>
            {#if t.sub}<span class="sub">{t.sub}</span>{/if}
          </div>
        {/each}
      </div>
    </div>

    {#if step === "week"}
      <PagePanel title={tr("Your week")} meta={vm.week}>
        {@render changes(tr("Biggest gains"), vm.gains)}
        {@render changes(tr("Biggest losses"), vm.losses)}
        <div class="actions"><ActionButton variant="primary" onclick={() => (step = "questions")}>{tr("Continue")}</ActionButton></div>
      </PagePanel>
    {:else if step === "questions"}
      <PagePanel title={tr("How was it?")} meta={vm.alreadyDone ? tr("Saved already; saving again updates the note.") : tr("Your answers go to the AI.")}>
        <label class="question">
          <span>{tr("How did the week go?")}</span>
          <textarea class="answer" rows="2" data-field="howWas" bind:value={form.howWas}></textarea>
        </label>
        <label class="question">
          <span>{tr("Where are your weak spots?")}</span>
          <textarea class="answer" rows="2" data-field="weakSpots" bind:value={form.weakSpots}></textarea>
        </label>
        <label class="question">
          <span>{tr("What should the Dailys focus on?")}</span>
          <textarea class="answer" rows="2" data-field="focusText" bind:value={form.focusText}></textarea>
        </label>
        <div class="focus-row">
          <p class="hint">{focusHint}</p>
          <ActionButton size="sm" onclick={() => (step = "pick")}>{tr("Pick from topics")}</ActionButton>
        </div>
        <div class="mood" role="group" aria-label={tr("Mood")}>
          <span class="scale-label">{tr("Mood")}</span>
          {#each MOOD_ICONS as icon, i (icon)}
            <button class="face" class:on={form.mood === i + 1} aria-label={tr(MOOD_LABELS[i])} aria-pressed={form.mood === i + 1} data-mood={i + 1} onclick={() => toggleScale("mood", i + 1)}>
              <Emoji name={icon} size={52} />
            </button>
          {/each}
        </div>
        {@render dots("sleep", tr("Sleep"), "bad", "good")}
        {@render dots("stress", tr("Stress"), "calm", "high")}
        {#if error}<p class="error">{error}</p>{/if}
        <div class="actions">
          <ActionButton onclick={() => (step = "week")}>{tr("Back")}</ActionButton>
          <ActionButton variant="primary" disabled={saving} onclick={finish}>{tr("Finish")}</ActionButton>
        </div>
      </PagePanel>
    {:else if step === "pick"}
      <PagePanel title={tr("Focus for next week")} meta={tr("Tick topics or single stats")}>
        {#if vm.tree.length}
          <ScopeEditor
            editor={{ scope: form.focusStatIds, nodes: vm.tree, note: "" }}
            saveLabel={tr("Use these")}
            countLabel="stats picked"
            onsave={(ids) => {
              form.focusStatIds = ids;
              step = "questions";
            }}
            oncancel={() => (step = "questions")}
          />
        {:else}
          <p class="none">{tr("No stats yet: accept some in the Review inbox first.")}</p>
          <div class="actions"><ActionButton onclick={() => (step = "questions")}>{tr("Back")}</ActionButton></div>
        {/if}
      </PagePanel>
    {:else}
      <PagePanel title={tr("Saved")} meta={vm.week}>
        <div class="done">
          <Emoji name="check_mark_button_3d.png" size={84} />
          <p class="saved">{result?.notePath}</p>
          <p class="hint">{result?.focusMessage}</p>
          <div class="actions center">
            <ActionButton onclick={() => result && services.wrapup.openNote(result.notePath)}>{tr("Open note")}</ActionButton>
            <ActionButton variant="primary" onclick={() => services.navigate("home")}>{tr("Home")}</ActionButton>
          </div>
        </div>
      </PagePanel>
    {/if}
  {:else if error}
    <PagePanel title={tr("Wrap-Up")}>
      <p class="error">{error}</p>
      <div class="actions"><ActionButton onclick={() => services.navigate("home")}>{tr("Home")}</ActionButton></div>
    </PagePanel>
  {/if}
</div>

<style>
  .wrapup {
    position: absolute;
    inset: 0;
  }

  .week {
    position: absolute;
    left: 68px;
    top: 173px;
    width: 560px;
  }

  .range {
    margin: 0 0 16px 20px;
    font-size: 26px;
    font-weight: 600;
    color: var(--su-text);
  }

  .tiles {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
    padding-left: 20px;
  }

  .tile {
    display: flex;
    flex-direction: column;
    min-height: 136px;
    padding: 18px 20px;
    border: 1px solid var(--su-card-border);
    border-radius: 11px;
  }

  .value {
    font-size: 40px;
    font-weight: 700;
    color: var(--su-text);
  }

  .label {
    font-size: 20px;
    color: var(--su-muted);
  }

  .sub {
    font-size: 16px;
    color: var(--su-muted);
  }

  .changes {
    margin-bottom: 24px;
  }

  .head {
    margin: 0 0 8px;
    font-size: 22px;
    font-weight: 700;
    color: var(--su-text);
  }

  .change {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 40px;
  }

  .text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 19px;
    color: var(--su-text);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .arrow {
    font-size: 18px;
    color: var(--su-muted);
  }

  .num {
    width: 62px;
    font-size: 18px;
    color: var(--su-muted);
    text-align: right;
  }

  .none {
    margin: 0;
    font-size: 19px;
    color: var(--su-muted);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 14px;
    margin-top: 14px;
  }

  .actions.center {
    justify-content: center;
    margin-top: 24px;
  }

  .question {
    display: block;
    margin-bottom: 10px;
    font-size: 20px;
    font-weight: 600;
    color: var(--su-text);
  }

  .answer {
    display: block;
    box-sizing: border-box;
    width: 100%;
    height: 72px;
    margin-top: 6px;
    padding: 9px 13px;
    border: 1px solid var(--su-muted);
    border-radius: 9px;
    background: transparent;
    color: var(--su-text);
    font: inherit;
    font-size: 19px;
    font-weight: 400;
    line-height: 25px;
    resize: none;
  }

  .answer:focus {
    border-color: var(--su-accent);
    outline: none;
  }

  .focus-row {
    display: flex;
    align-items: center;
    gap: 18px;
    margin-bottom: 8px;
  }

  .hint {
    flex: 1;
    margin: 0;
    font-size: 18px;
    color: var(--su-muted);
  }

  .mood,
  .scale {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 58px;
  }

  .scale-label {
    width: 90px;
    font-size: 20px;
    font-weight: 600;
    color: var(--su-text);
  }

  .face {
    padding: 3px;
    border: 2px solid transparent;
    border-radius: 14px;
    opacity: 0.8;
  }

  .face.on {
    border-color: var(--su-accent);
    opacity: 1;
  }

  .point {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 46px;
    height: 46px;
    padding: 0;
    border: 1px solid var(--su-muted);
    border-radius: 50%;
    color: var(--su-text);
    font-size: 19px;
  }

  .point.on {
    border-color: var(--su-accent);
    background: var(--su-accent);
    color: #000000;
  }

  .end {
    font-size: 17px;
    color: var(--su-muted);
  }

  .error {
    margin: 6px 0 0;
    font-size: 19px;
    color: var(--su-danger);
  }

  .done {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    padding-top: 120px;
    text-align: center;
  }

  .saved {
    margin: 0;
    font-size: 24px;
    font-weight: 600;
    color: var(--su-text);
  }

  .done .hint {
    flex: none;
    max-width: 800px;
  }
</style>
