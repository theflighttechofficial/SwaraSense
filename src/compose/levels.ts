// Intelligence levels (FEATURES.md F6.4). Simple plays a fixed pattern, Musical runs the composer's rules, Expert
// writes several candidates from child seeds and keeps the best by the scorer, Creative also rewards a candidate
// for differing from the plain Musical one. Deterministic: candidate seeds and the scorer are.
import { Rng } from '../generate/rng';
import { COMPOSERS } from './composers';
import type { MusicalContext } from './context';
import { placeholderScorer, type PartScorer } from './eval/placeholder';
import { childSeed, type PlayerParams, type PlayerSettings, type TrackPart } from './part';

/** Candidates the Expert and Creative levels write. */
export const CANDIDATES = 6;

/** How different two parts are, 0 (same notes or hits) to 1 (nothing in common). */
export function partDistance(a: TrackPart, b: TrackPart): number {
  const key = (p: TrackPart) => new Set([...p.notes.map((n) => `${Math.round(n.t * 48)}|${n.p}`), ...p.hits.map((h) => `${Math.round(h.t * 48)}|${h.s}`)]);
  const A = key(a), B = key(b);
  if (!A.size && !B.size) return 0;
  let both = 0;
  for (const x of A) if (B.has(x)) both++;
  return 1 - both / (A.size + B.size - both);
}

/** Writes a part for a track's player at its level. */
export function composePart(ctx: MusicalContext, s: PlayerSettings, scorer: PartScorer = placeholderScorer): TrackPart {
  const info = COMPOSERS[s.composer];
  const params: PlayerParams = { style: s.style, complexity: s.complexity, intensity: s.intensity, follow: s.follow, level: s.level === 'simple' ? 'simple' : 'musical' };
  // Simple ignores the seed altogether (a fixed pattern); Musical is the composer with the track's seed
  if (s.level === 'simple') return info.compose(ctx, params, new Rng(1));
  if (s.level === 'musical') return info.compose(ctx, params, new Rng(s.seed));
  // candidate 0 is the Musical part itself, so Expert never scores below Musical
  const cands = Array.from({ length: CANDIDATES }, (_, i) => info.compose(ctx, params, new Rng(i === 0 ? s.seed : childSeed(s.seed, i))));
  const scores = cands.map((c) => scorer(c, ctx));
  const top = Math.max(...scores);
  let best = 0;
  if (s.level === 'expert') {
    for (let i = 1; i < cands.length; i++) if (scores[i] > scores[best] + 1e-12) best = i;
  } else {
    // creative: among candidates close to the best score, the one that differs most from the Musical part
    let bestV = -Infinity;
    cands.forEach((c, i) => {
      if (scores[i] < top * 0.85) return;
      const v = 0.7 * scores[i] + 0.3 * partDistance(c, cands[0]);
      if (v > bestV + 1e-12) { bestV = v; best = i; }
    });
  }
  return cands[best];
}
