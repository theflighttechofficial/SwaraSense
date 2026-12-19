// Synthesised instruments (no samples, so the apps work fully offline).
// Each voice takes a start time, duration, base frequency and an optional gamaka pitch curve in cents.
import { CURVE_RATE } from '../generate/gamaka';
import { timeHash } from './seeded';

export interface VoiceCtx {
  ctx: BaseAudioContext;
  out: AudioNode;
  noise: AudioBuffer;
}

export interface PlayArgs {
  t: number;
  dur: number;
  freq: number;
  vel: number;
  curve: Float32Array | null; // cents, sampled at CURVE_RATE
}

export interface InstrumentDef {
  id: string;
  name: string;
  roles: ('lead' | 'counter' | 'pad' | 'bass' | 'arp')[];
  octave: number; // semitone shift applied when this instrument plays a part
  gm: number; // General MIDI program (0-based)
  play: (v: VoiceCtx, a: PlayArgs) => void;
}

const waveCache = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();
function wave(ctx: BaseAudioContext, key: string, harmonics: number[]): PeriodicWave {
  let m = waveCache.get(ctx);
  if (!m) { m = new Map(); waveCache.set(ctx, m); }
  let w = m.get(key);
  if (!w) {
    const real = new Float32Array(harmonics.length + 1);
    const imag = new Float32Array(harmonics.length + 1);
    harmonics.forEach((a, i) => (imag[i + 1] = a));
    w = ctx.createPeriodicWave(real, imag);
    m.set(key, w);
  }
  return w;
}

const shaperCache = new WeakMap<BaseAudioContext, Map<number, Float32Array>>();
function shaperCurve(ctx: BaseAudioContext, drive: number): Float32Array {
  let m = shaperCache.get(ctx);
  if (!m) { m = new Map(); shaperCache.set(ctx, m); }
  let c = m.get(drive);
  if (!c) {
    c = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      c[i] = Math.tanh(x * drive) / Math.tanh(drive);
    }
    m.set(drive, c);
  }
  return c;
}

const vscale = (v: number) => 0.3 + 0.7 * v;

/** Oscillator following the base frequency plus the gamaka curve. */
function osc(v: VoiceCtx, a: PlayArgs, type: OscillatorType | PeriodicWave, ratio = 1, detuneCents = 0, tail = 0.5): OscillatorNode {
  const { ctx } = v;
  const o = ctx.createOscillator();
  if (typeof type === 'string') o.type = type as OscillatorType;
  else o.setPeriodicWave(type);
  const f = a.freq * ratio;
  o.detune.value = detuneCents;
  if (a.curve && a.curve.length >= 2) {
    const hz = new Float32Array(a.curve.length);
    for (let i = 0; i < hz.length; i++) hz[i] = f * Math.pow(2, a.curve[i] / 1200);
    o.frequency.setValueAtTime(hz[0], a.t);
    const curveDur = (a.curve.length - 1) / CURVE_RATE;
    try {
      o.frequency.setValueCurveAtTime(hz, a.t, Math.max(0.01, curveDur));
    } catch {
      o.frequency.setValueAtTime(f, a.t);
    }
  } else {
    o.frequency.setValueAtTime(f, a.t);
  }
  o.start(a.t);
  o.stop(a.t + a.dur + tail);
  return o;
}

function vibrato(v: VoiceCtx, a: PlayArgs, targets: OscillatorNode[], rate: number, cents: number, delay: number) {
  if (a.dur < delay + 0.1) return;
  const { ctx } = v;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = rate;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, a.t);
  g.gain.linearRampToValueAtTime(0, a.t + delay);
  g.gain.linearRampToValueAtTime(cents, a.t + delay + 0.35);
  lfo.connect(g);
  for (const o of targets) g.connect(o.detune);
  lfo.start(a.t);
  lfo.stop(a.t + a.dur + 0.3);
}

