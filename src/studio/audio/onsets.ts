// Transients of an audio clip (3.0, Phase 9, FEATURES.md F9.3), and what is built from them: warp markers that
// quantise audio to a grid or a nadai, and slices for a sampler. Pure: no DOM, no audio.
import { FFT, hann } from '../../analysis/fft';
import type { SampleZone } from '../model';
import { beatOfSource, cleanMarkers, type AudioFlex, type WarpMarker } from './warp';

const N = 1024;
const HOP = 256;

/** Spectral flux: the summed rise of log-magnitude across all bins from one frame to the next, `HOP` samples apart. */
export function spectralFlux(x: Float32Array, sr: number): { flux: Float64Array; hopSec: number } {
  const frames = Math.max(0, Math.floor((x.length - N) / HOP) + 1);
  const fft = new FFT(N);
  const w = hann(N);
  const half = N / 2 + 1;
  const flux = new Float64Array(frames);
  let prev = new Float64Array(half);
  const a = new Float64Array(N), b = new Float64Array(N);
  const ma = new Float64Array(half), mb = new Float64Array(half);
  for (let f = 0; f < frames; f += 2) {
    for (let i = 0; i < N; i++) { a[i] = x[f * HOP + i] * w[i]; b[i] = f + 1 < frames ? x[(f + 1) * HOP + i] * w[i] : 0; }
    fft.magPair(a, f + 1 < frames ? b : null, ma, f + 1 < frames ? mb : null);
    for (const [k, m] of [[f, ma], [f + 1, mb]] as [number, Float64Array][]) {
      if (k >= frames) break;
      const cur = new Float64Array(half);
      let s = 0;
      for (let j = 1; j < half; j++) { cur[j] = Math.log1p(100 * m[j]); const d = cur[j] - prev[j]; if (d > 0) s += d; }
      flux[k] = k === 0 ? 0 : s;
      prev = cur;
    }
  }
  return { flux, hopSec: HOP / sr };
}

/**
 * Onset times in seconds. A peak of the flux above a moving median plus a tenth of the largest peak is a candidate;
 * its time is refined in the waveform to where the level first rises to half of the attack's peak, so it lands within
 * about a millisecond of the attack. `sensitivity` 0..1 sets how soft an attack may be against the loudest one:
 * from -6 dB at 0 to -60 dB at 1 (the flux alone cannot tell, since a soft hit after silence rises as much).
 */
export function detectOnsets(x: Float32Array, sr: number, sensitivity = 0.5, minGapSec = 0.05): number[] {
  const { flux, hopSec } = spectralFlux(x, sr);
  if (!flux.length) return [];
  const max = Math.max(...flux);
  if (max <= 0) return [];
  const delta = max * 0.1;
  const floorDb = -(6 + 54 * Math.max(0, Math.min(1, sensitivity)));
  const wMed = Math.max(1, Math.round(0.1 / hopSec));
  const cands: { t: number; level: number }[] = [];
  for (let i = 1; i < flux.length - 1; i++) {
    if (flux[i] < flux[i - 1] || flux[i] < flux[i + 1]) continue;
    const win: number[] = [];
    for (let k = Math.max(0, i - wMed); k <= Math.min(flux.length - 1, i + wMed); k++) win.push(flux[k]);
    win.sort((p, q) => p - q);
    if (flux[i] < win[win.length >> 1] + delta) continue;
    const c = refine(x, sr, (i * HOP + N / 2) / sr);
    if (cands.length && c.t - cands[cands.length - 1].t < minGapSec) continue;
    cands.push(c);
  }
  const loud = Math.max(1e-9, ...cands.map((c) => c.level));
  return cands.filter((c) => 20 * Math.log10(Math.max(1e-12, c.level) / loud) >= floorDb).map((c) => c.t);
}

/** The attack near `t`: 1 ms envelope over the window from 40 ms before to 25 ms after; first point at half its rise. */
function refine(x: Float32Array, sr: number, t: number): { t: number; level: number } {
  const w = Math.max(1, Math.round(0.001 * sr));
  const a = Math.max(0, Math.round((t - 0.04) * sr)), b = Math.min(x.length - w, Math.round((t + 0.025) * sr));
  const env: number[] = [];
  for (let i = a; i <= b; i += w) { let s = 0; for (let k = 0; k < w; k++) s += x[i + k] * x[i + k]; env.push(Math.sqrt(s / w)); }
  if (!env.length) return { t, level: 0 };
  let hi = 0;
  for (let k = 1; k < env.length; k++) if (env[k] > env[hi]) hi = k;
  let lo = 0;
  for (let k = 1; k <= hi; k++) if (env[k] < env[lo]) lo = k;
  const half = env[lo] + (env[hi] - env[lo]) / 2;
  for (let k = lo; k <= hi; k++) if (env[k] >= half) return { t: (a + k * w) / sr, level: env[hi] };
  return { t, level: env[hi] };
}

/**
 * Warp markers that move each onset toward the nearest grid point: `snap(beat)` gives the grid beat for a beat
 * counted from the region start, `strength` 0..1 how far to move. Markers already set elsewhere are kept.
 */
export function quantizeMarkers(f: AudioFlex, onsets: number[], snap: (beat: number) => number, strength = 1): WarpMarker[] {
  const st = Math.max(0, Math.min(1, strength));
  const fresh = cleanMarkers(onsets.map((s) => { const b = beatOfSource(f, s); return { s, b: b + (snap(b) - b) * st }; }));
  // an older marker that would run time backwards against the new ones gives way to them
  const fits = (m: WarpMarker) => fresh.every((q) => Math.abs(q.s - m.s) >= 0.03 && (q.s > m.s ? q.b > m.b : q.b < m.b));
  return cleanMarkers([...fresh, ...(f.warp ?? []).filter(fits)]);
}

/** Sampler zones for the slices between onsets of one sample: one key each from `firstKey`, playing at recorded pitch. */
export function sliceZones(sample: string, name: string, onsets: number[], duration: number, firstKey = 36): SampleZone[] {
  const on = onsets.filter((t) => t >= 0 && t < duration - 0.01).sort((a, b) => a - b);
  // the clip's start is a slice of its own only when the first attack is not right at it
  const cuts = (on.length && on[0] < 0.03 ? [0, ...on.slice(1)] : [0, ...on]).slice(0, 128 - firstKey);
  return cuts.map((s, i) => {
    const key = firstKey + i;
    return { sample, name: `${name} ${i + 1}`, root: key, lo: key, hi: key, vlo: 1, vhi: 127, start: s, end: i + 1 < cuts.length ? cuts[i + 1] : duration, track: false };
  });
}
