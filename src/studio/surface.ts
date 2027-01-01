// The play surface without its sound and its screen (Phase 17, FEATURES.md F17.5): which swara is where in each layout,
// the pitch under a finger, and how what the fingers did becomes notes with gamakas, hits and vibrato at the beats
// where they were heard. A finger only ever reaches the raga's own notes or slides between them. Pure.
import { splineAt } from '../generate/gamaka';
import type { Gamaka, GamakaPoint } from '../generate/types';
import { getRaga } from '../theory/ragas';
import { lastPhrase, type HeldEvent } from './capture';
import { autoValue } from './compile';
import { quantize } from './edit';
import { getKit } from './instruments/kits';
import { samplerPads } from './instruments/sampler';
import { uid, type AutoPoint, type Project, type Region, type StudioHit, type StudioNote, type Track } from './model';
import { meterOf, tempoOf } from './tempo';
import { centsOf } from './tuning';

type Scale = Pick<Project, 'ragaId' | 'tuning' | 'tonicMidi'>;

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

// ------------------------------------------------------------------------------------------------ layouts

export type Layout = 'pads' | 'keys' | 'glide';

/** One swara on the surface. */
export interface Spot {
  /** written MIDI note */
  p: number;
  /** semitones above Sa, 0 to 11 */
  pc: number;
  /** the pitch it sounds at: MIDI, with the project's tuning */
  m: number;
  /** the raga has it only on the way up, or only on the way down */
  way?: 'up' | 'down';
}

/** The raga's notes from one MIDI note to another, both included, lowest first. */
export function spotsBetween(p: Scale, lo: number, hi: number): Spot[] {
  const raga = getRaga(p.ragaId);
  const pcs = (path: number[]) => new Set(path.map((x) => ((x % 12) + 12) % 12));
  const up = pcs(raga.aro), down = pcs(raga.avaro);
  const out: Spot[] = [];
  for (let m = lo; m <= hi; m++) {
    const pc = (((m - p.tonicMidi) % 12) + 12) % 12;
    if (raga.notes.includes(pc)) out.push({ p: m, pc, m: m + centsOf(p, m) / 100, ...(up.has(pc) === down.has(pc) ? {} : { way: up.has(pc) ? 'up' as const : 'down' as const }) });
  }
  return out;
}

/** The Sa that each row begins with, lowest row first. Of three rows the middle one is the octave asked for, of two the lower one. */
const rowTonics = (p: Scale, octave: number, rows: number) => Array.from({ length: rows }, (_, i) => p.tonicMidi + 12 * (octave - Math.floor((rows - 1) / 2) + i));

/** Pads: a row for each octave, from Sa up to the last note before the next Sa, or (`top`) up to that Sa as well. */
export const padRows = (p: Scale, octave: number, rows: number, top = true): Spot[][] => rowTonics(p, octave, rows).map((sa) => spotsBetween(p, sa, sa + (top ? 12 : 11)));

/** Keys: two octaves from Sa in one row, or on a narrow screen an octave in each of two. */
export function keyRows(p: Scale, octave: number, split = false): Spot[][] {
  const sa = p.tonicMidi + 12 * octave;
  return split ? [spotsBetween(p, sa, sa + 12), spotsBetween(p, sa + 12, sa + 24)] : [spotsBetween(p, sa, sa + 24)];
}

/** A strip: the pitch goes on without steps from `lo` to `hi` (MIDI), with a fret at each swara. */
export interface Strip { lo: number; hi: number; frets: Spot[] }

/** Glide: strips of an octave, each with the swara below its first Sa and the one above its last. */
export function strips(p: Scale, octave: number, rows: number): Strip[] {
  return rowTonics(p, octave, rows).map((sa) => {
    const frets = [...spotsBetween(p, sa - 12, sa - 1).slice(-1), ...spotsBetween(p, sa, sa + 12), ...spotsBetween(p, sa + 13, sa + 24).slice(0, 1)];
    return { lo: frets[0].m - 0.45, hi: frets[frets.length - 1].m + 0.45, frets };
  });
}

