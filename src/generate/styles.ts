// Style presets: each one sets tempo, tala, instruments, percussion, harmony and melodic character. Since 3.0 the
// settings live in the style profiles (data); this module gives the 2.0 generator its typed view of them.
import type { Kit } from './rhythm';
import { PROFILES } from '../compose/styles/profiles';

export type StyleId = 'classical' | 'film80s' | 'synth90s' | 'kuthu' | 'romantic' | 'devotional' | 'lofi' | 'meditation' | 'modernPop' | 'edm' | 'trap' | 'indie' | 'cinematic' | 'rnb'
  | 'tKuthu' | 'tGaana' | 'tMelody' | 'tMass' | 'tRap' | 'tIndie' | 'tSoup' | 'tFolk' | 'tRetro'
  | 'teMass' | 'teFolk' | 'teMelody'
  | 'c26Anthem' | 'c26Melody' | 'c26Bounce' | 'c26Bgm' | 'c26Sad' | 'c26RapHook';
export type StyleGroup = 'cinema26' | 'tamil' | 'telugu' | 'modern' | 'retro' | 'traditional';

export const STYLE_GROUPS: { id: StyleGroup; name: string; blurb: string }[] = [
  { id: 'cinema26', name: 'Cinema 2026', blurb: 'Current South Indian film sounds: chant anthems, minimal melodies, bounce dance numbers, hero BGM, sad songs and rap with a sung hook' },
  { id: 'tamil', name: 'Tamil 2020s', blurb: 'Kuthu anthems, gaana, soft melodies, mass BGM, Tamil rap and indie' },
  { id: 'telugu', name: 'Telugu', blurb: 'Mass beats, janapadam folk with dappu, and soft Telugu film melodies' },
  { id: 'modern', name: 'Modern (2010s – today)', blurb: 'Current film pop, EDM, trap, indie and cinematic sounds' },
  { id: 'retro', name: 'Retro film', blurb: 'The 80s and 90s film-song sound, folk dance and 6/8 romance' },
  { id: 'traditional', name: 'Traditional & calm', blurb: 'Carnatic concert, devotional and meditation' },
];
export type Harmony = 'none' | 'drone' | 'chords';
export type BassStyle = 'none' | 'root' | 'walking' | 'syncopated' | 'pulse' | 'kuthu';
export type CounterStyle = 'none' | 'shadow' | 'fills' | 'response';
export type Structure = 'short' | 'full' | 'loop' | 'classical' | 'ambient';
export type GamakaStyle = 'carnatic' | 'film' | 'western';
export type Register = 'low' | 'mid' | 'high';

export interface Style {
  id: StyleId;
  name: string;
  blurb: string;
  group: StyleGroup;
  /** One plain-language line: what it sounds like / where you would hear it. */
  feel: string;
  bpm: [number, number, number];
  tala: string;
  kit: Kit;
  density: number;
  gamaka: number;
  gamakaStyle: GamakaStyle;
  harmony: Harmony;
  bass: BassStyle;
  arp: boolean;
  counter: CounterStyle;
  instruments: { lead: string; counter: string; pad: string; bass: string; arp: string };
  drone: boolean;
  structure: Structure;
  reverb: number;
  swing: number;
  register: Register;
  bells?: boolean;
}

/**
 * The styles, read from the style profiles (src/compose/styles/profiles/*.json, FEATURES.md F7.1). Each profile keeps
 * this generator's settings in its `legacy` block, unchanged from when they were written here as code, so generator
 * versions 1 and 2 give the same songs for the same seeds (tests/styles.test.ts and the fingerprint tests check it).
 */
export const STYLES: Record<StyleId, Style> = Object.fromEntries(
  PROFILES.filter((p) => p.legacy).map((p) => [p.id, { id: p.id as StyleId, group: p.group as StyleGroup, feel: p.feel, name: p.name, blurb: p.blurb, ...p.legacy! }]),
) as Record<StyleId, Style>;

export const STYLE_LIST = Object.values(STYLES);
export const stylesIn = (g: StyleGroup) => STYLE_LIST.filter((s) => s.group === g);
