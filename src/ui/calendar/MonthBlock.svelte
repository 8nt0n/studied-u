<!-- "Sep · 84%" + ring, then the month's squares in rows of 10 (a 31st day stays on row 3). -->
<script lang="ts">
  import type { DaySquareVM, IsoDate, MonthVM } from "../vm/common";
  import DaySquare from "./DaySquare.svelte";
  import ScoreRing from "./ScoreRing.svelte";

  let {
    month,
    selectedDate,
    eventCount,
    onselect,
  }: {
    month: MonthVM;
    selectedDate: IsoDate | null;
    eventCount: (square: DaySquareVM) => number;
    onselect: (square: DaySquareVM) => void;
  } = $props();
</script>

<section class="month" data-month={month.key}>
  <h2 class="head">
    <span>{month.label} · {month.score ?? ""}%</span>
    <ScoreRing score={month.score} />
  </h2>
  <div class="grid">
    {#each month.rows as row, r (r)}
      <div class="row">
        {#each row as square (square.date)}
          <DaySquare
            {square}
            selected={square.date === selectedDate}
            eventCount={eventCount(square)}
            {onselect}
          />
        {/each}
      </div>
    {/each}
  </div>
</section>

<style>
  .month {
    display: flex;
    flex-direction: column;
    gap: 15px;
  }

  .head {
    display: flex;
    align-items: center;
    gap: 3px;
    height: 24px;
    font-size: 21px;
    font-weight: 600;
    letter-spacing: -0.6px;
    line-height: 24px;
    white-space: nowrap;
  }

  .grid {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .row {
    display: flex;
    gap: 6.78px;
  }
</style>