/** The octave (0 = the project's own Sa) in which `rows` rows, or the two octaves of keys, lie best over a sound's comfortable range. */
export function homeOctave(p: Scale, rows: number, [lo, hi]: readonly [number, number]): number {
  const middle = 12 * (rows / 2 - Math.floor((rows - 1) / 2));
  return Math.round(((lo + hi) / 2 - p.tonicMidi - middle) / 12) || 0;
}

/** A row of the surface. Its cells are as wide as each other; an empty one fills up the last row of a kit. */
export type Row = { spots: Spot[] } | { strip: Strip } | { pads: (DrumPad | null)[] };

/** The least a pad may be wide (pixels), so that a finger finds it. */
export const PAD = 40;

/** Rows, of an octave each, for which a field `h` pixels high has room. Keys always show two octaves. */
const rowsIn = (layout: Layout, h: number) => (layout === 'keys' ? 2 : h >= (layout === 'glide' ? 270 : 180) ? 3 : h >= 110 ? 2 : 1);

/** The octave to show: `shift` octaves from where the sound is at home, as far as MIDI notes go. */
export const octaveFor = (p: Scale, layout: Layout, range: readonly [number, number], shift: number, h: number): number =>
  clamp(homeOctave(p, rowsIn(layout, h), range) + shift, Math.ceil((24 - p.tonicMidi) / 12), Math.floor((96 - p.tonicMidi) / 12));

/** What of a layout fits into `w` by `h` pixels: its rows, the highest notes first. */
export function layOut(p: Scale, layout: Layout, octave: number, w: number, h: number): Row[] {
  const notes = getRaga(p.ragaId).notes.length, rows = rowsIn(layout, h);
  if (layout === 'glide') return strips(p, octave, rows).map((strip) => ({ strip })).reverse();
  const own = layout === 'keys' ? keyRows(p, octave, w < PAD * (2 * notes + 1)) : padRows(p, octave, rows, w >= PAD * (notes + 1));
  return own.map((spots) => ({ spots })).reverse();
}

/** Drum pads in rows, as near to square as they can be. The first one is at the bottom left, as on a drum machine. */
export function drumRows(pads: readonly DrumPad[], w: number, h: number): Row[] {
  let cols = 1, best = 0;
  for (let c = 1; c <= pads.length; c++) {
    const size = Math.min(w / c, h / Math.ceil(pads.length / c));
    if (size > best) { best = size; cols = c; }
  }
  return Array.from({ length: Math.ceil(pads.length / cols) }, (_, r) => ({ pads: Array.from({ length: cols }, (_x, c) => pads[r * cols + c] ?? null) })).reverse();
}

/** Strokes of the classic percussion, by instrument. */
export const STROKE_SETS: Record<string, string[]> = {
  'Drum kit': ['kick', 'snare', 'rim', 'clap', 'hat', 'ohat', 'tom', 'tom_hi', 'crash', 'shaker', 'tamb', 'snap', 'sub808', 'impact', 'riser'],
  Mridangam: ['tha', 'dhi', 'thom', 'nam', 'dhin', 'chapu', 'ka', 'ke', 'gumki'],
  Tabla: ['na', 'tin', 'tun', 'ge', 'ge_bend', 'dha', 'dhinT'],
  'Folk & temple': ['parai', 'parai_low', 'thavil_bass', 'thavil_stick', 'kanjira', 'gha', 'gha_low', 'manjira', 'manjira_closed', 'bell', 'boom', 'taiko'],
};

/** A drum pad: `id` is what a hit stores. */
export interface DrumPad { id: string; name: string; family?: string }

/** The pads of a drum track: of its kit, of the user's own samples, or a set of classic strokes. */
export function drumPads(t: Pick<Track, 'patch'>, set = 'Drum kit'): DrumPad[] {
  if (t.patch?.engine === 'drumkit') return getKit(typeof t.patch.params.kit === 'string' ? t.patch.params.kit : undefined).pads.map(({ id, name, family }) => ({ id, name, family }));
  if (t.patch?.engine === 'sampler') return samplerPads(t.patch.zones ?? []).map(({ id, name }) => ({ id, name }));
  return (STROKE_SETS[set] ?? STROKE_SETS['Drum kit']).map((id) => ({ id, name: id.replace(/_/g, ' ') }));
}

