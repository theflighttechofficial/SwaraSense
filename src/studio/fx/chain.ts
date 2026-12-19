// Web Audio graph for the instrument effects (see specs.ts). One chain per instrument host, built from native nodes
// (wave shapers, biquads, delays, convolvers, oscillators as LFOs), so it runs the same way in live playback, in the
// offline renderer and in every browser, Electron and the Android WebView. Every control changes these nodes.
import { absCurve, reverbIR, shapedRms, shaperCurve, type ReverbType, type ShapeKind } from './curves';
import { delayTime, fxActive, fxNum, fxStr, fxTail, tremRate, type FxUnit } from './specs';

type Params = Record<string, unknown>;

export interface FxChain {
  input: AudioNode;
  output: AudioNode;
  nodes: AudioNode[];
  /** LFOs: stopped when the chain is disposed */
  sources: AudioScheduledSourceNode[];
  /** processing delay (compressor look-ahead), compensated by starting notes earlier */
  latency: number;
  /** seconds of sound after the input stops */
  tail: number;
  units: FxUnit[];
}

interface Build {
  ctx: BaseAudioContext;
  P: Params;
  bpm: number;
  nodes: AudioNode[];
  sources: AudioScheduledSourceNode[];
  latency: number;
}

const db = (v: number) => Math.pow(10, v / 20);

function gain(b: Build, v = 1): GainNode {
  const g = b.ctx.createGain();
  g.gain.value = v;
  b.nodes.push(g);
  return g;
}

function biquad(b: Build, type: BiquadFilterType, freq: number, q = 0.707, g = 0): BiquadFilterNode {
  const f = b.ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = Math.min(freq, b.ctx.sampleRate * 0.45);
  f.Q.value = q;
  f.gain.value = g;
  b.nodes.push(f);
  return f;
}

function shaper(b: Build, kind: ShapeKind, drive: number, oversample: OverSampleType = '4x'): WaveShaperNode {
  const s = b.ctx.createWaveShaper();
  s.curve = shaperCurve(kind, drive);
  s.oversample = oversample;
  b.nodes.push(s);
  return s;
}

function lfo(b: Build, hz: number, type: OscillatorType | 'cosine' = 'sine'): OscillatorNode {
  const o = b.ctx.createOscillator();
  if (type === 'cosine') o.setPeriodicWave(b.ctx.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0])));
  else o.type = type;
  o.frequency.value = hz;
  o.start(0);
  b.nodes.push(o);
  b.sources.push(o);
  return o;
}

/** A node that mixes its input down to mono (for effects that build a stereo image from one signal). */
function monoSum(b: Build): GainNode {
  const g = gain(b);
  g.channelCount = 1;
  g.channelCountMode = 'explicit';
  g.channelInterpretation = 'speakers';
  return g;
}

function chain(...ns: AudioNode[]): void {
  for (let i = 1; i < ns.length; i++) ns[i - 1].connect(ns[i]);
}

type Unit = { input: AudioNode; output: AudioNode };

/**
 * Reference instrument level (RMS, about -22 dBFS): what an instrument host typically puts out. The compressor, the
 * drive pedals and the amps are level-matched at this level, so switching one on changes the tone, not the loudness;
 * their level and master controls then work around unity.
 */
const REF_RMS = 0.08;

/** Static output level (dB) of a compressor for a steady input level `x` (dB): soft knee of width `knee` around the threshold. */
export function compCurve(x: number, threshold: number, ratio: number, knee: number): number {
  if (x <= threshold - knee / 2) return x;
  if (x >= threshold + knee / 2) return threshold + (x - threshold) / ratio;
  const d = x - threshold + knee / 2;
  return x + ((1 / ratio - 1) * d * d) / (2 * knee);
}

/**
 * Gain (dB) a DynamicsCompressorNode applies to a steady sine at the reference level: its compression there plus
 * the make-up gain the Web Audio algorithm adds by itself (0.6 of the gain lost by a full-scale signal).
 */
export function compGainAtRef(threshold: number, ratio: number, knee: number): number {
  const x = 20 * Math.log10(REF_RMS * Math.SQRT2); // the reference sine's peak level
  const makeup = -0.6 * compCurve(0, threshold, ratio, knee);
  return compCurve(x, threshold, ratio, knee) - x + makeup;
}

