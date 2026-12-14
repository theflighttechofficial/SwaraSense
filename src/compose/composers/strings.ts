// String section (FEATURES.md F6.3). Complexity: held chords (cellos on the bass, violins above), then divisi with a
// moving inner voice that leans on a raga neighbour and resolves, then a short-bow 8th-note ostinato, then tremolo
// in the big sections. Intensity: velocity, how often the ostinato plays and a higher top voice. Each section
// swells: velocity rises chord by chord to its end.
import type { Rng } from '../../generate/rng';
import { getRaga } from '../../theory/ragas';
import type { MusicalContext, Range } from '../context';
import type { PartNote, PlayerParams, TrackPart } from '../part';
import { voiceLead } from './keys';
import { clamp01, clip, drawOf, effOf, fitPc, grid, pc, spansOf, strengthAt, tonesOf, velOf } from './common';

export const STRINGS_STYLES = [
  { id: 'section', label: 'String section (complexity sets the style)' },
  { id: 'swell', label: 'Long swells' },
] as const;

/** String section range in semitones from Sa (cello C2 up to violin high E with Sa on C#4). */
export const STRINGS_RANGE: Range = { lo: -24, hi: 22 };

export function composeStrings(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const draw = drawOf(params);
  const rr = rng.fork(1), pr = rng.fork(2);
  const cx = clamp01(params.complexity);
  const swell = params.style === 'swell';
  const tier = swell ? 0 : cx < 0.25 ? 0 : cx < 0.5 ? 1 : cx < 0.75 ? 2 : 3;
  const raga = getRaga(ctx.raga).notes;
  const nadai = ctx.tala.nadai;
  const out: PartNote[] = [];
  let prevV: number[] | null = null;
  const spans = spansOf(ctx, params);
  for (const s of spans) {
    const e = effOf(params, s.section);
    const end = s.t + s.d;
    const tones = tonesOf(s.chord);
    const top = e > 0.75 ? 4 : 0;
    const upper = voiceLead(tones, prevV, -2 + top, 14 + top);
    prevV = upper;
    const cello = fitPc(tones[0], { lo: -24, hi: -13 });
    // swell: position of this chord inside its section, 0 at the start to 1 at the end
    const sec = s.section;
    const pos = clamp01((s.t - sec.start) / Math.max(1, sec.end - sec.start));
    const sv = (x: number) => Math.min(1, x * (0.75 + 0.35 * pos));
    if (tier <= 1 || (tier === 3 && e <= 0.7)) {
      // held chords; a new bow on the strong counts as intensity rises (more re-bowing = a denser part)
      const bows = [s.t];
      for (const t of grid(s.t + 1, end, 1)) {
        const u = draw(rr);
        if (strengthAt(ctx, t) >= 0.4 && u < clamp01((e - 0.3) * 1.5)) bows.push(t);
      }
      bows.forEach((t, k) => {
        const d = (bows[k + 1] ?? end) - t;
        out.push({ t, d, p: cello, v: sv(velOf(e, 1, 0.3, 0.4)) });
        for (const p of upper) out.push({ t, d, p, v: sv(velOf(e, 0.75, 0.28, 0.4)) });
      });
      if (tier >= 1 && s.d >= 2 && bows.length === 1) {
        // divisi: the middle voice leans on the raga note above it for half the chord, then resolves
        const mid = upper[Math.floor(upper.length / 2)];
        let lean = mid + 1;
        while (!raga.includes(pc(lean)) && lean < mid + 4) lean++;
        if (raga.includes(pc(lean)) && !tones.includes(pc(lean)) && draw(pr) < 0.6) {
          const k = out.findIndex((n) => n.t === s.t && n.p === mid);
          if (k >= 0) {
            const half = Math.round(s.d) / 2;
            const held = out[k];
            out.splice(k, 1, { ...held, p: lean, d: half }, { ...held, t: s.t + half, d: s.d - half });
          }
        }
      }
    } else if (tier === 2) {
      out.push({ t: s.t, d: s.d, p: cello, v: sv(velOf(e, 1, 0.3, 0.4)) });
      const sub = nadai === 4 ? 2 : nadai;
      for (const t of grid(s.t, end, sub)) {
        const u = draw(rr);
        const st = strengthAt(ctx, t);
        const first = Math.abs(t - s.t) < 1e-6;
        if (!first && u >= clamp01(e * 1.4 + st * 0.6 - 0.3)) continue;
        for (const p of upper.slice(-2)) out.push({ t, d: Math.min(0.9 / sub, end - t), p, v: sv(velOf(e, st, 0.28, 0.45)), a: 'stacc' });
      }
    } else {
      // tremolo in the big sections
      out.push({ t: s.t, d: s.d, p: cello, v: sv(velOf(e, 1, 0.35, 0.4)), a: 'trem' });
      for (const p of upper) out.push({ t: s.t, d: s.d, p, v: sv(velOf(e, 0.75, 0.3, 0.45)), a: 'trem' });
    }
  }
  return { composer: 'strings', style: swell ? 'swell' : 'section', notes: clip(out, ctx.length), hits: [], fills: [] };
}
