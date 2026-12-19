// Phase 11: mastering assistant DSP (loudness, true peak, limiter, fit, suggestions).
import { describe, expect, it } from 'vitest';
import {
  analyse, defaultAssistant, fitLoudness, integratedLufs, MasterChain, masterBuffer, parseAssistant, runLimit, runPre, suggest,
  truePeakDb, type AssistantSettings, type Character,
} from '../src/studio/master/dsp';

const SR = 44100;

/** A deterministic stand-in for a mix: bass, chords, a melody, noise hats and a kick, with level changes. */
function fakeMix(seconds: number, seed = 1, level = 0.3): Float32Array[] {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  const n = Math.round(seconds * SR);
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const bar = Math.floor(t / 2);
    const amp = level * (0.6 + 0.4 * Math.sin(bar * 1.3) ** 2);
    const beat = t % 0.5;
    const kick = Math.exp(-beat * 30) * Math.sin(2 * Math.PI * (50 + 80 * Math.exp(-beat * 40)) * t);
    const bass = 0.5 * Math.sin(2 * Math.PI * 55 * t);
    const chord = 0.2 * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277.2 * t) + Math.sin(2 * Math.PI * 329.6 * t));
    const mel = 0.25 * Math.sin(2 * Math.PI * (440 + 110 * Math.floor((t * 4) % 3)) * t);
    const hat = (t * 4) % 1 < 0.05 ? 0.15 * rnd() : 0;
    L[i] = amp * (kick + bass + chord + mel * 0.8 + hat);
    R[i] = amp * (kick + bass + chord * 0.9 + mel + hat * 0.7);
  }
  return [L, R];
}

describe('Phase 11: loudness and true peak', () => {
  it('a 1 kHz sine at -20 dBFS (both channels) measures about -20 LUFS (BS.1770 calibration: stereo sums to +3 dB)', () => {
    const n = SR * 5;
    const a = Math.pow(10, -20 / 20);
    const c = new Float32Array(n).map((_, i) => a * Math.sin((2 * Math.PI * 997 * i) / SR));
    // a mono 997 Hz sine at -3.01 dBFS reads -3.01 LKFS: here -20 dBFS peak in two channels: -20 - 3.01 + 3.01 + 0.0x
    expect(integratedLufs([c, c], SR)).toBeCloseTo(-20, 0);
  });

  it('true peak finds an inter-sample peak that the sample peak misses', () => {
    // fs/4 sine with a 45 degree phase: samples sit at ±0.707 of the true peak
    const n = 4096;
    const c = new Float32Array(n).map((_, i) => 0.9 * Math.sin((Math.PI / 2) * i + Math.PI / 4));
    const sp = 20 * Math.log10(Math.max(...Array.from(c, Math.abs)));
    const tp = truePeakDb([c]);
    expect(sp).toBeLessThan(-3.5);
    expect(tp).toBeGreaterThan(-1.3);
    expect(tp).toBeLessThan(-0.6);
  });
});

describe('Phase 11: true-peak limiter', () => {
  it('keeps the 4x true peak under the ceiling even when driven 12 dB over', () => {
    const mix = fakeMix(8, 3, 0.9);
    const s: AssistantSettings = { ...defaultAssistant(), on: true, ceiling: -1 };
    const out = runLimit(mix, SR, s, 12);
    expect(truePeakDb(out)).toBeLessThanOrEqual(-1);
    expect(out[0].length).toBe(mix[0].length);
    for (const c of out) for (let i = 0; i < c.length; i += 97) expect(Number.isFinite(c[i])).toBe(true);
  });

  it('is transparent when the signal stays under the ceiling (only the latency is removed)', () => {
    const mix = fakeMix(3, 4, 0.05);
    const s: AssistantSettings = { ...defaultAssistant(), on: true, ceiling: -1 };
    const out = runLimit(mix, SR, s, 0);
    let err = 0;
    for (let i = 0; i < mix[0].length; i++) err = Math.max(err, Math.abs(out[0][i] - mix[0][i]));
    expect(err).toBeLessThan(1e-6);
  });

  it('streaming MasterChain equals the offline functions (live and export share one kernel)', () => {
    const mix = fakeMix(4, 5, 0.6);
    const s: AssistantSettings = { ...defaultAssistant(), on: true, character: 'warm', gainDb: 6, eq: { low: 1.5, mid: -2, midHz: 2000, high: 1 }, glue: [{ thr: -20, ratio: 2 }, { thr: -24, ratio: 1.6 }, { thr: -26, ratio: 1.5 }], warmth: 0.25, width: 1.1 };
    const off = runLimit(runPre(mix, SR, s), SR, s, s.gainDb);
    const chain = new MasterChain(s, SR);
    const L = mix[0].slice(), R = mix[1].slice();
    // live audio comes in 128-frame blocks
    for (let i = 0; i < L.length; i += 128) chain.process(L.subarray(i, i + 128), R.subarray(i, i + 128));
    const lat = chain.latency;
    let err = 0;
    for (let i = 0; i + lat < L.length; i++) err = Math.max(err, Math.abs(L[i + lat] - off[0][i]), Math.abs(R[i + lat] - off[1][i]));
    expect(err).toBeLessThan(1e-6);
  });
});