function comp(b: Build): Unit {
  const { ctx, P } = b;
  const s = fxNum(P, 'fx.comp.sustain');
  const c = ctx.createDynamicsCompressor();
  const threshold = -8 - 32 * s, ratio = 2 + 10 * s, knee = 8;
  c.threshold.value = threshold; c.ratio.value = ratio; c.knee.value = knee;
  c.attack.value = fxNum(P, 'fx.comp.attack'); c.release.value = 0.18;
  b.nodes.push(c);
  // level-matched at the reference level (cancelling the node's own make-up there), plus the level control: quieter
  // parts such as a note's sustain come up, louder attacks go down
  const out = gain(b, db(-compGainAtRef(threshold, ratio, knee) + fxNum(P, 'fx.comp.level')));
  c.connect(out);
  b.latency += 0.006; // DynamicsCompressorNode looks ahead by 6 ms in Chromium and Firefox
  return { input: c, output: out };
}

function wah(b: Build): Unit {
  const { P } = b;
  const input = gain(b), output = gain(b);
  const mix = fxNum(P, 'fx.wah.mix');
  const f = biquad(b, 'lowpass', fxNum(P, 'fx.wah.freq'), fxNum(P, 'fx.wah.q'));
  // envelope follower: rectify, smooth to ~12 Hz, scale to cents and push the filter up (about 3 octaves at 0.25)
  const rect = b.ctx.createWaveShaper(); rect.curve = absCurve(); b.nodes.push(rect);
  const smooth = biquad(b, 'lowpass', 12, 0.5);
  const depth = gain(b, fxNum(P, 'fx.wah.sens') * 14400);
  chain(input, rect, smooth, depth); depth.connect(f.detune);
  const wet = gain(b, mix * 0.85), dry = gain(b, 1 - mix);
  chain(input, f, wet, output); chain(input, dry, output);
  return { input, output };
}

/** Make-up the stage needs to come out at the reference level when fed at `rms` (a sine through its curve). */
const levelMatch = (kind: ShapeKind, drive: number, rms: number) => REF_RMS / Math.max(1e-6, shapedRms(shaperCurve(kind, drive), rms));
/** A little voicing per pedal: the tone filters after the clipper take more away from harder clipping. */
const DRIVE_TRIM: Record<string, number> = { overdrive: 1, distortion: 1.15, fuzz: 1.1 };

function drive(b: Build): Unit {
  const { P } = b;
  const type = fxStr(P, 'fx.drive.type') as 'overdrive' | 'distortion' | 'fuzz';
  const input = gain(b);
  let tail: AudioNode = input;
  if (type === 'overdrive') {
    // the classic green overdrive: bass cut before clipping and a mid hump, so chords stay clear
    const hp = biquad(b, 'highpass', 160), hump = biquad(b, 'peaking', 720, 0.8, 6);
    chain(tail, hp, hump); tail = hump;
  } else {
    const hp = biquad(b, 'highpass', type === 'fuzz' ? 40 : 90);
    chain(tail, hp); tail = hp;
  }
  const sh = shaper(b, type, fxNum(P, 'fx.drive.gain'));
  const dc = biquad(b, 'highpass', 15, 0.5);
  const tone = biquad(b, 'lowpass', 1200 * Math.pow(2, fxNum(P, 'fx.drive.tone') * 3), 0.7);
  const out = gain(b, DRIVE_TRIM[type] * levelMatch(type, fxNum(P, 'fx.drive.gain'), REF_RMS) * db(fxNum(P, 'fx.drive.level')));
  chain(tail, sh, dc, tone, out);
  return { input, output: out };
}

// inGain keeps the clean and bass models in the linear part of the preamp until the gain is turned up; power is how
// hard the master drives the power-amp stage
const AMPS: Record<string, { hp: number; stages: number; mid: number; trim: number; bright: number; inGain: number; pre: [number, number]; power: number }> = {
  clean: { hp: 70, stages: 1, mid: 450, trim: 1, bright: 2, inGain: 0.35, pre: [0, 0.45], power: 0.2 },
  crunch: { hp: 100, stages: 1, mid: 800, trim: 1.1, bright: 0, inGain: 1, pre: [0.25, 1], power: 0.6 },
  lead: { hp: 120, stages: 2, mid: 650, trim: 1.15, bright: 0, inGain: 1, pre: [0.35, 1], power: 0.6 },
  bass: { hp: 35, stages: 1, mid: 400, trim: 1, bright: -2, inGain: 0.45, pre: [0, 0.55], power: 0.25 },
};

