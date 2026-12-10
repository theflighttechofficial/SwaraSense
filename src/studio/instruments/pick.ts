// Choosing a track's instrument: a factory preset, a user or sound-pack preset, or one of the classic 1.4 voices.
// Pure helpers shared by the track-header picker, the sound browser and the tests. User presets live in the sound
// library; callers pass a lookup so these helpers stay independent of storage.
import { INSTRUMENTS } from '../../engine/voices';
import type { ParamValue, Patch, SampleZone, Track } from '../model';
import { getKit } from './kits';
import { getPreset, presetPatch } from './presets';
import { samplerPads } from './sampler';

/** A user or pack preset as the picker needs it. */
export interface UserSound { patch: Patch; kind: 'instrument' | 'drums'; range?: [number, number] }
export type UserLookup = (id: string) => UserSound | undefined;

/** The 1.4 voices stay selectable, so old arrangements can be reproduced exactly. */
export const CLASSIC_VOICES: { id: string; name: string }[] = [
  ...Object.values(INSTRUMENTS).map((i) => ({ id: i.id, name: i.name })),
  { id: 'tanpura', name: 'Tanpura (drone)' },
];

/**
 * Picker value for a track: "p:<preset id>" for a factory preset, "u:<preset id>" for a user or pack preset in the
 * library, "c:<voice id>" for a classic voice ("c:" alone is the classic percussion of a drum track), or "x:" for any
 * other patch (for example a project made on another device whose presets are not in this library).
 */
export function pickerValue(t: Track, user?: UserLookup): string {
  if (!t.patch) return t.kind === 'drums' ? 'c:' : `c:${t.instrument}`;
  if (getPreset(t.patch.id)) return `p:${t.patch.id}`;
  return user?.(t.patch.id) ? `u:${t.patch.id}` : 'x:';
}

/** What a track plays, for labels such as the mixer strip: the sound's name (marked when edited), the classic voice, or "Audio". */
export function soundName(t: Track, user?: UserLookup): string {
  if (t.kind === 'audio') return 'Audio';
  if (!t.patch) return t.kind === 'drums' ? 'Classic percussion' : CLASSIC_VOICES.find((v) => v.id === t.instrument)?.name ?? t.instrument;
  return soundEdited(t, user) ? `${t.patch.name} (edited)` : t.patch.name;
}

/** The preset a track's sound came from (factory or library), if it is still available. */
export function sourceOf(t: Track, user?: UserLookup): { name: string; params: Record<string, ParamValue>; zones?: SampleZone[] } | undefined {
  if (!t.patch) return undefined;
  const f = getPreset(t.patch.id);
  if (f) return { name: f.name, params: f.params };
  const u = user?.(t.patch.id);
  return u ? { name: u.patch.name, params: u.patch.params, ...(u.patch.zones ? { zones: u.patch.zones } : {}) } : undefined;
}

const canon = (o: Record<string, ParamValue>) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));

/** True when a track's sound has been edited away from the preset it was chosen from. */
export function soundEdited(t: Track, user?: UserLookup): boolean {
  const src = sourceOf(t, user);
  if (!src || !t.patch) return false;
  return canon(t.patch.params) !== canon(src.params) || JSON.stringify(t.patch.zones ?? []) !== JSON.stringify(src.zones ?? []);
}

/**
 * Apply a picker value to a track. A classic choice removes the patch, so the track plays exactly as it did in 1.4;
 * `instrument` is kept when a preset is chosen, so a 1.4 build opening the project still hears its classic voice.
 * Kits only go on drum tracks and melodic presets only on instrument tracks; anything else leaves the track unchanged.
 */
export function applyPick(t: Track, value: string, user?: UserLookup): Track {
  if (value.startsWith('u:')) {
    const u = user?.(value.slice(2));
    if (!u || u.kind !== t.kind) return t;
    return { ...t, patch: { ...u.patch, params: { ...u.patch.params }, ...(u.patch.zones ? { zones: u.patch.zones.map((z) => ({ ...z })) } : {}) } };
  }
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

/** Comfortable range of a track's sound: the preset's range, or around the sampled roots of a sampler instrument. */
export function rangeOf(t: Track, user?: UserLookup): [number, number] {
  if (t.patch?.engine === 'sampler' && t.patch.zones?.length) {
    const roots = t.patch.zones.map((z) => z.root);
    return [Math.max(0, Math.min(...roots) - 7), Math.min(127, Math.max(...roots) + 7)];
  }
  return (t.patch && (getPreset(t.patch.id)?.range ?? user?.(t.patch.id)?.range)) || [48, 84];
}

/** What to audition after a choice: the project tonic moved by octaves into the instrument's range, or the kit's kick. */
export function auditionOf(t: Track, tonicMidi: number, user?: UserLookup): number | string {
  if (t.kind === 'drums') {
    if (t.patch?.engine === 'sampler') return samplerPads(t.patch.zones ?? [])[0]?.id ?? 'kick';
    if (t.patch?.engine !== 'drumkit') return 'kick';
    const id = t.patch.params.kit;
    const kit = getKit(typeof id === 'string' ? id : undefined);
    return (kit.pads.find((p) => p.family === 'kick') ?? kit.pads[0]).id;
  }
  const [lo, hi] = rangeOf(t, user);
  let m = Math.round(tonicMidi);
  while (m > hi) m -= 12;
  while (m < lo) m += 12;
  return m > hi ? Math.round((lo + hi) / 2) : m;
}
