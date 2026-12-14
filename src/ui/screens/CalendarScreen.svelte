<!--
  Calendar page (mockups Calendar.png / Calendar-2.png, plan §7.2) on CalendarService (Obsidian: event notes).
  Route params: day=<iso> selects a day, event=<id> opens an event (Home's "Upcomming" uses event=...),
  new=1 opens the "+ Event" form (for day=<iso> if given, past days too: a past exam is entered to grade it), scope=1 opens the scope editor of the open event.
  Tapping a square opens it, tapping it again (or the empty page, or Escape) closes the panel.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { onMount, tick } from "svelte";
  import AddEventForm from "../calendar/AddEventForm.svelte";
  import BrandLogo from "../calendar/BrandLogo.svelte";
  import DaySummary from "../calendar/DaySummary.svelte";
  import DetailPanel from "../calendar/DetailPanel.svelte";
  import EventDetails from "../calendar/EventDetails.svelte";
  import EventSelector from "../calendar/EventSelector.svelte";
  import Legend from "../calendar/Legend.svelte";
  import {
    eventsOfSquare,
    germanDate,
    initialMonthIndex,
    paramsForSquareTap,
    resolveSelection,
    weekdayOf,
  } from "../calendar/model";
  import MonthBlock from "../calendar/MonthBlock.svelte";
  import ShadowText from "../calendar/ShadowText.svelte";
  import type { RouteParams } from "../router.svelte";
  import { getServices } from "../services";
  import TopBar from "../shared/TopBar.svelte";
  import type { CalendarEventVM, CalendarVM, NewEventVM, ScopeEditorVM } from "../vm/calendar";
  import type { DaySquareVM } from "../vm/common";
  import type { ScreenProps } from "./types";

  let { params }: ScreenProps = $props();

  const services = getServices();
  const svc = services.calendar;
  let vm: CalendarVM | null = $state(null);
  let loadError: string | null = $state(null);
  let editor: ScopeEditorVM | null = $state(null);
  let monthsEl: HTMLDivElement | undefined = $state();
  let scrolled = false;

  async function reload() {
    try {
      vm = await svc.load();
      loadError = null;
    } catch (e) {
      console.error("[studied-u] calendar load failed", e);
      loadError = e instanceof Error ? e.message : String(e);
    }
    if (!scrolled && vm) {
      scrolled = true;
      await tick();
      const key = vm.months[initialMonthIndex(vm)]?.key;
      const el = key ? monthsEl?.querySelector<HTMLElement>(`[data-month="${key}"]`) : null;
      if (monthsEl && el) monthsEl.scrollTop = el.offsetTop - monthsEl.offsetTop;
    }
  }

  onMount(() => {
    void reload();
    return services.onDataChanged?.(() => void reload());
  });

  const empty: CalendarVM = { today: "", title: tr("Calendar"), months: [], legend: { lessLabel: tr("Less"), moreLabel: tr("More"), kinds: ["missed", "g1", "g2", "g3", "g4"] }, events: [] };
  const view = $derived(vm ?? empty);
  const selection = $derived(resolveSelection(view, params));
  const selectedDate = $derived(selection.square?.date ?? null);
  const adding = $derived(params.new === "1" && !!vm);
  const scopeOpen = $derived(params.scope === "1" && selection.mode === "event");

  // Load the scope editor when scope=1 is set for an event (only when the event id changes, not on every reload).
  const scopeId = $derived(scopeOpen && selection.mode === "event" ? selection.event.id : null);
  $effect(() => {
    const id = scopeId;
    editor = null;
    if (id) void svc.scopeEditor(id).then((ed) => {
      if (params.scope === "1" && params.event === id) editor = ed;
    });
  });

  function go(next: RouteParams) {
    services.navigate("calendar", next);
  }

  async function practisePack(folder: string): Promise<string | null> {
    const r = await svc.practisePack?.(folder);
    if (r?.sessionId) {
      services.navigate("session", { id: r.sessionId });
      return null;
    }
    return r?.message ?? null;
  }

  function selectSquare(square: DaySquareVM) {
    go(paramsForSquareTap(adding ? { mode: "none", square: null } : selection, square));
  }

  function pickEvent(event: CalendarEventVM) {
    go({ day: selection.square?.date ?? event.date, event: event.id });
  }

  function backToSelector() {
    if (selection.square) go({ day: selection.square.date });
  }

  function close() {
    go({});
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && (selection.mode !== "none" || adding)) close();
  }

  async function saveGrade(id: string, points: number) {
    await svc.setGrade(id, points);
    await reload();
  }

  async function upload(id: string, files: File[]) {
    const data = await Promise.all(files.map(async (f) => ({ name: f.name, data: await f.arrayBuffer() })));
    const paths = await svc.upload(id, data);
    await reload();
    return paths;
  }

  async function analyze(id: string, onProgress: (text: string) => void) {
    const r = await (svc.analyze?.(id, onProgress) ?? { ok: false, message: tr("Exam analysis is not available here.") });
    await reload();
    return r;
  }

  async function saveScope(id: string, statIds: string[]) {
    await svc.setScope(id, statIds);
    await reload();
    go(withoutScope(params));
  }

  async function addEvent(input: NewEventVM): Promise<string[]> {
    const r = await svc.addEvent(input);
    if (!r.ok) return r.errors;
    await reload();
    go({ day: input.date, event: r.id });
    return [];
  }

  const eventCount = (square: DaySquareVM) => eventsOfSquare(view, square).length;
  const withoutScope = (p: RouteParams): RouteParams => {
    const { scope: _drop, ...rest } = p;
    return rest;
  };
