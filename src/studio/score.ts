// Swara score view of a Studio region (Phase 8, FEATURES.md F8.4): the region's notes as the same swara notation the
// Compose page uses, with tala lines, and the edited text back into notes. Pure: no DOM, no audio.
//
// Notation is one line of melody, so a region with chords shows its top line only: the first note at each step,
// highest pitch first. Notes the score does not show are kept untouched when the text is applied, and a note the
// text still names at the same place keeps its velocity, gamaka, articulation and chance.
import { formatNotation, parseNotation, pickUnit } from '../generate/notation';
import type { Grammar } from '../generate/grammar';
import type { Tala } from '../generate/rhythm';
import type { NoteEv } from '../generate/types';
import type { Raga } from '../theory/ragas';
import type { StudioNote } from './model';

export interface Score {
  text: string;
  /** beats per notation step */
  unit: number;
  /** indexes of the notes the text shows */
  shown: number[];
  /** notes that sat off the step grid and were rounded in the text */
  rounded: number;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** The region's notes as swara notation, one tala cycle a line and `|` at each bar. */
export function scoreOf(notes: StudioNote[], raga: Raga, tonic: number, tala: Pick<Tala, 'beats' | 'bar'> & { groups?: number[] }, unitIn?: number): Score {
  const order = notes.map((n, i) => ({ n, i })).sort((a, b) => a.n.t - b.n.t || b.n.p - a.n.p);
  const u = unitIn ?? pickUnit(notes.map((n) => ({ t: n.t, d: n.d, p: 0, v: 0 })));
  const q = (x: number) => Math.round(x / u) * u;
  // the same walk formatNotation makes: a note starting before the previous one ended is not shown
  const shown: number[] = [];
  let at = 0;
  let rounded = 0;
  for (const { n, i } of order) {
    const nt = q(n.t);
    if (nt < at - 1e-6) continue;
    shown.push(i);
    if (!near(nt, n.t) || !near(Math.max(u, q(n.d)), n.d)) rounded++;
    at = nt + Math.max(u, q(n.d));
  }
  const evs: NoteEv[] = shown.map((i) => {
    const n = notes[i];
    const e: NoteEv = { t: n.t, d: n.d, p: n.p - tonic, v: n.v };
    if (n.g) e.g = n.g;
    return e;
  });
  return { text: formatNotation(evs, raga, tala.beats, tala.bar, [], u, tala.groups).text, unit: u, shown, rounded };
}

export interface ScoreApply {
  notes: StudioNote[];
  errors: string[];
  /** swaras outside the raga (kept: an anya swara may be on purpose) */
  outside: number;
  lengthBeats: number;
}

/** Edited notation back into the region's notes. The notes the score did not show stay as they were. */
export function applyScore(notes: StudioNote[], score: Pick<Score, 'shown' | 'unit'>, text: string, g: Grammar, tonic: number): ScoreApply {
  const res = parseNotation(text, g, score.unit);
  if (res.errors.length) return { notes, errors: res.errors.map((e) => `line ${e.line + 1}: ${e.msg}`), outside: res.outside.length, lengthBeats: res.lengthBeats };
  const shownSet = new Set(score.shown);
  const kept = notes.filter((_, i) => !shownSet.has(i));
  const was = score.shown.map((i) => notes[i]);
  const used = new Set<number>();
  const q = (x: number) => Math.round(x / score.unit) * score.unit;
  const made = res.notes.map((e): StudioNote => {
    const p = tonic + e.p;
    const k = was.findIndex((n, j) => !used.has(j) && n.p === p && near(q(n.t), e.t));
    if (k >= 0) {
      used.add(k);
      const n = was[k];
      // unchanged length keeps the exact (maybe off-grid) timing; a new length takes the text's
      return near(Math.max(score.unit, q(n.d)), e.d) ? n : { ...n, t: e.t, d: e.d };
    }
    const m: StudioNote = { t: e.t, d: e.d, p, v: e.v || 0.8 };
    if (e.g) m.g = { ...e.g, ...(e.g.ref !== undefined ? { ref: e.g.ref + tonic } : {}) };
    return m;
  });
  return { notes: [...kept, ...made].sort((a, b) => a.t - b.t || a.p - b.p), errors: [], outside: res.outside.length, lengthBeats: res.lengthBeats };
}
