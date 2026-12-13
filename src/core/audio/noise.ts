// Generated noise (plan §8.5): white, pink and brown. Pure sample math; the Web Audio part is src/ui/music/engine.ts.

export type NoiseKind = "white" | "pink" | "brown";

/** Brown (red) noise: integrated white noise, leaky so it stays bounded. `random` is injectable for tests. */
export function fillBrownNoise(out: Float32Array, random: () => number = Math.random, gain = 0.5): Float32Array {
  let last = 0;
  for (let i = 0; i < out.length; i++) {
    const white = random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    out[i] = Math.max(-1, Math.min(1, last * 3.5 * gain));
  }
  return out;
}

export function fillWhiteNoise(out: Float32Array, random: () => number = Math.random, gain = 0.25): Float32Array {
  for (let i = 0; i < out.length; i++) out[i] = (random() * 2 - 1) * gain;
  return out;
}

/** Pink noise (Paul Kellet's economy filter: three first-order stages over white noise). */
export function fillPinkNoise(out: Float32Array, random: () => number = Math.random, gain = 0.4): Float32Array {
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < out.length; i++) {
    const white = random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    out[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.1848) * 0.25 * gain));
  }
  return out;
}

const FILL: Record<NoiseKind, (out: Float32Array, random?: () => number) => Float32Array> = { white: fillWhiteNoise, pink: fillPinkNoise, brown: fillBrownNoise };

/**
 * A buffer that loops without a click: `fade` extra samples are generated and blended into the start, so the end runs
 * straight into the beginning.
 */
export function loopableNoise(kind: NoiseKind, length: number, fade: number, random: () => number = Math.random): Float32Array {
  const raw = FILL[kind](new Float32Array(length + fade), random);
  const out = raw.slice(0, length);
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    out[i] = raw[i]! * t + raw[length + i]! * (1 - t);
  }
  return out;
}