/** Sustained envelope (attack, hold at sustain, release). */
function sustainEnv(v: VoiceCtx, a: PlayArgs, peak: number, attack: number, release: number, sustain = 0.85): GainNode {
  const { ctx } = v;
  const g = ctx.createGain();
  const p = peak * vscale(a.vel);
  const att = Math.min(attack, a.dur * 0.6);
  g.gain.setValueAtTime(0, a.t);
  g.gain.linearRampToValueAtTime(p, a.t + att);
  g.gain.linearRampToValueAtTime(p * sustain, a.t + att + Math.min(0.2, a.dur * 0.3));
  g.gain.setValueAtTime(p * sustain, a.t + a.dur);
  g.gain.setTargetAtTime(0, a.t + a.dur, release / 3);
  return g;
}

/** Plucked / struck envelope (fast attack, exponential decay). */
function pluckEnv(v: VoiceCtx, a: PlayArgs, peak: number, decay: number, release = 0.08): GainNode {
  const { ctx } = v;
  const g = ctx.createGain();
  const p = peak * vscale(a.vel);
  g.gain.setValueAtTime(0, a.t);
  g.gain.linearRampToValueAtTime(p, a.t + 0.004);
  g.gain.setTargetAtTime(0, a.t + 0.004, decay);
  g.gain.setTargetAtTime(0, a.t + a.dur, release / 3);
  return g;
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.7, gain = 0): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = Math.min(freq, 18000);
  f.Q.value = q;
  f.gain.value = gain;
  return f;
}

function noiseSrc(v: VoiceCtx, t: number, dur: number): AudioBufferSourceNode {
  const s = v.ctx.createBufferSource();
  s.buffer = v.noise;
  s.loop = true;
  s.start(t, timeHash(t) * (v.noise.duration - 0.1));
  s.stop(t + dur);
  return s;
}

function chain(...nodes: AudioNode[]) {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
}

// ------------------------------------------------------------------ instruments

const flute: InstrumentDef = {
  id: 'flute', name: 'Bansuri flute', roles: ['lead', 'counter'], octave: 12, gm: 73,
  play(v, a) {
    const { ctx } = v;
    const env = sustainEnv(v, a, 0.3, 0.07, 0.14, 0.88);
    const lp = filter(ctx, 'lowpass', Math.min(8000, a.freq * 7), 0.5);
    const o1 = osc(v, a, 'sine');
    const o2 = osc(v, a, 'triangle');
    const o3 = osc(v, a, 'sine', 2);
    const g2 = ctx.createGain(); g2.gain.value = 0.2;
    const g3 = ctx.createGain(); g3.gain.value = 0.07;
    o1.connect(lp); chain(o2, g2, lp); chain(o3, g3, lp);
    // breath
    const n = noiseSrc(v, a.t, a.dur + 0.3);
    const bp = filter(ctx, 'bandpass', Math.min(6000, a.freq * 2.2), 1.2);
    const bg = ctx.createGain();
    const b = 0.09 * vscale(a.vel);
    bg.gain.setValueAtTime(0, a.t);
    bg.gain.linearRampToValueAtTime(b, a.t + 0.03);
    bg.gain.linearRampToValueAtTime(b * 0.25, a.t + 0.12);
    bg.gain.setTargetAtTime(0, a.t + a.dur, 0.05);
    chain(n, bp, bg, lp);
    vibrato(v, a, [o1, o2, o3], 5.2, 13, 0.28);
    chain(lp, env, v.out);
  },
};

