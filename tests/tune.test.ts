import { describe, expect, it } from 'vitest';
import { autotune, correctionCurve, detectPitch, nearestAllowed, TUNE_PRESETS, type TuneSettings } from '../src/studio/tune';

const SR = 44100;
/** A voice-like tone: harmonics with falling amplitude, optional vibrato (cents) at 5.5 Hz. */
function tone(f: (t: number) => number, secs: number, vibCents = 0): Float32Array {
  const n = Math.round(secs * SR);
  const x = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const fr = f(t) * Math.pow(2, (vibCents / 1200) * Math.sin(2 * Math.PI * 5.5 * t));
    ph += (2 * Math.PI * fr) / SR;
    let v = 0;
    for (let h = 1; h <= 8; h++) v += Math.sin(h * ph) / h;
    x[i] = 0.3 * v * Math.min(1, t / 0.02, (secs - t) / 0.02);
  }
  return x;
}
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
async function medianPitch(x: Float32Array, from = 0.15, to = 0.85): Promise<number> {
  const tr = await detectPitch(x, SR);
  const n = tr.f0.length;
  const v = Array.from(tr.f0.slice(Math.floor(n * from), Math.floor(n * to))).filter((f) => f > 0).sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)];
}
const HARD: TuneSettings = { scale: 'chromatic', speed: 0, amount: 1, humanize: 0 };

describe('pitch detection', () => {
  it('finds steady pitches across the vocal range within a few cents', async () => {
    for (const f of [110, 196, 261.63, 440, 659.25]) {
      const got = await medianPitch(tone(() => f, 0.6));
      expect(Math.abs(cents(got, f)), `${f} Hz`).toBeLessThan(5);
    }
  });
  it('marks silence as unvoiced', async () => {
    const tr = await detectPitch(new Float32Array(SR / 2), SR);
    expect(tr.f0.every((f) => f === 0)).toBe(true);
  });
});

describe('note targets', () => {
  it('snaps to the nearest raga note', () => {
    // Mohanam on C (60): S R2 G3 P D2 = 0 2 4 7 9. F (65) is not in the raga: nearest are E (64) and G (67)
    expect(nearestAllowed(65.2, 60, [0, 2, 4, 7, 9])).toBe(64);
    expect(nearestAllowed(65.8, 60, [0, 2, 4, 7, 9])).toBe(67);
    expect(nearestAllowed(65.2, 60, null)).toBe(65);
  });
});

describe('auto-tune', () => {
  it('pulls a 40-cent sharp note onto the note and keeps the length', async () => {
    const f = 440 * Math.pow(2, 40 / 1200);
    const x = tone(() => f, 0.8);
    const { out, report } = await autotune(x, SR, HARD, 60, null);
    expect(out.length).toBe(x.length);
    expect(Math.abs(cents(await medianPitch(out), 440))).toBeLessThan(8);
    expect(report.meanCents).toBeGreaterThan(30);
    expect(report.voiced).toBeGreaterThan(0.8);
  });

  it('pulls a flat note up, and leaves an in-tune note alone', async () => {
    const flat = await autotune(tone(() => 293.66 * Math.pow(2, -35 / 1200), 0.8), SR, HARD, 60, null);
    expect(Math.abs(cents(await medianPitch(flat.out), 293.66))).toBeLessThan(8);
    const ok = await autotune(tone(() => 329.63, 0.8), SR, HARD, 60, null);
    expect(ok.report.meanCents).toBeLessThan(6);
    expect(Math.abs(cents(await medianPitch(ok.out), 329.63))).toBeLessThan(5);
  });

  it('uses only raga notes in raga mode', async () => {
    // F#4 sung over a Mohanam song on C: F# is not in Mohanam; G (67) is nearest
    const x = tone(() => 369.99, 0.8);
    const { out } = await autotune(x, SR, { ...HARD, scale: 'raga' }, 60, [0, 2, 4, 7, 9]);
    expect(Math.abs(cents(await medianPitch(out), 392))).toBeLessThan(10);
  });

  it('slower retune speed corrects the start of a note less', async () => {
    const f = 440 * Math.pow(2, 45 / 1200);
    const tr = await detectPitch(tone(() => f, 0.8), SR);
    const fast = correctionCurve(tr, { ...HARD, speed: 0 }, 60, null);
    const slow = correctionCurve(tr, { ...HARD, speed: 150 }, 60, null);
    const first = tr.f0.findIndex((x) => x > 0);
    expect(Math.abs(slow[first + 2])).toBeLessThan(Math.abs(fast[first + 2]) * 0.5);
    expect(Math.abs(slow[first + 60])).toBeGreaterThan(Math.abs(fast[first + 60]) * 0.9);
  });

  it('humanize keeps vibrato; hard tune flattens it', async () => {
    const x = tone(() => 440, 1.2, 40);
    const spread = async (y: Float32Array) => {
      const tr = await detectPitch(y, SR);
      const c = Array.from(tr.f0).slice(20, -20).filter((f) => f > 0).map((f) => cents(f, 440));
      return Math.max(...c) - Math.min(...c);
    };
    const natural = (await autotune(x, SR, { scale: 'chromatic', speed: 90, amount: 1, humanize: 0.9 }, 60, null)).out;
    const hard = (await autotune(x, SR, HARD, 60, null)).out;
    const s0 = await spread(x), sn = await spread(natural), sh = await spread(hard);
    expect(sn).toBeGreaterThan(s0 * 0.6);
    expect(sh).toBeLessThan(s0 * 0.5);
  });

  it('presets are sane', () => {
    expect(TUNE_PRESETS.map((p) => p.id)).toEqual(['natural', 'pop', 'hard']);
    expect(TUNE_PRESETS[2].s.speed).toBe(0);
  });
});
