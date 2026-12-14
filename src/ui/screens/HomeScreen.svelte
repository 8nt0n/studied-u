<!--
  Home screen (plan §8.1, mockups Homepage-sidebar-retracted.png / -extended.png).
  Center column: feather, "Studied.u?", quote, three template cards; prompt box at the bottom; music + gear top right.
  Sidebar slider: closed = thin handle at the left edge. Tap the handle or drag it right to open; drag the panel
  (or the handle) left, or tap anywhere outside the panel, to close. With the sidebar open the center column and
  the prompt box shift right as in the mockup. Route param sidebar=open starts it open.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { getCanvasInfo, phoneLayout } from "../canvas-context";
  import ChatView from "../home/ChatView.svelte";
  import PromptBox from "../home/PromptBox.svelte";
  import PhoneHome from "../home/PhoneHome.svelte";
  import Sidebar from "../home/Sidebar.svelte";
  import TemplateCard from "../home/TemplateCard.svelte";
  import {
    CENTER_SHIFT,
    HANDLE,
    PANEL_HIDDEN_X,
    PROMPT_SHIFT,
    TAP_SLOP,
    dragProgress,
    handlePosition,
    lerp,
    settleOpen,
  } from "../home/sidebar-drag";
  import { getServices } from "../services";
  import FeatherLogo from "../shared/FeatherLogo.svelte";
  import TopBar from "../shared/TopBar.svelte";
  import type { PromptTemplateVM } from "../vm/home";
  import type { Route } from "../routes";
  import type { ScreenProps } from "./types";

  let { params }: ScreenProps = $props();

  const services = getServices();
  const canvas = getCanvasInfo();
  const phone = phoneLayout();
  let home = $state(services.getHome());
  // Live sidebar data (Obsidian); the preview has only getHome(). Reloaded on mount, when the loop's data changes
  // (log, task bank, "pretend today is") and when the tab gets focus again; only the newest load is applied.
  $effect(() => {
    let cancelled = false;
    let generation = 0;
    const reload = () => {
      const g = ++generation;
      services.loadHome?.().then(
        (vm) => {
          if (!cancelled && g === generation) home = vm;
        },
        (e: unknown) => console.error("[studied-u] loading Home failed", e),
      );
    };
    reload();
    const off = services.onDataChanged?.(reload);
    const onVisible = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      off?.();
      document.removeEventListener("visibilitychange", onVisible);
    };
  });

  // 0 = closed, 1 = open.
  // svelte-ignore state_referenced_locally
  let progress = $state(params.sidebar === "open" ? 1 : 0);
  let dragging = $state(false);
  let prompt: PromptBox | undefined = $state();
  // The conversation replaces the logo and the templates; "New chat" brings them back.
  let chat: ChatView | undefined = $state();
  let chatting = $state(false);
  let chatBusy = $state(false);
  let panelEl: HTMLDivElement | undefined = $state();

  const handle = $derived(handlePosition(progress));
  const panelX = $derived(lerp(PANEL_HIDDEN_X, 0, progress));

  // --- drag gesture (handle and panel) ---
  interface Drag {
    id: number;
    startX: number;
    startProgress: number;
    lastX: number;
    lastT: number;
    velocity: number;
    moved: boolean;
    fromHandle: boolean;
  }
  let drag: Drag | null = null;

  function onDragStart(event: PointerEvent, fromHandle: boolean): void {
    if (drag || (event.pointerType === "mouse" && event.button !== 0)) return;
    drag = {
      id: event.pointerId,
      startX: event.clientX,
      startProgress: progress,
      lastX: event.clientX,
      lastT: event.timeStamp,
      velocity: 0,
      moved: false,
      fromHandle,
    };
  }

  function onPointerMove(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.id) return;
    const scale = canvas.fit.scale || 1;
    const dx = (event.clientX - drag.startX) / scale;
    if (!drag.moved && Math.abs(dx) < TAP_SLOP) return;
    if (!drag.moved) {
      drag.moved = true;
      dragging = true;
    }
    const dt = Math.max(1, event.timeStamp - drag.lastT);
    drag.velocity = (event.clientX - drag.lastX) / scale / dt;
    drag.lastX = event.clientX;
    drag.lastT = event.timeStamp;
    progress = dragProgress(drag.startProgress, dx);
  }

  function onPointerUp(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    dragging = false;
    if (d.moved) {
      progress = settleOpen(progress, d.velocity) ? 1 : 0;
      // Swallow the click that follows a drag (so a drag across a to-do doesn't open it).
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
    } else if (d.fromHandle) {
      progress = progress >= 0.5 ? 0 : 1;
    }
  }

  function swallow(event: Event): void {
    event.stopPropagation();
    event.preventDefault();
  }

  /** A tap outside the open panel closes it (but not when the tap is meant for a control). */
  function onScreenPointerDown(event: PointerEvent): void {
    if (progress < 1 || !panelEl) return;
    const target = event.target as Element;
    if (panelEl.contains(target) || target.closest("button, textarea, input")) return;
    progress = 0;
  }

  function pickTemplate(template: PromptTemplateVM): void {
    prompt?.fill(template.text);
  }
</script>

<svelte:window onpointermove={onPointerMove} onpointerup={onPointerUp} onpointercancel={onPointerUp} />

