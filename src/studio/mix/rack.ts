// Effects rack: Web Audio graphs for the insert effects of src/studio/mix/rackspecs.ts. Everything is built from
// native nodes (biquads, compressors, wave shapers, delays, convolvers, channel splitters), so the rack runs the same
// way in live playback, in the offline render, and in every browser, Electron and the Android WebView.
//
// The gate, the sidechain compressor and the transient shaper need a level detector that Web Audio does not have.
// It is built as an envelope follower: the signal is rectified by a wave shaper (|x|), smoothed by a low-pass filter,
// and passed through a second wave shaper whose curve is the gain the effect wants at that level; that curve's output
// drives the gain of a VCA. The detector has one time constant (the release); attack is as fast as the smoothing.
import type { FxSlot } from '../model';
import { absCurve, reverbIR, shapedRms, shaperCurve, type ReverbType, type ShapeKind } from '../fx/curves';
import { buildFxUnit, compCurve } from '../fx/chain';
import { fxTail } from '../fx/specs';
import { echoTail, pedalUnit, slotNum, slotStr } from './rackspecs';

/** An AudioParam an automatable parameter drives, and how a value maps onto it. */
export type ParamTarget = [AudioParam, (v: number) => number];

export interface RackUnit {
  slot: FxSlot;
  input: AudioNode;
  output: AudioNode;
  nodes: AudioNode[];
  sources: AudioScheduledSourceNode[];
  /** processing delay (compressor look-ahead) */
  latency: number;
  /** automatable parameters (rackspecs `auto`) and the AudioParams they drive */
  params: Record<string, ParamTarget[]>;
  /** sidechain input, for effects that take one */
  sc?: AudioNode;
}

export interface Rack {
  input: AudioNode;
  output: AudioNode;
  units: RackUnit[];
  latency: number;
  tail: number;
  dispose(): void;
}

const db = (v: number) => Math.pow(10, v / 20);
/** Chromium and Firefox's DynamicsCompressorNode looks 6 ms ahead (a whole number of frames). */
export const compLookahead = (sr: number) => Math.floor(0.006 * sr) / sr;

class B {
  nodes: AudioNode[] = [];
  sources: AudioScheduledSourceNode[] = [];
  latency = 0;
  params: Record<string, ParamTarget[]> = {};
  readonly ctx: BaseAudioContext;
  readonly bpm: number;
  constructor(ctx: BaseAudioContext, bpm = 120) { this.ctx = ctx; this.bpm = bpm; }
  gain(v = 1): GainNode { const g = this.ctx.createGain(); g.gain.value = v; this.nodes.push(g); return g; }
  /** A biquad; `q` is the ordinary (linear) Q for every type (Web Audio reads it in dB for low and high pass). */
  filter(type: BiquadFilterType, f: number, q = Math.SQRT1_2, gdb = 0): BiquadFilterNode {
    const x = this.ctx.createBiquadFilter(); x.type = type; x.frequency.value = Math.min(f, this.ctx.sampleRate * 0.45); x.Q.value = qFor(type, q); x.gain.value = gdb;
    this.nodes.push(x); return x;
  }
  shaper(curve: Float32Array<ArrayBuffer>, over: OverSampleType = 'none'): WaveShaperNode { const s = this.ctx.createWaveShaper(); s.curve = curve; s.oversample = over; this.nodes.push(s); return s; }
  delay(t: number, max = 1): DelayNode { const d = this.ctx.createDelay(max); d.delayTime.value = t; this.nodes.push(d); return d; }
  comp(threshold: number, ratio: number, attack: number, release: number, knee: number): DynamicsCompressorNode {
    const c = this.ctx.createDynamicsCompressor();
    c.threshold.value = threshold; c.ratio.value = ratio; c.attack.value = attack; c.release.value = release; c.knee.value = knee;
    this.nodes.push(c); return c;
  }
  /** a node that sums its input to mono */
  mono(): GainNode { const g = this.gain(); g.channelCount = 1; g.channelCountMode = 'explicit'; g.channelInterpretation = 'speakers'; return g; }
  /** a node that up-mixes its input to stereo */
  stereo(): GainNode { const g = this.gain(); g.channelCount = 2; g.channelCountMode = 'explicit'; g.channelInterpretation = 'speakers'; return g; }
  param(key: string, ...t: ParamTarget[]) { (this.params[key] ??= []).push(...t); }
}

