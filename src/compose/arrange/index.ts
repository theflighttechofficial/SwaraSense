// Arrangement rules a style's song form adds to the context (Phase 7b, FEATURES.md F7.2): which players play in a
// section (drum-led intros, rap slots, a theme that builds by adding layers) and pauses for cheers at the end of a
// section. Applied to every part a player writes; a context without these fields leaves parts unchanged.
import { EPS } from '../composers/common';
import type { MusicalContext } from '../context';
import type { ComposerId, TrackPart } from '../part';

/** Spans [from, to) where a player stays silent, in time order. */
export function quietSpans(ctx: Pick<MusicalContext, 'sections'>, composer: ComposerId): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (const s of ctx.sections) {
    if (s.players && !s.players.includes(composer)) out.push({ from: s.start, to: s.end });
    else if (s.rest && s.rest > EPS) out.push({ from: Math.max(s.start, s.end - s.rest), to: s.end });
  }
  // join touching spans
  const joined: { from: number; to: number }[] = [];
  for (const q of out) {
    const last = joined[joined.length - 1];
    if (last && q.from <= last.to + EPS) last.to = Math.max(last.to, q.to);
    else joined.push({ ...q });
  }
  return joined;
}

/** A part with the form's silences applied: nothing starts in a quiet span and nothing rings into one. */
export function arrangePart(part: TrackPart, ctx: Pick<MusicalContext, 'sections'>): TrackPart {
  if (!ctx.sections.some((s) => s.players || s.rest)) return part;
  const quiet = quietSpans(ctx, part.composer);
  if (!quiet.length) return part;
  const inQuiet = (t: number) => quiet.some((q) => t >= q.from - EPS && t < q.to - EPS);
  const nextQuiet = (t: number) => quiet.find((q) => q.from > t + EPS)?.from ?? Infinity;
  const notes = part.notes.filter((n) => !inQuiet(n.t)).map((n) => {
    const stop = nextQuiet(n.t);
    return n.t + n.d > stop ? { ...n, d: Math.max(0.05, stop - n.t) } : n;
  });
  return {
    ...part,
    notes,
    hits: part.hits.filter((h) => !inQuiet(h.t)),
    fills: part.fills.filter((f) => !inQuiet(f.from)),
  };
}
