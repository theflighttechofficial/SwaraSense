import { expect, it } from 'vitest';
import { Yin } from '../src/analysis/yin';

it('YIN finds the pitch of a harmonic tone', () => {
  const sr = 48000;
  const y = new Yin(sr, 2048);
  for (const f of [110, 220, 261.63, 440, 880]) {
    const buf = new Float32Array(2048);
    for (let i = 0; i < buf.length; i++) {
      const t = i / sr;
      buf[i] = 0.5 * Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t) + 0.1 * Math.sin(6 * Math.PI * f * t);
    }
    const r = y.detect(buf);
    expect(Math.abs(1200 * Math.log2(r.hz / f))).toBeLessThan(10);
    expect(r.clarity).toBeGreaterThan(0.9);
  }
});
