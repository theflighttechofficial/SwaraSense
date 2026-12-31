// Harmony voices from a recorded vocal (3.0, Phase 10). Each Flex-Pitch note of the voice is moved a number of raga
// steps up (two steps: the raga's "third" above the sung note; four: its "fifth"), so every harmony note is a note of
// the raga, whatever the raga's shape (five notes or seven, vakra or not). The result is a list of Flex edits that the
// baker applies to a copy of the recording, like any Flex-Pitch edit (pitch-shifted with formants kept).
import { nearestAllowed, type TuneSettings } from '../tune';
import { uid, type Project, type Track } from '../model';
import type { FlexEdit, FlexNote } from './flex';

/**
 * MIDI pitch `steps` raga notes above `m` (below, when negative), `m` being snapped to the raga first. `pcs` are relative
 * to the tonic, and may be fractions when the raga is tuned off equal temperament.
 */
export function ragaStepsUp(m: number, tonicMidi: number, pcs: number[], steps: number): number {
  const scale = [...new Set(pcs.map((x) => ((x % 12) + 12) % 12))].sort((a, b) => a - b);
  if (!scale.length) return Math.round(m) + steps;
  const rel = nearestAllowed(m, tonicMidi, scale) - tonicMidi;
  const oct = Math.floor(rel / 12 + 1e-9);
  const k = scale.findIndex((x) => Math.abs(x - (rel - 12 * oct)) < 1e-6) + steps;
  const n = scale.length;
  return tonicMidi + 12 * (oct + Math.floor(k / n)) + scale[((k % n) + n) % n];
}

/** Flex edits that turn a sung line into its harmony `steps` raga notes higher (negative: lower). */
export function harmonyEdits(notes: FlexNote[], tonicMidi: number, pcs: number[], steps: number): FlexEdit[] {
  return notes.map((x) => ({ t0: x.t0, t1: x.t1, shift: ragaStepsUp(x.centre, tonicMidi, pcs, steps) - x.centre }));
}

export const HARMONY_INTERVALS = [
  { steps: 2, name: 'Third above (2 raga notes up)' },
  { steps: 4, name: 'Fifth above (4 raga notes up)' },
  { steps: -2, name: 'Third below (2 raga notes down)' },
];

/**
 * A harmony track: a copy of a vocal track whose regions play the processed clip moved by `edits` (per region id,
 * Flex edits in clip seconds). The copy starts from the clip as it sounds now, so the source's tuning, pitch shift and
 * tempo follow are in it already; the baker applies the harmony edits.
 */
export function harmonyTrack(p: Project, trackId: string, edits: Record<string, FlexEdit[]>, name: string): { project: Project; id: string } {
  const i = p.tracks.findIndex((t) => t.id === trackId);
  const src = p.tracks[i];
  const id = uid('trk');
  const t: Track = {
    ...src, id, name, armed: false,
    mix: { ...src.mix, volume: src.mix.volume * 0.7, pan: src.mix.pan > 0 ? -0.35 : 0.35, solo: false },
    automation: { volume: [], pan: [] },
    regions: src.regions.filter((r) => r.audio && edits[r.id]?.length).map((r) => {
      const a = r.audio!;
      return {
        id: uid('rgn'), name: `${r.name || 'Voice'} harmony`, start: r.start, length: r.length,
        audio: {
          clipId: a.clipId, offset: a.offset, duration: a.duration, gain: a.gain, fadeIn: a.fadeIn, fadeOut: a.fadeOut,
          ...(a.fadeShape ? { fadeShape: a.fadeShape } : {}), ...(a.peaks ? { peaks: a.peaks } : {}),
          src: { clipId: a.clipId, ratio: 1, semis: 0 }, flex: { notes: edits[r.id] },
        },
      };
    }),
  };
  delete t.input; delete t.vca;
  const tracks = [...p.tracks];
  tracks.splice(i + 1, 0, t);
  return { project: { ...p, tracks }, id };
}

/** Auto-tune every region of every audio track (or the ones listed) with one setting; the baker processes them. */
export function tuneAll(p: Project, s: TuneSettings, trackIds?: string[]): Project {
  const tune = { ...s, ragaId: p.ragaId, tonicMidi: p.tonicMidi, ...(p.tuning ? { tuning: p.tuning } : {}) };
  return {
    ...p,
    tracks: p.tracks.map((t) => (t.kind !== 'audio' || (trackIds && !trackIds.includes(t.id)) ? t : {
      ...t,
      regions: t.regions.map((r) => (!r.audio ? r : { ...r, audio: { ...r.audio, tune, src: r.audio.src ?? { clipId: r.audio.clipId, ratio: 1, semis: 0 }, flex: r.audio.flex ?? {} } })),
    })),
  };
}
