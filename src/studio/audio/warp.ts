// Time and pitch maps for audio regions (3.0, Phase 9, FEATURES.md F9.1 and F9.3). Pure: no DOM, no audio.
//
// An audio region that follows the tempo, or has warp markers, places each moment of its source recording on a
// beat. Warp markers pin a source time (seconds) to a beat counted from the region start; between markers the beats
// run evenly, and outside them at the clip's own tempo (`bpm`). The project's tempo map then turns beats into
// seconds, so the clip follows tempo changes and ramps. The stretched result is baked into a new clip (see
// process.ts), which is what playback and the offline render both play.
import type { AudioClipRef, Region } from '../model';
import { tempoOf, type TimedProject } from '../tempo';
import type { FlexEdit } from './flex';

export interface WarpMarker {
  /** seconds in the source recording */
  s: number;
  /** beats from the region start */
  b: number;
}

/** What is done to a clip's audio, kept beside the untouched source (`AudioClipRef.src`). */
export interface AudioFlex {
  /** the recording's own tempo; set together with `warp`, the clip follows the project tempo */
  bpm?: number;
  /** warp markers, sorted by `s` (and by `b`); at least one when the clip follows the tempo */
  warp?: WarpMarker[];
  /** pitch shift in semitones (-24..24) */
  semis?: number;
  /** keep the voice's formants (its vowel colour) when shifting */
  formant?: boolean;
  /** Flex-Pitch note edits (src/studio/audio/flex.ts), applied before the pitch shift and tempo follow */
  notes?: FlexEdit[];
}

/** One piece of the output: from output second `o`, read the source from second `i` at speed `rate`. */
export interface TimeSegment { o: number; i: number; rate: number }

export const follows = (f: AudioFlex | undefined): boolean => !!f && !!f.warp?.length && !!f.bpm && f.bpm > 0;

/** Clean markers: finite, sorted by source time, strictly increasing in both source time and beat. */
export function cleanMarkers(ms: WarpMarker[]): WarpMarker[] {
  const out: WarpMarker[] = [];
  for (const m of [...ms].filter((x) => Number.isFinite(x.s) && Number.isFinite(x.b)).sort((a, b) => a.s - b.s)) {
    const last = out[out.length - 1];
    if (last && (m.s <= last.s + 1e-4 || m.b <= last.b + 1e-4)) continue;
    out.push({ s: m.s, b: m.b });
  }
  return out;
}

/** Beat (from the region start) where source second `s` plays. */
export function beatOfSource(f: AudioFlex, s: number): number {
  const ms = cleanMarkers(f.warp ?? []);
  const perSec = (f.bpm ?? 60) / 60;
  if (!ms.length) return s * perSec;
  if (s <= ms[0].s) return ms[0].b + (s - ms[0].s) * perSec;
  const last = ms[ms.length - 1];
  if (s >= last.s) return last.b + (s - last.s) * perSec;
  let k = 0;
  while (ms[k + 1].s < s) k++;
  const a = ms[k], z = ms[k + 1];
  return a.b + ((s - a.s) / (z.s - a.s)) * (z.b - a.b);
}

/** Source second that plays at beat `b` (from the region start): the inverse of beatOfSource. */
export function sourceOfBeat(f: AudioFlex, b: number): number {
  const ms = cleanMarkers(f.warp ?? []);
  const perSec = (f.bpm ?? 60) / 60;
  if (!ms.length) return b / perSec;
  if (b <= ms[0].b) return ms[0].s + (b - ms[0].b) / perSec;
  const last = ms[ms.length - 1];
  if (b >= last.b) return last.s + (b - last.b) / perSec;
  let k = 0;
  while (ms[k + 1].b < b) k++;
  const a = ms[k], z = ms[k + 1];
  return a.s + ((b - a.b) / (z.b - a.b)) * (z.s - a.s);
}

/**
 * The output timeline of a clip that follows the tempo: output second (0 = the baked clip's first sample) for each
 * source second, sampled at the markers and every `step` source seconds, merged where the speed does not change.
 * Returns the segments, the output length, and the output second that plays at the region start.
 */
export function timeMap(p: TimedProject, region: Pick<Region, 'start'>, f: AudioFlex, duration: number, step = 0.25): { segments: TimeSegment[]; length: number; atRegionStart: number } {
  const T = tempoOf(p);
  const abs = (s: number) => T.secAt(region.start + beatOfSource(f, s));
  const zero = abs(0);
  const xs = new Set<number>([0, duration]);
  for (let s = step; s < duration; s += step) xs.add(Math.round(s * 1e6) / 1e6);
  for (const m of cleanMarkers(f.warp ?? [])) if (m.s > 0 && m.s < duration) xs.add(m.s);
  const pts = [...xs].sort((a, b) => a - b).map((s) => ({ s, o: abs(s) - zero }));
  const segments: TimeSegment[] = [];
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k], z = pts[k + 1];
    const rate = (z.s - a.s) / Math.max(1e-9, z.o - a.o);
    const prev = segments[segments.length - 1];
    if (prev && Math.abs(prev.rate - rate) < 1e-6 * Math.max(1, rate)) continue;
    segments.push({ o: a.o, i: a.s, rate });
  }
  return { segments, length: pts[pts.length - 1].o, atRegionStart: T.secAt(region.start) - zero };
}

/** Move a clip's warp markers when its region's start moves by `dBeats` while the audio stays in place (a trim or a split). */
export function shiftFlexStart(f: AudioFlex | undefined, dBeats: number): AudioFlex | undefined {
  if (!f?.warp?.length || !dBeats) return f;
  return { ...f, warp: f.warp.map((m) => ({ ...m, b: m.b - dBeats })) };
}

/** Output second for source second `s`, from the merged segments. */
export function outputOf(segments: TimeSegment[], s: number): number {
  let k = 0;
  while (k + 1 < segments.length && segments[k + 1].i <= s) k++;
  const g = segments[k];
  return g.o + (s - g.i) / g.rate;
}

/** A short, stable text key of everything a clip's processing depends on; equal keys give the same audio. */
export function recipeKey(p: TimedProject, region: Pick<Region, 'start'>, a: Pick<AudioClipRef, 'src' | 'tune' | 'flex' | 'clipId'>): string {
  const f = a.flex ?? {};
  const time = follows(f)
    // the tempo map only matters to a clip that follows it
    ? { start: region.start, bpm: p.bpm, map: (p.tempoMap ?? []).map((x) => [x.beat, x.bpm, x.ramp ? 1 : 0]), warp: cleanMarkers(f.warp ?? []).map((m) => [m.s, m.b]), cb: f.bpm }
    : null;
  const parts = { src: a.src?.clipId ?? a.clipId, tune: a.tune ?? null, semis: f.semis ?? 0, formant: !!f.formant, notes: (f.notes ?? []).map((e) => [e.t0, e.t1, e.shift, e.flatten ?? 0]), time };
  return fnv(JSON.stringify(parts));
}

function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/** Does this clip need processing at all (a tune, a pitch shift, or a tempo follow)? */
export function isProcessed(a: Pick<AudioClipRef, 'tune' | 'flex'>): boolean {
  return !!a.tune || !!a.flex?.semis || !!a.flex?.notes?.length || follows(a.flex);
}
