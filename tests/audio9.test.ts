// Phase 9: time maps for audio that follows the tempo, and Flex-Pitch note editing (pure parts; the stretcher itself
// runs in the headless Edge audio checks).
import { describe, expect, it } from 'vitest';
import { beatOfSource, cleanMarkers, outputOf, recipeKey, shiftFlexStart, sourceOfBeat, timeMap, type AudioFlex } from '../src/studio/audio/warp';
import { fixDrift, flexCurve, segmentNotes, setEdit } from '../src/studio/audio/flex';
import { applyFlexNotes } from '../src/studio/audio/flexapply';
import { detectPitch } from '../src/studio/tune';
import { tempoOf } from '../src/studio/tempo';

const proj = (bpm: number, tempoMap?: { beat: number; bpm: number; ramp?: boolean }[]) => ({ bpm, timeSig: { num: 4, den: 4 }, ...(tempoMap ? { tempoMap } : {}) });

describe('warp maps', () => {
  it('a 120 BPM loop follows a 100 BPM project', () => {
    const f: AudioFlex = { bpm: 120, warp: [{ s: 0, b: 0 }] };
    const m = timeMap(proj(100), { start: 4 }, f, 8);
    expect(m.segments).toHaveLength(1);
    expect(m.segments[0].rate).toBeCloseTo(100 / 120, 9);
    expect(m.length).toBeCloseTo(9.6, 9);
    expect(m.atRegionStart).toBeCloseTo(0, 9);
    // every beat of the loop lands on a beat of the project
    for (let k = 0; k < 16; k++) expect(outputOf(m.segments, k * 0.5)).toBeCloseTo(k * 0.6, 9);
  });

  it('markers bend time between them and the clip follows a tempo ramp', () => {
    const f: AudioFlex = { bpm: 120, warp: [{ s: 0, b: 0 }, { s: 1, b: 2.5 }, { s: 2, b: 4 }] };
    expect(beatOfSource(f, 0.5)).toBeCloseTo(1.25, 9);
    expect(beatOfSource(f, 3)).toBeCloseTo(6, 9);
    for (const b of [-1, 0.3, 2.5, 3.1, 7]) expect(beatOfSource(f, sourceOfBeat(f, b))).toBeCloseTo(b, 9);
    const p = proj(100, [{ beat: 0, bpm: 100 }, { beat: 16, bpm: 140, ramp: true }]);
    const T = tempoOf(p);
    const m = timeMap(p, { start: 0 }, f, 6, 0.05);
    for (const s of [0, 1, 2, 4.5]) expect(outputOf(m.segments, s)).toBeCloseTo(T.secAt(beatOfSource(f, s)), 3);
    expect(cleanMarkers([{ s: 1, b: 1 }, { s: 0.5, b: 2 }, { s: 0, b: 0 }])).toEqual([{ s: 0, b: 0 }, { s: 0.5, b: 2 }]);
  });

  it('a trim keeps the audio in place; the recipe key follows what matters', () => {
    const f: AudioFlex = { bpm: 120, warp: [{ s: 0, b: 0 }] };
    const g = shiftFlexStart(f, 2)!;
    expect(beatOfSource(g, 1) + 2).toBeCloseTo(beatOfSource(f, 1), 9);
    const a = { clipId: 'c1' };
    const k0 = recipeKey(proj(100), { start: 0 }, { ...a, flex: { semis: 3 } });
    expect(recipeKey(proj(90), { start: 0 }, { ...a, flex: { semis: 3 } })).toBe(k0);
    expect(recipeKey(proj(100), { start: 0 }, { ...a, flex: { semis: 4 } })).not.toBe(k0);
    const k1 = recipeKey(proj(100), { start: 0 }, { ...a, flex: f });
    expect(recipeKey(proj(90), { start: 0 }, { ...a, flex: f })).not.toBe(k1);
  });
});

/** A sung-like tone: 12 harmonics with a soft roll-off at pitch `midiAt(t)`. */
function voice(sec: number, sr: number, midiAt: (t: number) => number): Float32Array {
  const x = new Float32Array(Math.round(sec * sr));
  let ph = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / sr;
    const m = midiAt(t);
    const f = Number.isNaN(m) ? 0 : 440 * 2 ** ((m - 69) / 12);
    ph += (2 * Math.PI * f) / sr;
    let v = 0;
    if (f) for (let h = 1; h <= 12; h++) v += Math.sin(h * ph) / h ** 1.3;
    const env = Math.min(1, t / 0.02, (sec - t) / 0.02);
    x[i] = f ? 0.25 * v * env : 0;
  }
  return x;
}

