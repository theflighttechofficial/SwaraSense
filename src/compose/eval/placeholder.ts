// Placeholder scorer for the Expert and Creative levels until the Phase 6d scorers land (FEATURES.md F6.5).
// Deterministic and cheap. Notes: chord tones on the strong counts, smooth motion, use of the raga's notes.
// Hits: hits on the pulse grid and a hit on every sama.
import { spansOf } from '../composers/common';
import { chordTones, pc } from '../chords/model';
import { beatInfo, type MusicalContext } from '../context';
import type { TrackPart } from '../part';

/** Scores a part for a context, higher is better, about 0-1. */
export type PartScorer = (part: TrackPart, ctx: MusicalContext) => number;

export const placeholderScorer: PartScorer = (part, ctx) => {
  if (part.notes.length) {
    const spans = spansOf(ctx, { follow: true });
    let i = 0, strong = 0, fit = 0;
    const notes = [...part.notes].sort((a, b) => a.t - b.t);
    for (const n of notes) {
      while (i + 1 < spans.length && spans[i + 1].t <= n.t + 1e-6) i++;
      if (beatInfo(ctx, n.t).strength < 0.55) continue;
      strong++;
      if (chordTones(spans[i].chord).includes(pc(n.p))) fit++;
    }
    let moves = 0, sum = 0;
    for (let k = 1; k < notes.length; k++) if (notes[k].t > notes[k - 1].t + 1e-6) { moves++; sum += Math.min(12, Math.abs(notes[k].p - notes[k - 1].p)); }
    const smooth = moves ? 1 - sum / moves / 12 : 1;
    const variety = Math.min(1, new Set(notes.map((n) => pc(n.p))).size / 5);
    return 0.5 * (strong ? fit / strong : 1) + 0.3 * smooth + 0.2 * variety;
  }
  if (part.hits.length) {
    const onGrid = part.hits.filter((h) => beatInfo(ctx, Math.round(h.t * 48) / 48).onPulse).length / part.hits.length;
    const cycles = Math.max(1, Math.floor(ctx.length / ctx.tala.beats));
    let covered = 0;
    for (let c = 0; c < cycles; c++) if (part.hits.some((h) => Math.abs(h.t - c * ctx.tala.beats) < 0.05)) covered++;
    return 0.6 * onGrid + 0.4 * (covered / cycles);
  }
  return 0;
};
