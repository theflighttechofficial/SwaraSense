// Raga-aware harmoniser (FEATURES.md F6.2): picks one chord per slot (half a bar, or longer in slow modes) by dynamic
// programming (Viterbi) over chord candidates built from the raga.
//
// Cost of a path = for every slot, melody notes outside the chord (weighted by how strong the beat is) + a prior for
// plain shapes and for chords on Sa, Ma and Pa + cadence mismatch at section ends; and between slots, the size of the
// bass leap + a per-mode penalty for repeating a chord. The Rng only breaks exact ties (and adds noise when `variety`
// is set, for "suggest another progression"), so the result is a pure function of the context, options and seed.
import { Rng } from '../../generate/rng';
import type { NoteEv } from '../../generate/types';
import { getRaga } from '../../theory/ragas';
import { beatInfo, type ChordEvent, type ContextSection, type MusicalContext } from '../context';
import { chordMoveCosts, type PersonalPrior } from '../personal';
import { chordCandidates, type ChordCandidate, type Shape } from './candidates';
import { pc, romanNumeral, sameChord } from './model';

export type HarmonyMode = 'drone' | 'modal' | 'film' | 'pop' | 'cinematic';
export const HARMONY_MODES: readonly HarmonyMode[] = ['drone', 'modal', 'film', 'pop', 'cinematic'];

/** Version of the harmoniser's output for a given input; bump (and keep the old path) if the result ever changes. */
export const HARMONISER_VERSION = 1;

export interface HarmoniseOptions {
  mode: HarmonyMode;
  /** the lead line, semitones from Sa (default: the context's melodyGuide, if any) */
  melody?: readonly NoteEv[];
  /** 0 = best fit; up to 1 adds seeded noise to the costs so different seeds give different good progressions */
  variety?: number;
  /** offer chords with one tone outside the raga (flagged ragaSafe: false); never in drone or modal mode */
  allowAnya?: boolean;
  /** Phase 13: the user's own chord moves and how much they count; absent (or weight 0) = harmoniser version 1 as it is */
  prior?: PersonalPrior;
}

/** Cost of a chord move the user never makes, at full weight, is 4 x this: about a melody clash. */
export const PRIOR_COST = 0.35;

interface ModeRules {
  shapes: (s: Shape) => boolean;
  inversions: boolean;
  pedal: boolean;
  /** slot length in bars */
  bars: number;
  /** cost for staying on the same chord from one slot to the next */
  repeat: number;
  /** weight of the melody fit */
  melody: number;
}

const TRIADS = (s: Shape) => !s.extensions.length && ['maj', 'min', 'sus2', 'sus4', '5'].includes(s.quality);
export const RULES: Readonly<Record<Exclude<HarmonyMode, 'drone'>, ModeRules>> = {
  modal: { shapes: TRIADS, inversions: false, pedal: false, bars: 0.5, repeat: 0.3, melody: 1 },
  film: { shapes: (s) => s.quality !== 'aug', inversions: true, pedal: true, bars: 0.5, repeat: 0.4, melody: 1 },
  pop: { shapes: (s) => !s.extensions.length && ['maj', 'min', 'sus2', 'sus4'].includes(s.quality), inversions: false, pedal: false, bars: 0.5, repeat: 0.5, melody: 0.8 },
  cinematic: { shapes: (s) => ['maj', 'min', 'sus2', 'sus4', '5'].includes(s.quality) && (!s.extensions.length || s.extensions.join() === 'add9'), inversions: false, pedal: true, bars: 1, repeat: 0.1, melody: 0.7 },
};

/** Beats in one bar of the context's starting meter. */
export function barBeats(ctx: Pick<MusicalContext, 'meter'>): number {
  return ctx.meter.num * (4 / ctx.meter.den);
}

/** Slot length in beats for a mode: half a bar, a whole bar when half a bar is not a whole number of beats or under 2. */
export function slotBeats(ctx: Pick<MusicalContext, 'meter'>, mode: HarmonyMode): number {
  const bar = barBeats(ctx);
  if (mode === 'drone') return bar;
  const want = bar * RULES[mode].bars;
  return Number.isInteger(want) && want >= 2 ? want : bar;
}

