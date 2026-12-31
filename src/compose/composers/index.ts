// The 3.0 composers (players), one per role (FEATURES.md F6.3). Each is a pure function (ctx, params, rng) -> TrackPart.
import type { Rng } from '../../generate/rng';
import type { MusicalContext, Range } from '../context';
import type { ComposerId, PlayerParams, TrackPart } from '../part';
import { BASS_STYLES, composeBass } from './bass';
import { composeDrums, DRUM_STYLES } from './drums';
import { composeFills, FILL_STYLES } from './fills';
import { composeGuitar, GUITAR_RANGE, GUITAR_STYLES } from './guitar';
import { composeKeys, KEYS_RANGE, KEYS_STYLES } from './keys';
import { composeCounter, composeHook, composeMelody, COUNTER_STYLES, HOOK_STYLES, MELODY_STYLES } from './melody';
import { composePerc, PERC_STYLES } from './perc';
import { composeStrings, STRINGS_RANGE, STRINGS_STYLES } from './strings';
import { WORLD_BASS_STYLES, WORLD_COUNTER_STYLES, WORLD_HOOK_STYLES, WORLD_KEYS_STYLES, WORLD_MELODY_STYLES, WORLD_PERC_STYLES, WORLD_STYLES } from './world';

export interface ComposerInfo {
  id: ComposerId;
  label: string;
  /** notes for instrument tracks, hits for drum tracks */
  kind: 'notes' | 'hits';
  /** one note at a time */
  mono: boolean;
  /** the range every note stays in, semitones from Sa; null = the section's register plan (lead or counter) */
  range: Range | null;
  styles: readonly { id: string; label: string }[];
  defaults: { style: string; complexity: number; intensity: number };
  compose: (ctx: MusicalContext, params: PlayerParams, rng: Rng) => TrackPart;
}

type Compose = ComposerInfo['compose'];
/** A player with its world styles (3.0, Phase 15): those have their own functions, every other style is the player's own. */
const withWorld = (id: ComposerId, own: Compose): Compose => (ctx, params, rng) => (WORLD_STYLES[`${id}/${params.style}`] ?? own)(ctx, params, rng);

export const COMPOSERS: Record<ComposerId, ComposerInfo> = {
  melody: { id: 'melody', label: 'Melody', kind: 'notes', mono: true, range: null, styles: [...MELODY_STYLES, ...WORLD_MELODY_STYLES], defaults: { style: 'film', complexity: 0.5, intensity: 0.6 }, compose: withWorld('melody', composeMelody) },
  hook: { id: 'hook', label: 'Hook', kind: 'notes', mono: true, range: null, styles: [...HOOK_STYLES, ...WORLD_HOOK_STYLES], defaults: { style: 'loop4', complexity: 0.4, intensity: 0.7 }, compose: withWorld('hook', composeHook) },
  counter: { id: 'counter', label: 'Counter-melody', kind: 'notes', mono: true, range: null, styles: [...COUNTER_STYLES, ...WORLD_COUNTER_STYLES], defaults: { style: 'answer', complexity: 0.4, intensity: 0.5 }, compose: withWorld('counter', composeCounter) },
  bass: { id: 'bass', label: 'Bass', kind: 'notes', mono: true, range: { lo: -36, hi: -5 }, styles: [...BASS_STYLES, ...WORLD_BASS_STYLES], defaults: { style: 'player', complexity: 0.4, intensity: 0.6 }, compose: withWorld('bass', composeBass) },
  keys: { id: 'keys', label: 'Keys', kind: 'notes', mono: false, range: KEYS_RANGE, styles: [...KEYS_STYLES, ...WORLD_KEYS_STYLES], defaults: { style: 'player', complexity: 0.3, intensity: 0.5 }, compose: withWorld('keys', composeKeys) },
  guitar: { id: 'guitar', label: 'Guitar', kind: 'notes', mono: false, range: GUITAR_RANGE, styles: GUITAR_STYLES, defaults: { style: 'strum', complexity: 0.5, intensity: 0.6 }, compose: composeGuitar },
  strings: { id: 'strings', label: 'Strings', kind: 'notes', mono: false, range: STRINGS_RANGE, styles: STRINGS_STYLES, defaults: { style: 'section', complexity: 0.3, intensity: 0.5 }, compose: composeStrings },
  drums: { id: 'drums', label: 'Drums', kind: 'hits', mono: false, range: null, styles: DRUM_STYLES, defaults: { style: 'pop', complexity: 0.4, intensity: 0.6 }, compose: composeDrums },
  perc: { id: 'perc', label: 'Indian percussion', kind: 'hits', mono: false, range: null, styles: [...PERC_STYLES, ...WORLD_PERC_STYLES], defaults: { style: 'mridangam', complexity: 0.5, intensity: 0.6 }, compose: withWorld('perc', composePerc) },
  fills: { id: 'fills', label: 'Transitions', kind: 'hits', mono: false, range: null, styles: FILL_STYLES, defaults: { style: 'kit', complexity: 0.5, intensity: 0.6 }, compose: composeFills },
};

/** What a track written by a player is called: its player, or what a world style stands for (gongs are not a bass). */
export function partLabel(composer: ComposerId, style: string): string {
  const world: Record<string, string> = { 'perc/iqa': 'Percussion', 'perc/kendang': 'Drum', 'bass/gongan': 'Gongs', 'keys/bonang': 'Elaboration', 'melody/balungan': 'Skeleton melody', 'counter/heterophony': 'Second voice', 'hook/heterophony': 'Third voice' };
  return world[`${composer}/${style}`] ?? COMPOSERS[composer].label;
}

export { classicBass, toClassic, type ClassicChord, type ClassicBassStyle } from './bass';
export { voiceLead } from './keys';
export { guitarShape } from './guitar';
export { SOLKATTU } from './perc';
export { fillSpans, fillBar, inFours } from './drums';