const veena: InstrumentDef = {
  id: 'veena', name: 'Veena', roles: ['lead', 'counter', 'arp'], octave: 0, gm: 107,
  play(v, a) {
    const { ctx } = v;
    const env = pluckEnv(v, a, 0.42, 0.85, 0.15);
    const o1 = osc(v, a, 'sawtooth', 1, 0, 1.2);
    const o2 = osc(v, a, 'square', 1, 3, 1.2);
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    const lp = filter(ctx, 'lowpass', a.freq * 7, 1.6);
    lp.frequency.setValueAtTime(Math.min(12000, a.freq * 9), a.t);
    lp.frequency.setTargetAtTime(Math.max(300, a.freq * 2.2), a.t + 0.01, 0.35);
    const sh = ctx.createWaveShaper(); sh.curve = shaperCurve(ctx, 1.8) as Float32Array<ArrayBuffer>;
    const body = filter(ctx, 'peaking', 420, 1.2, 4);
    o1.connect(lp); chain(o2, g2, lp);
    chain(lp, sh, body, env, v.out);
    // pluck click
    const n = noiseSrc(v, a.t, 0.03);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.12 * vscale(a.vel), a.t);
    ng.gain.exponentialRampToValueAtTime(0.0001, a.t + 0.025);
    chain(n, filter(ctx, 'highpass', 2500), ng, v.out);
  },
};

const violin: InstrumentDef = {
  id: 'violin', name: 'Violin', roles: ['lead', 'counter'], octave: 0, gm: 40,
  play(v, a) {
    const { ctx } = v;
    const env = sustainEnv(v, a, 0.2, 0.08, 0.18, 0.9);
    const o1 = osc(v, a, 'sawtooth', 1, -6);
    const o2 = osc(v, a, 'sawtooth', 1, 6);
    const hp = filter(ctx, 'highpass', 180);
    const pk = filter(ctx, 'peaking', 1100, 1.1, 5);
    const pk2 = filter(ctx, 'peaking', 2800, 1.4, 3);
    const lp = filter(ctx, 'lowpass', 4300, 0.6);
    o1.connect(hp); o2.connect(hp);
    chain(hp, pk, pk2, lp, env, v.out);
    vibrato(v, a, [o1, o2], 5.6, 16, 0.18);
  },
};

const strings: InstrumentDef = {
  id: 'strings', name: 'String section', roles: ['counter', 'pad'], octave: 0, gm: 48,
  play(v, a) {
    const { ctx } = v;
    const env = sustainEnv(v, a, 0.075, Math.min(0.35, 0.1 + a.dur * 0.15), 0.4, 0.95);
    const lp = filter(ctx, 'lowpass', 3200, 0.5);
    const hp = filter(ctx, 'highpass', 150);
    const os = [-11, -4, 4, 11].map((d) => osc(v, a, 'sawtooth', 1, d, 0.8));
    for (const o of os) o.connect(hp);
    chain(hp, lp, env, v.out);
    vibrato(v, a, os, 5.1, 7, 0.25);
  },
};

const nadaswaram: InstrumentDef = {
  id: 'nadaswaram', name: 'Nadaswaram', roles: ['lead', 'counter'], octave: 0, gm: 111,
  play(v, a) {
    const { ctx } = v;
    const w = wave(ctx, 'reed', [1, 0.55, 0.75, 0.35, 0.55, 0.25, 0.38, 0.18, 0.26, 0.12, 0.16, 0.08]);
    const scoop: PlayArgs = a.curve ? a : { ...a, curve: Float32Array.from({ length: Math.ceil(0.07 * CURVE_RATE) + 1 }, (_, i) => -45 * (1 - i / Math.ceil(0.07 * CURVE_RATE))) };
    const env = sustainEnv(v, a, 0.16, 0.035, 0.1, 0.95);
    const o = osc(v, scoop, w);
    const pk = filter(ctx, 'peaking', 1350, 1.3, 9);
    const pk2 = filter(ctx, 'peaking', 2900, 1.6, 5);
    const sh = ctx.createWaveShaper(); sh.curve = shaperCurve(ctx, 1.4) as Float32Array<ArrayBuffer>;
    const lp = filter(ctx, 'lowpass', 6500, 0.5);
    chain(o, pk, pk2, sh, lp, env, v.out);
    vibrato(v, a, [o], 6.1, 18, 0.2);
  },
};

