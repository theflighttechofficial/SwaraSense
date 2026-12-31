// Track players in a project (Phase 6c): which composer a track uses and with what settings (Track.player), the
// context a player writes in, a track's notes as a part, and writing a part back into the track's regions.
// Times in parts are song beats and pitches semitones from Sa; Studio regions hold beats from the region start
// and MIDI pitches.
import { COMPOSERS } from '../compose/composers';
import { contextFromProject, type MusicalContext } from '../compose/context';
import { COMPOSER_VERSION, parsePlayer, type ComposerId, type PartNote, type PlayerSettings, type TrackPart } from '../compose/part';
import { leadTrackOf, melodyOf } from './chordtrack';
import { isGuide, uid, type Project, type Region, type StudioHit, type StudioNote, type Track } from './model';

const EPS = 1e-6;

/** Composers that can write a track of this kind. */
export function composersFor(track: Pick<Track, 'kind'>): ComposerId[] {
  if (track.kind === 'drums') return ['drums', 'perc', 'fills'];
  if (track.kind === 'instrument') return ['melody', 'hook', 'counter', 'bass', 'keys', 'guitar', 'strings'];
  return [];
}

const INDIAN_KITS = new Set(['mridangam', 'tabla', 'bhajan']);

/** The composer a track most likely wants, from its generator role, else its instrument. */
function guessComposer(p: Project, t: Track): { composer: ComposerId; style?: string; complexity?: number } | null {
  if (t.kind === 'audio' || t.role === 'drone' || isGuide(p, t)) return null;
  if (t.kind === 'drums') {
    const kit = String((p.source?.params as { kit?: string } | undefined)?.kit ?? '');
    if (INDIAN_KITS.has(kit)) return { composer: 'perc', style: kit === 'mridangam' ? 'mridangam' : 'tabla' };
    if (kit === 'kuthu' || kit === 'gaana') return { composer: 'drums', style: 'kuthu' };
    return { composer: 'drums' };
  }
  switch (t.role) {
    case 'lead': return { composer: 'melody' };
    case 'counter': return { composer: 'counter' };
    case 'pad': return { composer: 'keys', style: 'pad' };
    case 'bass': return { composer: 'bass' };
    case 'arp': return { composer: 'keys', complexity: 0.6 };
  }
  const inst = `${t.patch?.id ?? ''} ${t.patch?.name ?? ''} ${t.instrument}`.toLowerCase();
  if (/bass/.test(inst)) return { composer: 'bass' };
  if (/guitar|banjo|sitar|veena/.test(inst)) return { composer: 'guitar' };
  if (/string|violin|cello|viola/.test(inst)) return { composer: 'strings' };
  if (/piano|organ|keys|harmonium|pad|rhodes/.test(inst)) return { composer: 'keys' };
  return { composer: 'melody' };
}

/** A new player for a track (not stored yet), or null for audio, drone and guide vocal tracks. */
export function defaultPlayer(p: Project, t: Track): PlayerSettings | null {
  const g = guessComposer(p, t);
  if (!g) return null;
  const info = COMPOSERS[g.composer];
  const index = Math.max(0, p.tracks.findIndex((x) => x.id === t.id));
  const seed = ((p.compose?.seed ?? p.source?.seed ?? 1) + 101 * (index + 1)) >>> 0 || 1;
  return {
    composer: g.composer, style: g.style ?? info.defaults.style, complexity: g.complexity ?? info.defaults.complexity,
    intensity: info.defaults.intensity, follow: true, seed, version: COMPOSER_VERSION, level: 'musical',
  };
}

/** The track's stored player, else a default one (null for tracks no player can write). */
export function playerOf(p: Project, t: Track): PlayerSettings | null {
  const stored = parsePlayer(t.player);
  if (stored && composersFor(t).includes(stored.composer)) return stored;
  return defaultPlayer(p, t);
}

/** The project with a track's player settings stored. */
export function withPlayer(p: Project, trackId: string, s: PlayerSettings): Project {
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, player: { ...s } } : t)) };
}

/**
 * The context a track's player writes in: the project's context, with the tune of the song (the lead track) as
 * the melody guide unless this track is the lead itself.
 */
export function contextFor(p: Project, trackId?: string): MusicalContext {
  const ctx = contextFromProject(p);
  if (ctx.melodyGuide?.length) return ctx;
  const lead = leadTrackOf(p);
  if (!lead || lead.id === trackId) return ctx;
  const guide = melodyOf(p);
  return guide.length ? { ...ctx, melodyGuide: guide } : ctx;
}

