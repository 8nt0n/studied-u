// Spike 4: HTML5 Audio with a generated WAV (Blob URL) and brown noise through Web Audio.
import { type App, normalizePath, TFile } from "obsidian";
import { fillBrownNoise } from "../core/audio/noise";
import { encodeWav, sineTone } from "../core/audio/wav";
import { SPIKE_FOLDER } from "./spike-anchors";

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** Plays `url` with HTML5 Audio; `revoke` frees a Blob URL afterwards. */
async function htmlAudio(url: string, wavBytes: number, revoke: boolean) {
  const audio = new Audio(url);
  const errors: string[] = [];
  audio.addEventListener("error", () => errors.push(`media error ${audio.error?.code}: ${audio.error?.message}`));
  const out: Record<string, unknown> = { wavBytes, url: url.slice(0, 60) };
  try {
    const t0 = performance.now();
    await audio.play();
    out.playResolvedMs = Math.round(performance.now() - t0);
    out.playResolved = true;
    const c0 = audio.currentTime;
    await wait(600);
    out.currentTimeAdvance = +(audio.currentTime - c0).toFixed(3);
    out.duration = audio.duration;
    out.paused = audio.paused;
  } catch (e) {
    out.playResolved = false;
    out.playError = String(e);
  } finally {
    audio.pause();
    if (revoke) URL.revokeObjectURL(url);
  }
  out.errors = errors;
  return out;
}

async function webAudioNoise() {
  const ctx = new AudioContext();
  const out: Record<string, unknown> = { initialState: ctx.state, sampleRate: ctx.sampleRate };
  try {
    await ctx.resume();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    fillBrownNoise(buffer.getChannelData(0));
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0.2;
    source.connect(gain).connect(ctx.destination);
    source.start();
    const t0 = ctx.currentTime;
    await wait(600);
    out.stateWhilePlaying = ctx.state;
    out.currentTimeAdvance = +(ctx.currentTime - t0).toFixed(3);
    out.baseLatency = ctx.baseLatency;
    source.stop();
  } catch (e) {
    out.error = String(e);
  } finally {
    await ctx.close();
  }
  return out;
}

export async function runAudioSpike(app: App) {
  const wav = encodeWav(sineTone(440, 2, 22050), 22050);
  const blobUrl = URL.createObjectURL(new Blob([wav.buffer as ArrayBuffer], { type: "audio/wav" }));
  // The music player will play vault files through resource URLs, so try that path as well.
  const path = normalizePath(`${SPIKE_FOLDER}/tone.wav`);
  const existing = app.vault.getAbstractFileByPath(path);
  if (existing instanceof TFile) await app.vault.modifyBinary(existing, wav.buffer as ArrayBuffer);
  else {
    if (!app.vault.getAbstractFileByPath(SPIKE_FOLDER)) await app.vault.createFolder(SPIKE_FOLDER);
    await app.vault.createBinary(path, wav.buffer as ArrayBuffer);
  }
  return {
    userActivation: navigator.userActivation?.isActive ?? null,
    htmlAudioBlob: await htmlAudio(blobUrl, wav.byteLength, true),
    htmlAudioVaultFile: await htmlAudio(app.vault.adapter.getResourcePath(path), wav.byteLength, false),
    webAudio: await webAudioNoise(),
  };
}
