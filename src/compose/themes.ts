// Theme engine for BGM and leitmotifs (FEATURES.md F7.6; PROMPTS.md 7c). A theme is 3-8 notes in a raga; the engine
// makes variations of it (augmentation, diminution, inversion within the raga, the theme in a related raga, and
// re-orchestration by mood) and lays variations out on a film-scene timeline of markers. Pure and deterministic: no
// Web Audio, no DOM, no randomness. Times are beats from the theme's first note; pitches are semitones from Sa.
import { getRaga, RAGAS, type Raga } from '../theory/ragas';
import type { PartNote } from './part';

export interface Theme {
  raga: string;
  /** 3-8 notes, one at a time, the first at t = 0 */
  notes: PartNote[];
}

export const THEME_MIN = 3;
export const THEME_MAX = 8;
const EPS = 1e-6;
const pc = (p: number) => ((p % 12) + 12) % 12;

/** Problems with a theme, in plain words; empty when it is usable. */
export function validateTheme(t: Theme): string[] {
  const out: string[] = [];
  const raga = getRaga(t.raga);
  if (t.notes.length < THEME_MIN || t.notes.length > THEME_MAX) out.push(`A theme has ${THEME_MIN} to ${THEME_MAX} notes (this one has ${t.notes.length}).`);
  t.notes.forEach((n, i) => {
    if (!raga.notes.includes(pc(n.p))) out.push(`Note ${i + 1} is not in ${raga.name}.`);
    if (!(n.d > 0)) out.push(`Note ${i + 1} has no length.`);
    if (i > 0 && n.t < t.notes[i - 1].t + t.notes[i - 1].d - EPS) out.push(`Note ${i + 1} starts before note ${i} ends.`);
  });
  if (t.notes.length && Math.abs(t.notes[0].t) > EPS) out.push('The first note must start at 0.');
  return out;
}

/**
 * A theme from a melody: up to `max` notes starting at beat `from` (notes outside the raga are skipped), moved so the
 * first starts at 0 and trimmed so none overlaps the next. Null when fewer than 3 notes are found.
 */
export function themeFromNotes(notes: readonly PartNote[], raga: string, from = 0, max = THEME_MAX): Theme | null {
  const r = getRaga(raga);
  const picked = [...notes].filter((n) => n.t >= from - EPS && r.notes.includes(pc(n.p))).sort((a, b) => a.t - b.t || b.p - a.p)
    .filter((n, i, a) => i === 0 || n.t > a[i - 1].t + EPS).slice(0, Math.max(THEME_MIN, Math.min(THEME_MAX, max)));
  if (picked.length < THEME_MIN) return null;
  const t0 = picked[0].t;
  return {
    raga,
    notes: picked.map((n, i) => {
      const next = picked[i + 1];
      const d = next ? Math.min(n.d, next.t - n.t) : n.d;
      const out: PartNote = { t: n.t - t0, d, p: n.p, v: n.v };
      if (n.g) out.g = n.g;
      return out;
    }),
  };
}

/** The theme's contour signature: for each step, +1 (up), -1 (down) or 0 (same note). */
export const contour = (notes: readonly { p: number }[]): number[] => notes.slice(1).map((n, i) => Math.sign(n.p - notes[i].p));

/** Length of a run of notes in beats (start of the first to the end of the last). */
export const spanOf = (notes: readonly PartNote[]): number => (notes.length ? Math.max(...notes.map((n) => n.t + n.d)) - notes[0].t : 0);

// --- raga degrees: a pitch as (octave, place in the raga's notes), so steps are counted in raga notes ------------

/** Degree of pitch p in the raga's note set (a note outside the raga counts as the raga note below it). */
export function degreeOf(p: number, notes: readonly number[]): number {
  const oct = Math.floor(p / 12);
  const c = pc(p);
  let idx = -1;
  for (let i = 0; i < notes.length; i++) if (notes[i] <= c) idx = i;
  if (idx < 0) return (oct - 1) * notes.length + notes.length - 1;
  return oct * notes.length + idx;
}

/** Pitch of a degree in the raga's note set. */
export function pitchOfDegree(deg: number, notes: readonly number[]): number {
  const n = notes.length;
  const oct = Math.floor(deg / n);
  return oct * 12 + notes[deg - oct * n];
}

const copy = (n: PartNote, over: Partial<PartNote>): PartNote => {
  const out: PartNote = { ...n, ...over };
  if (out.g) out.g = { ...out.g };
  return out;
};

// --- transforms ----------------------------------------------------------------------------------------------------

/** Augmentation: every time and length times `factor` (default 2). Pitches and contour unchanged. */
export function augment(t: Theme, factor = 2): Theme {
  const f = Math.max(1, factor);
  return { ...t, notes: t.notes.map((n) => copy(n, { t: n.t * f, d: n.d * f })) };
}

/** Diminution: every time and length divided by `factor` (default 2). Pitches and contour unchanged. */
export function diminish(t: Theme, factor = 2): Theme {
  const f = Math.max(1, factor);
  return { ...t, notes: t.notes.map((n) => copy(n, { t: n.t / f, d: n.d / f })) };
}

