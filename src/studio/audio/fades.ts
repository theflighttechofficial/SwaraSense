// Fade shapes for audio region edges (3.0, Phase 9, FEATURES.md F9.3). Pure: the scheduler turns them into gain
// curves, the same way for live playback and the offline render.
import type { FadeShape } from '../model';

export const FADE_SHAPES: { id: FadeShape; name: string; hint: string }[] = [
  { id: 'linear', name: 'Linear', hint: 'A straight ramp' },
  { id: 'equal', name: 'Equal power', hint: 'Keeps the loudness even through a crossfade (half way = -3 dB)' },
  { id: 'exp', name: 'Exponential', hint: 'Slow at the quiet end, like a natural decay' },
  { id: 's', name: 'S-curve', hint: 'Gentle at both ends' },
];

/** Gain 0..1 of a fade-in at x 0..1 (a fade-out is the same curve read backwards). */
export function fadeGain(shape: FadeShape | undefined, x: number): number {
  const t = Math.max(0, Math.min(1, x));
  switch (shape) {
    case 'equal': return Math.sin((t * Math.PI) / 2);
    case 'exp': return t * t * t;
    case 's': return t * t * (3 - 2 * t);
    default: return t;
  }
}

/** `n` points of a fade from `from` to `to` (x 0..1 of the fade) times `gain`, for setValueCurveAtTime. */
export function fadeCurve(shape: FadeShape | undefined, up: boolean, gain: number, n = 64, from = 0, to = 1): Float32Array {
  const out = new Float32Array(Math.max(2, n));
  for (let i = 0; i < out.length; i++) {
    const x = from + ((to - from) * i) / (out.length - 1);
    out[i] = gain * fadeGain(shape, up ? x : 1 - x);
  }
  return out;
}
