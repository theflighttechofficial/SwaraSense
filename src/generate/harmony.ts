// Chords drawn only from the raga's own notes, plus pad, bass and arpeggio parts that follow them.
import type { Grammar } from './grammar';
import type { NoteEv, Section } from './types';
import { Rng } from './rng';
import type { BassStyle } from './styles';

export interface Chord { t: number; d: number; root: number; tones: number[] }

const SHAPES: [number[], number][] = [
  [[0, 4, 7], 1.0],
  [[0, 3, 7], 1.0],
  [[0, 2, 7], 0.75],
  [[0, 5, 7], 0.75],
  [[0, 7], 0.55],
  [[0, 3], 0.35],
  [[0, 4], 0.35],
  [[0, 5], 0.3],
];

export function chordCandidates(g: Grammar): Chord[] {
  const notes = g.raga.notes;
  const has = (pc: number) => notes.includes(((pc % 12) + 12) % 12);
  const out: Chord[] = [];
  for (const root of notes) {
    for (const [shape] of SHAPES) {
      if (shape.every((iv) => has(root + iv))) out.push({ t: 0, d: 0, root, tones: shape.map((iv) => (root + iv) % 12) });
    }
  }
  return out;
}

function shapeWeight(c: Chord): number {
  const iv = c.tones.map((x) => (x - c.root + 12) % 12).join(',');
  for (const [s, w] of SHAPES) if (s.join(',') === iv) return w;
  return 0.3;
}

/** One chord per bar, chosen to fit the melody in that bar. mode 'drone' gives Sa(+Pa/Ma) throughout. */
export function chooseChords(g: Grammar, lead: NoteEv[], sections: Section[], length: number, bar: number, mode: 'drone' | 'chords', rng: Rng): Chord[] {
  const has7 = g.isNote(7);
  const droneTones = has7 ? [0, 7] : g.isNote(5) ? [0, 5] : [0];
  if (mode === 'drone') {
    const out: Chord[] = [];
    for (let t = 0; t < length; t += bar * 2) out.push({ t, d: Math.min(bar * 2, length - t), root: 0, tones: droneTones });
    return out;
  }
  const cands = chordCandidates(g);
  if (!cands.length) return chooseChords(g, lead, sections, length, bar, 'drone', rng);
  const starts = new Set(sections.map((s) => Math.round(s.start)));
  const ends = new Set(sections.map((s) => Math.round(s.end - bar)));
  const out: Chord[] = [];
  let prev: Chord | null = null;
  for (let t = 0; t < length - 1e-6; t += bar) {
    const inBar = lead.filter((n) => n.t < t + bar && n.t + n.d > t);
    const weights = new Array(12).fill(0);
    for (const n of inBar) {
      const ov = Math.min(n.t + n.d, t + bar) - Math.max(n.t, t);
      const strong = Math.abs(n.t - t) < 0.01 ? 1.6 : 1;
      weights[((n.p % 12) + 12) % 12] += ov * strong;
    }
    let best = cands[0];
    let bestS = -Infinity;
    for (const c of cands) {
      let s = 0;
      for (let pc = 0; pc < 12; pc++) {
        if (!weights[pc]) continue;
        if (c.tones.includes(pc)) s += weights[pc];
        else if (c.tones.some((x) => Math.abs(((x - pc + 18) % 12) - 6) === 5)) s -= 0.7 * weights[pc]; // a semitone clash
        else s -= 0.15 * weights[pc];
      }
      s += shapeWeight(c) * 0.6;
      if (c.root === 0) s += 0.45;
      if ((starts.has(Math.round(t)) || ends.has(Math.round(t))) && c.root === 0) s += 1.4;
      if ([5, 7].includes(c.root)) s += 0.15;
      if (prev && prev.root === c.root && prev.tones.join() === c.tones.join()) s += 0.25;
      s += rng.next() * 0.35;
      if (s > bestS) { bestS = s; best = c; }
    }
    const chord = { t, d: Math.min(bar, length - t), root: best.root, tones: best.tones };
    if (prev && prev.root === chord.root && prev.tones.join() === chord.tones.join()) prev.d += chord.d;
    else { out.push(chord); prev = chord; }
  }
  return out;
}

