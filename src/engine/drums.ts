// Synthesised percussion: mridangam, tabla, ghatam, kanjira, thavil, parai, drum kit, manjira, bells.
import type { VoiceCtx } from './voices';
import { timeHash } from './seeded';

export interface DrumCtx extends VoiceCtx {
  tonicHz: number; // right-head tuning follows Sa
}

function tone(v: VoiceCtx, t: number, f0: number, f1: number, glide: number, decay: number, gain: number, type: OscillatorType = 'sine') {
  const { ctx } = v;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + Math.max(0.005, glide));
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  o.connect(g);
  g.connect(v.out);
  o.start(t);
  o.stop(t + decay + 0.05);
}

function noise(v: VoiceCtx, t: number, type: BiquadFilterType, freq: number, q: number, decay: number, gain: number) {
  const { ctx } = v;
  const s = ctx.createBufferSource();
  s.buffer = v.noise;
  s.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  s.connect(f);
  f.connect(g);
  g.connect(v.out);
  s.start(t, timeHash(t) * (v.noise.duration - 0.2));
  s.stop(t + decay + 0.05);
}

/** Bring a frequency into [lo, hi) by octaves. */
function fold(f: number, lo: number, hi: number) {
  let x = f;
  while (x < lo) x *= 2;
  while (x >= hi) x /= 2;
  return x;
}

type Stroke = (v: DrumCtx, t: number, g: number) => void;

const R = (v: DrumCtx) => fold(v.tonicHz, 220, 440); // mridangam right head
const T = (v: DrumCtx) => fold(v.tonicHz, 300, 600); // tabla dayan