/** The set of classic strokes a drum track plays most. */
export function strokeSetOf(t: Pick<Track, 'regions'>): string {
  const n = (set: string) => t.regions.reduce((a, r) => a + (r.hits ?? []).filter((h) => STROKE_SETS[set].includes(h.s)).length, 0);
  return Object.keys(STROKE_SETS).reduce((a, b) => (n(b) > n(a) ? b : a));
}

// ------------------------------------------------------------------------------------------------ under the finger

/** The pad under a finger, by where it is along a row of `n` (0 to 1). A finger on a pad has to be well into the next one to leave it. */
export function padAt(n: number, x: number, on = -1): number {
  const i = clamp(Math.floor(x * n), 0, n - 1);
  if (on < 0 || i === on) return i;
  return (i > on ? x * n - on - 1 : on - x * n) > 0.08 ? i : on;
}

/** Where the magnet puts a finger that is `u` of the way from one swara to the next: it holds near both and hurries in between. */
function pull(u: number, magnet: number): number {
  const hold = 0.42 * magnet, v = clamp((u - hold) / (1 - 2 * hold), 0, 1);
  return v + magnet * (v * v * (3 - 2 * v) - v);
}

/** Pitch (MIDI) at a place along a strip, 0 to 1. `magnet` 0 is a bare string, 1 almost a row of keys; the frets are in tune at any setting. */
export function pitchAt(s: Strip, x: number, magnet: number): number {
  const at = s.lo + clamp(x, 0, 1) * (s.hi - s.lo), F = s.frets;
  const i = F.findIndex((f) => f.m > at);
  if (i === 0) return F[0].m;
  if (i < 0) return F[F.length - 1].m;
  const a = F[i - 1].m, b = F[i].m;
  return a + (b - a) * pull((at - a) / (b - a), magnet);
}

/** The fret nearest to a pitch. */
export const nearestSpot = (F: readonly Spot[], m: number): Spot => F.reduce((a, b) => (Math.abs(b.m - m) < Math.abs(a.m - m) ? b : a));

/**
 * A finger on a strip: from where it lands to the pitch at each place it moves to. With any magnet it lands on the
 * nearest swara, so that a note begins in tune, and it is exactly under the finger again after a little way.
 */
export function onStrip(s: Strip, x0: number, magnet: number): (x: number) => number {
  const span = s.hi - s.lo;
  const lean = magnet > 0 ? (nearestSpot(s.frets, s.lo + clamp(x0, 0, 1) * span).m - s.lo) / span - x0 : 0;
  let far = 0;
  return (x) => {
    far = Math.max(far, Math.abs(x - x0));
    return pitchAt(s, x + (lean ? lean * Math.max(0, 1 - far / (2 * Math.abs(lean))) : 0), magnet);
  };
}

/** Loudness from how far down a pad is touched (0 top, 1 bottom): the lower the louder, as on a piano key. */
export const strengthAt = (y: number) => 0.35 + 0.6 * clamp(y, 0, 1);

/** Seconds a slide from pad to pad takes: a wider step takes longer. */
export const slideTime = (semis: number) => clamp(0.045 + 0.0125 * Math.abs(semis), 0.05, 0.2);

// ------------------------------------------------------------------------------------------------ touches

/** What one finger played. Times are seconds of the audio clock; paths are straight lines between their points. */
export interface Touch {
  on: number;
  off: number;
  /** velocity 0..1 */
  v: number;
  /** pitch as it sounded: MIDI, with the project's tuning */
  path: AutoPoint[];
  /** vibrato (the mod wheel, 0..1), when the finger moved up or down */
  mod?: AutoPoint[];
  /** a drum pad instead of a pitch */
  pad?: string;
}

/**
 * Steers a path to another value from second `t` on, `sec` seconds long; what was planned after `t` is dropped. A slide
 * of some length starts and ends gently. The new points come back, the first being the value at `t`.
 */