describe('Phase 11: loudness fit and the assistant', () => {
  for (const target of [-14, -9, -16]) {
    it(`fits ${target} LUFS within 0.5 LU and true peak <= -1 dBTP`, () => {
      const mix = fakeMix(20, 7, 0.2);
      const s: AssistantSettings = { ...defaultAssistant(), on: true, target };
      const fit = fitLoudness(runPre(mix, SR, s), SR, s);
      expect(Math.abs(fit.lufs - target)).toBeLessThanOrEqual(0.5);
      expect(fit.truePeak).toBeLessThanOrEqual(-1);
      expect(integratedLufs(fit.out, SR)).toBeCloseTo(fit.lufs, 5);
    });
  }

  for (const character of ['transparent', 'warm', 'punchy', 'clean'] as Character[]) {
    it(`suggest (${character}): EQ within ±6 dB, target met, deterministic`, () => {
      const mix = fakeMix(16, 11, 0.15);
      const a = suggest(mix, SR, { character, target: -14, ceiling: -1 }, 'kuthu');
      const b = suggest(mix, SR, { character, target: -14, ceiling: -1 }, 'kuthu');
      expect(a.settings).toEqual(b.settings);
      for (const v of [a.settings.eq.low, a.settings.eq.mid, a.settings.eq.high]) expect(Math.abs(v)).toBeLessThanOrEqual(6);
      expect(Math.abs(a.after.lufs + 14)).toBeLessThanOrEqual(0.5);
      expect(a.after.truePeak).toBeLessThanOrEqual(-1);
      if (character === 'clean') expect(a.settings.glue.every((g) => g.ratio === 1)).toBe(true);
      else expect(a.settings.glue.some((g) => g.ratio > 1)).toBe(true);
      // A/B: the bypassed signal plus matchDb is as loud as the master
      expect(a.before.lufs + a.settings.matchDb).toBeCloseTo(a.after.lufs, 1);
    });
  }

  it('masterBuffer refits a changed mix to the target', () => {
    const mix = fakeMix(16, 13, 0.15);
    const { settings } = suggest(mix, SR, { character: 'punchy', target: -12, ceiling: -1 });
    const louder = mix.map((c) => c.map((x) => x * 1.6));
    const r = masterBuffer(louder, SR, settings);
    expect(Math.abs(r.lufs + 12)).toBeLessThanOrEqual(0.5);
    expect(r.truePeak).toBeLessThanOrEqual(-1);
  });

  it('analysis reports correlation, width and octave bands', () => {
    const mix = fakeMix(6, 17, 0.2);
    const a = analyse(mix, SR);
    expect(a.correlation).toBeGreaterThan(0.8);
    expect(a.bands).toHaveLength(10);
    expect(a.bands[5]).toBeCloseTo(0, 5);
    const mono = analyse([mix[0], mix[0]], SR);
    expect(mono.correlation).toBeCloseTo(1, 5);
    expect(mono.widthDb).toBeLessThan(-100);
  });

  it('parseAssistant clamps stored values and rejects junk', () => {
    expect(parseAssistant(null)).toBeNull();
    const p = parseAssistant({ on: true, character: 'loud!', eq: { low: 40, mid: -9, midHz: 50, high: 2 }, target: -2, glue: [1, 2] })!;
    expect(p.character).toBe('transparent');
    expect(p.eq).toEqual({ low: 6, mid: -6, midHz: 200, high: 2 });
    expect(p.target).toBe(-5);
    expect(p.glue).toHaveLength(3);
  });
});
