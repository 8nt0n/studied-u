<!--
  Text with the soft inner shadow of the mockup titles ("Calendar", "Studied.u?"): Figma inner shadow
  y 4, blur 4, black 25 %, done with an SVG filter (CSS has no inset text-shadow).
-->
<script lang="ts" module>
  let nextId = 0;
</script>

<script lang="ts">
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();

  const id = `su-cal-inset-${nextId++}`;
</script>

<svg class="defs" width="0" height="0" aria-hidden="true" focusable="false">
  <filter {id} x="-10%" y="-30%" width="120%" height="160%" color-interpolation-filters="sRGB">
    <feComponentTransfer in="SourceAlpha" result="outside">
      <feFuncA type="table" tableValues="1 0" />
    </feComponentTransfer>
    <feOffset in="outside" dy="4" result="moved" />
    <feGaussianBlur in="moved" stdDeviation="2" result="blurred" />
    <feFlood flood-color="#000000" flood-opacity="0.25" />
    <feComposite in2="blurred" operator="in" />
    <feComposite in2="SourceAlpha" operator="in" result="shadow" />
    <feMerge>
      <feMergeNode in="SourceGraphic" />
      <feMergeNode in="shadow" />
    </feMerge>
  </filter>
</svg>
<span class="text" style:filter="url(#{id})">{@render children()}</span>

<style>
  .defs {
    position: absolute;
    width: 0;
    height: 0;
    overflow: hidden;
  }

  .text {
    display: inline-block;
  }
</style>
