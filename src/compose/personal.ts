// Learn from my songs (FEATURES.md F13.1): a small model of how the user writes, counted from their own projects and
// nothing else. Three variable-order n-gram tables:
//   - steps: how the tune moves, in raga notes (so a habit learned in Mohanam also works in Kalyani), after up to three
//     earlier steps, and, for the same raga, from which swara;
//   - cells: which rhythm a beat gets, after up to two earlier beats, on strong and weak beats;
//   - chords: which chord follows which (roots from Sa).
// Longer contexts are blended into shorter ones by Witten-Bell smoothing, so a rare context leans on common ones.
// The players use it as a prior with a weight: at each choice, with that probability, the model picks instead of the
// player's own rule. Its draws come from their own random stream, so without a model (or at weight 0) a player writes
// exactly what composer version 3 writes. Pure: no storage here (src/studio/personal.ts keeps the samples).
import type { Grammar } from '../generate/grammar';
import type { Rng } from '../generate/rng';
import type { NoteEv } from '../generate/types';
import { getRaga } from '../theory/ragas';
import { pc } from './chords/model';
import { beatInfo, type ChordEvent, type MusicalContext, type Nadai, type Range } from './context';
import { phrasesOf, topLine } from './eval/util';
import { degreeOf, pitchOfDegree } from './themes';

/** Version of the model's format and of the way it is used. Its output at a weight above 0 is frozen with it. */
export const PERSONAL_VERSION = 1;

/** Positions inside a beat are whole numbers of 1/1260 beat: every nadai (3, 4, 5, 7, 9) and triplets fit exactly. */
const UNITS = 1260;
const EPS = 1e-6;

/** What is kept of one song: sequences of steps, rhythm cells and chords. No audio, no lyrics, no names of notes. */
export interface SongSample {
  /** the project's id (learning the song again replaces its sample) */
  id: string;
  name: string;
  raga: string;
  nadai: Nadai;
  /** the tunes' phrases as raga degrees */
  lines: number[][];
  /** each phrase's beats: [accent 0-2, cell] */
  rhythm: [number, string][][];
  /** the chord track, as "root:quality", repeats joined */
  chords: string[];
  notes: number;
}

type Table = Record<string, Record<string, number>>;

export interface PersonalModel {
  version: typeof PERSONAL_VERSION;
  songs: number;
  notes: number;
  steps: Table;
  cells: Table;
  chords: Table;
}

export interface PersonalPrior {
  model: PersonalModel;
  /** 0 = the player's own rules, 1 = the user's habits wherever the raga and the chords allow */
  weight: number;
}

const accentOf = (ctx: Pick<MusicalContext, 'tala'>, beat: number): number => {
  const s = beatInfo(ctx, beat).strength;
  return s >= 0.75 ? 2 : s >= 0.55 ? 1 : 0;
};

const chordKey = (c: Pick<ChordEvent, 'root' | 'quality'>) => `${pc(c.root)}:${c.quality}`;

// ------------------------------------------------------------------------------------------------ learning

/** A song's sample from its context, its tunes (semitones from Sa, song time) and its chord track. */
export function sampleOf(ctx: MusicalContext, tunes: readonly (readonly NoteEv[])[], meta: { id: string; name: string }): SongSample {
  const raga = getRaga(ctx.raga).notes;
  const nadai = ctx.tala.nadai;
  // timing is read on the grid it was written on: 12ths of a beat hold 16ths and triplets
  const div = nadai === 4 ? 12 : nadai;
  const lines: number[][] = [];
  const rhythm: [number, string][][] = [];
  let notes = 0;
  for (const tune of tunes) {
    const line = topLine(tune.map((n) => ({ ...n, t: Math.round(n.t * div) / div })));
    for (const ph of phrasesOf(line, 0.5)) {
      if (ph.length < 2) continue;
      notes += ph.length;
      lines.push(ph.map((n) => degreeOf(n.p, raga)));
      const from = Math.floor(ph[0].t + EPS), last = Math.floor(ph[ph.length - 1].t + EPS);
      const cells: [number, string][] = [];
      for (let b = from; b <= last; b++) {
        const on = ph.filter((n) => n.t >= b - EPS && n.t < b + 1 - EPS).map((n) => Math.round((n.t - b) * UNITS));
        cells.push([accentOf(ctx, b), on.length ? on.join('.') : '-']);
      }
      rhythm.push(cells);
    }
  }
  const chords: string[] = [];
  for (const c of [...ctx.chordTrack].sort((a, b) => a.t - b.t)) { const k = chordKey(c); if (chords[chords.length - 1] !== k) chords.push(k); }
  return { id: meta.id, name: meta.name, raga: ctx.raga, nadai, lines, rhythm, chords, notes };
}

