// Minimal 16-bit mono PCM WAV encoder and generators for generated sounds (spike 4, later: timer/toast sounds).

/** Encodes samples in [-1, 1] as a 16-bit mono PCM WAV file. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataBytes = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const ascii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(offset + i, s.charCodeAt(i));
  };
  ascii(0, "RIFF");
  v.setUint32(4, 36 + dataBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  v.setUint32(16, 16, true); // fmt chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); // byte rate
  v.setUint16(32, 2, true); // block align
  v.setUint16(34, 16, true); // bits per sample
  ascii(36, "data");
  v.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    v.setInt16(44 + i * 2, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true);
  }
  return new Uint8Array(buf);
}

/** A sine tone with 10 ms fade in/out (no clicks). */
export function sineTone(frequency: number, seconds: number, sampleRate: number, gain = 0.3): Float32Array {
  const n = Math.round(seconds * sampleRate);
  const fade = Math.min(Math.round(0.01 * sampleRate), Math.floor(n / 2));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / Math.max(1, fade), (n - 1 - i) / Math.max(1, fade));
    out[i] = gain * env * Math.sin((2 * Math.PI * frequency * i) / sampleRate);
  }
  return out;
}
