// Intelligence levels (FEATURES.md F6.4). Simple plays a fixed pattern, Musical runs the composer's rules, Expert
// writes several candidates from child seeds and keeps the best by the scorers (src/compose/eval), Creative keeps,
// among the candidates close to the best, the one that differs most from the others. Deterministic: candidate seeds
// and the scorers are.
import { Rng } from '../generate/rng';
import { arrangePart } from './arrange';
import { COMPOSERS } from './composers';
import type { MusicalContext } from './context';
import { evaluatePart, novelty, type PartEval } from './eval';
import { childSeed, type PlayerParams, type PlayerSettings, type TrackPart } from './part';
import { styleMatch, type PersonalModel } from './personal';

/** Candidates the Expert and Creative levels write. */
export const CANDIDATES = 6;
/** Creative considers candidates scoring at least this share of the best. */
export const CREATIVE_FLOOR = 0.85;

/** How different two parts are, 0 (same notes or hits) to 1 (nothing in common). */
export function partDistance(a: TrackPart, b: TrackPart): number {
  const key = (p: TrackPart) => new Set([...p.notes.map((n) => `${Math.round(n.t * 48)}|${n.p}`), ...p.hits.map((h) => `${Math.round(h.t * 48)}|${h.s}`)]);
  const A = key(a), B = key(b);
  if (!A.size && !B.size) return 0;
  let both = 0;
  for (const x of A) if (B.has(x)) both++;
  return 1 - both / (A.size + B.size - both);
}

export interface LevelOptions {
  /** the user's recent lead lines (pitch lists), so Expert and Creative avoid repeating them */
  recent?: readonly (readonly number[])[];
  /** the other tracks' parts, so a part leaves room for them */
  others?: readonly Pick<TrackPart, 'notes' | 'hits'>[];
  /** the user's own style (Phase 13), used by players whose settings give it a weight */
  personal?: PersonalModel | null;
}

/** How much Expert and Creative prefer a candidate that uses the user's own figures, at full weight. */
const MATCH_BONUS = 0.15;

export interface ScoredPart {
  part: TrackPart;
  /** the scorers' verdict on the part chosen (Expert and Creative only) */
  eval?: PartEval;
}

/** What the composer is asked for. The user's own style joins only when the player gives it a weight and there is one. */
export const paramsOf = (s: PlayerSettings, personal?: PersonalModel | null): PlayerParams => ({
  style: s.style, complexity: s.complexity, intensity: s.intensity, follow: s.follow, level: s.level === 'simple' ? 'simple' : 'musical',
  ...(s.version > 3 ? { version: s.version } : {}),
  ...(personal && s.personal && s.level !== 'simple' ? { prior: { model: personal, weight: s.personal } } : {}),
});

/** The scorers' verdict with a bonus for the user's own figures, when their style has a weight. */
function withStyle(e: PartEval, part: TrackPart, ctx: MusicalContext, params: PlayerParams): PartEval {
  const m = params.prior && part.notes.length ? styleMatch(params.prior.model, part.notes, ctx.raga) : null;
  if (m === null) return e;
  const reason = m >= 0.5 ? `Uses the turns of your own songs (${Math.round(m * 100)}% of its figures).` : `Only ${Math.round(m * 100)}% of its figures come from your own songs.`;
  return { ...e, total: Math.min(1, e.total + MATCH_BONUS * params.prior!.weight * m), reasons: [reason, ...e.reasons].slice(0, 6) };
}

/** Writes a part for a track's player at its level, with the scorers' verdict when the level used them. */
export function composeScored(ctx: MusicalContext, s: PlayerSettings, o: LevelOptions = {}): ScoredPart {
  const info = COMPOSERS[s.composer];
  const params = paramsOf(s, o.personal);
  // the form's silences (who plays in which section, pauses for cheers) apply to every part
  const play = (rng: Rng) => arrangePart(info.compose(ctx, params, rng), ctx);
  // Simple ignores the seed altogether (a fixed pattern); Musical is the composer with the track's seed
  if (s.level === 'simple') return { part: play(new Rng(1)) };
  if (s.level === 'musical') return { part: play(new Rng(s.seed)) };
  // candidate 0 is the Musical part itself, so Expert never scores below Musical
  const cands = Array.from({ length: CANDIDATES }, (_, i) => play(new Rng(i === 0 ? s.seed : childSeed(s.seed, i))));
  const evals = cands.map((c) => withStyle(evaluatePart(c, { ctx, follow: s.follow, recent: o.recent, others: o.others }), c, ctx, params));
  let best = 0;
  if (s.level === 'expert') {
    for (let i = 1; i < cands.length; i++) if (evals[i].total > evals[best].total + 1e-12) best = i;
    return { part: cands[best], eval: evals[best] };
  }
  // creative: among candidates close to the best score, the best mix of score and freshness against the others
  const top = Math.max(...evals.map((e) => e.total));
  let bestV = -Infinity, bestNov = null as ReturnType<typeof novelty> | null;
  cands.forEach((c, i) => {
    if (evals[i].total < top * CREATIVE_FLOOR) return;
    const nov = novelty(c, { others: cands.filter((_, j) => j !== i) });
    const v = 0.7 * evals[i].total + 0.3 * nov.score;
    if (v > bestV + 1e-12) { bestV = v; best = i; bestNov = nov; }
  });
  const e = evals[best];
  return { part: cands[best], eval: { ...e, reasons: [...(bestNov?.reasons ?? []).slice(0, 1), ...e.reasons].slice(0, 6) } };
}

/** Writes a part for a track's player at its level. */
export function composePart(ctx: MusicalContext, s: PlayerSettings, o: LevelOptions = {}): TrackPart {
  return composeScored(ctx, s, o).part;
}
