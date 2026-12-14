<!--
  Home sidebar panel (478 x 1028, mockup Homepage-sidebar-extended.png at 29,26): Stats title, mini calendar of the
  current month (Calendar page square style), Achievements, TO-DO's (scrolls), Upcoming.
  Positioned and slid by HomeScreen; this component only draws the contents.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { getServices } from "../services";
  import Emoji from "../shared/Emoji.svelte";
  import type { DaySquareVM } from "../vm/common";
  import type { SidebarVM, TodoItemVM, UpcomingVM } from "../vm/home";
  import MiniMonth from "./MiniMonth.svelte";
  import ProgressRing from "./ProgressRing.svelte";

  let { sidebar }: { sidebar: SidebarVM } = $props();

  const services = getServices();
  const month = $derived(sidebar.miniCalendar);

  function openDay(day: DaySquareVM): void {
    const params: Record<string, string> = { day: day.date };
    if (day.eventIds[0]) params.event = day.eventIds[0];
    services.navigate("calendar", params);
  }

  function openTodo(item: TodoItemVM): void {
    if (item.done) return;
    if (item.kind === "wrapup") services.navigate("wrapup", { day: item.sessionId.replace(/^wrapup-/, "") });
    else services.navigate("session", { id: item.sessionId });
  }

  function openUpcoming(item: UpcomingVM): void {
    services.navigate("calendar", { event: item.eventId, day: item.date });
  }
</script>

<div class="sidebar">
  <h2 class="big stats-title">{sidebar.labels.stats}</h2>

  <h3 class="small cal-title">{sidebar.labels.calendar}</h3>
  <div class="cal-box">
    <div class="cal-head">
      <span class="cal-label">{month.label}</span>
      <span class="cal-score">
        <ProgressRing value={month.score === null ? null : month.score / 100} size={22} stroke={4} />
        {month.score ?? "–"}%
      </span>
    </div>
    <MiniMonth {month} square={24} gap={5} onDayTap={openDay} />
  </div>

  <h3 class="small ach-title">{sidebar.labels.achievements}</h3>
  <div class="streak">
    <Emoji name={sidebar.streak.icon} size={46} />
    <div class="two">
      <span class="streak-value">{sidebar.streak.valueLabel}</span>
      <span class="grey">{sidebar.streak.caption}</span>
    </div>
  </div>
  <div class="trophies">
    <Emoji name={sidebar.trophies.icon} size={46} />
    <div class="two">
      <span class="bold">{sidebar.trophies.title}</span>
      <button class="view" onclick={() => services.navigate("trophies")}>{sidebar.trophies.actionLabel}</button>
    </div>
  </div>

  <div class="sep" style:top="320px"></div>

  <h2 class="big todo-title">{sidebar.labels.todos}</h2>
  <div class="todos">
    {#each sidebar.todos as group (group.date)}
      <div class="day-head">
        <span class="bold">{group.label}</span>
        <span class="grey">{group.dateLabel}</span>
      </div>
      {#each group.items as item (item.id)}
        <button class="item" class:done={item.done} disabled={item.done} onclick={() => openTodo(item)}>
          <Emoji name={item.icon} size={46} />
          <span class="two">
            <span class="bold">{item.title}</span>
            <span class="grey">{tr("{minutes}min · {weekday}", { minutes: item.minutes, weekday: item.weekday })}</span>
          </span>
        </button>
      {/each}
    {/each}
  </div>

  <div class="sep" style:top="789px"></div>

  <h2 class="big up-title">{sidebar.labels.upcoming}</h2>
  <div class="upcoming">
    {#each sidebar.upcoming as item (item.id)}
      <button class="item" onclick={() => openUpcoming(item)}>
        <span class="days">{item.daysLeft}</span>
        <span class="two">
          <span class="bold">{item.title}</span>
          <span class="grey">{item.weekday} · {item.dateLabel}{#if item.pack}{" · "}<span class="pack">{tr("Quiz pack")}</span>{/if}</span>
        </span>
      </button>
    {/each}
  </div>
</div>

<style>
  /* All positions are canvas px relative to the panel's top left (panel at 29,26 in the mockup). */
  .sidebar {
    position: relative;
    width: 478px;
    height: 1028px;
    border: 1px solid var(--su-card-border);
    border-radius: 8px;
    background: var(--su-panel);
    overflow: hidden;
  }

  .sidebar > * {
    position: absolute;
  }

  .big {
    left: 0;
    width: 100%;
    text-align: center;
    font-size: 37px;
    font-weight: 700;
    line-height: 44px;
    color: var(--su-text);
  }

  .small {
    left: 11px;
    font-size: 20px;
    font-weight: 700;
    line-height: 24px;
    color: var(--su-text);
  }

  .bold {
    font-size: 20px;
    font-weight: 600;
    line-height: 24px;
    color: var(--su-text);
    white-space: nowrap;
  }

  .grey {
    font-size: 20px;
    line-height: 24px;
    color: #797979;
    letter-spacing: 0.01em;
    white-space: nowrap;
  }

  .pack {
    color: var(--su-exam);
  }

  .two {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    text-align: left;
  }

  .stats-title {
    top: 8px;
  }

  .cal-title {
    top: 59px;
  }

  .cal-box {
    left: 12px;
    top: 88px;
    width: 444px;
    height: 96px;
    display: flex;
    align-items: center;
    gap: 22px;
    padding: 0 16px;
    border: 1px solid #30363d;
    border-radius: 6px;
  }

  .cal-head {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 64px;
  }

  .cal-label {
    font-size: 20px;
    font-weight: 700;
    color: var(--su-text);
  }

  .cal-score {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 15px;
    color: #797979;
  }

  .ach-title {
    top: 203px;
  }

  .streak,
  .trophies {
    top: 244px;
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .streak {
    left: 30px;
  }

  .trophies {
    left: 229px;
  }

  .streak-value {
    font-size: 20px;
    font-weight: 600;
    line-height: 24px;
    color: #f9731c;
  }

  .view {
    margin-top: 1px;
    padding: 0 4px;
    height: 22px;
    border-radius: 3px;
    background: var(--su-today);
    color: var(--su-text);
    font-size: 20px;
    line-height: 22px;
  }

  .view:active {
    filter: brightness(1.2);
  }

  .sep {
    left: 11px;
    width: 447px;
    height: 1px;
    background: var(--su-card-border);
  }

  .todo-title {
    top: 331px;
  }

  .todos {
    left: 0;
    top: 377px;
    width: 460px;
    height: 405px;
    padding: 0 0 12px 28px;
    overflow-y: auto;
    scrollbar-width: none;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .todos::-webkit-scrollbar {
    display: none;
  }

  .day-head {
    display: flex;
    align-items: baseline;
    gap: 11px;
    margin-top: 0;
    padding-left: 1px;
  }

  .item + .day-head {
    margin-top: 2px;
  }

  .day-head .bold {
    font-weight: 700;
  }

  .day-head + .item {
    margin-top: -6px;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 11px;
    flex: none;
    text-align: left;
    border-radius: 8px;
  }

  .item:active:not(:disabled) {
    background: #161c26;
  }

  .item.done {
    opacity: 0.4;
  }

  .up-title {
    top: 794px;
  }

  .upcoming {
    left: 30px;
    top: 858px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .days {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 47px;
    height: 47px;
    border-radius: 4px;
    background: var(--su-exam);
    color: var(--su-text);
    font-size: 20px;
    font-weight: 700;
    flex: none;
  }
</style>