const midiOfHz = (f: number) => 69 + 12 * Math.log2(f / 440);

describe('Flex-Pitch', () => {
  // two notes, each 40 cents flat; the second has a kampita (a 5 Hz shake of +-0.5 semitone around its centre)
  const sr = 22050;
  const kampita = (t: number) => 0.5 * Math.sin(2 * Math.PI * 5 * (t - 0.8));
  const line = (t: number) => (t < 0.7 ? 57 - 0.4 : t < 0.8 ? NaN : 61 - 0.4 + kampita(t));
  const x = voice(1.8, sr, line);

  it('finds the notes and their centres; a gamaka does not split a note', async () => {
    const track = await detectPitch(x, sr);
    const notes = segmentNotes(track);
    expect(notes).toHaveLength(2);
    // within 10 cents (the shake's median sits a few cents off its centre)
    expect(Math.abs(notes[0].centre - 56.6)).toBeLessThan(0.1);
    expect(Math.abs(notes[1].centre - 60.6)).toBeLessThan(0.1);
    expect(notes[1].t1 - notes[1].t0).toBeGreaterThan(0.8);
  });

  it('a -40 cent voice is corrected to within 10 cents and its gamaka keeps its shape', async () => {
    const track = await detectPitch(x, sr);
    const notes = segmentNotes(track);
    // A minor-ish: A (57) and C# (61) are in the scale, relative to tonic A
    const edits = fixDrift(notes, 57, [0, 2, 4, 5, 7, 9, 11]);
    for (const e of edits) expect(Math.abs(e.shift - 0.4)).toBeLessThan(0.1);
    const [y] = await applyFlexNotes([x], sr, edits);
    const out = await detectPitch(y, sr);
    const at = (tr: typeof out, t0: number, t1: number) => {
      const xs: number[] = [];
      for (let i = Math.ceil(t0 / tr.hop); i * tr.hop < t1; i++) if (tr.f0[i] > 0) xs.push(midiOfHz(tr.f0[i]));
      return xs;
    };
    const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
    expect(Math.abs(med(at(out, 0.1, 0.6)) - 57) * 100).toBeLessThan(10);
    expect(Math.abs(med(at(out, 0.95, 1.65)) - 61) * 100).toBeLessThan(10);
    // the kampita: same swing before and after, and the same shape (correlation of the shake)
    const a = at(track, 0.95, 1.65), b = at(out, 0.95, 1.65);
    const n = Math.min(a.length, b.length);
    const ma = med(a), mb = med(b);
    let sab = 0, saa = 0, sbb = 0;
    for (let i = 0; i < n; i++) { const p = a[i] - ma, q = b[i] - mb; sab += p * q; saa += p * p; sbb += q * q; }
    expect(sab / Math.sqrt(saa * sbb)).toBeGreaterThan(0.9);
    expect(Math.sqrt(sbb / saa)).toBeGreaterThan(0.85);
    expect(Math.sqrt(sbb / saa)).toBeLessThan(1.15);
  });

  it('flatten pulls the gamaka toward the centre; edits merge by time and fade in and out', async () => {
    const track = await detectPitch(x, sr);
    const notes = segmentNotes(track);
    const flat = flexCurve(track, [{ t0: notes[1].t0, t1: notes[1].t1, shift: 0, flatten: 1 }]);
    const i = Math.round(0.85 / track.hop + 0.05 / track.hop * 1); // the shake's peak near 0.85 s
    expect(Math.abs(flat[i])).toBeGreaterThan(0.2);
    const c = flexCurve(track, [{ t0: 0.2, t1: 0.5, shift: 1 }]);
    const k0 = Math.round(0.2 / track.hop);
    expect(c[k0 - 3]).toBe(0);
    expect(c[k0 - 1]).toBeGreaterThan(0);
    expect(c[k0 - 1]).toBeLessThan(1);
    expect(c[Math.round(0.35 / track.hop)]).toBeCloseTo(1, 6);
    const e = setEdit(setEdit([], { t0: 0, t1: 1, shift: 1 }), { t0: 0.5, t1: 1.5, shift: 2 });
    expect(e).toEqual([{ t0: 0.5, t1: 1.5, shift: 2 }]);
    expect(setEdit(e, { t0: 0.5, t1: 1.5, shift: 0 })).toEqual([]);
  });
});