/**
 * Inversion within the raga: each step up by k raga notes becomes a step down by k raga notes, mirrored on the
 * theme's first note, so every note stays in the raga and the contour is mirrored. Gamaka shapes are dropped (they
 * belonged to the old approach directions).
 */
export function invert(t: Theme): Theme {
  const notes = getRaga(t.raga).notes;
  const d0 = degreeOf(t.notes[0].p, notes);
  return { ...t, notes: t.notes.map((n) => { const m = copy(n, { p: pitchOfDegree(2 * d0 - degreeOf(n.p, notes), notes) }); delete m.g; return m; }) };
}

/**
 * The theme in another raga, from the same Sa: the first note goes to the nearest note of the new raga and every
 * step keeps its direction and its size in raga notes (scaled when the ragas have different numbers of notes, never
 * to zero), so the contour is kept and every note is in the new raga.
 */
export function inRaga(t: Theme, target: string): Theme {
  const from = getRaga(t.raga).notes, to = getRaga(target).notes;
  const nearest = (p: number) => {
    let best = p, bd = Infinity;
    for (let q = p - 6; q <= p + 6; q++) if (to.includes(pc(q)) && Math.abs(q - p) < bd) { best = q; bd = Math.abs(q - p); }
    return best;
  };
  const scale = to.length / from.length;
  let deg = degreeOf(nearest(t.notes[0].p), to);
  const degs = [deg];
  for (let i = 1; i < t.notes.length; i++) {
    const dI = degreeOf(t.notes[i].p, from) - degreeOf(t.notes[i - 1].p, from);
    let step = Math.round(dI * scale);
    if (dI !== 0 && step === 0) step = Math.sign(dI);
    deg += step;
    degs.push(deg);
  }
  return { raga: target, notes: t.notes.map((n, i) => { const m = copy(n, { p: pitchOfDegree(degs[i], to) }); delete m.g; return m; }) };
}

export interface RelatedRaga {
  raga: Raga;
  /** graha bhedam: the same notes with Sa moved to `shift` semitones; similar: the same parent scale or most notes shared */
  kind: 'graha-bhedam' | 'similar';
  shift?: number;
}

/**
 * Ragas to move a theme into: graha bhedam (the raga's own notes heard from another of its notes as Sa, when that
 * is a raga in the library) and similar ragas (the same number of notes, sharing all but one, or the same parent
 * scale). Common ragas first, then by name; at most `max`.
 */
export function relatedRagas(ragaId: string, max = 8): RelatedRaga[] {
  const r = getRaga(ragaId);
  const key = (ns: readonly number[]) => [...ns].sort((a, b) => a - b).join(',');
  const byNotes = new Map<string, Raga[]>();
  for (const x of RAGAS) { const k = key(x.notes); byNotes.set(k, [...(byNotes.get(k) ?? []), x]); }
  const pick = (xs: Raga[]) => [...xs].sort((a, b) => Number(b.common) - Number(a.common) || a.name.localeCompare(b.name))[0];
  const out: RelatedRaga[] = [];
  const seen = new Set([r.id]);
  for (const k of r.notes) {
    if (k === 0) continue;
    const hit = byNotes.get(key(r.notes.map((n) => pc(n - k))));
    const x = hit ? pick(hit.filter((y) => !seen.has(y.id))) : undefined;
    if (x) { out.push({ raga: x, kind: 'graha-bhedam', shift: k }); seen.add(x.id); }
  }
  const similar = RAGAS.filter((x) => !seen.has(x.id) && x.common && x.notes.length === r.notes.length
    && (x.notes.filter((n) => r.notes.includes(n)).length >= r.notes.length - 1 || (x.mela === r.mela && !r.isMela)))
    .sort((a, b) => b.notes.filter((n) => r.notes.includes(n)).length - a.notes.filter((n) => r.notes.includes(n)).length || a.name.localeCompare(b.name));
  for (const x of similar) out.push({ raga: x, kind: 'similar' });
  return out.slice(0, max);
}

// --- moods ---------------------------------------------------------------------------------------------------------

export type ThemeMood = 'heroic' | 'sad' | 'tense' | 'triumphant';
export const THEME_MOODS: readonly ThemeMood[] = ['heroic', 'sad', 'tense', 'triumphant'];

export interface MoodScoring {
  id: ThemeMood;
  label: string;
  /** what the mood does, in plain words */
  hint: string;
  /** whole octaves to move the theme */
  octave: number;
  /** multiplies every velocity (clamped to 1) */
  velocity: number;
  /** note length as a share of the gap to the next note (1 = legato) */
  legato: number;
  /** multiplies the theme's speed (2 = twice as fast) */
  speed: number;
  /** Studio presets: the instrument that plays the theme and the one that holds the bed under it */
  lead: string;
  bed: string;
}

