// Convert generator output (Song) into an editable Studio project, and regenerate single tracks.
import { generateSong, paramsForStyle, type GenParams } from '../generate/arrange';
import { SECTION_COLORS, type NoteEv, type Song, type TrackId } from '../generate/types';
import { STYLES, type StyleId } from '../generate/styles';
import { getInstrument } from '../engine/voices';
import { TALAS } from '../generate/rhythm';
import { contextFromSong } from '../compose/context';
import { blankProject, defaultMix, newTrack, uid, type Project, type Region, type StudioHit, type StudioNote, type Track } from './model';

const ROLE_NAMES: Record<TrackId, string> = { lead: 'Lead', counter: 'Counter melody', pad: 'Pad / chords', bass: 'Bass', arp: 'Arpeggio' };

/** Song-relative note (semitones from Sa) to a Studio note (absolute MIDI). */
export function toStudioNote(n: NoteEv, tonicMidi: number, offset: number): StudioNote {
  const out: StudioNote = { t: n.t - offset, d: n.d, p: tonicMidi + n.p, v: n.v };
  if (n.g) out.g = { ...n.g, ...(n.g.ref !== undefined ? { ref: tonicMidi + n.g.ref } : {}) };
  return out;
}

interface Span { name: string; start: number; end: number }

/** Section spans that cover the whole song with no gaps (a gap becomes its own span). */
function spansFor(song: Song): Span[] {
  const secs = [...song.sections].sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  let at = 0;
  for (const s of secs) {
    if (s.start > at + 1e-6) out.push({ name: '', start: at, end: s.start });
    if (s.end > s.start) out.push({ name: s.name, start: Math.max(at, s.start), end: s.end });
    at = Math.max(at, s.end);
  }
  if (song.lengthBeats > at + 1e-6) out.push({ name: '', start: at, end: song.lengthBeats });
  return out.length ? out : [{ name: '', start: 0, end: Math.max(4, song.lengthBeats) }];
}

/** Split items into one region per section; empty sections get no region. */
function regionize<T extends { t: number }>(items: T[], spans: Span[], make: (inSpan: T[], s: Span) => Partial<Region>): Region[] {
  const regions: Region[] = [];
  for (const s of spans) {
    const inSpan = items.filter((x) => x.t >= s.start - 1e-6 && x.t < s.end - 1e-6);
    if (!inSpan.length) continue;
    regions.push({ id: uid('rgn'), name: s.name, start: s.start, length: s.end - s.start, ...make(inSpan, s) });
  }
  return regions;
}

function melodicRegions(notes: NoteEv[], song: Song, spans: Span[]): Region[] {
  return regionize(notes, spans, (ns, s) => ({ notes: ns.map((n) => toStudioNote(n, song.tonicMidi, s.start)) }));
}

function hitRegions(song: Song, spans: Span[]): Region[] {
  return regionize(song.hits, spans, (hs, s) => ({ hits: hs.map((h): StudioHit => ({ t: h.t - s.start, s: h.s, v: h.v })) }));
}

function droneRegions(song: Song, spans: Span[]): Region[] {
  const ds = [...song.drone].sort((a, b) => a.t - b.t);
  return regionize(ds, spans, (xs, s) => ({
    notes: xs.map((d, i): StudioNote => {
      const next = xs[i + 1]?.t ?? s.end;
      return { t: d.t - s.start, d: Math.max(0.25, Math.min(4, next - d.t)), p: song.tonicMidi - 12 + d.p, v: d.v };
    }),
  }));
}

