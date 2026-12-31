// The guide vocal (Phase 16, FEATURES.md F16.1): a track on which the guide voice (instruments/guide.ts) sings the tune
// of another track, so that a singer can learn it. Its notes are a copy of the tune as one line (the top note of a
// chord), moved by octaves to where the voice is comfortable, with the words and the gamakas. They are stored like the
// notes of any other track. While they are the tune's own notes they follow every change of it (followTune, called by
// the store after each edit); once they were changed by hand they stay until the user asks for an update. Pure.
import type { SungLanguage } from '../theory/prosody';
import { leadTrackOf } from './chordtrack';
import { notePlays, transpose } from './edit';
import { getPreset, presetPatch } from './instruments/presets';
import { isSinger, type Sings } from './instruments/sing';
import { defaultMix, isGuide, newTrack, uid, type Patch, type Project, type Region, type StudioNote, type Track } from './model';

/** The two voices, and where a tune is comfortable for each (MIDI). The ranges are assumptions: see the roadmap, Phase 16. */
export const GUIDE_VOICES = {
  high: { preset: 'vox.guide.high', name: 'Higher voice', lo: 57, hi: 76 },
  low: { preset: 'vox.guide.low', name: 'Lower voice', lo: 47, hi: 66 },
} as const;
export type GuideVoice = keyof typeof GUIDE_VOICES;

const EPS = 1e-6;
/** Notes that start closer together than this (beats) are a chord. */
const TOGETHER = 0.02;

/** A region's notes as one line, each ending where the next begins. The voice sings a little more evenly than the tune is played. */
function lineIn(r: Region, semis: number): StudioNote[] {
  const out: StudioNote[] = [];
  const heard = (r.notes ?? []).filter((n, i) => n.t >= 0 && n.t < r.length - EPS && notePlays(r.id, n, i)).sort((a, b) => a.t - b.t || b.p - a.p);
  for (const n of heard) {
    const last = out[out.length - 1];
    const chord = !!last && n.t - last.t < TOGETHER;
    // (the word may be written on any note of the chord)
    if (chord && n.p <= last.p) { if (n.ly && !last.ly) last.ly = n.ly; continue; }
    const ly = n.ly ?? (chord ? last.ly : undefined);
    const m: StudioNote = { t: n.t, d: Math.min(n.d, r.length - n.t), p: n.p, v: 0.5 + 0.4 * n.v, ...(n.g ? { g: { ...n.g } } : {}), ...(ly ? { ly } : {}), ...(n.a === 'stacc' || n.a === 'accent' ? { a: n.a } : {}) };
    if (chord) { out[out.length - 1] = m; continue; }
    if (last) last.d = Math.min(last.d, n.t - last.t);
    out.push(m);
  }
  return transpose(out, semis);
}

/** The tune of a track as the regions of a guide vocal, `octaves` above what the track sounds. */
export function guideRegions(source: Track, octaves: number): Region[] {
  const own = source.patch?.params.transpose;
  const semis = 12 * octaves + (typeof own === 'number' ? Math.round(own) : 0);
  return source.regions.filter((r) => r.notes?.length).map((r) => ({ id: uid('rgn'), name: r.name, start: r.start, length: r.length, notes: lineIn(r, semis) }));
}

/** How far a line lies outside a voice's comfortable range, in semitones, averaged over its sounding time. */
export function strain(notes: readonly Pick<StudioNote, 'p' | 'd'>[], octaves: number, voice: GuideVoice): number {
  const { lo, hi } = GUIDE_VOICES[voice];
  let out = 0, all = 0;
  for (const n of notes) { const p = n.p + 12 * octaves; out += n.d * (Math.max(0, lo - p) + Math.max(0, p - hi)); all += n.d; }
  return all ? out / all : 0;
}

/** The voice (one of them when it is given) and the octave a tune is most comfortable in. An octave away from the tune weighs as much as half a semitone of strain. */
export function fitVoice(notes: readonly Pick<StudioNote, 'p' | 'd'>[], voice?: GuideVoice): { voice: GuideVoice; octaves: number } {
  let best = { voice: voice ?? 'high', octaves: 0 }, least = Infinity;
  for (const v of voice ? [voice] : (['high', 'low'] as const)) {
    for (const octaves of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
      const cost = strain(notes, octaves, v) + 0.5 * Math.abs(octaves);
      if (cost < least - 1e-9) { best = { voice: v, octaves }; least = cost; }
    }
  }
  return best;
}

/** Which of the two voices a track sings with (null when it plays another instrument). */
export function voiceOf(t: Track): GuideVoice | null {
  if (!isSinger(t)) return null;
  return t.patch?.id === GUIDE_VOICES.low.preset ? 'low' : t.patch?.id === GUIDE_VOICES.high.preset || Number(t.patch?.params.size ?? 1) > 1.07 ? 'high' : 'low';
}

/** The track whose tune a guide vocal sings. */
export const tuneOf = (p: Project, guide: Track): Track | undefined => p.tracks.find((t) => t.id === guide.guideOf);
/** The guide vocal that sings a track's tune. */
export const guideFor = (p: Project, sourceId: string): Track | undefined => p.tracks.find((t) => t.guideOf === sourceId);