export function steer(path: AutoPoint[], t: number, to: number, sec: number): AutoPoint[] {
  const from = autoValue(path, t, to), n = Math.max(1, Math.round(sec / 0.01));
  while (path.length > 1 && path[path.length - 1].t >= t) path.pop();
  const pts = Array.from({ length: n + 1 }, (_, i) => { const x = i / n; return { t: t + sec * x, v: from + (to - from) * (n > 2 ? x * x * (3 - 2 * x) : x) }; });
  path.push(...pts);
  return pts;
}

/** The part of a touch between two moments, or null when nothing of it is there. */
export function cutTouch(t: Touch, from: number, to: number): Touch | null {
  const on = Math.max(t.on, from), off = Math.min(t.off, to);
  if (off - on < 1e-3) return null;
  const part = (pts: AutoPoint[]) => [{ t: on, v: autoValue(pts, on, 0) }, ...pts.filter((q) => q.t > on && q.t < off), { t: off, v: autoValue(pts, off, 0) }];
  return { ...t, on, off, path: part(t.path), ...(t.mod ? { mod: part(t.mod) } : {}) };
}

/**
 * The mono rule: an instrument that plays one note at a time plays the finger that came down last. An older finger is
 * heard again when the newer ones are lifted.
 */
export function oneAtATime(touches: readonly Touch[]): Touch[] {
  const all = [...touches].sort((a, b) => a.on - b.on);
  return all.flatMap((t, i) => {
    const out: (Touch | null)[] = [];
    let from = t.on;
    for (const n of all.slice(i + 1)) {
      if (n.on >= t.off) break;
      if (n.on > from) out.push(cutTouch(t, from, n.on));
      from = Math.max(from, n.off);
    }
    if (from < t.off) out.push(cutTouch(t, from, t.off));
    return out.filter((x) => x !== null);
  }).sort((a, b) => a.on - b.on);
}

/** The touches of the last phrase: those after the last silence of two seconds. */
export function lastTouches(touches: readonly Touch[]): Touch[] {
  const ev = touches.flatMap((t, p): HeldEvent[] => [{ p, v: t.v, on: true, at: t.on * 1000 }, { p, v: 0, on: false, at: t.off * 1000 }]);
  return lastPhrase(ev.sort((a, b) => a.at - b.at || Number(a.on) - Number(b.on))).filter((e) => e.on).map((e) => touches[e.p]);
}

// ------------------------------------------------------------------------------------------------ touches into notes

/** A path is read this often (seconds) when it is made into a note. */
const STEP = 1 / 240;
/** A swara counts as held from this many seconds on, with the pitch this near (semitones). */
const HELD = 0.08, NEAR = 0.4;
/** A slide between two notes begins at most this long before the swara is reached (the slide gamaka's own length). */
const SLIDE = 0.14;
/** Cents a gamaka may leave the finger's path by, before it gets another point. */
const TOL = 5;
/** Beats a note goes on into the next one, when the finger did. */
const JOIN = 1 / 64;

/** The pitch of a touch at even steps from its start to its end. */
function readPath(t: Touch): number[] {
  const n = Math.max(2, Math.ceil((t.off - t.on) / STEP));
  let k = 0;
  return Array.from({ length: n + 1 }, (_, i) => {
    const at = t.on + ((t.off - t.on) * i) / n;
    while (k < t.path.length - 2 && t.path[k + 1].t <= at) k++;
    return autoValue(t.path.slice(k, k + 2), at, 60);
  });
}

