// The drum machine (Phase 8, FEATURES.md F8.3): patterns of lanes and steps that play on drum tracks. Pure: the
// compiler turns a pattern region into hits; the editor uses the generators here. Per-lane length (polymetric lanes),
// rate and swing; per-step velocity, probability (seeded, so a render repeats), flam and roll/ratchet; Euclidean
// lanes; a fill generator. Every lane starts again at each sama (the pattern's cycle), so polymetric lanes realign.
import { Rng } from '../generate/rng';
import { uid, type DrumLane, type DrumPattern, type DrumStep, type StudioHit } from './model';

/**
 * Euclidean rhythm E(k, n): k onsets spread as evenly as possible over n steps (Bjorklund's algorithm, as in
 * Toussaint's "The Euclidean algorithm generates traditional musical rhythms"); the first step is always an onset.
 * `rotate` turns the pattern to the right.
 */
export function euclid(k: number, n: number, rotate = 0): boolean[] {
  n = Math.max(0, Math.round(n));
  k = Math.max(0, Math.min(n, Math.round(k)));
  if (!n) return [];
  if (!k) return Array(n).fill(false);
  let a: number[][] = Array.from({ length: k }, () => [1]);
  let b: number[][] = Array.from({ length: n - k }, () => [0]);
  while (b.length > 1) {
    const m = Math.min(a.length, b.length);
    const joined = a.slice(0, m).map((x, i) => x.concat(b[i]));
    const rest = a.length > m ? a.slice(m) : b.slice(m);
    a = joined;
    b = rest;
  }
  const out = a.concat(b).flat().map((x) => x === 1);
  const r = ((Math.round(rotate) % n) + n) % n;
  return r ? [...out.slice(n - r), ...out.slice(0, n - r)] : out;
}

/** One sama (cycle) of a pattern in beats. */
export const patternBeats = (pt: Pick<DrumPattern, 'steps' | 'div'>) => pt.steps / pt.div;

/** 32-bit FNV-1a of a string, as 0..1 (the step's own seed for its probability draw). */
function unit(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0) / 4294967296;
}

/**
 * The hits a pattern plays over `length` beats of a region (beats from the region start). Each sama starts every lane
 * from its first step; inside a sama a shorter lane repeats on its own length (polymetre). Swing delays every second
 * step of the lane; a flam adds a softer grace hit just before; a roll plays `r` hits inside the step. A step with a
 * probability plays when its draw (seeded by the region, lane, sama and step) is under it.
 */
export function patternHits(pt: DrumPattern, length: number, seedKey: string): StudioHit[] {
  const out: StudioHit[] = [];
  const cycle = patternBeats(pt);
  if (cycle <= 0) return out;
  for (let s = 0, c0 = 0; c0 < length - 1e-9; s++, c0 = s * cycle) {
    const cEnd = Math.min(length, c0 + cycle);
    pt.lanes.forEach((lane, li) => {
      if (lane.mute || !lane.steps.length) return;
      const div = lane.div ?? pt.div;
      const len = Math.max(1, Math.min(lane.steps.length, lane.len ?? lane.steps.length));
      const sw = lane.swing ?? pt.swing;
      const stepB = 1 / div;
      for (let k = 0; ; k++) {
        const t0 = c0 + k * stepB;
        if (t0 >= cEnd - 1e-9) break;
        const st = lane.steps[k % len];
        if (!st || st.v <= 0) continue;
        if (st.p !== undefined && st.p < 1 && unit(`${seedKey}|${li}|${s}|${k}`) >= st.p) continue;
        const t = t0 + (k % 2 === 1 ? stepB * sw * 0.5 : 0);
        if (st.f && st.f > 0 && t - st.f >= 0) out.push({ t: t - st.f, s: lane.pad, v: Math.max(0.05, st.v * 0.45) });
        const r = Math.max(1, Math.min(8, Math.round(st.r ?? 1)));
        for (let j = 0; j < r; j++) {
          const tj = t + (j * stepB) / r;
          if (tj < cEnd - 1e-9) out.push({ t: tj, s: lane.pad, v: Math.max(0.05, Math.min(1, st.v * (r > 1 ? 0.7 + (0.3 * (j + 1)) / r : 1))) });
        }
      }
    });
  }
  return out.sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : 1));
}

/** A new pattern: one sama of `beats` beats at `div` steps per beat, a lane per pad, kick on the beat to start. */
export function newPattern(name: string, pads: string[], beats = 4, div = 4): DrumPattern {
  const steps = Math.max(1, Math.round(beats * div));
  return {
    id: uid('pat'), name, steps, div, swing: 0,
    lanes: pads.map((pad, i) => ({ pad, steps: Array.from({ length: steps }, (_, k) => (i === 0 && k % div === 0 ? { v: 0.9 } : null)) })),
  };
}

/** A lane's steps set from E(k, n) (velocity `v`); the lane keeps its pad and its other settings. */
export function euclidLane(lane: DrumLane, k: number, n: number, rotate = 0, v = 0.85): DrumLane {
  const on = euclid(k, n, rotate);
  return { ...lane, len: n, steps: on.map((x) => (x ? { v } : null)) };
}

/**
 * A fill over the last beat (or `beats`) of the pattern: the busiest non-kick lane (or a snare lane) plays a rising
 * run, with ratchets on the last steps, and the other lanes thin out. Seeded: the same seed gives the same fill.
 */
export function fillPattern(pt: DrumPattern, seed: number, beats = 1): DrumPattern {
  const rng = new Rng(seed >>> 0 || 1);
  const from = Math.max(0, pt.steps - Math.round(beats * pt.div));
  const lanes = pt.lanes.map((l) => ({ ...l, steps: [...l.steps] }));
  const count = (l: DrumLane) => l.steps.filter(Boolean).length;
  let main = lanes.findIndex((l) => /snare|tom|tha|dhi|na|clap/.test(l.pad));
  if (main < 0) main = lanes.map((l, i) => [count(l), i]).filter(([, i]) => !/kick|bass|sub/.test(lanes[i].pad)).sort((a, b) => b[0] - a[0])[0]?.[1] ?? 0;
  const lane = lanes[main];
  if (!lane) return pt;
  const n = pt.steps - from;
  for (let k = from; k < pt.steps; k++) {
    const x = (k - from + 1) / n;
    const step: DrumStep = { v: Math.round((0.45 + 0.5 * x) * 100) / 100 };
    if (k >= pt.steps - 2 && rng.chance(0.6)) step.r = rng.chance(0.5) ? 2 : 3;
    if (k > from && rng.chance(0.25)) step.v = Math.max(0.3, step.v - 0.2);
    lane.steps[k] = step;
  }
  // the other lanes (except the kick on the downbeat) rest under the fill
  lanes.forEach((l, i) => { if (i !== main && !/kick/.test(l.pad)) for (let k = from; k < pt.steps; k++) if (l.steps[k] && rng.chance(0.6)) l.steps[k] = null; });
  return { ...pt, id: uid('pat'), name: `${pt.name} fill`, lanes };
}
