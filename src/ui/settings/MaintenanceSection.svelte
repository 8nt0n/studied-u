<!--
  Settings › Maintenance: full rescan, extract a subject (queued), regroup topics, remove all IDs (dry-run count,
  then confirm), live job status. Writing actions are main-device only.
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { getServices } from "../services";
  import ActionButton from "../shared/ActionButton.svelte";
  import type { MaintenanceResult, SettingsJobs, SettingsVM } from "../vm/settings";
  import { jobsLine } from "./format";
  import Row from "./Row.svelte";

  let { vm }: { vm: SettingsVM } = $props();
  const { settings } = getServices();

  const results: Record<string, MaintenanceResult> = $state({});
  let busy = $state<string | null>(null);
  let jobs = $state<SettingsJobs>(untrack(() => vm.jobs));
  let extractSubject = $state(untrack(() => vm.subjects.find((s) => !s.hidden)?.id ?? ""));
  let extractArea = $state("");
  const extractAreas = $derived(vm.subjects.find((s) => s.id === extractSubject)?.areas.filter((a) => !a.excluded) ?? []);
  let idCount = $state<{ total: number; notes: number } | null>(null);

  const mainOnly = $derived(vm.device.isMainDevice ? "" : "Main device only (Device & data).");

  let unsubscribe = () => {};
  onMount(() => (unsubscribe = settings.subscribeJobs((j) => (jobs = j))));
  onDestroy(() => unsubscribe());

  async function run(key: string, fn: () => Promise<MaintenanceResult>) {
    busy = key;
    try {
      results[key] = await fn();
    } catch (e) {
      results[key] = { ok: false, message: e instanceof Error ? e.message : String(e) };
    } finally {
      busy = null;
    }
  }

  async function count() {
    busy = "ids";
    try {
      idCount = await settings.countIds();
      if (!idCount.total) results.ids = { ok: true, message: "No Studied.u IDs in the vault." };
    } finally {
      busy = null;
    }
  }
</script>

<Row label="Background jobs" desc={jobsLine(jobs)} />

<Row label="Full rescan" desc={results.rescan?.message ?? "Reads every subject note again and reconciles the stats."}>
  <ActionButton disabled={busy !== null} onclick={() => run("rescan", () => settings.rescan())}>{busy === "rescan" ? "Scanning…" : "Rescan"}</ActionButton>
</Row>

<Row label="Extract a subject" desc={results.extract?.message ?? (mainOnly || "Start with one Lernbereich: it costs less. Proposals land in the Review inbox.")}>
  <select class="pick" bind:value={extractSubject} onchange={() => (extractArea = "")} aria-label="Subject to extract">
    {#each vm.subjects.filter((s) => !s.hidden) as s (s.id)}
      <option value={s.id}>{s.emoji ? `${s.emoji} ` : ""}{s.name}</option>
    {/each}
  </select>
  {#if extractAreas.length}
    <select class="pick" bind:value={extractArea} aria-label="Lernbereich to extract">
      <option value="">Whole subject</option>
      {#each extractAreas as a (a.id)}
        <option value={a.id}>{a.name}</option>
      {/each}
    </select>
  {/if}
  <ActionButton disabled={busy !== null || !!mainOnly || !extractSubject} title={mainOnly} onclick={() => run("extract", () => settings.extractSubject(extractSubject, extractArea || undefined))}>Queue</ActionButton>
</Row>

<Row label="Regroup topics" desc={results.regroup?.message ?? (mainOnly || "Builds the topic tree of every Lernbereich again. No history is lost.")}>
  <ActionButton disabled={busy !== null || !!mainOnly} title={mainOnly} onclick={() => run("regroup", () => settings.regroup())}>Regroup</ActionButton>
</Row>

<Row
  label="Remove all Studied.u IDs"
  desc={results.ids?.message ??
    (idCount && idCount.total
      ? `${idCount.total} IDs in ${idCount.notes} notes. Only the “ ^su-…” markers are removed; stats keep their history and become orphaned.`
      : "Strips every “ ^su-…” marker from the vault. Counts first, then asks.")}
>
  {#if idCount && idCount.total && !results.ids}
    <ActionButton onclick={() => (idCount = null)}>Cancel</ActionButton>
    <ActionButton variant="danger" disabled={busy !== null || !!mainOnly} title={mainOnly} onclick={() => run("ids", () => settings.removeIds()).then(() => (idCount = null))}>
      Remove {idCount.total} IDs
    </ActionButton>
  {:else}
    <ActionButton disabled={busy !== null} onclick={() => (delete results.ids, count())}>{busy === "ids" ? "Counting…" : "Count IDs"}</ActionButton>
  {/if}
</Row>

<style>
  .pick {
    height: 48px;
    max-width: 260px;
    padding: 0 16px;
    border: 1px solid var(--su-card-border);
    border-radius: 11px;
    background: #000000;
    font-size: 20px;
    color: var(--su-text);
    cursor: pointer;
  }
</style>
