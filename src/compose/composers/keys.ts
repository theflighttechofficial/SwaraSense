// Keys player (FEATURES.md F6.3). Complexity: block chords, then broken chords, then arpeggios, then syncopated
// comping with raga 7ths and 9ths. Intensity: velocity, how many onsets play, and an octave lift in big sections.
// Voicings stay close and move as little as possible from chord to chord. The sustain pedal comes from the
// instrument (Studio pianos and electric pianos have an automatic pedal).
import type { Rng } from '../../generate/rng';
import { getRaga } from '../../theory/ragas';
import type { MusicalContext, Range } from '../context';
import type { PartNote, PlayerParams, TrackPart } from '../part';
import { clamp01, clip, drawOf, effOf, grid, pc, spansOf, strengthAt, tonesOf, velOf } from './common';

export const KEYS_STYLES = [
  { id: 'player', label: 'Keys player (complexity sets the style)' },
  { id: 'pad', label: 'Held pad chords' },
] as const;

/** Keys range in semitones from Sa. */
export const KEYS_RANGE: Range = { lo: -10, hi: 19 };

/**
 * Close voicing of pitch classes inside a window, chosen to move least from the previous voicing (sum of distances
 * between voices). `lift` moves the window up (octave lift at high intensity).
 */
export function voiceLead(pcs: number[], prev: number[] | null, lo: number, hi: number): number[] {
  const base = [...pcs].map((x) => pc(x)).sort((a, b) => a - b);
  let best: number[] | null = null, bestCost = Infinity;
  for (let inv = 0; inv < base.length; inv++) {
    const shape = base.map((p, i) => (i < inv ? p + 12 : p)).sort((a, b) => a - b);
    for (let shift = -24; shift <= 24; shift += 12) {
      const v = shape.map((p) => p + shift);
      if (v[0] < lo || v[v.length - 1] > hi) continue;
      const centre = (lo + hi) / 2;
      const cost = prev ? v.reduce((a, p, i) => a + Math.abs(p - prev[Math.min(i, prev.length - 1)]), 0) : Math.abs((v[0] + v[v.length - 1]) / 2 - centre);
      if (cost < bestCost - 1e-9) { bestCost = cost; best = v; }
    }
  }
  return best ?? base.map((p) => lo + ((p - lo) % 12 + 12) % 12).sort((a, b) => a - b);
}

/** Raga 7th or 9th over a root, when the raga has one (for comping colour). */
function colour(raga: number[], root: number, tones: number[]): number[] {
  const out = [...tones];
  for (const iv of [10, 11, 2]) {
    const x = pc(root + iv);
    if (raga.includes(x) && !out.includes(x)) { out.push(x); if (out.length >= 4) break; }
  }
  return out;
}

export function composeKeys(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const draw = drawOf(params);
  const rr = rng.fork(1), pr = rng.fork(2);
  const cx = clamp01(params.complexity);
  const pad = params.style === 'pad';
  const tier = pad ? 0 : cx < 0.25 ? 0 : cx < 0.5 ? 1 : cx < 0.75 ? 2 : 3;
  const nadai = ctx.tala.nadai;
  const raga = getRaga(ctx.raga).notes;
  const out: PartNote[] = [];
  let prevV: number[] | null = null;
  for (const s of spansOf(ctx, params)) {
    const e = effOf(params, s.section);
    const lift = e > 0.8 ? 5 : 0;
    const lo = -7 + lift, hi = 9 + lift;
    const pcs = tier === 3 ? colour(raga, s.chord.root, tonesOf(s.chord)) : tonesOf(s.chord);
    const v: number[] = voiceLead(pcs, prevV, lo, hi);
    prevV = v;
    const end = s.t + s.d;
    if (tier === 0) {
      // block chords: struck at each chord, again on strong counts as intensity rises
      for (const t of grid(s.t, end, 1)) {
        const u = draw(rr);
        const st = strengthAt(ctx, t);
        const first = Math.abs(t - s.t) < 1e-6;
        if (!first && (pad || !(st >= 0.55 && u < clamp01(e * 1.3 - 0.35 + 0.3 * st)))) continue;
        const nextT = pad ? end : Math.min(end, ...grid(t + 1, end, 1).filter((x) => strengthAt(ctx, x) >= 0.55).slice(0, 1), end);
        for (const p of v) out.push({ t, d: Math.max(0.25, nextT - t - 0.02), p, v: velOf(e, st, 0.3, 0.4) });
      }
    } else if (tier === 1) {
      // broken: the lowest tone on the beat, the rest of the chord on the half beat
      const step = nadai === 4 ? 0.5 : 1 / nadai;
      for (const t of grid(s.t, end, 1)) {
        const u = draw(rr);
        const st = strengthAt(ctx, t);
        const first = Math.abs(t - s.t) < 1e-6;
        if (!first && u >= clamp01(e * 1.2 + st * 0.5 - 0.2)) continue;
        out.push({ t, d: Math.min(1, end - t), p: v[0], v: velOf(e, st, 0.32, 0.4) });
        if (t + step < end - 1e-6) for (const p of v.slice(1)) out.push({ t: t + step, d: Math.min(1 - step, end - t - step), p, v: velOf(e, 0.2, 0.28, 0.4) });
      }
    } else if (tier === 2) {
      // arpeggio up and down the voicing and its octave
      const seq = [...v, ...v.slice(1).map((p) => p + 12).filter((p) => p <= KEYS_RANGE.hi)];
      const path = [...seq, ...seq.slice(1, -1).reverse()];
      const sub = nadai === 4 ? 2 : nadai;
      let k = 0;
      for (const t of grid(s.t, end, sub)) {
        const u = draw(rr);
        const st = strengthAt(ctx, t);
        const first = Math.abs(t - s.t) < 1e-6;
        const p = path[k++ % path.length];
        if (!first && u >= clamp01(e * 1.5 + st - 0.25)) continue;
        out.push({ t, d: Math.min(2 / sub, end - t), p, v: velOf(e, st, 0.28, 0.45) });
      }
    } else {
      // comping: short syncopated stabs with colour tones; the chord change is always played
      const sub = nadai === 4 ? 2 : nadai;
      for (const t of grid(s.t, end, sub)) {
        const u = draw(rr);
        const st = strengthAt(ctx, t);
        const first = Math.abs(t - s.t) < 1e-6;
        const off = st < 0.4;
        const pChoose = clamp01(e * 0.9 + (off ? 0.25 : 0.05) - 0.25);
        if (!first && u >= pChoose) continue;
        const len = draw(pr) < 0.5 ? 0.5 : 1;
        for (const p of v) out.push({ t, d: Math.min(len, end - t), p, v: velOf(e, off ? 0.7 : st, 0.3, 0.45), ...(len < 1 ? { a: 'stacc' } : {}) });
      }
    }
  }
  return { composer: 'keys', style: pad ? 'pad' : 'player', notes: clip(out, ctx.length), hits: [], fills: [] };
}
