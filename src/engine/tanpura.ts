// Tanpura pluck: rich harmonic string with a slowly rising "jawari" resonance.
import type { VoiceCtx } from './voices';

const waves = new WeakMap<BaseAudioContext, PeriodicWave>();

function tanpuraWave(ctx: BaseAudioContext): PeriodicWave {
  let w = waves.get(ctx);
  if (!w) {
    const n = 32;
    const real = new Float32Array(n + 1);
    const imag = new Float32Array(n + 1);
    for (let h = 1; h <= n; h++) imag[h] = (1 / Math.pow(h, 0.85)) * (h >= 2 && h <= 6 ? 1.25 : 1);
    w = ctx.createPeriodicWave(real, imag);
    waves.set(ctx, w);
  }
  return w;
}

export function tanpuraPluck(v: VoiceCtx, t: number, freq: number, vel: number): void {
  const { ctx } = v;
  const decay = 4.2;
  const env = ctx.createGain();
  const peak = 0.11 * (0.5 + 0.5 * vel);
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(peak, t + 0.015);
  env.gain.setTargetAtTime(0, t + 0.02, decay / 3.2);
  const mix = ctx.createGain();
  const w = tanpuraWave(ctx);
  for (const det of [0, 1.6]) {
    const o = ctx.createOscillator();
    o.setPeriodicWave(w);
    o.frequency.value = freq;
    o.detune.value = det;
    o.connect(mix);
    o.start(t);
    o.stop(t + decay + 0.5);
  }
  const dry = ctx.createBiquadFilter();
  dry.type = 'lowpass';
  dry.frequency.value = Math.min(4000, freq * 10);
  const jaw = ctx.createBiquadFilter();
  jaw.type = 'bandpass';
  jaw.Q.value = 5;
  jaw.frequency.setValueAtTime(freq * 3, t);
  jaw.frequency.exponentialRampToValueAtTime(Math.min(9000, freq * 14), t + 2.6);
  const jg = ctx.createGain();
  jg.gain.value = 0.9;
  mix.connect(dry);
  mix.connect(jaw);
  jaw.connect(jg);
  dry.connect(env);
  jg.connect(env);
  env.connect(v.out);
}