const sitar: InstrumentDef = {
  id: 'sitar', name: 'Sitar', roles: ['lead', 'counter', 'arp'], octave: 0, gm: 104,
  play(v, a) {
    const { ctx } = v;
    const env = pluckEnv(v, a, 0.32, 1.0, 0.2);
    const o = osc(v, a, 'sawtooth', 1, 0, 1.4);
    const sh = ctx.createWaveShaper(); sh.curve = shaperCurve(ctx, 3) as Float32Array<ArrayBuffer>;
    const bp = filter(ctx, 'bandpass', a.freq * 4, 2.5);
    bp.frequency.setValueAtTime(Math.min(10000, a.freq * 6), a.t);
    bp.frequency.setTargetAtTime(Math.max(400, a.freq * 1.6), a.t, 0.45);
    const dry = filter(ctx, 'highpass', a.freq * 0.9);
    const dg = ctx.createGain(); dg.gain.value = 0.35;
    chain(o, sh);
    sh.connect(bp); chain(sh, dry, dg);
    bp.connect(env); dg.connect(env);
    env.connect(v.out);
    // sympathetic shimmer
    const s = osc(v, a, 'sine', 2, 4, 1.6);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0, a.t);
    sg.gain.linearRampToValueAtTime(0.03 * vscale(a.vel), a.t + 0.15);
    sg.gain.setTargetAtTime(0, a.t + 0.2, 0.8);
    chain(s, sg, v.out);
  },
};

function strike(v: VoiceCtx, a: PlayArgs, peak: number, decay: number) {
  const { ctx } = v;
  const env = pluckEnv(v, a, peak, decay, 0.25);
  const o1 = osc(v, a, 'sine', 1, 0, 1.0);
  const o2 = osc(v, a, 'sine', 1, 5, 1.0);
  const o3 = osc(v, a, 'sine', 2.002, 0, 0.6);
  const o4 = osc(v, a, 'sine', 3.01, 0, 0.4);
  const g3 = ctx.createGain(); g3.gain.value = 0.35;
  const g4 = ctx.createGain(); g4.gain.value = 0.12;
  o1.connect(env); o2.connect(env); chain(o3, g3, env); chain(o4, g4, env);
  env.connect(v.out);
}

const santoor: InstrumentDef = {
  id: 'santoor', name: 'Santoor', roles: ['lead', 'counter', 'arp'], octave: 12, gm: 15,
  play(v, a) {
    strike(v, { ...a, dur: Math.min(a.dur, 0.18) + 0.6 }, 0.17, 0.45);
    if (a.dur > 0.45) {
      // tremolo roll to sustain long notes, as santoor players do
      for (let t = 0.12, k = 0; t < a.dur - 0.05; t += 0.11, k++) {
        strike(v, { ...a, t: a.t + t, dur: 0.3, vel: a.vel * (0.55 + 0.1 * Math.sin(k)), curve: null }, 0.12, 0.25);
      }
    }
  },
};

const epiano: InstrumentDef = {
  id: 'epiano', name: 'Electric piano', roles: ['lead', 'counter', 'pad', 'arp'], octave: 0, gm: 4,
  play(v, a) {
    const { ctx } = v;
    const env = ctx.createGain();
    const p = 0.28 * vscale(a.vel);
    env.gain.setValueAtTime(0, a.t);
    env.gain.linearRampToValueAtTime(p, a.t + 0.004);
    env.gain.setTargetAtTime(p * 0.25, a.t + 0.004, 0.6);
    env.gain.setTargetAtTime(0, a.t + a.dur, 0.08);
    const car = osc(v, a, 'sine', 1, 0, 1);
    const mod = osc(v, a, 'sine', 1, 0, 1);
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(a.freq * 2.2, a.t);
    mg.gain.setTargetAtTime(a.freq * 0.25, a.t, 0.25);
    chain(mod, mg);
    mg.connect(car.frequency);
    const tine = osc(v, a, 'sine', 14, 0, 0.4);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.05 * vscale(a.vel), a.t);
    tg.gain.exponentialRampToValueAtTime(0.0001, a.t + 0.12);
    chain(tine, tg, v.out);
    chain(car, env, v.out);
  },
};

