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
 * Cents offset curve (relative to the note's own pitch) for a note lasting `sec` seconds.
 * Returns null for steady notes.
 */
export function gamakaCurve(n: NoteEv, sec: number): Float32Array | null {
  const gm = n.g;
  if (!gm || gm.kind === 'plain') return null;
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
