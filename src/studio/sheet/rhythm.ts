// The rhythm of a track as it is written down (Phase 17, FEATURES.md F17.3). Played and composed notes are often a little
// off the beat and a little short. Each beat gets the simplest division that fits its notes, the notes move onto it, and
// a small gap before the next note is closed, because it is articulation and not a rest. Then every bar is cut into
// note values, rests, ties and tuplets that add up to its meter and leave its beats easy to see. Pure.
import { centsOf } from '../tuning';
import { syllableOf } from '../lyrics';
import { trackKeyOf } from '../exporter';
import type { Project, Track } from '../model';

/** Ticks in a quarter note: 3, 5, 7 and 16 divide it. */
export const Q = 1680;
/** The shortest step outside tuplets: a 64th note. */
const STEP = Q / 16;

/** A note, or notes that start together, as the track plays them, in beats from the start of the song. */
export interface Played { t: number; end: number; /** sounding keys, low to high; .49 up or down is a quarter tone */ keys: number[]; ly?: string; /** gamaka: a name of theory/gamakas.ts, or its kind */ sign?: string }
/** The same with its written start and end, in ticks. */
export interface Note { s: number; e: number; keys: number[]; ly?: string; sign?: string }

export interface Meter { num: number; den: number; /** the groups of beats in a bar, in ticks */ groups: number[]; /** beats of three eighths */ compound: boolean; /** how much each 64th of the bar counts (see strengths) */ strength: number[] }
export interface Tuplet { n: number; of: number; at: number; len: number }
/** One printed note or rest. `at` counts from the start of the song. */
export interface Piece {
  at: number; len: number;
  /** 1 whole, 2 half, 4 quarter … 64 */
  value: number; dots: number;
  tuplet?: Tuplet;
  /** absent: a rest */
  note?: Note;
  /** the note begins here (it is not held over from the piece before) */
  first: boolean;
  /** held on into the next piece */
  tied: boolean;
  /** a rest that fills its bar */
  full?: boolean;
}
export interface Bar { index: number; at: number; len: number; meter: Meter; pieces: Piece[] }

/** Cents from which a note counts as a quarter tone away, as in the MusicXML export. */
const QUARTER = 35;
const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));

/** The notes of a track in time order, with those that start together (a strum too) as one chord. */
export function playedNotes(p: Project, tr: Track, bpmAt: (beat: number) => number): Played[] {
  const keyOf = trackKeyOf(tr), off = new Map<number, number>();
  const quarter = (m: number): number => { if (!off.has(m)) { const c = centsOf(p, m); off.set(m, c >= QUARTER ? 0.49 : c <= -QUARTER ? -0.49 : 0); } return off.get(m)!; };
  const raw: Played[] = [];
  for (const r of tr.regions) for (const n of r.notes ?? []) {
    if (n.t < 0 || n.t >= r.length || n.d <= 0) continue;
    const g = n.g && n.g.kind !== 'plain' ? n.g.name ?? n.g.kind : undefined;
    raw.push({ t: r.start + n.t, end: r.start + Math.min(n.t + n.d, r.length), keys: [clamp(Math.round(keyOf(n.p)), 0, 127) + quarter(n.p)], ...(n.ly ? { ly: n.ly } : {}), ...(g ? { sign: g } : {}) });
  }
  raw.sort((a, b) => a.t - b.t || a.keys[0] - b.keys[0]);
  const sung = (n: Played): boolean => { const s = syllableOf(n.ly); return !!s && !s.hold; };
  const out: (Played & { /** the start of its first note */ first: number })[] = [];
  for (const n of raw) {
    const last = out[out.length - 1], near = last && n.t - last.first <= clamp(0.045 * bpmAt(n.t) / 60, 0.03, 0.08);
    if (!near || (n.t > last.first + 1e-6 && sung(n) && sung(last))) { out.push({ ...n, first: n.t }); continue; }
    if (last.end <= n.t + 0.01 && n.t > last.first + 1e-6) { Object.assign(last, { ...n, ly: sung(n) || !last.ly ? n.ly ?? last.ly : last.ly }); continue; } // a very short note before another one: an ornament
    last.t += (n.t - last.t) / (last.keys.length + 1);
    if (!last.keys.includes(n.keys[0])) last.keys.push(n.keys[0]);
    last.keys.sort((a, b) => a - b);
    last.end = Math.max(last.end, n.end);
    if (n.ly && !sung(last)) last.ly = n.ly;
    last.sign ??= n.sign;
  }
  return out;
}