interface Slot { t: number; d: number; section: ContextSection; first: boolean; last: boolean }

function slotsFor(ctx: MusicalContext, len: number): Slot[] {
  const out: Slot[] = [];
  for (const s of ctx.sections) {
    const n = Math.max(1, Math.round((s.end - s.start) / len));
    for (let i = 0; i < n; i++) {
      const t = s.start + i * len;
      if (t >= s.end - 1e-6) break;
      out.push({ t, d: Math.min(len, s.end - t), section: s, first: i === 0, last: false });
    }
    // a short remainder joins the last slot
    const last = out[out.length - 1];
    if (last && last.section === s) { last.d = s.end - last.t; last.last = true; }
  }
  return out;
}

/** Melody weight per pitch class in a slot: overlap in beats x (0.5 + strength of the note's onset). */
function melodyWeights(melody: readonly NoteEv[], ctx: MusicalContext, t: number, d: number): number[] {
  const w = new Array<number>(12).fill(0);
  for (const n of melody) {
    const ov = Math.min(n.t + n.d, t + d) - Math.max(n.t, t);
    if (ov <= 1e-6) continue;
    const onset = n.t >= t - 1e-6 ? beatInfo(ctx, n.t).strength : 0.2;
    w[pc(n.p)] += ov * (0.5 + onset);
  }
  return w;
}

const isClash = (x: number, tones: readonly number[]) => tones.some((c) => { const d = Math.abs(c - x) % 12; return d === 1 || d === 11; });

function localCost(c: ChordCandidate, w: readonly number[], slot: Pick<Slot, 'first' | 'last' | 'section'>, rules: { melody: number }): number {
  let cost = 0;
  for (let x = 0; x < 12; x++) {
    if (!w[x] || c.pcs.includes(x)) continue;
    cost += w[x] * rules.melody * (isClash(x, c.pcs) ? 1.5 : 1);
  }
  cost += (1 - c.weight) * 0.6;
  cost += c.root === 0 ? 0 : c.root === 5 || c.root === 7 ? 0.06 : 0.14;
  const holdsSa = c.root === 0 || (c.bass === 0 && c.pcs.includes(7));
  if (slot.last) cost += holdsSa ? 0 : ['intro', 'interlude', 'drop', 'rap'].includes(slot.section.kind) ? 0.5 : 1.2;
  if (slot.first && slot.section.start === 0) cost += c.root === 0 ? 0 : 0.4;
  return cost;
}

function transitionCost(a: ChordCandidate, b: ChordCandidate, repeat: number): number {
  const ba = pc(a.bass ?? a.root), bb = pc(b.bass ?? b.root);
  const leap = Math.min((ba - bb + 12) % 12, (bb - ba + 12) % 12);
  // staying on one chord costs `repeat`; changing only its colour over the same root (sus2 to major) costs part of it
  const same = sameChord(a, b) ? repeat : pc(a.root) === pc(b.root) ? repeat * 0.6 : 0;
  return leap * 0.06 + same;
}

