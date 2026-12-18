// Pure note-editing operations used by the piano roll (all return new arrays; inputs are not changed).
import { getRaga } from '../theory/ragas';
import { Rng } from '../generate/rng';
import type { StudioNote } from './model';

/** Move note starts toward the grid. `strength` 1 = hard quantize, 0.5 = halfway. `swing` delays off-beat steps. */
export function quantize(notes: StudioNote[], grid: number, strength = 1, swing = 0): StudioNote[] {
  if (grid <= 0) return notes;
  return notes.map((n) => {
    const idx = Math.round(n.t / grid);
    let target = idx * grid;
    if (swing && idx % 2 === 1) target += grid * swing * 0.5;
    return { ...n, t: Math.max(0, n.t + (target - n.t) * strength) };
  });
}

export function transpose(notes: StudioNote[], semis: number): StudioNote[] {
  return notes.map((n) => ({
    ...n, p: Math.max(0, Math.min(127, n.p + semis)),
    ...(n.g ? { g: { ...n.g, ...(n.g.ref !== undefined ? { ref: n.g.ref + semis } : {}) } } : {}),
  }));
}

/** Random timing (beats) and velocity offsets, repeatable for a given seed. */
export function humanize(notes: StudioNote[], timing: number, velocity: number, seed = 1): StudioNote[] {
  const rng = new Rng(seed);
  return notes.map((n) => ({
    ...n,
    t: Math.max(0, n.t + (rng.next() * 2 - 1) * timing),
    v: Math.max(0.05, Math.min(1, n.v + (rng.next() * 2 - 1) * velocity)),
  }));
}

export function setVelocity(notes: StudioNote[], fn: (v: number, i: number) => number): StudioNote[] {
  return notes.map((n, i) => ({ ...n, v: Math.max(0.02, Math.min(1, fn(n.v, i))) }));
}

/** Pitch classes (relative to Sa) allowed in a raga. */
export function ragaPcs(ragaId: string): number[] {
  return getRaga(ragaId).notes;
}

export function inRaga(p: number, ragaId: string, tonicMidi: number): boolean {
  const pc = (((p - tonicMidi) % 12) + 12) % 12;
  return ragaPcs(ragaId).includes(pc);
}

/** Nearest raga pitch (ties go down). */
export function nearestRagaPitch(p: number, ragaId: string, tonicMidi: number): number {
  for (let d = 0; d <= 6; d++) {
    if (inRaga(p - d, ragaId, tonicMidi)) return p - d;
    if (inRaga(p + d, ragaId, tonicMidi)) return p + d;
  }
  return p;
}

export function snapToRaga(notes: StudioNote[], ragaId: string, tonicMidi: number): StudioNote[] {
  return notes.map((n) => ({ ...n, p: nearestRagaPitch(n.p, ragaId, tonicMidi) }));
}

/** Stack every other raga note above `root` (snapped to the raga): a raga-safe chord of `size` notes. */
export function chordNotes(root: number, ragaId: string, tonicMidi: number, size = 3): number[] {
  const start = nearestRagaPitch(root, ragaId, tonicMidi);
  const scale: number[] = [];
  for (let p = start; scale.length < size * 2 + 1 && p < start + 36; p++) if (inRaga(p, ragaId, tonicMidi)) scale.push(p);
  return Array.from({ length: size }, (_, i) => scale[i * 2]).filter((x) => x !== undefined);
}

/** Notes overlapping a time box and pitch range (rubber-band selection). */
export function notesInBox(notes: StudioNote[], t0: number, t1: number, p0: number, p1: number): number[] {
  const [a, b] = t0 < t1 ? [t0, t1] : [t1, t0];
  const [lo, hi] = p0 < p1 ? [p0, p1] : [p1, p0];
  const out: number[] = [];
  notes.forEach((n, i) => { if (n.t < b && n.t + n.d > a && n.p >= lo && n.p <= hi) out.push(i); });
  return out;
}

