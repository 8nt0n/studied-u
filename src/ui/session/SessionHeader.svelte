<!-- Big session title ("Daily") with the consistency quote under it, top left of TODO.png. -->
<script lang="ts">
  import type { QuoteVM } from "../vm/common";

  let { title, quote }: { title: string; quote: QuoteVM } = $props();

  // The mockup's title has a soft inner shadow on its upper edges (Figma's default: y 4, blur 4, black 25 %).
  const filterId = `su-title-inset-${Math.random().toString(36).slice(2, 8)}`;
</script>

<svg class="defs" aria-hidden="true" width="0" height="0">
  <filter id={filterId} x="-10%" y="-20%" width="120%" height="140%" color-interpolation-filters="sRGB">
    <feComponentTransfer in="SourceAlpha" result="inverse">
      <feFuncA type="table" tableValues="1 0" />
    </feComponentTransfer>
    <feOffset in="inverse" dy="4" result="offset" />
    <feGaussianBlur in="offset" stdDeviation="2" result="blur" />
    <feFlood flood-color="#000000" flood-opacity="0.25" />
    <feComposite in2="blur" operator="in" result="shadow" />
    <feComposite in="shadow" in2="SourceAlpha" operator="in" result="inner" />
    <feMerge>
      <feMergeNode in="SourceGraphic" />
      <feMergeNode in="inner" />
    </feMerge>
  </filter>
</svg>
<h1 class="title" style:filter="url(#{filterId})">{title}</h1>
<p class="quote">“{quote.text}”<br />~{quote.author}</p>

<style>
  .defs {
    position: absolute;
    width: 0;
    height: 0;
    overflow: hidden;
  }

  .title {
    position: absolute;
    left: 34px;
    top: 18px;
    font-size: 64px;
    line-height: 78px;
    font-weight: 700;
    letter-spacing: 0;
    color: #ffffff;
    white-space: nowrap;
  }

  .quote {
    position: absolute;
    left: 34px;
    top: 95px;
    font-size: 20px;
    line-height: 24px;
    font-weight: 300;
    color: #797979;
    white-space: nowrap;
  }
</style>
