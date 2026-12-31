// Groove templates, seeded humanising, fills and the tihai builder (FEATURES.md F6.6). Pure: no Web Audio, no DOM.
import type { Rng } from '../generate/rng';
import type { Hit } from '../generate/types';
import type { MusicalContext } from './context';

export interface GrooveTemplate {
  id: string;
  label: string;
  /** steps per beat */
  steps: number;
  /** accent per step inside a beat (length = steps), 0-1 */
  accents: number[];
  /** 0-1: every second step is late by swing x half a step */
  swing: number;
  /** fixed timing offset per step inside a beat, in beats (a laid-back or pushed feel) */
  microtiming: number[];
  /** random timing spread (beats) and velocity spread (fraction) at full humanise */
  jitter: number;
  velJitter: number;
}

const T = (id: string, label: string, steps: number, accents: number[], swing: number, microtiming: number[], jitter: number, velJitter: number): GrooveTemplate =>
  ({ id, label, steps, accents, swing, microtiming, jitter, velJitter });

/** Groove templates. Odd nadais (tisra, khanda, misra, sankeerna) have their own pulse grids. */
export const GROOVES: Record<string, GrooveTemplate> = {
  straight: T('straight', 'Straight 16ths', 4, [1, 0.55, 0.75, 0.55], 0, [0, 0, 0, 0], 0.012, 0.08),
  swing8: T('swing8', 'Swung 8ths', 2, [1, 0.6], 0.55, [0, 0], 0.015, 0.1),
  swing16: T('swing16', 'Swung 16ths', 4, [1, 0.5, 0.8, 0.5], 0.45, [0, 0, 0, 0], 0.012, 0.1),
  laidback: T('laidback', 'Laid back (lo-fi)', 4, [1, 0.5, 0.7, 0.5], 0.3, [0.01, 0.015, 0.02, 0.015], 0.02, 0.12),
  push: T('push', 'Pushed folk (kuthu)', 4, [1, 0.6, 0.85, 0.7], 0, [0, -0.01, 0, -0.012], 0.01, 0.08),
  tisra: T('tisra', 'Tisra (3 per beat)', 3, [1, 0.6, 0.7], 0, [0, 0, 0], 0.01, 0.08),
  khanda: T('khanda', 'Khanda (5 per beat)', 5, [1, 0.55, 0.7, 0.55, 0.65], 0, [0, 0, 0, 0, 0], 0.008, 0.08),
  misra: T('misra', 'Misra (7 per beat)', 7, [1, 0.5, 0.6, 0.75, 0.5, 0.6, 0.55], 0, [0, 0, 0, 0, 0, 0, 0], 0.008, 0.08),
  sankeerna: T('sankeerna', 'Sankeerna (9 per beat)', 9, [1, 0.5, 0.55, 0.7, 0.5, 0.6, 0.75, 0.5, 0.55], 0, [0, 0, 0, 0, 0, 0, 0, 0, 0], 0.006, 0.08),
};

const BY_NADAI: Record<number, string> = { 3: 'tisra', 4: 'straight', 5: 'khanda', 7: 'misra', 9: 'sankeerna' };

/** The context's groove: its stored template when that fits the nadai, else the nadai's own grid. */
export function grooveFor(ctx: Pick<MusicalContext, 'tala' | 'grooveTemplate'>, override?: string): GrooveTemplate {
  const want = GROOVES[override ?? ctx.grooveTemplate ?? ''];
  const nadai = ctx.tala.nadai;
  if (want && (nadai === 4 ? want.steps % 2 === 0 : want.steps === nadai)) return want;
  return GROOVES[BY_NADAI[nadai] ?? 'straight'];
}

/** Step of a time inside its beat on the template's grid, or -1 when it is off the grid. */
function stepOf(g: GrooveTemplate, t: number): number {
  const x = (t - Math.floor(t + 1e-9)) * g.steps;
  const k = Math.round(x);
  return Math.abs(x - k) < 1e-6 ? k % g.steps : -1;
}

/**
 * Groove feel and seeded humanising: on-grid items take the template's accent, micro-timing and swing; every item
 * gets a little random timing and velocity spread (scaled by `amount`, 0-1). Times never go below `floor`, and an
 * item on a sama (or the first beat) is never moved, so parts still land together. Returns new objects.
 */
