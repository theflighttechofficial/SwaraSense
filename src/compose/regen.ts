// Range regeneration (FEATURES.md F6.4): write new material for bars [from, to) and keep everything else. Notes
// outside the range are locked; the joins are smoothed: the first new note is within two raga steps of the note
// before it, and the last within two steps of the note after.
import type { Grammar } from '../generate/grammar';
import { grammarFor } from './composers/common';
import { COMPOSERS } from './composers';
import type { MusicalContext } from './context';
import { composePart } from './levels';
import type { PartScorer } from './eval/placeholder';
import type { PartNote, PlayerSettings, TrackPart } from './part';

const EPS = 1e-6;

/** The pitch nearest `want` that is within two raga steps of `anchor` (the anchor itself included). */
function nearAnchor(g: Grammar, anchor: number, want: number): number {
  const opts = [anchor, g.up(anchor), g.up(anchor, 2), g.down(anchor), g.down(anchor, 2)];
  let best = opts[0];
  for (const o of opts) if (Math.abs(o - want) < Math.abs(best - want)) best = o;
  return best;
}

/**
 * New part = old notes and hits outside [from, to) + fresh ones inside. On one-note-at-a-time parts, fresh notes
 * never start before the last kept note ends, never ring into the next kept note, and the joins are constrained.
 */
export function mergeRange(ctx: MusicalContext, old: TrackPart, fresh: TrackPart, from: number, to: number): TrackPart {
  const info = COMPOSERS[fresh.composer];
  const inside = (t: number) => t >= from - EPS && t < to - EPS;
  const kept = old.notes.filter((n) => !inside(n.t));
  let add: PartNote[] = fresh.notes.filter((n) => inside(n.t)).map((n) => ({ ...n }));
  if (info.mono) {
    const before = kept.filter((n) => n.t < from).sort((a, b) => a.t - b.t);
    const after = kept.filter((n) => n.t >= to - EPS).sort((a, b) => a.t - b.t);
    const prev = before[before.length - 1];
    const next = after[0];
    if (prev) add = add.filter((n) => n.t >= prev.t + prev.d - EPS);
    if (next) add = add.map((n) => (n.t + n.d > next.t ? { ...n, d: Math.max(0.05, next.t - n.t) } : n));
    add.sort((a, b) => a.t - b.t);
    const g = grammarFor(ctx.raga);
    if (prev && add.length && g.steps(prev.p, add[0].p) > 2) {
      // first try moving the whole new passage by octaves, then bend its first note
      let k = Math.round((prev.p - add[0].p) / 12);
      if (Math.abs(prev.p - (add[0].p + 12 * k)) > Math.abs(prev.p - add[0].p)) k = 0;
      if (k) add = add.map((n) => ({ ...n, p: n.p + 12 * k, ...(n.g?.ref !== undefined ? { g: { ...n.g, ref: n.g.ref + 12 * k } } : {}) }));
      if (g.steps(prev.p, add[0].p) > 2) { add[0] = { ...add[0], p: nearAnchor(g, prev.p, add[0].p) }; delete add[0].g; }
    }
    const last = add[add.length - 1];
    if (next && last && add.length > 1 && g.steps(last.p, next.p) > 2) { add[add.length - 1] = { ...last, p: nearAnchor(g, next.p, last.p) }; delete add[add.length - 1].g; }
  }
  const notes = [...kept, ...add].sort((a, b) => a.t - b.t || a.p - b.p);
  const hits = [...old.hits.filter((h) => !inside(h.t)), ...fresh.hits.filter((h) => inside(h.t))].sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : 1));
  const fills = [...old.fills.filter((f) => f.to <= from + EPS || f.from >= to - EPS), ...fresh.fills.filter((f) => f.from >= from - EPS && f.to <= to + EPS)];
  return { ...fresh, notes, hits, fills };
}

/** Rewrites bars [from, to) of a part with the player's settings (usually a new seed), keeping the rest. */
export function regenerateRange(ctx: MusicalContext, s: PlayerSettings, old: TrackPart, from: number, to: number, scorer?: PartScorer): TrackPart {
  return mergeRange(ctx, old, composePart(ctx, s, scorer), from, to);
}
