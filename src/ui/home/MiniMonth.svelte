<!--
  Sidebar mini calendar: the current month only, in the square style of the Calendar page
  (rows of 10, the 31st stays on row 3). Tap a square -> calendar page with that day open.
-->
<script lang="ts">
  import type { DayKind, DaySquareVM, MonthVM } from "../vm/common";

  interface Props {
    month: MonthVM;
    /** Square edge and gap in canvas px. */
    square?: number;
    gap?: number;
    onDayTap?: (day: DaySquareVM) => void;
  }

  let { month, square = 30, gap = 5, onDayTap }: Props = $props();

  const COLOR: Record<DayKind, string> = {
    missed: "var(--su-missed)",
    g1: "var(--su-g1)",
    g2: "var(--su-g2)",
    g3: "var(--su-g3)",
    g4: "var(--su-g4)",
    "grade-open": "var(--su-grade-open)",
    today: "var(--su-today)",
    exam: "var(--su-exam)",
    future: "var(--su-future)",
  };
</script>

<div class="month" style:--sq="{square}px" style:--gap="{gap}px" data-month={month.key}>
  {#each month.rows as row, r (r)}
    <div class="row">
      {#each row as day (day.date)}
        <button
          class="day"
          style:background={COLOR[day.kind]}
          data-kind={day.kind}
          data-date={day.date}
          aria-label="{month.label} {day.day}"
          onclick={() => onDayTap?.(day)}
        ></button>
      {/each}
    </div>
  {/each}
</div>

<style>
  .month {
    display: flex;
    flex-direction: column;
    gap: var(--gap);
  }

  .row {
    display: flex;
    gap: var(--gap);
  }

  .day {
    display: block;
    width: var(--sq);
    height: var(--sq);
    border-radius: 3px;
    flex: none;
  }

  .day:active {
    filter: brightness(1.25);
  }
</style>