export function humanise<X extends { t: number; v: number }>(items: readonly X[], g: GrooveTemplate, amount: number, rng: Rng, keepOn: (t: number) => boolean = () => false, floor = 0): X[] {
  return items.map((it) => {
    const k = stepOf(g, it.t);
    const jt = (rng.next() * 2 - 1) * g.jitter * amount;
    const jv = (rng.next() * 2 - 1) * g.velJitter * amount;
    let t = it.t, v = it.v;
    if (k >= 0) {
      v *= 0.82 + 0.18 * g.accents[k];
      if (!keepOn(it.t)) t += g.microtiming[k] + (k % 2 === 1 ? (g.swing * 0.5) / g.steps : 0);
    }
    if (!keepOn(it.t)) t += jt;
    return { ...it, t: Math.max(floor, t), v: Math.max(0.05, Math.min(1, v * (1 + jv))) };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Fills

/** Strokes a fill uses, by kit family. */
export const FILL_STROKES: Record<string, string[]> = {
  kit: ['tom_hi', 'tom', 'snare', 'tom'],
  electronic: ['snare', 'clap', 'snare', 'snare'],
  epic: ['taiko', 'taiko', 'boom', 'taiko'],
  mridangam: ['tha', 'ka', 'dhi', 'nam'],
  tabla: ['tin', 'ke', 'na', 'dha'],
  folk: ['parai', 'parai', 'thavil_stick', 'parai'],
  // 3.0 (Phase 15): darbuka rolls, and a kendang's lead-in to the gong
  iqa: ['tak', 'ka', 'tak', 'dum'],
  kendang: ['tung', 'tak', 'tung', 'dah'],
};

/**
 * A fill from `from` to `to` (beats): the strokes get denser and louder towards the end (8ths, then 16ths or the
 * nadai's pulses), so the next section's downbeat lands hard. `intensity` 0-1 sets the loudness and how soon it
 * turns to fast notes.
 */
export function fillHits(family: string, from: number, to: number, nadai: number, intensity: number, rng: Rng): Hit[] {
  const strokes = FILL_STROKES[family] ?? FILL_STROKES.kit;
  const span = to - from;
  if (span <= 1e-6) return [];
  // positions counted in fast pulses (16ths, or the nadai's pulses) so the times stay on the grid
  const fast = nadai === 4 ? 4 : nadai;
  const units = Math.round(span * fast);
  const slow = nadai === 4 ? 2 : Math.max(1, Math.floor(nadai / 2));
  const turn = Math.round(units * (0.6 - 0.35 * Math.max(0, Math.min(1, intensity))));
  const out: Hit[] = [];
  for (let u = 0, i = 0; u < units; u += u < turn ? slow : 1, i++) {
    const x = u / units;
    out.push({ t: from + u / fast, s: strokes[(i + (rng.next() < 0.25 ? 1 : 0)) % strokes.length], v: Math.min(1, 0.4 + 0.25 * intensity + 0.35 * x) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Tihai

/**
 * Whole numbers p (phrase length) and g (gap) with 3p + 2g = R, in pulses. Prefers a real gap (1 <= g <= p) and the
 * longest phrase; falls back to no gap when R divides by 3. Null when nothing fits (R < 3).
 */
export function solveTihai(R: number, minP = 2): { p: number; g: number } | null {
  if (!Number.isInteger(R) || R < 3) return null;
  for (let p = Math.floor((R - 2) / 3); p >= minP; p--) {
    const rest = R - 3 * p;
    if (rest % 2 === 0) {
      const g = rest / 2;
      if (g >= 1 && g <= p) return { p, g };
    }
  }
  return R % 3 === 0 && R / 3 >= 1 ? { p: R / 3, g: 0 } : null;
}

export interface TihaiPlan {
  /** pulses per phrase and per gap */
  p: number;
  g: number;
  /** pulses per beat (the nadai) */
  nadai: number;
  /** time of each pulse that sounds: [phrase][pulse] in beats; the very last one is the sama */
  phrases: number[][];
}

/**
 * A tihai that lands on `sama`: a phrase played three times with two equal gaps, the third phrase's last pulse on
 * the sama. It starts about `spanBeats` before the sama, on the nadai's pulse grid (3p + 2g = pulses + 1, the
 * sama counted). Times are computed back from the sama, so the landing is exact.
 */
export function tihaiPlan(ctx: Pick<MusicalContext, 'tala'>, sama: number, spanBeats: number): TihaiPlan | null {
  const nadai = ctx.tala.nadai;
  for (let S = Math.floor(spanBeats * nadai + 1e-9); S >= 3; S--) {
    const sol = solveTihai(S + 1);
    if (!sol) continue;
    const R = S + 1;
    const phrases: number[][] = [];
    for (let k = 0; k < 3; k++) {
      const first = k * (sol.p + sol.g);
      phrases.push(Array.from({ length: sol.p }, (_, j) => sama - (R - 1 - (first + j)) / nadai));
    }
    return { ...sol, nadai, phrases };
  }
  return null;
}