/** Viterbi over a list of per-step local costs. Returns the chosen candidate index per step. */
function viterbi(local: number[][], cands: ChordCandidate[], repeat: number, rng: Rng, prior?: PersonalPrior): number[] {
  const S = local.length, C = cands.length;
  if (!S) return [];
  // transition costs stored by destination (into[j * C + i] = cost of i -> j) so the inner loop reads memory in order
  const into = new Float64Array(C * C);
  for (let i = 0; i < C; i++) for (let j = 0; j < C; j++) into[j * C + i] = transitionCost(cands[i], cands[j], repeat);
  if (prior && prior.weight > 0) {
    for (let i = 0; i < C; i++) {
      const cost = chordMoveCosts(prior.model, cands[i]);
      for (let j = 0; j < C; j++) if (!sameChord(cands[i], cands[j])) into[j * C + i] += PRIOR_COST * Math.min(1, prior.weight) * cost(cands[j]);
    }
  }
  let cost = Float64Array.from(local[0]);
  const back: Int32Array[] = [];
  for (let s = 1; s < S; s++) {
    const next = new Float64Array(C);
    const bk = new Int32Array(C);
    for (let j = 0; j < C; j++) {
      let best = Infinity, arg = 0;
      const row = j * C;
      for (let i = 0; i < C; i++) {
        const v = cost[i] + into[row + i];
        if (v < best - 1e-12) { best = v; arg = i; }
      }
      next[j] = best + local[s][j];
      bk[j] = arg;
    }
    back.push(bk);
    cost = next;
  }
  // exact ties at the end are broken by the Rng (costs already carry a tiny seeded jitter)
  let end = 0;
  for (let j = 1; j < C; j++) if (cost[j] < cost[end] - 1e-12 || (Math.abs(cost[j] - cost[end]) <= 1e-12 && rng.chance(0.5))) end = j;
  const path = new Array<number>(S);
  path[S - 1] = end;
  for (let s = S - 1; s > 0; s--) path[s - 1] = back[s - 1][path[s]];
  return path;
}

export function toEvent(c: ChordCandidate, t: number, d: number): ChordEvent {
  return {
    t, d, root: c.root, quality: c.quality, extensions: [...c.extensions],
    ...(c.bass !== undefined ? { bass: c.bass } : {}),
    function: romanNumeral(c), ragaSafe: c.ragaSafe,
  };
}

/** Joins neighbouring slots with the same chord inside one section into one event. */
export function merge(events: ChordEvent[], ctx: MusicalContext): ChordEvent[] {
  const out: ChordEvent[] = [];
  const sectionOf = (t: number) => ctx.sections.findIndex((s) => t >= s.start - 1e-6 && t < s.end - 1e-6);
  for (const e of events) {
    const prev = out[out.length - 1];
    if (prev && sameChord(prev, e) && Math.abs(prev.t + prev.d - e.t) < 1e-6 && sectionOf(prev.t) === sectionOf(e.t)) prev.d += e.d;
    else out.push({ ...e, extensions: [...e.extensions] });
  }
  return out;
}

/** The drone: Sa and Pa (or Sa and Ma when the raga has no Pa) held through each section. */
function droneTrack(ctx: MusicalContext, notes: readonly number[]): ChordEvent[] {
  const c: ChordCandidate = notes.includes(7)
    ? { root: 0, quality: '5', extensions: [], pcs: [0, 7], ragaSafe: true, weight: 1 }
    : notes.includes(5)
      ? { root: 5, quality: '5', extensions: [], bass: 0, pcs: [0, 5], ragaSafe: true, weight: 1 }
      : { root: 0, quality: '5', extensions: [], pcs: [0, 7], ragaSafe: false, weight: 1 };
  return ctx.sections.map((s) => toEvent(c, s.start, s.end - s.start));
}

/**
 * Chord track for a context. Deterministic for (context, options, seed): the Rng breaks ties and, with `variety`,
 * perturbs the costs.
 */
