import { describe, expect, it } from "vitest";
import { alignWords, subtitleChunks, wordAt } from "./timing";

const RATE = 8000;

/** Sine bursts and silence: positive seconds = sound, negative = silence. */
function pcm(parts: readonly number[]): Int16Array {
  const out: number[] = [];
  for (const p of parts) {
    const n = Math.round(Math.abs(p) * RATE);
    for (let i = 0; i < n; i++) out.push(p > 0 ? Math.round(Math.sin(i / 5) * 12000) : 0);
  }
  return Int16Array.from(out);
}

describe("alignWords", () => {
  it("starts every turn at the end of its pause", () => {
    const t = alignWords(pcm([-0.1, 1, -0.5, 1.5, -0.1]), RATE, ["Eins zwei drei.", "Vier fünf sechs sieben."]);
    expect(t.map((x) => x.length)).toEqual([3, 4]);
    expect(t[0]![0]).toBe(100);
    expect(t[1]![0]).toBe(1600);
  });

  it("shares the time between two anchors by word length", () => {
    expect(alignWords(pcm([1.2]), RATE, ["aa aa aaaaaaaa"])).toEqual([[0, 240, 480]]);
  });

  it("puts no word inside a pause in the middle of a sentence", () => {
    const t = alignWords(pcm([0.6, -0.4, 0.6]), RATE, ["eins zwei drei vier fünf sechs"]);
    for (const ms of t[0]!) expect(ms < 600 || ms >= 1000).toBe(true);
  });

  it("doesn't take a breath in a pause for the next word", () => {
    const t = alignWords(pcm([1, -0.3, 0.02, -0.4, 1]), RATE, ["Eins zwei drei.", "Vier fünf sechs."]);
    expect(t[1]![0]).toBe(1720);
  });

  it("matches a sentence end to the right pause when another sits close by", () => {
    const t = alignWords(pcm([0.5, -0.2, 0.5, -0.6, 1]), RATE, ["eins zwei, drei vier.", "fünf sechs sieben acht."]);
    expect(t[1]![0]).toBe(1800);
  });

  it("still gives every word a time for silent audio", () => {
    const t = alignWords(pcm([-1]), RATE, ["eins zwei", "drei"]);
    expect(t.flat()).toHaveLength(3);
    expect(t.flat().every((ms, i, all) => i === 0 || ms >= all[i - 1]!)).toBe(true);
  });
});

describe("wordAt", () => {
  const timing = [
    [100, 300],
    [800, 900],
  ];

  it("finds the word that has started", () => {
    expect(wordAt(timing, 50)).toEqual({ turn: 0, word: -1 });
    expect(wordAt(timing, 100)).toEqual({ turn: 0, word: 0 });
    expect(wordAt(timing, 700)).toEqual({ turn: 0, word: 1 });
    expect(wordAt(timing, 950)).toEqual({ turn: 1, word: 1 });
  });
});

describe("subtitleChunks", () => {
  it("breaks at sentence ends, at commas once a line has some length, and at the maximum", () => {
    expect(subtitleChunks("Ja, genau. Das geht, wenn es gut läuft, sonst nicht.".split(" "))).toEqual([
      [0, 2],
      [2, 8],
      [8, 10],
    ]);
    expect(subtitleChunks("a b c d e f".split(" "), 4)).toEqual([
      [0, 4],
      [4, 6],
    ]);
  });
});
