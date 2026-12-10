// Melodic line generation inside the raga grammar: contour-guided walks, motif variation (sangati),
// sequences, alapana, kalpanaswaram and tihai endings.
import { Grammar, Walker, type Mode } from './grammar';
import { Rng } from './rng';
import { alapanaRhythm, lineRhythm, type RhythmItem } from './rhythm';
import type { NoteEv } from './types';
import { parseNotation } from './notation';

export type Contour = 'arch' | 'rise' | 'fall' | 'valley' | 'wave' | 'hover';

export interface LineOpts {
  start: number;
  target: number;
  contour: Contour;
  peak?: number; // highest pitch the contour aims for
  low?: number; // lowest pitch the contour aims for
  leap?: number; // leap tendency 0..1
  /** Repeated-note weight (generator v2 phrasing). Unset keeps the version-1 weight of 0.07. */
  repeat?: number;
  /** How many times in a row a note may repeat before repeats become rare (default 1). */
  maxRepeat?: number;
}

function waypoint(x: number, o: LineOpts): number {
  const { start, target } = o;
  const peak = o.peak ?? Math.max(start, target) + 5;
  const low = o.low ?? Math.min(start, target) - 5;
  switch (o.contour) {
    case 'arch':
      return x < 0.55 ? start + (peak - start) * (x / 0.55) : peak + (target - peak) * ((x - 0.55) / 0.45);
    case 'valley':
      return x < 0.5 ? start + (low - start) * (x / 0.5) : low + (target - low) * ((x - 0.5) / 0.5);
    case 'rise':
    case 'fall':
      return start + (target - start) * x;
    case 'wave':
      return start + (target - start) * x + 4 * Math.sin(x * Math.PI * 3);
    case 'hover':
    default:
      return start + (target - start) * x + 2 * Math.sin(x * Math.PI * 2);
  }
}

/** Pitches for `n` notes walking from opts.start to opts.target. */
export function walkPitches(g: Grammar, rng: Rng, n: number, o: LineOpts): number[] {
  if (n <= 0) return [];
  const start = g.isNote(o.start) ? o.start : g.nearestNote(o.start);
  const target = g.isNote(o.target) ? o.target : g.nearestNote(o.target);
  if (n === 1) return [target];
  const firstDir: Mode = waypoint(0.2, o) >= start ? 'up' : 'down';
  const w = new Walker(g, start, firstDir);
  const out = [start];
  let repeats = 0;
  for (let i = 1; i < n; i++) {
    const rem = n - 1 - i;
    const cur = out[i - 1];
    const desired = waypoint(i / (n - 1), o);
    const pref = Math.sign(Math.round(desired - cur));
    type Opt = { kind: 'step' | 'turn' | 'repeat' | 'leap' | 'turnleap'; p: number; w: number };
    const opts: Opt[] = [
      { kind: 'step', p: w.peek(1), w: 0.55 },
      { kind: 'turn', p: w.peekTurn(1), w: 0.2 },
      { kind: 'repeat', p: cur, w: repeats >= (o.maxRepeat ?? 1) ? 0.01 : o.repeat ?? 0.07 },
      { kind: 'leap', p: w.peek(2), w: 0.08 + 0.12 * (o.leap ?? 0.3) },
      { kind: 'turnleap', p: w.peekTurn(2), w: 0.03 + 0.05 * (o.leap ?? 0.3) },
    ];
    for (const op of opts) {
      const dir = Math.sign(op.p - cur);
      if (pref !== 0 && dir === pref) op.w *= 2.4;
      else if (pref !== 0 && dir === -pref) op.w *= 0.4;
      if (!g.inRange(op.p)) op.w = 0;
      const need = g.steps(op.p, target);
      if (rem === 0) op.w = op.p === target ? op.w + 5 : op.w * 0.001;
      else if (need > rem + 1) op.w *= 0.03;
      else if (need > rem) op.w *= 0.4;
    }
    const pick = rng.weighted(opts.map((op) => [op, op.w] as [Opt, number]));
    switch (pick.kind) {
      case 'step': w.step(1); break;
      case 'turn': w.turn(); w.step(1); break;
      case 'leap': w.step(2); break;
      case 'turnleap': w.turn(); w.step(2); break;
      case 'repeat': break;
    }
    const p = pick.kind === 'repeat' ? cur : w.pitch;
    repeats = p === cur ? repeats + 1 : 0;
    out.push(p);
  }
  if (out[n - 1] !== target) out[n - 1] = target;
  return out;
}

export function buildLine(g: Grammar, rng: Rng, rhythm: RhythmItem[], o: LineOpts, vel = 0.8): NoteEv[] {
  const n = rhythm.filter((r) => !r.rest).length;
  const pitches = walkPitches(g, rng, n, o);
  const out: NoteEv[] = [];
  let t = 0, k = 0;
  for (const r of rhythm) {
    if (!r.rest) {
      const accent = Math.abs(t % 1) < 1e-6 ? 0.08 : 0;
      out.push({ t, d: r.d, p: pitches[k++], v: Math.min(1, vel + accent + (rng.next() - 0.5) * 0.08) });
    }
    t += r.d;
  }
  return out;
}