function amp(b: Build): Unit {
  const { P } = b;
  const m = AMPS[fxStr(P, 'fx.amp.model')] ?? AMPS.clean;
  const g = fxNum(P, 'fx.amp.gain');
  const preDrive = m.pre[0] + g * (m.pre[1] - m.pre[0]);
  const input = gain(b, m.inGain);
  const hp = biquad(b, 'highpass', m.hp, 0.7);
  const bright = biquad(b, 'highshelf', 3000, 0.707, m.bright);
  const pre1 = shaper(b, 'preamp', preDrive);
  const inter = biquad(b, 'lowpass', 7500, 0.6);
  const dc1 = biquad(b, 'highpass', 20, 0.5);
  chain(input, hp, bright, pre1, dc1, inter);
  let tail: AudioNode = inter;
  if (m.stages > 1) {
    const pre2 = shaper(b, 'preamp', Math.sqrt(preDrive) * 0.8);
    const lp2 = biquad(b, 'lowpass', 6000, 0.6);
    chain(tail, pre2, lp2); tail = lp2;
  }
  // tone stack
  const bass = biquad(b, 'lowshelf', 120, 0.707, (fxNum(P, 'fx.amp.bass') - 0.5) * 24);
  const mid = biquad(b, 'peaking', m.mid, 0.7, (fxNum(P, 'fx.amp.mid') - 0.5) * 20);
  const treble = biquad(b, 'highshelf', 2800, 0.707, (fxNum(P, 'fx.amp.treble') - 0.5) * 24);
  // power amp: gentle saturation that grows with the master, then presence
  const master = fxNum(P, 'fx.amp.master');
  const power = shaper(b, 'power', master * m.power, '2x');
  const presence = biquad(b, 'highshelf', 4500, 0.707, (fxNum(P, 'fx.amp.presence') - 0.5) * 16);
  // level-match the preamp stages and the power stage at the reference level (each fed what the one before puts out),
  // so the amp is about as loud as the dry instrument at master 0.5; master is then the volume
  const r1 = shapedRms(shaperCurve('preamp', preDrive), REF_RMS * m.inGain);
  const r2 = m.stages > 1 ? shapedRms(shaperCurve('preamp', Math.sqrt(preDrive) * 0.8), r1) : r1;
  const r3 = shapedRms(shaperCurve('power', master * m.power), r2);
  const out = gain(b, m.trim * (REF_RMS / Math.max(1e-6, r3)) * (0.55 + 0.9 * master));
  chain(tail, bass, mid, treble, power, presence, out);
  return { input, output: out };
}

const CABS: Record<string, { hp: number; res: number; pres: number; lp: number }> = {
  '1x12': { hp: 85, res: 110, pres: 2500, lp: 5600 },
  '2x12': { hp: 75, res: 100, pres: 2200, lp: 5000 },
  '4x12': { hp: 70, res: 90, pres: 1900, lp: 4300 },
  bass410: { hp: 45, res: 75, pres: 1600, lp: 4600 },
};

function cab(b: Build): Unit {
  const { P } = b;
  const c = CABS[fxStr(P, 'fx.cab.type')] ?? CABS['2x12'];
  const mic = fxNum(P, 'fx.cab.mic');
  const cut = c.lp * (0.75 + 0.5 * mic);
  const hp = biquad(b, 'highpass', c.hp, 0.9);
  const res = biquad(b, 'peaking', c.res, 1.2, 3);
  const pres = biquad(b, 'peaking', c.pres, 1.5, 2 + 4 * mic);
  const lp1 = biquad(b, 'lowpass', cut, 0.8), lp2 = biquad(b, 'lowpass', cut, 0.6);
  const out = gain(b, 1.25);
  chain(hp, res, pres, lp1, lp2, out);
  return { input: hp, output: out };
}

function chorus(b: Build): Unit {
  const { ctx, P } = b;
  const input = gain(b), output = gain(b);
  const mix = fxNum(P, 'fx.chorus.mix'), depth = fxNum(P, 'fx.chorus.depth');
  const sum = monoSum(b);
  const d1 = ctx.createDelay(0.05), d2 = ctx.createDelay(0.05);
  d1.delayTime.value = 0.012; d2.delayTime.value = 0.016;
  b.nodes.push(d1, d2);
  const o = lfo(b, fxNum(P, 'fx.chorus.rate'));
  const g1 = gain(b, depth * 0.004), g2 = gain(b, -depth * 0.004);
  o.connect(g1); g1.connect(d1.delayTime); o.connect(g2); g2.connect(d2.delayTime);
  const merge = ctx.createChannelMerger(2); b.nodes.push(merge);
  input.connect(sum); sum.connect(d1); sum.connect(d2);
  d1.connect(merge, 0, 0); d2.connect(merge, 0, 1);
  const wet = gain(b, mix), dry = gain(b, 1 - mix * 0.5);
  chain(merge, wet, output); chain(input, dry, output);
  return { input, output };
}