/** Web Audio's Q for a filter type: low and high pass take resonance in dB (a Butterworth is -3.01 dB). */
const qFor = (type: BiquadFilterType, q: number) => (type === 'lowpass' || type === 'highpass' ? 20 * Math.log10(Math.max(1e-3, q)) : q);

const chain = (...ns: AudioNode[]) => { for (let i = 1; i < ns.length; i++) ns[i - 1].connect(ns[i]); };

// ---------------------------------------------------------------- curves for the detectors

const DET_LEN = 16385;
const curves = new Map<string, Float32Array<ArrayBuffer>>();
function detCurve(key: string, f: (x: number) => number): Float32Array<ArrayBuffer> {
  let c = curves.get(key);
  if (!c) {
    c = new Float32Array(DET_LEN) as Float32Array<ArrayBuffer>;
    for (let i = 0; i < DET_LEN; i++) c[i] = f((i / (DET_LEN - 1)) * 2 - 1);
    curves.set(key, c);
  }
  return c;
}
/** The rectified, smoothed level of a sine is 2/pi of its peak: the curves read it back as a peak level in dB. */
const levelDb = (e: number) => 20 * Math.log10(Math.max(1e-9, Math.abs(e) * (Math.PI / 2)));

/** Gate: full gain above the threshold, then down at 1:10 expansion, no lower than `range`. */
export const gateGain = (e: number, th: number, range: number) => { const L = levelDb(e); return L >= th ? 1 : Math.max(db(range), db((L - th) * 9)); };
/** Compressor gain at a detected level (no make-up). */
export const compGain = (e: number, th: number, ratio: number, knee: number) => { const L = levelDb(e); return db(compCurve(L, th, ratio, knee) - L); };

/** An envelope follower: (source) -> mono -> |x| -> low-pass at 1/(2 pi release) -> curve; returns the curve node. */
function follower(b: B, curve: Float32Array<ArrayBuffer>, release: number, hp = 0): { input: AudioNode; out: AudioNode } {
  const input = b.mono();
  let tail: AudioNode = input;
  if (hp > 0) { const f = b.filter('highpass', hp); tail.connect(f); tail = f; }
  const rect = b.shaper(absCurve());
  const smooth = b.filter('lowpass', 1 / (2 * Math.PI * Math.max(0.002, release)), 0.5);
  const map = b.shaper(curve);
  chain(tail, rect, smooth, map);
  return { input, out: map };
}

// ---------------------------------------------------------------- effects

type Unit = { input: AudioNode; output: AudioNode; sc?: AudioNode };

const BAND_TYPE: Record<string, BiquadFilterType> = { hp: 'highpass', lp: 'lowpass', lowshelf: 'lowshelf', highshelf: 'highshelf', peak: 'peaking', notch: 'notch' };

function eq8(b: B, s: FxSlot): Unit {
  const input = b.gain();
  let tail: AudioNode = input;
  for (let i = 1; i <= 8; i++) {
    const k = `b${i}`;
    if (slotNum(s, `${k}.on`) !== 1) continue;
    const f = b.filter(BAND_TYPE[slotStr(s, `${k}.type`)] ?? 'peaking', slotNum(s, `${k}.freq`), slotNum(s, `${k}.q`), slotNum(s, `${k}.gain`));
    b.param(`${k}.freq`, [f.frequency, (v) => Math.min(v, b.ctx.sampleRate * 0.45)]);
    b.param(`${k}.gain`, [f.gain, (v) => v]);
    b.param(`${k}.q`, [f.Q, (v) => qFor(f.type, v)]);
    tail.connect(f); tail = f;
  }
  const out = b.gain(db(slotNum(s, 'out')));
  b.param('out', [out.gain, db]);
  tail.connect(out);
  return { input, output: out };
}

/** The constant the sidechain compressor's detector carries on its second channel (far below any threshold). */
const CARRIER = 1e-4;