export function makeLine(g: Grammar, rng: Rng, beats: number, density: number, o: LineOpts, vel = 0.8): NoteEv[] {
  return buildLine(g, rng, lineRhythm(beats, density, rng), o, vel);
}

export function shiftLine(line: NoteEv[], dt: number): NoteEv[] {
  return line.map((n) => ({ ...n, t: n.t + dt, g: n.g ? { ...n.g } : undefined }));
}

/** Move every note k path steps (keeps the result inside the raga). */
export function transposeLine(g: Grammar, line: NoteEv[], k: number): NoteEv[] {
  if (k === 0) return line.map((n) => ({ ...n }));
  return line.map((n) => ({ ...n, p: k > 0 ? g.up(n.p, k) : g.down(n.p, -k) }));
}

/** Sangati-style variation: new continuation for the second half and/or grace notes on held notes. */
export function varyLine(g: Grammar, rng: Rng, line: NoteEv[], level: number, newTarget?: number): NoteEv[] {
  const out = line.map((n) => ({ ...n }));
  if (out.length >= 4 && (level > 0.3 || newTarget !== undefined)) {
    const mid = Math.floor(out.length / 2);
    const target = newTarget ?? out[out.length - 1].p;
    const ps = walkPitches(g, rng, out.length - mid + 1, {
      start: out[mid - 1].p,
      target,
      contour: rng.pick(['arch', 'wave', 'fall', 'rise'] as const),
    });
    for (let i = mid; i < out.length; i++) out[i].p = ps[i - mid + 1];
  }
  if (level > 0.45) {
    const res: NoteEv[] = [];
    for (const n of out) {
      if (n.d >= 1 && rng.chance(0.35 * level)) {
        const above = g.neighborAbove(n.p);
        const below = g.neighborBelow(n.p);
        const grace = g.isStep(above, n.p) ? above : g.isStep(below, n.p) ? below : null;
        if (grace !== null) {
          const gd = n.d >= 2 ? 0.5 : 0.25;
          res.push({ ...n, d: gd, p: grace, v: n.v * 0.85 });
          res.push({ ...n, t: n.t + gd, d: n.d - gd });
          continue;
        }
      }
      res.push(n);
    }
    return res;
  }
  return out;
}

/** Parse a raga's characteristic phrase into notes (each 0.5 beat, last one held). */
export function phraseNotes(g: Grammar, phrase: string, unit = 0.5): NoteEv[] {
  const parsed = parseNotation(phrase, g, unit);
  const notes = parsed.notes;
  if (notes.length) notes[notes.length - 1].d = Math.max(notes[notes.length - 1].d, 1);
  return notes;
}

/** Slow, free-flowing exploration of the raga that widens its range phase by phase. */
export function alapana(g: Grammar, rng: Rng, beats: number): NoteEv[] {
  const phases: LineOpts[] = [
    { start: 0, target: 0, contour: 'hover', peak: 4 },
    { start: 0, target: 0, contour: 'valley', low: -7 },
    { start: 0, target: 7, contour: 'rise', peak: 9 },
    { start: 7, target: 12, contour: 'arch', peak: 16 },
    { start: 12, target: 0, contour: 'fall' },
  ];
  const per = beats / phases.length;
  const out: NoteEv[] = [];
  phases.forEach((ph, i) => {
    const rhythm = alapanaRhythm(per, rng);
    const line = buildLine(g, rng, rhythm, ph, 0.7);
    out.push(...shiftLine(line, i * per));
  });
  return out;
}

/** Fast swara passages that resolve to Sa at the end of every line. */
export function kalpanaswaram(g: Grammar, rng: Rng, lineBeats: number, lines: number): NoteEv[] {
  const out: NoteEv[] = [];
  for (let i = 0; i < lines; i++) {
    const r = lineRhythm(lineBeats, 0.85 + 0.1 * (i / Math.max(1, lines - 1)), rng, { endHold: 1, breath: false });
    const line = buildLine(g, rng, r, { start: rng.pick([0, 7, 12, 4]), target: 0, contour: rng.pick(['arch', 'wave', 'valley'] as const), peak: 14, low: -5, leap: 0.4 }, 0.85);
    out.push(...shiftLine(line, i * lineBeats));
  }
  return out;
}

/** Three repetitions of a short phrase so the final Sa lands on the next sam (cycle start). */
export function tihai(g: Grammar, rng: Rng, beats: number): NoteEv[] {
  const L = beats >= 7 ? 2 : 1;
  const gap = beats >= 7 ? 0.5 : 0.25;
  const total = 3 * L + 2 * gap;
  const startAt = Math.max(0, beats - total);
  const n = L >= 2 ? 4 : 3;
  const ps = walkPitches(g, rng, n, { start: rng.pick([7, 4, 12]), target: 0, contour: 'fall' });
  const out: NoteEv[] = [];
  for (let r = 0; r < 3; r++) {
    const base = startAt + r * (L + gap);
    ps.forEach((p, i) => out.push({ t: base + (i * L) / n, d: L / n, p, v: 0.85 }));
  }
  out.push({ t: beats, d: 2, p: 0, v: 0.95 });
  return out;
}
