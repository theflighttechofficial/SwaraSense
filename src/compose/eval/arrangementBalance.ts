// arrangementBalance (FEATURES.md F6.5): does a part leave room for the others? Register clashes with the other
// parts (notes a tone or less apart sounding together; low notes packed closer than a 5th, which sounds muddy), and
// whether the part gets busier where the song's energy rises.
import type { NoteEv } from '../../generate/types';
import type { MusicalContext } from '../context';
import type { TrackPart } from '../part';
import { blend, EPS, pct, sortNotes, type Score } from './util';

/** Time (beats) two note lists clash: close notes sounding together, or low notes packed tight. */
export function clashTime(a: readonly NoteEv[], b: readonly NoteEv[]): number {
  const A = sortNotes(a), B = sortNotes(b);
  const maxD = B.reduce((x, m) => Math.max(x, m.d), 0);
  let j0 = 0, total = 0;
  for (const n of A) {
    const end = n.t + n.d;
    // B is in start order: notes that start more than its longest note before n can never overlap n
    while (j0 < B.length && B[j0].t + maxD <= n.t) j0++;
    for (let j = j0; j < B.length && B[j].t < end - EPS; j++) {
      const m = B[j];
      const ov = Math.min(end, m.t + m.d) - Math.max(n.t, m.t);
      if (ov <= EPS) continue;
      const d = Math.abs(n.p - m.p);
      const close = d === 1 || d === 2;
      const mud = n.p < -12 && m.p < -12 && d > 0 && d < 7 && d !== 12;
      if (close || mud) total += ov;
    }
  }
  return total;
}

function pearson(x: number[], y: number[]): number | null {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx < EPS || syy < EPS ? null : sxy / Math.sqrt(sxx * syy);
}

export function arrangementBalance(part: Pick<TrackPart, 'notes' | 'hits'>, ctx: Pick<MusicalContext, 'sections'>, others: readonly Pick<TrackPart, 'notes' | 'hits'>[] = []): Score {
  const reasons: string[] = [];
  const own = part.notes.length + part.hits.length;
  if (!own) return { score: 0, reasons: ['Nothing to judge.'] };

  // register clashes with the other parts
  let mask: number | null = null;
  const pitched = others.filter((o) => o.notes.length);
  if (part.notes.length && pitched.length) {
    const dur = part.notes.reduce((a, n) => a + n.d, 0) || 1;
    const clash = pitched.reduce((a, o) => a + clashTime(part.notes, o.notes), 0) / dur;
    mask = Math.max(0, 1 - 2 * clash);
    reasons.push(clash < 0.05 ? 'Keeps clear of the other parts\' notes.' : `Rubs against other parts' notes for ${pct(Math.min(1, clash))} of its length.`);
  }

  // density against the energy curve: busier where the song is bigger
  let shape: number | null = null;
  if (ctx.sections.length >= 2) {
    const dens = ctx.sections.map((s) => {
      const len = Math.max(EPS, s.end - s.start);
      const count = (xs: readonly { t: number }[]) => xs.filter((x) => x.t >= s.start - EPS && x.t < s.end - EPS).length;
      return (count(part.notes) + count(part.hits)) / len;
    });
    const r = pearson(dens, ctx.sections.map((s) => s.energy));
    shape = r === null ? 0.75 : 0.5 + 0.5 * r;
    if (r !== null && r >= 0.5) reasons.push('Gets busier where the song gets bigger.');
    else if (r !== null && r < 0) reasons.push('Is busiest where the song is quietest.');
  }
  if (mask === null && shape === null) return { score: 0.75, reasons: ['No other parts or sections to compare with.'] };
  return { score: blend([[mask, 0.6], [shape, 0.4]]), reasons };
}
