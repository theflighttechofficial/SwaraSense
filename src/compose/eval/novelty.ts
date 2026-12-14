// novelty (FEATURES.md F6.5): how different a part is from the other candidates and from the user's own recent
// songs (their lead lines, kept on the device). It never compares with film songs: there are none in the app.
import type { TrackPart } from '../part';
import { ngrams, overlap, pct, pitchNgrams, topLine, type Score } from './util';

export interface NoveltyInput {
  /** the other candidates or ideas */
  others?: readonly Pick<TrackPart, 'notes' | 'hits'>[];
  /** pitch lists of the user's recent songs' lead lines */
  recent?: readonly (readonly number[])[];
}

export function novelty(part: Pick<TrackPart, 'notes' | 'hits'>, o: NoveltyInput): Score {
  const A = ngrams(part);
  if (!A.size) return { score: 0, reasons: ['Too short to compare.'] };
  let other = 0;
  for (const x of o.others ?? []) other = Math.max(other, overlap(A, ngrams(x)));
  let mine = 0;
  if (o.recent?.length && part.notes.length) {
    const P = pitchNgrams(topLine(part.notes).map((n) => n.p));
    for (const r of o.recent) mine = Math.max(mine, overlap(P, pitchNgrams(r)));
  }
  const reasons: string[] = [];
  if (o.others?.length) reasons.push(other <= 0.25 ? 'Sounds fresh next to the other ideas.' : `Shares ${pct(other)} of its 4-note figures with another idea.`);
  if (o.recent?.length && mine > 0.25) reasons.push(`Shares ${pct(mine)} of its 4-note figures with one of your recent songs.`);
  return { score: 1 - Math.max(other, mine), reasons };
}