/** Legato: extend each note to the next note start (per pitch-independent line). */
export function legato(notes: StudioNote[]): StudioNote[] {
  const order = notes.map((_, i) => i).sort((x, y) => notes[x].t - notes[y].t);
  const out = notes.map((n) => ({ ...n }));
  for (let k = 0; k < order.length; k++) {
    const cur = out[order[k]];
    const next = order.slice(k + 1).map((i) => out[i]).find((n) => n.t > cur.t + 1e-6);
    if (next) cur.d = Math.max(1 / 32, next.t - cur.t);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ 3.0 (Phase 8)

export type VelocityShape = 'rise' | 'fall' | 'arch' | 'dip';

/**
 * A velocity curve across the notes in time order: rise (crescendo), fall (diminuendo), arch (up then down) or dip,
 * between `lo` and `hi`. Notes that start together get the same velocity.
 */
export function velocityCurve(notes: StudioNote[], shape: VelocityShape, lo = 0.35, hi = 0.95): StudioNote[] {
  if (!notes.length) return notes;
  const t0 = Math.min(...notes.map((n) => n.t)), t1 = Math.max(...notes.map((n) => n.t));
  const span = Math.max(1e-9, t1 - t0);
  return notes.map((n) => {
    const x = t1 > t0 ? (n.t - t0) / span : 0.5;
    const k = shape === 'rise' ? x : shape === 'fall' ? 1 - x : shape === 'arch' ? 1 - Math.abs(2 * x - 1) : Math.abs(2 * x - 1);
    return { ...n, v: Math.max(0.02, Math.min(1, lo + (hi - lo) * k)) };
  });
}

/** Glue: join notes of the same pitch that touch (or nearly touch, within `gap` beats) into one longer note. */
export function glue(notes: StudioNote[], gap = 1 / 32): StudioNote[] {
  const order = [...notes].sort((a, b) => a.p - b.p || a.t - b.t);
  const out: StudioNote[] = [];
  for (const n of order) {
    const last = out[out.length - 1];
    if (last && last.p === n.p && n.t <= last.t + last.d + gap + 1e-9) last.d = Math.max(last.d, n.t + n.d - last.t);
    else out.push({ ...n });
  }
  return out.sort((a, b) => a.t - b.t || a.p - b.p);
}

/** Set (or clear, with 1) the chance that each note plays. */
export function setProbability(notes: StudioNote[], pr: number): StudioNote[] {
  return notes.map((n) => {
    const m = { ...n };
    if (pr >= 1) delete m.pr; else m.pr = Math.max(0, Math.round(pr * 100) / 100);
    return m;
  });
}

/** A raga chord stamped at one spot: the clicked note and the raga notes a third and fifth (and seventh) above it. */
export function stampChord(t: number, d: number, root: number, ragaId: string, tonicMidi: number, size = 3, v = 0.8): StudioNote[] {
  return chordNotes(root, ragaId, tonicMidi, size).map((p, i) => ({ t, d, p, v: i ? v * 0.85 : v }));
}

/** Rows of a piano roll folded to the raga: only the raga's notes between `low` and `high`, highest first. */
export function foldRows(ragaId: string, tonicMidi: number, low: number, high: number): number[] {
  const out: number[] = [];
  for (let p = high; p >= low; p--) if (inRaga(p, ragaId, tonicMidi)) out.push(p);
  return out;
}

/** 32-bit FNV-1a of a string, as 0..1: the note's own seed for its probability draw. */
function unit(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0) / 4294967296;
}

/**
 * Whether a note with a probability plays. The draw is seeded by the region and the note's place (`regionId`, its
 * start, pitch and index), so the same project always plays the same notes; a copied region draws again.
 */
export function notePlays(regionId: string, n: StudioNote, index: number): boolean {
  if (n.pr === undefined || n.pr >= 1) return true;
  if (n.pr <= 0) return false;
  return unit(`${regionId}|${n.t.toFixed(6)}|${n.p}|${index}`) < n.pr;
}
