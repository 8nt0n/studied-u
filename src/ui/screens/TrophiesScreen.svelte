<!--
  Trophies page (plan §8.4, no mockup): earned trophies first with name, description and date, locked ones grey with
  the how-to text. Icon = from the Name via the emojis folder; an unknown name falls back to the medal.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { getServices } from "../services";
  import PageHeader from "../shared/PageHeader.svelte";
  import PagePanel from "../shared/PagePanel.svelte";
  import type { TrophiesVM, TrophyVM } from "../vm/trophies";
  import type { ScreenProps } from "./types";

  const _props: ScreenProps = $props();

  const services = getServices();
  let vm = $state<TrophiesVM | null>(null);
  let error = $state<string | null>(null);

  $effect(() => {
    let cancelled = false;
    const reload = () =>
      services.trophies.load().then(
        (v) => {
          if (!cancelled) vm = v;
        },
        (e: unknown) => (error = String(e)),
      );
    void reload();
    const off = services.onDataChanged?.(() => void reload());
    return () => {
      cancelled = true;
      off?.();
    };
  });

  const FALLBACK = "sports_medal_3d.png";
  function broken(event: Event): void {
    const img = event.currentTarget as HTMLImageElement;
    const url = services.iconUrl(FALLBACK);
    if (img.src !== url) img.src = url;
  }
</script>

{#snippet tile(t: TrophyVM)}
  <li class="trophy" class:locked={t.dateLabel === null} data-trophy={t.name}>
    <img class="icon" src={services.iconUrl(t.icon)} width="84" height="84" alt="" draggable="false" onerror={broken} />
    <p class="name">{t.name}</p>
    <p class="desc">{t.description}</p>
    {#if t.dateLabel}<p class="date">{t.dateLabel}</p>{/if}
  </li>
{/snippet}

<div class="trophies" data-screen="trophies">
  <PageHeader title={tr("Trophies")} />
  <PagePanel title={tr("Your trophies")} meta={vm ? tr("{n} of {n2}", { n: vm.earned.length, n2: vm.earned.length + vm.locked.length }) : ""} left={68} width={1786}>
    {#if error}
      <p class="error">{error}</p>
    {:else if vm}
      <ul class="grid">
        {#each vm.earned as t (t.name)}{@render tile(t)}{/each}
        {#each vm.locked as t (t.name)}{@render tile(t)}{/each}
      </ul>
    {/if}
  </PagePanel>
</div>

<style>
  .trophies {
    position: absolute;
    inset: 0;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 18px;
    margin: 0;
    padding: 0 0 24px;
    list-style: none;
  }

  .trophy {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-height: 262px;
    padding: 22px 16px 16px;
    border: 1px solid var(--su-card-border);
    border-radius: 11px;
    text-align: center;
  }

  .icon {
    display: block;
    object-fit: contain;
    pointer-events: none;
  }

  .name {
    margin: 14px 0 6px;
    font-size: 24px;
    font-weight: 700;
    color: var(--su-text);
  }

  .desc {
    margin: 0;
    font-size: 18px;
    line-height: 24px;
    color: var(--su-muted);
  }

  .date {
    margin: auto 0 0;
    padding-top: 10px;
    font-size: 17px;
    font-weight: 600;
    color: var(--su-accent);
  }

  .locked .icon {
    filter: grayscale(1) brightness(0.55);
  }

  .locked .name {
    color: var(--su-muted);
  }

  .error {
    font-size: 20px;
    color: var(--su-danger);
  }
</style>