/** The groups of beats in a bar of `num`/`den`: those of the tala when it fills the bar, otherwise the usual ones. */
export function meterFor(num: number, den: number, tala: { groups: number[] }): Meter {
  const own = tala.groups.reduce((a, b) => a + b, 0) === num && num !== 4;
  const groups = own ? tala.groups : num <= 3 ? [num] : num === 4 ? [2, 2] : num === 8 && den <= 4 ? [4, 4] : num % 3 === 0 ? Array<number>(num / 3).fill(3)
    : num % 2 ? [3, ...Array<number>((num - 3) / 2).fill(2)] : Array<number>(num / 2).fill(2);
  const unit = 4 * Q / den, len = num * unit, starts = new Set<number>();
  groups.reduce((at, g) => { starts.add(at * unit); return at + g; }, 0);
  // 9 the edges of the bar, 5 the start of a group, 4 the middle of a 4/4 bar, 3 a beat, 2 half a beat, 1, 0, -1 finer
  const strength = Array.from({ length: len / STEP + 1 }, (_, i) => {
    const p = i * STEP;
    if (p === 0 || p === len) return 9;
    if (starts.has(p)) return num === 4 || den === 2 ? 4 : 5;
    return p % Q === 0 && den <= 4 ? 3 : p % (Q / 2) === 0 ? 2 : p % (Q / 4) === 0 ? 1 : p % (Q / 8) === 0 ? 0 : -1;
  });
  return { num, den, groups: groups.map((g) => g * unit), compound: den >= 8 && groups.every((g) => g === 3), strength };
}

/** What a division of a beat costs before any note is moved: the simpler, the cheaper. */
const PRICE: Record<number, number> = { 1: 0, 2: 0.5, 4: 1.5, 3: 2.5, 6: 4.5, 8: 4.2, 5: 9, 7: 10, 16: 12 };
const TRIPLE = [3, 6];

interface Cell { at: number; len: number; xs: number[]; /** index of its first note */ i: number; div: number; spots: number[] }

/**
 * The notes on their written places. `nadai` is the division the song is in: 3, 5 and 7 make that one as easy as the
 * others; otherwise a beat is divided in 5 or 7 only when nearly every part of it has a note.
 */
export function writeNotes(played: Played[], bars: readonly Bar[], bpmAt: (beat: number) => number, nadai = 4): { notes: Note[]; cells: Beat[] } {
  const cells: Cell[] = [];
  let ni = 0;
  for (const b of bars) {
    const len = Math.min(Q, 4 * Q / b.meter.den);
    for (let at = b.at; at < b.at + b.len; at += len) {
      const i = ni, xs: number[] = [];
      while (ni < played.length && played[ni].t * Q < at + len) xs.push(Math.max(0, (played[ni++].t * Q - at) / len));
      cells.push({ at, len, xs, i, div: 1, spots: [] });
    }
  }
  const price = (D: number, n: number, lean: number): number => {
    const own = D === nadai || D === 2 * nadai;
    const p = D === 5 || D === 7 ? (own ? 1.5 : n >= D - 1 - (D === 7 ? 1 : 0) ? D === 5 ? 4 : 4.8 : PRICE[D]) : own && nadai === 3 ? D / 3 + 0.2 : PRICE[D];
    return p + (TRIPLE.includes(D) ? -lean : D % 2 || D === 1 ? 0 : lean);
  };
  const choose = (lean: (c: number) => number): void => {
    let carried = false;
    cells.forEach((c, ci) => {
      const beats = c.len / Q, sigma = clamp(0.018 * bpmAt(c.at / Q) / 60, 0.025, 0.05) / beats, l = lean(ci);
      const free = !(cells[ci + 1]?.xs[0] < 0.1);
      let best = Infinity;
      for (const D of c.len === Q ? [1, 2, 4, 3, 8, 6, 5, 7, 16] : c.len === Q / 2 ? [1, 2, 4, 3, 8] : [1, 2, 4]) {
        let from = carried ? 1 : 0, cost = price(D, c.xs.length + from, l);
        const spots: number[] = [];
        for (const x of c.xs) { const k = Math.max(from, Math.round(x * D)); spots.push(k); from = k + 1; cost += ((k / D - x) / sigma) ** 2 / 2; }
        // a 32nd goes with the one before or after it; one on its own is a triplet that was not played evenly
        if (D === 8) cost += 2 * spots.filter((k, i) => k % 2 && spots[i - 1] !== k - 1 && (spots[i + 1] ?? 8) !== k + 1).length;
        const top = spots[spots.length - 1] ?? 0;
        if (cost < best && (top < D || (top === D && free))) { best = cost; c.div = D; c.spots = spots; }
      }
      // more notes than a beat can show: those that share a place become one
      if (best === Infinity) { c.div = 8; c.spots = c.xs.map((x) => clamp(Math.floor(x * 8), carried ? 1 : 0, 7)); }
      carried = c.spots[c.spots.length - 1] === c.div;
    });
  };
  choose(() => 0);
  // beats that could be read two ways follow the beats around them
  const triple = cells.map((c): number => (!c.xs.length || c.div === 1 ? 0 : TRIPLE.includes(c.div) ? 1 : c.div % 2 ? 0 : -1));
  const leans = triple.map((own, i) => { const near = triple.slice(Math.max(0, i - 6), i + 7); return 1.2 * (near.reduce((a, b) => a + b, 0) - own) / (near.filter(Boolean).length + 1); });
  choose((i) => leans[i]);

  const notes: (Note & { p: Played })[] = [];
  for (const c of cells) c.spots.forEach((k, j) => {
    const n = played[c.i + j], s = c.at + k * c.len / c.div, last = notes[notes.length - 1];
    if (last && last.s >= s) { if (n.end - n.t > last.p.end - last.p.t) Object.assign(last, { keys: n.keys, p: n, sign: n.sign, ly: last.ly ?? n.ly }); return; }
    notes.push({ s, e: s, keys: n.keys, p: n, ...(n.ly ? { ly: n.ly } : {}), ...(n.sign ? { sign: n.sign } : {}) });
  });
  const cellAt = (tick: number): Cell | undefined => { let lo = 0, hi = cells.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cells[m].at <= tick) lo = m; else hi = m - 1; } return cells[lo]; };
  const songEnd = cells.length ? cells[cells.length - 1].at + cells[cells.length - 1].len : 0;
  notes.forEach((n, i) => {
    const next: (typeof notes)[number] | undefined = notes[i + 1];
    if (next && next.p.t - n.p.end <= Math.max(0.42, 0.13 * (next.p.t - n.p.t))) { n.e = next.s; return; }
    // the end of a note before a rest: on the half beat, or on the division of a beat in 3, 5, 6 or 7
    const raw = n.p.end * Q, c = cellAt(raw)!, odd = ![1, 2, 4, 8, 16].includes(c.div);
    const grid = (g: number, bias: number): number => c.at + Math.round((raw + bias * Q - c.at) / g) * g;
    let e = odd ? grid(c.len / c.div, 0.05) : grid(Q / 2, 0.15);
    if (e <= n.s) { const own = cellAt(n.s)!; e = [1, 2, 4, 8, 16].includes(own.div) ? (Math.floor(n.s / (Q / 2)) + 1) * Q / 2 : n.s + own.len / own.div; }
    n.e = Math.min(e, next?.s ?? songEnd);
  });
  return { notes, cells: divide(cells, notes) };
}