export function harmonise(ctx: MusicalContext, opts: HarmoniseOptions, rng: Rng): ChordEvent[] {
  const notes = getRaga(ctx.raga).notes;
  if (opts.mode === 'drone') return droneTrack(ctx, notes);
  const rules = RULES[opts.mode];
  const anya = !!opts.allowAnya && opts.mode !== 'modal';
  const cands = chordCandidates(notes, { shapes: rules.shapes, inversions: rules.inversions, pedal: rules.pedal, allowAnya: anya });
  if (!cands.length) return droneTrack(ctx, notes);
  const melody = opts.melody ?? ctx.melodyGuide ?? [];
  const variety = Math.max(0, Math.min(1, opts.variety ?? 0));
  const len = slotBeats(ctx, opts.mode);
  const slots = slotsFor(ctx, len);
  const jitter = () => rng.next() * 1e-9 + (variety ? rng.next() * variety * 0.9 : 0);

  if (opts.mode === 'pop') {
    // a loop of up to four chords per section, chosen against all the melody that falls on each loop position
    const events: ChordEvent[] = [];
    for (const sec of ctx.sections) {
      const ss = slots.filter((s) => s.section === sec);
      const k = Math.min(4, ss.length);
      const local = Array.from({ length: k }, (_, pos) => cands.map((c) => {
        let cost = 0;
        for (let i = pos; i < ss.length; i += k) cost += localCost(c, melodyWeights(melody, ctx, ss[i].t, ss[i].d), { ...ss[i], last: false }, rules);
        if (pos === 0) cost += c.root === 0 ? 0 : 0.6; // loops start at home
        return cost / Math.ceil((ss.length - pos) / k) + jitter();
      }));
      const path = viterbi(local, cands, rules.repeat * 2, rng, opts.prior);
      ss.forEach((s, i) => events.push(toEvent(cands[path[i % k]], s.t, s.d)));
    }
    return merge(events, ctx);
  }

  const local = slots.map((s) => {
    const w = melodyWeights(melody, ctx, s.t, s.d);
    return cands.map((c) => localCost(c, w, s, rules) + jitter());
  });
  const path = viterbi(local, cands, rules.repeat, rng, opts.prior);
  return merge(slots.map((s, i) => toEvent(cands[path[i]], s.t, s.d)), ctx);
}

/** Several different good progressions ("Suggest progression"): seeds derived from `seed`, increasing variety. */
export function suggestProgressions(ctx: MusicalContext, opts: Omit<HarmoniseOptions, 'variety'>, seed: number, count = 5): ChordEvent[][] {
  const out: ChordEvent[][] = [];
  for (const cs of progressionIdeas(ctx, opts, seed, count)) if (cs) out.push(cs);
  return out;
}

/**
 * The steps of suggestProgressions, one harmoniser run per step, so a caller on the UI thread can spread the work
 * over several tasks. Yields a new progression, or null when a step repeated an earlier one; ends after `count`
 * different progressions (or 4 x count tries).
 */
export function* progressionIdeas(ctx: MusicalContext, opts: Omit<HarmoniseOptions, 'variety'>, seed: number, count = 5): Generator<ChordEvent[] | null, void, void> {
  const key = (cs: ChordEvent[]) => cs.map((c) => `${c.t}:${c.root}${c.quality}${c.extensions.join('')}/${c.bass ?? ''}`).join(' ');
  const seen = new Set<string>();
  for (let i = 0; seen.size < count && i < count * 4; i++) {
    const cs = harmonise(ctx, { ...opts, variety: i === 0 ? 0 : Math.min(1, 0.25 + 0.15 * i) }, new Rng((seed + Math.imul(i + 1, 0x9e3779b1)) >>> 0));
    const k = key(cs);
    if (seen.has(k)) { yield null; continue; }
    seen.add(k);
    yield cs;
  }
}

/**
 * Chord choices for one span (the chord lane's menu), best fit first: raga-safe chords of the mode's vocabulary,
 * ranked by the same local cost the harmoniser uses (melody fit, plain shapes, chords on Sa, Ma and Pa).
 */
export function rankChords(ctx: MusicalContext, t: number, d: number, mode: HarmonyMode = 'film', melody: readonly NoteEv[] = ctx.melodyGuide ?? [], limit = 24): ChordEvent[] {
  const rules = RULES[mode === 'drone' ? 'modal' : mode];
  const cands = chordCandidates(getRaga(ctx.raga).notes, { shapes: rules.shapes, inversions: rules.inversions, pedal: rules.pedal });
  const section = ctx.sections.find((s) => t >= s.start - 1e-6 && t < s.end - 1e-6) ?? ctx.sections[ctx.sections.length - 1];
  const w = melodyWeights(melody, ctx, t, d);
  return cands
    .map((c, i) => ({ c, i, cost: localCost(c, w, { first: false, last: false, section }, rules) }))
    .sort((a, b) => a.cost - b.cost || a.i - b.i)
    .slice(0, limit)
    .map(({ c }) => toEvent(c, t, d));
}