const STROKES: Record<string, Stroke> = {
  // mridangam
  thom: (v, t, g) => { tone(v, t, 118, 76, 0.07, 0.38, 0.9 * g); noise(v, t, 'lowpass', 380, 0.7, 0.06, 0.35 * g); },
  gumki: (v, t, g) => tone(v, t, 78, 135, 0.22, 0.45, 0.85 * g),
  tha: (v, t, g) => { noise(v, t, 'bandpass', 1800, 1.2, 0.05, 0.55 * g); tone(v, t, R(v) * 2, R(v) * 2, 0, 0.045, 0.22 * g, 'triangle'); },
  ka: (v, t, g) => noise(v, t, 'bandpass', 1300, 1, 0.025, 0.28 * g),
  nam: (v, t, g) => { const r = R(v); tone(v, t, r, r, 0, 0.5, 0.42 * g); tone(v, t, r * 2, r * 2, 0, 0.32, 0.22 * g); tone(v, t, r * 3, r * 3, 0, 0.2, 0.1 * g); noise(v, t, 'highpass', 3200, 0.7, 0.012, 0.22 * g); },
  dhi: (v, t, g) => { const r = R(v); tone(v, t, r, r, 0, 0.24, 0.38 * g); tone(v, t, r * 2, r * 2, 0, 0.14, 0.16 * g); noise(v, t, 'highpass', 2500, 0.7, 0.01, 0.15 * g); },
  chapu: (v, t, g) => { const r = R(v); tone(v, t, r * 2, r * 2, 0, 0.36, 0.28 * g); tone(v, t, r * 4, r * 4, 0, 0.2, 0.12 * g); },
  dhin: (v, t, g) => { STROKES.thom(v, t, g * 0.85); STROKES.nam(v, t, g * 0.9); },
  // ghatam / kanjira
  gha: (v, t, g) => { tone(v, t, 540, 470, 0.03, 0.09, 0.4 * g); noise(v, t, 'bandpass', 2400, 2, 0.02, 0.2 * g); },
  gha_low: (v, t, g) => tone(v, t, 160, 92, 0.06, 0.16, 0.55 * g),
  kanjira: (v, t, g) => { tone(v, t, 230, 185, 0.05, 0.13, 0.45 * g); noise(v, t, 'highpass', 7000, 0.7, 0.16, 0.18 * g); },
  // tabla
  na: (v, t, g) => { const r = T(v); tone(v, t, r, r, 0, 0.38, 0.36 * g); tone(v, t, r * 2, r * 2, 0, 0.22, 0.16 * g); tone(v, t, r * 3, r * 3, 0, 0.12, 0.08 * g); noise(v, t, 'highpass', 4000, 0.7, 0.01, 0.2 * g); },
  tin: (v, t, g) => { const r = T(v); tone(v, t, r, r, 0, 0.13, 0.32 * g); noise(v, t, 'highpass', 4200, 0.8, 0.02, 0.14 * g); },
  tun: (v, t, g) => { const r = T(v) / 1.5; tone(v, t, r, r, 0, 0.6, 0.35 * g); },
  ge: (v, t, g) => tone(v, t, 82, 98, 0.15, 0.5, 0.85 * g),
  ge_bend: (v, t, g) => tone(v, t, 78, 150, 0.3, 0.55, 0.8 * g),
  ke: (v, t, g) => { noise(v, t, 'lowpass', 700, 0.8, 0.045, 0.45 * g); tone(v, t, 120, 100, 0.02, 0.05, 0.4 * g); },
  dha: (v, t, g) => { STROKES.ge(v, t, g * 0.9); STROKES.na(v, t, g); },
  dhinT: (v, t, g) => { STROKES.ge(v, t, g * 0.85); STROKES.tin(v, t, g); },
  // thavil / parai (kuthu)
  thavil_bass: (v, t, g) => { tone(v, t, 82, 52, 0.08, 0.32, 1.0 * g); noise(v, t, 'lowpass', 260, 0.8, 0.07, 0.5 * g); },
  thavil_stick: (v, t, g) => { noise(v, t, 'highpass', 2200, 0.8, 0.05, 0.4 * g); tone(v, t, 920, 860, 0.03, 0.05, 0.25 * g); },
  parai: (v, t, g) => { tone(v, t, 370, 320, 0.05, 0.12, 0.55 * g); noise(v, t, 'bandpass', 1300, 2, 0.07, 0.65 * g); },
  parai_low: (v, t, g) => tone(v, t, 190, 150, 0.08, 0.18, 0.7 * g),
  // kit
  kick: (v, t, g) => { tone(v, t, 155, 44, 0.11, 0.42, 1.0 * g); noise(v, t, 'highpass', 2500, 0.7, 0.008, 0.25 * g); },
  snare: (v, t, g) => { noise(v, t, 'highpass', 1200, 0.7, 0.18, 0.55 * g); tone(v, t, 200, 175, 0.05, 0.1, 0.4 * g, 'triangle'); },
  clap: (v, t, g) => { for (const d of [0, 0.011, 0.023]) noise(v, t + d, 'bandpass', 1500, 1.2, 0.02, 0.5 * g); noise(v, t + 0.03, 'bandpass', 1400, 1, 0.16, 0.35 * g); },
  hat: (v, t, g) => noise(v, t, 'highpass', 7800, 0.7, 0.045, 0.3 * g),
  ohat: (v, t, g) => noise(v, t, 'highpass', 7200, 0.7, 0.28, 0.25 * g),
  shaker: (v, t, g) => noise(v, t, 'bandpass', 7200, 1.2, 0.07, 0.22 * g),
  rim: (v, t, g) => { tone(v, t, 1700, 1600, 0.01, 0.035, 0.25 * g, 'square'); noise(v, t, 'bandpass', 3000, 2, 0.02, 0.2 * g); },
  tom: (v, t, g) => tone(v, t, 165, 105, 0.12, 0.28, 0.65 * g),
  tom_hi: (v, t, g) => tone(v, t, 230, 160, 0.1, 0.22, 0.6 * g),
  crash: (v, t, g) => { noise(v, t, 'highpass', 5200, 0.6, 1.6, 0.3 * g); noise(v, t, 'bandpass', 3300, 0.8, 0.9, 0.15 * g); },
  crackle: (v, t, g) => noise(v, t, 'highpass', 3500, 0.7, 0.004, 0.18 * g),
  // modern: 808, snap, cinematic drums
  sub808: (v, t, g) => { const f = fold(v.tonicHz, 40, 80); tone(v, t, f * 2.2, f, 0.06, 1.1, 0.95 * g); tone(v, t, f * 2, f * 2, 0, 0.05, 0.25 * g, 'triangle'); },
  snap: (v, t, g) => { noise(v, t, 'bandpass', 2600, 2.5, 0.03, 0.5 * g); noise(v, t + 0.004, 'highpass', 5000, 0.8, 0.02, 0.25 * g); },
  boom: (v, t, g) => { tone(v, t, 95, 42, 0.25, 1.4, 1.0 * g); noise(v, t, 'lowpass', 200, 0.7, 0.25, 0.55 * g); },
  taiko: (v, t, g) => { tone(v, t, 140, 70, 0.12, 0.7, 0.85 * g); noise(v, t, 'bandpass', 600, 0.9, 0.08, 0.35 * g); },
  // Tamil 2020s: tambourine, riser into a drop, drop impact
  tamb: (v, t, g) => { noise(v, t, 'bandpass', 6800, 1.4, 0.11, 0.3 * g); for (const f of [5100, 6900, 8300]) tone(v, t, f, f, 0, 0.09, 0.025 * g); },
  riser: (v, t, g) => {
    const { ctx } = v;
    const dur = 1.7;
    const s = ctx.createBufferSource(); s.buffer = v.noise; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.6;
    f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(9000, t + dur);
    const gg = ctx.createGain();
    gg.gain.setValueAtTime(0.0001, t); gg.gain.exponentialRampToValueAtTime(0.32 * g, t + dur * 0.95); gg.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(f); f.connect(gg); gg.connect(v.out);
    s.start(t, timeHash(t) * Math.max(0, v.noise.duration - 0.2)); s.stop(t + dur + 0.05);
  },
  impact: (v, t, g) => { tone(v, t, 110, 38, 0.3, 1.6, 1.0 * g); noise(v, t, 'lowpass', 900, 0.7, 0.5, 0.5 * g); noise(v, t, 'highpass', 4800, 0.6, 1.4, 0.22 * g); },
  // bhajan / temple
  manjira: (v, t, g) => { for (const [f, d] of [[2950, 0.9], [4180, 0.7], [5320, 0.55], [6930, 0.4]]) tone(v, t, f, f, 0, d, 0.05 * g); noise(v, t, 'highpass', 6500, 0.7, 0.03, 0.12 * g); },
  manjira_closed: (v, t, g) => { for (const f of [2950, 4180, 5320]) tone(v, t, f, f, 0, 0.12, 0.045 * g); },
  bell: (v, t, g) => { const b = fold(v.tonicHz * 2, 500, 1000); [[1, 3.2, 0.22], [2.0, 2.4, 0.11], [2.76, 1.8, 0.09], [3.9, 1.2, 0.05], [5.4, 0.8, 0.03]].forEach(([r, d, a]) => tone(v, t, b * r, b * r, 0, d, a * g)); },
};

export function playStroke(v: DrumCtx, name: string, t: number, vel: number): void {
  const fn = STROKES[name];
  if (fn) fn(v, t, vel);
}

export const STROKE_NAMES = Object.keys(STROKES);