/** A beat and the division that all its notes fall on. */
export interface Beat { at: number; len: number; div: number }

/** The division each beat needs for these notes. */
export function divide(beats: readonly { at: number; len: number }[], notes: readonly Note[]): Beat[] {
  const edges = notes.flatMap((n) => [n.s, n.e]).sort((a, b) => a - b);
  let i = 0;
  return beats.map(({ at, len }) => {
    const inner: number[] = [];
    while (i < edges.length && edges[i] <= at) i++;
    for (; i < edges.length && edges[i] < at + len; i++) inner.push(edges[i] - at);
    return { at, len, div: [1, 2, 4, 3, 8, 6, 5, 7].find((d) => inner.every((x) => x * d % len === 0)) ?? 16 };
  });
}

/** Lengths in ticks as [value, dots]. */
const VALUES = new Map<number, [number, number]>([1, 2, 4, 8, 16, 32, 64].flatMap((v) => [[4 * Q / v, [v, 0]], [6 * Q / v, [v, 1]]] as [number, [number, number]][]));

/** Cuts the notes into printed pieces, bar by bar. Fills `pieces` of every bar. */
export function writeBars(bars: Bar[], notes: readonly Note[], cells: readonly Beat[]): void {
  let ni = 0, ci = 0;
  for (const bar of bars) {
    const end = bar.at + bar.len, own: Beat[] = [];
    for (; ci < cells.length && cells[ci].at < end; ci++) own.push(cells[ci]);
    while (ni < notes.length && notes[ni].e <= bar.at) ni++;
    const inBar: Note[] = [];
    for (let k = ni; k < notes.length && notes[k].s < end; k++) inBar.push(notes[k]);
    bar.pieces = [];
    if (!inBar.length) { bar.pieces.push({ at: bar.at, len: bar.len, value: 1, dots: 0, first: true, tied: false, full: true }); continue; }
    const tuplets = tupletsIn(bar, own, inBar);
    let at = bar.at;
    const add = (a: number, z: number, note?: Note): void => {
      // a tuplet is a world of its own: whatever crosses its edge is cut there
      let from = a;
      while (from < z) {
        const tp = tuplets.find((t) => t.at + t.len > from && t.at < z), to = !tp ? z : tp.at > from ? tp.at : Math.min(z, tp.at + tp.len);
        const inside = tp && tp.at <= from ? tp : undefined;
        for (const [s, e] of inside ? cutTuplet(inside, from, to, !note) : (note ? cutNote : cutRest)(bar, from, to)) {
          const [value, dots] = VALUES.get(inside ? (e - s) * inside.n / inside.of : e - s)!;
          bar.pieces.push({ at: s, len: e - s, value, dots, ...(inside ? { tuplet: inside } : {}), ...(note ? { note } : {}), first: note ? s === note.s : true, tied: !!note && e < note.e });
        }
        from = to;
      }
    };
    for (const n of inBar) {
      const s = Math.max(n.s, bar.at), e = Math.min(n.e, end);
      if (s > at) add(at, s);
      add(s, e, n);
      at = e;
    }
    if (at < end) add(at, end);
  }
}

