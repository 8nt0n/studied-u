<!-- Month circle next to "Sep · 84%": green arc from 12 o'clock clockwise; grey placeholder without a score. -->
<script lang="ts">
  let { score, size = 24, stroke = 5 }: { score: number | null; size?: number; stroke?: number } = $props();

  /** The mockup draws the empty "Nov · %" ring as a grey arc of the same shape. */
  const PLACEHOLDER = 0.85;

  const r = $derived((size - stroke) / 2);
  const circumference = $derived(2 * Math.PI * r);
  const fraction = $derived(score === null ? PLACEHOLDER : Math.min(1, Math.max(0, score / 100)));
</script>

<svg class="ring" width={size} height={size} viewBox="0 0 {size} {size}" aria-hidden="true">
  <circle
    cx={size / 2}
    cy={size / 2}
    {r}
    fill="none"
    stroke={score === null ? "var(--cal-ring-empty)" : "var(--su-accent)"}
    stroke-width={stroke}
    stroke-dasharray="{fraction * circumference} {circumference}"
    transform="rotate(-90 {size / 2} {size / 2})"
  />
</svg>

<style>
  .ring {
    flex: none;
  }
</style>