/** Make-up Chromium's compressor adds by itself (0.6 of the gain a full-scale signal loses), to be taken back off. */
const autoMakeup = (th: number, ratio: number, knee: number) => -0.6 * compCurve(0, th, ratio, knee);

function comp(b: B, s: FxSlot, sidechained: boolean): Unit {
  const th = slotNum(s, 'threshold'), ratio = slotNum(s, 'ratio'), knee = slotNum(s, 'knee');
  const makeup = b.gain(db(slotNum(s, 'makeup')));
  if (!sidechained) {
    const c = b.comp(th, ratio, slotNum(s, 'attack'), slotNum(s, 'release'), knee);
    const trim = b.gain(db(-autoMakeup(th, ratio, knee)));
    chain(c, trim, makeup);
    b.param('threshold', [c.threshold, (v) => v]);
    b.param('makeup', [makeup.gain, db]);
    b.latency += compLookahead(b.ctx.sampleRate);
    return { input: c, output: makeup };
  }
  // ducking: a compressor node listens to the sidechain on its first channel; its second channel carries a small
  // constant, which comes out multiplied by the gain the compressor applies (the node links its channels). That gain
  // drives a VCA on the track, so the ducking has the compressor's own attack, release and knee.
  const input = b.gain();
  const scIn = b.mono();
  let det: AudioNode = scIn;
  const hp = slotNum(s, 'schp');
  if (hp > 0) { const f = b.filter('highpass', hp); scIn.connect(f); det = f; }
  const carrier = b.ctx.createConstantSource(); carrier.offset.value = CARRIER; carrier.start(); b.nodes.push(carrier); b.sources.push(carrier);
  const merge = b.ctx.createChannelMerger(2); b.nodes.push(merge);
  det.connect(merge, 0, 0); carrier.connect(merge, 0, 1);
  const c = b.comp(th, ratio, slotNum(s, 'attack'), slotNum(s, 'release'), knee);
  c.channelCount = 2; c.channelCountMode = 'explicit';
  const split = b.ctx.createChannelSplitter(2); b.nodes.push(split);
  const scale = b.gain(db(-autoMakeup(th, ratio, knee)) / CARRIER);
  const vca = b.gain(0);
  merge.connect(c); c.connect(split); split.connect(scale, 1); scale.connect(vca.gain);
  // the gain comes out after the look-ahead: the track waits as long, so gain and sound line up
  const la = compLookahead(b.ctx.sampleRate);
  const wait = b.delay(la, 0.05);
  chain(input, wait, vca, makeup);
  b.latency += la;
  b.param('threshold', [c.threshold, (v) => v]);
  b.param('makeup', [makeup.gain, db]);
  return { input, output: makeup, sc: scIn };
}

/** Linkwitz-Riley 4th-order low and high pass at `f` (two Butterworth stages each); their sum is flat. */
function lr4(b: B, f: number): { lo: [AudioNode, AudioNode]; hi: [AudioNode, AudioNode] } {
  const l1 = b.filter('lowpass', f, Math.SQRT1_2), l2 = b.filter('lowpass', f, Math.SQRT1_2);
  const h1 = b.filter('highpass', f, Math.SQRT1_2), h2 = b.filter('highpass', f, Math.SQRT1_2);
  l1.connect(l2); h1.connect(h2);
  return { lo: [l1, l2], hi: [h1, h2] };
}

function mbcomp(b: B, s: FxSlot): Unit {
  const input = b.gain(), output = b.gain();
  const x1 = slotNum(s, 'x1'), x2 = Math.max(x1 * 1.5, slotNum(s, 'x2'));
  const a = lr4(b, x1), c = lr4(b, x2), ap = lr4(b, x2);
  input.connect(a.lo[0]); input.connect(a.hi[0]);
  // the low band passes an all-pass at the upper crossover (its own LR4 pair summed), so the three bands add up flat
  const lowAligned = b.gain();
  a.lo[1].connect(ap.lo[0]); a.lo[1].connect(ap.hi[0]); ap.lo[1].connect(lowAligned); ap.hi[1].connect(lowAligned);
  a.hi[1].connect(c.lo[0]); a.hi[1].connect(c.hi[0]);
  const bands: [string, AudioNode][] = [['lo', lowAligned], ['mid', c.lo[1]], ['hi', c.hi[1]]];
  for (const [k, src] of bands) {
    const th = slotNum(s, `${k}.threshold`), ratio = slotNum(s, `${k}.ratio`);
    const cp = b.comp(th, ratio, slotNum(s, 'attack'), slotNum(s, 'release'), 6);
    const g = b.gain(db(slotNum(s, `${k}.gain`) - autoMakeup(th, ratio, 6)));
    chain(src, cp, g, output);
    b.param(`${k}.threshold`, [cp.threshold, (v) => v]);
    b.param(`${k}.gain`, [g.gain, (v) => db(v - autoMakeup(th, ratio, 6))]);
  }
  b.latency += compLookahead(b.ctx.sampleRate);
  return { input, output };
}

