import { describe, expect, it } from 'vitest';
import {
  renderPiano, renderEPiano, renderPluck, renderMallet, renderDrum, DRUM_MODELS, estimatePitch, centroid, rms, hz,
  fingerprint, fingerprintDistance, spectrum, RENDER_SR,
} from '../src/studio/instruments/dsp';

/** strongest spectral peak between lo and hi Hz */
function peakFreq(buf: Float32Array, lo: number, hi: number, at = 0.03): number {
  const mag = spectrum(buf, at, 8192);
  let best = 0, k0 = 0;
  for (let k = Math.ceil((lo * 8192) / SR); k <= Math.floor((hi * 8192) / SR); k++) if (mag[k] > best) { best = mag[k]; k0 = k; }
  return (k0 * SR) / 8192;
}

const SR = RENDER_SR;
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

function sane(buf: Float32Array) {
  let peak = 0, bad = 0;
  for (const x of buf) { if (!Number.isFinite(x)) bad++; else peak = Math.max(peak, Math.abs(x)); }
  expect(bad).toBe(0);
  expect(peak).toBeGreaterThan(0.05);
  expect(peak).toBeLessThanOrEqual(1);
  return peak;
}

function decays(buf: Float32Array) {
  const n = buf.length;
  const head = rms(buf, 0, Math.floor(n * 0.1));
  const tail = rms(buf, Math.floor(n * 0.92), n);
  expect(tail).toBeLessThan(head * 0.1); // no stuck notes: the render dies away
}

describe('piano model', () => {
  it('plays in tune across the keyboard, decays, and gets brighter with velocity', () => {
    for (const m of [36, 48, 60, 72, 84]) {
      const b = renderPiano(m, 0.7, {}, SR);
      sane(b);
      decays(b);
      const f = estimatePitch(b, SR, 25, 2500, 0.08, 0.25);
      expect(Math.abs(cents(f, hz(m)))).toBeLessThan(25);
    }
    const soft = renderPiano(60, 0.25, {}, SR), hard = renderPiano(60, 1, {}, SR);
    expect(centroid(hard, SR)).toBeGreaterThan(centroid(soft, SR) * 1.15);
  });

  it('renders a middle C quickly enough to prepare a part in well under a second', () => {
    const t0 = performance.now();
    for (let i = 0; i < 4; i++) renderPiano(60, 0.3 + i * 0.2, {}, SR, i + 1);
    expect((performance.now() - t0) / 4).toBeLessThan(250);
  });

  it('felt and prepared variants change the sound', () => {
    const grand = fingerprint(renderPiano(60, 0.8, {}, SR));
    const felt = fingerprint(renderPiano(60, 0.8, { felt: 1, bright: 0.3 }, SR));
    const prepared = fingerprint(renderPiano(60, 0.8, { prepared: 0.9 }, SR));
    expect(fingerprintDistance(grand, felt)).toBeGreaterThan(0.25);
    expect(fingerprintDistance(grand, prepared)).toBeGreaterThan(0.25);
  });
});

describe('electric pianos', () => {
  it('rhodes, wurli and FM are in tune and audibly different', () => {
    const prints = ['rhodes', 'wurli', 'fm'].map((model) => {
      const b = renderEPiano(57, 0.8, { model }, SR);
      sane(b);
      decays(b);
      expect(Math.abs(cents(estimatePitch(b, SR, 60, 1500, 0.1, 0.2), hz(57)))).toBeLessThan(25);
      return fingerprint(b);
    });
    expect(fingerprintDistance(prints[0], prints[1])).toBeGreaterThan(0.25);
    expect(fingerprintDistance(prints[0], prints[2])).toBeGreaterThan(0.25);
    expect(fingerprintDistance(prints[1], prints[2])).toBeGreaterThan(0.25);
  });
});

