// Original tunes for the Phase 13 tests, written with two strong habits: a figure that repeats a note and then skips a
// raga note upward (S S G G P P...), and a 3+3+2 rhythm. The chords always go Sa, Ma, Pa, Sa.
import { contextFromProfile, PROFILE_BY_ID } from '../../src/compose/styles';
import type { MusicalContext } from '../../src/compose/context';
import { sampleOf, type SongSample } from '../../src/compose/personal';
import { getRaga } from '../../src/theory/ragas';
import type { NoteEv } from '../../src/generate/types';
import { pitchOfDegree } from '../../src/compose/themes';

/** The habit as raga degrees: twice the same note, then two degrees up; down by step at the end of a phrase. */
const FIGURES = [
  [0, 0, 2, 2, 4, 4, 3, 2], [1, 1, 3, 3, 5, 5, 4, 3], [2, 2, 4, 4, 6, 6, 5, 4], [4, 4, 2, 2, 0, 0, 1, 2],
];
/** 3+3+2 in eighths, twice a bar pair: onsets in beats. */
const RHYTHM = [0, 0.75, 1.5, 2, 2.75, 3.5, 4, 5];

export function myTune(raga: string, bars = 32): NoteEv[] {
  const notes = getRaga(raga).notes;
  const out: NoteEv[] = [];
  for (let k = 0; k * 8 < bars * 4; k++) {
    const f = FIGURES[k % FIGURES.length];
    f.forEach((d, i) => { const t = k * 8 + RHYTHM[i]; out.push({ t, d: (RHYTHM[i + 1] ?? 6.5) - RHYTHM[i], p: pitchOfDegree(d, notes), v: 0.7 }); });
  }
  return out;
}

export function songContext(raga: string, seed = 1, profile = 'folkOrchestral80s', version?: number): MusicalContext {
  return contextFromProfile(PROFILE_BY_ID[profile], { raga, seed, version });
}

export function mySong(id: string, raga: string): SongSample {
  const ctx = songContext(raga);
  const chords = [0, 5, 7, 0].flatMap((root, i) => [{ t: i * 8, d: 8, root, quality: root === 5 ? 'maj' : '5', extensions: [] as string[], ragaSafe: true }]);
  return sampleOf({ ...ctx, chordTrack: Array.from({ length: 4 }, (_, k) => chords.map((c) => ({ ...c, t: c.t + 32 * k }))).flat() }, [myTune(raga)], { id, name: `Tune in ${raga}` });
}