/** The swara a touch rested on longest, and the swaras it held, in order. */
function swarasOf(p: Scale, t: Touch, y: readonly number[]): { main: number; held: { p: number; from: number; to: number }[] } {
  let lo = Infinity, hi = -Infinity;
  for (const m of y) { lo = Math.min(lo, m); hi = Math.max(hi, m); }
  const all = spotsBetween(p, Math.floor(lo) - 12, Math.ceil(hi) + 12), dt = (t.off - t.on) / (y.length - 1);
  const sum = new Map<number, number>(), runs: { p: number; from: number; to: number }[] = [];
  let open: typeof runs[number] | null = null;
  y.forEach((m, i) => {
    const s = nearestSpot(all, m), at = t.on + i * dt;
    if (Math.abs(s.m - m) > NEAR) { open = null; return; }
    sum.set(s.p, (sum.get(s.p) ?? 0) + 1);
    if (open?.p === s.p) open.to = at; else runs.push(open = { p: s.p, from: at, to: at });
  });
  let main = nearestSpot(all, y[y.length >> 1]).p;
  if (!sum.has(main) && sum.size) main = sum.keys().next().value!;
  for (const [s, n] of sum) if (n > (sum.get(main) ?? 0)) main = s;
  const held: typeof runs = [];
  for (const r of runs) {
    if (r.to - r.from < HELD) continue;
    const last = held[held.length - 1];
    if (last?.p === r.p) last.to = r.to; else held.push({ ...r });
  }
  return { main, held };
}

/**
 * The gamaka of a path: as few points as it takes for the smooth curve through them (splineAt) to stay on it, or null
 * when the pitch never leaves `base`. Points are added where the curve is farthest off, one at a time.
 */
function curveOf(y: readonly number[], base: number): GamakaPoint[] | null {
  const n = y.length - 1, want = y.map((m) => (m - base) * 100);
  if (want.every((c) => Math.abs(c) < TOL)) return null;
  const at = [0, n], err = new Float64Array(n + 1);
  // a point only bends the curve between the points next to it, so that is all that is measured again
  const measure = (k: number) => {
    if (k < 0 || k >= at.length - 1) return;
    const near = at.slice(Math.max(0, k - 2), k + 4).map((i) => ({ t: i, c: want[i] }));
    for (let i = at[k] + 1; i < at[k + 1]; i++) err[i] = Math.abs(splineAt(near, i) - want[i]);
  };
  measure(0);
  for (;;) {
    let far = 0;
    for (let i = 1; i < n; i++) if (err[i] > err[far]) far = i;
    if (err[far] <= TOL) break;
    err[far] = 0;
    const k = at.findIndex((i) => i > far);
    at.splice(k, 0, far);
    for (let j = k - 2; j <= k + 1; j++) measure(j);
  }
  return at.map((i) => ({ t: r6(i / n), c: Math.round(want[i] * 10) / 10 }));
}

/** A note a touch becomes, in seconds of the audio clock. */
export interface Part { p: number; from: number; to: number; g?: Gamaka }

/**
 * What a touch becomes: one note that moves as the finger did, or with `each` a note for every swara that was held,
 * joined by slides, which reads better as notation.
 */
export function partsOf(p: Scale, t: Touch, each = false): Part[] {
  const y = readPath(t), { main, held } = swarasOf(p, t, y);
  if (each && held.length > 1) {
    const from = held.map((h, i) => (i ? Math.max(held[i - 1].to, h.from - SLIDE) : t.on));
    return held.map((h, i) => ({ p: h.p, from: from[i], to: from[i + 1] ?? t.off, ...(i ? { g: { kind: 'slide' as const, ref: held[i - 1].p } } : {}) }));
  }
  const curve = curveOf(y, main + centsOf(p, main) / 100);
  return [{ p: main, from: t.on, to: t.off, ...(curve ? { g: { kind: 'curve' as const, curve, tempo: false } } : {}) }];
}

/** Drops points of a lane that lie on the straight line between the others. */
function thin(pts: AutoPoint[], tol = 0.02): AutoPoint[] {
  if (pts.length < 3) return pts;
  const ends = [pts[0], pts[pts.length - 1]];
  let at = 0, worst = tol;
  pts.forEach((q, i) => { const d = Math.abs(q.v - autoValue(ends, q.t, 0)); if (d > worst && i && i < pts.length - 1) { worst = d; at = i; } });
  return at ? [...thin(pts.slice(0, at + 1), tol), ...thin(pts.slice(at), tol).slice(1)] : ends;
}

