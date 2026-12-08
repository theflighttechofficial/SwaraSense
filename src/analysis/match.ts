// Raga ranking: joint (raga, tonic) likelihood from pitch-class profile, ascent/descent usage and tonic evidence.
import { RAGAS, type Raga } from '../theory/ragas';

export interface MatchFeatures {
  pcdMel: number[];
  pcdStable: number[];
  pcdPoly: number[];
  pcdBass: number[];
  pcdEnd: number[];
  pcdLong?: number[];
  asc: number[];
  desc: number[];
}

export interface RagaCandidate {
  ragaId: string;
  tonicPc: number; // 0 = C
  prob: number;
  score: number;
  fit: number;
  dirFit: number;
  tonicFit: number;
}

export interface MatchResult {
  candidates: RagaCandidate[];
  tonicPc: number;
  tonicProbs: number[];
  /** Relative swara profile (index 0 = Sa) for the chosen tonic, normalised to max 1. */
  profileRel: number[];
}

export interface MatchOptions {
  tonicPc?: number | null;
  includeRare?: boolean;
  limit?: number;
}

interface Template {
  raga: Raga;
  logD: Float64Array;
  logA: Float64Array;
  logB: Float64Array;
  hasPa: boolean;
  hasMa: boolean;
  logPrior: number;
}

const EPS = 0.035;
const W_DIR = 0.55;
const W_TONIC = 0.45;
const W_PRIOR = 0.12;
const TEMP = 0.07;

let cache: Template[] | null = null;

function logNorm(v: number[]): Float64Array {
  let s = 0;
  for (const x of v) s += x + EPS;
  return Float64Array.from(v, (x) => Math.log((x + EPS) / s));
}

export function templates(): Template[] {
  if (cache) return cache;
  cache = RAGAS.map((r) => {
    const aro = new Set(r.aro.map((x) => ((x % 12) + 12) % 12));
    const av = new Set(r.avaro.map((x) => ((x % 12) + 12) % 12));
    const w: number[] = [], a: number[] = [], b: number[] = [];
    for (let i = 0; i < 12; i++) {
      const inA = aro.has(i), inB = av.has(i);
      w.push(inA && inB ? 1 : inA || inB ? 0.55 : 0);
      a.push(inA ? 1 : 0);
      b.push(inB ? 1 : 0);
    }
    w[0] *= 1.15;
    if (w[7] >= 1) w[7] *= 1.05;
    return {
      raga: r,
      logD: logNorm(w),
      logA: logNorm(a),
      logB: logNorm(b),
      hasPa: w[7] > 0,
      hasMa: w[5] > 0 || w[6] > 0,
      logPrior: Math.log(r.common ? 1 : 0.3),
    };
  });
  return cache;
}

function norm(v: number[]): number[] {
  const s = v.reduce((p, q) => p + q, 0);
  return s > 0 ? v.map((x) => x / s) : v.map(() => 0);
}

export function rankRagas(f: MatchFeatures, opt: MatchOptions = {}): MatchResult {
  const T = templates();
  const stableMass = f.pcdStable.reduce((a, b) => a + b, 0);
  const melN = norm(f.pcdMel);
  const stN = norm(f.pcdStable);
  const P = stableMass > 20 ? norm(melN.map((v, i) => 0.5 * v + 0.5 * stN[i])) : melN;
  const Pp = norm(f.pcdPoly);
  const Pb = norm(f.pcdBass);
  const Pe = norm(f.pcdEnd);
  const nDir = f.asc.reduce((a, b) => a + b, 0) + f.desc.reduce((a, b) => a + b, 0);
  const dirW = nDir >= 12 ? W_DIR * Math.min(1, nDir / 60) : 0;
  const tonics = opt.tonicPc != null ? [((opt.tonicPc % 12) + 12) % 12] : [...Array(12).keys()];
  const includeRare = opt.includeRare ?? true;

  const Pl = f.pcdLong && f.pcdLong.reduce((a, b) => a + b, 0) > 2 ? norm(f.pcdLong) : null;
  const sa = Pl
    ? (t: number) => 0.27 * Pp[t] + 0.22 * Pb[t] + 0.15 * Pe[t] + 0.14 * P[t] + 0.22 * Pl[t]
    : (t: number) => 0.32 * Pp[t] + 0.26 * Pb[t] + 0.2 * Pe[t] + 0.22 * P[t];
  const all: RagaCandidate[] = [];
  for (const t of tonics) {
    const saEv = sa(t);
    const paEv = sa((t + 7) % 12);
    const maEv = sa((t + 5) % 12);
    for (const tp of T) {
      if (!includeRare && !tp.raga.common) continue;
      let fit = 0;
      for (let i = 0; i < 12; i++) fit += P[(t + i) % 12] * tp.logD[i];
      let dirFit = 0;
      if (dirW > 0) {
        for (let i = 0; i < 12; i++) dirFit += f.asc[(t + i) % 12] * tp.logA[i] + f.desc[(t + i) % 12] * tp.logB[i];
        dirFit /= nDir;
      }
      const drone = tp.hasPa ? 0.45 * paEv : tp.hasMa ? 0.35 * maEv : 0;
      const tonicFit = Math.log(0.015 + saEv + drone);
      const score = fit + dirW * dirFit + W_TONIC * tonicFit + W_PRIOR * tp.logPrior;
      all.push({ ragaId: tp.raga.id, tonicPc: t, prob: 0, score, fit, dirFit, tonicFit });
    }
  }
  let mx = -Infinity;
  for (const c of all) mx = Math.max(mx, c.score);
  let z = 0;
  for (const c of all) { c.prob = Math.exp((c.score - mx) / TEMP); z += c.prob; }
  for (const c of all) c.prob /= z || 1;

  const tonicProbs = new Array(12).fill(0);
  for (const c of all) tonicProbs[c.tonicPc] += c.prob;

  // aggregate per raga: best tonic, summed probability
  const byRaga = new Map<string, RagaCandidate>();
  for (const c of all) {
    const prev = byRaga.get(c.ragaId);
    if (!prev) byRaga.set(c.ragaId, { ...c });
    else {
      const sum = prev.prob + c.prob;
      if (c.score > prev.score) byRaga.set(c.ragaId, { ...c, prob: sum });
      else prev.prob = sum;
    }
  }
  const candidates = [...byRaga.values()].sort((a, b) => b.prob - a.prob).slice(0, opt.limit ?? 12);
  const tonicPc = candidates.length ? candidates[0].tonicPc : 0;
  const rel = Array.from({ length: 12 }, (_, i) => P[(tonicPc + i) % 12]);
  const rmax = Math.max(...rel, 1e-9);
  return { candidates, tonicPc, tonicProbs, profileRel: rel.map((v) => v / rmax) };
}
