// Deterministic noise for the audio engines. Noise buffers, reverb impulses and noise start offsets come from fixed
// seeds instead of Math.random, so an offline render gives the same samples every time (exports are reproducible and
// the mixer checks can compare renders to within 0.1 dB). The sound is the same kind of noise as before.

/** Mulberry32: a small 32-bit generator; returns numbers in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number in [0, 1) drawn from a time in seconds: where a looping noise buffer starts for a sound at that time. */
export function timeHash(t: number): number {
  const x = Math.sin(t * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}
