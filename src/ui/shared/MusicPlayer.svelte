<!--
  Music player at the top right (176 x 46, mockup 1655,22): cover square, live waveform along the bottom, white
  play/pause button in the middle. Only a remote control for services.music (src/ui/music/engine.ts), which outlives
  the pages. Tapping the cover (anywhere but the play button) opens the picker: volume, music/<type>/ folders and the
  generated noise. Preview: music=open in the URL hash opens it.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { barHeights } from "../../core/music/library";
  import { getServices } from "../services";
  import type { MusicCategoryVM, MusicStateVM, MusicTrackVM } from "../vm/common";

  const services = getServices();
  const { music } = services;
  const BARS = 35;
  const BAR_MIN = 2;
  const BAR_MAX = 14;
  /** Resting waveform (fixed look, as in the mockup). */
  const IDLE = Array.from({ length: BARS }, (_, i) => 2 + Math.round(2.5 + 2.5 * Math.sin(i * 1.7) * Math.cos(i * 0.6)));

  let player = $state<MusicStateVM>(music.state);
  let library = $state<MusicCategoryVM[]>([]);
  let pickerOpen = $state(services.platform === "preview" && location.hash.includes("music=open"));
  let root: HTMLDivElement | undefined = $state();
  let wave: HTMLDivElement | undefined = $state();

  const track = $derived(player.track);
  const cover = $derived(track.coverPath ? `url("${services.resourceUrl(track.coverPath)}")` : null);
  const isCurrent = (t: MusicTrackVM) => t.title === track.title && t.category === track.category;

  $effect(() => music.subscribe((s) => (player = s)));

  $effect(() => {
    if (!pickerOpen) return;
    let cancelled = false;
    music.library().then(
      (l) => {
        if (!cancelled) library = l;
      },
      (e: unknown) => console.warn("[studied-u] music library unavailable", e),
    );
    return () => {
      cancelled = true;
    };
  });

  // Live bars: written straight to the elements, 60 times a second is no job for Svelte state.
  $effect(() => {
    if (!player.playing || !wave) return;
    const el = wave;
    const bars = [...el.children] as HTMLElement[];
    let frame = requestAnimationFrame(function draw() {
      const bins = music.levels();
      if (bins) barHeights(bins, BARS, BAR_MIN, BAR_MAX).forEach((h, i) => (bars[i]!.style.height = `${h.toFixed(1)}px`));
      frame = requestAnimationFrame(draw);
    });
    return () => {
      cancelAnimationFrame(frame);
      bars.forEach((b, i) => (b.style.height = `${IDLE[i]}px`));
    };
  });

  function pick(t: MusicTrackVM): void {
    music.pick(t);
    pickerOpen = false;
  }

  function onWindowPointerDown(event: PointerEvent): void {
    if (pickerOpen && root && !root.contains(event.target as Node)) pickerOpen = false;
  }
</script>

<svelte:window onpointerdown={onWindowPointerDown} />