const harmonium: InstrumentDef = {
  id: 'harmonium', name: 'Harmonium', roles: ['lead', 'counter', 'pad'], octave: 0, gm: 20,
  play(v, a) {
    const { ctx } = v;
    const env = sustainEnv(v, a, 0.12, 0.05, 0.12, 0.95);
    const o1 = osc(v, a, 'sawtooth');
    const o2 = osc(v, a, 'square', 1, 0);
    const o3 = osc(v, a, 'sawtooth', 1, 5); // second reed, slightly sharp
    const g2 = ctx.createGain(); g2.gain.value = 0.55;
    const lp = filter(ctx, 'lowpass', 2600, 0.6);
    o1.connect(lp); chain(o2, g2, lp); o3.connect(lp);
    const trem = ctx.createGain(); trem.gain.value = 1;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.2;
    const lg = ctx.createGain(); lg.gain.value = 0.07;
    chain(lfo, lg); lg.connect(trem.gain);
    lfo.start(a.t); lfo.stop(a.t + a.dur + 0.3);
    chain(lp, trem, env, v.out);
  },
};

const synthLead: InstrumentDef = {
  id: 'synthLead', name: 'Synth lead', roles: ['lead', 'counter'], octave: 0, gm: 81,
  play(v, a) {
    const { ctx } = v;
    const env = sustainEnv(v, a, 0.11, 0.012, 0.12, 0.8);
    const o1 = osc(v, a, 'sawtooth', 1, -7);
    const o2 = osc(v, a, 'sawtooth', 1, 7);
    const o3 = osc(v, a, 'square', 0.5);
    const g3 = ctx.createGain(); g3.gain.value = 0.3;
    const lp = filter(ctx, 'lowpass', 2600, 3);
    lp.frequency.setValueAtTime(7000, a.t);
    lp.frequency.setTargetAtTime(2400, a.t, 0.12);
    o1.connect(lp); o2.connect(lp); chain(o3, g3, lp);
    chain(lp, env, v.out);
    vibrato(v, a, [o1, o2, o3], 5.5, 12, 0.3);
  },
};

const whistle: InstrumentDef = {
  id: 'whistle', name: 'Whistle', roles: ['lead', 'counter'], octave: 12, gm: 78,
  play(v, a) {
    const { ctx } = v;
    const env = sustainEnv(v, a, 0.22, 0.03, 0.08, 0.9);
    const o1 = osc(v, a, 'sine');
    const o2 = osc(v, a, 'sine', 2);
    const g2 = ctx.createGain(); g2.gain.value = 0.04;
    const n = noiseSrc(v, a.t, a.dur + 0.2);
    const bp = filter(ctx, 'bandpass', Math.min(9000, a.freq * 2), 6);
    const bg = ctx.createGain(); bg.gain.value = 0.05 * vscale(a.vel);
    o1.connect(env); chain(o2, g2, env); chain(n, bp, bg, env);
    env.connect(v.out);
    vibrato(v, a, [o1, o2], 5.8, 16, 0.18);
  },
};

const brass: InstrumentDef = {
  id: 'brass', name: 'Brass section', roles: ['lead', 'counter', 'pad'], octave: 0, gm: 61,
  play(v, a) {
    const { ctx } = v;
    const env = sustainEnv(v, a, 0.09, 0.05, 0.16, 0.85);
    const lp = filter(ctx, 'lowpass', 900, 1.2);
    lp.frequency.setValueAtTime(500, a.t);
    lp.frequency.linearRampToValueAtTime(Math.min(6000, a.freq * 9), a.t + Math.min(0.12, a.dur * 0.5));
    lp.frequency.setTargetAtTime(Math.min(3200, a.freq * 5), a.t + 0.15, 0.2);
    const os = [-9, 0, 9].map((d) => osc(v, a, 'sawtooth', 1, d));
    for (const o of os) o.connect(lp);
    const sh = ctx.createWaveShaper(); sh.curve = shaperCurve(ctx, 1.6) as Float32Array<ArrayBuffer>;
    chain(lp, sh, env, v.out);
    vibrato(v, a, os, 5, 8, 0.35);
  },
};

