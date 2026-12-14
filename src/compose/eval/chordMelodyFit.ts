// chordMelodyFit (FEATURES.md F6.5): notes on the strong counts that are chord tones, or deliberate suspensions (a
// note outside the chord that then steps onto a chord tone). Works for a melody and for a chord part.
import type { NoteEv } from '../../generate/types';
import { chordTones, pc } from '../chords/model';
import { spansOf, type Span } from '../composers/common';
import { beatInfo, type MusicalContext } from '../context';
import { barOf, EPS, pct, sortNotes, type Score } from './util';

function spanAt(spans: readonly Span[], t: number): Span | undefined {
  let lo = 0, hi = spans.length - 1, best: Span | undefined;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (spans[m].t <= t + EPS) { best = spans[m]; lo = m + 1; } else hi = m - 1;
  }
  return best;
}

export function chordMelodyFit(notes: readonly NoteEv[], ctx: MusicalContext, o: { follow?: boolean } = {}): Score {
  if (!notes.length) return { score: 0, reasons: ['No notes to judge.'] };
  const spans = spansOf(ctx, { follow: o.follow ?? true });
  const all = sortNotes(notes);
  // notes on the strong counts (sama, anga starts, claps); a part that never lands there is judged on every count
  const idx = all.map((_, i) => i);
  let strong = idx.filter((i) => beatInfo(ctx, all[i].t).strength >= 0.55);
  if (!strong.length) strong = idx.filter((i) => beatInfo(ctx, all[i].t).strength >= 0.4);
  if (!strong.length) return { score: 0.5, reasons: ['No notes on the beat to judge against the chords.'] };
  let tones = 0, sus = 0, firstClash = -1;
  for (const i of strong) {
    const n = all[i];
    const sp = spanAt(spans, n.t);
    if (!sp) continue;
    const ct = chordTones(sp.chord);
    if (ct.includes(pc(n.p))) { tones++; continue; }
    // a suspension: the next note of this line (within 2 beats) steps onto a chord tone
    let next: NoteEv | undefined;
    for (let j = i + 1; j < all.length && all[j].t <= n.t + 2 + EPS; j++) {
      const m = all[j];
      if (m.t > n.t + EPS && Math.abs(m.p - n.p) <= 2 && m.p !== n.p) { next = m; break; }
    }
    const nsp = next && spanAt(spans, next.t);
    if (next && nsp && chordTones(nsp.chord).includes(pc(next.p))) sus++;
    else if (firstClash < 0) firstClash = n.t;
  }
  const score = (tones + 0.75 * sus) / strong.length;
  const reasons = [`${pct(tones / strong.length)} of the notes on strong beats are chord tones${sus ? `, and ${sus} more are suspensions that resolve` : ''}.`];
  if (firstClash >= 0 && score < 0.9) reasons.push(`Clashes with the chord on ${strong.length - tones - sus} strong beat${strong.length - tones - sus > 1 ? 's' : ''} (first at bar ${barOf(ctx, firstClash)}).`);
  return { score, reasons };
}