<div class="music" bind:this={root} data-audio-context={player.audioContext} data-playing={player.playing}>
  <div class="player" class:placeholder={!cover} class:noise={!cover && track.generated} style:background-image={cover} data-category={track.category}>
    <button class="cover" aria-label={tr("Choose music ({title})", { title: tr(track.title) })} aria-expanded={pickerOpen} onclick={() => (pickerOpen = !pickerOpen)}></button>
    <div class="wave" bind:this={wave} aria-hidden="true">
      {#each IDLE as h, i (i)}<i style:height="{h}px"></i>{/each}
    </div>
    <button class="play" aria-label={player.playing ? tr("Pause {title}", { title: tr(track.title) }) : tr("Play {title}", { title: tr(track.title) })} onclick={() => music.toggle()}>
      <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
        {#if player.playing}
          <rect x="11" y="9.5" width="4.5" height="15" rx="1" fill="#000000" />
          <rect x="18.5" y="9.5" width="4.5" height="15" rx="1" fill="#000000" />
        {:else}
          <path d="M12.6 9.2 L24.6 16.2 Q25.6 17 24.6 17.8 L12.6 24.8 Q11.4 25.4 11.4 24 L11.4 10 Q11.4 8.6 12.6 9.2 Z" fill="#000000" />
        {/if}
      </svg>
    </button>
  </div>

  {#if pickerOpen}
    <div class="picker" aria-label={tr("Music")}>
      <label class="volume">
        <span class="group">{tr("Volume")}</span>
        <input type="range" min="0" max="1" step="0.05" value={player.volume} oninput={(e) => music.setVolume(Number(e.currentTarget.value))} aria-label={tr("Volume")} />
      </label>
      {#if player.error}<p class="problem">{player.error}</p>{/if}
      {#each library as group (group.id)}
        <div class="group">{group.label}</div>
        {#each group.tracks as t (`${t.category}/${t.title}`)}
          <button class="track" class:current={isCurrent(t)} aria-pressed={isCurrent(t)} data-track={t.title} onclick={() => pick(t)}>
            <span class="dot" class:on={isCurrent(t) && player.playing}></span>
            {tr(t.title)}
          </button>
        {/each}
      {/each}
      <p class="tip">{tr("Your own sounds: music/<type>/<title>.mp3 in the data folder, with <title>.jpg as the cover. Rain needs a file.")}</p>
    </div>
  {/if}
</div>

<style>
  .music {
    position: relative;
    flex: none;
  }

  .player {
    position: relative;
    width: 176px;
    height: 46px;
    border-radius: 16px;
    overflow: hidden;
    background-color: #0b1320;
    background-size: cover;
    background-position: center;
  }

  /* No cover yet: night-window colors of the mockup's lofi cover. */
  .player.placeholder {
    background-image:
      linear-gradient(180deg, rgba(0, 0, 0, 0) 55%, rgba(60, 44, 30, 0.55) 100%),
      linear-gradient(90deg, #5a3a2c 0%, #2a1a14 9%, #0a111c 22%, #10203a 48%, #1b3044 72%, #2a4252 100%);
  }

  .player.noise {
    background-image: linear-gradient(90deg, #1c1c22 0%, #34343c 50%, #1c1c22 100%);
  }

  .cover {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.18);
  }

  .wave {
    position: absolute;
    left: 18px;
    bottom: 0;
    display: flex;
    align-items: flex-end;
    gap: 1px;
    pointer-events: none;
  }

  .wave i {
    display: block;
    width: 3px;
    background: var(--su-future);
  }

  .play {
    position: absolute;
    left: 71px;
    top: 6px;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: #ffffff;
  }

  .play:active {
    transform: scale(0.94);
  }

  .picker {
    position: absolute;
    right: 0;
    top: 54px;
    z-index: 30;
    width: 260px;
    max-height: 640px;
    overflow-y: auto;
    padding: 8px;
    border: 1px solid var(--su-card-border);
    border-radius: 12px;
    background: var(--su-panel);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
  }

  .group {
    padding: 10px 10px 4px;
    font-size: 14px;
    font-weight: 600;
    color: #797979;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .track {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 9px 10px;
    border-radius: 8px;
    font-size: 18px;
    color: var(--su-text);
    text-align: left;
  }

  .track.current {
    background: #1a2130;
  }

  .track:active {
    background: #222b3c;
  }

  .volume {
    display: block;
    padding: 0 10px 8px;
  }

  .volume .group {
    display: block;
    padding: 10px 0 8px;
  }

  .volume input {
    display: block;
    width: 100%;
    height: 32px;
    background: linear-gradient(#3a3a3a, #3a3a3a) center / 100% 6px no-repeat;
    accent-color: var(--su-accent);
  }

  .problem,
  .tip {
    margin: 6px 10px;
    font-size: 15px;
    line-height: 20px;
    color: var(--su-muted);
  }

  .problem {
    color: var(--su-danger);
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #3a3a3a;
    flex: none;
  }

  .dot.on {
    background: var(--su-accent);
  }
</style>
