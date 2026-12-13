// Gemini speech arrives as a complete WAV or as raw 16-bit PCM ("audio/L16;rate=24000"); both become samples here.

export interface Pcm {
  samples: Int16Array;
  rate: number;
}

export function decodeBase64(data: string): Uint8Array {
  const bin = atob(data);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function int16s(bytes: Uint8Array, start: number, end: number): Int16Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Int16Array(Math.floor((end - start) / 2));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(start + i * 2, true);
  return out;
}

const tag = (b: Uint8Array, at: number): string => String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!);

/** null = not 16-bit mono PCM. */
function parseWav(bytes: Uint8Array): Pcm | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let rate = 0;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = tag(bytes, at);
    const size = view.getUint32(at + 4, true);
    if (id === "fmt ") {
      if (view.getUint16(at + 8, true) !== 1 || view.getUint16(at + 10, true) !== 1 || view.getUint16(at + 22, true) !== 16) return null;
      rate = view.getUint32(at + 12, true);
    } else if (id === "data") {
      // Streamed WAVs leave the size at 0 or 0xFFFFFFFF.
      const end = size && at + 8 + size <= bytes.length ? at + 8 + size : bytes.length;
      return rate ? { samples: int16s(bytes, at + 8, end), rate } : null;
    }
    at += 8 + size + (size % 2);
  }
  return null;
}

/** null = a format this code can't read. */
export function parseSpeech(bytes: Uint8Array, mimeType: string): Pcm | null {
  if (bytes.length >= 12 && tag(bytes, 0) === "RIFF" && tag(bytes, 8) === "WAVE") return parseWav(bytes);
  const rate = /rate=(\d+)/.exec(mimeType)?.[1];
  return /^audio\/(l16|pcm)/i.test(mimeType) ? { samples: int16s(bytes, 0, bytes.length), rate: Number(rate ?? 24000) } : null;
}
