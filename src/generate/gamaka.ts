// Gamaka assignment (which notes oscillate, slide or flick) and the pitch curves the synth plays.
import type { Grammar } from './grammar';
import type { GamakaStyle } from './styles';
import type { NoteEv } from './types';
import { Rng } from './rng';

/** Decide gamakas for a melodic line. level 0..1. Sa and Pa stay steady (achala swaras). */
export function assignGamakas(notes: NoteEv[], g: Grammar, level: number, style: GamakaStyle, bpm: number, rng: Rng): void {
  if (level <= 0.01) return;
  const spb = 60 / bpm;
  const special = new Set(g.raga.gamakaNotes);
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (n.g) continue;
    const prev = i > 0 ? notes[i - 1] : null;
    const pc = ((n.p % 12) + 12) % 12;
    const sec = n.d * spb;
    const achala = pc === 0 || pc === 7;
    const leap = prev ? n.p - prev.p : 0;
    const contiguous = prev ? Math.abs(prev.t + prev.d - n.t) < 0.05 : false;

    if (style === 'western') {
      if (sec > 0.5) n.g = { kind: 'vibrato', depth: 0.5 * level };
      continue;
    }
    if (achala) {
      if (prev && contiguous && Math.abs(leap) >= 2 && rng.chance(0.35 * level)) n.g = { kind: 'slide', ref: prev.p };
      else if (sec > 0.7 && style === 'film' && rng.chance(0.6 * level)) n.g = { kind: 'vibrato', depth: 0.4 };
      continue;
    }
    const carnatic = style === 'carnatic';
    const kProb = (special.has(pc) ? 0.9 : 0.55) * level * (carnatic ? 1 : 0.45);
    if (sec >= 0.42 && rng.chance(kProb)) {
      const upper = g.neighborAbove(n.p);
      const rate = carnatic ? (sec > 1.2 ? 4.5 : 6) : 5.5;
      n.g = { kind: 'kampita', ref: upper, depth: Math.min(1, 0.45 + 0.55 * level), rate };
      continue;
    }
    if (prev && contiguous && Math.abs(leap) <= 5 && leap !== 0 && rng.chance((carnatic ? 0.45 : 0.3) * level)) {
      n.g = { kind: 'slide', ref: prev.p };
      continue;
    }
    if (sec < 0.4 && rng.chance((carnatic ? 0.3 : 0.12) * level)) {
      n.g = { kind: 'nokku', ref: g.neighborAbove(n.p) };
      continue;
    }
    if (sec > 0.7 && style === 'film' && rng.chance(0.7 * level)) n.g = { kind: 'vibrato', depth: 0.5 };
  }
}

export const CURVE_RATE = 120; // control points per second

/**
 * The tempo rule for drawn gamakas (RESEARCH.md, GamakaNet): fast songs leave less time to move, so the depth falls
 * as the tempo rises. 1 up to 40 BPM, 0.7 at 100, 0.5 at 140, never below 0.25.
 */
export function tempoDepth(bpm: number): number {
  return Math.max(0.25, Math.min(1, 1.2 - bpm / 200));
}

/**
 * Value of a drawn curve at x (0..1 of the note): a monotone cubic spline through the points (Fritsch-Carlson), so the
 * pitch moves smoothly but never swings past a point. Before the first point and after the last it holds.
 */
export function splineAt(pts: readonly { t: number; c: number }[], x: number): number {
  const n = pts.length;
  if (!n) return 0;
  if (n === 1 || x <= pts[0].t) return pts[0].c;
  if (x >= pts[n - 1].t) return pts[n - 1].c;
  let k = 0;
  while (k < n - 2 && x > pts[k + 1].t) k++;
  const h = (i: number) => Math.max(1e-9, pts[i + 1].t - pts[i].t);
  const d = (i: number) => (pts[i + 1].c - pts[i].c) / h(i);
  const tangent = (i: number): number => {
    if (i === 0) return d(0);
    if (i === n - 1) return d(n - 2);
    const a = d(i - 1), b = d(i);
    if (a * b <= 0) return 0;
    const w1 = 2 * h(i) + h(i - 1), w2 = h(i) + 2 * h(i - 1);
    return (w1 + w2) / (w1 / a + w2 / b);
  };
  const s = (x - pts[k].t) / h(k);
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * pts[k].c + (s3 - 2 * s2 + s) * h(k) * tangent(k) + (-2 * s3 + 3 * s2) * pts[k + 1].c + (s3 - s2) * h(k) * tangent(k + 1);
}

/**
 * Cents offset curve (relative to the note's own pitch) for a note lasting `sec` seconds.
 * Returns null for steady notes. `bpm` applies the tempo rule to drawn ('curve') gamakas only; the older kinds are
 * unchanged by it, so songs made before keep their exact sound.
 */
export function gamakaCurve(n: NoteEv, sec: number, bpm?: number): Float32Array | null {
  const gm = n.g;
  if (!gm || gm.kind === 'plain') return null;
  if (gm.kind === 'curve') {
    const pts = [...(gm.curve ?? [])].filter((p) => Number.isFinite(p.t) && Number.isFinite(p.c)).sort((a, b) => a.t - b.t);
    if (!pts.length || pts.every((p) => p.c === 0)) return null;
    const scale = bpm !== undefined && gm.tempo !== false ? tempoDepth(bpm) : 1;
    const len = Math.max(2, Math.ceil(sec * CURVE_RATE) + 1);
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) out[i] = scale * splineAt(pts, Math.min(1, i / CURVE_RATE / Math.max(sec, 1e-3)));
    return out;
  }
  const len = Math.max(2, Math.ceil(sec * CURVE_RATE) + 1);
  const c = new Float32Array(len);
  const ref = gm.ref ?? n.p;
  const span = (ref - n.p) * 100;
  for (let i = 0; i < len; i++) {
    const t = i / CURVE_RATE;
    const x = t / Math.max(sec, 1e-3);
    let v = 0;
    switch (gm.kind) {
      case 'slide': {
        const glide = Math.min(0.14, sec * 0.38);
        const k = Math.min(1, t / glide);
        v = span * (1 - (1 - (1 - k) * (1 - k))); // ease-out from ref to note
        break;
      }
      case 'kampita': {
        const rate = gm.rate ?? 6;
        const depth = gm.depth ?? 0.8;
        const onset = Math.min(0.08, sec * 0.15);
        if (t > onset) {
          const tail = x > 0.86 ? Math.max(0, 1 - (x - 0.86) / 0.14) : 1;
          v = span * depth * (0.5 - 0.5 * Math.cos(2 * Math.PI * rate * (t - onset))) * tail;
        }
        break;
      }
      case 'nokku': {
        const k = Math.min(1, t / Math.min(0.07, sec * 0.4));
        v = span * (1 - k);
        break;
      }
      case 'vibrato': {
        const depth = (gm.depth ?? 0.5) * 22;
        v = depth * Math.sin(2 * Math.PI * 5.4 * t) * Math.min(1, t / 0.3);
        break;
      }
    }
    c[i] = v;
  }
  return c;
}
