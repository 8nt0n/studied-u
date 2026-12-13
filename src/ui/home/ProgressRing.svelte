<!--
  Green progress ring like the Calendar page's month circle: arc from 12 o'clock clockwise, flat ends,
  no track. value 0..1; null draws the grey "no data yet" ring.
-->
<script lang="ts">
  interface Props {
    value: number | null;
    /** Outer diameter in canvas px. */
    size?: number;
    stroke?: number;
  }

  let { value, size = 24, stroke = 5 }: Props = $props();

  const r = $derived((size - stroke) / 2);
  const circumference = $derived(2 * Math.PI * r);
  const shown = $derived(value === null ? 0.9 : Math.min(1, Math.max(0, value)));
</script>

<svg class="ring" width={size} height={size} viewBox="0 0 {size} {size}" aria-hidden="true">
  <circle
    cx={size / 2}
    cy={size / 2}
    {r}
    fill="none"
    stroke={value === null ? "#7a7a7a" : "var(--su-accent)"}
    stroke-width={stroke}
    stroke-dasharray="{circumference * shown} {circumference}"
    transform="rotate(-90 {size / 2} {size / 2})"
  />
</svg>

<style>
  .ring {
    display: block;
    flex: none;
  }
</style>