import { detectOnsets, quantizeMarkers, sliceZones } from '../src/studio/audio/onsets';
import { fadeCurve, fadeGain } from '../src/studio/audio/fades';

/** Decaying noise-and-tone hits at `times`, `soft` ones at a quarter level. */
function hits(sec: number, sr: number, times: number[], soft: number[] = []): Float32Array {
  const x = new Float32Array(Math.round(sec * sr));
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 2 ** 32 - 0.5; };
  for (const [t, g] of [...times.map((t) => [t, 0.8]), ...soft.map((t) => [t, 0.2])] as [number, number][]) {
    const i0 = Math.round(t * sr);
    for (let k = 0; k < 0.25 * sr && i0 + k < x.length; k++) x[i0 + k] += g * Math.exp(-k / (0.04 * sr)) * (rnd() + 0.6 * Math.sin((2 * Math.PI * 180 * k) / sr));
  }
  return x;
}

describe('transients, quantising and slicing', () => {
  const sr = 44100;
  const times = [0.1, 0.62, 1.13, 1.37, 2.05];

  it('finds attacks within 5 ms; sensitivity decides about soft ones', () => {
    const x = hits(2.6, sr, times, [1.7]);
    // the soft hit is 12 dB down
    const loud = detectOnsets(x, sr, 0.05);
    expect(loud).toHaveLength(5);
    loud.forEach((t, i) => expect(Math.abs(t - times[i]) * 1000).toBeLessThan(5));
    const all = detectOnsets(x, sr, 0.9);
    expect(all).toHaveLength(6);
    expect(Math.abs(all[4] - 1.7) * 1000).toBeLessThan(5);
  });

  it('quantising moves each onset onto the grid (strength scales the move)', () => {
    const f: AudioFlex = { bpm: 120, warp: [{ s: 0, b: 0 }] };
    const on = [0.1, 0.62, 1.13];
    const grid = (b: number) => Math.round(b * 2) / 2;
    const full = quantizeMarkers(f, on, grid, 1);
    // 0.1 s, 0.62 s and 1.13 s are beats 0.2, 1.24 and 2.26 at 120 BPM: onto 0, 1 and 2.5 (the start marker gives way)
    expect(full).toEqual([{ s: 0.1, b: 0 }, { s: 0.62, b: 1 }, { s: 1.13, b: 2.5 }]);
    const half = quantizeMarkers(f, [0.62], grid, 0.5);
    const m = half.find((q) => q.s === 0.62)!;
    expect(m.b).toBeCloseTo((1.24 + 1) / 2, 9);
    // khanda nadai: five to a beat
    const k = quantizeMarkers(f, [0.62], (b) => Math.round(b * 5) / 5, 1).find((q) => q.s === 0.62)!;
    expect(k.b).toBeCloseTo(1.2, 9);
  });

  it('slices make one zone per piece, at recorded pitch, in order', () => {
    const z = sliceZones('smp', 'Loop', [0.62, 0.1, 1.13], 2, 36);
    expect(z.map((q) => [q.lo, q.start, q.end])).toEqual([[36, 0, 0.1], [37, 0.1, 0.62], [38, 0.62, 1.13], [39, 1.13, 2]]);
    expect(z.every((q) => q.track === false && q.root === q.lo && q.hi === q.lo)).toBe(true);
    // an attack right at the start does not leave a tiny slice before it
    expect(sliceZones('smp', 'Loop', [0.02, 0.5], 1).map((q) => [q.start, q.end])).toEqual([[0, 0.5], [0.5, 1]]);
  });

  it('fade shapes: equal power is -3 dB half way; curves run from the start point', () => {
    expect(20 * Math.log10(fadeGain('equal', 0.5))).toBeCloseTo(-3.01, 1);
    expect(fadeGain('linear', 0.25)).toBe(0.25);
    expect(fadeGain('s', 0.5)).toBeCloseTo(0.5, 9);
    expect(fadeGain('exp', 0.5)).toBeLessThan(0.2);
    const c = fadeCurve('equal', false, 0.5, 5);
    expect(c[0]).toBeCloseTo(0.5, 9);
    expect(c[4]).toBeCloseTo(0, 9);
    const part = fadeCurve('s', true, 1, 3, 0.5, 1);
    expect(part[0]).toBeCloseTo(0.5, 9);
  });
});
