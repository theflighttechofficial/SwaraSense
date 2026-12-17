// The evaluation layer (FEATURES.md F6.5): every scorer, and the weighted total per player that the Expert and
// Creative levels and the idea batches rank by. Deterministic: the same part and context always get the same score.
// A style profile can set its own weights per player (src/compose/styles); the defaults apply otherwise.
import type { MusicalContext } from '../context';
import type { ComposerId, TrackPart } from '../part';
import { arrangementBalance } from './arrangementBalance';
import { chordMelodyFit } from './chordMelodyFit';
import { grooveFit } from './grooveFit';
import { hookStrength } from './hookStrength';
import { novelty } from './novelty';
import { ragaFit } from './ragaFit';
import { singability, type SingOptions } from './singability';
import { clamp01, type Score } from './util';
import { PROFILES } from '../styles/profiles';
import type { StyleProfile } from '../styles/schema';

export { arrangementBalance, chordMelodyFit, grooveFit, hookStrength, novelty, ragaFit, singability };
export type { Score, SingOptions };

/**
 * Version of the scorers and their default weights. The Expert and Creative levels pick by this score, so their
 * output for a seed depends on it: changing a scorer or a weight is a new composer version (see src/compose/part.ts).
 * A profile's own weights belong to that profile: once it ships, change them only in a new profile.
 */
export const EVAL_VERSION = 1;

export type ScorerId = 'ragaFit' | 'hookStrength' | 'singability' | 'chordMelodyFit' | 'grooveFit' | 'arrangementBalance' | 'novelty';
export const SCORER_IDS: readonly ScorerId[] = ['ragaFit', 'hookStrength', 'singability', 'chordMelodyFit', 'grooveFit', 'arrangementBalance', 'novelty'];

export const SCORER_LABEL: Record<ScorerId, string> = {
  ragaFit: 'Raga fit', hookStrength: 'Hook strength', singability: 'Easy to sing', chordMelodyFit: 'Fits the chords',
  grooveFit: 'Groove', arrangementBalance: 'Leaves room', novelty: 'Fresh',
};

export type Weights = Partial<Record<ScorerId, number>>;

const TUNE: Weights = { ragaFit: 0.3, singability: 0.25, chordMelodyFit: 0.2, hookStrength: 0.05, arrangementBalance: 0.1, novelty: 0.1 };
const CHORDAL: Weights = { chordMelodyFit: 0.4, ragaFit: 0.15, grooveFit: 0.15, arrangementBalance: 0.25, novelty: 0.05 };
const BEAT: Weights = { grooveFit: 0.65, arrangementBalance: 0.3, novelty: 0.05 };

/** Default weights per player, until style profiles (Phase 7) set their own. */
export const DEFAULT_WEIGHTS: Record<ComposerId, Weights> = {
  melody: TUNE,
  hook: { hookStrength: 0.3, ragaFit: 0.25, singability: 0.2, chordMelodyFit: 0.1, novelty: 0.1, arrangementBalance: 0.05 },
  counter: { ragaFit: 0.25, chordMelodyFit: 0.25, singability: 0.1, arrangementBalance: 0.3, novelty: 0.1 },
  bass: { chordMelodyFit: 0.35, grooveFit: 0.25, ragaFit: 0.15, arrangementBalance: 0.2, novelty: 0.05 },
  keys: CHORDAL, guitar: CHORDAL, strings: CHORDAL,
  drums: BEAT, perc: BEAT,
  // transitions build into bigger sections from the end of quieter ones, so density against energy does not apply
  fills: { grooveFit: 0.9, novelty: 0.1 },
};

const LINES: readonly ComposerId[] = ['melody', 'hook', 'counter'];

let profileWeights: Map<string, StyleProfile['weights']> | null = null;

/** The weights for a player: the style profile's own (`weights` in its JSON) when it sets them, else the defaults. */
export function weightsFor(composer: ComposerId, profileId?: string): Weights {
  if (profileId) {
    profileWeights ??= new Map(PROFILES.map((p) => [p.id, p.weights]));
    const w = profileWeights.get(profileId)?.[composer];
    if (w) return w;
  }
  return DEFAULT_WEIGHTS[composer];
}

export interface EvalInput {
  ctx: MusicalContext;
  /** the other tracks' parts (for arrangementBalance) */
  others?: readonly Pick<TrackPart, 'notes' | 'hits'>[];
  /** the other candidates or ideas (for novelty) */
  candidates?: readonly Pick<TrackPart, 'notes' | 'hits'>[];
  /** the user's recent lead lines, as pitch lists (for novelty) */
  recent?: readonly (readonly number[])[];
  /** follow the chord track (else the player's own chords) for chordMelodyFit */
  follow?: boolean;
  sing?: SingOptions;
  weights?: Weights;
}

export interface PartEval {
  /** weighted total, 0-1 */
  total: number;
  scores: Partial<Record<ScorerId, Score>>;
  /** the most telling reasons, best-weighted scorers first */
  reasons: string[];
}

/** Scores a part with the scorers its player is weighted on. Novelty is left out when there is nothing to compare. */
export function evaluatePart(part: TrackPart, input: EvalInput): PartEval {
  const { ctx } = input;
  const w = input.weights ?? weightsFor(part.composer, ctx.styleProfileId);
  const scores: Partial<Record<ScorerId, Score>> = {};
  const want = (id: ScorerId) => (w[id] ?? 0) > 0;
  const notes = part.notes;
  if (want('ragaFit') && notes.length) scores.ragaFit = ragaFit(notes, ctx, { line: LINES.includes(part.composer) });
  if (want('hookStrength') && notes.length) scores.hookStrength = hookStrength(notes, ctx);
  if (want('singability') && notes.length) scores.singability = singability(notes, ctx, input.sing);
  if (want('chordMelodyFit') && notes.length) scores.chordMelodyFit = chordMelodyFit(notes, ctx, { follow: input.follow ?? true });
  if (want('grooveFit')) scores.grooveFit = grooveFit(part, ctx);
  if (want('arrangementBalance')) scores.arrangementBalance = arrangementBalance(part, ctx, input.others);
  if (want('novelty') && (input.candidates?.length || input.recent?.length)) scores.novelty = novelty(part, { others: input.candidates, recent: input.recent });
  let sw = 0, sum = 0;
  for (const id of SCORER_IDS) {
    const s = scores[id];
    if (!s) continue;
    sw += w[id]!;
    sum += w[id]! * s.score;
  }
  const total = sw > 0 ? clamp01(sum / sw) : 0;
  const ranked = SCORER_IDS.filter((id) => scores[id]).sort((a, b) => w[b]! - w[a]! || SCORER_IDS.indexOf(a) - SCORER_IDS.indexOf(b));
  const reasons: string[] = [];
  for (const id of ranked) for (const r of scores[id]!.reasons.slice(0, 2)) if (reasons.length < 6) reasons.push(r);
  return { total, scores, reasons };
}

/** Scores a part for a context, higher is better, 0-1. */
export type PartScorer = (part: TrackPart, ctx: MusicalContext) => number;

/** The default scorer of the Expert level: the weighted total with no comparisons. */
export const evalScorer: PartScorer = (part, ctx) => evaluatePart(part, { ctx }).total;
