// Guitar player (FEATURES.md F6.3). Writes chord shapes in rhythm; the Studio's strum engine plays them as down and
// up strokes (and re-voices them into fretboard shapes when the track's voicing option is on). Complexity: whole
// chords, then quarters, then an 8th-note strum pattern with lighter up-strokes, then 16ths with muted "chuck"
// strokes. "picking" plays the chord one string at a time (an arpeggio, a thumb bass on the strong counts).
import type { Rng } from '../../generate/rng';
import type { MusicalContext, Range } from '../context';
import type { PartNote, PlayerParams, TrackPart } from '../part';
import { clamp01, clip, drawOf, effOf, fitPc, grid, pc, spansOf, strengthAt, tonesOf, velOf } from './common';

export const GUITAR_STYLES = [
  { id: 'strum', label: 'Strumming (complexity sets the pattern)' },
  { id: 'picking', label: 'Finger-picking' },
] as const;

/** Guitar range in semitones from Sa (about E2 to E5 with Sa on C#4). */
export const GUITAR_RANGE: Range = { lo: -21, hi: 15 };

/** An open-position-like shape: root low, then fifth, octave, third, fifth above, inside the guitar range. */
export function guitarShape(pcs: number[]): number[] {
  const root = fitPc(pcs[0], { lo: -19, hi: -8 });
  const out = [root];
  const order = [...pcs.slice(1), pcs[0], ...pcs.slice(1)];
  let at = root;
  for (const x of order) {
    let p = at + 1;
    while (pc(p) !== pc(x)) p++;
    if (p > GUITAR_RANGE.hi - 3) break;
    out.push(p);
    at = p;
    if (out.length >= 6) break;
  }
  return out;
}

// 8th-note strum patterns per beat pair: D = down (full chord), U = up (top strings), . = rest
const PATTERN8 = ['D', '.', 'D', 'U', '.', 'U', 'D', 'U'];

export function composeGuitar(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const draw = drawOf(params);
  const rr = rng.fork(1), pr = rng.fork(2);
  const cx = clamp01(params.complexity);
  const tier = cx < 0.25 ? 0 : cx < 0.5 ? 1 : cx < 0.75 ? 2 : 3;
  const picking = params.style === 'picking';
  const nadai = ctx.tala.nadai;
  const out: PartNote[] = [];
  for (const s of spansOf(ctx, params)) {
    const e = effOf(params, s.section);
    const shape = guitarShape(tonesOf(s.chord));
    const end = s.t + s.d;
    if (picking) {
      const sub = nadai === 4 ? (tier >= 2 ? 4 : 2) : nadai;
      const upper = shape.slice(1);
      let k = 0;
      for (const t of grid(s.t, end, sub)) {
        const u = draw(rr);
        const st = strengthAt(ctx, t);
        const first = Math.abs(t - s.t) < 1e-6;
        // thumb on the strong counts, fingers cycle through the upper strings
        const thumb = st >= 0.55;
        const p = thumb ? (st >= 0.75 ? shape[0] : shape[Math.min(1, shape.length - 1)]) : upper[(k++ + (tier === 3 ? Math.floor(draw(pr) * 2) : 0)) % upper.length];
        if (!first && u >= clamp01(e * 1.3 + st * 0.6 - 0.2)) continue;
        out.push({ t, d: Math.min(thumb ? 1 : 2 / sub, end - t), p, v: velOf(e, st, 0.3, 0.45) });
      }
      continue;
    }
    const sub = tier === 3 ? (nadai === 4 ? 4 : nadai) : tier === 2 ? (nadai === 4 ? 2 : nadai) : 1;
    let k = 0;
    for (const t of grid(s.t, end, sub)) {
      const u = draw(rr);
      const st = strengthAt(ctx, t);
      const first = Math.abs(t - s.t) < 1e-6;
      const slot = k++;
      let kind: string;
      if (tier <= 1) kind = tier === 0 ? (st >= 0.75 ? 'D' : '.') : 'D';
      else if (tier === 2) kind = nadai === 4 ? PATTERN8[slot % 8] : st >= 0.4 ? 'D' : 'U';
      else kind = st >= 0.55 ? 'D' : st >= 0.4 ? (draw(pr) < 0.4 ? 'X' : 'U') : draw(pr) < 0.3 ? 'X' : 'U';
      if (first) kind = 'D';
      if (kind === '.') continue;
      if (!first && u >= clamp01(e * 1.4 + st * 0.5 - (kind === 'D' ? 0.1 : 0.35))) continue;
      const len = tier <= 1 ? Math.min(tier === 0 ? s.d : 1, end - t) : Math.min(2 / sub, end - t);
      const notes = kind === 'U' ? shape.slice(-3) : shape;
      const vel = velOf(e, st, 0.3, 0.45) * (kind === 'U' ? 0.8 : 1);
      for (const p of notes) out.push({ t, d: Math.max(0.1, kind === 'X' ? 0.1 : len - 0.02), p, v: kind === 'X' ? vel * 0.6 : vel, ...(kind === 'X' ? { a: 'mute' } : {}) });
    }
  }
  return { composer: 'guitar', style: picking ? 'picking' : 'strum', notes: clip(out, ctx.length), hits: [], fills: [] };
}
