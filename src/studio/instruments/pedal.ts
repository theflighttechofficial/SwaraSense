// Sustain pedal played for you on keyboards (piano, electric piano and mallets). There is no recorded pedal
// controller: the patch chooses how the part is pedalled, and at playback each note is held to where the pedal
// would come up. The stored notes are not changed.
//
//   legato: re-pedalled on every new note or chord. A note rings until the next note starts after its release, so
//           detached chords join up without blurring into the next one.
//   bar:    re-pedalled at every bar line. A note rings to the end of its bar (or to its own end, if later), so
//           broken chords and arpeggios ring together within the bar.
//   hold:   held down for the whole region. Every note rings to the end of the region.
//
// Re-striking a key that is still ringing damps it first, as on the instrument (the instrument host does that).
// Staccato notes stay short: the generic staccato is applied after the pedal.

import type { Region, StudioNote, Track } from '../model';

export const PEDAL_MODES = ['off', 'legato', 'bar', 'hold'];
const PEDALLED = new Set(['piano', 'epiano', 'mallet']);

/** How a track is pedalled ("off" for anything without a sustain pedal). */
export function pedalMode(t: Track): string {
  const p = t.patch;
  if (!p || !PEDALLED.has(p.engine)) return 'off';
  const m = p.params.pedal;
  return typeof m === 'string' && PEDAL_MODES.includes(m) ? m : 'off';
}

/**
 * The notes of region `r` (already performed: `notes`) as pedalled. `nextBar(beat)` is the project beat where the
 * bar after the one containing `beat` starts. Returns `notes` itself when the track is not pedalled.
 */
export function pedalNotes(t: Track, r: Region, notes: StudioNote[], nextBar: (beat: number) => number): StudioNote[] {
  const mode = pedalMode(t);
  if (mode === 'off' || !notes.length) return notes;
  const onsets = mode === 'legato' ? [...new Set(notes.map((n) => n.t))].sort((a, b) => a - b) : [];
  return notes.map((n) => {
    const end = n.t + n.d;
    let up: number;
    if (mode === 'hold') up = r.length;
    else if (mode === 'bar') up = nextBar(r.start + n.t) - r.start;
    else {
      // the first onset at or after the release; the last notes ring to the end of the region
      up = r.length;
      for (const o of onsets) if (o >= end - 1e-6) { up = o; break; }
    }
    return up > end + 1e-6 ? { ...n, d: up - n.t } : n;
  });
}