function phaser(b: Build): Unit {
  const { ctx, P } = b;
  const input = gain(b), output = gain(b);
  const mix = fxNum(P, 'fx.phaser.mix');
  const o = lfo(b, fxNum(P, 'fx.phaser.rate'));
  const depth = gain(b, fxNum(P, 'fx.phaser.depth') * 1800); // cents either side of the centre frequencies
  o.connect(depth);
  const stages = [500, 800, 1300, 2100].map((f) => { const ap = biquad(b, 'allpass', f, 0.6); depth.connect(ap.detune); return ap; });
  const sum = gain(b);
  input.connect(sum);
  chain(sum, ...stages);
  // feedback around the all-pass stages (a delay node is required in any Web Audio cycle; it adds one render quantum)
  const fbDelay = ctx.createDelay(0.01); fbDelay.delayTime.value = 0; b.nodes.push(fbDelay);
  const fb = gain(b, fxNum(P, 'fx.phaser.feedback'));
  chain(stages[stages.length - 1], fbDelay, fb, sum);
  const wet = gain(b, mix), dry = gain(b, 1 - mix);
  chain(stages[stages.length - 1], wet, output); chain(input, dry, output);
  return { input, output };
}

function trem(b: Build): Unit {
  const { ctx, P } = b;
  const depth = fxNum(P, 'fx.trem.depth');
  const shape = fxStr(P, 'fx.trem.shape') as OscillatorType;
  const o = lfo(b, tremRate(P, b.bpm), shape === 'square' || shape === 'triangle' ? shape : 'sine');
  let mod: AudioNode = o;
  if (shape === 'square') { const soft = biquad(b, 'lowpass', 40, 0.5); o.connect(soft); mod = soft; } // no clicks
  if (fxNum(P, 'fx.trem.stereo') === 1 && typeof ctx.createStereoPanner === 'function') {
    const pan = ctx.createStereoPanner(); b.nodes.push(pan);
    const amt = gain(b, depth);
    mod.connect(amt); amt.connect(pan.pan);
    return { input: pan, output: pan };
  }
  const vca = gain(b, 1 - depth / 2);
  const amt = gain(b, depth / 2);
  mod.connect(amt); amt.connect(vca.gain);
  return { input: vca, output: vca };
}

function rotary(b: Build): Unit {
  const { ctx, P } = b;
  const fast = fxStr(P, 'fx.rotary.speed') === 'fast';
  const depth = fxNum(P, 'fx.rotary.depth'), horn = fxNum(P, 'fx.rotary.horn');
  const input = gain(b), output = gain(b);
  const lp = biquad(b, 'lowpass', 800, 0.5), hp = biquad(b, 'highpass', 800, 0.5);
  input.connect(lp); input.connect(hp);
  const path = (src: AudioNode, hz: number, doppler: number, am: number, panAmt: number, level: number) => {
    const sin = lfo(b, hz), cos = lfo(b, hz, 'cosine');
    const d = ctx.createDelay(0.01); d.delayTime.value = 0.003; b.nodes.push(d);
    const dAmt = gain(b, doppler * depth); sin.connect(dAmt); dAmt.connect(d.delayTime);
    const vca = gain(b, 1 - am * depth); const aAmt = gain(b, am * depth); sin.connect(aAmt); aAmt.connect(vca.gain);
    chain(src, d, vca);
    let tail: AudioNode = vca;
    if (typeof ctx.createStereoPanner === 'function') {
      const pan = ctx.createStereoPanner(); b.nodes.push(pan);
      const pAmt = gain(b, panAmt * depth); cos.connect(pAmt); pAmt.connect(pan.pan);
      vca.connect(pan); tail = pan;
    }
    const lv = gain(b, level); tail.connect(lv); lv.connect(output);
  };
  path(hp, fast ? 6.8 : 0.83, 0.0008, 0.3, 0.8, 1.3 * horn);
  path(lp, fast ? 5.9 : 0.67, 0.0003, 0.2, 0.4, 1.3 * (1 - horn));
  return { input, output };
}

