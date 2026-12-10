// Phase 5: instrument effects. Pure parts only (curves, impulse responses, timing, parameter registry); the audio graph
// itself is measured in Edge by `npm run test:audio -- --only=fx`.
import { describe, expect, it } from 'vitest';
import { absCurve, reverbIR, shaperCurve, shapeGain, type ShapeKind } from '../src/studio/fx/curves';
import { delayTime, FX_PARAMS, FX_UNITS, fxActive, fxTail, tremRate } from '../src/studio/fx/specs';
import { ENGINE_PARAMS, paramProblems } from '../src/studio/instruments/params';
import { renderParams } from '../src/studio/instruments/render';

/** Pass a sine through a transfer curve the way a WaveShaperNode does (linear interpolation). */
function shapeSine(curve: Float32Array, amp: number, n = 4096, cycles = 16): Float32Array {
  return Float32Array.from({ length: n }, (_, i) => {
    const x = amp * Math.sin((2 * Math.PI * cycles * i) / n);
    const pos = ((x + 1) / 2) * (curve.length - 1);
    const k = Math.min(curve.length - 2, Math.floor(pos));
    return curve[k] + (curve[k + 1] - curve[k]) * (pos - k);
  });
}
function harmonic(y: Float32Array, k: number, cycles = 16): number {
  let re = 0, im = 0;
  for (let i = 0; i < y.length; i++) { const w = (2 * Math.PI * cycles * k * i) / y.length; re += y[i] * Math.cos(w); im += y[i] * Math.sin(w); }
  return (2 * Math.hypot(re, im)) / y.length;
}
const thd = (y: Float32Array) => Math.sqrt([2, 3, 4, 5, 6, 7, 8, 9].reduce((s, k) => s + harmonic(y, k) ** 2, 0)) / harmonic(y, 1);

describe('effect parameters', () => {
  it('are registered for every 2.0 engine and nowhere else, with unique keys', () => {
    const keys = FX_PARAMS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const [engine, specs] of Object.entries(ENGINE_PARAMS)) {
      const has = specs.some((s) => s.key === 'fx.amp.on');
      expect(has, engine).toBe(!['classic', 'classic-drums', 'tanpura'].includes(engine));
    }
    for (const u of FX_UNITS) expect(keys).toContain(`fx.${u}.on`);
    expect(paramProblems('pluck', { 'fx.amp.on': 1, 'fx.amp.model': 'lead', 'fx.delay.sync': 0.75 })).toEqual([]);
    expect(paramProblems('pluck', { 'fx.amp.model': 'jcm' })).toHaveLength(1);
    expect(paramProblems('synth', { 'fx.delay.feedback': 1.2 })).toHaveLength(1);
  });

  it('never invalidate rendered samples', () => {
    const P = { bright: 0.7, 'fx.drive.on': 1, 'fx.drive.gain': 0.8, 'fx.reverb.on': 1 };
    expect(renderParams('pluck', P)).toEqual({ bright: 0.7 });
    expect(renderParams('piano', { 'fx.chorus.on': 1 })).toEqual({});
  });

  it('lists the units that are on, in chain order', () => {
    expect(fxActive({ 'fx.reverb.on': 1, 'fx.amp.on': 1, 'fx.comp.on': 0, 'fx.drive.on': 1 })).toEqual(['drive', 'amp', 'reverb']);
    expect(fxActive({})).toEqual([]);
  });
});

describe('effect timing', () => {
  it('syncs delay and tremolo to the tempo', () => {
    expect(delayTime({ 'fx.delay.sync': 0.5 }, 120)).toBeCloseTo(0.25, 6);
    expect(delayTime({ 'fx.delay.sync': 0.75 }, 100)).toBeCloseTo(0.45, 6);
    expect(delayTime({ 'fx.delay.time': 0.4 }, 120)).toBeCloseTo(0.4, 6);
    expect(tremRate({ 'fx.trem.sync': 1 }, 90)).toBeCloseTo(1.5, 6);
    expect(tremRate({ 'fx.trem.rate': 7 }, 90)).toBe(7);
  });

  it('works out how long the echoes and reverb ring on', () => {
    expect(fxTail({})).toBe(0);
    expect(fxTail({ 'fx.delay.on': 1, 'fx.delay.time': 0.5, 'fx.delay.feedback': 0.5 })).toBeCloseTo((0.5 * Math.log(1e-3)) / Math.log(0.5), 6);
    expect(fxTail({ 'fx.delay.on': 1, 'fx.delay.time': 0.3, 'fx.delay.feedback': 0 })).toBeCloseTo(0.3, 6);
    expect(fxTail({ 'fx.reverb.on': 1, 'fx.reverb.decay': 2.5, 'fx.reverb.predelay': 0.02 })).toBeCloseTo(2.52, 6);
    expect(fxTail({ 'fx.delay.on': 1, 'fx.delay.time': 1, 'fx.delay.feedback': 0.95 })).toBeLessThanOrEqual(20);
  });
});

