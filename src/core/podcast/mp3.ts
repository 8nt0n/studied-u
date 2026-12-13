// A minute of speech is 2.9 MB as WAV and 360 KB as MP3, and it syncs to every device.

import { Mp3Encoder } from "@breezystack/lamejs";
import type { Pcm } from "./wav";

const KBPS = 48;
const BLOCK = 1152;
/** Blocks between two breaks, about 1.5 s of audio: a tablet needs the UI thread too. */
const BLOCKS_PER_SLICE = 32;

export async function encodeMp3(pcm: Pcm, breather: () => Promise<void> = () => new Promise((r) => window.setTimeout(r, 0))): Promise<Uint8Array> {
  const enc = new Mp3Encoder(1, pcm.rate, KBPS);
  const parts: Uint8Array[] = [];
  for (let at = 0, block = 0; at < pcm.samples.length; at += BLOCK, block++) {
    parts.push(enc.encodeBuffer(pcm.samples.subarray(at, at + BLOCK)));
    if (block % BLOCKS_PER_SLICE === BLOCKS_PER_SLICE - 1) await breather();
  }
  parts.push(enc.flush());
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
