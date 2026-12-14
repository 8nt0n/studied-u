<!--
  Fixed 1920x1080 stage, scaled to the available space with min(w/1920, h/1080), centered, black
  letterbox around it. Screens are laid out in plain canvas pixels measured from the mockups.
  Portrait containers show "Rotate your tablet" (the stage stays mounted underneath, so state survives). A portrait
  phone on a route with a phone layout (`phone`, beta.7) gets the phone stage instead: 600 design px wide, as tall
  as the screen (scale.ts computePhoneFit); other routes say "Rotate your phone" and offer Home.
  Soft keyboard (spike 1, docs/spikes.md): while a text field inside the stage has focus and the container gets
  squeezed (same width, much lower), the scale from before the keyboard stays and the stage moves up so the field
  sits just above the keyboard; when the keyboard closes the normal fit returns.
-->
<script lang="ts">
  import { tr } from "../core/i18n";
  import type { Snippet } from "svelte";
  import { setCanvasInfo } from "./canvas-context";
  import { CANVAS_HEIGHT, CANVAS_WIDTH, computeFit, computePhoneFit, isKeyboardSqueeze, isPhoneContainer, keyboardFit } from "./scale";

  let { children, phone = false, onhome }: { children: Snippet; phone?: boolean; onhome?: () => void } = $props();

  let host: HTMLDivElement | undefined = $state();
  let width = $state(0);
  let height = $state(0);
  /** Container size before the keyboard squeezed it (= current size whenever there is no squeeze). */
  let stableWidth = $state(0);
  let stableHeight = $state(0);
  /** Focused text field inside the stage, in canvas px (null = none). */
  let field: { top: number; bottom: number } | null = $state(null);
  let stage: HTMLDivElement | undefined = $state();

  const keyboard = $derived(
    field !== null && isKeyboardSqueeze({ width: stableWidth, height: stableHeight }, width, height),
  );
  /** A portrait phone (measured before any keyboard squeeze). */
  const phoneDevice = $derived(isPhoneContainer(stableWidth, stableHeight));
  const phoneStage = $derived(phone && phoneDevice);
  const fitFor = (w: number, h: number) => (phoneStage ? computePhoneFit(w, h) : computeFit(w, h));
  const fit = $derived(keyboard && field ? keyboardFit(fitFor(stableWidth, stableHeight), height, field) : fitFor(width, height));
  const rotate = $derived(fit.portrait && !fit.phone);

  const EDITABLE = "textarea, input:not([type=button], [type=checkbox], [type=radio], [type=range]), [contenteditable]";
  let blurTimer: ReturnType<typeof setTimeout> | undefined;

  function onfocusin(event: FocusEvent): void {
    const el = event.target as HTMLElement;
    if (!stage || !el.matches?.(EDITABLE)) return;
    clearTimeout(blurTimer);
    const s = stage.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const scale = fit.scale || 1;
    field = { top: (r.top - s.top) / scale, bottom: (r.bottom - s.top) / scale };
  }

  function onfocusout(): void {
    // The keyboard closes a moment after the blur; keep the frozen fit until the container has grown back.
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      if (!stage?.contains(document.activeElement) || !document.activeElement?.matches(EDITABLE)) field = null;
    }, 600);
  }

  setCanvasInfo({
    get fit() {
      return fit;
    },
  });

  $effect(() => {
    if (!host) return;
    // clientWidth/Height = layout size, unaffected by transforms on ancestors (Obsidian's drawers).
    const measure = () => {
      width = host!.clientWidth;
      height = host!.clientHeight;
      if (!(field && isKeyboardSqueeze({ width: stableWidth, height: stableHeight }, width, height))) {
        stableWidth = width;
        stableHeight = height;
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    // Focusing a field near the bottom makes the browser scroll the overflow:hidden host; the lift does that job.
    const unscroll = () => {
      if (host!.scrollTop !== 0) host!.scrollTop = 0;
    };
    host.addEventListener("scroll", unscroll);
    return () => {
      observer.disconnect();
      host?.removeEventListener("scroll", unscroll);
      clearTimeout(blurTimer);
    };
  });
</script>

<div
  class="host"
  bind:this={host}
  data-su-canvas
  data-scale={fit.scale.toFixed(4)}
  data-layout={fit.phone ? "phone" : "landscape"}
  data-keyboard={keyboard ? "open" : undefined}
  {onfocusin}
  {onfocusout}
>
  <div
    class="stage"
    bind:this={stage}
    data-su-stage
    class:hidden={rotate || fit.scale === 0}
    class:lifting={keyboard}
    style:width="{fit.stageWidth ?? CANVAS_WIDTH}px"
    style:height="{fit.stageHeight ?? CANVAS_HEIGHT}px"
    style:transform="translate({fit.offsetX}px, {fit.offsetY}px) scale({fit.scale})"
  >
    {@render children()}
  </div>
  {#if rotate}
    <div class="rotate" role="status">
      <svg viewBox="0 0 24 24" width="96" height="96" aria-hidden="true">
        <rect x="7" y="2.5" width="10" height="19" rx="2" fill="none" stroke="currentColor" stroke-width="1.5" />
        <path d="M3 10.5a8.5 8.5 0 0 1 4-6.5M21 13.5a8.5 8.5 0 0 1-4 6.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
        <path d="M5.5 3.2 7 4l-.6 1.6M18.5 20.8 17 20l.6-1.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      {#if phoneDevice}
        <p>{tr("Rotate your phone")}</p>
        <p class="sub">{tr("This page is made for landscape. The Daily works upright.")}</p>
        {#if onhome}<button type="button" class="home" onclick={onhome}>{tr("Home")}</button>{/if}
      {:else}
        <p>{tr("Rotate your tablet")}</p>
        <p class="sub">{tr("Studied.u is made for landscape.")}</p>
      {/if}
    </div>
  {/if}
</div>

<style>
  .host {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: var(--su-bg);
  }

  .stage {
    position: absolute;
    left: 0;
    top: 0;
    overflow: hidden;
    transform-origin: 0 0;
    background: var(--su-bg);
  }

  .stage.lifting {
    transition: transform 0.2s ease-out;
  }

  .stage.hidden {
    visibility: hidden;
  }

  .rotate {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    color: #ffffff;
    text-align: center;
  }

  .rotate p {
    font-size: 28px;
    font-weight: 700;
  }

  .rotate .sub {
    max-width: 80%;
    font-size: 18px;
    font-weight: 400;
    color: #9b9b9b;
  }

  .rotate .home {
    margin-top: 12px;
    height: 48px;
    padding: 0 28px;
    border-radius: 12px;
    background: #ffffff;
    font-size: 18px;
    font-weight: 700;
    color: #000000;
  }
</style>
