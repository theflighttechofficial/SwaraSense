// Chord candidates built from a raga's notes (FEATURES.md F6.2). A candidate whose tones all lie in the raga is
// raga-safe; when borrowed chords are allowed, a chord with one tone outside the raga is offered too, flagged as anya.
import { anyaTones, chordIntervals, pc, type Extension, type Quality } from './model';

export interface Shape { quality: Quality; extensions: Extension[]; weight: number }

/** Every shape the harmoniser and Chord ID know, with a prior weight (how common and plain it is, 0-1). */
export const SHAPES: readonly Shape[] = [
  { quality: 'maj', extensions: [], weight: 1 },
  { quality: 'min', extensions: [], weight: 1 },
  { quality: 'sus2', extensions: [], weight: 0.75 },
  { quality: 'sus4', extensions: [], weight: 0.75 },
  { quality: '5', extensions: [], weight: 0.55 },
  { quality: 'dim', extensions: [], weight: 0.35 },
  { quality: 'aug', extensions: [], weight: 0.25 },
  { quality: 'maj', extensions: ['7'], weight: 0.6 },
  { quality: 'maj', extensions: ['maj7'], weight: 0.6 },
  { quality: 'min', extensions: ['7'], weight: 0.65 },
  { quality: 'dim', extensions: ['7'], weight: 0.3 },
  { quality: 'maj', extensions: ['add9'], weight: 0.6 },
  { quality: 'min', extensions: ['add9'], weight: 0.5 },
  { quality: 'maj', extensions: ['6'], weight: 0.45 },
  { quality: 'min', extensions: ['6'], weight: 0.35 },
  { quality: 'sus4', extensions: ['7'], weight: 0.5 },
];

export interface ChordCandidate {
  root: number;
  quality: Quality;
  extensions: Extension[];
  /** slash bass (an inversion or a pedal), semitones from Sa */
  bass?: number;
  /** all sounding pitch classes, sorted */
  pcs: number[];
  ragaSafe: boolean;
  /** prior weight 0-1 */
  weight: number;
}

export interface CandidateOptions {
  /** which shapes to offer (default: all) */
  shapes?: (s: Shape) => boolean;
  /** also offer chords with exactly one tone outside the raga, flagged ragaSafe: false */
  allowAnya?: boolean;
  /** add inversions (third or fifth in the bass) */
  inversions?: boolean;
  /** add a Sa pedal under chords that do not hold Sa */
  pedal?: boolean;
}

/** Candidates for a raga given as its pitch classes (relative to Sa). Order is fixed: by root, then shape order. */
export function chordCandidates(ragaNotes: readonly number[], o: CandidateOptions = {}): ChordCandidate[] {
  const notes = [...new Set(ragaNotes.map(pc))].sort((a, b) => a - b);
  const out: ChordCandidate[] = [];
  const roots = o.allowAnya ? Array.from({ length: 12 }, (_, i) => i) : notes;
  for (const root of roots) {
    for (const s of SHAPES) {
      if (o.shapes && !o.shapes(s)) continue;
      const base = { root, quality: s.quality, extensions: [...s.extensions] };
      const anya = anyaTones(base, notes);
      if (anya.length > (o.allowAnya ? 1 : 0)) continue;
      const tones = chordIntervals(s.quality, s.extensions).map((iv) => pc(root + iv));
      const w = s.weight * (anya.length ? 0.4 : 1);
      const push = (bass: number | undefined, factor: number) => {
        const pcs = [...new Set(bass === undefined ? tones : [...tones, bass])].sort((a, b) => a - b);
        const safe = pcs.every((x) => notes.includes(x));
        if (!safe && !o.allowAnya) return;
        out.push({ ...base, ...(bass !== undefined ? { bass } : {}), pcs, ragaSafe: safe, weight: w * factor });
      };
      push(undefined, 1);
      if (o.inversions && s.quality !== '5') for (const iv of chordIntervals(s.quality).slice(1)) push(pc(root + iv), 0.8);
      if (o.pedal && !tones.includes(0)) push(0, 0.4);
    }
  }
  return out;
}