describe('wave-shaper curves', () => {
  const kinds: ShapeKind[] = ['overdrive', 'distortion', 'fuzz', 'preamp', 'power', 'tape'];

  it('span -1..1, never fold back, and are cached', () => {
    for (const k of kinds) for (const d of [0, 0.5, 1]) {
      const c = shaperCurve(k, d);
      expect(Math.max(...Array.from(c, Math.abs))).toBeCloseTo(1, 6);
      for (let i = 1; i < c.length; i++) expect(c[i]).toBeGreaterThanOrEqual(c[i - 1] - 1e-9);
      expect(shaperCurve(k, d)).toBe(c);
    }
    expect(shapeGain('fuzz', 1)).toBeGreaterThan(shapeGain('distortion', 1));
    expect(shapeGain('distortion', 1)).toBeGreaterThan(shapeGain('overdrive', 1));
  });

  it('add more harmonics as the drive goes up', () => {
    for (const k of ['overdrive', 'distortion', 'preamp'] as ShapeKind[]) {
      const t = [0.1, 0.5, 1].map((d) => thd(shapeSine(shaperCurve(k, d), 0.5)));
      expect(t[0], k).toBeLessThan(t[1]);
      expect(t[1], k).toBeLessThan(t[2]);
    }
  });

  it('overdrive is asymmetric (even harmonics), distortion symmetric (odd only)', () => {
    const od = shapeSine(shaperCurve('overdrive', 0.5), 0.5), ds = shapeSine(shaperCurve('distortion', 0.5), 0.5);
    expect(harmonic(od, 2) / harmonic(od, 1)).toBeGreaterThan(0.02);
    expect(harmonic(ds, 2) / harmonic(ds, 1)).toBeLessThan(1e-3);
    expect(harmonic(ds, 3) / harmonic(ds, 1)).toBeGreaterThan(0.05);
  });

  it('the fuzz gates small signals', () => {
    const c = shaperCurve('fuzz', 0.5);
    const mid = (c.length - 1) / 2;
    expect(Math.abs(c[Math.round(mid + c.length * 0.00005)])).toBeLessThan(0.02);
  });

  it('rectifies for the envelope follower', () => {
    const c = absCurve();
    expect(c[0]).toBe(1);
    expect(c[c.length - 1]).toBe(1);
    expect(c[(c.length - 1) / 2]).toBe(0);
  });
});

describe('reverb impulse responses', () => {
  const SR = 22050;
  /** Reverb time from the Schroeder backward integral (-5 to -25 dB, times 3). */
  function t60(x: Float32Array): number {
    const edc = new Float64Array(x.length);
    let acc = 0;
    for (let i = x.length - 1; i >= 0; i--) { acc += x[i] * x[i]; edc[i] = acc; }
    let i5 = -1, i25 = -1;
    for (let i = 0; i < x.length; i++) { const d = 10 * Math.log10(edc[i] / edc[0]); if (i5 < 0 && d <= -5) i5 = i; if (d <= -25) { i25 = i; break; } }
    return ((i25 - i5) / SR) * 3;
  }

  it('are repeatable, decorrelated between channels and unit energy', () => {
    const [l, r] = reverbIR('hall', 2, 0.5, SR);
    const [l2] = reverbIR('hall', 2, 0.5, 44100 / 2);
    expect(l2).toBe(l);
    let e = 0, c = 0;
    for (let i = 0; i < l.length; i++) { e += l[i] * l[i]; c += l[i] * r[i]; }
    expect(e).toBeCloseTo(1, 4);
    expect(Math.abs(c)).toBeLessThan(0.2);
  });

  it('decay at the set reverb time', () => {
    for (const [type, d] of [['room', 0.7], ['hall', 2.5], ['plate', 1.5]] as const) {
      const rt = t60(reverbIR(type, d, 0.5, SR)[0]);
      expect(rt, type).toBeGreaterThan(d * 0.8);
      expect(rt, type).toBeLessThan(d * 1.25);
    }
  });

  it('room and hall have early reflections, the plate does not', () => {
    // discrete echoes stand out of the first 30 ms as spikes (a high crest factor); a dense plate is noise-like there
    const crest = (type: 'room' | 'hall' | 'plate') => {
      const x = reverbIR(type, 1.2, 0.5, SR)[0];
      const n = Math.round(0.03 * SR);
      let m = 0, e = 0;
      for (let i = 0; i < n; i++) { m = Math.max(m, Math.abs(x[i])); e += x[i] * x[i]; }
      return m / Math.sqrt(e / n);
    };
    expect(crest('room')).toBeGreaterThan(1.5 * crest('plate'));
    expect(crest('hall')).toBeGreaterThan(1.5 * crest('plate'));
  });

  it('a darker tone loses its highs sooner', () => {
    const hf = (tone: number) => {
      const x = reverbIR('hall', 2, tone, SR)[0];
      let d = 0, s = 0;
      for (let i = Math.round(0.5 * SR); i < Math.round(1.5 * SR); i++) { d += (x[i] - x[i - 1]) ** 2; s += x[i] ** 2; }
      return d / s;
    };
    expect(hf(0.1)).toBeLessThan(hf(0.9));
  });

  it('the spring is a train of chirps about 33 ms apart', () => {
    const x = reverbIR('spring', 2, 0.5, SR)[0];
    const env = Array.from({ length: Math.floor(x.length / 22) }, (_, j) => { let s = 0; for (let i = j * 22; i < (j + 1) * 22; i++) s += x[i] * x[i]; return s; });
    let best = 0, lag = 0;
    for (let L = 20; L < 60; L++) { let s = 0; for (let i = 0; i + L < env.length; i++) s += env[i] * env[i + L]; if (s > best) { best = s; lag = L; } }
    expect(Math.abs(lag * 22 / SR - 0.0333)).toBeLessThan(0.004);
  });
});
