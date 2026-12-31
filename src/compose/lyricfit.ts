// Lyrics to melody (FEATURES.md F13.2): sets the syllables of a line on a phrase of the tune. Two ways, both by
// dynamic programming over the same costs:
//   - placeOnNotes: the tune stays as it is; each syllable gets one note, or several when there are notes to spare;
//   - fitRhythm: the phrase is re-timed for the words, keeping its place, its pitches in order of time and as many
//     of its note starts as the words allow.
// Costs: a long vowel wants a beat or more, a short one less; the stressed syllable of a word wants a strong beat;
// the line's last syllable wants a strong beat most of all. A line that needs more time than the phrase has is
// reported as such, so the caller can offer to split it. Pure: no Web Audio, no DOM, no randomness.
import type { Syllable } from '../theory/prosody';
import { phraseBeats, strengthAt } from './composers/common';
import type { MusicalContext } from './context';
import type { PartNote } from './part';

const EPS = 1e-6;
/** A syllable held on from the note before (a melisma). */
export const HOLD = '_';

/** A beat at least this strong counts as strong. */
export const STRONG = 0.55;

/**
 * How strong a beat is for the words: the tala's own strength (sama, group starts, claps and waves), and the accents
 * of the bar the song is counted in: its first beat, and the middle beat of a bar of 4, 6 or 8 (beat 3 of 4/4).
 */
export function accentAt(ctx: Pick<MusicalContext, 'tala' | 'meter'>, t: number): number {
  const tala = strengthAt(ctx as MusicalContext, t);
  const bar = ctx.meter.num * (4 / ctx.meter.den);
  if (bar <= 0 || Math.abs(t - Math.round(t)) > 1e-6) return tala;
  const b = ((Math.round(t) % bar) + bar) % bar;
  if (b === 0) return Math.max(tala, 0.75);
  return bar >= 4 && bar % 2 === 0 && b === bar / 2 ? Math.max(tala, 0.6) : tala;
}

export interface LyricReport {
  syllables: number;
  notes: number;
  /** long vowels, and how many of them are on a note of a beat or more */
  longs: number;
  longOk: number;
  /** stressed syllables, and how many start on a strong beat */
  stresses: number;
  stressOk: number;
  /** the last syllable starts on a strong beat */
  endStrong: boolean;
  /** 0-1: long vowels 50%, stress 25%, the ending 25% */
  score: number;
  reasons: string[];
}

export interface LyricFit {
  /** the phrase's notes with their syllables (`ly`); a held note carries HOLD */
  notes: PartNote[];
  /** index in `notes` of each syllable's first note */
  starts: number[];
  report: LyricReport;
}

/** The text a note carries: the syllable, with a hyphen when its word goes on. */
export const noteText = (s: Pick<Syllable, 'text' | 'last'>): string => (s.last ? s.text : `${s.text}-`);

/** Seconds a syllable needs at least, to be sung clearly. */
const MIN_SEC = 0.13;

/** How badly a length (beats) suits a syllable. `lastOne`: the line's last syllable may ring as long as it likes. */
function lengthCost(s: Syllable, d: number, beatSec: number, lastOne: boolean): number {
  let c = d * beatSec < MIN_SEC ? 4 : 0;
  if (s.long) c += d < 1 - EPS ? 1.5 + 5 * (1 - d) : lastOne ? 0 : Math.max(0, d - 2) * 0.5;
  else if (lastOne) c += d < 1 - EPS ? 0.8 * (1 - d) : 0;
  else if (s.heavy) c += d < 0.5 - EPS ? 3 * (0.5 - d) : d > 1 + EPS ? 0.3 + 1.3 * (d - 1) : 0;
  else c += d > 1 + EPS ? 0.8 + 1.6 * (d - 1) : Math.max(0, d - 0.5) * 0.8;
  return c;
}

/** How badly a start (its beat strength) suits a syllable. */
function startCost(s: Syllable, strength: number, lastOne: boolean): number {
  const c = s.stress * (1 - strength) + (1 - s.stress) * 0.5 * Math.max(0, strength - 0.5);
  return lastOne ? c + (strength >= STRONG - EPS ? 0.6 * (1 - strength) : 3) : c;
}

