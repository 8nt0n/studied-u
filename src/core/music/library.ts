// Music library (plan §8.5): <data>/music/<type>/<title>.mp3 + <title>.jpg, plus the generated noises. Pure; the
// playback is src/ui/music/engine.ts.

import type { NoiseKind } from "../audio/noise";
import { tr, trk } from "../i18n";

export interface LibraryTrack {
  title: string;
  /** Folder name, or NOISE_CATEGORY. */
  category: string;
  coverPath: string | null;
  generated: boolean;
}

export interface LibraryCategory {
  id: string;
  label: string;
  tracks: LibraryTrack[];
}

export const NOISE_CATEGORY = "noise";
export const NOISE_TRACKS: readonly { title: string; kind: NoiseKind }[] = [
  { title: trk("White Noise"), kind: "white" },
  { title: trk("Pink Noise"), kind: "pink" },
  { title: trk("Brown Noise"), kind: "brown" },
];

const AUDIO = /\.(mp3|m4a|ogg|opus|wav|flac)$/i;
const COVER = /\.(jpe?g|png|webp)$/i;

const stem = (name: string) => name.replace(/\.[^.]+$/, "");
const label = (id: string) => id.replace(/[-_]+/g, " ").replace(/^\p{L}/u, (c) => c.toUpperCase());

/** `folders`: type name → vault paths of its files. Empty types are left out; generated noise always comes last. */
export function buildLibrary(folders: ReadonlyMap<string, readonly string[]>): LibraryCategory[] {
  const out: LibraryCategory[] = [];
  for (const id of [...folders.keys()].sort()) {
    const files = folders.get(id)!;
    const covers = new Map(files.filter((f) => COVER.test(f)).map((f) => [stem(f), f]));
    const tracks = files
      .filter((f) => AUDIO.test(f))
      .sort()
      .map((f) => ({ title: stem(f).split("/").pop()!, category: id, coverPath: covers.get(stem(f)) ?? null, generated: false }));
    if (tracks.length) out.push({ id, label: label(id), tracks });
  }
  out.push({ id: NOISE_CATEGORY, label: tr("Noise"), tracks: NOISE_TRACKS.map((n) => ({ title: n.title, category: NOISE_CATEGORY, coverPath: null, generated: true })) });
  return out;
}

/** The audio file of a title; a cover or a lyrics file of the same name doesn't count. */
export function audioFileOf(files: readonly string[], title: string): string | undefined {
  return files.find((f) => AUDIO.test(f) && stem(f).split("/").pop() === title);
}

export function noiseKind(track: Pick<LibraryTrack, "title" | "generated">): NoiseKind | null {
  return track.generated ? (NOISE_TRACKS.find((n) => n.title === track.title)?.kind ?? null) : null;
}

/** The next track within the same type (wraps around, so a type loops); null if the track is gone. */
export function nextTrack(library: readonly LibraryCategory[], current: Pick<LibraryTrack, "title" | "category">): LibraryTrack | null {
  const tracks = library.find((c) => c.id === current.category)?.tracks ?? [];
  if (!tracks.length) return null;
  const i = tracks.findIndex((t) => t.title === current.title);
  return tracks[(i + 1) % tracks.length];
}

/** The remembered track if it still exists, else brown noise (works with an empty music folder). */
export function resolveChoice(library: readonly LibraryCategory[], choice: { title: string; category: string } | null): LibraryTrack {
  const found = choice && library.find((c) => c.id === choice.category)?.tracks.find((t) => t.title === choice.title);
  return found ?? library.flatMap((c) => c.tracks).find((t) => t.generated && t.title === "Brown Noise") ?? library[0].tracks[0];
}

/** Analyser bytes → bar heights (min..max px): bars walk through the bins on a log scale, so bass doesn't take them all. */
export function barHeights(bins: Uint8Array, bars: number, min: number, max: number): number[] {
  const out: number[] = [];
  const usable = Math.max(1, Math.floor(bins.length * 0.75));
  for (let i = 0; i < bars; i++) {
    const a = Math.floor(usable ** (i / bars)) - 1;
    const b = Math.max(a + 1, Math.floor(usable ** ((i + 1) / bars)) - 1);
    let peak = 0;
    for (let j = a; j < b; j++) peak = Math.max(peak, bins[j] ?? 0);
    out.push(min + (peak / 255) * (max - min));
  }
  return out;
}
