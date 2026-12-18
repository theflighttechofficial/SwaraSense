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
