// A Studio project from a style profile (Phase 7b): the profile's song form becomes the stored MusicalContext and the
// markers, each player becomes a track with its preset (or a 2.0 voice for the older profiles), and the notes the
// players write are stored in the regions, so the project plays the same whatever later builds do.
import { COMPOSERS, partLabel } from '../compose/composers';
import { composePart } from '../compose/levels';
import type { Level } from '../compose/part';
import { contextFromProfile, playersFor, type ProfileContextOptions, type StyleProfile } from '../compose/styles';
import { INSTRUMENTS } from '../engine/voices';
import { SECTION_COLORS } from '../generate/types';
import { getPreset, presetPatch } from './instruments/presets';
import { blankProject, defaultMix, newTrack, uid, type Project, type Track } from './model';
import { applyPart, contextFor } from './players';

export interface ProfileProjectOptions extends ProfileContextOptions {
  level?: Level;
  /** project name (default: the profile's name and the raga) */
  name?: string;
  /** composer version of the players (default: the newest) */
  version?: number;
}

/** Mix starting points per player: lead parts up front, the beds lower. */
const MIX: Record<string, { volume: number; pan: number }> = {
  melody: { volume: 0.82, pan: 0 }, hook: { volume: 0.78, pan: 0.1 }, counter: { volume: 0.62, pan: -0.25 },
  bass: { volume: 0.78, pan: 0 }, keys: { volume: 0.55, pan: 0.2 }, guitar: { volume: 0.58, pan: -0.3 },
  strings: { volume: 0.55, pan: 0.15 }, drums: { volume: 0.78, pan: 0 }, perc: { volume: 0.7, pan: 0.1 }, fills: { volume: 0.62, pan: -0.1 },
};

/** A track for one player: a Studio preset when the profile names one, else a 2.0 voice (older profiles). */
function trackFor(p: StyleProfile, composer: keyof typeof MIX, index: number): Track {
  const spec = p.players[composer as keyof StyleProfile['players']]!;
  const info = COMPOSERS[composer as keyof typeof COMPOSERS];
  const drums = info.kind === 'hits';
  const preset = getPreset(spec.instrument);
  const voice = !drums && spec.instrument in INSTRUMENTS ? spec.instrument : undefined;
  const t = newTrack(drums ? 'drums' : 'instrument', `${partLabel(info.id, spec.style)} · ${preset?.name ?? (voice ? INSTRUMENTS[voice as keyof typeof INSTRUMENTS].name : spec.instrument)}`, index, voice);
  if (preset && (preset.category === 'Drums') === drums) t.patch = presetPatch(preset);
  const m = MIX[composer] ?? { volume: 0.7, pan: 0 };
  t.mix = defaultMix({ volume: m.volume, pan: m.pan, reverb: drums ? 0.1 : Math.min(0.6, p.mix.reverb + 0.05) });
  return t;
}

/**
 * A new project in this style. Deterministic apart from ids and timestamps: the same profile, options and seed give
 * the same notes.
 */
export function projectFromProfile(p: StyleProfile, o: ProfileProjectOptions = {}): Project {
  const { project, steps } = start(p, o);
  let q = project;
  for (const step of steps) q = step(q);
  return q;
}

/** The same project, built one player at a time with a pause between them, so the UI never stalls for long. */
export async function buildProjectFromProfile(p: StyleProfile, o: ProfileProjectOptions = {}): Promise<Project> {
  const { project, steps } = start(p, o);
  let q = project;
  for (const step of steps) {
    await new Promise((r) => setTimeout(r, 0));
    q = step(q);
  }
  return q;
}

/** The same project before anything is written: tracks with their players and sounds, sections, tempo and chords (3.0, Phase 17). */
export const emptyFromProfile = (p: StyleProfile, o: ProfileProjectOptions = {}): Project => start(p, o).project;

/** A tanpura drone under the given sections: Pa, Sa, Sa, low Sa, one string every beat (Sa and Pa below the melody). */
export function droneTrack(sections: readonly { name: string; start: number; end: number }[], sa: number, index: number): Track {
  const t = newTrack('instrument', 'Tanpura drone', index, 'tanpura');
  t.role = 'drone';
  t.mix = defaultMix({ volume: 0.45, reverb: 0.3 });
  const cycle = [7 - 12, 0, 0, -12];
  t.regions = sections.map((sec) => ({
    id: uid('rgn'), name: sec.name, start: sec.start, length: sec.end - sec.start,
    notes: Array.from({ length: Math.floor(sec.end - sec.start) }, (_, k) => ({ t: k, d: 1, p: sa - 12 + cycle[k % 4], v: 0.5 })),
  }));
  return t;
}

/** The empty project and one step per player that writes its part (the melody first). */
function start(p: StyleProfile, o: ProfileProjectOptions): { project: Project; steps: ((q: Project) => Project)[] } {
  const seed = (o.seed ?? 1) >>> 0 || 1;
  const ctx = contextFromProfile(p, { ...o, seed });
  const players = playersFor(p, seed, o.level ?? 'musical', o.version);
  const base = blankProject(o.name ?? p.name);
  const tracks: Track[] = players.map((s, i) => ({ ...trackFor(p, s.composer, i), player: { ...s } }));
  if (p.mix.drone) tracks.push(droneTrack(ctx.sections, ctx.sa, tracks.length));
  const project: Project = {
    ...base,
    bpm: ctx.tempo.bpm,
    ...(ctx.tempo.map.length ? { tempoMap: ctx.tempo.map.map((c) => ({ ...c })) } : {}),
    timeSig: { num: ctx.meter.num, den: ctx.meter.den },
    tonicMidi: ctx.sa,
    ragaId: ctx.raga,
    tala: ctx.tala.id,
    lengthBeats: ctx.length,
    reverbSize: 1 + 3 * p.mix.reverb,
    markers: ctx.sections.map((s) => ({ t: s.start, name: s.name, color: SECTION_COLORS[s.kind as keyof typeof SECTION_COLORS] ?? '#888' })),
    tracks,
    compose: { engine: 'composer', profile: p.id, seed, level: o.level ?? 'musical', context: ctx },
  };
  // in player order, the melody first: later players hear it as the tune of the song, as they do when regenerated
  return { project, steps: players.map((s, i) => (q: Project) => applyPart(q, tracks[i].id, composePart(contextFor(q, tracks[i].id), s))) };
}
