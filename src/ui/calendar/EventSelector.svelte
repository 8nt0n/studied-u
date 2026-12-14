<!-- Several events on one day: this small selector comes first; picking one opens the panel (plan §7.2). -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import type { CalendarEventVM } from "../vm/calendar";
  import type { DaySquareVM, IsoDate } from "../vm/common";
  import { KIND_COLOR } from "./colors";
  import { eventKind, eventStatus, germanDate, weekdayOf } from "./model";

  let {
    square,
    events,
    today,
    onpick,
  }: { square: DaySquareVM; events: CalendarEventVM[]; today: IsoDate; onpick: (event: CalendarEventVM) => void } =
    $props();
</script>

<nav class="selector" aria-label={tr("Events on {0}", { "0": germanDate(square.date) })}>
  <h2 class="title">{tr("{n} events", { n: events.length })}</h2>
  <p class="date">{weekdayOf(square.date)} · {germanDate(square.date)}</p>
  <div class="rule"></div>
  <ul class="list">
    {#each events as event (event.id)}
      <li>
        <button class="item" data-event={event.id} onclick={() => onpick(event)}>
          <span class="marker" style:background-color={KIND_COLOR[eventKind(event, today)]}></span>
          <span class="name">{event.title}</span>
          <span class="status">{eventStatus(event, today)}</span>
          <svg class="chevron" width="12" height="20" viewBox="0 0 12 20" aria-hidden="true">
            <path d="M2 2 L10 10 L2 18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
      </li>
    {/each}
  </ul>
</nav>

<style>
  .selector {
    position: absolute;
    left: 675px;
    top: 173px;
    width: 720px;
    border: 1px solid var(--cal-muted);
    border-radius: 11px;
    background: var(--su-panel);
    padding: 80px 22px 18px 37px;
  }

  .title {
    position: absolute;
    left: 37px;
    top: 22px;
    font-size: 32px;
    font-weight: 700;
    line-height: 39px;
  }

  .date {
    position: absolute;
    right: 39px;
    top: 26px;
    font-size: 20px;
    line-height: 24px;
    color: var(--cal-muted);
  }

  .rule {
    position: absolute;
    left: 37px;
    right: 22px;
    top: 78px;
    height: 2px;
    background: var(--cal-muted);
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 18px 17px 0 0;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 18px;
    width: 100%;
    height: 72px;
    padding: 0 20px;
    border: 1px solid var(--su-card-border);
    border-radius: 10px;
  }

  .item:active {
    background: #161b22;
  }

  .marker {
    flex: none;
    width: 24px;
    height: 24px;
    border-radius: 3px;
  }

  .name {
    flex: 1;
    overflow: hidden;
    font-size: 32px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .status {
    font-size: 20px;
    color: var(--cal-muted);
    white-space: nowrap;
  }

  .chevron {
    flex: none;
    color: var(--cal-muted);
  }
</style>