describe('plucked strings', () => {
  it('Karplus-Strong strings are in tune for guitar and bass bodies', () => {
    for (const [m, body] of [[40, 'steel'], [52, 'nylon'], [64, 'electric'], [76, 'steel'], [28, 'bass'], [36, 'upright']] as [number, string][]) {
      const b = renderPluck(m, 0.75, { body }, SR);
      sane(b);
      decays(b);
      const f = estimatePitch(b, SR, 25, 1500, 0.06, 0.25);
      expect(Math.abs(cents(f, hz(m)))).toBeLessThan(20);
    }
  });

  it('palm mute is much shorter than an open string', () => {
    const open = renderPluck(45, 0.8, { body: 'electric' }, SR);
    const muted = renderPluck(45, 0.8, { body: 'electric' }, SR, 1, 'mute');
    expect(muted.length).toBeLessThan(open.length * 0.4);
    expect(rms(muted, 0.25 * SR, 0.35 * SR)).toBeLessThan(rms(open, 0.25 * SR, 0.35 * SR) * 0.2);
  });

  it('veena buzz and body models give different timbres', () => {
    const plain = fingerprint(renderPluck(55, 0.8, { body: 'steel' }, SR));
    const veena = fingerprint(renderPluck(55, 0.8, { body: 'veena', buzz: 0.8 }, SR));
    const sitar = fingerprint(renderPluck(55, 0.8, { body: 'sitar', buzz: 1, bright: 0.9 }, SR));
    expect(fingerprintDistance(plain, veena)).toBeGreaterThan(0.2);
    expect(fingerprintDistance(veena, sitar)).toBeGreaterThan(0.15);
  });
});

describe('mallets', () => {
  it('marimba, vibes and glockenspiel sound at the written pitch', () => {
    for (const model of ['marimba', 'vibes', 'kalimba', 'xylophone']) {
      const b = renderMallet(67, 0.8, { model }, SR);
      sane(b);
      decays(b);
      expect(Math.abs(cents(estimatePitch(b, SR, 100, 2000, 0.03, 0.12), hz(67)))).toBeLessThan(30);
    }
    // glockenspiel partials are inharmonic (1 : 2.76 : 5.4), so check the strike-tone peak directly
    const g = renderMallet(79, 0.8, { model: 'glock' }, SR);
    sane(g);
    expect(Math.abs(cents(peakFreq(g, 500, 1200), hz(79)))).toBeLessThan(15);
  });
});

describe('drum models', () => {
  it('every model renders a finite, decaying, non-silent hit', () => {
    for (const m of DRUM_MODELS) {
      const b = renderDrum(m, {}, 0.9, SR);
      sane(b);
      if (m === 'riser') {
        // a riser builds up, then stops cleanly
        expect(rms(b, b.length * 0.8, b.length * 0.95)).toBeGreaterThan(rms(b, 0, b.length * 0.2) * 3);
        expect(Math.abs(b[b.length - 1])).toBeLessThan(0.01);
      } else decays(b);
    }
  });

  it('models are distinct from each other (no renamed duplicates)', () => {
    const prints = DRUM_MODELS.map((m) => fingerprint(renderDrum(m, {}, 0.9, SR)));
    let worst = Infinity, pair = '';
    for (let i = 0; i < prints.length; i++) for (let j = i + 1; j < prints.length; j++) {
      const d = fingerprintDistance(prints[i], prints[j]);
      if (d < worst) { worst = d; pair = `${DRUM_MODELS[i]}/${DRUM_MODELS[j]}`; }
    }
    expect(worst, pair).toBeGreaterThan(0.12);
  });

  it('velocity layers differ in level and brightness, round robins differ slightly', () => {
    const soft = renderDrum('snare', {}, 0.3, SR), hard = renderDrum('snare', {}, 1, SR);
    expect(rms(hard)).toBeGreaterThan(rms(soft) * 2);
    const a = renderDrum('snare', {}, 0.8, SR, 0), b = renderDrum('snare', {}, 0.8, SR, 1);
    let diff = 0;
    for (let i = 0; i < Math.min(a.length, b.length); i++) diff += Math.abs(a[i] - b[i]);
    expect(diff).toBeGreaterThan(1);
  });

  it('tuned Indian drums follow Sa', () => {
    const c = renderDrum('mridangam', { stroke: 0 }, 0.9, SR, 0, hz(60));
    const d = renderDrum('mridangam', { stroke: 0 }, 0.9, SR, 0, hz(62));
    const fc = estimatePitch(c, SR, 150, 900, 0.01, 0.08), fd = estimatePitch(d, SR, 150, 900, 0.01, 0.08);
    expect(Math.abs(cents(fd, fc) - 200)).toBeLessThan(30);
  });
});