function deess(b: B, s: FxSlot): Unit {
  const input = b.gain(), output = b.gain();
  const split = lr4(b, slotNum(s, 'freq'));
  const th = slotNum(s, 'threshold'), ratio = slotNum(s, 'ratio');
  const cp = b.comp(th, ratio, 0.002, 0.06, 3);
  const trim = b.gain(db(-autoMakeup(th, ratio, 3)));
  // the low band waits for the compressor's look-ahead, so the bands stay in phase
  const la = compLookahead(b.ctx.sampleRate);
  const d = b.delay(la, 0.05);
  input.connect(split.lo[0]); input.connect(split.hi[0]);
  chain(split.lo[1], d, output);
  chain(split.hi[1], cp, trim, output);
  b.param('threshold', [cp.threshold, (v) => v]);
  b.latency += la;
  return { input, output };
}

function gate(b: B, s: FxSlot): Unit {
  const input = b.gain();
  const vca = b.gain(0);
  const th = slotNum(s, 'threshold'), range = slotNum(s, 'range');
  const det = follower(b, detCurve(`gate:${th}:${range}`, (x) => gateGain(x, th, range)), slotNum(s, 'release'));
  det.out.connect(vca.gain);
  input.connect(vca);
  // without a sidechain the gate listens to its own input
  if (typeof s.params.sc !== 'string' || !s.params.sc) input.connect(det.input);
  return { input, output: vca, sc: det.input };
}

function transient(b: B, s: FxSlot): Unit {
  const input = b.gain(), vca = b.gain(0), out = b.gain(db(slotNum(s, 'out')));
  // fast and slow envelopes, in the log domain: their difference is log(fast / slow), whatever the level
  const mono = b.mono(); input.connect(mono);
  const rect = b.shaper(absCurve()); mono.connect(rect);
  const fast = b.filter('lowpass', 60, 0.5), slow = b.filter('lowpass', 6, 0.5);
  rect.connect(fast); rect.connect(slow);
  const K = 12;
  const log = detCurve('log', (x) => Math.log(Math.max(1e-5, Math.abs(x))) / K);
  const lf = b.shaper(log), ls = b.shaper(log);
  fast.connect(lf); slow.connect(ls);
  const diff = b.gain(); const inv = b.gain(-1);
  lf.connect(diff); ls.connect(inv); inv.connect(diff);
  // rising (attack) and falling (sustain) parts, each scaled by its control, then gain = exp(...)
  const pos = b.shaper(new Float32Array([0, 0, 1]) as Float32Array<ArrayBuffer>), neg = b.shaper(new Float32Array([-1, 0, 0]) as Float32Array<ArrayBuffer>);
  diff.connect(pos); diff.connect(neg);
  const ga = b.gain(slotNum(s, 'attack')), gs = b.gain(-slotNum(s, 'sustain'));
  pos.connect(ga); neg.connect(gs);
  const sum = b.gain(); ga.connect(sum); gs.connect(sum);
  const expo = b.shaper(detCurve('exp', (u) => Math.max(0.06, Math.min(8, Math.exp(0.6 * K * u)))));
  sum.connect(expo); expo.connect(vca.gain);
  chain(input, vca, out);
  b.param('attack', [ga.gain, (v) => v]);
  b.param('sustain', [gs.gain, (v) => -v]);
  b.param('out', [out.gain, db]);
  return { input, output: out };
}

