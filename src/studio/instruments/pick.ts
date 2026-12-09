// Choosing a track's instrument: a factory preset or one of the classic 1.4 voices.
// Pure helpers shared by the track-header picker and the tests.
import { INSTRUMENTS } from '../../engine/voices';
import type { Track } from '../model';
import { getKit } from './kits';
import { getPreset, presetPatch } from './presets';

/** The 1.4 voices stay selectable, so old arrangements can be reproduced exactly. */
export const CLASSIC_VOICES: { id: string; name: string }[] = [
  ...Object.values(INSTRUMENTS).map((i) => ({ id: i.id, name: i.name })),
  { id: 'tanpura', name: 'Tanpura (drone)' },
];

/**
 * Picker value for a track: "p:<preset id>" for a factory preset, "c:<voice id>" for a classic voice
 * ("c:" alone is the classic percussion of a drum track), or "x:" for a patch that is not a factory preset.
 */
export function pickerValue(t: Track): string {
  if (!t.patch) return t.kind === 'drums' ? 'c:' : `c:${t.instrument}`;
  return getPreset(t.patch.id) ? `p:${t.patch.id}` : 'x:';
}

/**
 * Apply a picker value to a track. A classic choice removes the patch, so the track plays exactly as it did in 1.4;
 * `instrument` is kept when a preset is chosen, so a 1.4 build opening the project still hears its classic voice.
 * Kits only go on drum tracks and melodic presets only on instrument tracks; anything else leaves the track unchanged.
 */
export function applyPick(t: Track, value: string): Track {
  if (value.startsWith('p:')) {
    const p = getPreset(value.slice(2));
    if (!p || (p.category === 'Drums') !== (t.kind === 'drums')) return t;
    return { ...t, patch: presetPatch(p) };
  }
  if (value.startsWith('c:')) {
    const voice = value.slice(2);
    if (t.kind === 'instrument' && !CLASSIC_VOICES.some((v) => v.id === voice)) return t;
    const next: Track = { ...t };
    delete next.patch;
    if (t.kind === 'instrument') next.instrument = voice;
    return next;
  }
  return t;
}

/** What to audition after a choice: the project tonic moved by octaves into the instrument's range, or the kit's kick. */
export function auditionOf(t: Track, tonicMidi: number): number | string {
  if (t.kind === 'drums') {
    if (t.patch?.engine !== 'drumkit') return 'kick';
    const id = t.patch.params.kit;
    const kit = getKit(typeof id === 'string' ? id : undefined);
    return (kit.pads.find((p) => p.family === 'kick') ?? kit.pads[0]).id;
  }
  const [lo, hi] = (t.patch && getPreset(t.patch.id)?.range) || [48, 84];
  let m = Math.round(tonicMidi);
  while (m > hi) m -= 12;
  while (m < lo) m += 12;
  return m > hi ? Math.round((lo + hi) / 2) : m;
}
