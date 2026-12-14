// singability (FEATURES.md F6.5): can a voice sing the line? Range against the voice, leap sizes, places to breathe
// every 2-4 bars, notes long enough to sing, and (when lyrics are given) a note for each syllable.
import type { NoteEv } from '../../generate/types';
import type { MusicalContext, Range } from '../context';
import { barLen, barOf, blend, pct, phrasesOf, topLine, type Score } from './util';

/** A comfortable range for one voice, in semitones from Sa: lower Pa to upper Pa. */
export const VOICE: Range = { lo: -5, hi: 19 };

export interface SingOptions {
  voice?: Range;
  /** syllables to sing per section (index = section), when the song has lyrics */
  syllables?: number[];
}

export function singability(notes: readonly NoteEv[], ctx: Pick<MusicalContext, 'meter' | 'tempo' | 'sections'>, o: SingOptions = {}): Score {
  const line = topLine(notes);
  if (!line.length) return { score: 0, reasons: ['No notes to judge.'] };
  const voice = o.voice ?? VOICE;
  const reasons: string[] = [];

  // range
  const ps = line.map((n) => n.p);
  const lo = Math.min(...ps), hi = Math.max(...ps), span = hi - lo;
  const inside = line.filter((n) => n.p >= voice.lo && n.p <= voice.hi).length / line.length;
  const range = inside * (span <= 19 ? 1 : Math.max(0.3, 1 - (span - 19) / 12));
  if (inside < 1) reasons.push(`${pct(1 - inside)} of the notes are outside a comfortable voice range.`);
  else reasons.push(span <= 19 ? 'Sits in a comfortable voice range.' : `Covers ${span} semitones: a wide range to sing.`);

  // leaps
  let moves = 0, small = 0, hard = 0;
  for (let i = 1; i < line.length; i++) {
    const d = Math.abs(line[i].p - line[i - 1].p);
    if (!d) continue;
    moves++;
    if (d <= 5) small++;
    if (d > 9) hard++;
  }
  const leaps = moves ? Math.max(0, 0.5 + 0.5 * (small / moves) - 2.5 * (hard / moves)) : 1;
  if (hard) reasons.push(`${hard} leap${hard > 1 ? 's' : ''} wider than a 6th are hard to pitch.`);
  else if (moves && small / moves >= 0.75) reasons.push('Moves mostly by step and small leaps.');

  // breaths: a rest of at least half a beat every 2-4 bars
  const bar = barLen(ctx);
  const phrases = phrasesOf(line, 0.5);
  let total = 0, ok = 0, longest = 0, longAt = 0;
  for (const ph of phrases) {
    const len = ph[ph.length - 1].t + ph[ph.length - 1].d - ph[0].t;
    total += len;
    if (len <= 4 * bar + 1e-6) ok += len;
    if (len > longest) { longest = len; longAt = ph[0].t; }
  }
  const breath = total ? ok / total : 1;
  if (breath >= 0.95) reasons.push('Leaves room to breathe every few bars.');
  else reasons.push(`A phrase runs ${Math.round(longest / bar)} bars without a breath (from bar ${barOf(ctx, longAt)}).`);

  // speed: notes shorter than about an eighth of a second are hard to sing clearly
  const beatSec = 60 / Math.max(20, ctx.tempo.bpm);
  const fast = line.filter((n, i) => {
    const next = line[i + 1];
    const ioi = next ? next.t - n.t : n.d;
    return ioi * beatSec < 0.12;
  }).length / line.length;
  const speed = Math.max(0, 1 - 2 * fast);
  if (fast > 0.1) reasons.push(`${pct(fast)} of the notes go by too fast to sing clearly.`);

  // syllables: a note for each syllable of the lyric
  let syl: number | null = null;
  if (o.syllables?.length) {
    const fits: number[] = [];
    ctx.sections.forEach((s, i) => {
      const want = o.syllables![i] ?? 0;
      if (!want) return;
      const have = line.filter((n) => n.t >= s.start && n.t < s.end).length;
      fits.push(Math.min(have, want) / Math.max(have, want));
    });
    if (fits.length) {
      syl = fits.reduce((a, b) => a + b, 0) / fits.length;
      reasons.push(syl >= 0.8 ? 'Has about one note for each syllable of the lyric.' : 'Has too many or too few notes for the lyric\'s syllables.');
    }
  }
  return { score: blend([[range, 0.25], [leaps, 0.25], [breath, 0.25], [speed, 0.25], [syl, 0.25]]), reasons };
}
