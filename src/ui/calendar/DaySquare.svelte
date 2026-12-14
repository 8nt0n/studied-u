<!-- One day of the calendar grid: 40x40 square colored by its DayKind, white inner ring when selected. -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import type { DaySquareVM } from "../vm/common";
  import { KIND_COLOR, KIND_LABEL } from "./colors";
  import { germanDate, weekdayOf } from "./model";

  let {
    square,
    selected = false,
    eventCount = 0,
    onselect,
  }: { square: DaySquareVM; selected?: boolean; eventCount?: number; onselect: (square: DaySquareVM) => void } =
    $props();

  const label = $derived(
    `${weekdayOf(square.date)} ${germanDate(square.date)}, ${tr(KIND_LABEL[square.kind])}` +
      (eventCount ? tr(", {n} event|, {n} events", { n: eventCount }) : ""),
  );
</script>

<button
  class="square"
  class:selected
  style:background-color={KIND_COLOR[square.kind]}
  aria-label={label}
  aria-pressed={selected}
  data-date={square.date}
  data-kind={square.kind}
  onclick={() => onselect(square)}
>
  {#if square.graded}<span class="graded" aria-hidden="true"></span>{/if}
</button>

<style>
  .square {
    position: relative;
    display: block;
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 2px;
    transition: transform 80ms ease-out;
  }

  .square:active {
    transform: scale(0.92);
  }

  .square.selected {
    border-radius: 3px;
    box-shadow: inset 0 0 0 4px #ffffff;
  }

  /* Past test whose grade was entered (plan §7.2: "with a small marker"). */
  .graded {
    position: absolute;
    right: 5px;
    top: 5px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 0 0 1.5px rgba(0, 0, 0, 0.45);
  }

  .square.selected .graded {
    right: 8px;
    top: 8px;
  }
</style>
