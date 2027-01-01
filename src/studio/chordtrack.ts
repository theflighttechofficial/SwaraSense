// The project's chord track (Phase 6b): stored in the musical context (project.compose.context.chordTrack), read and
// written here so the Studio never edits the context by hand. Chord roots are semitones from Sa.
import { contextFromProject, parseContext, type ChordEvent, type MusicalContext } from '../compose/context';
import { blockVoicing, freshIdeas, progressionIdeas, rankChords, type HarmonyMode } from '../compose/chords';
import { parsePlayer } from '../compose/part';
import type { PersonalPrior } from '../compose/personal';
import type { NoteEv } from '../generate/types';
import { getRaga } from '../theory/ragas';
import { isGuide, type Project, type StudioNote, type Track } from './model';

/** The chord track, in time order (empty when the project has none). */
export function chordsOf(p: Project): ChordEvent[] {
  return [...(parseContext(p.compose?.context)?.chordTrack ?? [])].sort((a, b) => a.t - b.t);
}

/** The project with a new chord track. Chords are sorted, cut where the next one starts, and kept inside the song. */
export function withChords(p: Project, chords: readonly ChordEvent[]): Project {
  const sorted = chords.filter((c) => c.d > 1e-6 && c.t >= 0).map((c) => ({ ...c, extensions: [...c.extensions] })).sort((a, b) => a.t - b.t);
  for (let i = 0; i < sorted.length - 1; i++) sorted[i].d = Math.min(sorted[i].d, sorted[i + 1].t - sorted[i].t);
  const clean = sorted.filter((c) => c.d > 1e-6);
  const ctx: MusicalContext = { ...contextFromProject(p), chordTrack: clean };
  const compose = p.compose ?? { engine: 'classic' as const, profile: p.source?.style ?? '', seed: p.source?.seed ?? 0, level: 'classic' };
  return { ...p, compose: { ...compose, context: ctx } };
}

/** The track that carries the tune: the lead (generator role 'lead'), else the instrument track with most notes. */
export function leadTrackOf(p: Project): Track | undefined {
  const inst = p.tracks.filter((t) => t.kind === 'instrument' && t.role !== 'drone' && t.role !== 'pad' && t.role !== 'bass' && !isGuide(p, t));
  const count = (t: Track) => t.regions.reduce((a, r) => a + (r.notes?.length ?? 0), 0);
  // the generator's lead, else the track a melody player writes (projects from a style profile), else the busiest
  return inst.find((t) => t.role === 'lead') ?? inst.find((t) => parsePlayer(t.player)?.composer === 'melody') ?? [...inst].sort((a, b) => count(b) - count(a))[0];
}

/** The melody the harmoniser fits (the lead track's notes), semitones from Sa in song time. */
export function melodyOf(p: Project): NoteEv[] {
  const lead = leadTrackOf(p);
  if (!lead) return [];
  const out: NoteEv[] = [];
  for (const r of lead.regions) for (const n of r.notes ?? []) if (n.t >= 0 && n.t < r.length) out.push({ t: r.start + n.t, d: Math.min(n.d, r.length - n.t), p: n.p - p.tonicMidi, v: n.v });
  return out.sort((a, b) => a.t - b.t || a.p - b.p);
}

/** Context with the melody filled in, for the harmoniser. */
function harmonyContext(p: Project): MusicalContext {
  const ctx = contextFromProject(p);
  return { ...ctx, melodyGuide: ctx.melodyGuide ?? melodyOf(p) };
}

/** Five different progressions for the whole song ("Suggest progression"). */
export function suggestFor(p: Project, mode: HarmonyMode, seed: number, count = 5): ChordEvent[][] {
  return [...suggestSteps(p, mode, seed, count)].filter((c) => c !== null);
}

/**
 * The same progressions as suggestFor, one harmoniser run per step (see progressionIdeas), for the UI thread. They fit
 * the tune; a song without one gets loops of its own (progression.ts).
 */
export function suggestSteps(p: Project, mode: HarmonyMode, seed: number, count = 5, prior?: PersonalPrior): Generator<ChordEvent[] | null, void, void> {
  const ctx = harmonyContext(p);
  return ctx.melodyGuide?.length || getRaga(ctx.raga).cents ? progressionIdeas(ctx, { mode, ...(prior ? { prior } : {}) }, seed, count) : freshIdeas(ctx, mode, seed, count, prior);
}

/** Raga-safe chords for a span, best fit to the melody first. */
export function choicesAt(p: Project, t: number, d: number, mode: HarmonyMode = 'film'): ChordEvent[] {
  return rankChords(harmonyContext(p), t, d, mode);
}

/** Block-chord notes (absolute MIDI) to audition chords: from beat `from`, at most `beats` long, starting at 0. */
export function auditionNotes(chords: readonly ChordEvent[], tonicMidi: number, from = 0, beats = 16): StudioNote[] {
  const span = chords.filter((c) => c.t + c.d > from + 1e-6 && c.t < from + beats - 1e-6)
    .map((c) => { const t = Math.max(c.t, from); return { ...c, t: t - from, d: Math.min(c.t + c.d, from + beats) - t }; });
  return blockVoicing(span, { bassFloor: -19, chordFloor: -5 }).map((n) => ({ t: n.t, d: n.d, p: tonicMidi + n.p, v: n.v }));
}