function tupletsIn(bar: Bar, cells: readonly Beat[], notes: readonly Note[]): Tuplet[] {
  const edges = notes.flatMap((n) => [n.s, n.e]), crossed = (x: number): boolean => notes.some((n) => n.s < x && n.e > x);
  const out: Tuplet[] = [];
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i], d = cells[i + 1], third = c.len / 3;
    if (c.div === 3) {
      // three notes over two beats, where those two beats belong together
      const pair = d?.div === 3 && c.len === Q && bar.meter.strength[(d.at - bar.at) / STEP] === 3 && (bar.meter.strength[(c.at - bar.at) / STEP] >= 4) && crossed(d.at)
        && edges.every((x) => x <= c.at || x >= d.at + d.len || x === c.at + 2 * third || x === d.at + third);
      out.push({ n: 3, of: 2, at: c.at, len: pair ? 2 * c.len : c.len });
      if (pair) i++;
    } else if (c.div === 6 && !crossed(c.at + c.len / 2)) {
      for (const at of [c.at, c.at + c.len / 2]) if (edges.some((x) => x > at && x < at + c.len / 2)) out.push({ n: 3, of: 2, at, len: c.len / 2 });
    } else if (c.div >= 5 && c.div <= 7) out.push({ n: c.div, of: 4, at: c.at, len: c.len });
  }
  return out;
}

type Span = [number, number];

/** A note as few pieces as leave the beats clear: it may hide a place in the bar only when it starts or ends on one that counts as much, or sits evenly around it. */
function cutNote(bar: Bar, a: number, z: number): Span[] {
  const s = bar.meter.strength, i = (a - bar.at) / STEP, j = (z - bar.at) / STEP;
  let top = -9, at = 0, n = 0;
  for (let k = i + 1; k < j; k++) if (s[k] > top) { top = s[k]; at = k; n = 1; } else if (s[k] === top) n++;
  const edge = Math.max(s[i], s[j]);
  const clear = top === 5 ? s[i] >= 5 && s[j] >= 5 : top <= edge || (top === edge + 1 && n === 1 && at - i === j - at);
  if (j === i + 1 || (clear && VALUES.has(z - a))) return [[a, z]];
  const m = bar.at + at * STEP;
  return [...cutNote(bar, a, m), ...cutNote(bar, m, z)];
}

/** Rests stay inside their group of beats, start where one of their length may start, and have no dots (but for a beat of three eighths). */
function cutRest(bar: Bar, a: number, z: number): Span[] {
  const out: Span[] = [], { meter } = bar;
  while (a < z) {
    let g = bar.at, len = 0;
    for (const x of meter.groups) { if (a < g + x) { len = x; break; } g += x; }
    const room = Math.min(z, g + len) - a, whole = meter.compound && a === g && room === len;
    const plain = meter.num === 3 && meter.den === 4 ? Q : 4 * Q;
    let v = plain;
    while (v > room || (a - g) % v) v /= 2;
    out.push([a, a + (whole ? len : v)]);
    a = out[out.length - 1][1];
  }
  return out;
}

/** The parts of a tuplet: a note takes one value where there is one, a rest none with a dot. */
function cutTuplet(t: Tuplet, a: number, z: number, rest: boolean): Span[] {
  const u = t.len / t.n, n = Math.round((z - a) / u), from = Math.round((a - t.at) / u);
  if ([1, 2, 4].includes(n) || (!rest && (n === 3 || n === 6))) return [[a, z]];
  const m = a + (n === 3 ? (from % 2 ? 1 : 2) : n === 5 && t.n === 6 && from ? 2 : n === 5 && t.n === 6 ? 3 : 4) * u;
  return [...cutTuplet(t, a, m, rest), ...cutTuplet(t, m, z, rest)];
}
