// Players (FEATURES.md F6.3, F6.4): what a composer writes (a TrackPart), the settings a track keeps for its player,
// and the four intelligence levels. Pure: no Web Audio, no DOM.
import type { Hit, NoteEv } from '../generate/types';
import type { PersonalPrior } from './personal';

/**
 * Version of the 3.0 composers. Versions 1 and 2 are the 2.0 generator (src/generate), which stays frozen; 3 is the
 * first with players. 4 (Phase 17): the counter-melody that answers in the gaps also answers a tune that never rests, and
 * the fills of a loop lead back into its start. 5 (Phase 17): slow tunes move (composers/slow.ts), every tune breathes
 * between its phrases, the bass plays the note under a slash chord, the theme of a gamelan cue returns in its climax, and
 * a new song gets chords of its own before it has a tune (chords/progression.ts).
 * A player keeps the version it was made with (PlayerSettings.version), so its part can always be written again.
 */
export const COMPOSER_VERSION = 5;

export type ComposerId = 'melody' | 'hook' | 'counter' | 'bass' | 'keys' | 'guitar' | 'strings' | 'drums' | 'perc' | 'fills';
export const COMPOSER_IDS: readonly ComposerId[] = ['melody', 'hook', 'counter', 'bass', 'keys', 'guitar', 'strings', 'drums', 'perc', 'fills'];

/**
 * Simple: a fixed pattern (no random choices, so every seed gives the same part). Musical: the composer's rules.
 * Expert: the best of several candidates by the scorer. Creative: Expert plus a bonus for sounding different.
 */
export type Level = 'simple' | 'musical' | 'expert' | 'creative';
export const LEVELS: readonly Level[] = ['simple', 'musical', 'expert', 'creative'];

/** A note of a part: semitones from Sa, beats from the song start; `a` is a Studio articulation (mute, stacc, trem...). */
export interface PartNote extends NoteEv {
  a?: string;
  /** Phase 13: the syllable sung on the note ("kaa-" when its word goes on, "_" when the one before is held) */
  ly?: string;
}

export interface TrackPart {
  composer: ComposerId;
  style: string;
  notes: PartNote[];
  hits: Hit[];
  /** spans (beats) where the part plays a fill, for the arrangement view and the tests */
  fills: { from: number; to: number }[];
}

/** What a composer is asked for. complexity and intensity are 0-1. */
export interface PlayerParams {
  style: string;
  complexity: number;
  intensity: number;
  /** follow the song's chord track (else the player makes its own raga chords) */
  follow: boolean;
  level?: Level;
  /** Phase 13: the user's own style, learned from their songs, and how much it decides (melody, hook, counter-melody) */
  prior?: PersonalPrior;
  /** composer version of the player; absent = 3 */
  version?: number;
}

/** A track's player, stored in the project (Track.player) so the part can be written again with the same seed. */
export interface PlayerSettings extends Omit<PlayerParams, 'prior'> {
  composer: ComposerId;
  seed: number;
  version: number;
  level: Level;
  /** a locked track is never rewritten by "Write all parts" */
  locked?: boolean;
  /** Phase 13: weight 0-1 of the user's own style (src/compose/personal.ts); absent or 0 = the player's own rules only */
  personal?: number;
}

const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** A clean PlayerSettings from stored data, or null when it is not one. Unknown keys are dropped. */
export function parsePlayer(raw: unknown): PlayerSettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!COMPOSER_IDS.includes(r.composer as ComposerId) || typeof r.style !== 'string') return null;
  if (!fin(r.complexity) || !fin(r.intensity) || !fin(r.seed) || !fin(r.version)) return null;
  const level = LEVELS.includes(r.level as Level) ? (r.level as Level) : 'musical';
  return {
    composer: r.composer as ComposerId, style: r.style, complexity: clamp01(r.complexity), intensity: clamp01(r.intensity),
    follow: r.follow !== false, seed: Math.trunc(r.seed) >>> 0, version: Math.trunc(r.version), level,
    ...(r.locked === true ? { locked: true } : {}),
    ...(fin(r.personal) && r.personal > 0 ? { personal: clamp01(r.personal) } : {}),
  };
}

/** Child seed i of a seed (murmur3 finaliser): the candidates of the Expert and Creative levels. */
export function childSeed(seed: number, i: number): number {
  let h = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0 || 1;
}
