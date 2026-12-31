// Real-time instrument voices built from Web Audio nodes: the subtractive / virtual-analogue / wavetable / FM synthesiser,
// the drawbar and pipe organ, bowed strings and wind / reed / brass / vocal instruments. These sustain for as long as a
// note is held, so they are synthesised live rather than rendered to buffers.
import { CURVE_RATE } from '../../generate/gamaka';
import type { ParamValue } from '../model';
import type { SingReq } from './phones';

export type Params = Record<string, ParamValue>;

export interface NoteReq {
  time: number;
  dur: number;
  midi: number;
  vel: number;
  /** gamaka curve in cents at CURVE_RATE, or null */
  curve: Float32Array | null;
  art?: string;
  /** previous pitch for mono glide / legato (null when the note starts fresh) */
  glideFrom?: number | null;
  /** tempo at the note (for tempo-synced LFOs) */
  bpm: number;
  /** 3.0 (Phase 16): what the guide voice sings on the note, and how it joins its neighbours */
  sing?: SingReq;
}

export interface Voice {
  start: number;
  end: number;
  midi: number;
  stop(at: number, fast?: boolean): void;
}

/** What a voice needs from its track host. */
export interface VoiceHost {
  ctx: BaseAudioContext;
  out: AudioNode;
  noise: AudioBuffer;
  /** pitch bend in cents, mod wheel 0..1, aftertouch 0..1 */
  bend: AudioNode;
  mod: AudioNode;
  at: AudioNode;
  /** live macro offsets: cut (octaves), res (Q), wt (position), fm (index scale) */
  macros: Record<string, AudioNode>;
}

