// The tuning of a Studio project (Phase 15): its cents table, worked out once per project value, and how far a note is
// from equal temperament. The engine adds the cents when a note plays (engine.ts, instruments/host.ts), the MIDI and
// MusicXML exports write them. Pure.
import { getRaga } from '../theory/ragas';
import { isEqual, offsetOf, tuningTable, type Tuning, type TuningMode } from '../theory/tuning';
import type { Project, StudioNote } from './model';

const cache = new WeakMap<object, readonly number[] | null>();

/** Cents per semitone above Sa, or null when the project plays in equal temperament. */
export function tuningOf(p: Pick<Project, 'ragaId' | 'tuning'>): readonly number[] | null {
  let t = cache.get(p);
  if (t === undefined) {
    const table = tuningTable(getRaga(p.ragaId), p.tuning);
    t = isEqual(table) ? null : table;
    cache.set(p, t);
  }
  return t;
}

/** The tuning a project uses: its own choice, or what its scale brings. */
export function tuningModeOf(p: Pick<Project, 'ragaId' | 'tuning'>): TuningMode {
  return p.tuning?.mode ?? (getRaga(p.ragaId).cents ? 'scale' : 'equal');
}

/** Cents a MIDI note is away from equal temperament in this project. */
export function centsOf(p: Pick<Project, 'ragaId' | 'tuning' | 'tonicMidi'>, midi: number): number {
  const t = tuningOf(p);
  return t ? offsetOf(t, midi, p.tonicMidi) : 0;
}

/**
 * A note ready to play in the project's tuning: the cents to add to its own pitch, and its gamaka reaching for the
 * neighbouring swara where that one is tuned. The note itself comes back unchanged in equal temperament.
 */
export function tunedNote(p: Pick<Project, 'ragaId' | 'tuning' | 'tonicMidi'>, n: StudioNote): { n: StudioNote; cents: number } {
  const t = tuningOf(p);
  if (!t) return { n, cents: 0 };
  const cents = offsetOf(t, n.p, p.tonicMidi);
  const ref = n.g?.ref;
  if (ref === undefined) return { n, cents };
  const d = (offsetOf(t, ref, p.tonicMidi) - cents) / 100;
  return { n: d ? { ...n, g: { ...n.g!, ref: ref + d } } : n, cents };
}

/** The raga's notes in semitones above Sa where the project tunes them (whole numbers in equal temperament): what auto-tune, Flex-Pitch and harmony voices aim at. */
export function tunedPcs(p: Pick<Project, 'ragaId' | 'tuning'>): number[] {
  const t = tuningOf(p);
  const notes = getRaga(p.ragaId).notes;
  return t ? notes.map((n) => n + t[((n % 12) + 12) % 12] / 100) : notes;
}

/** The project with another tuning; `undefined` goes back to the scale's own. */
export function withTuning(p: Project, t: Tuning | undefined): Project {
  const out: Project = { ...p };
  if (t) out.tuning = t; else delete out.tuning;
  return out;
}