/** The vibrato of all fingers as one mod-wheel lane: at each moment that of the finger that has the most, and none between touches. */
function vibratoLane(lanes: AutoPoint[][]): AutoPoint[] {
  const own = lanes.filter((l) => l.some((q) => q.v > 0.05)).map((l) => {
    const a = l[0], b = l[l.length - 1];
    return [{ t: a.t, v: 0 }, ...thin(l).map((q) => (q === a ? { t: a.t + 1e-3, v: a.v } : q)), { t: b.t + 1e-3, v: 0 }];
  });
  const times = [...new Set(own.flatMap((l) => l.map((q) => r6(q.t))))].sort((a, b) => a - b);
  return thin(times.map((t) => ({ t, v: Math.round(Math.max(...own.map((l) => autoValue(l, t, 0))) * 1000) / 1000 })), 0.004);
}

// ------------------------------------------------------------------------------------------------ the song's clock

/** A stretch in which the song ran straight on: from second `from` of the audio clock, when it was at `beat`, to `to`. */
export interface Pass { from: number; to: number; beat: number }

/** What following the transport remembers between two readings. */
export interface Follow { passes: Pass[]; last?: number; /** the beat it stands at before it runs: a count-in, a jump */ still?: number }

/**
 * One reading of the transport: at second `at` it was at `beat` (null: it stands still or something else is playing). A
 * new pass begins when the song starts, jumps or goes round its loop, at the moment that happened and not when it was
 * seen. During a count-in the beat does not move yet.
 */
export function follow(p: Project, f: Follow, at: number, beat: number | null): void {
  const open = f.passes[f.passes.length - 1], T = tempoOf(p), last = f.last;
  f.last = beat ?? undefined;
  if (beat === null) { if (open) open.to = Math.min(open.to, at); f.still = undefined; return; }
  const sec = T.secAt(beat);
  if (open?.to === Infinity) {
    if (Math.abs(T.secAt(open.beat) + at - open.from - sec) < 0.04) return;
    open.to = at;
  }
  if (last === undefined || last === beat) { f.still = beat; return; }
  const wrapped = p.loop.on && beat < last && beat >= p.loop.start;
  const start = f.still !== undefined && f.still <= beat ? f.still : wrapped ? p.loop.start : beat;
  const from = at - (sec - T.secAt(start));
  if (open && open.to > from) open.to = Math.max(open.from, from);
  f.passes.push({ from, to: Infinity, beat: start });
  f.still = undefined;
}

export interface PlaceOpts {
  /** seconds between a sound and when it is heard: what was played along with the song is late by this much */
  late?: number;
  /** a note for each swara that was held, instead of one note that slides */
  each?: boolean;
  /** beats of the grid that starts are moved to (0 or absent: none) */
  grid?: number;
  name?: string;
  /** make a new region that starts at this beat, instead of using the region that is there or whole bars */
  at?: number;
}

/**
 * Puts touches into a track, each at the beat where it was heard. A touch belongs to the pass it was mostly heard in, and
 * is cut to it: what a count-in or the end of the loop takes away is not written. The notes go into the region that
 * covers them, or into a new one of whole bars. Null when nothing is left to write.
 */
