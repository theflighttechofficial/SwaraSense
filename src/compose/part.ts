// Players (FEATURES.md F6.3, F6.4): what a composer writes (a TrackPart), the settings a track keeps for its player,
// and the four intelligence levels. Pure: no Web Audio, no DOM.
import type { Hit, NoteEv } from '../generate/types';

/** Version of the 3.0 composers. Versions 1 and 2 are the 2.0 generator (src/generate), which stays frozen. */
export const COMPOSER_VERSION = 3;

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
}

/** A track's player, stored in the project (Track.player) so the part can be written again with the same seed. */
export interface PlayerSettings extends PlayerParams {
  composer: ComposerId;
  seed: number;
  version: number;
  level: Level;
  /** a locked track is never rewritten by "Write all parts" */
  locked?: boolean;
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
  };
}

/** Child seed i of a seed (murmur3 finaliser): the candidates of the Expert and Creative levels. */
export function childSeed(seed: number, i: number): number {
  let h = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0 || 1;
}