const stepKeys = (hist: readonly number[], raga: string, place: number): string[] => {
  const h = hist.length;
  const keys = ['0'];
  if (h >= 1) keys.push(`1|${hist[h - 1]}`);
  keys.push(`r0|${raga}|${place}`);
  if (h >= 2) keys.push(`2|${hist[h - 2]},${hist[h - 1]}`);
  if (h >= 1) keys.push(`r1|${raga}|${place}|${hist[h - 1]}`);
  if (h >= 3) keys.push(`3|${hist[h - 3]},${hist[h - 2]},${hist[h - 1]}`);
  if (h >= 2) keys.push(`r2|${raga}|${place}|${hist[h - 2]},${hist[h - 1]}`);
  return keys;
};
const cellKeys = (prev: readonly string[], accent: number): string[] => {
  const h = prev.length;
  const keys = ['0', `a|${accent}`];
  if (h >= 1) keys.push(`1|${accent}|${prev[h - 1]}`);
  if (h >= 2) keys.push(`2|${accent}|${prev[h - 2]};${prev[h - 1]}`);
  return keys;
};
const chordKeys = (prev: readonly string[]): string[] => {
  const h = prev.length;
  const keys = ['0'];
  if (h >= 1) keys.push(`1|${prev[h - 1]}`);
  if (h >= 2) keys.push(`2|${prev[h - 2]};${prev[h - 1]}`);
  return keys;
};

const add = (t: Table, keys: readonly string[], sym: string) => { for (const k of keys) { const row = (t[k] ??= {}); row[sym] = (row[sym] ?? 0) + 1; } };

/** The model of a set of songs, or null when there is nothing to learn from. */
export function buildPersonal(samples: readonly SongSample[]): PersonalModel | null {
  const m: PersonalModel = { version: PERSONAL_VERSION, songs: samples.length, notes: 0, steps: {}, cells: {}, chords: {} };
  for (const s of samples) {
    m.notes += s.notes;
    const N = getRaga(s.raga).notes.length;
    for (const line of s.lines) {
      const hist: number[] = [];
      for (let i = 1; i < line.length; i++) {
        const step = line[i] - line[i - 1];
        add(m.steps, stepKeys(hist, s.raga, ((line[i - 1] % N) + N) % N), String(step));
        hist.push(step);
      }
    }
    for (const ph of s.rhythm) {
      const hist: string[] = [];
      for (const [accent, cell] of ph) { add(m.cells, cellKeys(hist, accent), cell); hist.push(cell); }
    }
    s.chords.forEach((c, i) => add(m.chords, chordKeys(s.chords.slice(Math.max(0, i - 2), i)), c));
  }
  return m.notes ? m : null;
}

