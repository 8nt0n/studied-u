<!-- "Less [missed g1 g2 g3 g4] More" under the months. -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import type { CalendarVM } from "../vm/calendar";
  import { KIND_COLOR } from "./colors";

  let { legend }: { legend: CalendarVM["legend"] } = $props();
</script>

<div class="legend" aria-label={tr("Color legend")}>
  <span class="less">{legend.lessLabel}</span>
  <span class="swatches">
    {#each legend.kinds as kind (kind)}
      <span class="swatch" style:background-color={KIND_COLOR[kind]}></span>
    {/each}
  </span>
  <span class="more">{legend.moreLabel}</span>
</div>

<style>
  .legend {
    display: flex;
    align-items: center;
    height: 40px;
    font-size: 20px;
    color: var(--cal-muted);
    white-space: nowrap;
  }

  .less {
    width: 64px;
  }

  .swatches {
    display: flex;
    gap: 5px;
  }

  .swatch {
    width: 40px;
    height: 40px;
    border-radius: 2px;
  }

  .more {
    margin-left: 11px;
  }
</style>
