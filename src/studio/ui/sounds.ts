// Helpers shared by the sound browser, the instrument editor, the sampler editor and the track picker.
import { useMemo } from 'react';
import { useLibrary, userPresetPatch } from '../library/library';
import type { UserPreset } from '../library/presetIO';
import type { UserLookup } from '../instruments/pick';
import { getKit } from '../instruments/kits';
import { samplerPads } from '../instruments/sampler';
import { projectSamples } from '../engine';
import type { Patch, StudioHit, StudioNote, Track } from '../model';
import { useStudio } from '../store';

export function lookupFrom(presets: readonly UserPreset[]): UserLookup {
  const map = new Map(presets.map((p) => [p.id, p]));
  return (id) => {
    const p = map.get(id);
    return p ? { patch: userPresetPatch(p), kind: p.kind, range: p.range } : undefined;
  };
}

/** Lookup of the library's user and pack presets, for the pure picker helpers. */
export function useUserLookup(): UserLookup {
  const presets = useLibrary((s) => s.presets);
  return useMemo(() => lookupFrom(presets), [presets]);
}

export const userLookupNow = (): UserLookup => lookupFrom(useLibrary.getState().presets);

/** How each engine makes its sound, in plain words (shown in the browser so nobody mistakes synthesis for recordings). */
export const ENGINE_INFO: Record<string, string> = {
  piano: 'Physical model (modal strings, hammer, soundboard), rendered to memory before playback',
  epiano: 'Modelled electric piano (tine, reed or FM), rendered to memory before playback',
  pluck: 'Plucked-string model (Karplus-Strong with body), rendered to memory before playback',
  mallet: 'Modal bar, tine and bell model, rendered to memory before playback',
  drumkit: 'Synthesised drum kit: every pad is modelled and rendered to memory, no recordings',
  synth: 'Real-time subtractive, FM and wavetable synthesis',
  organ: 'Real-time drawbar and pipe organ synthesis',
  bowed: 'Real-time bowed-string synthesis',
  wind: 'Real-time breath and formant synthesis; choir sounds are vowels only, no words are sung',
  sampler: 'Sample playback of audio files you imported or installed from a sound pack',
  classic: 'Classic 1.4 voice (no adjustable parameters)',
  'classic-drums': 'Classic 1.4 percussion (no adjustable parameters)',
  tanpura: 'Classic 1.4 tanpura drone',
};

/** Pads of a drum sound, in playing order: [low (kick), mid (snare), top (hat)] where the sound has them. */
function drumVoices(patch: Patch | undefined): [string, string, string] {
  if (patch?.engine === 'sampler') {
    const pads = samplerPads(patch.zones ?? []).map((p) => p.id);
    const has = (id: string) => pads.includes(id);
    const low = has('kick') ? 'kick' : pads[0] ?? 'kick';
    const mid = has('snare') ? 'snare' : pads[1] ?? low;
    const top = has('hat') ? 'hat' : pads[2] ?? mid;
    return [low, mid, top];
  }
  if (patch?.engine === 'drumkit') {
    const kit = getKit(typeof patch.params.kit === 'string' ? patch.params.kit : undefined);
    const fam = (f: string, i: number) => (kit.pads.find((p) => p.family === f) ?? kit.pads[Math.min(i, kit.pads.length - 1)]).id;
    return [fam('kick', 0), fam('snare', 1), fam('hat', 2)];
  }
  return ['kick', 'snare', 'hat'];
}

/** A short phrase that shows a sound off: Sa, Pa, upper Sa and a fifth chord, or one bar of a basic beat. */
export function phraseFor(t: Track, tonicMidi: number, range: [number, number]): { notes?: StudioNote[]; hits?: StudioHit[] } {
  if (t.kind === 'drums') {
    const [low, mid, top] = drumVoices(t.patch);
    const beat: [number, string, number][] = [[0, low, 0.95], [0.5, top, 0.55], [1, mid, 0.85], [1.5, top, 0.5], [2, low, 0.9], [2.5, low, 0.6], [3, mid, 0.9], [3.5, top, 0.6]];
    return { hits: beat.map(([t0, s, v]) => ({ t: t0, s, v })) };
  }
  const [lo, hi] = range;
  let m = Math.round(tonicMidi);
  while (m + 12 > hi && m - 12 >= lo) m -= 12;
  while (m < lo) m += 12;
  const n = (t0: number, p: number, d: number, v: number): StudioNote => ({ t: t0, p, d, v });
  return { notes: [n(0, m, 0.45, 0.8), n(0.5, m + 7, 0.45, 0.75), n(1, m + 12, 0.9, 0.85), n(2, m, 1.8, 0.7), n(2, m + 7, 1.8, 0.65), n(2, m + 12, 1.8, 0.65)] };
}

/** Samples the open project uses, including in its undo history (so undo never brings back a deleted sample). */
export function projectSampleRefs(): Set<string> {
  const s = useStudio.getState();
  return new Set([s.project, ...s.past, ...s.future].flatMap((p) => projectSamples(p)));
}

export function fmtBytes(n: number): string {
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`;
}

export function fmtSecs(s: number): string {
  return s >= 60 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}` : `${s.toFixed(s < 10 ? 2 : 1)} s`;
}

/** Read files chosen in a file input as bytes. */
export async function readFiles(list: FileList | File[]): Promise<{ name: string; type: string; bytes: Uint8Array }[]> {
  return Promise.all([...list].map(async (f) => ({ name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) })));
}
