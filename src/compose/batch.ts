// Idea batches (FEATURES.md F7.5, PROMPTS.md 6d): write many ideas for one player, score them, keep only ideas that
// differ (an idea is dropped when more than half of its 4-note figures are already in an idea picked before it),
// and return them ranked with their reasons. Deterministic: idea seeds are child seeds of the player's seed.
import { Rng } from '../generate/rng';
import { arrangePart } from './arrange';
import { COMPOSERS } from './composers';
import type { MusicalContext } from './context';
import { evaluatePart, type PartEval } from './eval';
import { paramsOf } from './levels';
import { ngrams, overlap } from './eval/util';
import { childSeed, type PlayerSettings, type TrackPart } from './part';
import type { PersonalModel } from './personal';

export interface Idea {
  /** the seed that writes this idea at the Musical level */
  seed: number;
  part: TrackPart;
  total: number;
  eval: PartEval;
  /** 1 = best */
  rank: number;
}

export interface BatchOptions {
  /** ideas wanted (default 12) */
  count?: number;
  /** ideas written before the diversity filter (default 3 x count) */
  tries?: number;
  /** only judge and keep the part inside [from, to) (beats) */
  range?: { from: number; to: number };
  /** most 4-note figures an idea may share with one picked before it (default 0.5) */
  maxOverlap?: number;
  recent?: readonly (readonly number[])[];
  others?: readonly Pick<TrackPart, 'notes' | 'hits'>[];
  /** the user's own style (Phase 13), used when the player gives it a weight */
  personal?: PersonalModel | null;
}

/** Seed of idea i of a player's seed (well apart from the Expert level's candidate seeds). */
export const ideaSeed = (seed: number, i: number) => childSeed(seed, 1000 + i);

const inRange = (part: TrackPart, r?: { from: number; to: number }): TrackPart =>
  !r ? part : { ...part, notes: part.notes.filter((n) => n.t >= r.from && n.t < r.to), hits: part.hits.filter((h) => h.t >= r.from && h.t < r.to), fills: part.fills.filter((f) => f.from >= r.from && f.to <= r.to) };

/**
 * Writes up to `count` different ideas for a player, best first. Fewer come back when the player cannot write that
 * many different ideas in `tries` attempts (a plain pattern player, for example).
 */
export function ideaBatch(ctx: MusicalContext, s: PlayerSettings, o: BatchOptions = {}): Idea[] {
  const count = Math.max(1, o.count ?? 12);
  const tries = Math.max(count, o.tries ?? 3 * count);
  const maxOverlap = o.maxOverlap ?? 0.5;
  const info = COMPOSERS[s.composer];
  const params = paramsOf({ ...s, level: 'musical' }, o.personal);
  const pool = Array.from({ length: tries }, (_, i) => {
    const seed = ideaSeed(s.seed, i);
    const part = inRange(arrangePart(info.compose(ctx, params, new Rng(seed)), ctx), o.range);
    return { i, seed, part, eval: evaluatePart(part, { ctx, follow: s.follow, recent: o.recent, others: o.others }) };
  });
  pool.sort((a, b) => b.eval.total - a.eval.total || a.i - b.i);
  const picked: { idea: (typeof pool)[number]; grams: Set<string> }[] = [];
  for (const c of pool) {
    if (picked.length >= count) break;
    if (!c.part.notes.length && !c.part.hits.length) continue;
    const grams = ngrams(c.part);
    if (picked.some((p) => overlap(grams, p.grams) > maxOverlap)) continue;
    picked.push({ idea: c, grams });
  }
  return picked.map(({ idea }, k) => ({ seed: idea.seed, part: idea.part, total: idea.eval.total, eval: idea.eval, rank: k + 1 }));
}

/** One player's batch in a request: its settings and how many ideas. */
export interface BatchJob { settings: PlayerSettings; count: number; maxOverlap?: number }

/** Idea batches for several players, in order (each player's ideas from its own seed). */
export const runBatches = (ctx: MusicalContext, batches: readonly BatchJob[], recent?: readonly (readonly number[])[], personal?: PersonalModel | null): Idea[][] =>
  batches.map((b) => ideaBatch(ctx, b.settings, { count: b.count, recent, personal, ...(b.maxOverlap !== undefined ? { maxOverlap: b.maxOverlap } : {}) }));