/** A track's notes and hits as a part (song time, semitones from Sa), for range regeneration. */
export function partOf(p: Project, t: Track, s: PlayerSettings): TrackPart {
  const notes: PartNote[] = [];
  const hits: TrackPart['hits'] = [];
  for (const r of t.regions) {
    for (const n of r.notes ?? []) {
      if (n.t < -EPS || n.t >= r.length - EPS) continue;
      const out: PartNote = { t: r.start + n.t, d: Math.min(n.d, r.length - n.t), p: n.p - p.tonicMidi, v: n.v };
      if (n.g) out.g = { ...n.g, ...(n.g.ref !== undefined ? { ref: n.g.ref - p.tonicMidi } : {}) };
      if (n.a) out.a = n.a;
      if (n.ly) out.ly = n.ly;
      notes.push(out);
    }
    for (const h of r.hits ?? []) if (h.t >= -EPS && h.t < r.length - EPS) hits.push({ t: r.start + h.t, s: h.s, v: h.v });
  }
  return { composer: s.composer, style: s.style, notes: notes.sort((a, b) => a.t - b.t || a.p - b.p), hits: hits.sort((a, b) => a.t - b.t), fills: [] };
}

function studioNote(n: PartNote, tonic: number, offset: number): StudioNote {
  const out: StudioNote = { t: n.t - offset, d: n.d, p: tonic + n.p, v: n.v };
  if (n.g) out.g = { ...n.g, ...(n.g.ref !== undefined ? { ref: tonic + n.g.ref } : {}) };
  if (n.a) out.a = n.a;
  if (n.ly) out.ly = n.ly;
  return out;
}

/**
 * Writes a part into a track. Without a range the track gets one region per section (named after it); with a
 * range only notes and hits starting in [from, to) are replaced, in the regions that hold them (a new region covers
 * any new material outside every region).
 */
export function applyPart(p: Project, trackId: string, part: TrackPart, range?: { from: number; to: number }): Project {
  const ctx = contextFromProject(p);
  const tonic = p.tonicMidi;
  const tracks = p.tracks.map((t) => {
    if (t.id !== trackId) return t;
    if (!range) {
      const regions: Region[] = [];
      for (const sec of ctx.sections) {
        const ns = part.notes.filter((n) => n.t >= sec.start - EPS && n.t < sec.end - EPS);
        const hs = part.hits.filter((h) => h.t >= sec.start - EPS && h.t < sec.end - EPS);
        if (!ns.length && !hs.length) continue;
        const r: Region = { id: uid('rgn'), name: sec.name, start: sec.start, length: sec.end - sec.start };
        if (t.kind === 'drums') r.hits = hs.map((h): StudioHit => ({ t: h.t - sec.start, s: h.s, v: h.v }));
        else r.notes = ns.map((n) => studioNote(n, tonic, sec.start));
        regions.push(r);
      }
      return { ...t, regions };
    }
    const inside = (abs: number) => abs >= range.from - EPS && abs < range.to - EPS;
    const regions: Region[] = t.regions.map((r) => ({
      ...r,
      ...(r.notes ? { notes: r.notes.filter((n) => !inside(r.start + n.t)) } : {}),
      ...(r.hits ? { hits: r.hits.filter((h) => !inside(r.start + h.t)) } : {}),
    }));
    const homeless: { notes: PartNote[]; hits: TrackPart['hits'] } = { notes: [], hits: [] };
    const holder = (abs: number) => regions.find((r) => !r.audio && !r.pattern && abs >= r.start - EPS && abs < r.start + r.length - EPS);
    for (const n of part.notes.filter((x) => inside(x.t))) {
      const r = t.kind === 'drums' ? undefined : holder(n.t);
      if (r) r.notes = [...(r.notes ?? []), studioNote(n, tonic, r.start)].sort((a, b) => a.t - b.t);
      else if (t.kind !== 'drums') homeless.notes.push(n);
    }
    for (const h of part.hits.filter((x) => inside(x.t))) {
      const r = t.kind === 'drums' ? holder(h.t) : undefined;
      if (r) r.hits = [...(r.hits ?? []), { t: h.t - r.start, s: h.s, v: h.v }].sort((a, b) => a.t - b.t);
      else if (t.kind === 'drums') homeless.hits.push(h);
    }
    if (homeless.notes.length || homeless.hits.length) {
      regions.push({
        id: uid('rgn'), name: '', start: range.from, length: range.to - range.from,
        ...(homeless.notes.length ? { notes: homeless.notes.map((n) => studioNote(n, tonic, range.from)) } : {}),
        ...(homeless.hits.length ? { hits: homeless.hits.map((h) => ({ t: h.t - range.from, s: h.s, v: h.v })) } : {}),
      });
    }
    return { ...t, regions };
  });
  return { ...p, tracks, updatedAt: Date.now() };
}

/** The project with a new stored context (the Song context editor: nadai, section kinds, energy and density). */
export function withContext(p: Project, ctx: MusicalContext): Project {
  const compose = p.compose ?? { engine: 'classic' as const, profile: p.source?.style ?? '', seed: p.source?.seed ?? 0, level: 'classic' };
  return { ...p, compose: { ...compose, context: ctx } };
}

/** A new seed from a seed (deterministic, so "New idea" can be repeated in tests and undone and redone). */
export const nextSeed = (seed: number) => ((Math.imul(seed, 1103515245) + 12345) >>> 0) || 1;