function report(ctx: MusicalContext, notes: readonly PartNote[], starts: readonly number[], syl: readonly Syllable[]): LyricReport {
  let longs = 0, longOk = 0, stresses = 0, stressOk = 0;
  syl.forEach((s, i) => {
    const n = notes[starts[i]];
    if (s.long) { longs++; if (n.d >= 1 - 0.06) longOk++; }
    if (s.stress === 1) { stresses++; if (accentAt(ctx, n.t) >= STRONG - EPS) stressOk++; }
  });
  const end = notes[starts[starts.length - 1]];
  const endStrong = !!end && accentAt(ctx, end.t) >= STRONG - EPS;
  const reasons: string[] = [];
  if (longs) reasons.push(longOk === longs ? 'Every long vowel is held for a beat or more.' : `${longOk} of ${longs} long vowels are held for a beat or more.`);
  if (stresses) reasons.push(stressOk === stresses ? 'Every word\'s stress lands on a strong beat.' : `${stressOk} of ${stresses} word stresses land on a strong beat.`);
  reasons.push(endStrong ? 'The line ends on a strong beat.' : 'The line ends on a weak beat.');
  const share = (a: number, b: number) => (b ? a / b : 1);
  return {
    syllables: syl.length, notes: notes.length, longs, longOk, stresses, stressOk, endStrong,
    score: 0.5 * share(longOk, longs) + 0.25 * share(stressOk, stresses) + 0.25 * (endStrong ? 1 : 0), reasons,
  };
}

const beatSecOf = (ctx: MusicalContext) => 60 / Math.max(20, ctx.tempo.bpm);

/**
 * The words on the notes as they are: every note gets a syllable or holds the one before it. Null when the line has
 * more syllables than the phrase has notes (or either is empty).
 */
export function placeOnNotes(ctx: MusicalContext, phrase: readonly PartNote[], syl: readonly Syllable[]): LyricFit | null {
  const notes = [...phrase].sort((a, b) => a.t - b.t);
  const n = syl.length, m = notes.length;
  if (!n || !m || n > m) return null;
  const sec = beatSecOf(ctx);
  // f[i][j]: cheapest way to have syllable i start on note j
  const f = Array.from({ length: n }, () => new Float64Array(m).fill(Infinity));
  const back = Array.from({ length: n }, () => new Int32Array(m).fill(-1));
  const runCost = (s: Syllable, a: number, b: number, lastOne: boolean): number => {
    // syllable s on notes a..b-1: the first note's own length counts for a long vowel, held notes cost a little
    const c = lengthCost(s, notes[a].d, sec, lastOne && b - a === 1);
    let hold = 0;
    for (let k = a + 1; k < b; k++) {
      const gap = notes[k].t - (notes[k - 1].t + notes[k - 1].d);
      hold += (s.long || lastOne ? 0.25 : 1.1) + (gap >= 0.25 - EPS ? 3 : 0);
    }
    return c + hold;
  };
  f[0][0] = startCost(syl[0], accentAt(ctx, notes[0].t), n === 1);
  for (let i = 1; i < n; i++) {
    for (let j = i; j <= m - (n - i); j++) {
      const sc = startCost(syl[i], accentAt(ctx, notes[j].t), i === n - 1);
      for (let k = i - 1; k < j; k++) {
        if (f[i - 1][k] === Infinity) continue;
        const v = f[i - 1][k] + runCost(syl[i - 1], k, j, false) + sc;
        if (v < f[i][j] - 1e-12) { f[i][j] = v; back[i][j] = k; }
      }
    }
  }
  let best = -1, bestV = Infinity;
  for (let j = n - 1; j < m; j++) {
    const v = f[n - 1][j] === Infinity ? Infinity : f[n - 1][j] + runCost(syl[n - 1], j, m, true);
    if (v < bestV - 1e-12) { bestV = v; best = j; }
  }
  if (best < 0) return null;
  const starts = new Array<number>(n);
  for (let i = n - 1, j = best; i >= 0; i--) { starts[i] = j; j = back[i][j]; }
  const out = notes.map((x): PartNote => ({ ...x, ly: HOLD }));
  starts.forEach((j, i) => { out[j].ly = noteText(syl[i]); });
  return { notes: out, starts, report: report(ctx, out, starts, syl) };
}