/** Mid/side width stage: 0 = mono, 1 = unchanged, 2 = twice the side. Optional mono low end. */
function widthStage(b: B, w: number, monoBelow = 0): { input: AudioNode; output: AudioNode; side: GainNode } {
  const input = b.stereo();
  const split = b.ctx.createChannelSplitter(2), merge = b.ctx.createChannelMerger(2);
  b.nodes.push(split, merge);
  input.connect(split);
  const mid = b.gain(), side = b.gain(w);
  const lm = b.gain(0.5), rm = b.gain(0.5), ls = b.gain(0.5), rs = b.gain(-0.5);
  split.connect(lm, 0); split.connect(rm, 1); split.connect(ls, 0); split.connect(rs, 1);
  lm.connect(mid); rm.connect(mid); ls.connect(side); rs.connect(side);
  let sideOut: AudioNode = side;
  if (monoBelow > 0) { const hp1 = b.filter('highpass', monoBelow), hp2 = b.filter('highpass', monoBelow); chain(side, hp1, hp2); sideOut = hp2; }
  const neg = b.gain(-1);
  mid.connect(merge, 0, 0); mid.connect(merge, 0, 1);
  sideOut.connect(merge, 0, 0); sideOut.connect(neg); neg.connect(merge, 0, 1);
  return { input, output: merge, side };
}

/** A stereo width stage on its own (a track's width control). */
export function buildWidth(ctx: BaseAudioContext, w: number): { input: AudioNode; output: AudioNode; side: GainNode; nodes: AudioNode[] } {
  const b = new B(ctx);
  const st = widthStage(b, w);
  return { ...st, nodes: b.nodes };
}

function imager(b: B, s: FxSlot): Unit {
  const w = widthStage(b, slotNum(s, 'width'), slotNum(s, 'monoBelow'));
  b.param('width', [w.side.gain, (v) => v]);
  return { input: w.input, output: w.output };
}

function convrev(b: B, s: FxSlot): Unit {
  const { ctx } = b;
  const input = b.gain(), output = b.gain();
  const [l, r] = reverbIR(slotStr(s, 'type') as ReverbType, slotNum(s, 'decay'), slotNum(s, 'tone'), ctx.sampleRate);
  const buf = ctx.createBuffer(2, l.length, ctx.sampleRate);
  buf.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
  buf.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
  const conv = ctx.createConvolver(); conv.normalize = false; conv.buffer = buf; b.nodes.push(conv);
  const pre = b.delay(slotNum(s, 'predelay'), 0.25);
  const w = widthStage(b, slotNum(s, 'width'));
  const mix = slotNum(s, 'mix');
  const wet = b.gain(mix), dry = b.gain(1 - mix);
  chain(input, pre, conv, w.input); chain(w.output, wet, output); chain(input, dry, output);
  b.param('mix', [wet.gain, (v) => v], [dry.gain, (v) => 1 - v]);
  b.param('width', [w.side.gain, (v) => v]);
  return { input, output };
}

function echo(b: B, s: FxSlot): Unit {
  const input = b.gain(), output = b.gain();
  const t = Math.min(2.5, (slotNum(s, 'sync') * 60) / Math.max(20, b.bpm));
  const fbAmt = Math.min(0.9, slotNum(s, 'feedback')), cut = slotNum(s, 'tone'), mix = slotNum(s, 'mix');
  const wet = b.gain(mix), dry = b.gain(1 - mix);
  if (slotNum(s, 'pingpong') === 1) {
    const sum = b.mono();
    const dl = b.delay(t, 2.6), dr = b.delay(t, 2.6);
    const lpl = b.filter('lowpass', cut), lpr = b.filter('lowpass', cut);
    const fbl = b.gain(fbAmt), fbr = b.gain(fbAmt);
    const merge = b.ctx.createChannelMerger(2); b.nodes.push(merge);
    chain(input, sum, dl, lpl); lpl.connect(merge, 0, 0);
    chain(lpl, fbl, dr, lpr); lpr.connect(merge, 0, 1);
    chain(lpr, fbr, dl);
    chain(merge, wet, output);
  } else {
    const d = b.delay(t, 2.6), lp = b.filter('lowpass', cut), fb = b.gain(fbAmt);
    chain(input, d, lp, fb, d);
    chain(lp, wet, output);
  }
  chain(input, dry, output);
  b.param('mix', [wet.gain, (v) => v], [dry.gain, (v) => 1 - v]);
  return { input, output };
}

