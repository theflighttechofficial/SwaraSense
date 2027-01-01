// Style profiles for the 3.0 composers (FEATURES.md F7.1): look a profile up, build a MusicalContext from one of its
// song forms, and the player settings it gives each role. Pure: no Web Audio, no DOM.
import { harmonise } from '../chords/harmonise';
import { freshChords } from '../chords/progression';
import { CONTEXT_VERSION, defaultSection, talaInfo, type ContextSection, type MusicalContext, type Nadai } from '../context';
import { childSeed, COMPOSER_IDS, COMPOSER_VERSION, type ComposerId, type Level, type PlayerSettings } from '../part';
import { Rng } from '../../generate/rng';
import { lineBeatsFor, TALAS } from '../../generate/rhythm';
import { PROFILES } from './profiles';
import type { StyleProfile } from './schema';

export { PROFILES };
export * from './schema';

export const PROFILE_BY_ID: Readonly<Record<string, StyleProfile>> = Object.fromEntries(PROFILES.map((p) => [p.id, p]));

/** A profile by id, or undefined. */
export const profileFor = (id: string | undefined): StyleProfile | undefined => (id ? PROFILE_BY_ID[id] : undefined);

const LEAD: Record<string, { lo: number; hi: number }> = { low: { lo: -8, hi: 10 }, mid: { lo: -5, hi: 15 }, high: { lo: 0, hi: 19 } };
const round2 = (x: number) => Math.round(x * 100) / 100;
const mid = (r: [number, number]) => Math.round(((r[0] + r[1]) / 2) * 1000) / 1000;

export interface ProfileContextOptions {
  raga?: string;
  /** MIDI note of Sa */
  sa?: number;
  seed?: number;
  /** index into profile.forms (default 0) */
  form?: number;
  bpm?: number;
  tala?: string;
  nadai?: Nadai;
  /** write the profile's chord mode into the chord track (default true) */
  chords?: boolean;
  /** composer version (default: the newest): up to version 4 the chords come from the harmoniser, which had no tune to fit */
  version?: number;
}

/**
 * A MusicalContext for a song in this style: the form's sections (lines of the tala, with the form's energy curve),
 * the default tempo, tala, nadai and groove, and chords in the profile's chord mode (seeded).
 */
export function contextFromProfile(p: StyleProfile, o: ProfileContextOptions = {}): MusicalContext {
  const form = p.forms[Math.max(0, Math.min(p.forms.length - 1, o.form ?? 0))];
  const talaId = o.tala && o.tala in TALAS ? o.tala : p.meter.talas[0];
  const tala = talaInfo(talaId, o.nadai ?? p.meter.nadai[0]);
  const L = lineBeatsFor(TALAS[talaId]);
  const base = LEAD[p.melody.register] ?? LEAD.mid;
  const density = p.legacy?.density ?? mid(p.players.melody?.complexity ?? [0.4, 0.6]);
  const sections: ContextSection[] = [];
  const bpm = o.bpm ?? p.tempo.default;
  const map: MusicalContext['tempo']['map'] = [];
  let t = 0, factor = 1;
  for (const s of form.sections) {
    const sec = defaultSection(s.kind, s.name, t, t + s.lines * L, { density, base });
    sections.push({ ...sec, energy: s.energy, ...(s.players ? { players: [...s.players] } : {}), ...(s.rest ? { rest: s.rest } : {}) });
    if (s.tempo !== undefined && Math.abs(s.tempo - factor) > 1e-9) {
      // hold the tempo to the section's start, then ramp to the new one by its end
      if (t > 0 && map[map.length - 1]?.beat !== t) map.push({ beat: t, bpm: round2(bpm * factor) });
      map.push({ beat: t + s.lines * L, bpm: round2(bpm * s.tempo), ramp: true });
      factor = s.tempo;
    }
    t += s.lines * L;
  }
  const seed = (o.seed ?? 1) >>> 0;
  const ctx: MusicalContext = {
    version: CONTEXT_VERSION,
    sa: o.sa ?? 61,
    raga: o.raga ?? p.scales?.[0] ?? 'kalyani',
    tala,
    tempo: { bpm, map },
    meter: { num: Math.max(1, Math.min(16, Math.round(TALAS[talaId].bar))), den: 4, map: [] },
    length: t,
    sections,
    chordTrack: [],
    grooveTemplate: p.meter.groove,
    styleProfileId: p.id,
    seed,
    generatorVersion: COMPOSER_VERSION,
  };
  if (o.chords === false) return ctx;
  const rng = new Rng(childSeed(seed, 77));
  return { ...ctx, chordTrack: (o.version ?? COMPOSER_VERSION) >= 5 ? freshChords(ctx, p.chords.mode, rng) : harmonise(ctx, { mode: p.chords.mode }, rng) };
}

/**
 * The player settings this profile gives each of its roles, in the fixed role order: the middle of each complexity
 * and intensity range, and a seed per role from the song seed.
 */
export function playersFor(p: StyleProfile, seed = 1, level: Level = 'musical', version = COMPOSER_VERSION): PlayerSettings[] {
  const out: PlayerSettings[] = [];
  COMPOSER_IDS.forEach((id: ComposerId, i) => {
    const s = p.players[id];
    if (!s) return;
    out.push({ composer: id, style: s.style, complexity: mid(s.complexity), intensity: mid(s.intensity), follow: true, seed: childSeed(seed >>> 0, 100 + i), version, level });
  });
  return out;
}
