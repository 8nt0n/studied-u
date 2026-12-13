import { describe, expect, it } from "vitest";
import { decodeBase64, parseSpeech } from "./wav";

function wav(samples: readonly number[], o: { rate?: number; channels?: number; extra?: boolean } = {}): Uint8Array {
  const extra = o.extra ? 10 : 0;
  const out = new DataView(new ArrayBuffer(44 + extra + samples.length * 2));
  const put = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  put(0, "RIFF");
  put(8, "WAVE");
  put(12, "fmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, o.channels ?? 1, true);
  out.setUint32(24, o.rate ?? 24000, true);
  out.setUint16(34, 16, true);
  let at = 36;
  if (extra) {
    put(at, "LIST");
    out.setUint32(at + 4, 2, true);
    at += extra;
  }
  put(at, "data");
  out.setUint32(at + 4, samples.length * 2, true);
  samples.forEach((v, i) => out.setInt16(at + 8 + i * 2, v, true));
  return new Uint8Array(out.buffer);
}

describe("parseSpeech", () => {
  it("reads a WAV, also with a chunk before the samples", () => {
    expect(parseSpeech(wav([1, -2, 300]), "audio/wav")).toEqual({ samples: Int16Array.of(1, -2, 300), rate: 24000 });
    expect(parseSpeech(wav([5], { extra: true, rate: 16000 }), "audio/wav")).toEqual({ samples: Int16Array.of(5), rate: 16000 });
  });

  it("reads raw PCM with its rate in the mime type", () => {
    expect(parseSpeech(Uint8Array.of(1, 0, 255, 255), "audio/L16;codec=pcm;rate=16000")).toEqual({ samples: Int16Array.of(1, -1), rate: 16000 });
  });

  it("refuses what it can't read", () => {
    expect(parseSpeech(wav([1], { channels: 2 }), "audio/wav")).toBeNull();
    expect(parseSpeech(Uint8Array.of(1, 2, 3, 4), "audio/mpeg")).toBeNull();
  });
});

describe("decodeBase64", () => {
  it("gives the bytes back", () => {
    expect([...decodeBase64(btoa("\x00\x7f\xff"))]).toEqual([0, 127, 255]);
  });
});
