// Synthetic "film mix" generator used only by tests: raga melody with gamaka-like glides,
// tanpura-ish drone, bass, chord pads and noise.
import type { Raga } from '../src/theory/ragas';

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export interface SynthOpts { seconds?: number; sr?: number; seed?: number; poly?: boolean; noise?: number; detuneCents?: number }

export function melodyFor(r: Raga, seconds: number, rand: () => number) {
  const aroCore = r.aro.slice(0, -1);
  const avCore = r.avaro.slice(0, -1);
  const aroSeq: number[] = [];
  const avSeq: number[] = [];
  for (let k = -1; k <= 1; k++) for (const p of aroCore) aroSeq.push(p + 12 * k);
  for (let k = 1; k >= -1; k--) for (const p of avCore) avSeq.push(p + 12 * k);
  const nearest = (seq: number[], p: number, up: boolean) => {
    let j = seq.indexOf(p);
    if (j >= 0) return j;
    j = up ? seq.findIndex((v) => v > p) - 1 : seq.findIndex((v) => v < p) - 1;
    return Math.max(0, j);
  };
  const nyasa = [0, r.notes.includes(7) ? 7 : r.notes[Math.floor(r.notes.length / 2)], 12];
  const notes: { p: number; d: number }[] = [];
  let t = 0;
  let pitch = 0;
  let up = true;
  let idx = nearest(aroSeq, 0, true);
  while (t < seconds) {
    const len = 4 + Math.floor(rand() * 6);
    for (let i = 0; i < len && t < seconds; i++) {
      const last = i === len - 1;
      const d = last ? 0.7 + rand() * 0.8 : [0.25, 0.3, 0.4, 0.5, 0.6][Math.floor(rand() * 5)];
      notes.push({ p: pitch, d });
      t += d;
      if (rand() < 0.25) { up = !up; idx = nearest(up ? aroSeq : avSeq, pitch, up); }
      let seq = up ? aroSeq : avSeq;
      let nidx = Math.min(seq.length - 1, idx + 1);
      if (seq[nidx] > 14 || seq[nidx] < -5) {
        up = !up;
        seq = up ? aroSeq : avSeq;
        nidx = Math.min(seq.length - 1, nearest(seq, pitch, up) + 1);
      }
      idx = nidx;
      pitch = seq[idx];
    }
    // phrase rests on a nyasa note
    const target = nyasa[Math.floor(rand() * nyasa.length)];
    pitch = target;
    up = rand() < 0.5;
    idx = nearest(up ? aroSeq : avSeq, pitch, up);
  }
  return notes;
}

export function synthMix(r: Raga, tonicMidi: number, o: SynthOpts = {}): Float32Array {
  const sr = o.sr ?? 16000;
  const seconds = o.seconds ?? 30;
  const rand = rng(o.seed ?? 7);
  const det = (o.detuneCents ?? 0) / 100;
  const n = Math.floor(sr * seconds);
  const out = new Float32Array(n);
  const notes = melodyFor(r, seconds, rand);
  // melody
  let t0 = 0;
  let prevP = notes[0].p;
  let phase = 0;
  for (const nt of notes) {
    const s0 = Math.floor(t0 * sr);
    const len = Math.floor(nt.d * sr);
    for (let i = 0; i < len && s0 + i < n; i++) {
      const tt = i / sr;
      const glide = Math.min(1, tt / 0.05);
      const p = prevP + (nt.p - prevP) * glide;
      const vib = 0.15 * Math.sin(2 * Math.PI * 5.5 * (t0 + tt)) * Math.min(1, tt / 0.2);
      const f = hz(tonicMidi + p + det + vib);
      phase += (2 * Math.PI * f) / sr;
      const env = Math.min(1, tt / 0.02) * Math.min(1, (nt.d - tt) / 0.03);
      let v = 0;
      for (let h = 1; h <= 10; h++) v += Math.sin(phase * h) * (h <= 3 ? 1 / h : 0.5 / h);
      out[s0 + i] += 0.25 * env * v;
    }
    prevP = nt.p;
    t0 += nt.d;
  }
  // drone (Sa low, Pa or Ma) + bass pulses + pads
  const droneP = r.notes.includes(7) ? -5 : r.notes.includes(5) ? -7 : -1;
  const chordNotes = r.notes.filter((x) => x !== 0);
  const pickRoot = () => (rand() < 0.55 ? 0 : chordNotes[Math.floor(rand() * chordNotes.length)]);
  let padA = pickRoot();
  let padB = chordNotes[Math.floor(rand() * chordNotes.length)];
  // frequencies that stay the same for the whole clip (or until the pad changes) are worked out once
  const drone = ([[-12, 0.06], [droneP, 0.05], [0, 0.04]] as [number, number][]).map(([p, a]) => ({ f: hz(tonicMidi + p + det), a }));
  const bassHi = hz(tonicMidi - 17 + det), bassLo = hz(tonicMidi - 24 + det), hasPa = r.notes.includes(7);
  let padAf = hz(tonicMidi - 12 + padA + det), padBf = hz(tonicMidi - 12 + padB + det);
  for (let i = 0; i < n; i++) {
    const tt = i / sr;
    let v = 0;
    for (let k = 0; k < 3; k++) {
      const { f, a } = drone[k];
      for (let h = 1; h <= 6; h++) v += (a / h) * Math.sin(2 * Math.PI * f * h * tt);
    }
    const beat = tt % 1;
    const bassF = Math.floor(tt) % 4 === 2 && hasPa ? bassHi : bassLo;
    v += 0.12 * Math.exp(-beat * 3) * Math.sin(2 * Math.PI * bassF * tt);
    if (o.poly !== false) {
      if (i % (sr * 4) === 0) {
        padA = pickRoot();
        padB = chordNotes[Math.floor(rand() * chordNotes.length)];
        padAf = hz(tonicMidi - 12 + padA + det);
        padBf = hz(tonicMidi - 12 + padB + det);
      }
      v += 0.035 * Math.sin(2 * Math.PI * padAf * tt);
      v += 0.035 * Math.sin(2 * Math.PI * padBf * tt);
    }
    v += (o.noise ?? 0.01) * (rand() * 2 - 1);
    out[i] += v;
  }
  return out;
}
