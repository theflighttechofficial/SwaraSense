// Shared building blocks of the 3.0 composers: the chords a player follows, spans per chord and section, onset
// grids with beat strength, pitch placement in a register, and note clean-up. Pure: no Web Audio, no DOM.
import { Grammar } from '../../generate/grammar';
import { Rng } from '../../generate/rng';
import { getRaga } from '../../theory/ragas';
import { harmonise } from '../chords/harmonise';
import { bassPc, chordTones, pc, sameChord } from '../chords/model';
import { beatInfo, type ChordEvent, type ContextSection, type MusicalContext, type Range } from '../context';
import type { PartNote, PlayerParams } from '../part';

export const EPS = 1e-6;
export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

const grammars = new Map<string, Grammar>();
/** The raga grammar (arohanam and avarohanam paths), one per raga. */
export function grammarFor(raga: string): Grammar {
  let g = grammars.get(raga);
  if (!g) { g = new Grammar(getRaga(raga), -36, 36); grammars.set(raga, g); }
  return g;
}

/** A stretch of the song under one chord and inside one section. `change` marks a new chord starting at t. */
export interface Span {
  t: number;
  d: number;
  chord: ChordEvent;
  section: ContextSection;
  change: boolean;
  /** index of the section in ctx.sections */
  si: number;
}

const SA_FIFTH: ChordEvent = { t: 0, d: 0, root: 0, quality: '5', extensions: [], ragaSafe: true };

const ownChords = new WeakMap<MusicalContext, ChordEvent[]>();

/**
 * The chords a player follows: the chord track when `follow` is on and the track has chords, else the player's own
 * modal raga chords for the context (made with a fixed seed from the context, so they do not depend on the
 * player's seed; cached per context object).
 */
export function chordsOf(ctx: MusicalContext, params: Pick<PlayerParams, 'follow'>): ChordEvent[] {
  if (params.follow && ctx.chordTrack.length) return ctx.chordTrack;
  let own = ownChords.get(ctx);
  if (!own) {
    own = harmonise(ctx, { mode: 'modal', melody: ctx.melodyGuide ?? [] }, new Rng((ctx.seed ^ 0x2c1b3c6d) >>> 0));
    ownChords.set(ctx, own);
  }
  return own;
}

/**
 * Spans covering the whole song: one per chord, cut at section boundaries. A gap in the chord track keeps the chord
 * before it (Sa and Pa before the first chord).
 */
export function spansOf(ctx: MusicalContext, params: Pick<PlayerParams, 'follow'>): Span[] {
  const chords = [...chordsOf(ctx, params)].filter((c) => c.d > EPS).sort((a, b) => a.t - b.t);
  const cuts = new Set<number>([0, ctx.length]);
  for (const s of ctx.sections) cuts.add(s.start);
  for (const c of chords) if (c.t > 0 && c.t < ctx.length) cuts.add(c.t);
  const times = [...cuts].filter((t) => t >= 0 && t <= ctx.length).sort((a, b) => a - b);
  const out: Span[] = [];
  let ci = -1;
  let prevChord: ChordEvent | null = null;
  for (let k = 0; k + 1 < times.length; k++) {
    const t = times[k], d = times[k + 1] - t;
    if (d <= EPS) continue;
    while (ci + 1 < chords.length && chords[ci + 1].t <= t + EPS) ci++;
    const chord = ci >= 0 ? chords[ci] : SA_FIFTH;
    const si = Math.max(0, ctx.sections.findIndex((s) => t >= s.start - EPS && t < s.end - EPS));
    const change = !prevChord || !sameChord(prevChord, chord) || (ci >= 0 && Math.abs(chords[ci].t - t) < EPS);
    out.push({ t, d, chord, section: ctx.sections[si], change, si });
    prevChord = chord;
  }
  return out;
}

/** Effective intensity in a section: the player's intensity scaled by the section's energy. */
export function effOf(params: Pick<PlayerParams, 'intensity'>, section: ContextSection): number {
  return clamp01(params.intensity) * (0.6 + 0.4 * clamp01(section.energy));
}

/** Times from t0 (inclusive) to t1 (exclusive) every 1/sub of a beat, counted so they stay on the grid. */
export function grid(t0: number, t1: number, sub: number): number[] {
  const out: number[] = [];
  const k0 = Math.ceil(t0 * sub - EPS);
  for (let k = k0; k / sub < t1 - EPS; k++) out.push(k / sub);
  return out;
}

/** Length of one phrase of a tune: one tala cycle, or two short ones. */
export const phraseBeats = (ctx: Pick<MusicalContext, 'tala'>): number => (ctx.tala.beats >= 6 ? ctx.tala.beats : ctx.tala.beats * 2);

/** Metric strength of a beat in the context's tala (0-1). */
export const strengthAt = (ctx: MusicalContext, t: number) => beatInfo(ctx, t).strength;

/** A random draw, or a fixed middle value on the Simple level (so it plays a fixed pattern). */
export const drawOf = (params: Pick<PlayerParams, 'level'>) => (rng: Rng) => (params.level === 'simple' ? 0.5 : rng.next());

/** The pitch with pitch class `pcv` inside `range` nearest to `near` (lowest when `near` is not given). */
export function fitPc(pcv: number, range: Range, near?: number): number {
  let best: number | null = null;
  for (let p = Math.ceil(range.lo); p <= range.hi; p++) {
    if (pc(p) !== pc(pcv)) continue;
    if (best === null || (near !== undefined && Math.abs(p - near) < Math.abs(best - near))) best = p;
  }
  return best ?? Math.round(range.lo) + ((pc(pcv) - pc(range.lo)) + 12) % 12;
}

/** Raga pitches inside a range, low to high. */
export function ragaPitches(raga: string, range: Range): number[] {
  const notes = getRaga(raga).notes;
  const out: number[] = [];
  for (let p = Math.ceil(range.lo); p <= range.hi; p++) if (notes.includes(pc(p))) out.push(p);
  return out;
}

/** Chord tones (pitch classes) of a span's chord, its bass first when it has one. */
export function tonesOf(c: ChordEvent): number[] {
  const tones = chordTones(c);
  const b = bassPc(c);
  return tones.includes(b) ? [b, ...tones.filter((x) => x !== b)] : tones;
}

/** Velocity from effective intensity and beat strength. */
export const velOf = (eff: number, strength: number, base = 0.32, span = 0.5, accent = 0.1) => clamp(base + span * eff + accent * strength, 0.05, 1);

/** One line at a time: sorted, one note per onset, each note cut so it ends by the next one starts. */
export function monophonic(notes: PartNote[]): PartNote[] {
  const s = [...notes].sort((a, b) => a.t - b.t || b.v - a.v);
  const out: PartNote[] = [];
  for (const n of s) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.t - n.t) < EPS) continue;
    if (prev && prev.t + prev.d > n.t) prev.d = Math.max(0.03, n.t - prev.t);
    out.push({ ...n });
  }
  return out;
}

/** Notes cut to the song: none starting at or after `length`, none ringing past it. */
export function clip<X extends { t: number; d?: number }>(items: X[], length: number): X[] {
  return items.filter((x) => x.t >= -EPS && x.t < length - EPS).map((x) => (x.d !== undefined && x.t + x.d > length ? { ...x, d: length - x.t } : x));
}

/** Pitch class helper re-exported for composers. */
export { pc };
