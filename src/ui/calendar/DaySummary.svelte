<!-- Panel body for a day without events: what the square's color means for that day. -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import type { DaySquareVM, IsoDate } from "../vm/common";
  import { KIND_COLOR } from "./colors";
  import { dayStatus } from "./model";
  import Section from "./Section.svelte";

  let { square, today }: { square: DaySquareVM; today: IsoDate } = $props();
</script>

<Section title={tr("Day")} gap={14}>
  <p class="status" data-kind={square.kind}>
    <span class="chip" style:background-color={KIND_COLOR[square.kind]}></span>
    {dayStatus(square.kind, square.date, today)}
  </p>
</Section>

<style>
  .status {
    display: flex;
    align-items: center;
    gap: 16px;
    font-size: 32px;
    line-height: 39px;
    color: var(--cal-muted);
  }

  .chip {
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 2px;
  }
</style>
