// Pitch bend for notes off equal temperament in MIDI files (Phase 15, FEATURES.md F15.1). MIDI bends a whole channel,
// not a note, so:
//   - a single line keeps one channel, whose bend is set before each note (gamaka and the bend lane are added to it);
//   - chords whose notes are tuned differently get one channel per offset, declared as an MPE zone, each with a fixed
//     bend. The channel that needs none is set last, so an instrument that ignores channels plays equal temperament.
// Reading goes the other way: when every key of the scale is always bent by the same amount the bends are a tuning; what
// is left over inside a note becomes its drawn gamaka. Pure.
import { PPQ, type MEv } from '../../engine/midi';
import { CURVE_RATE, gamakaCurve } from '../../generate/gamaka';
import type { GamakaPoint, NoteEv } from '../../generate/types';
import { bendRange, trackLane } from '../cc';
import type { AutoPoint, StudioNote, Track } from '../model';
import type { TempoMap } from '../tempo';

const tick = (beats: number) => Math.round(beats * PPQ);

/** Step between the bends of a moving pitch: a 64th note. */
const STEP = PPQ / 16;
/** Bends closer than this (cents) count as the same pitch when a file is read. */
const SAME = 3;

// ------------------------------------------------------------------------------------------------ writing

/** A note as the file writes it: start and length in beats, its offset from equal temperament, and the note itself. */
export interface BentNote { t: number; d: number; cents: number; n: StudioNote; /** its region draws a bend lane, which takes the place of gamakas */ lane: boolean }

/**
 * The notes that share a channel: one group when notes with different offsets never sound together (short overlaps of a
 * legato line do not count), else a group per offset.
 */
export function bendGroups(notes: readonly BentNote[]): { offsets: number[]; of: number[] } {
  const key = (c: number) => Math.round(c * 100) / 100;
  const order = notes.map((_, i) => i).sort((a, b) => notes[a].t - notes[b].t);
  let sounding: number[] = [];
  let chords = false;
  for (const i of order) {
    const a = notes[i];
    sounding = sounding.filter((j) => notes[j].t + notes[j].d > a.t + 1e-6);
    for (const j of sounding) {
      const b = notes[j];
      const shared = Math.min(a.t + a.d, b.t + b.d) - a.t;
      if (key(a.cents) !== key(b.cents) && shared > Math.min(0.125, 0.5 * Math.min(a.d, b.d))) { chords = true; break; }
    }
    if (chords) break;
    sounding.push(i);
  }
  if (!chords) return { offsets: [0], of: notes.map(() => 0) };
  // the plain channel last (see the file comment)
  const offsets = [...new Set(notes.map((n) => key(n.cents)))].sort((a, b) => Math.abs(b) - Math.abs(a) || a - b);
  return { offsets, of: notes.map((n) => offsets.indexOf(key(n.cents))) };
}

const laneAt = (pts: readonly AutoPoint[], t: number): number => {
  let i = -1;
  while (i + 1 < pts.length && pts[i + 1].t <= t + 1e-9) i++;
  if (i < 0) return 0;
  const a = pts[i], b = pts[i + 1];
  return b && b.t > a.t + 1e-9 ? a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t) : a.v;
};

interface Bent { on: number; off: number; cents: number; curve: Float32Array | null; t: number }

