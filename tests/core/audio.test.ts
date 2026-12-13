import { describe, expect, it } from "vitest";
import { fillBrownNoise } from "../../src/core/audio/noise";
import { encodeWav, sineTone } from "../../src/core/audio/wav";

describe("encodeWav", () => {
  it("writes a 16-bit mono PCM header and clamps samples", () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 2]), 8000);
    const v = new DataView(wav.buffer);
    const ascii = (o: number) => String.fromCharCode(...wav.slice(o, o + 4));
    expect(wav.byteLength).toBe(44 + 8);
    expect([ascii(0), ascii(8), ascii(12), ascii(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(v.getUint32(4, true)).toBe(36 + 8);
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(8000);
    expect(v.getUint16(34, true)).toBe(16);
    expect([0, 1, 2, 3].map((i) => v.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32768, 32767]);
  });
});

describe("sineTone", () => {
  it("has the right length and fades in/out", () => {
    const s = sineTone(440, 0.5, 8000);
    expect(s.length).toBe(4000);
    expect(s[0]).toBe(0);
    expect(Math.abs(s[s.length - 1] ?? 1)).toBeLessThan(1e-9);
    expect(Math.max(...s)).toBeLessThanOrEqual(0.3 + 1e-6);
  });
});

describe("fillBrownNoise", () => {
  it("stays in [-1, 1] and is low-frequency (neighbours are close)", () => {
    const out = fillBrownNoise(new Float32Array(48000));
    let maxStep = 0;
    for (let i = 1; i < out.length; i++) maxStep = Math.max(maxStep, Math.abs((out[i] ?? 0) - (out[i - 1] ?? 0)));
    expect(Math.max(...out.map(Math.abs))).toBeLessThanOrEqual(1);
    expect(maxStep).toBeLessThan(0.1);
  });
});