function delay(b: Build): Unit {
  const { ctx, P } = b;
  const input = gain(b), output = gain(b);
  const mode = fxStr(P, 'fx.delay.mode');
  const t = delayTime(P, b.bpm);
  const fbAmt = fxNum(P, 'fx.delay.feedback');
  const cut = 1500 * Math.pow(2, fxNum(P, 'fx.delay.tone') * 3) * (mode === 'tape' ? 0.5 : 1);
  const wet = gain(b, fxNum(P, 'fx.delay.mix'));
  input.connect(output); // dry signal at full level; echoes are added on top
  if (mode === 'pingpong') {
    const sum = monoSum(b);
    const dl = ctx.createDelay(2.6), dr = ctx.createDelay(2.6);
    dl.delayTime.value = t; dr.delayTime.value = t; b.nodes.push(dl, dr);
    const lpl = biquad(b, 'lowpass', cut, 0.6), lpr = biquad(b, 'lowpass', cut, 0.6);
    const fbl = gain(b, fbAmt), fbr = gain(b, fbAmt);
    const merge = ctx.createChannelMerger(2); b.nodes.push(merge);
    chain(input, sum, dl, lpl); lpl.connect(merge, 0, 0);
    chain(lpl, fbl, dr, lpr); lpr.connect(merge, 0, 1);
    chain(lpr, fbr, dl);
    chain(merge, wet, output);
  } else {
    const d = ctx.createDelay(2.6); d.delayTime.value = t; b.nodes.push(d);
    const lp = biquad(b, 'lowpass', cut, 0.6);
    const fb = gain(b, fbAmt * (mode === 'tape' ? 0.92 : 1));
    chain(input, d, lp);
    if (mode === 'tape') {
      // wow and flutter on the delay time, saturation in the feedback loop
      const wow = lfo(b, 0.6); const wAmt = gain(b, 0.0015); wow.connect(wAmt); wAmt.connect(d.delayTime);
      const sat = shaper(b, 'tape', 0.5, '2x');
      chain(lp, sat, fb, d);
      chain(sat, wet, output);
    } else {
      chain(lp, fb, d);
      chain(lp, wet, output);
    }
  }
  return { input, output };
}

function reverb(b: Build): Unit {
  const { ctx, P } = b;
  const input = gain(b), output = gain(b);
  const mix = fxNum(P, 'fx.reverb.mix');
  const [l, r] = reverbIR(fxStr(P, 'fx.reverb.type') as ReverbType, fxNum(P, 'fx.reverb.decay'), fxNum(P, 'fx.reverb.tone'), ctx.sampleRate);
  const buf = ctx.createBuffer(2, l.length, ctx.sampleRate);
  buf.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
  buf.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
  const conv = ctx.createConvolver();
  conv.normalize = false;
  conv.buffer = buf;
  const pre = ctx.createDelay(0.25); pre.delayTime.value = fxNum(P, 'fx.reverb.predelay');
  b.nodes.push(conv, pre);
  const wet = gain(b, mix * 0.7), dry = gain(b, 1 - mix * 0.35);
  chain(input, pre, conv, wet, output); chain(input, dry, output);
  return { input, output };
}

const BUILD: Record<FxUnit, (b: Build) => Unit> = { comp, wah, drive, amp, cab, chorus, phaser, trem, rotary, delay, reverb };

/** The patch's effect chain, or null when every unit is off (then nothing is added to the signal path). */
export function buildFxChain(ctx: BaseAudioContext, P: Params, opts: { bpm: number }): FxChain | null {
  const units = fxActive(P);
  if (!units.length) return null;
  const b: Build = { ctx, P, bpm: opts.bpm, nodes: [], sources: [], latency: 0 };
  const parts = units.map((u) => BUILD[u](b));
  for (let i = 1; i < parts.length; i++) parts[i - 1].output.connect(parts[i].input);
  return { input: parts[0].input, output: parts[parts.length - 1].output, nodes: b.nodes, sources: b.sources, latency: b.latency, tail: fxTail(P, opts.bpm), units };
}

/** One pedalboard unit on its own (3.0, Phase 10: the pedals are also insert effects in the mixer's rack). */
export function buildFxUnit(ctx: BaseAudioContext, unit: FxUnit, P: Params, opts: { bpm: number }): FxChain {
  const b: Build = { ctx, P, bpm: opts.bpm, nodes: [], sources: [], latency: 0 };
  const u = BUILD[unit](b);
  return { input: u.input, output: u.output, nodes: b.nodes, sources: b.sources, latency: b.latency, tail: fxTail(P, opts.bpm), units: [unit] };
}
