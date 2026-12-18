// Flex-Pitch-style note editing of monophonic audio (3.0, Phase 9, FEATURES.md F9.2). Pure: no DOM, no audio.
//
// A YIN pitch track (src/studio/tune.ts detectPitch) is cut into notes at silences and where the voice settles on
// a new pitch. A note's centre is the median of its pitch, so a gamaka (a kampita shake, a jaru slide) moves around
// the centre without moving it. Editing a note moves its centre (`shift`) and leaves the gamaka's shape alone, unless
// `flatten` pulls the pitch toward the centre. Edits are kept by time range, so they survive a fresh pitch track.
import type { PitchTrack } from '../tune';
import { nearestAllowed } from '../tune';

export interface FlexNote {
  /** first and last pitch frame (inclusive) */
  i0: number;
  i1: number;
  /** start and end, seconds in the clip */
  t0: number;
  t1: number;
  /** centre pitch, MIDI (fractional: 56.6 is 40 cents below A3) */
  centre: number;
}

export interface FlexEdit {
  t0: number;
  t1: number;
  /** semitones added to the note */
  shift: number;
  /** 0..1: how far the pitch is pulled toward its centre (1 = a straight line, no gamaka) */
  flatten?: number;
}

const midiOf = (f: number) => 69 + 12 * Math.log2(f / 440);

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Notes of a pitch track. A note ends at an unvoiced gap, or where the slow pitch line (a median over `smoothSec`)
 * stays more than `jump` semitones from the note's centre for `holdSec`. Notes shorter than `minSec` join the note
 * before them.
 */
export function segmentNotes(track: PitchTrack, opts: { smoothSec?: number; jump?: number; holdSec?: number; minSec?: number } = {}): FlexNote[] {
  const { hop, f0 } = track;
  const n = f0.length;
  const w = Math.max(1, Math.round((opts.smoothSec ?? 0.15) / hop / 2));
  const jump = opts.jump ?? 0.75;
  const hold = Math.max(1, Math.round((opts.holdSec ?? 0.06) / hop));
  const minN = Math.max(1, Math.round((opts.minSec ?? 0.08) / hop));
  const m = Array.from(f0, (f) => (f > 0 ? midiOf(f) : NaN));
  // slow pitch line: median of the voiced frames around each frame
  const slow = m.map((_, i) => {
    const xs: number[] = [];
    for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) if (!Number.isNaN(m[k])) xs.push(m[k]);
    return xs.length ? median(xs) : NaN;
  });
  const cuts: [number, number][] = [];
  let i = 0;
  while (i < n) {
    if (Number.isNaN(m[i])) { i++; continue; }
    const start = i;
    const seen: number[] = [];
    let away = 0;
    while (i < n && !Number.isNaN(m[i])) {
      seen.push(slow[i]);
      const centre = median(seen.slice(-Math.max(hold * 4, 1)));
      if (Math.abs(slow[i] - centre) > jump && seen.length > hold) {
        away++;
        if (away >= hold) { i -= hold - 1; break; }
      } else away = 0;
      i++;
    }
    cuts.push([start, i - 1]);
  }
  // join short pieces to the note before (or after, for the first)
  const joined: [number, number][] = [];
  for (const c of cuts) {
    const prev = joined[joined.length - 1];
    if (prev && c[1] - c[0] + 1 < minN && c[0] - prev[1] <= 2) prev[1] = c[1];
    else joined.push([...c]);
  }
  if (joined.length > 1 && joined[0][1] - joined[0][0] + 1 < minN && joined[1][0] - joined[0][1] <= 2) { joined[1][0] = joined[0][0]; joined.shift(); }
  return joined.filter(([a, b]) => b - a + 1 >= minN).map(([a, b]) => {
    const xs: number[] = [];
    for (let k = a; k <= b; k++) if (!Number.isNaN(m[k])) xs.push(m[k]);
    return { i0: a, i1: b, t0: a * hop, t1: (b + 1) * hop, centre: median(xs) };
  });
}

/** The shift that puts each note's centre on the nearest allowed note (the raga's, or any of the 12). */
export function fixDrift(notes: FlexNote[], tonicMidi: number, pcs: number[] | null): FlexEdit[] {
  return notes.map((x) => ({ t0: x.t0, t1: x.t1, shift: nearestAllowed(x.centre, tonicMidi, pcs) - x.centre }));
}

/**
 * Per-frame pitch change in semitones for the edits. Inside an edit: `shift`, plus `flatten` x (centre - pitch).
 * Each edit fades in and out over `fadeSec` (raised cosine) so a moved note does not click or jump.
 */
export function flexCurve(track: PitchTrack, edits: FlexEdit[], fadeSec = 0.02): Float32Array {
  const { hop, f0 } = track;
  const n = f0.length;
  const out = new Float32Array(n);
  const fadeN = Math.max(1, Math.round(fadeSec / hop));
  for (const e of edits) {
    const a = Math.max(0, Math.round(e.t0 / hop)), b = Math.min(n - 1, Math.round(e.t1 / hop) - 1);
    if (b < a) continue;
    const xs: number[] = [];
    for (let k = a; k <= b; k++) if (f0[k] > 0) xs.push(midiOf(f0[k]));
    const centre = xs.length ? median(xs) : 0;
    const flat = Math.max(0, Math.min(1, e.flatten ?? 0));
    for (let k = Math.max(0, a - fadeN); k <= Math.min(n - 1, b + fadeN); k++) {
      const edge = k < a ? (k - (a - fadeN)) / fadeN : k > b ? ((b + fadeN) - k) / fadeN : 1;
      const g = 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, edge)));
      const f = f0[k] > 0 && k >= a && k <= b ? flat * (centre - midiOf(f0[k])) : 0;
      out[k] += g * (e.shift + f);
    }
  }
  return out;
}

/** Edits merged by time range: a new edit replaces the old ones it overlaps. */
export function setEdit(edits: FlexEdit[], e: FlexEdit): FlexEdit[] {
  const keep = edits.filter((x) => x.t1 <= e.t0 + 1e-6 || x.t0 >= e.t1 - 1e-6);
  const clean = Math.abs(e.shift) < 1e-4 && !e.flatten;
  return (clean ? keep : [...keep, e]).sort((a, b) => a.t0 - b.t0);
}
