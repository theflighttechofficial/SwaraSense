// Articulations: how one note is played, stored on the note (`StudioNote.a`) and applied at playback.
//
// Some engines model an articulation themselves (the plucked-string model renders palm mutes, harmonics and slaps as
// different samples; bowed strings change the bow for pizzicato, tremolo, staccato and accents; winds tongue staccato
// and accented notes). Every other engine gets the generic version here, which only changes what a player's hands
// would change for any instrument: how hard (accent, ghost), how long (staccato) and where the note comes from (slide).

import type { Gamaka } from '../../generate/types';
import type { Region, StudioNote, Track } from '../model';

export interface ArticDef {
  label: string;
  /** short mark drawn on the note in the piano roll */
  mark: string;
  help: string;
}

export const ARTICULATIONS: Record<string, ArticDef> = {
  stacc: { label: 'Staccato', mark: '•', help: 'Short and detached: at most 0.12 s, with a quick release' },
  accent: { label: 'Accent', mark: '>', help: 'Played harder: louder, and a firmer attack where the instrument models one' },
  ghost: { label: 'Ghost note', mark: '()', help: 'Played very softly (under half the velocity)' },
  slide: { label: 'Slide in', mark: '/', help: 'Slides into the note from the note before it' },
  mute: { label: 'Palm mute', mark: 'PM', help: 'Damped at the bridge: short, dull and percussive' },
  harm: { label: 'Harmonic', mark: '◇', help: 'Touched lightly over the 12th fret: an octave up, pure and bell-like' },
  slap: { label: 'Slap', mark: 'S', help: 'Thumb slap: a bright, percussive attack' },
  pizz: { label: 'Pizzicato', mark: 'pz', help: 'Plucked with a finger instead of bowed' },
  trem: { label: 'Tremolo', mark: '≡', help: 'Fast repeated bow strokes' },
  flutter: { label: 'Flutter-tongue', mark: 'fl', help: 'Rolled tongue: the tone flutters about 25 times a second' },
};

/** Articulations an engine renders itself (it receives them as the note's `art`). */
const NATIVE: Record<string, string[]> = {
  pluck: ['mute', 'harm', 'slap'],
  bowed: ['pizz', 'trem', 'stacc', 'accent'],
  wind: ['stacc', 'accent', 'flutter'],
};

/** Engines that play a pitch-bendable note, so a slide can be heard. */
const BENDS = new Set(['classic', 'piano', 'epiano', 'pluck', 'mallet', 'synth', 'organ', 'bowed', 'wind', 'sampler']);
const DRUMS = new Set(['drumkit', 'classic-drums']);

export const STACCATO_SEC = 0.12;
const ACCENT = 1.25;
const GHOST = 0.45;

/** The articulations that do something on an engine, in menu order. */
export function articulationsFor(engine: string): string[] {
  if (engine === 'tanpura') return [];
  if (DRUMS.has(engine)) return ['accent', 'ghost'];
  const out = ['stacc', 'accent', 'ghost'];
  if (BENDS.has(engine)) out.push('slide');
  for (const a of NATIVE[engine] ?? []) if (!out.includes(a)) out.push(a);
  return out;
}

/** True when the engine itself renders articulation `a` (so the generic version must not be applied as well). */
export const isNative = (engine: string, a: string | undefined): boolean => !!a && (NATIVE[engine]?.includes(a) ?? false);

/**
 * The generic part of a note's articulation: the velocity it is played at and how long it is held (seconds).
 * Articulations the engine renders itself, and ones that do not apply to it, change nothing here.
 */
export function articulate(engine: string, n: Pick<StudioNote, 'v' | 'a'>, sec: number): { v: number; sec: number; stacc: boolean } {
  const a = n.a;
  if (!a || isNative(engine, a) || !articulationsFor(engine).includes(a)) return { v: n.v, sec, stacc: false };
  if (a === 'accent') return { v: Math.min(1, n.v * ACCENT), sec, stacc: false };
  if (a === 'ghost') return { v: n.v * GHOST, sec, stacc: false };
  if (a === 'stacc') return { v: n.v, sec: Math.min(sec, STACCATO_SEC), stacc: true };
  return { v: n.v, sec, stacc: false };
}

/** Articulations a plucked-string patch may give every note that has none of its own (its `art` parameter). */
export const PLUCK_DEFAULT_ARTS = ['', 'mute', 'harm', 'slap', 'slide', 'stacc', 'accent', 'ghost'];

/** The articulation a track gives its unmarked notes ('' for none). Plucked strings only. */
export function defaultArt(t: Pick<Track, 'patch'>): string {
  const P = t.patch?.engine === 'pluck' ? t.patch.params : null;
  const a = P?.art;
  return typeof a === 'string' && PLUCK_DEFAULT_ARTS.includes(a) ? a : '';
}

/** Region `r` with the track's default articulation on every unmarked note (the region itself when there is none). */
export function withDefaultArt(t: Pick<Track, 'patch'>, r: Region): Region {
  const a = defaultArt(t);
  if (!a || !r.notes?.some((n) => !n.a)) return r;
  return { ...r, notes: r.notes.map((n) => (n.a ? n : { ...n, a })) };
}

/**
 * Turn "slide in" marks into pitch slides from the note before (the latest one starting earlier, within an octave).
 * A note with its own gamaka keeps it. Returns the region unchanged when nothing slides.
 */
export function withSlides(r: Region): Region {
  const notes = r.notes;
  if (!notes?.some((n) => n.a === 'slide' && !n.g)) return r;
  const order = notes.map((_, i) => i).sort((a, b) => notes[a].t - notes[b].t || notes[a].p - notes[b].p);
  const out = [...notes];
  for (let k = 0; k < order.length; k++) {
    const n = notes[order[k]];
    if (n.a !== 'slide' || n.g) continue;
    let prev: StudioNote | null = null;
    for (let j = k - 1; j >= 0; j--) {
      const m = notes[order[j]];
      if (m.t < n.t - 1e-6) { prev = m; break; }
    }
    if (!prev || prev.p === n.p || Math.abs(prev.p - n.p) > 12) continue;
    const g: Gamaka = { kind: 'slide', ref: prev.p };
    out[order[k]] = { ...n, g };
  }
  return { ...r, notes: out };
}