const synthPad: InstrumentDef = {
  id: 'synthPad', name: 'Synth pad', roles: ['pad'], octave: 0, gm: 89,
  play(v, a) {
    const { ctx } = v;
    const env = sustainEnv(v, a, 0.06, 0.5, 0.9, 1);
    const lp = filter(ctx, 'lowpass', 1700, 0.8);
    for (const d of [-12, 0, 12]) osc(v, a, 'sawtooth', 1, d, 1.2).connect(lp);
    const sub = osc(v, a, 'triangle', 0.5, 0, 1.2);
    const sg = ctx.createGain(); sg.gain.value = 0.6;
    chain(sub, sg, lp);
    chain(lp, env, v.out);
  },
};

const warmPad: InstrumentDef = {
  id: 'warmPad', name: 'Warm pad', roles: ['pad'], octave: 0, gm: 89,
  play(v, a) {
    const { ctx } = v;
    const env = sustainEnv(v, a, 0.11, 0.4, 0.8, 1);
    const lp = filter(ctx, 'lowpass', 1100, 0.6);
    osc(v, a, 'triangle', 1, -5, 1).connect(lp);
    osc(v, a, 'triangle', 1, 5, 1).connect(lp);
    const s = osc(v, a, 'sine', 2, 0, 1);
    const sg = ctx.createGain(); sg.gain.value = 0.25;
    chain(s, sg, lp);
    chain(lp, env, v.out);
  },
};

function formantVoice(v: VoiceCtx, a: PlayArgs, peak: number, attack: number, release: number, detunes: number[], vib: [number, number, number]) {
  const { ctx } = v;
  const env = sustainEnv(v, a, peak, attack, release, 0.95);
  const src = ctx.createGain();
  const os = detunes.map((d) => osc(v, a, 'sawtooth', 1, d, release + 0.3));
  for (const o of os) o.connect(src);
  const sum = ctx.createGain();
  for (const [f, q, gg] of [[730, 6, 1], [1090, 8, 0.5], [2440, 10, 0.28]] as [number, number, number][]) {
    const bp = filter(ctx, 'bandpass', f, q);
    const g = ctx.createGain(); g.gain.value = gg;
    chain(src, bp, g, sum);
  }
  chain(sum, env, v.out);
  vibrato(v, a, os, vib[0], vib[1], vib[2]);
}

const choir: InstrumentDef = {
  id: 'choir', name: 'Choir "aah"', roles: ['pad', 'counter'], octave: 0, gm: 52,
  play(v, a) { formantVoice(v, a, 0.32, 0.35, 0.6, [-8, 0, 8], [4.8, 9, 0.3]); },
};

const voice: InstrumentDef = {
  id: 'voice', name: 'Vocal "aa"', roles: ['lead', 'counter'], octave: 0, gm: 53,
  play(v, a) { formantVoice(v, a, 0.5, 0.06, 0.15, [0], [5.5, 20, 0.3]); },
};

const guitar: InstrumentDef = {
  id: 'guitar', name: 'Nylon guitar', roles: ['arp', 'lead', 'counter'], octave: 0, gm: 24,
  play(v, a) {
    const { ctx } = v;
    const env = pluckEnv(v, a, 0.3, 0.7, 0.1);
    const o1 = osc(v, a, 'triangle', 1, 0, 1);
    const o2 = osc(v, a, 'sawtooth', 1, 0, 1);
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    const lp = filter(ctx, 'lowpass', 3500, 1);
    lp.frequency.setValueAtTime(Math.min(9000, a.freq * 10), a.t);
    lp.frequency.setTargetAtTime(Math.max(500, a.freq * 2.5), a.t, 0.25);
    o1.connect(lp); chain(o2, g2, lp);
    chain(lp, env, v.out);
  },
};

