// The music player's engine (plan §8.5). One instance per plugin, so playback survives page changes and new views;
// MusicPlayer.svelte is only a remote control. Graph: source → analyser → gain → speakers (the analyser sits before
// the gain, so the waveform doesn't shrink with the volume). Files play through an <audio> element, generated noise
// through looped AudioBuffers. An AudioContext can only start from a tap: play() runs inside the tap handlers.

import { loopableNoise, type NoiseKind } from "../../core/audio/noise";
import { nextTrack, noiseKind, resolveChoice } from "../../core/music/library";
import type { MusicCategoryVM, MusicService, MusicStateVM, MusicTrackVM } from "../vm/common";
import { tr } from "../../core/i18n";

export interface MusicPrefs {
  choice: { title: string; category: string } | null;
  volume: number;
}

export interface MusicHost {
  /** Folders + generated noise (core/music buildLibrary). */
  library(): Promise<MusicCategoryVM[]>;
  /** Playable same-origin URL of a file track (cross-origin media would come out of the analyser silent). */
  fileUrl(track: MusicTrackVM): Promise<string>;
  /** Per device. */
  loadPrefs(): MusicPrefs | null;
  savePrefs(prefs: MusicPrefs): void;
}

const NOISE_SECONDS = 8;
const FADE_SECONDS = 0.5;
const FFT_SIZE = 256;

export class MusicEngine implements MusicService {
  private readonly listeners = new Set<(s: MusicStateVM) => void>();
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private gain: GainNode | null = null;
  private element: HTMLAudioElement | null = null;
  private elementSource: MediaElementAudioSourceNode | null = null;
  private objectUrl: string | null = null;
  private noise: AudioBufferSourceNode | null = null;
  private readonly noiseBuffers = new Map<NoiseKind, AudioBuffer>();
  private bins: Uint8Array<ArrayBuffer> | null = null;
  /** Newest start request: a slower older one (file loading) gives up. */
  private request = 0;
  private current: MusicStateVM;
  /** What the <audio> element holds: a failed pick leaves the old file there. */
  private loaded: MusicTrackVM | null = null;
  private disposed = false;

  constructor(private readonly host: MusicHost) {
    const prefs = host.loadPrefs();
    const choice = prefs?.choice;
    this.current = {
      track: { title: choice?.title ?? "Brown Noise", category: choice?.category ?? "noise", coverPath: null, generated: !choice || choice.category === "noise" },
      playing: false,
      volume: prefs?.volume ?? 0.6,
      error: null,
      audioContext: "none",
    };
    // Brings back the remembered cover; never starts playback.
    void this.library().then(
      (lib) => this.set({ track: resolveChoice(lib, this.current.track) }),
      () => {},
    );
  }

  get state(): MusicStateVM {
    return this.current;
  }

  subscribe(fn: (s: MusicStateVM) => void): () => void {
    this.listeners.add(fn);
    fn(this.current);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<MusicStateVM>): void {
    this.current = { ...this.current, ...patch, audioContext: this.ctx?.state ?? "none" };
    for (const fn of this.listeners) fn(this.current);
  }

  library(): Promise<MusicCategoryVM[]> {
    return this.host.library();
  }

  private savePrefs(): void {
    const { track, volume } = this.current;
    this.host.savePrefs({ choice: { title: track.title, category: track.category }, volume });
  }

  private graph(): AudioContext {
    if (!this.ctx) {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = FFT_SIZE;
      this.analyser.smoothingTimeConstant = 0.75;
      this.gain = ctx.createGain();
      this.gain.gain.value = this.current.volume;
      this.analyser.connect(this.gain).connect(ctx.destination);
      ctx.addEventListener("statechange", () => this.set({}));
    }
    return this.ctx;
  }

  private stopSources(): void {
    if (this.noise) {
      this.noise.onended = null;
      this.noise.stop();
      this.noise.disconnect();
      this.noise = null;
    }
    this.element?.pause();
  }

  private noiseBuffer(ctx: AudioContext, kind: NoiseKind): AudioBuffer {
    let buffer = this.noiseBuffers.get(kind);
    if (!buffer) {
      const rate = ctx.sampleRate;
      buffer = ctx.createBuffer(1, NOISE_SECONDS * rate, rate);
      buffer.getChannelData(0).set(loopableNoise(kind, buffer.length, Math.floor(FADE_SECONDS * rate)));
      this.noiseBuffers.set(kind, buffer);
    }
    return buffer;
  }

  private audioElement(ctx: AudioContext): HTMLAudioElement {
    if (!this.element) {
      this.element = new Audio();
      this.element.addEventListener("ended", () => void this.advance());
      this.element.addEventListener("error", () => {
        if (this.current.playing) this.set({ playing: false, error: tr("Can't play “{title}”.", { title: this.current.track.title }) });
      });
      this.elementSource = ctx.createMediaElementSource(this.element);
      this.elementSource.connect(this.analyser!);
    }
    return this.element;
  }

  /** End of a file: on to the next track of the type (one track = it repeats). */
  private async advance(): Promise<void> {
    const next = nextTrack(await this.library().catch(() => []), this.current.track);
    if (next && !this.disposed) await this.start(next);
  }

  private async start(track: MusicTrackVM): Promise<void> {
    const id = ++this.request;
    const ctx = this.graph();
    // resume() must be called synchronously inside the tap; it resolves later (or never on a locked device).
    const resumed = ctx.resume();
    this.stopSources();
    this.set({ track, playing: true, error: null });
    this.savePrefs();
    const kind = noiseKind(track);
    try {
      if (track.generated) {
        if (!kind) throw new Error(`unknown noise ${track.title}`);
        const source = ctx.createBufferSource();
        source.buffer = this.noiseBuffer(ctx, kind);
        source.loop = true;
        source.connect(this.analyser!);
        source.start();
        this.noise = source;
      } else {
        const element = this.audioElement(ctx);
        const url = await this.host.fileUrl(track);
        if (id !== this.request) {
          URL.revokeObjectURL(url);
          return;
        }
        if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
        this.objectUrl = url;
        element.src = url;
        this.loaded = track;
        await element.play();
      }
      await resumed;
      if (id === this.request) this.set({});
    } catch (e) {
      if (id !== this.request) return;
      console.warn("[studied-u] music", e);
      this.stopSources();
      this.set({ playing: false, error: tr("Can't play “{title}”.", { title: track.title }) });
    }
  }

  pick(track: MusicTrackVM): void {
    void this.start(track);
  }

  toggle(): void {
    if (this.current.playing) {
      this.request++;
      if (this.current.track.generated || !this.element) this.stopSources();
      else this.element.pause();
      this.set({ playing: false });
    } else if (this.loaded === this.current.track && this.element && this.element.currentTime > 0) {
      void this.ctx?.resume();
      this.set({ playing: true, error: null });
      void this.element.play().catch(() => this.set({ playing: false, error: tr("Can't play “{title}”.", { title: this.current.track.title }) }));
    } else {
      void this.start(this.current.track);
    }
  }

  setVolume(volume: number): void {
    const v = Math.max(0, Math.min(1, volume));
    if (this.gain && this.ctx) this.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
    this.set({ volume: v });
    this.savePrefs();
  }

  levels(): Uint8Array | null {
    if (!this.analyser || !this.current.playing) return null;
    this.bins ??= new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(this.bins);
    return this.bins;
  }

  dispose(): void {
    this.disposed = true;
    this.request++;
    this.listeners.clear();
    this.stopSources();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    if (this.element) this.element.src = "";
    void this.ctx?.close();
    this.ctx = null;
    this.analyser = null;
    this.current = { ...this.current, playing: false };
  }
}
