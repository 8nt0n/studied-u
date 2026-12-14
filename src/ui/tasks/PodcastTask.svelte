<!--
  podcast: Lina and Tom talk one stat through, not graded. The key points appear as text blocks when they come up, the
  subtitle shows the current line with the spoken word in green. The word times are estimates (core/podcast/timing.ts).
  The session clock stands still while the audio doesn't play; the music pauses and comes back afterwards.
-->
<script lang="ts">
  import { tr } from "../../core/i18n";
  import { onDestroy, onMount } from "svelte";
  import { speakerAt, subtitleChunks, wordAt } from "../../core/podcast/timing";
  import { spokenWords, wordGap } from "../../core/podcast/words";
  import { phoneLayout } from "../canvas-context";
  import { getServices } from "../services";
  import Card from "./Card.svelte";
  import PodcastCharacter from "./PodcastCharacter.svelte";
  import type { RendererProps } from "./types";

  const NAMES = ["Lina", "Tom"];
  const SPEEDS = [1, 1.25, 1.5];

  let { task, result, onanswer, onbusy }: RendererProps<"podcast"> = $props();
  const services = getServices();
  const phone = phoneLayout();

  let audio = $state<HTMLAudioElement>();
  let src = $state<string | null>(null);
  let failed = $state(false);
  let playing = $state(false);
  let ms = $state(0);
  let speed = $state(1);
  let frame = 0;
  let musicWasOn = false;
  let gone = false;

  const p = $derived(task.payload);
  const words = $derived(p.turns.map((t) => spokenWords(t.text)));
  const at = $derived(wordAt(p.timing, ms));
  const talking = $derived(playing ? speakerAt(p, ms) : null);
  const started = $derived(at.word >= 0 || at.turn > 0);
  const reached = $derived(p.points.filter((x) => started && x.turn <= at.turn).length);
  const line = $derived.by(() => {
    const list = words[at.turn] ?? [];
    const [start, end] = subtitleChunks(list).find(([, e]) => Math.max(0, at.word) < e) ?? [0, 0];
    return { words: list.slice(start, end), current: at.word - start };
  });

  const clock = (t: number): string => {
    const s = Math.floor(t / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  function tick(): void {
    if (audio) ms = audio.currentTime * 1000;
    frame = requestAnimationFrame(tick);
  }

  function setPlaying(on: boolean): void {
    playing = on;
    onbusy?.(!on);
    cancelAnimationFrame(frame);
    if (on) tick();
    else if (audio) ms = audio.currentTime * 1000;
  }

  function play(): void {
    if (!audio || !src) return;
    if (services.music.state.playing) {
      musicWasOn = true;
      services.music.toggle();
    }
    audio.playbackRate = speed;
    // Android may refuse without a tap: the Play button stays up.
    void audio.play().catch(() => setPlaying(false));
  }

  const toggle = (): void => (playing ? audio?.pause() : play());

  function nextSpeed(): void {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
    if (audio) audio.playbackRate = speed;
  }

  function seek(e: Event): void {
    ms = Number((e.currentTarget as HTMLInputElement).value);
    if (audio) audio.currentTime = ms / 1000;
  }

  function finish(): void {
    audio?.pause();
    onanswer({ response: { type: "podcast" } });
  }

  const onHidden = (): void => {
    if (document.hidden) audio?.pause();
  };

  onMount(() => {
    onbusy?.(true);
    document.addEventListener("visibilitychange", onHidden);
    void services.session
      .podcastAudio(task.payload)
      .then((url) => {
        if (gone) URL.revokeObjectURL(url);
        else src = url;
      })
      .catch((e: unknown) => {
        console.warn("[studied-u] podcast audio unavailable", e);
        failed = true;
      });
  });

  onDestroy(() => {
    gone = true;
    cancelAnimationFrame(frame);
    document.removeEventListener("visibilitychange", onHidden);
    audio?.pause();
    if (src) URL.revokeObjectURL(src);
    onbusy?.(false);
    if (musicWasOn && !services.music.state.playing) services.music.toggle();
  });
</script>

<Card dark>
  <header>
    <p class="pod-kicker">{tr("Podcast")}</p>
    <h3 class="pod-title">{p.title}</h3>
  </header>

  <ul class="pod-points">
    {#each p.points as point, i (i)}
      <li class="pod-point" class:pod-shown={i < reached} class:pod-latest={i === reached - 1}>{point.text}</li>
    {/each}
  </ul>

  <div class="pod-stage" class:phone={phone.on}>
    <PodcastCharacter who={0} talking={talking === 0} dimmed={talking === 1} />
    <div class="pod-line">
      {#if failed}
        <p class="pod-missing">{tr("This audio isn't on this device yet. It should arrive with the next sync.")}</p>
      {:else}
        <p class="pod-speaker" class:pod-tom={p.turns[at.turn]?.speaker === 1}>{started ? NAMES[p.turns[at.turn]?.speaker ?? 0] : ""}</p>
        <p class="pod-words">
          {#each line.words as word, i (`${at.turn}-${i}`)}<span class:pod-now={i === line.current}>{word}</span>{wordGap(word, line.words[i + 1])}{/each}
        </p>
      {/if}
    </div>
    <PodcastCharacter who={1} talking={talking === 1} dimmed={talking === 0} />
  </div>

  <div class="pod-controls">
    <button class="pod-play" type="button" aria-label={playing ? tr("Pause") : tr("Play")} disabled={!src} onclick={toggle}>
      {#if playing}
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4.5" height="14" rx="1.5" /><rect x="13.5" y="5" width="4.5" height="14" rx="1.5" /></svg>
      {:else}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5z" /></svg>
      {/if}
    </button>
    <input class="pod-seek" style:--pod-done="{(ms / p.durationMs) * 100}%" type="range" aria-label={tr("Position")} min="0" max={p.durationMs} step="100" value={ms} disabled={!src} oninput={seek} />
    <span class="pod-clock">{clock(ms)} / {clock(p.durationMs)}</span>
    <button class="pod-speed" type="button" aria-label={tr("Playback speed")} onclick={nextSpeed}>{speed}×</button>
    <button class="pod-done" type="button" disabled={!!result} onclick={finish}>{tr("Got it")}</button>
  </div>

  <audio
    bind:this={audio}
    src={src ?? undefined}
    preload="auto"
    oncanplay={() => {
      if (!playing && ms === 0) play();
    }}
    onplay={() => setPlaying(true)}
    onpause={() => setPlaying(false)}
    onended={() => setPlaying(false)}
    onerror={() => {
      if (src) failed = true;
    }}
  ></audio>
</Card>

<style>
  header {
    flex: none;
  }

  .pod-kicker {
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--su-accent);
  }

  .pod-title {
    margin-top: 2px;
    font-size: 32px;
    font-weight: 800;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .pod-points {
    flex: none;
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-auto-rows: minmax(78px, auto);
    gap: 12px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .pod-point {
    display: flex;
    align-items: center;
    box-sizing: border-box;
    padding: 8px 16px;
    border: 2px dashed var(--su-card-border);
    border-radius: 12px;
    font-size: 21px;
    font-weight: 600;
    line-height: 1.25;
    color: transparent;
    transition:
      color 0.3s ease,
      background 0.3s ease,
      border-color 0.3s ease;
  }

  .pod-shown {
    border: 2px solid var(--su-card-border);
    background: #1a2230;
    color: #ffffff;
  }

  .pod-latest {
    border-color: var(--su-accent);
  }

  .pod-stage {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: flex-end;
    gap: 8px;
  }

  .pod-line {
    flex: 1;
    min-width: 0;
    align-self: center;
    text-align: center;
  }

  .pod-speaker {
    min-height: 26px;
    margin-bottom: 8px;
    font-size: 19px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #ee7a33;
  }

  .pod-tom {
    color: #a99bff;
  }

  .pod-words {
    min-height: 132px;
    font-size: 34px;
    font-weight: 800;
    line-height: 1.3;
    overflow-wrap: anywhere;
    color: #ffffff;
  }

  .pod-now {
    color: var(--su-accent);
  }

  .pod-missing {
    font-size: 24px;
    color: var(--su-text);
  }

  .pod-controls {
    flex: none;
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .pod-play {
    flex: none;
    width: 64px;
    height: 64px;
    padding: 0;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--su-accent);
    box-shadow: none;
  }

  .pod-play svg {
    width: 34px;
    height: 34px;
    fill: #06230a;
  }

  .pod-play:disabled {
    opacity: 0.4;
  }

  .pod-seek {
    flex: 1;
    min-width: 0;
    height: 44px;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    box-shadow: none;
    -webkit-appearance: none;
    appearance: none;
  }

  .pod-seek::-webkit-slider-runnable-track {
    height: 10px;
    border-radius: 5px;
    background: linear-gradient(to right, var(--su-accent) var(--pod-done), #2a3240 var(--pod-done));
  }

  .pod-seek::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 26px;
    height: 26px;
    margin-top: -8px;
    /* Obsidian lifts its own thumbs with these. */
    position: static;
    box-shadow: none;
    transition: none;
    border: 0;
    border-radius: 50%;
    background: #ffffff;
  }

  .pod-clock {
    flex: none;
    font-size: 19px;
    font-variant-numeric: tabular-nums;
    color: #a9b2bd;
  }

  .pod-speed {
    flex: none;
    width: 76px;
    height: 48px;
    padding: 0;
    border: 2px solid var(--su-card-border);
    border-radius: 12px;
    background: transparent;
    box-shadow: none;
    color: #ffffff;
    text-align: center;
    font-size: 20px;
    font-weight: 700;
  }

  .pod-done {
    flex: none;
    height: 64px;
    padding: 0 26px;
    border-radius: 14px;
    background: #ffffff;
    box-shadow: none;
    color: #0d1117;
    font-size: 24px;
    font-weight: 700;
  }

  .pod-done:disabled {
    opacity: 0.3;
  }

  /* Phone stage (beta.7): the subtitle gets the full width above the two characters. */
  .pod-stage.phone {
    flex-wrap: wrap;
    justify-content: space-between;
    align-content: flex-end;
    row-gap: 12px;
  }

  .pod-stage.phone .pod-line {
    order: -1;
    flex: 1 0 100%;
  }

  .pod-stage.phone .pod-words {
    min-height: 0;
    font-size: 30px;
    overflow-wrap: break-word;
  }
</style>