/** What comes next after a context: probabilities by symbol, sorted by symbol. Keys go from the shortest context up. */
function predict(t: Table, keys: readonly string[]): [string, number][] {
  let p = new Map<string, number>();
  for (const k of keys) {
    const row = t[k];
    if (!row) continue;
    const syms = Object.keys(row);
    const total = syms.reduce((a, s) => a + row[s], 0);
    if (!p.size) { for (const s of syms) p.set(s, row[s] / total); continue; }
    // Witten-Bell: the more different things followed a context, the more it leans on the shorter one
    const own = total / (total + syms.length);
    const next = new Map<string, number>();
    for (const [s, v] of p) next.set(s, (1 - own) * v);
    for (const s of syms) next.set(s, (next.get(s) ?? 0) + own * (row[s] / total));
    p = next;
  }
  return [...p.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

function draw(options: readonly [string, number][], rng: Rng): string | null {
  const total = options.reduce((a, x) => a + x[1], 0);
  if (!(total > 0)) return null;
  let r = rng.next() * total;
  for (const [s, v] of options) { r -= v; if (r <= 0) return s; }
  return options[options.length - 1][0];
}

// ------------------------------------------------------------------------------------------------ playing

/** One player's use of the model while it writes a part: its own random stream and the song's raga and nadai. */
export class StyleVoice {
  private readonly model: PersonalModel;
  private readonly weight: number;
  private readonly ctx: MusicalContext;
  private readonly notes: number[];
  private readonly rng: Rng;

  constructor(prior: PersonalPrior, ctx: MusicalContext, rng: Rng) {
    this.model = prior.model;
    this.weight = Math.max(0, Math.min(1, prior.weight));
    this.ctx = ctx;
    this.notes = getRaga(ctx.raga).notes;
    this.rng = rng;
  }

  /** Does the user's habit decide this choice? */
  private mine(): boolean { return this.rng.next() < this.weight; }

  /** A cell fits when all its onsets lie on the song's nadai (16ths and triplets in chatusra). */
  private fits(cell: string): boolean {
    if (cell === '-') return true;
    const nadai = this.ctx.tala.nadai;
    return cell.split('.').every((x) => { const v = Number(x); return nadai === 4 ? v % (UNITS / 4) === 0 || v % (UNITS / 3) === 0 : v % (UNITS / nadai) === 0; });
  }

  /**
   * The onsets of a phrase between `from` and `to`, each beat either as the player wrote it or with one of the user's
   * rhythm cells. The first onset of the phrase stays, so phrases keep their place.
   */
  onsets(base: readonly number[], from: number, to: number): number[] {
    const out: number[] = [];
    const hist: string[] = [];
    for (let b = Math.floor(from + EPS); b < to - EPS; b++) {
      const own = base.filter((t) => t >= b - EPS && t < b + 1 - EPS);
      let cell = own.length ? own.map((t) => Math.round((t - b) * UNITS)).join('.') : '-';
      if (this.mine()) {
        const pick = draw(predict(this.model.cells, cellKeys(hist, accentOf(this.ctx, b))).filter(([c]) => this.fits(c)), this.rng);
        if (pick !== null) {
          cell = pick;
          const ts = pick === '-' ? [] : pick.split('.').map((x) => b + Number(x) / UNITS);
          out.push(...ts.filter((t) => t >= from - EPS && t < to - EPS));
          hist.push(cell);
          continue;
        }
      }
      out.push(...own);
      hist.push(cell);
    }
    if (base.length && !out.some((t) => Math.abs(t - base[0]) < EPS)) out.push(base[0]);
    const sorted = [...new Set(out)].sort((a, b) => a - b);
    return sorted.length >= 2 ? sorted : [...base];
  }

  /**
   * The next pitch after a line of pitches, by the user's steps, or null to keep the player's own. It stays in the
   * range, follows the raga's way up and down, and meets `allow` (a chord tone on a strong beat) when it can.
   */
  next(line: readonly number[], range: Range, g: Grammar, allow?: (p: number) => boolean): number | null {
    if (!line.length || !this.mine()) return null;
    const N = this.notes.length;
    const degs = line.slice(-4).map((p) => degreeOf(p, this.notes));
    const hist: number[] = [];
    for (let i = 1; i < degs.length; i++) hist.push(degs[i] - degs[i - 1]);
    const cur = line[line.length - 1], deg = degs[degs.length - 1];
    const options = predict(this.model.steps, stepKeys(hist, this.ctx.raga, ((deg % N) + N) % N))
      .map(([s, v]): { p: number; v: number } => ({ p: pitchOfDegree(deg + Number(s), this.notes), v }))
      .filter((x) => x.p >= range.lo && x.p <= range.hi && (x.p === cur || g.isLegal(cur, x.p)));
    const good = allow ? options.filter((x) => allow(x.p)) : options;
    if (allow && !good.length) return null;
    const pick = draw(good.map((x) => [String(x.p), x.v]), this.rng);
    return pick === null ? null : Number(pick);
  }
}

/** The voice of a prior, or null when there is none (or its weight is 0): then nothing is drawn at all. */
export function voiceOf(prior: PersonalPrior | undefined, ctx: MusicalContext, rng: () => Rng): StyleVoice | null {
  return prior && prior.weight > 0 ? new StyleVoice(prior, ctx, rng()) : null;
}

// ------------------------------------------------------------------------------------------------ chords and matching

/**
 * How unlike the user's habits a chord move is: 0 for the chord they most often go to next, up to 4 for one they never
 * use. 0 for every move when no chords were learned.
 */
export function chordMoveCosts(model: PersonalModel, from: Pick<ChordEvent, 'root' | 'quality'>): (to: Pick<ChordEvent, 'root' | 'quality'>) => number {
  const p = new Map(predict(model.chords, chordKeys([chordKey(from)])));
  const top = Math.max(0, ...p.values());
  if (!(top > 0)) return () => 0;
  return (to) => { const v = p.get(chordKey(to)); return v ? Math.min(4, Math.log(top / v)) : 4; };
}

/** Share of a line's three-step figures that the user's own tunes contain, 0-1 (null for a line too short to have one). */
export function styleMatch(model: PersonalModel, notes: readonly NoteEv[], raga: string): number | null {
  const scale = getRaga(raga).notes;
  let all = 0, mine = 0;
  for (const ph of phrasesOf(topLine(notes), 0.5)) {
    const d = ph.map((n) => degreeOf(n.p, scale));
    for (let i = 3; i < d.length; i++) {
      all++;
      if (model.steps[`2|${d[i - 2] - d[i - 3]},${d[i - 1] - d[i - 2]}`]?.[String(d[i] - d[i - 1])]) mine++;
    }
  }
  return all ? mine / all : null;
}

// ------------------------------------------------------------------------------------------------ stored samples

const ints = (x: unknown): x is number[] => Array.isArray(x) && x.every((v) => Number.isInteger(v));

/** A clean sample from stored data, or null. */
export function parseSample(raw: unknown): SongSample | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<SongSample>;
  if (typeof r.id !== 'string' || typeof r.name !== 'string' || typeof r.raga !== 'string' || ![3, 4, 5, 7, 9].includes(r.nadai as number)) return null;
  if (!Array.isArray(r.lines) || !r.lines.every(ints) || !Array.isArray(r.rhythm) || !Array.isArray(r.chords)) return null;
  const rhythm = r.rhythm.filter(Array.isArray).map((ph) => ph.filter((c) => Array.isArray(c) && Number.isInteger(c[0]) && typeof c[1] === 'string' && /^(-|\d+(\.\d+)*)$/.test(c[1])).map((c): [number, string] => [c[0], c[1]]));
  return {
    id: r.id, name: r.name, raga: r.raga, nadai: r.nadai as Nadai, lines: r.lines.map((l) => [...l]), rhythm,
    chords: r.chords.filter((c): c is string => typeof c === 'string'), notes: r.lines.reduce((a, l) => a + l.length, 0),
  };
}