/** The bends of a track in a tuned project: what each channel does, and the bend range (semitones) that reaches it all. */
export function tunedBends(tr: Track, notes: readonly BentNote[], T: TempoMap): { range: number; offsets: number[]; of: number[]; events: (group: number, ch: number) => MEv[] } {
  const { offsets, of } = bendGroups(notes);
  const lane = trackLane(tr, 'pb');
  const laneCents = bendRange(tr) * 100;
  const bent: Bent[] = notes.map((x) => {
    const on = tick(x.t);
    const curve = x.lane ? null : gamakaCurve({ t: x.n.t, d: x.d, p: x.n.p, v: x.n.v, g: x.n.g } as NoteEv, T.dur(x.t, x.d), T.bpmAt(x.t));
    return { on, off: Math.max(on + 1, tick(x.t + x.d) - 1), cents: x.cents, curve, t: x.t };
  });
  let reach = lane ? laneCents : 0;
  for (const b of bent) {
    let c = 0;
    if (b.curve) for (const v of b.curve) c = Math.max(c, Math.abs(v));
    reach = Math.max(reach, Math.abs(b.cents) + c + (lane ? laneCents : 0));
  }
  const range = Math.min(24, Math.max(bendRange(tr), Math.ceil(reach / 100 - 1e-9)));

  const events = (group: number, ch: number): MEv[] => {
    const mine = bent.filter((_, i) => of[i] === group).sort((a, b) => a.on - b.on);
    const at = new Set<number>([0]);
    for (const b of mine) {
      at.add(b.on);
      if (b.curve) { for (let k = b.on; k < b.off; k += STEP) at.add(k); at.add(b.off); }
    }
    if (lane) for (let i = 0; i < lane.length; i++) {
      at.add(tick(lane[i].t));
      const next = lane[i + 1];
      if (next && next.v !== lane[i].v) for (let x = lane[i].t + 0.125; x < next.t - 1e-9; x += 0.125) at.add(tick(x));
    }
    const out: MEv[] = [];
    let i = -1, last = NaN;
    for (const k of [...at].sort((a, b) => a - b)) {
      while (i + 1 < mine.length && mine[i + 1].on <= k) i++;
      const b = mine[Math.max(0, i)];
      let c = b?.cents ?? 0;
      if (lane) c += laneAt(lane, k / PPQ) * laneCents;
      if (b?.curve && k >= b.on && k < b.off) c += b.curve[Math.min(b.curve.length - 1, Math.round(T.dur(b.t, (k - b.on) / PPQ) * CURVE_RATE))];
      const v = Math.max(0, Math.min(16383, Math.round(8192 + (c / (range * 100)) * 8191)));
      if (v === last) continue;
      last = v;
      // after the note-offs of the tick (order 2), before its note-ons (order 3)
      out.push({ tick: k, data: [0xe0 | ch, v & 127, (v >> 7) & 127], order: 2.5 + group / 100 });
    }
    return out;
  };
  return { range, offsets, of, events };
}

// ------------------------------------------------------------------------------------------------ reading

/** A pitch bend of a parsed file: channel, beat, cents (the channel's bend range applied). */
export interface Bend { ch: number; t: number; c: number }
interface FileNote { t: number; d: number; p: number; ch: number }

const byChannel = (bends: readonly Bend[]): Map<number, Bend[]> => {
  const m = new Map<number, Bend[]>();
  for (const b of bends) { const l = m.get(b.ch); if (l) l.push(b); else m.set(b.ch, [b]); }
  return m;
};

/** Index of the last bend at or before `t`, or -1. */
function lastBefore(l: readonly Bend[], t: number): number {
  let lo = 0, hi = l.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (l[mid].t <= t + 1e-6) lo = mid + 1; else hi = mid; }
  return lo - 1;
}

/** The bends that act on a note: the one in force when it starts, then those that move it while it sounds. */
function bendsOf(l: readonly Bend[] | undefined, n: FileNote): { start: number; moves: Bend[] } {
  if (!l?.length) return { start: 0, moves: [] };
  const i = lastBefore(l, n.t);
  const start = i < 0 ? 0 : l[i].c;
  const moves: Bend[] = [];
  for (let k = i + 1; k < l.length && l[k].t < n.t + n.d - 1 / 32; k++) moves.push(l[k]);
  return { start, moves };
}

/**
 * The tuning a file's bends describe: cents per MIDI pitch class (0 = C) when steady notes of a pitch class are always
 * bent alike and at least one class is off equal temperament, else null.
 */