/** Build the Studio tracks for a song (same order as the song mixer). */
export function tracksFromSong(song: Song): Track[] {
  const spans = spansFor(song);
  const tracks: Track[] = [];
  for (const tr of song.tracks) {
    if (!tr.notes.length) continue;
    const m = song.mix[tr.id];
    const t = newTrack('instrument', `${ROLE_NAMES[tr.id] ?? tr.id} · ${getInstrument(tr.instrument).name}`, tracks.length, tr.instrument);
    t.role = tr.id;
    t.mix = defaultMix({ volume: m?.gain ?? 0.8, pan: m?.pan ?? 0, reverb: m?.reverb ?? 0.2, mute: !!m?.mute, solo: !!m?.solo });
    t.regions = melodicRegions(tr.notes, song, spans);
    tracks.push(t);
  }
  if (song.hits.length) {
    const m = song.mix.perc;
    const t = newTrack('drums', 'Drums & percussion', tracks.length);
    t.role = 'perc';
    t.mix = defaultMix({ volume: m?.gain ?? 0.8, pan: m?.pan ?? 0, reverb: m?.reverb ?? 0.1, mute: !!m?.mute, solo: !!m?.solo });
    t.regions = hitRegions(song, spans);
    tracks.push(t);
  }
  if (song.drone.length) {
    const m = song.mix.drone;
    const t = newTrack('instrument', 'Tanpura drone', tracks.length, 'tanpura');
    t.role = 'drone';
    t.mix = defaultMix({ volume: m?.gain ?? 0.5, pan: m?.pan ?? 0, reverb: m?.reverb ?? 0.3, mute: !!m?.mute, solo: !!m?.solo });
    t.regions = droneRegions(song, spans);
    tracks.push(t);
  }
  return tracks;
}

export function projectFromSong(song: Song, params?: GenParams): Project {
  const p = blankProject(song.title || 'Generated song');
  const tala = TALAS[song.tala];
  const num = tala ? tala.bar : 4;
  return {
    ...p,
    bpm: song.bpm,
    timeSig: { num: Math.max(1, Math.min(16, Math.round(num))), den: 4 },
    tonicMidi: song.tonicMidi,
    ragaId: song.ragaId,
    tala: song.tala,
    lengthBeats: song.lengthBeats,
    reverbSize: song.reverbSize,
    markers: song.sections.map((s) => ({ t: s.start, name: s.name, color: SECTION_COLORS[s.kind] ?? '#888' })),
    tracks: tracksFromSong(song),
    source: { style: song.style, seed: song.seed, params: params ? (JSON.parse(JSON.stringify(params)) as Record<string, unknown>) : undefined },
    // the musical context (sections with energy, density and register plans) for the 3.0 composers; older builds keep it untouched
    compose: { engine: 'classic', profile: song.style, seed: song.seed, level: 'classic', context: contextFromSong(song, params) },
  };
}

/** Generator parameters for a project: the stored ones, or rebuilt from its style, raga and tempo. */
export function paramsForProject(p: Project): GenParams {
  const stored = p.source?.params as Partial<GenParams> | undefined;
  const style = ((stored?.style ?? p.source?.style) as StyleId) in STYLES ? ((stored?.style ?? p.source?.style) as StyleId) : 'film80s';
  const base = paramsForStyle(style, { ragaId: p.ragaId, tonicPc: ((p.tonicMidi % 12) + 12) % 12, tonicOctave: Math.floor(p.tonicMidi / 12) - 1 });
  // Projects saved before generator version 2 regenerate tracks with version 1, so a seed gives the same part as before.
  return { ...base, ...(p.source ? { genVersion: 1 } : {}), ...(stored ?? {}), ragaId: p.ragaId, bpm: p.bpm, style };
}

/**
 * Regenerate one generated track (by role) with a new seed, keeping everything else.
 * Returns null if the track has no generator role.
 */
export function regenerateTrack(p: Project, trackId: string, seed: number): Project | null {
  const tr = p.tracks.find((t) => t.id === trackId);
  if (!tr?.role) return null;
  const params = { ...paramsForProject(p), seed };
  const song = generateSong(params);
  const fresh = tracksFromSong(song).find((t) => t.role === tr.role);
  if (!fresh) return null;
  const tracks = p.tracks.map((t) => (t.id === trackId ? { ...t, regions: fresh.regions } : t));
  return { ...p, tracks, updatedAt: Date.now() };
}