const SAT_KIND: Record<string, ShapeKind> = { tape: 'tape', tube: 'preamp', transistor: 'overdrive' };
const REF_RMS = 0.08;

function sat(b: B, s: FxSlot): Unit {
  const input = b.gain(), output = b.gain(db(slotNum(s, 'out')));
  const kind = SAT_KIND[slotStr(s, 'kind')] ?? 'tape', drive = slotNum(s, 'drive');
  const curve = shaperCurve(kind, drive);
  const sh = b.shaper(curve, '2x');
  const tone = b.filter('lowpass', 1500 * Math.pow(2, slotNum(s, 'tone') * 4), 0.6);
  const match = b.gain(REF_RMS / Math.max(1e-6, shapedRms(curve, REF_RMS)));
  const mix = slotNum(s, 'mix');
  const wet = b.gain(mix), dry = b.gain(1 - mix);
  chain(input, sh, tone, match, wet, output); chain(input, dry, output);
  b.param('mix', [wet.gain, (v) => v], [dry.gain, (v) => 1 - v]);
  b.param('out', [output.gain, db]);
  return { input, output };
}

const BUILD: Record<string, (b: B, s: FxSlot) => Unit> = { eq8, mbcomp, deess, gate, transient, imager, convrev, sat, echo };

function unit(ctx: BaseAudioContext, s: FxSlot, bpm: number): RackUnit | null {
  const pu = pedalUnit(s.type);
  if (pu) {
    const P: Record<string, unknown> = { [`fx.${pu}.on`]: 1 };
    for (const [k, v] of Object.entries(s.params)) P[`fx.${pu}.${k}`] = v;
    const c = buildFxUnit(ctx, pu, P, { bpm });
    return { slot: s, input: c.input, output: c.output, nodes: c.nodes, sources: c.sources, latency: c.latency, params: {} };
  }
  const b = new B(ctx, bpm);
  let u: Unit;
  if (s.type === 'comp') u = comp(b, s, typeof s.params.sc === 'string' && s.params.sc !== '');
  else if (BUILD[s.type]) u = BUILD[s.type](b, s);
  else return null;
  return { slot: s, input: u.input, output: u.output, nodes: b.nodes, sources: b.sources, latency: b.latency, params: b.params, ...(u.sc ? { sc: u.sc } : {}) };
}

/** The insert chain for these slots (those switched on), or null when there are none. */
export function buildRack(ctx: BaseAudioContext, slots: FxSlot[], opts: { bpm: number }): Rack | null {
  const units = slots.filter((s) => s.on).map((s) => unit(ctx, s, opts.bpm)).filter((u): u is RackUnit => !!u);
  if (!units.length) return null;
  for (let i = 1; i < units.length; i++) units[i - 1].output.connect(units[i].input);
  let tail = 0;
  for (const u of units) {
    if (u.slot.type === 'convrev') tail += slotNum(u.slot, 'decay') + slotNum(u.slot, 'predelay');
    if (u.slot.type === 'echo') tail += echoTail(u.slot, opts.bpm);
    const pu = pedalUnit(u.slot.type);
    if (pu === 'delay' || pu === 'reverb') {
      const P: Record<string, unknown> = { [`fx.${pu}.on`]: 1 };
      for (const [k, v] of Object.entries(u.slot.params)) P[`fx.${pu}.${k}`] = v;
      tail += fxTail(P, opts.bpm);
    }
  }
  return {
    input: units[0].input, output: units[units.length - 1].output, units, tail,
    latency: units.reduce((a, u) => a + u.latency, 0),
    dispose: () => {
      for (const u of units) {
        for (const s of u.sources) { try { s.stop(); } catch { /* not started */ } }
        for (const n of u.nodes) { try { n.disconnect(); } catch { /* gone */ } }
      }
    },
  };
}