/** Close voicing near Sa with smooth voice leading. */
export function padPart(chords: Chord[], vel = 0.5): NoteEv[] {
  const out: NoteEv[] = [];
  let prevV: number[] | null = null;
  for (const c of chords) {
    const base = c.tones.map((pc) => (pc > 4 ? pc - 12 : pc)); // around Sa, -7..4
    let voicing = base.sort((a, b) => a - b);
    if (prevV) {
      let bestV = voicing, bestCost = Infinity;
      for (let inv = 0; inv < voicing.length; inv++) {
        const v = voicing.map((p, i) => (i < inv ? p + 12 : p)).sort((a, b) => a - b);
        for (const shift of [-12, 0, 12]) {
          const vs = v.map((p) => p + shift);
          if (vs[0] < -12 || vs[vs.length - 1] > 9) continue;
          const cost = vs.reduce((a, p, i) => a + Math.abs(p - (prevV![Math.min(i, prevV!.length - 1)] ?? p)), 0);
          if (cost < bestCost) { bestCost = cost; bestV = vs; }
        }
      }
      voicing = bestV;
    }
    prevV = voicing;
    for (const p of voicing) out.push({ t: c.t, d: c.d, p, v: vel });
  }
  return out;
}

export function bassPart(g: Grammar, chords: Chord[], style: BassStyle, rng: Rng): NoteEv[] {
  if (style === 'none') return [];
  const out: NoteEv[] = [];
  const low = (pc: number) => (((pc % 12) + 12) % 12) - 24 + (pc % 12 > 7 ? -12 : 0);
  chords.forEach((c, ci) => {
    const r = low(c.root);
    const fifth = c.tones.includes((c.root + 7) % 12) ? r + 7 : c.tones.length > 1 ? low(c.tones[1]) : r;
    const next = chords[ci + 1] ? low(chords[ci + 1].root) : r;
    for (let b = 0; b < c.d - 1e-6; b += 1) {
      const t = c.t + b;
      const left = c.d - b;
      switch (style) {
        case 'root':
          if (b % 4 === 0) out.push({ t, d: Math.min(2, left), p: r, v: 0.8 });
          else if (b % 4 === 2) out.push({ t, d: Math.min(2, left), p: fifth, v: 0.65 });
          break;
        case 'walking': {
          let p = r;
          if (b % 4 === 1) p = rng.chance(0.5) ? fifth : r + 12;
          else if (b % 4 === 2) p = fifth;
          else if (b % 4 === 3) p = next > r ? g.down(next) : g.up(next);
          if (p < -30) p += 12;
          out.push({ t, d: Math.min(1, left), p, v: b % 4 === 0 ? 0.85 : 0.65 });
          break;
        }
        case 'syncopated':
          if (b % 4 === 0) out.push({ t, d: 0.75, p: r, v: 0.85 });
          if (b % 4 === 1) out.push({ t: t + 0.5, d: 0.5, p: r, v: 0.6 });
          if (b % 4 === 2) out.push({ t: t + 0.5, d: 0.75, p: fifth, v: 0.7 });
          break;
        case 'pulse':
          out.push({ t, d: 0.45, p: r, v: 0.75 }, { t: t + 0.5, d: 0.45, p: r, v: 0.6 });
          break;
        case 'kuthu':
          out.push({ t, d: 0.4, p: r, v: 0.9 }, { t: t + 0.5, d: 0.3, p: b % 2 ? r + 12 : r, v: 0.6 });
          break;
      }
    }
  });
  return out.filter((n) => n.d > 0.05);
}

export function arpPart(chords: Chord[], kind: 'guitar' | 'harp' | 'pluck' | 'santoor' | 'epiano', rng: Rng): NoteEv[] {
  const out: NoteEv[] = [];
  const step = kind === 'harp' || kind === 'santoor' ? 0.25 : 0.5;
  for (const c of chords) {
    const tones = c.tones.map((pc) => (pc > 4 ? pc - 12 : pc)).sort((a, b) => a - b);
    const seq = [...tones, ...tones.map((p) => p + 12)];
    const pattern = rng.pick([[0, 1, 2, 3, 2, 1], [0, 2, 1, 3], [0, 1, 2, 3, 4, 3, 2, 1]]);
    let k = 0;
    for (let t = c.t; t < c.t + c.d - 1e-6; t += step) {
      const idx = pattern[k++ % pattern.length] % seq.length;
      out.push({ t, d: step * 1.8, p: seq[idx], v: Math.abs(t % 1) < 1e-6 ? 0.55 : 0.42 });
    }
  }
  return out;
}
