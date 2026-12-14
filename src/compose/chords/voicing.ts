// Plain chord voicing for auditioning a chord track and for tests: a bass note and the chord tones above it.
// Composers (Phase 6c) voice chords their own way; this is the neutral "block chord" reading of the track.
import type { NoteEv } from '../../generate/types';
import { bassPc, chordIntervals, type ChordEvent } from './model';

export interface BlockVoicing {
  /** lowest pitch (semitones from Sa) the bass note may take; the bass sits in the octave from here */
  bassFloor?: number;
  /** lowest pitch for the upper chord tones */
  chordFloor?: number;
  velocity?: number;
}

/** Notes (semitones from Sa) for each chord: one bass note, then the chord tones in close position from the root. */
export function blockVoicing(chords: readonly ChordEvent[], o: BlockVoicing = {}): NoteEv[] {
  const bassFloor = o.bassFloor ?? -24, chordFloor = o.chordFloor ?? -7, v = o.velocity ?? 0.6;
  const out: NoteEv[] = [];
  for (const ch of chords) {
    const b = bassFloor + ((bassPc(ch) - bassFloor) % 12 + 12) % 12;
    out.push({ t: ch.t, d: ch.d, p: b, v });
    const root = chordFloor + ((ch.root - chordFloor) % 12 + 12) % 12;
    for (const iv of chordIntervals(ch.quality, ch.extensions)) out.push({ t: ch.t, d: ch.d, p: root + iv, v: v * 0.85 });
  }
  return out;
}