const harp: InstrumentDef = {
  id: 'harp', name: 'Harp', roles: ['arp', 'counter'], octave: 0, gm: 46,
  play(v, a) {
    const { ctx } = v;
    const env = pluckEnv(v, a, 0.28, 1.1, 0.4);
    osc(v, a, 'sine', 1, 0, 1.5).connect(env);
    const o2 = osc(v, a, 'triangle', 2, 0, 1);
    const g2 = ctx.createGain(); g2.gain.value = 0.18;
    chain(o2, g2, env);
    env.connect(v.out);
  },
};

const pluck: InstrumentDef = {
  id: 'pluck', name: 'Synth pluck', roles: ['arp', 'counter'], octave: 0, gm: 45,
  play(v, a) {
    const { ctx } = v;
    const env = pluckEnv(v, a, 0.2, 0.25, 0.05);
    const o = osc(v, a, 'sawtooth', 1, 0, 0.6);
    const lp = filter(ctx, 'lowpass', 400, 6);
    lp.frequency.setValueAtTime(6000, a.t);
    lp.frequency.setTargetAtTime(400, a.t, 0.06);
    chain(o, lp, env, v.out);
  },
};

const bass: InstrumentDef = {
  id: 'bass', name: 'Finger bass', roles: ['bass'], octave: 0, gm: 33,
  play(v, a) {
    const { ctx } = v;
    const env = ctx.createGain();
    const p = 0.5 * vscale(a.vel);
    env.gain.setValueAtTime(0, a.t);
    env.gain.linearRampToValueAtTime(p, a.t + 0.008);
    env.gain.setTargetAtTime(p * 0.65, a.t + 0.01, 0.15);
    env.gain.setTargetAtTime(0, a.t + a.dur, 0.03);
    const lp = filter(ctx, 'lowpass', 750, 0.8);
    osc(v, a, 'sine', 1, 0, 0.3).connect(lp);
    const o2 = osc(v, a, 'triangle', 1, 0, 0.3);
    const g2 = ctx.createGain(); g2.gain.value = 0.45;
    chain(o2, g2, lp);
    const o3 = osc(v, a, 'sawtooth', 1, 0, 0.3);
    const g3 = ctx.createGain(); g3.gain.value = 0.12;
    chain(o3, g3, lp);
    chain(lp, env, v.out);
  },
};

const synthBass: InstrumentDef = {
  id: 'synthBass', name: 'Synth bass', roles: ['bass'], octave: 0, gm: 38,
  play(v, a) {
    const { ctx } = v;
    const env = ctx.createGain();
    const p = 0.26 * vscale(a.vel);
    env.gain.setValueAtTime(0, a.t);
    env.gain.linearRampToValueAtTime(p, a.t + 0.005);
    env.gain.setTargetAtTime(p * 0.7, a.t + 0.01, 0.2);
    env.gain.setTargetAtTime(0, a.t + a.dur, 0.025);
    const lp = filter(ctx, 'lowpass', 300, 4);
    lp.frequency.setValueAtTime(1800, a.t);
    lp.frequency.setTargetAtTime(320, a.t, 0.08);
    osc(v, a, 'sawtooth', 1, 0, 0.3).connect(lp);
    const sq = osc(v, a, 'square', 0.5, 0, 0.3);
    const g = ctx.createGain(); g.gain.value = 0.5;
    chain(sq, g, lp);
    chain(lp, env, v.out);
  },
};

export const INSTRUMENTS: Record<string, InstrumentDef> = Object.fromEntries(
  [flute, veena, violin, strings, nadaswaram, sitar, santoor, epiano, harmonium, synthLead, whistle, brass, synthPad, warmPad, choir, voice, guitar, harp, pluck, bass, synthBass].map((i) => [i.id, i]),
);

export function instrumentsFor(role: 'lead' | 'counter' | 'pad' | 'bass' | 'arp'): InstrumentDef[] {
  return Object.values(INSTRUMENTS).filter((i) => i.roles.includes(role));
}

export function getInstrument(id: string): InstrumentDef {
  return INSTRUMENTS[id] ?? flute;
}