export interface PhraseWindow {
  from: number;
  /** where the line has to be over (before the breath and the next phrase) */
  to: number;
  notes: readonly PartNote[];
}

/** Beats a line needs at the least: a beat for each long vowel, half for a heavy syllable, a quarter for the rest. */
export function beatsNeeded(syl: readonly Syllable[]): number {
  return syl.reduce((a, s, i) => a + (s.long ? 1 : i === syl.length - 1 ? 0.5 : s.heavy ? 0.5 : 0.25), 0);
}

/**
 * The phrase re-timed for the words: one onset per syllable on the tala's pulse grid, pitches taken from the tune at
 * those times. Notes of the tune a beat or more into a long vowel stay, as a melisma. Null when the phrase is too
 * short for the line.
 */
export function fitRhythm(ctx: MusicalContext, win: PhraseWindow, syl: readonly Syllable[]): LyricFit | null {
  const base = [...win.notes].sort((a, b) => a.t - b.t);
  const n = syl.length;
  if (!n || !base.length || beatsNeeded(syl) > win.to - win.from + EPS) return null;
  const nadai = ctx.tala.nadai;
  const q = nadai === 4 ? 4 : nadai; // steps per beat
  const k0 = Math.ceil(win.from * q - EPS);
  const S = Math.floor((win.to - k0 / q) * q + EPS); // steps in the window
  if (S < n) return null;
  const sec = beatSecOf(ctx);
  const at = (s: number) => (k0 + s) / q;
  const onset = new Set(base.map((x) => Math.round(x.t * q) - k0));
  const strength = Array.from({ length: S + 1 }, (_, s) => accentAt(ctx, at(s)));
  // cumulative count of tune onsets, to price the ones a syllable swallows
  const cum = new Int32Array(S + 2);
  for (let s = 0; s <= S; s++) cum[s + 1] = cum[s] + (onset.has(s) ? 1 : 0);
  const inside = (a: number, b: number) => Math.max(0, cum[b] - cum[a + 1]); // onsets in (a, b)
  const place = (i: number, s: number) => {
    const offGrid = q === 4 && (k0 + s) % 2 !== 0 ? 0.2 : 0;
    return startCost(syl[i], strength[s], i === n - 1) + (onset.has(s) ? 0 : 0.3) + offGrid;
  };
  const span = (i: number, a: number, b: number) => lengthCost(syl[i], (b - a) / q, sec, i === n - 1) + inside(a, b) * (syl[i].long ? 0.04 : 0.15);
  const f = Array.from({ length: n }, () => new Float64Array(S).fill(Infinity));
  const back = Array.from({ length: n }, () => new Int32Array(S).fill(-1));
  // the line may start up to a beat into the phrase
  for (let s = 0; s < Math.min(S, q + 1); s++) f[0][s] = place(0, s) + (s / q) * 0.5;
  for (let i = 1; i < n; i++) {
    for (let s = i; s < S; s++) {
      let best = Infinity, arg = -1;
      for (let r = i - 1; r < s; r++) {
        if (f[i - 1][r] === Infinity) continue;
        const v = f[i - 1][r] + span(i - 1, r, s);
        if (v < best - 1e-12) { best = v; arg = r; }
      }
      if (arg >= 0) { f[i][s] = best + place(i, s); back[i][s] = arg; }
    }
  }
  let end = -1, endV = Infinity;
  for (let s = n - 1; s < S; s++) {
    if (f[n - 1][s] === Infinity) continue;
    const v = f[n - 1][s] + span(n - 1, s, S);
    if (v < endV - 1e-12) { endV = v; end = s; }
  }
  if (end < 0) return null;
  const slots = new Array<number>(n);
  for (let i = n - 1, s = end; i >= 0; i--) { slots[i] = s; s = back[i][s]; }
  // the tune's note sounding at (or last heard before) a time
  const tuneAt = (t: number) => { let x = base[0]; for (const b of base) if (b.t <= t + EPS) x = b; return x; };
  const out: PartNote[] = [];
  const starts: number[] = [];
  slots.forEach((s, i) => {
    const t = at(s), stop = i + 1 < n ? at(slots[i + 1]) : Math.min(win.to, at(S));
    const src = tuneAt(t);
    const make = (from: number, to: number, x: PartNote, ly: string): PartNote => {
      const same = Math.abs(x.t - from) < EPS;
      const note: PartNote = { t: from, d: to - from, p: x.p, v: x.v, ly };
      // an ornament belongs to the note it was written for
      if (same && x.g) note.g = { ...x.g };
      if (same && x.a) note.a = x.a;
      return note;
    };
    starts.push(out.length);
    const held = syl[i].long || i === n - 1 ? base.filter((x) => x.t >= t + 1 - EPS && x.t < stop - 0.24) : [];
    let from = t, x = src, ly = noteText(syl[i]);
    for (const h of held) {
      if (h.p === x.p) continue;
      out.push(make(from, h.t, x, ly));
      from = h.t; x = h; ly = HOLD;
    }
    out.push(make(from, stop, x, ly));
  });
  return { notes: out, starts, report: report(ctx, out, starts, syl) };
}