</script>

<svelte:window {onkeydown} />

<div class="calendar" data-screen="calendar" data-selection={adding ? "new" : selection.mode} data-loaded={vm ? "1" : "0"}>
  {#if selection.mode !== "none" || adding}
    <button class="backdrop" tabindex="-1" aria-label={tr("Close details")} onclick={close}></button>
  {/if}

  <div class="logo"><BrandLogo /></div>
  <h1 class="page-title"><ShadowText>{view.title}</ShadowText></h1>
  <TopBar />

  <button class="add" onclick={() => go({ new: "1", ...(selection.square ? { day: selection.square.date } : {}) })}>{tr("+ Event")}</button>

  <div class="months" bind:this={monthsEl}>
    {#each view.months as month (month.key)}
      <MonthBlock {month} {selectedDate} {eventCount} onselect={selectSquare} />
    {/each}
  </div>
  <div class="legend"><Legend legend={view.legend} /></div>
  {#if loadError}<p class="error">{tr("Calendar could not be loaded: {loadError}", { loadError })}</p>{/if}

  {#if adding}
    <DetailPanel title={tr("New event")} dateText={tr("Saved as a note in Events/")}>
      <AddEventForm date={params.day ?? view.today} subjects={view.subjects ?? []} onsave={addEvent} oncancel={close} />
    </DetailPanel>
  {:else if selection.mode === "event"}
    {#if selection.siblings.length > 1}
      <button class="back" onclick={backToSelector}>{tr("‹ All {n} events on this day", { n: selection.siblings.length })}</button>
    {/if}
    {#key selection.event.id}
      <DetailPanel
        title={selection.event.title}
        dateText="{selection.event.weekday} · {selection.event.dateLabel}"
      >
        <EventDetails
          event={selection.event}
          today={view.today}
          editor={scopeOpen ? editor : null}
          onsavegrade={saveGrade}
          onupload={upload}
          onanalyze={analyze}
          oneditscope={() => go({ ...params, scope: "1" })}
          onsavescope={saveScope}
          oncancelscope={() => go(withoutScope(params))}
          onpractisepack={svc.practisePack ? practisePack : undefined}
        />
      </DetailPanel>
    {/key}
  {:else if selection.mode === "selector"}
    <EventSelector square={selection.square} events={selection.events} today={view.today} onpick={pickEvent} />
  {:else if selection.mode === "day"}
    <DetailPanel title={tr("No events")} dateText="{weekdayOf(selection.square.date)} · {germanDate(selection.square.date)}">
      <DaySummary square={selection.square} today={view.today} />
    </DetailPanel>
  {/if}
</div>

<style>
  .calendar {
    --cal-muted: #797979;
    --cal-ring-empty: #9e9e9e;
    position: absolute;
    inset: 0;
  }

  .backdrop {
    position: absolute;
    inset: 0;
    cursor: default;
  }

  .logo {
    position: absolute;
    left: 27px;
    top: 27px;
  }

  .page-title {
    position: absolute;
    left: 953px;
    top: 33px;
    transform: translateX(-50%);
    font-size: 64px;
    font-weight: 700;
    line-height: 78px;
    white-space: nowrap;
  }

  .months {
    position: absolute;
    left: 88px;
    top: 262px;
    display: flex;
    flex-direction: column;
    gap: 62.5px;
    /* Exactly three months fit (as in the mockup); earlier/later months scroll. */
    height: 644px;
    width: 520px;
    overflow-y: auto;
    scrollbar-width: none;
  }

  .months::-webkit-scrollbar {
    display: none;
  }

  .add {
    position: absolute;
    left: 88px;
    top: 168px;
    height: 52px;
    padding: 0 24px;
    border: 1px solid var(--cal-muted);
    border-radius: 10px;
    font-size: 22px;
    font-weight: 600;
    color: #ffffff;
  }

  .add:active {
    transform: scale(0.97);
  }

  .error {
    position: absolute;
    left: 88px;
    top: 1020px;
    font-size: 18px;
    color: #f85149;
  }

  .legend {
    position: absolute;
    left: 88px;
    top: 972px;
  }

  .back {
    position: absolute;
    left: 675px;
    top: 128px;
    font-size: 20px;
    line-height: 32px;
    color: var(--cal-muted);
  }

  .back:active {
    color: #ffffff;
  }
</style>
