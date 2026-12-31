// Tuning (Phase 15, FEATURES.md F15.1): how far each swara sits from equal temperament, in cents. A project plays in
// equal temperament (as always), in just intonation worked out for its raga from the 22 shrutis, in the cents of its
// own scale (maqam quarter tones, gamelan), or in values the user sets swara by swara. Offsets are kept per semitone
// above Sa, within half a semitone either way, so notes stay whole MIDI numbers everywhere and only their sound moves.
// Pure: no Web Audio, no DOM.
import type { Raga } from './ragas';

export type TuningMode = 'equal' | 'just' | 'scale' | 'custom';
export const TUNING_MODES: readonly TuningMode[] = ['equal', 'just', 'scale', 'custom'];

export interface Tuning {
  mode: TuningMode;
  /** mode 'custom': cents from equal temperament per semitone above Sa (absent = 0) */
  cents?: Record<number, number>;
}

/** The largest offset a swara may have: half a semitone either way. */
export const MAX_OFFSET = 50;

export const ratioCents = (num: number, den: number): number => 1200 * Math.log2(num / den);

export interface Shruti {
  /** semitone above Sa it belongs to */
  pc: number;
  ratio: [number, number];
  cents: number;
}

const S = (pc: number, num: number, den: number): Shruti => ({ pc, ratio: [num, den], cents: ratioCents(num, den) });

/**
 * The 22 shrutis as frequency ratios (Sa and Pa have one place, every other swara two). This is the common 5-limit
 * table; it is not from RESEARCH.md and is listed there as an assumption to check (docs/WORLD_PACKS.md).
 */
export const SHRUTIS: readonly Shruti[] = [
  S(0, 1, 1),
  S(1, 256, 243), S(1, 16, 15),
  S(2, 10, 9), S(2, 9, 8),
  S(3, 32, 27), S(3, 6, 5),
  S(4, 5, 4), S(4, 81, 64),
  S(5, 4, 3), S(5, 27, 20),
  S(6, 45, 32), S(6, 729, 512),
  S(7, 3, 2),
  S(8, 128, 81), S(8, 8, 5),
  S(9, 5, 3), S(9, 27, 16),
  S(10, 16, 9), S(10, 9, 5),
  S(11, 15, 8), S(11, 243, 128),
];

/** Pure intervals a raga's notes may make with each other, and how much each is worth. */
const PURE: readonly [number, number][] = [
  [ratioCents(3, 2), 3], [ratioCents(4, 3), 3], [ratioCents(5, 4), 2], [ratioCents(8, 5), 2], [ratioCents(6, 5), 1.5], [ratioCents(5, 3), 1.5],
];
/** The shrutis taken when nothing else decides: the simplest ratio of each pair. */
const SIMPLE = new Set(['16/15', '9/8', '6/5', '5/4', '4/3', '45/32', '8/5', '5/3', '16/9', '15/8', '1/1', '3/2']);

const justCache = new Map<string, readonly Shruti[]>();

/**
 * Just intonation for a raga: for each of its swaras the shruti that gives the raga the most pure fifths, fourths,
 * thirds and sixths (Sa and Pa weigh double, being held by the drone); ties go to the simpler ratio.
 */
export function justFor(notes: readonly number[]): readonly Shruti[] {
  const pcs = [...new Set(notes)].sort((a, b) => a - b);
  const key = pcs.join(',');
  const hit = justCache.get(key);
  if (hit) return hit;
  const options = pcs.map((p) => SHRUTIS.filter((s) => s.pc === p));
  let best: Shruti[] = [], bestScore = -Infinity;
  const pick: Shruti[] = [];
  const worth = (a: Shruti, b: Shruti): number => {
    const d = (((b.cents - a.cents) % 1200) + 1200) % 1200;
    const w = PURE.find(([c]) => Math.abs(d - c) < 0.5)?.[1] ?? 0;
    return w * (a.pc === 0 || a.pc === 7 || b.pc === 7 ? 2 : 1);
  };
  const walk = (i: number, score: number) => {
    if (i === options.length) {
      if (score > bestScore + 1e-9) { bestScore = score; best = [...pick]; }
      return;
    }
    for (const s of options[i]) {
      let v = score + (SIMPLE.has(s.ratio.join('/')) ? 0.6 : 0);
      for (const q of pick) v += worth(q, s);
      pick.push(s);
      walk(i + 1, v);
      pick.pop();
    }
  };
  walk(0, 0);
  justCache.set(key, best);
  return best;
}

const ZERO: readonly number[] = Array(12).fill(0);
const clamp = (c: number) => Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, c));

/** Cents from equal temperament for each semitone above Sa, for a raga in a tuning. */
export function tuningTable(raga: Pick<Raga, 'notes' | 'cents'>, t?: Tuning): readonly number[] {
  const mode = t?.mode ?? (raga.cents ? 'scale' : 'equal');
  const from = (cents: Record<number, number> | undefined) => (cents ? ZERO.map((_, i) => clamp(cents[i] ?? 0)) : ZERO);
  if (mode === 'scale') return from(raga.cents);
  if (mode === 'custom') return from(t?.cents);
  if (mode === 'just') { const out = [...ZERO]; for (const s of justFor(raga.notes)) out[s.pc] = s.cents - 100 * s.pc; return out; }
  return ZERO;
}

export const isEqual = (table: readonly number[]): boolean => table.every((c) => Math.abs(c) < 1e-9);

/** The offset in cents of a MIDI note in a song whose Sa is `tonic`. */
export const offsetOf = (table: readonly number[], midi: number, tonic: number): number => table[(((Math.round(midi) - tonic) % 12) + 12) % 12];

/** A clean tuning from stored data, or undefined when it is not one (then the project plays as its scale says). */
export function parseTuning(raw: unknown): Tuning | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as { mode?: unknown; cents?: unknown };
  if (!TUNING_MODES.includes(r.mode as TuningMode)) return undefined;
  if (r.mode !== 'custom') return { mode: r.mode as TuningMode };
  const cents: Record<number, number> = {};
  if (r.cents && typeof r.cents === 'object') for (const [k, v] of Object.entries(r.cents)) { const i = Number(k); if (Number.isInteger(i) && i >= 0 && i < 12 && typeof v === 'number' && Number.isFinite(v) && v !== 0) cents[i] = clamp(v); }
  return { mode: 'custom', cents };
}

/** "+16" or "0", for labels. */
export const centsText = (c: number): string => { const r = Math.round(c); return r > 0 ? `+${r}` : r < 0 ? `−${Math.abs(r)}` : '0'; };
