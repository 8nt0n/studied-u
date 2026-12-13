// Subtitle timing. Gemini speech comes without word timestamps, so they are estimated from the audio: the pauses are
// matched to the ends of sentences and turns, and between two such anchors the words share the speaking time by length.
// That keeps the green word within a word or two of the voice, and every sentence starts on time.

import { spokenWords } from "./words";

const FRAME_MS = 20;
/** Measured on Gemini speech (01.11.2026): turn and sentence ends fall silent to under 4 % of the loudest frame for 140 ms and more. */
const VOICED_SHARE = 0.04;
const MIN_PAUSE_FRAMES = 7;
/** Anything shorter is a click or a breath before a turn, not a word. */
const MIN_VOICED_FRAMES = 3;
/** What leaving a boundary without a pause costs, as ms of misplacement. */
const MISS_COST = { turn: 1400, sentence: 900, comma: 150 } as const;
/** Cost per ms of a pause left without a boundary: long ones rarely sit inside a sentence. */
const UNUSED_PAUSE_COST = 0.6;
/** How long a turn's last word is assumed to last, so the mouth closes in the pause after it. */
const LAST_WORD_BASE_MS = 150;
const LAST_WORD_LETTER_MS = 80;
const SENTENCE_END = /[.?!…:;]["'»«“”)]*$/;

type Boundary = keyof typeof MISS_COST;

interface Speech {
  /** Indices of the frames with speech in order, pauses cut out. Position in this list = "speaking time". */
  frames: number[];
  /** `at` = speaking time before the pause. */
  pauses: { at: number; ms: number }[];
}

function analyse(samples: Int16Array, rate: number): Speech {
  const size = Math.max(1, Math.round((rate * FRAME_MS) / 1000));
  const count = Math.floor(samples.length / size);
  const rms = new Array<number>(count);
  let peak = 0;
  for (let f = 0; f < count; f++) {
    let sum = 0;
    for (let i = f * size; i < (f + 1) * size; i++) sum += samples[i]! * samples[i]!;
    rms[f] = Math.sqrt(sum / size);
    peak = Math.max(peak, rms[f]!);
  }
  const voiced = rms.map((v) => peak > 0 && v >= peak * VOICED_SHARE);
  for (let f = 0; f < count; ) {
    let end = f;
    while (end < count && voiced[end] === voiced[f]) end++;
    if (voiced[f] && end - f < MIN_VOICED_FRAMES) voiced.fill(false, f, end);
    f = end;
  }
  const first = voiced.indexOf(true);
  if (first < 0) return { frames: rms.map((_, i) => i), pauses: [] };
  const last = voiced.lastIndexOf(true);
  const out: Speech = { frames: [], pauses: [] };
  for (let f = first; f <= last; ) {
    if (voiced[f]) {
      out.frames.push(f++);
      continue;
    }
    let end = f;
    while (!voiced[end]) end++;
    if (end - f >= MIN_PAUSE_FRAMES) out.pauses.push({ at: out.frames.length * FRAME_MS, ms: (end - f) * FRAME_MS });
    else for (let k = f; k < end; k++) out.frames.push(k);
    f = end;
  }
  return out;
}

function boundaryAfter(word: string, turnEnd: boolean): Boundary | null {
  if (turnEnd) return "turn";
  if (SENTENCE_END.test(word)) return "sentence";
  return /[,–—]$/.test(word) ? "comma" : null;
}

/** Which pause (index) belongs to which boundary, in order; a boundary may stay without one and the other way round. */
function matchPauses(wanted: readonly { at: number; kind: Boundary }[], pauses: Speech["pauses"]): (number | null)[] {
  const B = wanted.length;
  const P = pauses.length;
  const cost = Array.from({ length: B + 1 }, () => new Array<number>(P + 1).fill(Infinity));
  const from = Array.from({ length: B + 1 }, () => new Array<"b" | "p" | "m">(P + 1).fill("m"));
  cost[0]![0] = 0;
  const relax = (b: number, p: number, c: number, how: "b" | "p" | "m"): void => {
    if (c < cost[b]![p]!) {
      cost[b]![p] = c;
      from[b]![p] = how;
    }
  };
  for (let b = 0; b <= B; b++) {
    for (let p = 0; p <= P; p++) {
      const c = cost[b]![p]!;
      if (b < B) relax(b + 1, p, c + MISS_COST[wanted[b]!.kind], "b");
      if (p < P) relax(b, p + 1, c + pauses[p]!.ms * UNUSED_PAUSE_COST, "p");
      if (b < B && p < P) relax(b + 1, p + 1, c + Math.abs(wanted[b]!.at - pauses[p]!.at), "m");
    }
  }
  const out = new Array<number | null>(B).fill(null);
  for (let b = B, p = P; b > 0 || p > 0; ) {
    const how = from[b]![p]!;
    if (how === "m") out[--b] = --p;
    else if (how === "b") b--;
    else p--;
  }
  return out;
}

/** Start of every word in ms, per turn. */
export function alignWords(samples: Int16Array, rate: number, turns: readonly string[]): number[][] {
  const perTurn = turns.map(spokenWords);
  const words = perTurn.flatMap((list, t) => list.map((w, i) => ({ turn: t, weight: w.replace(/[^\p{L}\p{N}]/gu, "").length + 1, ends: boundaryAfter(w, i === list.length - 1) })));
  const before = [0];
  for (const w of words) before.push(before[before.length - 1]! + w.weight);
  const speech = analyse(samples, rate);
  const total = speech.frames.length * FRAME_MS;
  const toMs = (at: number): number => (speech.frames[Math.min(speech.frames.length - 1, Math.floor(at / FRAME_MS))] ?? 0) * FRAME_MS;
  const sum = before[words.length] || 1;

  const wanted = words.flatMap((w, i) => (w.ends && i < words.length - 1 ? [{ word: i + 1, kind: w.ends, at: (before[i + 1]! / sum) * total }] : []));
  const matches = matchPauses(wanted, speech.pauses);
  const anchors = [{ word: 0, at: 0 }, ...wanted.flatMap((b, i) => (matches[i] === null ? [] : [{ word: b.word, at: speech.pauses[matches[i]!]!.at }])), { word: words.length, at: total }];

  const starts = new Array<number>(words.length).fill(0);
  for (let a = 0; a + 1 < anchors.length; a++) {
    const from = anchors[a]!;
    const to = anchors[a + 1]!;
    const span = before[to.word]! - before[from.word]!;
    for (let i = from.word; i < to.word; i++) starts[i] = toMs(from.at + ((to.at - from.at) * (before[i]! - before[from.word]!)) / span);
  }
  const out: number[][] = perTurn.map(() => []);
  words.forEach((w, i) => out[w.turn]!.push(starts[i]!));
  return out;
}

/** The word being spoken at `ms`: the last one that has started. word -1 = before the first word. */
export function wordAt(timing: readonly (readonly number[])[], ms: number): { turn: number; word: number } {
  let turn = 0;
  for (let t = 0; t < timing.length; t++) if ((timing[t]![0] ?? Infinity) <= ms) turn = t;
  const starts = timing[turn] ?? [];
  let word = -1;
  for (let i = 0; i < starts.length && starts[i]! <= ms; i++) word = i;
  return { turn, word };
}

/** Who is speaking at `ms`: null in the pauses before the first word and after a turn's last word. */
export function speakerAt(p: { turns: readonly { speaker: 0 | 1; text: string }[]; timing: readonly (readonly number[])[] }, ms: number): 0 | 1 | null {
  const { turn, word } = wordAt(p.timing, ms);
  const t = p.turns[turn];
  if (!t || word < 0) return null;
  const words = spokenWords(t.text);
  const isLast = word === words.length - 1;
  return isLast && ms - p.timing[turn]![word]! > LAST_WORD_BASE_MS + words[word]!.length * LAST_WORD_LETTER_MS ? null : t.speaker;
}

/** A turn cut into subtitle lines of a few words: [start, end) word indices. Sentence ends always break, commas once a line has some length. */
export function subtitleChunks(words: readonly string[], max = 9): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  words.forEach((w, i) => {
    const n = i + 1 - start;
    if (SENTENCE_END.test(w) || (n >= 4 && /[,–—]$/.test(w)) || n >= max || i === words.length - 1) {
      out.push([start, i + 1]);
      start = i + 1;
    }
  });
  return out;
}