/**
 * The phrases a tune is sung in: broken at rests of half a beat or more, and a run much longer than a line of the
 * tala broken at its cycles. Each has the window its words may use: up to a short breath before the next phrase.
 */
export function singPhrases(ctx: MusicalContext, tune: readonly PartNote[]): PhraseWindow[] {
  const line = [...tune].sort((a, b) => a.t - b.t || b.p - a.p).filter((n, i, a) => i === 0 || n.t > a[i - 1].t + EPS);
  const L = phraseBeats(ctx);
  const groups: PartNote[][] = [];
  let cur: PartNote[] = [];
  const cut = () => { if (cur.length) groups.push(cur); cur = []; };
  for (const n of line) {
    const prev = cur[cur.length - 1];
    if (prev) {
      const rest = n.t - (prev.t + prev.d) >= 0.5 - EPS;
      const cycle = Math.floor((n.t + EPS) / L) > Math.floor((cur[0].t + EPS) / L) && n.t - cur[0].t >= 0.75 * L - EPS;
      if (rest || cycle) cut();
    }
    cur.push(n);
  }
  cut();
  return groups.map((g, i) => {
    const from = g[0].t, last = g[g.length - 1];
    const next = groups[i + 1]?.[0].t ?? ctx.length;
    const own = last.t + last.d;
    // the words may ring into the rest before the next phrase, but leave a breath
    const to = Math.max(Math.min(own, next), Math.min(next - 0.5, from + L - 0.5));
    return { from, to: Math.min(to, ctx.length), notes: g };
  });
}

export type FitChoice = 'place' | 'tweak' | 'split';

export interface LineOptions {
  /** words on the notes as they are (null: more syllables than notes) */
  place: LyricFit | null;
  /** the phrase re-timed for the words (null: the phrase is too short) */
  tweak: LyricFit | null;
  /** what to do: keep the tune, change its rhythm, or split the line over two phrases */
  best: FitChoice;
  why: string;
}

/** Every way to sing a line on a phrase, and the one to suggest. */
export function lineOptions(ctx: MusicalContext, win: PhraseWindow, syl: readonly Syllable[]): LineOptions {
  const place = placeOnNotes(ctx, win.notes, syl);
  const tweak = fitRhythm(ctx, win, syl);
  const good = (f: LyricFit | null) => !!f && (f.report.longs === 0 || f.report.longOk / f.report.longs >= 0.9);
  if (good(place) && place!.report.score >= (tweak?.report.score ?? 0) - 0.1) return { place, tweak, best: 'place', why: 'The words fit the tune as it is.' };
  if (tweak && (good(tweak) || tweak.report.score >= (place?.report.score ?? 0))) {
    const over = syl.length - win.notes.length;
    return { place, tweak, best: 'tweak', why: over > 0 ? `The line has ${over} more syllable${over > 1 ? 's' : ''} than the phrase has notes: re-time the tune for the words.` : 'Re-timing the tune gives the long vowels and stresses their beats.' };
  }
  if (place && !tweak) return { place, tweak, best: 'split', why: 'The phrase is too short for the long vowels: split the line over two phrases, or shorten it.' };
  return { place, tweak, best: 'split', why: 'The line is too long for this phrase: split it over two phrases, or shorten it.' };
}