const flat = (rs: readonly Region[]): StudioNote[] => rs.flatMap((r) => (r.notes ?? []).map((n) => ({ ...n, t: r.start + n.t }))).sort((a, b) => a.t - b.t || a.p - b.p);
const shapeOf = (n: StudioNote) => `${n.ly ?? ''}|${n.a ?? ''}|${n.g ? `${n.g.kind}|${n.g.ref === undefined ? '' : (n.g.ref - n.p).toFixed(3)}|${n.g.depth ?? ''}|${n.g.rate ?? ''}` : ''}`;

/** How many octaves above its tune a guide vocal sings, or null when it does not have the tune's notes (any more). */
export function octavesOf(p: Project, guide: Track): number | null {
  const src = tuneOf(p, guide);
  if (!src) return null;
  const a = flat(guideRegions(src, 0)), b = flat(guide.regions);
  if (!a.length || a.length !== b.length) return null;
  const k = b[0].p - a[0].p;
  if (k % 12) return null;
  const near = (x: number, y: number) => Math.abs(x - y) < 1e-4;
  return a.every((n, i) => { const m = b[i]; return m.p - n.p === k && near(n.t, m.t) && near(n.d, m.d) && near(n.v, m.v) && shapeOf(n) === shapeOf(m); }) ? k / 12 : null;
}

export interface GuideOptions {
  /** the track whose tune is sung (when absent: the one the guide sings already, else the lead) */
  source?: string;
  /** 'best' looks for the voice the tune suits; an update keeps the voice it has when this is absent */
  voice?: GuideVoice | 'best';
  sings?: Sings;
  /** how words in Latin letters are read */
  lang?: SungLanguage;
  /** this many octaves above the tune, instead of the most comfortable place */
  octaves?: number;
}
export interface GuideResult { project: Project; guide: Track; source: Track; made: boolean; octaves: number }

/** The project with a guide vocal of a track's tune: a new track after it, or the one that is there brought up to date. Null when there is no tune to sing. */
export function withGuideVocal(p: Project, o: GuideOptions = {}): GuideResult | null {
  const asked = p.tracks.find((t) => t.id === o.source);
  const wanted = asked && isGuide(p, asked) ? tuneOf(p, asked) : asked;
  const old = wanted ? guideFor(p, wanted.id) : p.tracks.find((t) => t.guideOf);
  const source = wanted ?? (old && tuneOf(p, old)) ?? leadTrackOf(p);
  if (!source || source.kind !== 'instrument' || source.id === old?.id) return null;
  const notes = guideRegions(source, 0).flatMap((r) => r.notes ?? []);
  if (!notes.length) return null;

  const now = old ? voiceOf(old) : null;
  const fit = fitVoice(notes, o.voice === 'best' ? undefined : o.voice ?? now ?? undefined);
  const octaves = o.octaves ?? fit.octaves;
  // the voice: a new one, or the one that is there with the settings the user gave it
  let patch: Patch | undefined = old?.patch;
  if (!old || (o.voice && fit.voice !== now)) {
    patch = presetPatch(getPreset(GUIDE_VOICES[fit.voice].preset)!);
    for (const k of ['words', 'vowel', 'lang']) if (old?.patch?.params[k] !== undefined) patch.params[k] = old.patch.params[k];
  }
  if (patch && (o.sings || o.lang)) patch = { ...patch, params: { ...patch.params, ...(o.sings ? { words: o.sings } : {}), ...(o.lang ? { lang: o.lang } : {}) } };
  const regions = guideRegions(source, octaves).map((r) => ({ ...r, id: old?.regions.find((x) => x.start === r.start && x.length === r.length)?.id ?? r.id }));

  const guide: Track = old ? { ...old, guideOf: source.id, regions, ...(patch ? { patch } : {}) } : {
    ...newTrack('instrument', source.id === leadTrackOf(p)?.id ? 'Guide vocal' : `Guide vocal (${source.name})`, p.tracks.length),
    guideOf: source.id, regions, patch, mix: defaultMix({ volume: 0.8, reverb: 0.25 }),
  };
  const tracks = old ? p.tracks.map((t) => (t.id === old.id ? guide : t)) : p.tracks.flatMap((t) => (t.id === source.id ? [t, guide] : [t]));
  return { project: { ...p, tracks }, guide, source, made: !old, octaves };
}

/** The project after an edit, with each guide vocal that had its tune's notes before the edit brought up to date with the tune. */
export function followTune(before: Project, after: Project): Project {
  if (before === after || !after.tracks.some((t) => t.guideOf)) return after;
  let q = after;
  for (const g of after.tracks) {
    const old = before.tracks.find((t) => t.id === g.id);
    if (!old || !g.guideOf || g.guideOf !== old.guideOf) continue;
    // an edit that leaves the tune alone is an edit of the guide itself, or of something else
    if (tuneOf(before, old) === tuneOf(after, g)) continue;
    const octaves = octavesOf(before, old);
    if (octaves === null || octavesOf(after, g) !== null) continue;
    q = withGuideVocal(q, { source: g.guideOf, octaves })?.project ?? q;
  }
  return q;
}