/** How each mood re-orchestrates a theme. Octave moves and lengths only, so the contour is always kept. */
export const MOOD_SCORING: Readonly<Record<ThemeMood, MoodScoring>> = {
  heroic: { id: 'heroic', label: 'Heroic', hint: 'Brass, an octave up, firm and a little broader', octave: 1, velocity: 1.15, legato: 0.92, speed: 0.75, lead: 'brass.section', bed: 'str.section' },
  sad: { id: 'sad', label: 'Sad', hint: 'Solo cello, low, soft and slow, every note joined', octave: -1, velocity: 0.7, legato: 1, speed: 0.5, lead: 'str.cellosolo', bed: 'pad.strings' },
  tense: { id: 'tense', label: 'Tense', hint: 'Short spiccato strings, quicker, notes cut short', octave: 0, velocity: 0.85, legato: 0.45, speed: 1.5, lead: 'str.spiccato', bed: 'pad.drone' },
  triumphant: { id: 'triumphant', label: 'Triumphant', hint: 'Full brass and choir, high, loud and held', octave: 1, velocity: 1.25, legato: 1, speed: 1, lead: 'brass.section', bed: 'choir.aah' },
};

/** The theme scored for a mood: moved by octaves, louder or softer, longer or shorter notes, faster or slower. */
export function forMood(t: Theme, mood: ThemeMood): Theme {
  const m = MOOD_SCORING[mood];
  const k = 1 / m.speed;
  return {
    ...t,
    notes: t.notes.map((n, i) => {
      const next = t.notes[i + 1];
      const gap = next ? next.t - n.t : n.d;
      return copy(n, { t: n.t * k, d: Math.max(0.05, (m.legato >= 1 ? Math.max(n.d, gap) : gap * m.legato) * k), p: n.p + 12 * m.octave, v: Math.min(1, n.v * m.velocity) });
    }),
  };
}

// --- variations and the scene timeline -----------------------------------------------------------------------------

export type VariationKind = 'theme' | 'augment' | 'diminish' | 'invert' | 'raga' | 'mood';

export interface Variation {
  kind: VariationKind;
  /** for kind 'raga' */
  raga?: string;
  /** for kind 'mood'; also applied on top of any other kind when given */
  mood?: ThemeMood;
}

/** Plain name of a variation, for lists. */
export function variationName(v: Variation): string {
  const base = v.kind === 'theme' ? 'Theme' : v.kind === 'augment' ? 'Augmented (twice as slow)' : v.kind === 'diminish' ? 'Diminished (twice as fast)'
    : v.kind === 'invert' ? 'Inverted (upside down)' : v.kind === 'raga' ? `In ${getRaga(v.raga ?? 'kalyani').name}` : 'Theme';
  return v.mood ? `${base}, ${MOOD_SCORING[v.mood].label.toLowerCase()}` : base;
}

/** A variation of the theme. */
export function vary(t: Theme, v: Variation): Theme {
  let out = t;
  if (v.kind === 'augment') out = augment(t);
  else if (v.kind === 'diminish') out = diminish(t);
  else if (v.kind === 'invert') out = invert(t);
  else if (v.kind === 'raga' && v.raga) out = inRaga(t, v.raga);
  if (v.mood) out = forMood(out, v.mood);
  return out;
}

export interface Scene {
  name: string;
  /** beats */
  start: number;
  end: number;
  variation: Variation;
}

/** Scenes from markers: each marker starts a scene that runs to the next marker (the last one to `length`). */
export function scenesFromMarkers(markers: readonly { t: number; name: string }[], length: number, variation: Variation = { kind: 'theme' }): Scene[] {
  const ms = [...markers].filter((m) => m.t >= 0 && m.t < length - EPS).sort((a, b) => a.t - b.t).filter((m, i, a) => i === 0 || m.t > a[i - 1].t + EPS);
  if (!ms.length || ms[0].t > EPS) ms.unshift({ t: 0, name: 'Opening' });
  return ms.map((m, i) => ({ name: m.name, start: m.t, end: i + 1 < ms.length ? ms[i + 1].t : length, variation: { ...variation } }));
}

/**
 * The notes of a scene timeline: in each scene its variation, stated from the scene's start and repeated (one
 * beat of rest between statements, the statement rounded up to whole beats) while a whole statement still fits;
 * a scene too short for one statement gets the statement cut at its end. Notes keep inside their scene.
 */
export function sceneNotes(t: Theme, scenes: readonly Scene[]): { scene: number; notes: PartNote[] }[] {
  return scenes.map((s, i) => {
    const v = vary(t, s.variation).notes;
    const period = Math.ceil(spanOf(v) - EPS) + 1;
    const out: PartNote[] = [];
    for (let at = s.start; at < s.end - EPS; at += period) {
      const whole = at + spanOf(v) <= s.end + EPS;
      if (!whole && at > s.start + EPS) break;
      for (const n of v) {
        const tt = at + n.t;
        if (tt >= s.end - EPS) break;
        out.push(copy(n, { t: tt, d: Math.min(n.d, s.end - tt) }));
      }
    }
    return { scene: i, notes: out };
  });
}
