// Typed edits of a whole project (Phase 13): what the assistant's sentences turn into (command.ts) and what the
// arrangement critic's one-tap fixes are made of (critic.ts). Each Action is plain data; applyAction is a pure function
// from a project to a new project, so an edit can be previewed, compared and undone. Parts are written by the players
// with the tracks' own seeds, so the same action on the same project always gives the same notes.
import type { PersonalModel } from '../compose/personal';
import type { HarmonyMode } from '../compose/chords/harmonise';
import { chordsFor } from '../compose/chords/progression';
import { COMPOSERS } from '../compose/composers';
import { contextFromProject, type ContextSection, type MusicalContext } from '../compose/context';
import { phrasesOf, topLine } from '../compose/eval/util';
import { composePart } from '../compose/levels';
import { accentAt, singPhrases } from '../compose/lyricfit';
import { COMPOSER_VERSION, type ComposerId, type PartNote, type PlayerSettings, type TrackPart } from '../compose/part';
import { mergeRange } from '../compose/regen';
import { profileFor } from '../compose/styles';
import { degreeOf, pitchOfDegree } from '../compose/themes';
import { Rng } from '../generate/rng';
import type { SectionKind } from '../generate/types';
import { getRaga } from '../theory/ragas';
import { noteName } from '../theory/swaras';
import { ragaStepsUp } from './audio/harmony';
import { leadTrackOf, melodyOf, withChords } from './chordtrack';
import { autoValue } from './compile';
import { humanize, nearestRagaPitch, quantize } from './edit';
import { followTune, withGuideVocal, type GuideVoice } from './guideVocal';
import { getPreset, presetPatch } from './instruments/presets';
import type { Sings } from './instruments/sing';
import { hasLyrics } from './lyrics';
import { defaultMix, newTrack, uid, type AutoPoint, type Project, type StudioHit, type StudioNote, type Track } from './model';
import { applyPart, contextFor, nextSeed, partOf, playerOf, withContext, withPlayer } from './players';
import { deleteSection, insertSection, moveSection, repeatSection, scaleTempo, sectionsOf, trimSection } from './sections';

const EPS = 1e-6;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const pc = (x: number) => ((x % 12) + 12) % 12;
const r2 = (x: number) => Math.round(x * 100) / 100;

/** A stretch of the song in beats, with the name of the section it came from. */
export interface Span { from: number; to: number; name?: string }

export type Mood = 'sad' | 'happy' | 'heroic' | 'tense' | 'calm' | 'romantic';
export const MOODS: readonly Mood[] = ['sad', 'happy', 'heroic', 'tense', 'calm', 'romantic'];

/** Where `spans` is absent the action covers the whole song. Tracks are track ids. */
export type Action =
  | { do: 'create'; text: string }
  | { do: 'tempo'; bpm?: number; factor?: number; spans?: Span[] }
  | { do: 'key'; semis: number }
  | { do: 'raga'; raga: string }
  | { do: 'mood'; mood: Mood; spans?: Span[] }
  | { do: 'rewrite'; tracks: string[]; spans?: Span[]; complexity?: number; intensity?: number; fresh?: boolean }
  | { do: 'add'; composer: ComposerId; style: string; preset: string; name: string; spans?: Span[]; answers?: boolean }
  | { do: 'harmony'; track: string; steps: number; spans?: Span[] }
  | { do: 'sound'; track: string; preset: string }
  | { do: 'level'; tracks: string[]; db: number; spans?: Span[] }
  | { do: 'pan'; tracks: string[]; pan: number }
  | { do: 'send'; tracks: string[]; to: 'reverb' | 'echo'; by: number }
  | { do: 'mute'; tracks: string[]; on: boolean }
  | { do: 'solo'; tracks: string[]; on: boolean }
  | { do: 'silence'; tracks: string[]; spans: Span[] }
  | { do: 'remove'; tracks: string[] }
  | { do: 'octave'; tracks: string[]; octaves: number; spans?: Span[] }
  | { do: 'gamaka'; tracks: string[]; more: boolean; spans?: Span[] }
  | { do: 'timing'; tracks: string[]; how: 'quantize' | 'humanize' | 'swing'; spans?: Span[] }
  | { do: 'chords'; mode: HarmonyMode; spans?: Span[] }
  | { do: 'section'; op: 'repeat' | 'move' | 'delete' | 'shorten' | 'insert'; index: number; before?: number; beats?: number; kind?: SectionKind; name?: string }
  | { do: 'loop'; span: Span }
  | { do: 'drone'; on: boolean }
  | { do: 'copy'; track: string; from: Span; to: Span }
  | { do: 'fit'; track: string; how: 'raga' | 'rests' | 'breaths' }
  /** a guide vocal (guideVocal.ts) of a track's tune, new or brought up to date */
  | { do: 'guide'; track?: string; voice?: GuideVoice; sings?: Sings };

export interface ApplyOptions {
  /** the user's own style, for tracks whose player gives it a weight */
  personal?: PersonalModel | null;
}

// ------------------------------------------------------------------------------------------------ helpers

const within = (spans: readonly Span[] | undefined, t: number) => !spans || spans.some((s) => t >= s.from - EPS && t < s.to - EPS);
const mapTracks = (p: Project, ids: readonly string[], fn: (t: Track) => Track): Project => ({ ...p, tracks: p.tracks.map((t) => (ids.includes(t.id) ? fn(t) : t)) });

