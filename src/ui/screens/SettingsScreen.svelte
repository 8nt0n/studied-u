<!--
  Settings page (plan §8.6) in the app style, behind the TopBar gear. Left: sections + Review inbox + the ways out
  of the full-screen app ("Back to Obsidian", Obsidian's settings; on mobile the navbar is hidden, keep them).
  Right: the selected section in the Calendar-style panel. Route params: section=ai|subjects|daily|packs|device|maintenance.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { onMount } from "svelte";
  import { getServices } from "../services";
  import AiSection from "../settings/AiSection.svelte";
  import DailySection from "../settings/DailySection.svelte";
  import DeviceSection from "../settings/DeviceSection.svelte";
  import LanguageSection from "../settings/LanguageSection.svelte";
  import MaintenanceSection from "../settings/MaintenanceSection.svelte";
  import PacksSection from "../settings/PacksSection.svelte";
  import SubjectsSection from "../settings/SubjectsSection.svelte";
  import CountBadge from "../shared/CountBadge.svelte";
  import PageHeader from "../shared/PageHeader.svelte";
  import PagePanel from "../shared/PagePanel.svelte";
  import type { SettingsVM } from "../vm/settings";
  import type { ScreenProps } from "./types";

  let { params }: ScreenProps = $props();

  const services = getServices();
  const { host } = services;
  let vm = $state<SettingsVM | null>(null);

  const SECTIONS = [
    { id: "ai", label: tr("AI"), meta: tr("Keys, trigger words, usage") },
    { id: "language", label: tr("Language"), meta: tr("App and AI") },
    { id: "subjects", label: tr("Subjects"), meta: tr("Names, Lernbereiche") },
    { id: "daily", label: tr("Daily"), meta: tr("Sessions") },
    { id: "packs", label: tr("Quiz packs"), meta: tr("Made by Claude on your PC") },
    { id: "device", label: tr("Device & data"), meta: tr("This device only") },
    { id: "maintenance", label: tr("Maintenance"), meta: tr("Scan, extract, IDs") },
  ] as const;

  const section = $derived(SECTIONS.find((s) => s.id === params.section) ?? SECTIONS[0]);

  onMount(() => {
    void services.settings.load().then((v) => (vm = v));
  });

  const setVm = (next: SettingsVM) => (vm = next);
</script>

<div class="settings" data-screen="settings">
  <PageHeader title={tr("Settings")} />

  <nav class="nav" aria-label={tr("Settings sections")}>
    {#each SECTIONS as s (s.id)}
      <button class="entry" class:selected={s.id === section.id} data-section={s.id} onclick={() => services.navigate("settings", { section: s.id })}>
        <span class="name">{s.label}</span>
        <span class="meta">{s.meta}</span>
      </button>
    {/each}
    <div class="sep"></div>
    <button class="entry" data-action="review" onclick={() => services.navigate("review")}>
      <span class="name">{tr("Review inbox")}</span>
      <span class="meta">{tr("Proposed stats to accept")}</span>
      <span class="badge"><CountBadge count={vm?.reviewCount ?? 0} /></span>
    </button>
    <button class="entry" data-action="stats" onclick={() => services.navigate("stats")}>
      <span class="name">{tr("Stats")}</span>
      <span class="meta">{tr("Topics and mastery")}</span>
    </button>
    {#if host}
      <div class="sep"></div>
      <div class="host">
        <button class="host-action" data-action="leave" onclick={() => host.leave()}>{tr("Back to Obsidian")}</button>
        <button class="host-action" data-action="plugin-settings" onclick={() => host.openPluginSettings()}>{tr("Obsidian settings")}</button>
      </div>
    {/if}
  </nav>

  {#if vm}
    {#key section.id}
      <PagePanel title={section.label} meta={section.meta}>
        {#if section.id === "ai"}
          <AiSection {vm} onvm={setVm} />
        {:else if section.id === "language"}
          <LanguageSection {vm} onvm={setVm} />
        {:else if section.id === "subjects"}
          <SubjectsSection {vm} onvm={setVm} />
        {:else if section.id === "daily"}
          <DailySection {vm} onvm={setVm} />
        {:else if section.id === "device"}
          <DeviceSection {vm} onvm={setVm} />
        {:else if section.id === "packs"}
          <PacksSection />
        {:else}
          <MaintenanceSection {vm} />
        {/if}
      </PagePanel>
    {/key}
  {/if}
</div>

<style>
  .settings {
    position: absolute;
    inset: 0;
  }

  .nav {
    position: absolute;
    left: 68px;
    top: 173px;
    width: 560px;
    height: 808px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .entry {
    position: relative;
    display: block;
    flex: none;
    width: 100%;
    height: 74px;
    padding: 10px 70px 0 20px;
    border: 1px solid transparent;
    border-radius: 11px;
  }

  .entry.selected {
    border-color: var(--su-muted);
    background: var(--su-panel);
  }

  .entry:active {
    background: #111111;
  }

  .name,
  .meta {
    display: block;
    white-space: nowrap;
  }

  .name {
    font-size: 26px;
    font-weight: 700;
    line-height: 32px;
  }

  .meta {
    font-size: 17px;
    line-height: 22px;
    color: var(--su-muted);
  }

  .badge {
    position: absolute;
    right: 20px;
    top: 22px;
  }

  .sep {
    flex: none;
    height: 1px;
    margin: 10px 20px;
    background: #262b33;
  }

  .host {
    display: flex;
    gap: 12px;
    padding-left: 20px;
  }

  .host-action {
    height: 56px;
    padding: 0 24px;
    border: 1px solid var(--su-card-border);
    border-radius: 11px;
    font-size: 20px;
    font-weight: 600;
    color: var(--su-text);
  }

  .host-action:active {
    background: #111111;
  }
</style>