export const num = (P: Params, k: string, d: number): number => {
  const v = P[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
};
export const str = (P: Params, k: string, d: string): string => {
  const v = P[k];
  return typeof v === 'string' ? v : d;
};
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Velocity response: linear, soft (more sensitive), hard (less sensitive) or fixed. */
export function velCurve(v: number, curve: string): number {
  const x = Math.max(0, Math.min(1, v));
  switch (curve) {
    case 'soft': return Math.pow(x, 0.6);
    case 'hard': return Math.pow(x, 1.7);
    case 'fixed': return 0.8;
    default: return x;
  }
}

// ------------------------------------------------------------------------------------------------ waves

const HARM = 48;
type Recipe = (h: number) => number;
const RECIPES: Record<string, Recipe> = {
  saw: (h) => 1 / h,
  square: (h) => (h % 2 ? 1 / h : 0),
  triangle: (h) => (h % 2 ? (((h - 1) / 2) % 2 ? -1 : 1) / (h * h) : 0),
  pulse25: (h) => (2 / (Math.PI * h)) * Math.sin(Math.PI * h * 0.25) * Math.PI / 2,
  pulse12: (h) => (2 / (Math.PI * h)) * Math.sin(Math.PI * h * 0.125) * Math.PI / 2,
  // wavetable frames (pairs are morphed by the "wt" position)
  vocalA: (h) => formant(h, 220, [[700, 110], [1220, 120], [2600, 160]]),
  vocalB: (h) => formant(h, 220, [[300, 60], [2300, 200], [3000, 250]]),
  vocalO: (h) => formant(h, 220, [[400, 70], [800, 90], [2600, 160]]),
  glassA: (h) => (h === 1 ? 1 : h === 2 ? 0.5 : h === 3 ? 0.3 : 0.02 / h),
  glassB: (h) => ([1, 3, 7, 11, 17].includes(h) ? 1 / Math.sqrt(h) : 0),
  growlA: (h) => Math.exp(-Math.pow((h - 3) / 2, 2)) + 0.05 / h,
  growlB: (h) => Math.exp(-Math.pow((h - 10) / 3, 2)) + 0.05 / h,
  digitalA: (h) => (h % 4 === 1 ? 1 / Math.sqrt(h) : 0),
  digitalB: (h) => 0.6 / Math.pow(h, 0.3),
  pianoish: (h) => Math.abs(Math.sin(Math.PI * h * 0.12)) / Math.pow(h, 1.1),
  hollow: (h) => (h % 2 ? 1 / h : 0.15 / h),
  bowed: (h) => (1 / h) * (h % 2 ? 1 : 0.8),
};

function formant(h: number, base: number, peaks: [number, number][]): number {
  const f = h * base;
  let a = 0;
  for (const [c, bw] of peaks) a += Math.exp(-Math.pow((f - c) / bw, 2));
  return (a + 0.02) / Math.sqrt(h);
}

/** Wavetable pairs for the "wt:" oscillator types. */
export const WAVETABLES: Record<string, [string, string]> = {
  basic: ['saw', 'square'],
  pwm: ['square', 'pulse12'],
  vocal: ['vocalA', 'vocalB'],
  choir: ['vocalO', 'vocalA'],
  glass: ['glassA', 'glassB'],
  growl: ['growlA', 'growlB'],
  digital: ['digitalA', 'digitalB'],
};

const waveCache = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();

export function periodic(ctx: BaseAudioContext, key: string, amps?: number[]): PeriodicWave {
  let m = waveCache.get(ctx);
  if (!m) { m = new Map(); waveCache.set(ctx, m); }
  let w = m.get(key);
  if (!w) {
    const n = amps ? amps.length : HARM;
    const real = new Float32Array(n + 1);
    const imag = new Float32Array(n + 1);
    const rec = RECIPES[key] ?? RECIPES.saw;
    for (let h = 1; h <= n; h++) imag[h] = amps ? amps[h - 1] : rec(h);
    w = ctx.createPeriodicWave(real, imag);
    m.set(key, w);
  }
  return w;
}

function setWave(o: OscillatorNode, ctx: BaseAudioContext, wave: string): void {
  if (wave === 'sine') o.type = 'sine';
  else if (wave === 'triangle') o.type = 'triangle';
  else if (wave === 'saw') o.type = 'sawtooth';
  else if (wave === 'square') o.type = 'square';
  else o.setPeriodicWave(periodic(ctx, wave));
}

/** Frequency with the gamaka curve (cents) applied from `t`; `glideRatio` starts from another pitch and glides in. */
function pitchCurve(param: AudioParam, f: number, t: number, curve: Float32Array | null, glideRatio: number | null, glide: number): void {
  if (glideRatio != null && glide > 0.001) {
    param.setValueAtTime(f * glideRatio, t);
    param.exponentialRampToValueAtTime(f, t + glide);
    return;
  }
  if (curve && curve.length >= 2) {
    const v = new Float32Array(curve.length);
    for (let i = 0; i < v.length; i++) v[i] = f * Math.pow(2, curve[i] / 1200);
    param.setValueAtTime(v[0], t);
    try { param.setValueCurveAtTime(v, t, Math.max(0.01, (curve.length - 1) / CURVE_RATE)); } catch { param.setValueAtTime(f, t); }
    return;
  }
  param.setValueAtTime(f, t);
}

/** ADSR on a gain param; returns the time the release has died away. */
function adsr(g: AudioParam, t: number, dur: number, peak: number, a: number, d: number, s: number, r: number): number {
  const att = Math.max(0.0015, Math.min(a, dur + r));
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(peak, t + att);
  if (att < dur) g.setTargetAtTime(peak * s, t + att, Math.max(0.005, d / 3));
  const off = t + Math.max(dur, 0.005);
  g.cancelAndHoldAtTime ? g.cancelAndHoldAtTime(off) : g.setValueAtTime(peak * s, off);
  g.setTargetAtTime(0, off, Math.max(0.005, r / 4));
  return off + Math.max(0.02, r * 1.6);
}

const ratioOf = (n: NoteReq) => (n.glideFrom != null ? Math.pow(2, (n.glideFrom - n.midi) / 12) : null);

export function killVoice(nodes: { gain: GainNode; sources: (AudioScheduledSourceNode)[] }, at: number, fast: boolean, release: number): void {
  const g = nodes.gain.gain;
  try {
    if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(at);
    else { g.cancelScheduledValues(at); g.setValueAtTime(g.value, at); }
    g.setTargetAtTime(0, at, fast ? 0.006 : Math.max(0.006, release / 4));
    const stopAt = at + (fast ? 0.06 : release * 1.6 + 0.05);
    for (const s of nodes.sources) { try { s.stop(stopAt); } catch { /* already stopped */ } }
  } catch { /* context gone */ }
}

function lfoNode(ctx: BaseAudioContext, P: Params, k: string, t: number, end: number, bpm: number): OscillatorNode {
  const o = ctx.createOscillator();
  const w = str(P, `${k}.wave`, 'sine');
  o.type = w === 'square' ? 'square' : w === 'saw' ? 'sawtooth' : w === 'triangle' ? 'triangle' : 'sine';
  const sync = num(P, `${k}.sync`, 0);
  o.frequency.value = sync > 0 ? (bpm / 60) / sync : num(P, `${k}.rate`, 5);
  o.start(t);
  o.stop(end + 0.1);
  return o;
}

/** Steps the step sequencer can hold. */
export const SEQ_STEPS = 8;
const seqBuffers = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

/**
 * Step-sequencer modulation source: `seq.steps` values (seq.1 .. seq.8, -1..1), each held for `seq.rate` beats at the
 * song tempo and looping, restarted with every note (key sync). `seq.glide` smooths the jumps between steps.
 */
function seqNode(ctx: BaseAudioContext, P: Params, t: number, end: number, bpm: number): { node: AudioNode; src: AudioBufferSourceNode } {
  const steps = Math.max(1, Math.min(SEQ_STEPS, Math.round(num(P, 'seq.steps', SEQ_STEPS))));
  const stepSec = (Math.max(1 / 16, num(P, 'seq.rate', 0.25)) * 60) / Math.max(20, bpm);
  const len = Math.max(1, Math.round(stepSec * ctx.sampleRate));
  const vals = Array.from({ length: steps }, (_, i) => Math.max(-1, Math.min(1, num(P, `seq.${i + 1}`, 0))));
  const key = `${len}|${vals.join(',')}`;
  let cache = seqBuffers.get(ctx);
  if (!cache) { cache = new Map(); seqBuffers.set(ctx, cache); }
  let buf = cache.get(key);
  if (!buf) {
    buf = ctx.createBuffer(1, len * steps, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < steps; i++) d.fill(vals[i], i * len, (i + 1) * len);
    if (cache.size > 32) cache.clear();
    cache.set(key, buf);
  }
  const src = ctx.createBufferSource();
  src.buffer = buf; src.loop = true;
  src.start(t); src.stop(end + 0.05);
  const glide = num(P, 'seq.glide', 0);
  if (glide <= 0) return { node: src, src };
  // a gentle lowpass on the step signal: the time constant is up to half a step
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.Q.value = 0.5;
  lp.frequency.value = 1 / (2 * Math.PI * glide * 0.5 * stepSec);
  src.connect(lp);
  return { node: lp, src };
}

// ------------------------------------------------------------------------------------------------ synthesiser

/**
 * Subtractive / virtual analogue / wavetable / FM voice.
 * Params: osc1/osc2 {wave, oct, semi, fine, level, uni, det, spread}, sub.level, noise.level, noise.color, wt.pos,
 * fm.ratio, fm.index, fm.decay, filter {type, cutoff, res, key, env, vel}, env1/env2 {a, d, s, r}, lfo1/lfo2 {wave, rate, sync},
 * lfo1.modwheel, m1..m4 {src, dst, amt}, seq {steps, rate, glide, 1..8}, glide, mono, drive, level, velcurve.
 */
export function synthVoice(h: VoiceHost, P: Params, n: NoteReq): Voice {
  const { ctx } = h;
  const t = n.time, dur = Math.max(0.01, n.dur);
  const vel = velCurve(n.vel, str(P, 'velcurve', 'linear'));
  const f = hz(n.midi);
  const a1 = num(P, 'env1.a', 0.005), d1 = num(P, 'env1.d', 0.3), s1 = num(P, 'env1.s', 0.7), r1 = num(P, 'env1.r', 0.25);
  const ampVel = num(P, 'amp.vel', 0.6);
  const peak = num(P, 'level', 0.25) * ((1 - ampVel) + ampVel * vel);
  const vca = ctx.createGain();
  const end = adsr(vca.gain, t, dur, peak, a1, d1, s1, r1);
  const sources: AudioScheduledSourceNode[] = [];
  const mix = ctx.createGain();
  const glide = num(P, 'glide', 0);
  const detuneTargets: AudioParam[] = [];
  const freqTargets: AudioParam[] = [];
  // FM modulator (shared by the carriers that use it)
  const fmIndex = num(P, 'fm.index', 0);
  let fmGain: GainNode | null = null;
  if (fmIndex > 0) {
    const mo = ctx.createOscillator();
    mo.frequency.value = f * num(P, 'fm.ratio', 1);
    fmGain = ctx.createGain();
    const dev = fmIndex * f * num(P, 'fm.ratio', 1) * (0.5 + 0.5 * vel);
    const fmDecay = num(P, 'fm.decay', 0);
    fmGain.gain.setValueAtTime(dev, t);
    if (fmDecay > 0) fmGain.gain.setTargetAtTime(dev * num(P, 'fm.sustain', 0.15), t + 0.002, fmDecay / 3);
    mo.connect(fmGain);
    if (h.macros.fm) { const s = ctx.createGain(); s.gain.value = f * num(P, 'fm.ratio', 1); h.macros.fm.connect(s); s.connect(fmGain.gain); }
    mo.start(t); mo.stop(end + 0.05);
    sources.push(mo);
  }
  const wtPos = num(P, 'wt.pos', 0);
  let wtSum: AudioNode | null = null; // position signal for wavetable crossfades
  const wtNodes: { a: GainNode; b: GainNode }[] = [];
  for (const k of ['osc1', 'osc2']) {
    const wave = str(P, `${k}.wave`, k === 'osc1' ? 'saw' : 'off');
    const level = num(P, `${k}.level`, k === 'osc1' ? 1 : 0.6);
    if (wave === 'off' || level <= 0) continue;
    const ratio = Math.pow(2, num(P, `${k}.oct`, 0) + num(P, `${k}.semi`, 0) / 12);
    const uni = Math.max(1, Math.min(7, Math.round(num(P, `${k}.uni`, 1))));
    const det = num(P, `${k}.det`, 12);
    const spread = num(P, `${k}.spread`, 0.5);
    const fine = num(P, `${k}.fine`, 0);
    const lvl = ctx.createGain();
    const panL = uni > 1 && spread > 0 && typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    // equal-power panners leave each side at -3 dB; the factor keeps spread unison as loud as centred unison
    lvl.gain.value = (level / Math.sqrt(uni)) * (panL ? Math.SQRT2 : 1);
    const panR = panL ? ctx.createStereoPanner() : null;
    if (panL && panR) { panL.pan.value = -spread; panR.pan.value = spread; panL.connect(lvl); panR.connect(lvl); }
    for (let u = 0; u < uni; u++) {
      const off = uni === 1 ? 0 : (u / (uni - 1) - 0.5) * 2 * det;
      const isWt = wave.startsWith('wt:');
      const pair = isWt ? WAVETABLES[wave.slice(3)] ?? WAVETABLES.basic : null;
      const frames = pair ? [pair[0], pair[1]] : [wave];
      const dest: AudioNode = panL && panR ? (u % 2 ? panR : panL) : lvl;
      const xf = pair ? { a: ctx.createGain(), b: ctx.createGain() } : null;
      if (xf) { xf.a.connect(dest); xf.b.connect(dest); wtNodes.push(xf); }
      frames.forEach((fr, fi) => {
        const o = ctx.createOscillator();
        setWave(o, ctx, fr);
        o.detune.value = fine + off;
        pitchCurve(o.frequency, f * ratio, t, n.curve, ratioOf(n), glide);
        detuneTargets.push(o.detune);
        freqTargets.push(o.frequency);
        h.bend.connect(o.detune);
        if (fmGain && (k === 'osc1' || str(P, 'fm.target', 'osc1') === 'both')) fmGain.connect(o.frequency);
        o.connect(xf ? (fi === 0 ? xf.a : xf.b) : dest);
        o.start(t); o.stop(end + 0.05);
        sources.push(o);
      });
    }
    lvl.connect(mix);
  }
  if (wtNodes.length) {
    // position signal: base + macro + matrix ("wt" destination); frame B gain = pos, frame A gain = 1 - pos
    const pos = ctx.createConstantSource();
    pos.offset.value = wtPos;
    pos.start(t); pos.stop(end + 0.05);
    sources.push(pos);
    wtSum = pos;
    if (h.macros.wt) h.macros.wt.connect(pos.offset);
    const inv = ctx.createGain(); inv.gain.value = -1;
    pos.connect(inv);
    for (const x of wtNodes) { x.a.gain.value = 1; x.b.gain.value = 0; pos.connect(x.b.gain); inv.connect(x.a.gain); }
  }
  const subLevel = num(P, 'sub.level', 0);
  if (subLevel > 0) {
    const o = ctx.createOscillator();
    o.type = str(P, 'sub.wave', 'sine') === 'square' ? 'square' : 'sine';
    pitchCurve(o.frequency, f / 2, t, n.curve, ratioOf(n), glide);
    h.bend.connect(o.detune);
    const g = ctx.createGain(); g.gain.value = subLevel;
    o.connect(g); g.connect(mix);
    o.start(t); o.stop(end + 0.05);
    sources.push(o);
  }
  const noiseLevel = num(P, 'noise.level', 0);
  if (noiseLevel > 0) {
    const s = ctx.createBufferSource(); s.buffer = h.noise; s.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = num(P, 'noise.color', 8000);
    const g = ctx.createGain(); g.gain.value = noiseLevel;
    s.connect(lp); lp.connect(g); g.connect(mix);
    s.start(t, (n.midi * 0.137) % Math.max(0.1, h.noise.duration - 0.1)); s.stop(end + 0.05);
    sources.push(s);
  }
  // filter (24 dB = two cascaded stages)
  const ftype = str(P, 'filter.type', 'lp24');
  let chainIn: AudioNode = mix;
  let chainOut: AudioNode = mix;
  const filters: BiquadFilterNode[] = [];
  if (ftype !== 'off') {
    const kind: BiquadFilterType = ftype.startsWith('hp') ? 'highpass' : ftype === 'bp' ? 'bandpass' : ftype === 'notch' ? 'notch' : 'lowpass';
    const stages = ftype.endsWith('24') ? 2 : 1;
    const key = num(P, 'filter.key', 0.3);
    const fvel = num(P, 'filter.vel', 0.3);
    const cutoff = Math.min(19000, num(P, 'filter.cutoff', 3000) * Math.pow(f / 261.6, key) * Math.pow(2, (vel - 0.6) * 2 * fvel));
    const res = num(P, 'filter.res', 1);
    for (let i = 0; i < stages; i++) {
      const fl = ctx.createBiquadFilter();
      fl.type = kind;
      fl.frequency.value = cutoff;
      fl.Q.value = i === 0 ? res : Math.min(res, 0.8);
      if (h.macros.cut) { const s = ctx.createGain(); s.gain.value = 1200; h.macros.cut.connect(s); s.connect(fl.detune); }
      if (h.macros.res && i === 0) h.macros.res.connect(fl.Q);
      filters.push(fl);
    }
    for (let i = 0; i < filters.length - 1; i++) filters[i].connect(filters[i + 1]);
    chainIn.connect(filters[0]);
    chainOut = filters[filters.length - 1];
    // filter envelope (env2) in octaves via detune
    const envAmt = num(P, 'filter.env', 0);
    if (envAmt !== 0) {
      const a2 = num(P, 'env2.a', 0.005), d2 = num(P, 'env2.d', 0.4), s2 = num(P, 'env2.s', 0.2), r2 = num(P, 'env2.r', 0.3);
      for (const fl of filters) {
        const dp = fl.detune;
        const amt = envAmt * 1200;
        dp.setValueAtTime(0, t);
        dp.linearRampToValueAtTime(amt, t + Math.max(0.0015, a2));
        dp.setTargetAtTime(amt * s2, t + a2, Math.max(0.005, d2 / 3));
        dp.setTargetAtTime(0, t + dur, Math.max(0.005, r2 / 4));
      }
    }
  }
  chainIn = chainOut;
  const drive = num(P, 'drive', 0);
  if (drive > 0.01) {
    const sh = ctx.createWaveShaper();
    sh.curve = driveCurve(drive);
    sh.oversample = '2x';
    chainIn.connect(sh);
    chainIn = sh;
  }
  let pan: StereoPannerNode | null = null;
  chainIn.connect(vca);
  // modulation: LFOs, env2, mod wheel, aftertouch, velocity, key -> pitch / cutoff / amp / pan / wt / fm
  const needPan = [1, 2, 3, 4].some((i) => str(P, `m${i}.dst`, '') === 'pan');
  let ampMod: GainNode | null = null;
  let out: AudioNode = vca;
  if ([1, 2, 3, 4].some((i) => str(P, `m${i}.dst`, '') === 'amp')) {
    ampMod = ctx.createGain(); ampMod.gain.value = 1;
    vca.connect(ampMod); out = ampMod;
  }
  if (needPan && typeof ctx.createStereoPanner === 'function') { pan = ctx.createStereoPanner(); out.connect(pan); out = pan; }
  out.connect(h.out);
  const lfos: Record<string, AudioNode> = {};
  const lfoOf = (k: 'lfo1' | 'lfo2'): AudioNode => {
    if (lfos[k]) return lfos[k];
    const o = lfoNode(ctx, P, k, t, end, n.bpm);
    sources.push(o);
    const depth = ctx.createGain();
    const mw = num(P, `${k}.modwheel`, 0);
    const delay = num(P, `${k}.delay`, 0);
    depth.gain.setValueAtTime(delay > 0 ? 0 : 1 - mw, t);
    if (delay > 0) depth.gain.linearRampToValueAtTime(1 - mw, t + delay);
    if (mw > 0) { const s = ctx.createGain(); s.gain.value = mw; h.mod.connect(s); s.connect(depth.gain); }
    o.connect(depth);
    lfos[k] = depth;
    return depth;
  };
  for (let i = 1; i <= 4; i++) {
    const src = str(P, `m${i}.src`, ''), dst = str(P, `m${i}.dst`, ''), amt = num(P, `m${i}.amt`, 0);
    if (!src || !dst || !amt) continue;
    const unit = dst === 'pitch' || dst === 'osc2' ? 100 : dst === 'cutoff' ? 1200 : dst === 'fm' ? f : 1;
    const targets: AudioParam[] =
      dst === 'pitch' ? detuneTargets :
      dst === 'osc2' ? detuneTargets.slice(Math.floor(detuneTargets.length / 2)) :
      dst === 'cutoff' ? filters.map((x) => x.detune) :
      dst === 'res' ? filters.slice(0, 1).map((x) => x.Q) :
      dst === 'amp' && ampMod ? [ampMod.gain] :
      dst === 'pan' && pan ? [pan.pan] :
      dst === 'wt' && wtSum ? [(wtSum as ConstantSourceNode).offset] :
      dst === 'fm' && fmGain ? [fmGain.gain] : [];
    if (!targets.length) continue;
    if (src === 'vel' || src === 'key' || src === 'rand') {
      const x = src === 'vel' ? vel : src === 'key' ? (n.midi - 60) / 24 : ((n.midi * 9301 + 49297) % 233280) / 233280 - 0.5;
      for (const p of targets) p.value += x * amt * unit;
      continue;
    }
    let node: AudioNode | null = null;
    if (src === 'lfo1' || src === 'lfo2') node = lfoOf(src);
    else if (src === 'seq') { const q = seqNode(ctx, P, t, end, n.bpm); sources.push(q.src); node = q.node; }
    else if (src === 'mod') node = h.mod;
    else if (src === 'at') node = h.at;
    else if (src === 'env2') {
      const e = ctx.createConstantSource();
      e.offset.value = 0;
      adsr(e.offset, t, dur, 1, num(P, 'env2.a', 0.005), num(P, 'env2.d', 0.4), num(P, 'env2.s', 0.2), num(P, 'env2.r', 0.3));
      e.start(t); e.stop(end + 0.05);
      sources.push(e);
      node = e;
    }
    if (!node) continue;
    const g = ctx.createGain();
    g.gain.value = amt * unit;
    node.connect(g);
    for (const p of targets) g.connect(p);
  }
  const voice: Voice = {
    start: t, end, midi: n.midi,
    stop: (at, fast) => killVoice({ gain: vca, sources }, at, !!fast, r1),
  };
  return voice;
}

const curves = new Map<number, Float32Array<ArrayBuffer>>();
export function driveCurve(drive: number): Float32Array<ArrayBuffer> {
  const key = Math.round(Math.max(0, Math.min(1, drive)) * 40);
  let c = curves.get(key);
  if (!c) {
    const k = 1 + (key / 40) * 12;
    c = new Float32Array(2048) as Float32Array<ArrayBuffer>;
    for (let i = 0; i < c.length; i++) { const x = (i / (c.length - 1)) * 2 - 1; c[i] = Math.tanh(x * k) / Math.tanh(k); }
    curves.set(key, c);
  }
  return c;
}

// ------------------------------------------------------------------------------------------------ organ

const DRAWBAR_HARM = [1, 3, 2, 4, 6, 8, 10, 12, 16]; // 16', 5 1/3', 8', 4', 2 2/3', 2', 1 3/5', 1 1/3', 1' as harmonics of the 16' pitch

/** Drawbar tonewheel organ or pipe organ. Params: db1..db9 (0..8), perc (0 off, 2, 3), perc.decay, click, chiff, attack, release, vib, level. */
export function organVoice(h: VoiceHost, P: Params, n: NoteReq): Voice {
  const { ctx } = h;
  const t = n.time, dur = Math.max(0.01, n.dur);
  const f = hz(n.midi);
  const bars = DRAWBAR_HARM.map((_, i) => num(P, `db${i + 1}`, [8, 8, 8, 0, 0, 0, 0, 0, 0][i]));
  const key = `organ:${bars.join('')}`;
  const amps = new Array(16).fill(0);
  bars.forEach((b, i) => { if (b > 0) amps[DRAWBAR_HARM[i] - 1] += Math.pow(10, ((b - 8) * 3) / 20); });
  const wave = periodic(ctx, key, amps);
  const vca = ctx.createGain();
  const level = num(P, 'level', 0.12);
  const attack = num(P, 'attack', 0.004), release = num(P, 'release', 0.04);
  const end = adsr(vca.gain, t, dur, level, attack, 0.05, 1, release);
  const sources: AudioScheduledSourceNode[] = [];
  const o = ctx.createOscillator();
  o.setPeriodicWave(wave);
  pitchCurve(o.frequency, f / 2, t, n.curve, null, 0);
  h.bend.connect(o.detune);
  const vib = num(P, 'vib', 0);
  if (vib > 0) {
    const l = ctx.createOscillator(); l.frequency.value = 6.7;
    const g = ctx.createGain(); g.gain.value = vib * 12;
    l.connect(g); g.connect(o.detune); l.start(t); l.stop(end + 0.05); sources.push(l);
  }
  o.connect(vca);
  o.start(t); o.stop(end + 0.05);
  sources.push(o);
  const perc = num(P, 'perc', 0);
  if (perc === 2 || perc === 3) {
    const po = ctx.createOscillator();
    po.frequency.value = f * (perc === 2 ? 2 : 3);
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(level * 1.2, t);
    pg.gain.setTargetAtTime(0, t + 0.002, num(P, 'perc.decay', 0.2) / 3);
    po.connect(pg); pg.connect(h.out);
    po.start(t); po.stop(t + num(P, 'perc.decay', 0.2) * 2 + 0.1);
    sources.push(po);
  }
  const click = num(P, 'click', 0.3), chiff = num(P, 'chiff', 0);
  if (click > 0 || chiff > 0) {
    const s = ctx.createBufferSource(); s.buffer = h.noise;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = chiff > 0 ? Math.min(9000, f * 3) : 2500; bp.Q.value = chiff > 0 ? 3 : 0.8;
    const g = ctx.createGain();
    const amt = level * (chiff > 0 ? chiff * 1.5 : click * 2);
    g.gain.setValueAtTime(amt, t);
    g.gain.setTargetAtTime(0, t + 0.001, chiff > 0 ? 0.025 : 0.004);
    s.connect(bp); bp.connect(g); g.connect(h.out);
    s.start(t, (n.midi * 0.071) % Math.max(0.1, h.noise.duration - 0.2)); s.stop(t + 0.15);
  }
  vca.connect(h.out);
  return { start: t, end, midi: n.midi, stop: (at, fast) => killVoice({ gain: vca, sources }, at, !!fast, release) };
}

// ------------------------------------------------------------------------------------------------ bowed strings

const BOW_BODIES: Record<string, [BiquadFilterType, number, number, number][]> = {
  violin: [['peaking', 290, 3, 5], ['peaking', 1100, 1.6, 5], ['peaking', 2900, 1.8, 6], ['highpass', 190, 0.7, 0]],
  viola: [['peaking', 230, 3, 5], ['peaking', 850, 1.6, 5], ['peaking', 2300, 1.8, 4], ['highpass', 125, 0.7, 0]],
  cello: [['peaking', 110, 3, 5], ['peaking', 400, 2, 4], ['peaking', 1500, 1.6, 4], ['highpass', 60, 0.7, 0]],
  bass: [['peaking', 70, 3, 6], ['peaking', 260, 2, 3], ['peaking', 800, 1.5, 2], ['highpass', 35, 0.7, 0]],
  carnatic: [['peaking', 320, 3, 5], ['peaking', 1300, 1.5, 6], ['peaking', 3100, 1.8, 6], ['highpass', 200, 0.7, 0]],
  section: [['peaking', 250, 2, 3], ['peaking', 1000, 1.2, 3], ['peaking', 2600, 1.5, 3], ['highpass', 90, 0.7, 0]],
  sarangi: [['peaking', 450, 4, 6], ['peaking', 1700, 2, 6], ['peaking', 3500, 2, 4], ['highpass', 150, 0.7, 0]],
};

/** Bow strokes a patch can ask for on every note that has no articulation of its own. */
const STROKE_ART: Record<string, string> = { spiccato: 'spicc', tremolo: 'trem' };

/**
 * Bowed strings. Params: model, ensemble (1..6), detune, attack, release, vib, vib.rate, vib.delay, bow, bright,
 * stroke (normal / spiccato / tremolo), trem.rate, swell, level. Articulations: pizz, stacc, trem, accent.
 */
export function bowedVoice(h: VoiceHost, P: Params, n: NoteReq): Voice {
  const { ctx } = h;
  const t = n.time;
  // spiccato: the bow bounces off the string, shorter and crisper than a staccato stroke
  const art = n.art || STROKE_ART[str(P, 'stroke', 'normal')] || '';
  const spicc = art === 'spicc';
  const pizz = art === 'pizz' || num(P, 'pizz', 0) > 0;
  const dur = Math.max(0.01, art === 'stacc' ? Math.min(n.dur, 0.12) : spicc ? Math.min(n.dur, 0.07) : n.dur);
  const vel = velCurve(n.vel, str(P, 'velcurve', 'linear'));
  const f = hz(n.midi);
  const model = str(P, 'model', 'violin');
  const voices = Math.max(1, Math.min(6, Math.round(num(P, 'ensemble', 1))));
  // ensemble players are panned across the stage; SQRT2 compensates the equal-power panners' -3 dB
  const spreadOut = voices > 1 && typeof ctx.createStereoPanner === 'function';
  const level = num(P, 'level', 0.2) / Math.sqrt(voices) * (spreadOut ? Math.SQRT2 : 1) * (0.35 + 0.65 * vel) * (art === 'accent' ? 1.3 : spicc ? 1.5 : 1);
  const legato = n.glideFrom != null;
  const attack = pizz ? 0.003 : spicc ? 0.004 : legato ? 0.03 : num(P, 'attack', 0.08) * (art === 'accent' ? 0.4 : 1);
  const release = pizz ? 0.12 : spicc ? 0.06 : num(P, 'release', 0.25);
  const vca = ctx.createGain();
  let end: number;
  if (pizz) {
    vca.gain.setValueAtTime(0, t);
    vca.gain.linearRampToValueAtTime(level * 1.6, t + 0.003);
    vca.gain.setTargetAtTime(0, t + 0.003, 0.12 + 0.25 * (130 / f));
    end = t + 1.2;
  } else end = adsr(vca.gain, t, dur, level, attack, 0.2, 0.9, release);
  const sources: AudioScheduledSourceNode[] = [];
  const sum = ctx.createGain();
  const wave = periodic(ctx, 'bowed');
  const det = num(P, 'detune', 7);
  const glide = legato ? num(P, 'portamento', 0.05) : 0;
  const oscs: OscillatorNode[] = [];
  for (let v = 0; v < voices; v++) {
    const o = ctx.createOscillator();
    o.setPeriodicWave(wave);
    o.detune.value = voices === 1 ? 0 : (v / (voices - 1) - 0.5) * 2 * det;
    pitchCurve(o.frequency, f, t, n.curve, ratioOf(n), glide);
    h.bend.connect(o.detune);
    const offset = voices > 1 ? v * 0.011 : 0;
    let dest: AudioNode = sum;
    if (spreadOut) {
      const pn = ctx.createStereoPanner(); pn.pan.value = (v / (voices - 1) - 0.5) * 1.2; pn.connect(sum); dest = pn;
    }
    o.connect(dest);
    o.start(t + offset); o.stop(end + 0.05);
    sources.push(o); oscs.push(o);
  }
  // vibrato with delayed onset; the mod wheel adds more
  const vibDepth = num(P, 'vib', 14);
  if (!pizz) {
    const l = ctx.createOscillator(); l.frequency.value = num(P, 'vib.rate', 5.4);
    const g = ctx.createGain();
    const vd = num(P, 'vib.delay', 0.25);
    g.gain.setValueAtTime(0, t);
    g.gain.setValueAtTime(0, t + Math.min(vd, dur));
    g.gain.linearRampToValueAtTime(vibDepth, t + Math.min(dur, vd + 0.4));
    const mw = ctx.createGain(); mw.gain.value = 25; h.mod.connect(mw); mw.connect(g.gain);
    l.connect(g);
    for (const o of oscs) g.connect(o.detune);
    l.start(t); l.stop(end + 0.05); sources.push(l);
  }
  // body resonances
  let node: AudioNode = sum;
  for (const [type, fr, q, db] of BOW_BODIES[model] ?? BOW_BODIES.violin) {
    const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = fr; b.Q.value = q; b.gain.value = db;
    node.connect(b); node = b;
  }
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
  lp.frequency.value = Math.min(16000, (pizz ? 2500 : 3500 + 6000 * num(P, 'bright', 0.5)) * (0.7 + 0.5 * vel));
  node.connect(lp);
  // bow noise (a bouncing bow scrapes harder at the contact)
  const bow = num(P, 'bow', 0.3);
  if (bow > 0 && !pizz) {
    const s = ctx.createBufferSource(); s.buffer = h.noise; s.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = Math.min(9000, f * 4 + 1500); bp.Q.value = 0.9;
    const g = ctx.createGain(); g.gain.value = bow * 0.12 * (spicc ? 2.2 : 1);
    s.connect(bp); bp.connect(g); g.connect(lp);
    s.start(t, (n.midi * 0.113) % Math.max(0.1, h.noise.duration - 0.2)); s.stop(end + 0.05);
    sources.push(s);
  }
  let out: AudioNode = lp;
  // expression swell on held notes: the bow starts lighter and leans in over the first part of the note
  const swell = num(P, 'swell', 0);
  if (swell > 0 && !pizz && !spicc && art !== 'stacc' && dur > 0.3) {
    const sw = ctx.createGain();
    sw.gain.setValueAtTime(1 - 0.65 * swell, t);
    sw.gain.linearRampToValueAtTime(1, t + Math.min(1.5, dur * 0.55));
    lp.frequency.setValueAtTime(lp.frequency.value * (1 - 0.45 * swell), t);
    lp.frequency.linearRampToValueAtTime(lp.frequency.value, t + Math.min(1.5, dur * 0.55));
    out.connect(sw); out = sw;
  }
  if (art === 'trem') {
    const tg = ctx.createGain();
    const l = ctx.createOscillator(); l.type = 'triangle'; l.frequency.value = num(P, 'trem.rate', 13);
    const lg = ctx.createGain(); lg.gain.value = 0.45; tg.gain.value = 0.55;
    l.connect(lg); lg.connect(tg.gain); l.start(t); l.stop(end + 0.05); sources.push(l);
    out.connect(tg); out = tg;
  }
  out.connect(vca);
  vca.connect(h.out);
  return { start: t, end, midi: n.midi, stop: (at, fast) => killVoice({ gain: vca, sources }, at, !!fast, release) };
}

// ------------------------------------------------------------------------------------------------ winds, reeds, brass and voices

interface WindDef { harm: number[]; formants?: [number, number, number][]; breath: number; brassy?: boolean; scoop?: number; vib: number; vibRate: number; attack: number }

export const WINDS: Record<string, WindDef> = {
  flute: { harm: [1, 0.35, 0.12, 0.06, 0.03], breath: 0.4, vib: 12, vibRate: 5.2, attack: 0.06 },
  bansuri: { harm: [1, 0.25, 0.08, 0.03], breath: 0.7, vib: 14, vibRate: 5, attack: 0.08, scoop: -30 },
  piccolo: { harm: [1, 0.2, 0.05], breath: 0.35, vib: 10, vibRate: 5.6, attack: 0.04 },
  clarinet: { harm: [1, 0.03, 0.55, 0.03, 0.35, 0.02, 0.22, 0.02, 0.14, 0.01, 0.08], breath: 0.15, vib: 4, vibRate: 5, attack: 0.04 },
  oboe: { harm: [0.6, 1, 0.9, 0.7, 0.45, 0.35, 0.25, 0.15, 0.1, 0.06], formants: [[1100, 3, 6], [2900, 3, 4]], breath: 0.12, vib: 9, vibRate: 5.5, attack: 0.03 },
  bassoon: { harm: [0.7, 1, 0.8, 0.5, 0.4, 0.3, 0.2, 0.1], formants: [[480, 3, 6], [1200, 3, 3]], breath: 0.1, vib: 6, vibRate: 5, attack: 0.04 },
  sax: { harm: [1, 0.8, 0.6, 0.5, 0.4, 0.3, 0.25, 0.2, 0.12, 0.08], formants: [[700, 2, 4], [1700, 2, 4]], breath: 0.25, vib: 12, vibRate: 5.4, attack: 0.03, scoop: -40 },
  trumpet: { harm: [1, 0.9, 0.85, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.14, 0.1, 0.07], breath: 0.08, brassy: true, vib: 8, vibRate: 5.5, attack: 0.03 },
  trombone: { harm: [1, 0.85, 0.7, 0.55, 0.45, 0.35, 0.25, 0.18, 0.12], breath: 0.06, brassy: true, vib: 6, vibRate: 5, attack: 0.05 },
  horn: { harm: [1, 0.6, 0.35, 0.2, 0.12, 0.07, 0.04], breath: 0.05, brassy: true, vib: 5, vibRate: 5, attack: 0.07 },
  tuba: { harm: [1, 0.7, 0.45, 0.25, 0.12], breath: 0.05, brassy: true, vib: 4, vibRate: 4.6, attack: 0.07 },
  nadaswaram: { harm: [1, 0.55, 0.75, 0.35, 0.55, 0.25, 0.38, 0.18, 0.26, 0.12, 0.16, 0.08], formants: [[1350, 1.3, 9], [2900, 1.6, 5]], breath: 0.1, vib: 18, vibRate: 6.1, attack: 0.03, scoop: -45 },
  shehnai: { harm: [1, 0.7, 0.8, 0.5, 0.5, 0.35, 0.3, 0.2, 0.15], formants: [[1600, 2, 8], [3200, 2, 5]], breath: 0.12, vib: 20, vibRate: 6.4, attack: 0.03, scoop: -50 },
  harmonium: { harm: [1, 0.7, 0.55, 0.45, 0.35, 0.3, 0.22, 0.18, 0.12, 0.1], breath: 0.03, vib: 0, vibRate: 5, attack: 0.05 },
  shruti: { harm: [1, 0.65, 0.5, 0.35, 0.3, 0.2, 0.15], breath: 0.04, vib: 0, vibRate: 5, attack: 0.4 },
  // 3.0 (Phase 15): an end-blown reed flute: airy, a strong octave, a slow wide vibrato and a scooped start
  ney: { harm: [1, 0.42, 0.24, 0.1, 0.05, 0.03], formants: [[900, 1.4, 4]], breath: 1.1, vib: 16, vibRate: 4.6, attack: 0.09, scoop: -38 },
  whistle: { harm: [1, 0.04], breath: 0.25, vib: 16, vibRate: 5.8, attack: 0.03 },
  choir: { harm: [], formants: [[730, 6, 12], [1090, 8, 8], [2440, 10, 6]], breath: 0.06, vib: 9, vibRate: 4.8, attack: 0.3 },
  vocal: { harm: [], formants: [[730, 6, 12], [1090, 8, 8], [2440, 10, 6]], breath: 0.08, vib: 20, vibRate: 5.5, attack: 0.06 },
  // 3.0 (Phase 16): sings words; guide.ts plays it, not windVoice()
  guide: { harm: [], formants: [[730, 6, 12], [1090, 8, 8], [2440, 10, 6]], breath: 0.25, vib: 18, vibRate: 5.3, attack: 0.05 },
};

/** Narrow vowel bands pass little of the sawtooth's energy: this makeup gain brings formant voices level with the other winds. */
const FORMANT_MAKEUP = 0.75;

const VOWELS: Record<string, [number, number, number]> = { aa: [730, 1090, 2440], ee: [270, 2290, 3010], oo: [300, 870, 2240], oh: [570, 840, 2410], mm: [250, 1000, 2200] };

/**
 * Wind / reed / brass / formant voice. Params: model, breath, vib, vib.rate, vib.delay, bright, attack, release, scoop,
 * ensemble, detune, vowel, tongue, level. Articulations: stacc, accent, flutter.
 */
export function windVoice(h: VoiceHost, P: Params, n: NoteReq): Voice {
  const { ctx } = h;
  const t = n.time;
  const dur = Math.max(0.01, n.art === 'stacc' ? Math.min(n.dur, 0.12) : n.dur);
  const vel = velCurve(n.vel, str(P, 'velcurve', 'linear'));
  const f = hz(n.midi);
  const model = str(P, 'model', 'flute');
  const W = WINDS[model] ?? WINDS.flute;
  const voices = Math.max(1, Math.min(6, Math.round(num(P, 'ensemble', 1))));
  const level = num(P, 'level', 0.22) / Math.sqrt(voices) * (0.3 + 0.7 * vel) * (n.art === 'accent' ? 1.3 : 1);
  const legato = n.glideFrom != null;
  // tonguing: a harder "t" starts the tone faster, with a short burst of air (not on slurred notes)
  const tongue = legato ? 0 : num(P, 'tongue', 0);
  const attack = legato ? 0.02 : num(P, 'attack', W.attack) * (1 - 0.6 * tongue);
  const release = num(P, 'release', 0.15);
  const vca = ctx.createGain();
  const end = adsr(vca.gain, t, dur, level, attack, 0.15, 0.92, release);
  const sources: AudioScheduledSourceNode[] = [];
  const sum = ctx.createGain();
  const formantOnly = W.harm.length === 0;
  const wave = formantOnly ? null : periodic(ctx, `wind:${model}`, W.harm);
  const oscs: OscillatorNode[] = [];
  const scoop = num(P, 'scoop', W.scoop ?? 0);
  const curve = n.curve ?? (scoop && !legato ? Float32Array.from({ length: Math.ceil(0.08 * CURVE_RATE) + 1 }, (_, i) => scoop * (1 - i / Math.ceil(0.08 * CURVE_RATE))) : null);
  for (let v = 0; v < voices; v++) {
    const o = ctx.createOscillator();
    if (wave) o.setPeriodicWave(wave); else o.type = 'sawtooth';
    o.detune.value = voices === 1 ? 0 : (v / (voices - 1) - 0.5) * 2 * num(P, 'detune', 8);
    pitchCurve(o.frequency, f, t, curve, ratioOf(n), legato ? num(P, 'portamento', 0.04) : 0);
    h.bend.connect(o.detune);
    o.connect(sum);
    o.start(t + v * 0.009); o.stop(end + 0.05);
    sources.push(o); oscs.push(o);
  }
  const vib = num(P, 'vib', W.vib);
  {
    const l = ctx.createOscillator(); l.frequency.value = num(P, 'vib.rate', W.vibRate);
    const g = ctx.createGain();
    const vd = num(P, 'vib.delay', 0.25);
    g.gain.setValueAtTime(0, t);
    g.gain.setValueAtTime(0, t + Math.min(vd, dur));
    g.gain.linearRampToValueAtTime(vib, t + Math.min(dur, vd + 0.35));
    const mw = ctx.createGain(); mw.gain.value = 25; h.mod.connect(mw); mw.connect(g.gain);
    l.connect(g);
    for (const o of oscs) g.connect(o.detune);
    l.start(t); l.stop(end + 0.05); sources.push(l);
  }
  let node: AudioNode = sum;
  // formants: fixed resonances (reeds) or a vowel (choir / vocal)
  const vowelName = str(P, 'vowel', 'aa');
  const formants = formantOnly ? (VOWELS[vowelName] ?? VOWELS.aa).map((fr, i) => [fr, [6, 8, 10][i], [12, 8, 6][i]] as [number, number, number]) : W.formants;
  if (formants) {
    const fsum = ctx.createGain();
    for (const [fr, q, db] of formants) {
      const b = ctx.createBiquadFilter();
      if (formantOnly) { b.type = 'bandpass'; b.frequency.value = fr; b.Q.value = q; const g = ctx.createGain(); g.gain.value = Math.pow(10, db / 20) * FORMANT_MAKEUP; node.connect(b); b.connect(g); g.connect(fsum); }
      else { b.type = 'peaking'; b.frequency.value = fr; b.Q.value = q; b.gain.value = db; node.connect(b); node = b; }
    }
    if (formantOnly) node = fsum;
  }
  // brass: brightness opens with the attack and with velocity
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
  const bright = num(P, 'bright', 0.6);
  const top = Math.min(16000, f * (3 + 10 * bright * vel) + 800);
  if (W.brassy) {
    lp.frequency.setValueAtTime(Math.max(200, f * 1.5), t);
    lp.frequency.linearRampToValueAtTime(top, t + Math.max(0.02, attack * 1.5));
    lp.frequency.setTargetAtTime(top * 0.7, t + attack * 1.5, 0.2);
    lp.Q.value = 1.2;
  } else lp.frequency.value = Math.min(16000, 5000 + 9000 * bright);
  node.connect(lp);
  const breath = num(P, 'breath', W.breath);
  if (breath > 0) {
    const s = ctx.createBufferSource(); s.buffer = h.noise; s.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = Math.min(9000, f * 2.2); bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(breath * 0.35, t + 0.02);
    g.gain.linearRampToValueAtTime(breath * 0.1, t + 0.12);
    s.connect(bp); bp.connect(g); g.connect(lp);
    s.start(t, (n.midi * 0.131) % Math.max(0.1, h.noise.duration - 0.2)); s.stop(end + 0.05);
    sources.push(s);
  }
  if (tongue > 0) {
    const s = ctx.createBufferSource(); s.buffer = h.noise;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = Math.min(8000, 2500 + f * 2); bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(tongue * 0.5 * (0.4 + 0.6 * vel), t + 0.002);
    g.gain.setTargetAtTime(0, t + 0.002, 0.008);
    s.connect(bp); bp.connect(g); g.connect(vca);
    s.start(t, (n.midi * 0.071) % Math.max(0.1, h.noise.duration - 0.2)); s.stop(t + 0.08);
    sources.push(s);
  }
  // the tone's last stages: a flutter-tongue gate when asked for, then the bellows swell (harmonium) or the VCA
  let tail: AudioNode = lp;
  if (n.art === 'flutter') {
    // flutter-tongue: the rolled tongue chops the air stream about 25 times a second, with a rough edge
    const tg = ctx.createGain(); tg.gain.value = 0.6;
    const l = ctx.createOscillator(); l.type = 'triangle'; l.frequency.value = 25;
    const lg = ctx.createGain(); lg.gain.value = 0.4;
    l.connect(lg); lg.connect(tg.gain); l.start(t); l.stop(end + 0.05); sources.push(l);
    const s = ctx.createBufferSource(); s.buffer = h.noise; s.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = Math.min(6000, f * 3); bp.Q.value = 1;
    const g = ctx.createGain(); g.gain.value = 0.08;
    s.connect(bp); bp.connect(g); g.connect(tg);
    s.start(t, (n.midi * 0.057) % Math.max(0.1, h.noise.duration - 0.2)); s.stop(end + 0.05);
    sources.push(s);
    lp.connect(tg); tail = tg;
  }
  if (model === 'harmonium' || model === 'shruti') {
    // bellows: a slow, gentle swell
    const tg = ctx.createGain(); tg.gain.value = 0.94;
    const l = ctx.createOscillator(); l.frequency.value = model === 'shruti' ? 0.4 : 4.8;
    const lg = ctx.createGain(); lg.gain.value = 0.06;
    l.connect(lg); lg.connect(tg.gain); l.start(t); l.stop(end + 0.05); sources.push(l);
    tail.connect(tg); tg.connect(vca);
  } else tail.connect(vca);
  vca.connect(h.out);
  return { start: t, end, midi: n.midi, stop: (at, fast) => killVoice({ gain: vca, sources }, at, !!fast, release) };
}