/** Notes of a track changed one by one where they start inside the spans; null drops a note. */
function editNotes(t: Track, spans: readonly Span[] | undefined, fn: (n: StudioNote, at: number) => StudioNote | null): Track {
  return { ...t, regions: t.regions.map((r) => (!r.notes ? r : { ...r, notes: r.notes.flatMap((n) => { if (!within(spans, r.start + n.t)) return [n]; const m = fn(n, r.start + n.t); return m ? [m] : []; }) })) };
}
function editHits(t: Track, spans: readonly Span[] | undefined, fn: (h: StudioHit, at: number) => StudioHit | null): Track {
  return { ...t, regions: t.regions.map((r) => (!r.hits ? r : { ...r, hits: r.hits.flatMap((h) => { if (!within(spans, r.start + h.t)) return [h]; const m = fn(h, r.start + h.t); return m ? [m] : []; }) })) };
}

const shifted = (n: StudioNote, semis: number): StudioNote => ({ ...n, p: clamp(n.p + semis, 0, 127), ...(n.g ? { g: { ...n.g, ...(n.g.ref !== undefined ? { ref: n.g.ref + semis } : {}) } } : {}) });

/** An automation lane with its values changed inside the spans, stepping back to what it was outside them. */
export function laneIn(points: readonly AutoPoint[], base: number, spans: readonly Span[], fn: (v: number) => number): AutoPoint[] {
  const at = (t: number) => autoValue([...points], t, base);
  const kept = points.filter((q) => !spans.some((s) => q.t > s.from - EPS && q.t < s.to + EPS));
  const out = [...kept];
  const edge = 0.02;
  for (const s of spans) {
    const inside = points.filter((q) => q.t > s.from + EPS && q.t < s.to - EPS);
    if (s.from > edge) out.push({ t: s.from - edge, v: at(s.from - edge) });
    out.push({ t: s.from, v: fn(at(s.from)) }, ...inside.map((q) => ({ t: q.t, v: fn(q.v) })), { t: s.to - edge, v: fn(at(s.to - edge)) }, { t: s.to, v: at(s.to) });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Is a track's part written by a player (so that it can be written again in another way)? */
export const canRewrite = (p: Project, t: Track): boolean => !!playerOf(p, t);

/** Writes a track again with its player, in the spans or in full. In spans the player's own settings stay as they were. */
function rewriteTrack(p: Project, id: string, spans: readonly Span[] | undefined, change: (s: PlayerSettings) => PlayerSettings, o: ApplyOptions): Project {
  const t = p.tracks.find((x) => x.id === id);
  const own = t ? playerOf(p, t) : null;
  if (!t || !own) return p;
  const s = change(own);
  const ctx = contextFor(p, id);
  const part = composePart(ctx, s, { personal: o.personal });
  if (!spans) return applyPart(withPlayer(p, id, s), id, part);
  let q = p;
  for (const x of spans) q = applyPart(q, id, mergeRange(ctx, partOf(q, q.tracks.find((y) => y.id === id)!, s), part, x.from, x.to), x);
  return q;
}

const TUNE_PLAYERS: readonly ComposerId[] = ['melody', 'hook', 'counter'];
/** Tracks that carry a tune (melody, hook, counter-melody players, or the lead of a song without players). */
export function tunesOf(p: Project): Track[] {
  const lead = leadTrackOf(p);
  return p.tracks.filter((t) => t.kind === 'instrument' && t.role !== 'drone' && (t.id === lead?.id || TUNE_PLAYERS.includes(playerOf(p, t)?.composer as ComposerId)));
}

/** The context with some sections changed. */
function editSections(p: Project, spans: readonly Span[] | undefined, fn: (s: ContextSection) => ContextSection): Project {
  const ctx = contextFromProject(p);
  return withContext(p, { ...ctx, sections: ctx.sections.map((s) => (within(spans, s.start) ? fn(s) : s)) });
}

interface MoodEdit { label: string; hint: string; tempo: number; energy: number; density: number; velocity: number; /** 1 = notes joined, below 1 = cut short, null = as they are */ legato: number | null; gamaka?: boolean; reverb?: number; /** how much harder or softer, and busier or simpler, the parts under the tune play */ play: number }

/** What each mood does to a stretch of the song. The tune's pitches always stay. */
export const MOOD_EDITS: Readonly<Record<Mood, MoodEdit>> = {
  sad: { label: 'sadder', hint: 'a little slower and softer, the tune smoother with more gamaka, lighter drums and bass', tempo: 0.93, energy: -0.3, density: -0.25, velocity: 0.8, legato: 1, gamaka: true, reverb: 0.08, play: -0.25 },
  happy: { label: 'happier', hint: 'a little faster and brighter, bouncier notes, busier drums', tempo: 1.05, energy: 0.15, density: 0.1, velocity: 1.1, legato: 0.8, play: 0.08 },
  heroic: { label: 'more heroic', hint: 'louder, with fuller drums, bass and strings', tempo: 1.02, energy: 0.35, density: 0.2, velocity: 1.25, legato: null, play: 0.2 },
  tense: { label: 'more tense', hint: 'a little faster, notes cut short, busier rhythm', tempo: 1.06, energy: 0.15, density: 0.25, velocity: 0.95, legato: 0.5, play: 0.12 },
  calm: { label: 'calmer', hint: 'slower and softer, fewer notes in the parts under the tune', tempo: 0.94, energy: -0.35, density: -0.35, velocity: 0.75, legato: 1, play: -0.3 },
  romantic: { label: 'more romantic', hint: 'softer, the tune smoother with more gamaka, more reverb', tempo: 0.97, energy: -0.1, density: -0.1, velocity: 0.9, legato: 1, gamaka: true, reverb: 0.1, play: -0.1 },
};

function moreGamaka(p: Project, t: Track, spans: readonly Span[] | undefined): Track {
  const bpm = p.bpm;
  return editNotes(t, spans, (n) => {
    const rel = pc(n.p - p.tonicMidi);
    if (rel === 0 || rel === 7 || (n.g && n.g.kind !== 'plain' && n.g.kind !== 'vibrato')) {
      return n.g?.kind === 'kampita' ? { ...n, g: { ...n.g, depth: Math.min(1, (n.g.depth ?? 0.8) + 0.2) } } : n;
    }
    const sec = (n.d * 60) / bpm;
    const above = nearestRagaPitch(n.p + 1, p.ragaId, p.tonicMidi);
    if (sec < 0.4) return n;
    return { ...n, g: { kind: 'kampita', ref: above > n.p ? above : n.p + 2, depth: 0.6, rate: sec > 1.2 ? 4.5 : 5.5 } };
  });
}

function applyMood(p: Project, a: Extract<Action, { do: 'mood' }>, o: ApplyOptions): Project {
  const m = MOOD_EDITS[a.mood];
  const tunes = tunesOf(p).map((t) => t.id);
  let q = scaleTempo(p, m.tempo, a.spans);
  q = editSections(q, a.spans, (s) => ({ ...s, energy: r2(clamp(s.energy + m.energy, 0.05, 1)), density: r2(clamp(s.density + m.density, 0.05, 1)) }));
  // the tune keeps its notes: only how it is played changes
  q = mapTracks(q, tunes, (t) => {
    let x = editNotes(t, a.spans, (n) => ({ ...n, v: clamp(n.v * m.velocity, 0.05, 1) }));
    if (m.legato !== null) {
      x = { ...x, regions: x.regions.map((r) => {
        if (!r.notes) return r;
        const starts = [...new Set(r.notes.map((n) => n.t))].sort((u, v) => u - v);
        return { ...r, notes: r.notes.map((n) => {
          if (!within(a.spans, r.start + n.t)) return n;
          const next = starts.find((u) => u > n.t + EPS);
          const gap = Math.min(next ?? r.length, n.t + n.d + 0.5) - n.t;
          return { ...n, d: Math.max(0.05, m.legato! >= 1 ? Math.max(n.d, gap) : n.d * m.legato!) };
        }) };
      }) };
    }
    return m.gamaka ? moreGamaka(q, x, a.spans) : x;
  });
  if (m.reverb) q = mapTracks(q, tunes, (t) => (a.spans ? { ...t, automation: { ...t.automation, 'send:room': laneIn(t.automation['send:room'] ?? [], t.mix.reverb, a.spans, (v) => Math.min(1, v + m.reverb!)) } } : { ...t, mix: { ...t.mix, reverb: Math.min(1, t.mix.reverb + m.reverb!) } }));
  // the parts under it are written again in the new energy
  for (const t of q.tracks) {
    const s = playerOf(q, t);
    if (!s || s.locked || tunes.includes(t.id)) continue;
    q = rewriteTrack(q, t.id, a.spans, (x) => (a.spans ? { ...x, complexity: clamp(x.complexity + m.play, 0, 1), intensity: clamp(x.intensity + m.play, 0, 1) } : x), o);
  }
  return q;
}

/** The project in another raga: tunes keep their shape (each swara goes to its place in the new raga), chords and the parts on them are written again. */
function applyRaga(p: Project, raga: string, o: ApplyOptions): Project {
  if (raga === p.ragaId) return p;
  const from = getRaga(p.ragaId).notes, to = getRaga(raga).notes;
  const map = (m: number): number => {
    const rel = m - p.tonicMidi;
    if (from.length === to.length && from.includes(pc(rel))) return p.tonicMidi + pitchOfDegree(degreeOf(rel, from), to);
    return nearestRagaPitch(m, raga, p.tonicMidi);
  };
  const tunes = new Set(tunesOf(p).map((t) => t.id));
  let q: Project = {
    ...p, ragaId: raga,
    tracks: p.tracks.map((t) => (t.kind !== 'instrument' ? t : editNotes(t, undefined, (n) => {
      const np = map(n.p);
      const out: StudioNote = { ...n, p: np };
      if (n.g?.ref !== undefined) out.g = { ...n.g, ref: map(n.g.ref) === np ? np + Math.sign(n.g.ref - n.p) * 2 : map(n.g.ref) };
      return out;
    }))),
  };
  // cents set by hand belong to the raga they were set for; a scale with its own tuning is harmonised by its drone
  if (q.tuning?.mode === 'custom') delete q.tuning;
  const ctx = contextFromProject(q);
  if (ctx.chordTrack.length) {
    const melodyGuide = melodyOf(q), drone = !!getRaga(raga).cents || ctx.chordTrack.every((c) => c.quality === '5');
    // a song over a drone stays over one; a song without a tune keeps its style's kind of harmony
    q = withChords(q, chordsFor({ ...ctx, chordTrack: [], melodyGuide }, drone ? 'drone' : (!melodyGuide.length && profileFor(ctx.styleProfileId)?.chords.mode) || 'film', new Rng(ctx.seed || 1)));
  }
  for (const t of p.tracks) if (t.player && !tunes.has(t.id) && t.kind === 'instrument' && !playerOf(q, t)?.locked) q = rewriteTrack(q, t.id, undefined, (x) => x, o);
  return q;
}

/** Short answers for tune phrases the player left without one: three notes from the phrase's end down to a resting note. */
function answers(ctx: MusicalContext, guide: readonly PartNote[], spans: readonly Span[] | undefined, have: readonly PartNote[]): PartNote[] {
  const raga = getRaga(ctx.raga);
  const out: PartNote[] = [];
  const phrases = singPhrases(ctx, guide);
  phrases.forEach((ph, i) => {
    if (!within(spans, ph.from)) return;
    const last = ph.notes[ph.notes.length - 1];
    const next = phrases[i + 1]?.from ?? Math.min(ctx.length, last.t + last.d + 2);
    // from the end of the phrase, or over its last held note when there is no rest
    const start = Math.ceil(Math.max(last.t + 0.5, Math.min(last.t + last.d, next - 1.5)) * 2 - EPS) / 2;
    if (next - start < 1 - EPS || have.some((n) => n.t >= last.t + 0.25 && n.t < next - EPS)) return;
    const reg = (ctx.sections.find((s) => start >= s.start - EPS && start < s.end - EPS) ?? ctx.sections[0]).register.counter;
    let deg = degreeOf(last.p, raga.notes) + 2;
    while (pitchOfDegree(deg, raga.notes) > reg.hi) deg -= raga.notes.length;
    while (pitchOfDegree(deg, raga.notes) < reg.lo) deg += raga.notes.length;
    const n = Math.min(3, Math.floor((next - start) * 2));
    for (let k = 0; k < n; k++) {
      const end = k === n - 1;
      let q = pitchOfDegree(deg - k, raga.notes);
      if (end) for (let d = 0; d < raga.notes.length; d++) { const c = pitchOfDegree(deg - k - d, raga.notes); if (raga.nyasa.includes(pc(c)) && c >= reg.lo) { q = c; break; } }
      out.push({ t: start + k / 2, d: end ? Math.min(1.5, next - start - k / 2) * 0.95 : 0.475, p: q, v: 0.55 + 0.1 * accentAt(ctx, start + k / 2) });
    }
  });
  return out;
}

function applyAdd(p: Project, a: Extract<Action, { do: 'add' }>, o: ApplyOptions): Project {
  const drums = COMPOSERS[a.composer].kind === 'hits';
  const preset = getPreset(a.preset);
  const t = newTrack(drums ? 'drums' : 'instrument', a.name, p.tracks.length);
  if (preset) t.patch = presetPatch(preset);
  t.mix = defaultMix({ volume: a.composer === 'melody' ? 0.8 : 0.6, pan: a.composer === 'bass' || a.composer === 'melody' || drums ? 0 : p.tracks.length % 2 ? 0.25 : -0.25, reverb: drums ? 0.1 : 0.25 });
  const d = COMPOSERS[a.composer].defaults;
  const seed = ((p.compose?.seed ?? p.source?.seed ?? 1) + 101 * (p.tracks.length + 1)) >>> 0 || 1;
  const s: PlayerSettings = { composer: a.composer, style: a.style || d.style, complexity: d.complexity, intensity: d.intensity, follow: true, seed, version: COMPOSER_VERSION, level: 'musical' };
  let q: Project = { ...p, tracks: [...p.tracks, { ...t, player: { ...s } }] };
  // answers follow the hook's own line when the song has one
  let ctx = contextFor(q, t.id);
  if (a.answers) {
    const hook = p.tracks.find((x) => playerOf(p, x)?.composer === 'hook');
    const guide = hook ? partOf(p, hook, playerOf(p, hook)!).notes : ctx.melodyGuide ?? [];
    ctx = { ...ctx, melodyGuide: guide.length ? guide : ctx.melodyGuide };
  }
  let part: TrackPart = composePart(ctx, s, { personal: o.personal });
  if (a.spans) part = { ...part, notes: part.notes.filter((n) => within(a.spans, n.t)), hits: part.hits.filter((h) => within(a.spans, h.t)) };
  if (a.answers) part = { ...part, notes: [...part.notes, ...answers(ctx, ctx.melodyGuide ?? [], a.spans, part.notes)].sort((x, y) => x.t - y.t) };
  q = applyPart(q, t.id, part);
  return q;
}

/** Quietens or lifts tracks, in the spans through volume automation. */
function applyLevel(p: Project, a: Extract<Action, { do: 'level' }>): Project {
  const g = Math.pow(10, a.db / 20);
  return mapTracks(p, a.tracks, (t) => (a.spans
    ? { ...t, automation: { ...t.automation, volume: laneIn(t.automation.volume, t.mix.volume, a.spans, (v) => clamp(v * g, 0, 1.5)) } }
    : { ...t, mix: { ...t.mix, volume: clamp(t.mix.volume * g, 0.02, 1.5) }, automation: { ...t.automation, volume: t.automation.volume.map((q) => ({ ...q, v: clamp(q.v * g, 0, 1.5) })) } }));
}

function applyFit(p: Project, a: Extract<Action, { do: 'fit' }>): Project {
  const raga = getRaga(p.ragaId);
  if (a.how === 'raga') return mapTracks(p, [a.track], (t) => editNotes(t, undefined, (n) => { const np = nearestRagaPitch(n.p, p.ragaId, p.tonicMidi); return np === n.p ? n : shifted(n, np - n.p); }));
  const t = p.tracks.find((x) => x.id === a.track);
  if (!t) return p;
  const notes: PartNote[] = [];
  for (const r of t.regions) for (const n of r.notes ?? []) if (n.t >= 0 && n.t < r.length) notes.push({ t: r.start + n.t, d: n.d, p: n.p - p.tonicMidi, v: n.v });
  const line = topLine(notes);
  if (a.how === 'rests') {
    // the last note of each phrase goes to the nearest resting note that keeps the raga's way there
    const move = new Map<string, number>();
    for (const ph of phrasesOf(line)) {
      const last = ph[ph.length - 1];
      if (raga.nyasa.includes(pc(last.p))) continue;
      let best: number | null = null;
      for (let d = 1; d <= 7 && best === null; d++) for (const c of [last.p - d, last.p + d]) if (best === null && raga.nyasa.includes(pc(c))) best = c;
      if (best !== null) move.set(`${last.t.toFixed(4)}|${last.p}`, best - last.p);
    }
    return mapTracks(p, [a.track], (x) => editNotes(x, undefined, (n, at) => { const d = move.get(`${at.toFixed(4)}|${n.p - p.tonicMidi}`); if (d === undefined) return n; const m = shifted(n, d); delete m.g; return m; }));
  }
  // breaths: a note is cut short for half a beat of rest wherever a phrase has run for two bars
  const bar = Math.max(1, p.timeSig.num * (4 / p.timeSig.den));
  const stop = new Map<string, number>();
  for (const ph of phrasesOf(line, 0.5)) {
    let from = ph[0].t;
    for (let i = 1; i < ph.length; i++) {
      const n = ph[i], prev = ph[i - 1];
      const strong = Math.abs(n.t / bar - Math.round(n.t / bar)) < 1e-3;
      if ((n.t - from >= 2 * bar - EPS && strong && prev.d > 0.5) || n.t - from >= 4 * bar - EPS) { stop.set(`${prev.t.toFixed(4)}|${prev.p}`, Math.max(0.12, n.t - prev.t - 0.5)); from = n.t; }
    }
  }
  return mapTracks(p, [a.track], (x) => editNotes(x, undefined, (n, at) => { const d = stop.get(`${at.toFixed(4)}|${n.p - p.tonicMidi}`); return d === undefined ? n : { ...n, d: Math.min(n.d, d) }; }));
}

/** A track's notes and hits in one stretch written over another (repeated or cut to fill it). */
function applyCopy(p: Project, a: Extract<Action, { do: 'copy' }>): Project {
  const t = p.tracks.find((x) => x.id === a.track);
  const s = t && (playerOf(p, t) ?? { composer: 'melody' as const, style: '', complexity: 0.5, intensity: 0.5, follow: true, seed: 1, version: COMPOSER_VERSION, level: 'musical' as const });
  if (!t || !s) return p;
  const part = partOf(p, t, s);
  const len = a.from.to - a.from.from;
  const notes: PartNote[] = [], hits: TrackPart['hits'] = [];
  for (let at = a.to.from; at < a.to.to - EPS; at += len) {
    for (const n of part.notes) if (n.t >= a.from.from - EPS && n.t < a.from.to - EPS) { const u = at + n.t - a.from.from; if (u < a.to.to - EPS) notes.push({ ...n, t: u, d: Math.min(n.d, a.to.to - u) }); }
    for (const h of part.hits) if (h.t >= a.from.from - EPS && h.t < a.from.to - EPS) { const u = at + h.t - a.from.from; if (u < a.to.to - EPS) hits.push({ ...h, t: u }); }
  }
  return applyPart(p, a.track, { ...part, notes, hits }, a.to);
}

// ------------------------------------------------------------------------------------------------ apply

/** The project after one action. 'create' is the caller's to handle (it makes a new project); here it changes nothing. */
export function applyAction(p: Project, a: Action, o: ApplyOptions = {}): Project {
  switch (a.do) {
    case 'create': return p;
    case 'tempo': return scaleTempo(p, a.factor ?? (a.bpm ?? p.bpm) / (a.spans?.length ? contextTempo(p, a.spans[0].from) : p.bpm), a.spans);
    case 'key': return { ...p, tonicMidi: clamp(p.tonicMidi + a.semis, 36, 84), tracks: p.tracks.map((t) => (t.kind === 'instrument' ? editNotes(t, undefined, (n) => shifted(n, a.semis)) : t)) };
    case 'raga': return applyRaga(p, a.raga, o);
    case 'mood': return applyMood(p, a, o);
    case 'rewrite': {
      let q = p;
      for (const id of a.tracks) {
        const change = (s: PlayerSettings): PlayerSettings => ({ ...s, complexity: clamp(s.complexity + (a.complexity ?? 0), 0, 1), intensity: clamp(s.intensity + (a.intensity ?? 0), 0, 1), seed: a.fresh ? nextSeed(s.seed) : s.seed });
        const next = rewriteTrack(q, id, a.spans, change, o);
        // a fixed pattern (a classic bass line) has no simpler or busier version: the player's own style does
        const same = (x: Project) => JSON.stringify(x.tracks.find((t) => t.id === id)?.regions.map((r) => [r.notes, r.hits]));
        q = same(next) === same(q) ? rewriteTrack(q, id, a.spans, (s) => ({ ...change(s), style: COMPOSERS[s.composer].defaults.style }), o) : next;
      }
      return q;
    }
    case 'add': return applyAdd(p, a, o);
    case 'harmony': {
      const i = p.tracks.findIndex((t) => t.id === a.track);
      if (i < 0) return p;
      const src = p.tracks[i];
      const pcs = getRaga(p.ragaId).notes;
      const up = (m: number) => (a.steps >= 0 ? ragaStepsUp(m, p.tonicMidi, pcs, a.steps) : p.tonicMidi + pitchOfDegree(degreeOf(m - p.tonicMidi, pcs) + a.steps, pcs));
      const copy = editNotes({ ...src, regions: src.regions.map((r) => ({ ...r, id: uid('rgn') })) }, undefined, (n) => { const np = up(n.p); const m = { ...n, p: np, v: n.v * 0.85 }; if (n.g?.ref !== undefined) m.g = { ...n.g, ref: up(n.g.ref) }; return m; });
      const t: Track = { ...copy, id: uid('trk'), name: `${src.name} harmony`, mix: { ...src.mix, volume: src.mix.volume * 0.65, pan: src.mix.pan > 0 ? -0.3 : 0.3, solo: false }, automation: { volume: [], pan: [] } };
      delete t.player; delete t.role; delete t.freeze; delete t.guideOf;
      const tracks = [...p.tracks];
      tracks.splice(i + 1, 0, a.spans ? editNotes(t, spansOutside(p, a.spans), () => null) : t);
      return { ...p, tracks };
    }
    case 'sound': {
      const preset = getPreset(a.preset);
      if (!preset) return p;
      return mapTracks(p, [a.track], (t) => {
        const old = getPreset(t.patch?.id ?? '')?.name;
        return { ...t, patch: presetPatch(preset), name: old && t.name.includes(old) ? t.name.replace(old, preset.name) : t.name.includes('·') ? `${t.name.split('·')[0].trim()} · ${preset.name}` : preset.name };
      });
    }
    case 'level': return applyLevel(p, a);
    case 'pan': return mapTracks(p, a.tracks, (t) => ({ ...t, mix: { ...t.mix, pan: clamp(a.pan, -1, 1) } }));
    case 'send': return mapTracks(p, a.tracks, (t) => ({ ...t, mix: { ...t.mix, ...(a.to === 'reverb' ? { reverb: clamp(t.mix.reverb + a.by, 0, 1) } : { delay: clamp(t.mix.delay + a.by, 0, 1) }) } }));
    case 'mute': return mapTracks(p, a.tracks, (t) => ({ ...t, mix: { ...t.mix, mute: a.on } }));
    case 'solo': return { ...p, tracks: p.tracks.map((t) => ({ ...t, mix: { ...t.mix, solo: a.on && a.tracks.includes(t.id) } })) };
    case 'silence': return mapTracks(p, a.tracks, (t) => splitPatterns(editHits(editNotes(t, a.spans, () => null), a.spans, () => null), a.spans));
    case 'remove': return { ...p, tracks: p.tracks.filter((t) => !a.tracks.includes(t.id)) };
    case 'octave': return mapTracks(p, a.tracks, (t) => editNotes(t, a.spans, (n) => shifted(n, 12 * a.octaves)));
    case 'gamaka': return mapTracks(p, a.tracks, (t) => (a.more ? moreGamaka(p, t, a.spans) : editNotes(t, a.spans, (n) => { const m = { ...n }; delete m.g; return m; })));
    case 'timing': {
      const fix = (ns: StudioNote[]) => (a.how === 'humanize' ? humanize(ns, 0.02, 0.08, 1) : a.how === 'swing' ? quantize(ns, 0.25, 1, 0.45) : quantize(ns, 0.25, 0.9));
      return mapTracks(p, a.tracks, (t) => ({
        ...t, regions: t.regions.map((r) => {
          const all = <X extends { t: number }>(xs: X[] | undefined, one: (x: X) => X) => xs?.map((x) => (within(a.spans, r.start + x.t) ? one(x) : x));
          const notes = all(r.notes, (n) => fix([n])[0]);
          const hits = all(r.hits, (h) => { const m = fix([{ t: h.t, d: 0.1, p: 60, v: h.v }])[0]; return { ...h, t: m.t, v: m.v }; });
          return { ...r, ...(notes ? { notes } : {}), ...(hits ? { hits: hits.sort((x, y) => x.t - y.t) } : {}) };
        }),
      }));
    }
    case 'chords': {
      const ctx = contextFromProject(p);
      const fresh = chordsFor({ ...ctx, chordTrack: [], melodyGuide: melodyOf(p) }, a.mode, new Rng(ctx.seed || 1));
      const kept = a.spans ? ctx.chordTrack.filter((c) => !within(a.spans, c.t)) : [];
      let q = withChords(p, [...kept, ...fresh.filter((c) => within(a.spans, c.t))]);
      // the parts that play the chords follow them
      for (const t of p.tracks) { const s = playerOf(q, t); if (s && t.player && !s.locked && ['bass', 'keys', 'guitar', 'strings'].includes(s.composer)) q = rewriteTrack(q, t.id, a.spans, (x) => x, o); }
      return q;
    }
    case 'section': {
      if (a.op === 'repeat') return repeatSection(p, a.index, a.before);
      if (a.op === 'move') return moveSection(p, a.index, a.before ?? a.index);
      if (a.op === 'delete') return deleteSection(p, a.index);
      if (a.op === 'shorten') return trimSection(p, a.index, a.beats ?? 0);
      const beats = a.beats ?? 16;
      let q = insertSection(p, a.index, beats, a.name ?? 'New section', a.kind ?? 'interlude');
      const s = sectionsOf(q)[a.index];
      // every player writes its part for the new section, the tune first
      const ids = [...q.tracks].filter((t) => { const x = playerOf(q, t); return x && !x.locked && (t.player || t.role); }).sort((x, y) => Number(playerOf(q, y)!.composer === 'melody') - Number(playerOf(q, x)!.composer === 'melody')).map((t) => t.id);
      if (s) for (const id of ids) q = rewriteTrack(q, id, [{ from: s.start, to: s.end }], (x) => x, o);
      return q;
    }
    case 'loop': return { ...p, loop: { on: true, start: a.span.from, end: a.span.to } };
    case 'drone': {
      const drone = p.tracks.find((t) => t.role === 'drone' || t.instrument === 'tanpura');
      if (!a.on) return drone ? { ...p, tracks: p.tracks.filter((t) => t.id !== drone.id) } : p;
      if (drone) return mapTracks(p, [drone.id], (t) => ({ ...t, mix: { ...t.mix, mute: false } }));
      const t = newTrack('instrument', 'Tanpura drone', p.tracks.length, 'tanpura');
      t.role = 'drone';
      t.mix = defaultMix({ volume: 0.45, reverb: 0.3 });
      const cycle = [-5, 0, 0, -12];
      t.regions = sectionsOf(p).map((s) => ({ id: uid('rgn'), name: s.name, start: s.start, length: s.end - s.start, notes: Array.from({ length: Math.max(1, Math.floor(s.end - s.start)) }, (_, k) => ({ t: k, d: 1, p: p.tonicMidi - 12 + cycle[k % 4], v: 0.5 })) }));
      return { ...p, tracks: [...p.tracks, t] };
    }
    case 'copy': return applyCopy(p, a);
    case 'fit': return applyFit(p, a);
    case 'guide': return withGuideVocal(p, { source: a.track, voice: a.voice, sings: a.sings })?.project ?? p;
  }
}

const contextTempo = (p: Project, beat: number) => { const c = contextFromProject(p).tempo; let b = c.bpm; for (const x of c.map) if (x.beat <= beat + EPS) b = x.bpm; return b; };

/** The parts of the song outside some spans. */
function spansOutside(p: Project, spans: readonly Span[]): Span[] {
  const s = [...spans].sort((a, b) => a.from - b.from);
  const out: Span[] = [];
  let at = 0;
  for (const x of s) { if (x.from > at + EPS) out.push({ from: at, to: x.from }); at = Math.max(at, x.to); }
  if (p.lengthBeats > at + EPS) out.push({ from: at, to: p.lengthBeats + 1e6 });
  return out.length ? out : [{ from: -1, to: -1 }];
}

/** Pattern regions (the drum machine) cut around the spans they must be silent in. */
function splitPatterns(t: Track, spans: readonly Span[]): Track {
  if (!t.regions.some((r) => r.pattern)) return t;
  return { ...t, regions: t.regions.flatMap((r) => {
    if (!r.pattern) return [r];
    let parts: [number, number][] = [[r.start, r.start + r.length]];
    for (const s of spans) parts = parts.flatMap(([a, b]): [number, number][] => (s.to <= a + EPS || s.from >= b - EPS ? [[a, b]] : [[a, Math.max(a, s.from)], [Math.min(b, s.to), b]])).filter(([a, b]) => b - a > EPS);
    return parts.map(([a, b], i) => ({ ...r, id: i ? uid('rgn') : r.id, start: a, length: b - a }));
  }) };
}

export function applyActions(p: Project, list: readonly Action[], o: ApplyOptions = {}): Project {
  return list.reduce((q, a) => followTune(q, applyAction(q, a, o)), p);
}

// ------------------------------------------------------------------------------------------------ words

const names = (p: Project, ids: readonly string[]): string => {
  const pitched = p.tracks.filter((t) => ids.includes(t.id)).map((t) => t.name.split('·')[0].trim() || t.name);
  if (pitched.length > 3) return pitched.length === p.tracks.length ? 'every track' : `${pitched.slice(0, 2).join(', ')} and ${pitched.length - 2} more`;
  return pitched.length > 1 ? `${pitched.slice(0, -1).join(', ')} and ${pitched[pitched.length - 1]}` : pitched[0] ?? 'nothing';
};
const where = (spans: readonly Span[] | undefined): string => (spans?.length ? ` in ${[...new Set(spans.map((s) => s.name || `beats ${s.from}-${s.to}`))].join(', ')}` : '');
const signed = (x: number, unit = '') => `${x > 0 ? '+' : ''}${Math.round(x * 10) / 10}${unit}`;

/** What an action does, in plain words, for the preview. */
export function describeAction(p: Project, a: Action): string {
  const secs = sectionsOf(p);
  const sec = (i: number | undefined) => (i === undefined ? '' : secs[i]?.name || `section ${i + 1}`);
  switch (a.do) {
    case 'create': return 'Make a new song from this description';
    case 'tempo': return a.bpm ? `Set the tempo to ${a.bpm} BPM${where(a.spans)}` : `Play ${Math.round((a.factor! - 1) * 100) >= 0 ? `${Math.round((a.factor! - 1) * 100)}% faster` : `${Math.round((1 - a.factor!) * 100)}% slower`}${where(a.spans)}`;
    case 'key': return `Move the song ${a.semis > 0 ? 'up' : 'down'} ${Math.abs(a.semis)} semitone${Math.abs(a.semis) === 1 ? '' : 's'} (Sa = ${noteName(pc(p.tonicMidi + a.semis))})`;
    case 'raga': return `Change the raga to ${getRaga(a.raga).name}: the tune keeps its shape, chords and the parts on them are written again`;
    case 'mood': return `Make ${a.spans ? [...new Set(a.spans.map((s) => s.name))].join(', ') : 'the song'} ${MOOD_EDITS[a.mood].label}: ${MOOD_EDITS[a.mood].hint}`;
    case 'rewrite': {
      const c = a.complexity ?? 0, i = a.intensity ?? 0;
      const how = c + i > 0 ? 'busier' : c + i < 0 ? 'simpler' : 'again with a new idea';
      return `Write ${names(p, a.tracks)} ${how}${where(a.spans)}`;
    }
    case 'add': return a.answers ? `Add ${a.name}: a short answer after each line of the tune${where(a.spans)}` : `Add ${a.name}, written by the ${COMPOSERS[a.composer].label.toLowerCase()} player${where(a.spans)}`;
    case 'harmony': return `Add a harmony to ${names(p, [a.track])}, ${Math.abs(a.steps)} raga notes ${a.steps > 0 ? 'above' : 'below'}${where(a.spans)}`;
    case 'sound': return `Play ${names(p, [a.track])} on ${getPreset(a.preset)?.name ?? a.preset}`;
    case 'level': return `Turn ${names(p, a.tracks)} ${a.db > 0 ? 'up' : 'down'} ${Math.abs(a.db)} dB${where(a.spans)}`;
    case 'pan': return `Pan ${names(p, a.tracks)} ${a.pan === 0 ? 'to the centre' : a.pan < 0 ? 'left' : 'right'}`;
    case 'send': return `${a.by > 0 ? 'More' : 'Less'} ${a.to} on ${names(p, a.tracks)}`;
    case 'mute': return `${a.on ? 'Mute' : 'Unmute'} ${names(p, a.tracks)}`;
    case 'solo': return a.on ? `Hear only ${names(p, a.tracks)}` : 'Hear every track again';
    case 'silence': return `Take ${names(p, a.tracks)} out${where(a.spans)}`;
    case 'remove': return `Remove ${names(p, a.tracks)}`;
    case 'octave': return `Move ${names(p, a.tracks)} ${Math.abs(a.octaves) === 1 ? 'an octave' : `${Math.abs(a.octaves)} octaves`} ${a.octaves > 0 ? 'up' : 'down'}${where(a.spans)}`;
    case 'gamaka': return `${a.more ? 'More gamaka on' : 'No gamaka on'} ${names(p, a.tracks)}${where(a.spans)}`;
    case 'timing': return `${a.how === 'quantize' ? 'Tighten the timing of' : a.how === 'swing' ? 'Swing' : 'Loosen the timing of'} ${names(p, a.tracks)}${where(a.spans)}`;
    case 'chords': return `New ${a.mode} chords${where(a.spans)}, and the parts that play them`;
    case 'section': return a.op === 'repeat' ? `Play ${sec(a.index)} again ${a.before === undefined || a.before === a.index + 1 ? 'right after itself' : a.before >= secs.length ? 'at the end' : `before ${sec(a.before)}`}`
      : a.op === 'move' ? `Move ${sec(a.index)} ${(a.before ?? 0) >= secs.length ? 'to the end' : `before ${sec(a.before)}`}`
        : a.op === 'delete' ? `Delete ${sec(a.index)}` : a.op === 'shorten' ? `Shorten ${sec(a.index)} to ${a.beats} beats`
          : `Add ${a.name ?? 'a section'} (${a.beats ?? 16} beats) ${a.index >= secs.length ? 'at the end' : `before ${sec(a.index)}`}, with a part from every player`;
    case 'loop': return `Loop ${a.span.name || `beats ${a.span.from}-${a.span.to}`}`;
    case 'drone': return a.on ? 'Turn the tanpura drone on' : 'Take the tanpura drone out';
    case 'copy': return `Use the ${names(p, [a.track])} of ${a.from.name || 'the first part'} again in ${a.to.name || 'the later part'}`;
    case 'fit': return a.how === 'raga' ? `Move the notes of ${names(p, [a.track])} that are outside ${getRaga(p.ragaId).name} to the nearest swara` : a.how === 'rests' ? `End the phrases of ${names(p, [a.track])} on the raga's resting notes` : `Leave breaths in ${names(p, [a.track])}`;
    case 'guide': {
      const r = withGuideVocal(p, { source: a.track, voice: a.voice, sings: a.sings });
      if (!r) return 'Add a guide vocal (there is no tune to sing yet)';
      const of = names(p, [r.source.id]), what = r.guide.patch?.params.words;
      return `${r.made ? 'Add a guide vocal that sings' : 'Let the guide vocal sing'} ${what === 'swaras' ? `the swaras of ${of} by name` : what !== 'vowel' && hasLyrics(r.source) ? `the words of ${of}` : `${of} on "aa"`}, in ${r.guide.patch?.id === 'vox.guide.low' ? 'the lower' : 'the higher'} voice`;
    }
  }
}

const count = (t: Track) => t.regions.reduce((a, r) => a + (r.notes?.length ?? 0) + (r.hits?.length ?? 0), 0);
const content = (t: Track) => JSON.stringify(t.regions.map((r) => [r.start, r.length, r.notes ?? null, r.hits ?? null, r.pattern ?? null, r.audio?.clipId ?? null]));

/** What is different between two versions of a project, in plain words (for the preview before an edit is kept). */
export function diffProjects(a: Project, b: Project): string[] {
  const out: string[] = [];
  if (a.bpm !== b.bpm) out.push(`Tempo ${Math.round(a.bpm)} to ${Math.round(b.bpm)} BPM`);
  if (JSON.stringify(a.tempoMap ?? []) !== JSON.stringify(b.tempoMap ?? []) && a.bpm === b.bpm) out.push('Tempo changes inside the song');
  if (a.tonicMidi !== b.tonicMidi) out.push(`Sa ${noteName(pc(a.tonicMidi))} to ${noteName(pc(b.tonicMidi))} (${signed(b.tonicMidi - a.tonicMidi)} semitones)`);
  if (a.ragaId !== b.ragaId) out.push(`Raga ${getRaga(a.ragaId).name} to ${getRaga(b.ragaId).name}`);
  const sa = sectionsOf(a), sb = sectionsOf(b);
  if (sa.map((s) => s.name).join() !== sb.map((s) => s.name).join() || a.lengthBeats !== b.lengthBeats) out.push(`Sections: ${sb.map((s) => s.name || '(no name)').join(', ')} (${a.lengthBeats} to ${b.lengthBeats} beats)`);
  for (const t of b.tracks) {
    const old = a.tracks.find((x) => x.id === t.id);
    if (!old) { out.push(`New track: ${t.name} (${count(t)} notes)`); continue; }
    const what: string[] = [];
    if (content(old) !== content(t)) what.push(count(old) === count(t) ? `${count(t)} notes changed or moved` : `${count(old)} to ${count(t)} notes`);
    if (old.mix.volume !== t.mix.volume) what.push(`${signed(20 * Math.log10(t.mix.volume / Math.max(1e-4, old.mix.volume)), ' dB')}`);
    if (old.mix.mute !== t.mix.mute) what.push(t.mix.mute ? 'muted' : 'unmuted');
    if (old.mix.solo !== t.mix.solo) what.push(t.mix.solo ? 'solo' : 'solo off');
    if (old.mix.pan !== t.mix.pan) what.push('panned');
    if (old.mix.reverb !== t.mix.reverb || old.mix.delay !== t.mix.delay) what.push('reverb or echo changed');
    if (JSON.stringify(old.automation) !== JSON.stringify(t.automation)) what.push('automation');
    if (old.patch?.id !== t.patch?.id) what.push(`plays ${t.patch?.name ?? t.instrument}`);
    if (what.length) out.push(`${old.name === t.name ? t.name : `${old.name} (now ${t.name})`}: ${what.join(', ')}`);
  }
  for (const t of a.tracks) if (!b.tracks.some((x) => x.id === t.id)) out.push(`Removed: ${t.name}`);
  if (a.loop.on !== b.loop.on || a.loop.start !== b.loop.start || a.loop.end !== b.loop.end) out.push(b.loop.on ? `Loop on beats ${b.loop.start}-${b.loop.end}` : 'Loop off');
  return out;
}