export function placeTouches(p: Project, trackId: string, touches: readonly Touch[], passes: readonly Pass[], o: PlaceOpts = {}): { project: Project; region: string; count: number } | null {
  const track = p.tracks.find((t) => t.id === trackId);
  if (!track) return null;
  const T = tempoOf(p), late = o.late ?? 0, mono = Number(track.patch?.params.mono ?? 0) > 0;
  const heard = passes.map((q) => ({ ...q, from: q.from + late, to: q.to + late }));
  const share = (t: Touch, q: Pass) => (t.pad ? (t.on >= q.from - 0.06 && t.on < q.to ? 1 : 0) : Math.min(t.off, q.to) - Math.max(t.on, q.from));
  let notes: StudioNote[] = [], hits: StudioHit[] = [];
  const mods: AutoPoint[][] = [];
  heard.forEach((q) => {
    const beatAt = (sec: number) => r6(T.beatAt(T.secAt(q.beat) + Math.max(0, sec - q.from)));
    const mine = touches.filter((t) => share(t, q) > 0 && heard.every((x) => x === q || share(t, x) < share(t, q) || (share(t, x) === share(t, q) && x.from < q.from)));
    for (const t of mine) if (t.pad) hits.push({ t: beatAt(t.on), s: t.pad, v: Math.round(t.v * 100) / 100 });
    const cut = mine.filter((t) => !t.pad).map((t) => cutTouch(t, q.from, q.to)).filter((t) => t !== null);
    for (const t of mono ? oneAtATime(cut) : cut) {
      for (const x of partsOf(p, t, o.each)) {
        const a = beatAt(x.from);
        notes.push({ t: a, d: Math.max(1 / 32, r6(beatAt(x.to) - a)), p: x.p, v: Math.round(t.v * 100) / 100, ...(x.g ? { g: x.g } : {}) });
      }
      if (t.mod) mods.push(t.mod.map((m) => ({ t: beatAt(m.t), v: m.v })));
    }
  });
  if (!notes.length && !hits.length) return null;
  const byTime = (a: { t: number }, b: { t: number }) => a.t - b.t, low = o.at ?? 0;
  const played = notes.sort(byTime);
  if (o.grid) { const g = o.grid; notes = quantize(notes, g); hits = hits.map((h) => ({ ...h, t: r6(Math.round(h.t / g) * g) })); }
  notes = notes.map((n) => ({ ...n, t: r6(Math.max(low, n.t)) }));
  if (mono) {
    // two notes that land on one place of the grid: the second one keeps its distance
    for (let i = 1; i < notes.length; i++) if (notes[i].t <= notes[i - 1].t) notes[i] = { ...notes[i], t: r6(notes[i - 1].t + Math.max(JOIN, played[i].t - played[i - 1].t)) };
    // A note held until the next one began goes on a little into it, which makes an instrument that glides between joined
    // notes do so again. Not when the next one has a gamaka: the glide would take its place.
    notes = notes.map((n, i) => {
      const next = notes[i + 1], gap = next ? r6(next.t - n.t) : Infinity;
      const joined = !!next && played[i].t + played[i].d >= played[i + 1].t - 1e-3;
      return joined ? { ...n, d: r6(gap + (next.g ? 0 : JOIN)) } : { ...n, d: Math.min(n.d, gap) };
    });
  }
  notes.sort((a, b) => byTime(a, b) || a.p - b.p);
  const first = Math.min(...notes.map((n) => n.t), ...hits.map((h) => h.t)), end = Math.max(...notes.map((n) => n.t + n.d), ...hits.map((h) => h.t + 0.01));
  const home = o.at === undefined ? track.regions.find((r) => !r.audio && !r.pattern && first >= r.start - 1e-6 && end <= r.start + r.length + 1e-6) : undefined;
  const M = meterOf(p), start = home?.start ?? o.at ?? M.barAt(first).beat, bar = M.barAt(start).beats;
  const r: Region = home ?? { id: uid('rgn'), name: o.name ?? 'Played', start, length: Math.max(1, Math.ceil((end - start) / bar - 1e-6)) * bar };
  const local = <X extends { t: number }>(xs: X[]) => xs.map((x) => ({ ...x, t: r6(Math.max(0, x.t - start)) }));
  const lane = local(vibratoLane(mods));
  const mod = lane.length ? [...(r.cc?.mod ?? []).filter((q) => q.t < lane[0].t || q.t > lane[lane.length - 1].t), ...lane].sort(byTime) : null;
  const next: Region = {
    ...r,
    ...(notes.length ? { notes: [...(r.notes ?? []), ...local(notes)].sort(byTime) } : {}),
    ...(hits.length ? { hits: [...(r.hits ?? []), ...local(hits)].sort(byTime) } : {}),
    ...(mod ? { cc: { ...r.cc, mod } } : {}),
  };
  const regions = home ? track.regions.map((x) => (x === home ? next : x)) : [...track.regions, next];
  return { project: { ...p, tracks: p.tracks.map((t) => (t === track ? { ...t, regions } : t)) }, region: next.id, count: notes.length + hits.length };
}