{#if phone.on}
  <PhoneHome {home} />
{:else}
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="home"
  class:dragging
  data-sidebar={progress >= 0.5 ? "open" : "closed"}
  onpointerdown={onScreenPointerDown}
>
  <div class="center" class:away={chatting} style:transform="translate({CENTER_SHIFT.x * progress}px, {CENTER_SHIFT.y * progress}px) scale({chatting ? 0.82 : 1})" inert={chatting}>
    <div class="feather"><FeatherLogo width={190} /></div>
    <h1 class="title">{home.title}</h1>
    <p class="quote">“{home.quote.text}” ~{home.quote.author}</p>
    <div class="cards">
      {#each home.templates as template (template.id)}
        <TemplateCard {template} onpick={pickTemplate} />
      {/each}
    </div>
    {#if home.start}
      <button class="start" onclick={() => home.start && services.navigate(home.start.route as Route, home.start.params)}>
        <span class="start-step">{tr("Start here · {number} of {of}", { number: home.start.number, of: home.start.of })}</span>
        <span class="start-label">{home.start.label}</span>
      </button>
    {/if}
  </div>

  <div class="chat-slot" style:transform="translate({PROMPT_SHIFT.x * progress}px, {PROMPT_SHIFT.y * progress}px)" style:width="{1333 - PROMPT_SHIFT.x * progress}px">
    <ChatView
      bind:this={chat}
      demo={params.chat}
      onchatting={(on) => (chatting = on)}
      onbusy={(on) => (chatBusy = on)}
      onretry={(text) => prompt?.fill(text)}
    />
  </div>

  <div class="prompt-slot" style:transform="translate({PROMPT_SHIFT.x * progress}px, {PROMPT_SHIFT.y * progress}px)">
    <PromptBox bind:this={prompt} placeholder={home.promptPlaceholder} busy={chatBusy} onsend={(text) => chat?.send(text)} />
  </div>

  <TopBar />

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="panel"
    bind:this={panelEl}
    style:transform="translateX({panelX}px)"
    style:visibility={progress === 0 && !dragging ? "hidden" : "visible"}
    onpointerdown={(e) => onDragStart(e, false)}
    aria-hidden={progress === 0}
  >
    <Sidebar sidebar={home.sidebar} />
  </div>

  <button
    class="handle"
    class:closed={progress === 0}
    style:left="{handle.x - 17}px"
    style:top="{handle.y}px"
    aria-label={progress >= 0.5 ? tr("Close sidebar") : tr("Open sidebar")}
    aria-expanded={progress >= 0.5}
    onpointerdown={(e) => {
      e.stopPropagation();
      onDragStart(e, true);
    }}
  >
    <span class="bar" style:height="{HANDLE.height}px"></span>
  </button>
</div>
{/if}

<style>
  .home {
    position: absolute;
    inset: 0;
    overflow: hidden;
    background: var(--su-bg);
  }

  .prompt-slot,
  .panel {
    transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .handle {
    transition:
      left 0.28s cubic-bezier(0.2, 0.8, 0.2, 1),
      top 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .dragging .center,
  .dragging .center.away,
  .dragging .prompt-slot,
  .dragging .panel,
  .dragging .handle {
    transition: none;
  }

  .center {
    position: absolute;
    inset: 0;
    pointer-events: none;
    transform-origin: 50% 30%;
    transition:
      transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1),
      opacity 0.2s ease-out;
  }

  .center.away {
    opacity: 0;
    visibility: hidden;
    transition:
      transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1),
      opacity 0.2s ease-out,
      visibility 0s linear 0.2s;
  }

  .chat-slot {
    position: absolute;
    left: 322px;
    top: 24px;
    height: 845px;
    /* Empty until the first message and it lies over the template cards; ChatView's .chat takes the touches back. */
    pointer-events: none;
    transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .dragging .chat-slot {
    transition: none;
  }

  .center > * {
    pointer-events: auto;
  }

  .feather {
    position: absolute;
    left: 894px;
    top: 195px;
  }

  .title {
    position: absolute;
    left: 689px;
    top: 388px;
    width: 600px;
    text-align: center;
    font-size: 64px;
    font-weight: 700;
    line-height: 76px;
    color: var(--su-text);
    white-space: nowrap;
  }

  .quote {
    position: absolute;
    left: 687px;
    top: 466px;
    width: 596px;
    text-align: center;
    font-size: 20px;
    line-height: 24px;
    color: #797979;
    letter-spacing: 0.02em;
  }

  .cards {
    position: absolute;
    left: 689px;
    top: 550px;
    display: flex;
    gap: 30px;
  }

  .start {
    position: absolute;
    left: 689px;
    top: 760px;
    width: 600px;
    height: 72px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    border-radius: 10px;
    background: var(--su-accent);
    color: #fff;
    cursor: pointer;
  }

  .start-step {
    font-size: 16px;
    font-weight: 500;
    opacity: 0.85;
  }

  .start-label {
    font-size: 22px;
    font-weight: 600;
  }

  .prompt-slot {
    position: absolute;
    left: 322px;
    top: 885px;
  }

  .panel {
    position: absolute;
    left: 29px;
    top: 26px;
    z-index: 10;
    touch-action: pan-y;
  }

  .handle {
    position: absolute;
    z-index: 11;
    width: 40px;
    height: 224px;
    padding: 0 17px;
    touch-action: none;
  }

  /* Android reserves the left 60 device px (45 canvas px at scale 0.667) for the system back gesture, so a drag
     that starts on the 40 px handle never reaches us. While closed the hit area reaches 120 px into the screen. */
  .handle.closed::after {
    content: "";
    position: absolute;
    left: 0;
    top: -40px;
    width: 120px;
    height: 304px;
  }

  .bar {
    display: block;
    width: 6px;
    border-radius: 3px;
    background: var(--su-card-border);
  }
</style>
