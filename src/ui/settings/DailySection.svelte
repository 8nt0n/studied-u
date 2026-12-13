<!-- Settings › Daily: length, subjects per Daily, new stats per day, day start. -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { getServices } from "../services";
  import ActionButton from "../shared/ActionButton.svelte";
  import type { SettingsBacklog, SettingsDaily, SettingsVM } from "../vm/settings";
  import Row from "./Row.svelte";
  import Stepper from "./Stepper.svelte";
  import TextInput from "./TextInput.svelte";

  let { vm, onvm }: { vm: SettingsVM; onvm: (vm: SettingsVM) => void } = $props();
  const { settings } = getServices();

  let dayStart = $state(untrack(() => vm.daily.dayStart));
  let backlog = $state<SettingsBacklog | null>(null);
  const loadBacklog = () =>
    settings.backlog().then(
      (b) => (backlog = b),
      (e: unknown) => console.warn("[studied-u] backlog unavailable", e),
    );
  onMount(() => void loadBacklog());
  const validStart = $derived(/^([01]\d|2[0-3]):[0-5]\d$/.test(dayStart));

  async function set(patch: Partial<SettingsDaily>) {
    const next = await settings.setDaily(patch);
    dayStart = next.daily.dayStart;
    onvm(next);
    if (patch.dailyMinutes !== undefined) void loadBacklog();
  }
</script>

<Row label="Daily length" desc="How long the Daily session is.">
  <Stepper value={vm.daily.dailyMinutes} min={5} max={120} step={5} unit="min" onchange={(v) => set({ dailyMinutes: v })} />
</Row>
{#if backlog}
  <Row
    label="Backlog: {backlog.count} due {backlog.count === 1 ? 'stat' : 'stats'}"
    desc={backlog.suggestedMinutes
      ? `Due core stats that don't fit into today's Daily. It has grown three Dailys in a row: ${backlog.suggestedMinutes} minutes would work it off.`
      : "Due core stats that don't fit into today's Daily. They wait a day; that's fine as long as the number doesn't keep growing."}
  >
    {#if backlog.suggestedMinutes}
      {@const minutes = backlog.suggestedMinutes}
      <ActionButton variant="primary" onclick={() => set({ dailyMinutes: minutes })}>Use {minutes} min</ActionButton>
    {/if}
  </Row>
{/if}
<Row label="Subjects per Daily" desc="How many subjects one Daily mixes.">
  <Stepper value={vm.daily.subjectsPerDaily} min={1} max={10} onchange={(v) => set({ subjectsPerDaily: v })} />
</Row>
<Row label="New stats per day" desc="New core stats per subject and day.">
  <Stepper value={vm.daily.newStatsPerDay} min={0} max={20} onchange={(v) => set({ newStatsPerDay: v })} />
</Row>
<Row label="Day start" desc={validStart ? "A study day runs from this time until the same time the next day (HH:MM)." : "Use HH:MM, e.g. 04:00."}>
  <TextInput bind:value={dayStart} label="Day start" width={120} onsubmit={() => validStart && set({ dayStart })} />
  <ActionButton disabled={!validStart || dayStart === vm.daily.dayStart} onclick={() => set({ dayStart })}>Save</ActionButton>
</Row>