export function tuningOfBends(tracks: readonly { notes: readonly FileNote[]; bends: readonly Bend[] }[]): number[] | null {
  const seen: number[][] = Array.from({ length: 12 }, () => []);
  for (const t of tracks) {
    const l = byChannel(t.bends);
    for (const n of t.notes) {
      if (n.ch === 9) continue;
      const { start, moves } = bendsOf(l.get(n.ch), n);
      if (moves.every((b) => Math.abs(b.c - start) < SAME)) seen[((n.p % 12) + 12) % 12].push(start);
    }
  }
  let agree = 0, total = 0, off = 0;
  const cents = seen.map((xs) => {
    if (!xs.length) return 0;
    const s = [...xs].sort((a, b) => a - b);
    const mid = s[s.length >> 1];
    total += xs.length;
    agree += xs.filter((x) => Math.abs(x - mid) <= SAME).length;
    if (Math.abs(mid) >= SAME) off++;
    return Math.round(mid * 10) / 10;
  });
  return off && total > 1 && agree >= 0.9 * total && cents.every((c) => Math.abs(c) <= 50.5) ? cents.map((c) => Math.max(-50, Math.min(50, c))) : null;
}

/** Drop points that lie within `tol` cents of the line between their neighbours (Ramer-Douglas-Peucker). */
function simplify(pts: GamakaPoint[], tol: number): GamakaPoint[] {
  const keep = new Array<boolean>(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = tol, at = -1;
    for (let i = a + 1; i < b; i++) {
      const x = (pts[i].t - pts[a].t) / Math.max(1e-9, pts[b].t - pts[a].t);
      const d = Math.abs(pts[i].c - (pts[a].c + (pts[b].c - pts[a].c) * x));
      if (d > worst) { worst = d; at = i; }
    }
    if (at > 0) { keep[at] = true; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * How the bends of a track are kept when it is imported. `base` is what the project's tuning already gives a pitch. One
 * channel in an equal-tempered project keeps its bends as the region's bend lane (values for a range of 2 semitones);
 * anything else becomes a drawn gamaka on the notes that move or sit away from the project's tuning.
 */
export function readBends(notes: readonly FileNote[], bends: readonly Bend[], base: (p: number) => number): { lane: AutoPoint[] | null; curves: (GamakaPoint[] | null)[] } {
  const none = notes.map(() => null);
  if (!bends.some((b) => Math.abs(b.c) > 0.5) && notes.every((n) => Math.abs(base(n.p)) < 0.5)) return { lane: null, curves: none };
  const l = byChannel(bends);
  if (l.size <= 1 && notes.every((n) => Math.abs(base(n.p)) < 0.5) && bends.every((b) => Math.abs(b.c) <= 200.5)) {
    return { lane: bends.map((b) => ({ t: b.t, v: Math.round(Math.max(-1, Math.min(1, b.c / 200)) * 1e4) / 1e4 })), curves: none };
  }
  const curves = notes.map((n) => {
    const own = l.get(n.ch);
    if (!own) return null; // a file (or a track) without bends plays in the project's tuning
    const b0 = base(n.p);
    const { start, moves } = bendsOf(own, n);
    if (Math.abs(start - b0) < SAME && moves.every((m) => Math.abs(m.c - b0) < SAME)) return null;
    const pts: GamakaPoint[] = [{ t: 0, c: start - b0 }];
    let prev = { t: n.t, c: start };
    for (const m of moves) {
      // a bend holds until the next one: a late step stays a step
      if (m.t - prev.t > 0.07) pts.push({ t: (m.t - 0.01 - n.t) / n.d, c: prev.c - b0 });
      const last = pts[pts.length - 1];
      const at = Math.max(0, (m.t - n.t) / n.d);
      if (at - last.t < 1e-4) last.c = m.c - b0; else pts.push({ t: at, c: m.c - b0 });
      prev = m;
    }
    pts.push({ t: 1, c: prev.c - b0 });
    return simplify(pts, 2).map((q) => ({ t: Math.round(q.t * 1e4) / 1e4, c: Math.round(q.c * 10) / 10 }));
  });
  return { lane: null, curves };
}
