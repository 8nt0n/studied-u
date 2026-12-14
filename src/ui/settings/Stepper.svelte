<!-- Number with − / + buttons (big touch targets instead of a tiny number input). -->
<script lang="ts">
  import { tr } from "../../core/i18n";
  let { value, min, max, step = 1, unit = "", onchange }: { value: number; min: number; max: number; step?: number; unit?: string; onchange: (v: number) => void } = $props();

  const set = (v: number) => onchange(Math.min(max, Math.max(min, v)));
</script>

<div class="stepper">
  <button class="step" aria-label={tr("Less")} disabled={value <= min} onclick={() => set(value - step)}>−</button>
  <span class="value">{value}{unit ? ` ${unit}` : ""}</span>
  <button class="step" aria-label={tr("More")} disabled={value >= max} onclick={() => set(value + step)}>+</button>
</div>

<style>
  .stepper {
    display: flex;
    align-items: center;
    border: 1px solid var(--su-card-border);
    border-radius: 11px;
  }

  .step {
    width: 52px;
    height: 48px;
    font-size: 26px;
    line-height: 48px;
    text-align: center;
    color: var(--su-text);
  }

  .step:disabled {
    opacity: 0.3;
    cursor: default;
  }

  .step:not(:disabled):active {
    background: #111111;
  }

  .value {
    min-width: 90px;
    font-size: 22px;
    font-weight: 600;
    text-align: center;
  }
</style>
