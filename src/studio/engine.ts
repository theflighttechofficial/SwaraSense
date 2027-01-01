// SwaraSense Studio audio engine.
// One graph builder serves live playback and offline rendering, so exports sound like playback.
// Per track: instrument host -> inserts -> 3-band EQ -> saturation -> compressor -> pan -> fader -> VCA -> (meter) ->
// the master bus or a group bus, plus post-fader reverb and delay sends to the Room and Echo returns and sends to aux
// buses. Buses: inserts -> pan -> fader. Master: inserts -> EQ -> compressor -> limiter -> gain -> (meter) -> output.
// The routing comes from an AudioGraphPlan (src/studio/mix/plan.ts), the same for live playback and offline render.
// All beat <-> second conversions go through the project's tempo map (tempo changes and ramps).
import { impulse, noiseBuffer } from '../engine/graph';
import { unlockAudio } from '../engine/context';
import { midiToHz } from '../theory/swaras';
import { audibleTracks, autoValue, compileEvents, projectEnd, type StudioEv } from './compile';
import { cacheBuffer, cachedBuffer, loadBuffer, putClip } from './clips';
import { samples } from './instruments/cache';
import { TrackHost, trackSpecs } from './instruments/host';
import { isSinger, singEvents } from './instruments/sing';
import { patchSamples } from './instruments/sampler';
import { fxTail } from './fx/specs';
import { loadSample } from './library/sampleStore';
import type { AutoPoint, CcLane, FxSlot, Project, StudioHit, StudioNote, Track } from './model';
import { buildPlan, ECHO, ROOM, type AudioGraphPlan } from './mix/plan';
import { buildRack, buildWidth, type ParamTarget, type Rack } from './mix/rack';
import { autoParams, rackTail, slotNum, slotShape } from './mix/rackspecs';
import { activeLanes, type Owner } from './mix/registry';
import { bendRange, CC_DEFAULT, trackLane } from './cc';
import { meterOf, tempoOf } from './tempo';
import { fadeCurve } from './audio/fades';
import { latencyFor } from './recording';
import { FREEZE_REGION, freezeKey, isFrozen } from './freeze';
import { encodeWav } from './master/encode';
import { partitionTracks } from './mix/partition';
import { parseAssistant } from './master/dsp';
import { createMasterNode, hasMasterModule, masterModuleReady, updateMasterNode, type MasterNode } from './master/node';
import { tunedNote } from './tuning';

export interface Strip {
  input: GainNode;
  /** insert effects (3.0, Phase 10), before the channel EQ */
  rack: Rack | null;
  eq: [BiquadFilterNode, BiquadFilterNode, BiquadFilterNode];
  shaper: WaveShaperNode;
  comp: DynamicsCompressorNode;
  pan: StereoPannerNode | null;
  /** stereo width (only when the track sets or automates it) */
  width: { input: AudioNode; output: AudioNode; side: GainNode } | null;
  fader: GainNode;
  /** the VCA's share of the fader (1 without a VCA); post-fader sends and the output come after it */
  vca: GainNode;
  meter: AnalyserNode | null;
  rev: GainNode;
  dly: GainNode;
  /** sends to aux buses, by bus id */
  sends: Map<string, GainNode>;
  drive: number;
  /** insert latency on the way to the master (its own and its group buses'), made up by starting events earlier */
  lead: number;
}

export interface BusStrip {
  input: GainNode;
  rack: Rack | null;
  pan: StereoPannerNode | null;
  fader: GainNode;
  meter: AnalyserNode | null;
}

export interface StudioGraph {
  ctx: BaseAudioContext;
  strips: Map<string, Strip>;
  /** aux and group buses (3.0, Phase 10); VCA buses have no audio */
  buses: Map<string, BusStrip>;
  bus: GainNode;
  masterRack: Rack | null;
  masterEq: [BiquadFilterNode, BiquadFilterNode, BiquadFilterNode];
  masterComp: DynamicsCompressorNode;
  limiter: DynamicsCompressorNode;
  master: GainNode;
  masterMeter: AnalyserNode | null;
  /** mastering assistant (3.0, Phase 11): an AudioWorklet after the master gain, when it is on */
  assist: MasterNode | null;
  /** tracks playing their frozen file (3.0, Phase 11) */
  frozen: Set<string>;
  reverbIn: GainNode;
  verb: ConvolverNode;
  delayIn: GainNode;
  delay: DelayNode;
  feedback: GainNode;
  click: GainNode;
  noise: AudioBuffer;
  /** 3.0 (Phase 17): sounds may have to stop before their end (live loops): see HostEnv.gate; `clips` are the audio regions playing then */
  gate: boolean;
  clips: { track: string; start: number; end: number; stop: (at: number) => void }[];
  meters: boolean;
  /** instrument host per track id, and what each was built from (rebuilt when the patch changes) */
  hosts: Map<string, TrackHost>;
  hostKeys: Map<string, unknown[]>;
  tonicHz: number;
  /** the routing it was built from, and its shape (a different shape needs a new graph) */
  plan: AudioGraphPlan;
  shape: string;
  /** automatable insert parameters by owner ('master', a track or a bus id), keyed fx:<slot>:<param> */
  params: Map<string, Map<string, ParamTarget[]>>;
  dispose: () => void;
}

const shaperCurves = new Map<number, Float32Array<ArrayBuffer>>();
function driveCurve(drive: number): Float32Array<ArrayBuffer> | null {
  if (drive <= 0.001) return null;
  const key = Math.round(drive * 50);
  let c = shaperCurves.get(key);
  if (!c) {
    const k = 1 + (key / 50) * 8;
    c = new Float32Array(2048) as Float32Array<ArrayBuffer>;
    for (let i = 0; i < c.length; i++) { const x = (i / (c.length - 1)) * 2 - 1; c[i] = Math.tanh(x * k) / Math.tanh(k); }
    shaperCurves.set(key, c);
  }
  return c;
}

function eq3(ctx: BaseAudioContext): [BiquadFilterNode, BiquadFilterNode, BiquadFilterNode] {
  const lo = ctx.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 120;
  const mid = ctx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1200; mid.Q.value = 0.8;
  const hi = ctx.createBiquadFilter(); hi.type = 'highshelf'; hi.frequency.value = 6000;
  lo.connect(mid); mid.connect(hi);
  return [lo, mid, hi];
}

const hasWidth = (t: Track) => t.width !== undefined || !!t.mono || (t.automation.width?.length ?? 0) > 0;
const widthOf = (t: Track) => (t.mono ? 0 : t.width ?? 1);

/** Where a node's audio goes: the master bus or a bus strip's input. */
function targetOf(g: StudioGraph, id: string | null): AudioNode {
  return (id && id !== 'master' && g.buses.get(id)?.input) || g.bus;
}

/** Insert latency of a bus and the buses after it. */
function busLatency(g: StudioGraph, id: string | null | undefined): number {
  let lat = 0;
  for (let guard = 0; id && id !== 'master' && guard < 64; guard++) {
    lat += g.buses.get(id)?.rack?.latency ?? 0;
    id = g.plan.nodes[id]?.output;
  }
  return lat;
}

function rackParams(g: StudioGraph, owner: string, rack: Rack | null) {
  if (!rack) return;
  const m = new Map<string, ParamTarget[]>();
  for (const u of rack.units) for (const [k, t] of Object.entries(u.params)) m.set(`fx:${u.slot.id}:${k}`, t);
  g.params.set(owner, m);
}

/**
 * A track's channel strip: (instrument) -> inserts -> 3-band EQ -> saturation -> compressor -> pan -> (width) -> fader
 * -> VCA -> output (the master or a group bus), with post-fader sends to the Room and Echo returns and to aux buses,
 * and pre-fader sends taken before the fader. A track with no inserts, width, VCA or buses has exactly the 2.0 strip.
 */
function makeStrip(g: StudioGraph, t: Track | undefined, bpm: number): Strip {
  const { ctx } = g;
  const node = t ? g.plan.nodes[t.id] : undefined;
  const input = ctx.createGain();
  // a frozen track's file already carries its inserts, EQ, saturation and compressor: it enters at the pan
  const frozen = !!t && g.frozen.has(t.id);
  const rack = !frozen && node?.inserts.length ? buildRack(ctx, node.inserts, { bpm }) : null;
  const eq = eq3(ctx);
  const shaper = ctx.createWaveShaper();
  shaper.oversample = '2x';
  const comp = ctx.createDynamicsCompressor();
  const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
  const width = t && hasWidth(t) ? buildWidth(ctx, widthOf(t)) : null;
  const fader = ctx.createGain();
  const vca = ctx.createGain();
  const rev = ctx.createGain();
  const dly = ctx.createGain();
  if (rack) { input.connect(rack.input); rack.output.connect(eq[0]); } else if (!frozen) input.connect(eq[0]);
  eq[2].connect(shaper);
  shaper.connect(comp);
  const head: AudioNode = frozen ? input : comp;
  let pre: AudioNode = head;
  if (pan) { head.connect(pan); pre = pan; }
  if (width) { pre.connect(width.input); pre = width.output; }
  pre.connect(fader);
  fader.connect(vca);
  vca.connect(targetOf(g, node?.output ?? 'master'));
  vca.connect(rev); rev.connect(g.reverbIn);
  vca.connect(dly); dly.connect(g.delayIn);
  const sends = new Map<string, GainNode>();
  for (const s of node?.sends ?? []) {
    const bus = g.buses.get(s.to);
    if (!bus) continue;
    const sg = ctx.createGain();
    sg.gain.value = s.level;
    (s.pre ? pre : vca).connect(sg);
    sg.connect(bus.input);
    sends.set(s.to, sg);
  }
  let meter: AnalyserNode | null = null;
  if (g.meters) { meter = ctx.createAnalyser(); meter.fftSize = 512; vca.connect(meter); }
  if (t) rackParams(g, t.id, rack);
  const lead = (rack?.latency ?? 0) + busLatency(g, node?.output);
  return { input, rack, eq, shaper, comp, pan, width, fader, vca, meter, rev, dly, sends, drive: -1, lead };
}

/** The routing shape of a project: what the graph is built from, apart from levels and automatable values. */
export function graphShape(p: Project): string {
  const plan = buildPlan(p);
  const parts = plan.order.map((id) => {
    const n = plan.nodes[id];
    const t = n.kind === 'track' ? p.tracks.find((x) => x.id === id) : undefined;
    return [id, n.kind, n.output, n.sends.map((s) => `${s.to}${s.pre ? '<' : ''}`).join('+'), n.inserts.map(slotShape).join('|'),
      n.sidechains.map((s) => `${s.slot}<${s.from}`).join('+'), n.vca ?? '', t && hasWidth(t) ? 'w' : '', t && isFrozen(p, t) ? 'F' : ''].join('/');
  });
  return parts.join(';') + (parseAssistant(p.master.assistant)?.on ? ';A' : '');
}

export function buildGraph(ctx: BaseAudioContext, p: Project, dest: AudioNode, opts: { meters?: boolean; masterFx?: boolean; assistant?: boolean; gate?: boolean } = {}): StudioGraph {
  const masterFx = opts.masterFx ?? true;
  // the mastering assistant (3.0, Phase 11) needs its worklet module loaded in this context (masterModuleReady)
  const asSettings = masterFx && opts.assistant !== false ? parseAssistant(p.master.assistant) : null;
  const assist = asSettings?.on && hasMasterModule(ctx) ? createMasterNode(ctx, asSettings) : null;
  const plan = buildPlan(p);
  const bpm = tempoOf(p).bpmAt(0);
  const bus = ctx.createGain();
  bus.gain.value = 0.8; // same headroom as the song player graph
  const masterRack = masterFx && plan.nodes.master.inserts.length ? buildRack(ctx, plan.nodes.master.inserts, { bpm }) : null;
  const masterEq = eq3(ctx);
  const masterComp = ctx.createDynamicsCompressor();
  const limiter = ctx.createDynamicsCompressor();
  const master = ctx.createGain();
  if (masterRack) { bus.connect(masterRack.input); masterRack.output.connect(masterEq[0]); } else bus.connect(masterEq[0]);
  masterEq[2].connect(masterComp);
  masterComp.connect(limiter);
  limiter.connect(master);
  const out: AudioNode = assist ?? master;
  if (assist) master.connect(assist);
  out.connect(dest);
  let masterMeter: AnalyserNode | null = null;
  if (opts.meters) { masterMeter = ctx.createAnalyser(); masterMeter.fftSize = 1024; out.connect(masterMeter); }
  // the built-in returns (Room and Echo), fed by the old reverb and echo sends
  const reverbIn = ctx.createGain();
  const verb = ctx.createConvolver();
  verb.buffer = impulse(ctx, Math.max(0.6, p.reverbSize));
  const verbOut = ctx.createGain(); verbOut.gain.value = 0.5;
  reverbIn.connect(verb); verb.connect(verbOut); verbOut.connect(bus);
  const delayIn = ctx.createGain();
  const delay = ctx.createDelay(4);
  const feedback = ctx.createGain();
  const damp = ctx.createBiquadFilter(); damp.type = 'lowpass'; damp.frequency.value = 4500;
  const delayOut = ctx.createGain(); delayOut.gain.value = 0.5;
  delayIn.connect(delay); delay.connect(damp); damp.connect(feedback); feedback.connect(delay); damp.connect(delayOut); delayOut.connect(bus);
  const click = ctx.createGain(); click.gain.value = 0.5; click.connect(dest);
  const racks: Rack[] = masterRack ? [masterRack] : [];
  const g: StudioGraph = {
    ctx, strips: new Map(), buses: new Map(), bus, masterRack, masterEq, masterComp, limiter, master, masterMeter, assist,
    frozen: new Set(p.tracks.filter((t) => isFrozen(p, t)).map((t) => t.id)), reverbIn, verb, delayIn, delay, feedback, click,
    noise: noiseBuffer(ctx), gate: !!opts.gate, clips: [], meters: !!opts.meters, hosts: new Map(), hostKeys: new Map(), tonicHz: midiToHz(p.tonicMidi),
    plan, shape: graphShape(p), params: new Map(),
    dispose: () => {
      for (const h of g.hosts.values()) h.dispose();
      g.hosts.clear();
      for (const r of racks) r.dispose();
      try { master.disconnect(); assist?.disconnect(); click.disconnect(); } catch { /* gone */ }
    },
  };
  rackParams(g, 'master', masterRack);
  if (!masterFx) {
    // stems: flat master (no EQ/compression/limiting) so stems sum back to the mix before mastering
    for (const f of masterEq) f.gain.value = 0;
    masterComp.threshold.value = 0; masterComp.ratio.value = 1;
    limiter.threshold.value = 0; limiter.ratio.value = 1;
  }
  // buses: input -> inserts -> pan -> fader -> (meter) -> output; outputs are connected once every bus exists
  for (const id of plan.order) {
    const n = plan.nodes[id];
    if (n.kind !== 'aux' && n.kind !== 'group') continue;
    const input = ctx.createGain();
    const rack = n.inserts.length ? buildRack(ctx, n.inserts, { bpm }) : null;
    if (rack) racks.push(rack);
    const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    const fader = ctx.createGain();
    let tail: AudioNode = input;
    if (rack) { input.connect(rack.input); tail = rack.output; }
    if (pan) { tail.connect(pan); tail = pan; }
    tail.connect(fader);
    let meter: AnalyserNode | null = null;
    if (g.meters) { meter = ctx.createAnalyser(); meter.fftSize = 512; fader.connect(meter); }
    g.buses.set(id, { input, rack, pan, fader, meter });
    rackParams(g, id, rack);
  }
  for (const [id, b] of g.buses) b.fader.connect(targetOf(g, plan.nodes[id].output));
  for (const t of p.tracks) {
    const s = makeStrip(g, t, bpm);
    if (s.rack) racks.push(s.rack);
    g.strips.set(t.id, s);
  }
  // sidechains: a compressor or gate listens to another track's or bus's output
  for (const id of plan.order) {
    for (const sc of plan.nodes[id].sidechains) {
      const rack = id === 'master' ? masterRack : g.strips.get(id)?.rack ?? g.buses.get(id)?.rack;
      const u = rack?.units.find((x) => x.slot.id === sc.slot);
      const src = g.strips.get(sc.from)?.vca ?? g.buses.get(sc.from)?.fader;
      if (u?.sc && src) src.connect(u.sc);
    }
  }
  applyMixToGraph(g, p, { masterFx, ramp: 0 });
  return g;
}

function setP(param: AudioParam, v: number, now: number, ramp: number) {
  if (ramp <= 0) { param.cancelScheduledValues(0); param.value = v; }
  else param.setTargetAtTime(v, now, ramp);
}

export function ensureStrips(g: StudioGraph, p: Project): void {
  // a track added since the graph was built plays through a plain strip to the master until the graph is rebuilt
  for (const t of p.tracks) if (!g.strips.has(t.id)) g.strips.set(t.id, makeStrip(g, undefined, tempoOf(p).bpmAt(0)));
  ensureHosts(g, p);
}

const startBpm = (p: Project) => tempoOf(p).bpmAt(0);
const hostKey = (t: Track, p: Project): unknown[] => [t.patch, t.instrument, t.kind, p.tonicMidi, startBpm(p)];

/** One instrument host per track; rebuilt when the track's patch, voice or kind (or the tonic or starting tempo) changes. */
export function ensureHosts(g: StudioGraph, p: Project): void {
  g.tonicHz = midiToHz(p.tonicMidi);
  for (const t of p.tracks) {
    const strip = g.strips.get(t.id);
    if (!strip) continue;
    const nk = hostKey(t, p);
    const old = g.hostKeys.get(t.id);
    if (old && g.hosts.has(t.id) && old.every((x, i) => x === nk[i])) continue;
    g.hosts.get(t.id)?.retire();
    g.hosts.set(t.id, new TrackHost(t, { ctx: g.ctx, noise: g.noise, dest: strip.input, tonicHz: g.tonicHz, bpm: nk[4] as number, gate: g.gate }));
    g.hostKeys.set(t.id, nk);
  }
}

/** Samples of the project's sampler instruments (the user's own files). */
export function projectSamples(p: Project): string[] {
  return [...new Set(p.tracks.flatMap((t) => (t.patch?.engine === 'sampler' ? patchSamples(t.patch) : [])))];
}

/** Render every instrument sample the project needs (in workers when available) and decode its sampler files. */
export async function prepareProject(p: Project, onProgress?: (done: number, total: number) => void, signal?: { cancelled: boolean }): Promise<void> {
  const own = projectSamples(p);
  if (own.length) await Promise.all(own.map((id) => loadSample(id).catch(() => null)));
  const tonic = midiToHz(p.tonicMidi);
  const specs = p.tracks.flatMap((t) => trackSpecs(t, tonic));
  return samples.ensure(specs, onProgress, signal);
}

const lane = (a: Record<string, AutoPoint[]> | undefined, key: string) => (a?.[key]?.length ?? 0) > 0;

/** Insert parameters that follow the mixer (and not automation): set on the running nodes. */
function applyRackValues(g: StudioGraph, owner: string, slots: FxSlot[] | undefined, auto: Record<string, AutoPoint[]> | undefined, now: number, ramp: number) {
  const m = g.params.get(owner);
  if (!m) return;
  for (const s of slots ?? []) {
    for (const q of autoParams(s.type)) {
      const key = `fx:${s.id}:${q.key}`;
      const targets = m.get(key);
      if (!targets || lane(auto, key)) continue;
      const v = slotNum(s, q.key);
      for (const [param, map] of targets) setP(param, map(v), now, ramp);
    }
  }
}

/** Push mixer settings into the graph. Automated parameters are left to the automation scheduler. */
export function applyMixToGraph(g: StudioGraph, p: Project, opts: { masterFx?: boolean; ramp?: number; force?: Set<string> } = {}): void {
  const ramp = opts.ramp ?? 0.03;
  const now = 'currentTime' in g.ctx ? g.ctx.currentTime : 0;
  const plan = buildPlan(p);
  const audible = opts.force ?? plan.audible;
  const busById = new Map((p.buses ?? []).map((b) => [b.id, b]));
  ensureStrips(g, p);
  for (const t of p.tracks) {
    const s = g.strips.get(t.id)!;
    const m = t.mix;
    const A = t.automation;
    const on = audible.has(t.id);
    if (!lane(A, 'eq.low')) setP(s.eq[0].gain, m.eq.low, now, ramp);
    if (!lane(A, 'eq.mid')) setP(s.eq[1].gain, m.eq.mid, now, ramp);
    if (!lane(A, 'eq.high')) setP(s.eq[2].gain, m.eq.high, now, ramp);
    if (s.drive !== m.drive) { s.shaper.curve = driveCurve(m.drive); s.drive = m.drive; }
    if (!lane(A, 'comp.threshold')) setP(s.comp.threshold, m.comp.on ? m.comp.threshold : 0, now, ramp);
    setP(s.comp.ratio, m.comp.on ? m.comp.ratio : 1, now, ramp);
    // fader carries mute/solo; when volume automation exists it is scheduled separately (scheduleAutomation)
    if (!on) setP(s.fader.gain, 0, now, ramp);
    else if (!t.automation.volume.length) setP(s.fader.gain, m.volume, now, ramp);
    if (s.pan && !t.automation.pan.length) setP(s.pan.pan, m.pan, now, ramp);
    if (s.width && !lane(A, 'width')) setP(s.width.side.gain, widthOf(t), now, ramp);
    const vca = t.vca ? busById.get(t.vca) : undefined;
    if (!(vca?.kind === 'vca' && lane(vca.automation, 'volume'))) setP(s.vca.gain, vca?.kind === 'vca' ? vca.volume : 1, now, ramp);
    if (!lane(A, `send:${ROOM}`)) setP(s.rev.gain, m.reverb, now, ramp);
    if (!lane(A, `send:${ECHO}`)) setP(s.dly.gain, m.delay, now, ramp);
    for (const snd of t.sends ?? []) { const sg = s.sends.get(snd.bus); if (sg && !lane(A, `send:${snd.bus}`)) setP(sg.gain, snd.level, now, ramp); }
    applyRackValues(g, t.id, t.inserts, A, now, ramp);
  }
  for (const b of p.buses ?? []) {
    const s = g.buses.get(b.id);
    if (!s) continue;
    if (b.mute) setP(s.fader.gain, 0, now, ramp);
    else if (!lane(b.automation, 'volume')) setP(s.fader.gain, b.volume, now, ramp);
    if (s.pan && !lane(b.automation, 'pan')) setP(s.pan.pan, b.pan, now, ramp);
    applyRackValues(g, b.id, b.inserts, b.automation, now, ramp);
  }
  const M = p.master;
  if (opts.masterFx !== false) {
    if (!lane(M.automation, 'eq.low')) setP(g.masterEq[0].gain, M.eq.low, now, ramp);
    if (!lane(M.automation, 'eq.mid')) setP(g.masterEq[1].gain, M.eq.mid, now, ramp);
    if (!lane(M.automation, 'eq.high')) setP(g.masterEq[2].gain, M.eq.high, now, ramp);
    setP(g.masterComp.threshold, M.comp.on ? M.comp.threshold : 0, now, ramp);
    setP(g.masterComp.ratio, M.comp.on ? M.comp.ratio : 1, now, ramp);
    g.masterComp.attack.value = 0.01; g.masterComp.release.value = 0.2; g.masterComp.knee.value = 6;
    setP(g.limiter.threshold, M.limiter.on ? M.limiter.ceiling : 0, now, ramp);
    setP(g.limiter.ratio, M.limiter.on ? 20 : 1, now, ramp);
    g.limiter.knee.value = 0; g.limiter.attack.value = 0.001; g.limiter.release.value = 0.06;
    applyRackValues(g, 'master', M.inserts, M.automation, now, ramp);
  }
  if (!lane(M.automation, 'volume')) setP(g.master.gain, M.volume, now, ramp);
  if (g.assist) updateMasterNode(g.assist, parseAssistant(M.assistant));
  setP(g.delay.delayTime, Math.min(3.9, (p.delay.beats * 60) / p.bpm), now, ramp);
  setP(g.feedback.gain, Math.min(0.85, p.delay.feedback), now, ramp);
}

const INST_MOD: Record<string, 'cut' | 'res' | 'wt' | 'fm'> = { 'inst:cut': 'cut', 'inst:res': 'res', 'inst:wt': 'wt', 'inst:fm': 'fm' };
const ident = (v: number) => v;

/** The AudioParams an automation lane drives, for a track, a bus or the master. */
function laneTargets(g: StudioGraph, p: Project, owner: Owner, key: string): ParamTarget[] {
  if (key.startsWith('fx:')) return g.params.get(owner.kind === 'master' ? 'master' : owner.kind === 'bus' ? owner.b.id : owner.t.id)?.get(key) ?? [];
  if (owner.kind === 'master') {
    if (key === 'volume') return [[g.master.gain, ident]];
    const i = ['eq.low', 'eq.mid', 'eq.high'].indexOf(key);
    return i >= 0 ? [[g.masterEq[i].gain, ident]] : [];
  }
  if (owner.kind === 'bus') {
    const b = owner.b;
    if (b.kind === 'vca') return key === 'volume' ? p.tracks.filter((t) => g.plan.nodes[t.id]?.vca === b.id).map((t) => [g.strips.get(t.id)!.vca.gain, ident] as ParamTarget) : [];
    const s = g.buses.get(b.id);
    if (!s) return [];
    if (key === 'volume') return b.mute ? [] : [[s.fader.gain, ident]];
    if (key === 'pan' && s.pan) return [[s.pan.pan, ident]];
    return [];
  }
  const t = owner.t, s = g.strips.get(t.id);
  if (!s) return [];
  if (key === `send:${ROOM}`) return [[s.rev.gain, ident]];
  if (key === `send:${ECHO}`) return [[s.dly.gain, ident]];
  if (key.startsWith('send:')) { const sg = s.sends.get(key.slice(5)); return sg ? [[sg.gain, ident]] : []; }
  const i = ['eq.low', 'eq.mid', 'eq.high'].indexOf(key);
  if (i >= 0) return [[s.eq[i].gain, ident]];
  if (key === 'comp.threshold') return [[s.comp.threshold, ident]];
  if (key === 'width' && s.width) return [[s.width.side.gain, ident]];
  const mod = INST_MOD[key];
  if (mod) { const param = g.hosts.get(t.id)?.modParam(mod); return param ? [[param, ident]] : []; }
  return [];
}

/** Schedule one lane from `fromBeat` (heard at `atTime`) up to `untilBeat`. */
function scheduleLane(targets: ParamTarget[], pts: AutoPoint[], fallback: number, fromBeat: number, atTime: number, untilBeat: number, at: (beat: number) => number) {
  for (const [param, map] of targets) {
    param.cancelScheduledValues(atTime);
    param.setValueAtTime(map(autoValue(pts, fromBeat, fallback)), atTime);
    for (const pt of pts) if (pt.t > fromBeat && pt.t <= untilBeat) param.linearRampToValueAtTime(map(pt.v), at(pt.t));
    if (untilBeat < Infinity) param.linearRampToValueAtTime(map(autoValue(pts, untilBeat, fallback)), at(untilBeat));
  }
}

/**
 * Schedule automation from `fromBeat` (heard at `atTime`) up to `untilBeat`: volume and pan, every other parameter
 * in the registry (src/studio/mix/registry.ts) on tracks, buses and the master, and MIDI controller lanes.
 * Called at play start and at every loop wrap.
 */
export function scheduleAutomation(g: StudioGraph, p: Project, fromBeat: number, atTime: number, untilBeat: number, audible = audibleTracks(p)): void {
  const T = tempoOf(p);
  const base = T.secAt(fromBeat);
  const at = (beat: number) => atTime + (T.secAt(beat) - base);
  for (const t of p.tracks) {
    const s = g.strips.get(t.id);
    if (!s) continue;
    const lanes: [AudioParam | null, { t: number; v: number }[], number][] = [
      [audible.has(t.id) ? s.fader.gain : null, t.automation.volume, t.mix.volume],
      [s.pan ? s.pan.pan : null, t.automation.pan, t.mix.pan],
    ];
    for (const [param, pts, fallback] of lanes) {
      if (!param || !pts.length) continue;
      param.cancelScheduledValues(atTime);
      param.setValueAtTime(autoValue(pts, fromBeat, fallback), atTime);
      for (const pt of pts) if (pt.t > fromBeat && pt.t <= untilBeat) param.linearRampToValueAtTime(pt.v, at(pt.t));
      if (untilBeat < Infinity) param.linearRampToValueAtTime(autoValue(pts, untilBeat, fallback), at(untilBeat));
    }
    // 3.0 (Phase 10): every other automatable parameter of the track
    const owner: Owner = { kind: 'track', t };
    for (const [a, pts] of activeLanes(p, owner)) {
      if (a.id === 'volume' || a.id === 'pan') continue;
      scheduleLane(laneTargets(g, p, owner, a.id), pts, a.value, fromBeat, atTime, untilBeat, at);
    }
    // MIDI controller lanes (pitch bend in cents over the patch's bend range, mod wheel, aftertouch, expression as an
    // offset from full level) drive the host's modulation sources; the sustain pedal is applied to the notes (compile.ts)
    const host = g.hosts.get(t.id);
    if (!host) continue;
    const range = bendRange(t);
    const cc: [CcLane, 'bend' | 'mod' | 'at' | 'expr', (v: number) => number][] = [
      ['pb', 'bend', (v) => v * range * 100], ['mod', 'mod', (v) => v], ['at', 'at', (v) => v], ['expr', 'expr', (v) => v - 1],
    ];
    for (const [lane, name, map] of cc) {
      const pts = trackLane(t, lane);
      const param = pts ? host.modParam(name) : null;
      if (!pts || !param) continue;
      param.cancelScheduledValues(atTime);
      param.setValueAtTime(map(autoValue(pts, fromBeat, CC_DEFAULT[lane])), atTime);
      for (const pt of pts) if (pt.t > fromBeat && pt.t <= untilBeat) param.linearRampToValueAtTime(map(pt.v), at(pt.t));
      if (untilBeat < Infinity) param.linearRampToValueAtTime(map(autoValue(pts, untilBeat, CC_DEFAULT[lane])), at(untilBeat));
    }
  }
  const owners: Owner[] = [...(p.buses ?? []).map((b): Owner => ({ kind: 'bus', b })), { kind: 'master' }];
  for (const owner of owners) {
    for (const [a, pts] of activeLanes(p, owner)) scheduleLane(laneTargets(g, p, owner, a.id), pts, a.value, fromBeat, atTime, untilBeat, at);
  }
}

function playClick(g: StudioGraph, time: number, accent: boolean) {
  const { ctx } = g;
  const o = ctx.createOscillator();
  o.frequency.value = accent ? 1760 : 1175;
  const e = ctx.createGain();
  e.gain.setValueAtTime(0, time);
  e.gain.linearRampToValueAtTime(accent ? 0.6 : 0.35, time + 0.002);
  e.gain.exponentialRampToValueAtTime(0.0001, time + 0.06);
  o.connect(e); e.connect(g.click);
  o.start(time); o.stop(time + 0.08);
}

/**
 * Start a sound for one event at `time` seconds. `skipSec` starts audio regions part-way through; `limitSec` stops
 * audio that many seconds after `time` (the loop end in live playback).
 */
export function scheduleStudioEvent(g: StudioGraph, p: Project, ev: StudioEv, time: number, skipSec = 0, limitSec = Infinity): void {
  if (ev.kind === 'click') { playClick(g, time, ev.accent); return; }
  const host = g.hosts.get(ev.track);
  const s = g.strips.get(ev.track);
  if (!host || !s) return;
  // insert latency on the track's way to the master: start earlier by that much so it stays in time
  if (s.lead > 0) time = Math.max(0, time - s.lead);
  const T = tempoOf(p);
  if (ev.kind === 'note') {
    const { n, cents } = tunedNote(p, ev.n);
    host.note(n, time, Math.max(0.03, T.dur(ev.t, ev.d)), ev.d, T.bpmAt(ev.t), cents, ev.sing);
  } else if (ev.kind === 'hit') {
    host.hit(ev.h, time);
  } else if (ev.kind === 'audio' && ev.region === FREEZE_REGION) {
    // a frozen track's file starts `at` seconds into the song (leading silence is not stored)
    const fz = p.tracks.find((t) => t.id === ev.track)?.freeze;
    const buf = fz && cachedBuffer(fz.clipId);
    if (!fz || !buf) return;
    const wait = Math.max(0, fz.at - skipSec);
    const off = Math.max(0, skipSec - fz.at);
    const dur = Math.min(buf.duration - off, limitSec - wait);
    if (dur <= 0.001) return;
    const src = g.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(s.input);
    src.start(time + wait, off, dur);
  } else if (ev.kind === 'audio') {
    const tr = p.tracks.find((t) => t.id === ev.track);
    const r = tr?.regions.find((x) => x.id === ev.region);
    const a = r?.audio;
    if (!r || !a) return;
    const buf = cachedBuffer(a.clipId);
    if (!buf) return;
    const total = T.dur(ev.t, ev.d);
    const dur = Math.min(total - skipSec, limitSec);
    if (dur <= 0.01) return;
    const src = g.ctx.createBufferSource();
    src.buffer = buf;
    const env = g.ctx.createGain();
    const fi = Math.min(a.fadeIn, total / 2), fo = Math.min(a.fadeOut, total / 2);
    const gain = a.gain;
    // gain envelope in region time, shifted by skipSec
    const at = (x: number) => time + Math.max(0, x - skipSec);
    const shape = a.fadeShape && a.fadeShape !== 'linear' ? a.fadeShape : null;
    if (!shape) {
      env.gain.setValueAtTime(fi > 0 && skipSec < fi ? gain * (skipSec / fi) : gain, time);
      if (fi > 0 && skipSec < fi) env.gain.linearRampToValueAtTime(gain, at(fi));
      if (fo > 0) { env.gain.setValueAtTime(gain, Math.max(time, at(total - fo))); env.gain.linearRampToValueAtTime(0, at(total)); }
    } else {
      // 3.0 (Phase 9): shaped fades as gain curves, started part-way when playback starts inside a fade
      if (fi > 0 && skipSec < fi - 1e-3) env.gain.setValueCurveAtTime(fadeCurve(shape, true, gain, 64, skipSec / fi, 1), time, fi - skipSec);
      else env.gain.setValueAtTime(gain, time);
      if (fo > 0) {
        const from = Math.max(0, (skipSec - (total - fo)) / fo);
        if (from < 1 - 1e-3) env.gain.setValueCurveAtTime(fadeCurve(shape, false, gain, 64, from, 1), Math.max(time + Math.max(0, fi - skipSec) + 1e-4, at(total - fo)), fo * (1 - from));
      }
    }
    src.connect(env); env.connect(s.input);
    const off = a.offset + skipSec;
    if (off >= buf.duration) return;
    src.start(time, off, Math.min(dur, buf.duration - off));
    if (g.gate) {
      const now = g.ctx.currentTime;
      g.clips = g.clips.filter((c) => c.end > now);
      g.clips.push({
        track: ev.track, start: time, end: time + dur,
        stop: (at) => {
          const p = env.gain;
          if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(at); else { p.cancelScheduledValues(at); p.setValueAtTime(gain, at); }
          p.setTargetAtTime(0, at, 0.004);
          src.stop(at + 0.04);
        },
      });
    }
  }
}

/** A track to record into, from an input device (absent: the system default) and channel. */
export interface RecordTarget { trackId: string; deviceId?: string; channel?: 'stereo' | 'left' | 'right' }
export interface RecordResult {
  startBeat: number;
  loop: { start: number; end: number } | null;
  punch: { in: number; out: number } | null;
  takes: { trackId: string; channel?: 'stereo' | 'left' | 'right'; blob: Blob; latency: number }[];
}

// ------------------------------------------------------------------------------------------------ live engine

type Listener = () => void;

/** Beats the song can go on for after its last region while something is being recorded. */
const RUN_ON = 4000;

export class StudioEngine {
  private ctx: AudioContext | null = null;
  private graph: StudioGraph | null = null;
  private auditionGraph: StudioGraph | null = null;
  private auditionToken = 0;
  private project: Project | null = null;
  private events: StudioEv[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private cursor = 0;
  private segBeat = 0;
  private segTime = 0;
  private segments: { beat: number; time: number }[] = [];
  private pausedBeat = 0;
  /** everything before this beat has been scheduled (in the pass of the loop that is being scheduled) */
  private scheduledBeat = 0;
  private listeners = new Set<Listener>();
  playing = false;
  /**
   * 3.0 (Phase 17): live loops are playing instead of the song (playLive). They have a project of their own, which is
   * built as the performance goes on, so the transport is theirs: the playhead of the song stays where it is, seeking
   * does nothing, and pausing or stopping ends the performance (`end` is told at which beat of it). `sounds` holds
   * whatever may be played, so that a launch finds its samples and recordings ready; `busy` is called when something
   * else asks the transport to play or to go somewhere.
   */
  live: { sounds: Project; end: (beat: number) => void; busy: () => void } | null = null;
  /** where a track changes to something else while live loops play: what began before that beat ends there */
  private cuts: { track: string; beat: number }[] = [];
  /** the play surface is recording (runOn) */
  private byHand = false;
  /** instrument samples still rendering before playback can start: [done, total], or null */
  preparing: [number, number] | null = null;
  private prepSignal: { cancelled: boolean } | null = null;
  /**
   * The recording in progress: one MediaRecorder per input device (3.0, Phase 9: several armed tracks record at
   * once; tracks on one device take its left, right or both channels), and the loop range when loop recording.
   */
  recording: {
    targets: RecordTarget[];
    devices: Map<string, { recorder: MediaRecorder; stream: MediaStream; chunks: Blob[] }>;
    startBeat: number; startedAt: number; downbeat: number;
    loop: { start: number; end: number } | null;
    punch: { in: number; out: number } | null;
  } | null = null;
  monitor: { src: MediaStreamAudioSourceNode; gain: GainNode; stream: MediaStream } | null = null;
  latencyMs = 0;

  onChange(fn: Listener): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit() { for (const f of this.listeners) f(); }

  get loaded(): Project | null { return this.project; }

  /** The playhead of the song, in beats. */
  get position(): number { return this.live ? this.pausedBeat : this.beat; }

  /** The graph that is playing (null when the transport stands): sounds played by hand go through its strips. */
  get playingGraph(): StudioGraph | null { return this.playing ? this.graph : null; }

  /** The beat the transport is at: the song's, or the performance's while live loops play. */
  get beat(): number {
    if (!this.playing || !this.ctx || !this.project) return this.live ? 0 : this.pausedBeat;
    const now = this.ctx.currentTime;
    let seg = this.segments[0];
    if (!seg) return this.live ? 0 : this.pausedBeat;
    if (now < seg.time) return seg.beat; // count-in
    for (const s of this.segments) if (s.time <= now) seg = s;
    const T = tempoOf(this.project);
    return Math.max(0, T.beatAt(T.secAt(seg.beat) + (now - seg.time)));
  }

  /** Replace the project (after any edit). Playback continues; edits apply from the next unscheduled event. */
  setProject(p: Project): void {
    const prev = this.project;
    this.project = p;
    const retimed = !!prev && (prev.bpm !== p.bpm || prev.tempoMap !== p.tempoMap);
    const structural = !prev || retimed || prev.metronome.on !== p.metronome.on || prev.tracks !== p.tracks || prev.loop !== p.loop || prev.timeSig !== p.timeSig || prev.meterMap !== p.meterMap;
    if (structural) this.compile(p);
    // render instrument samples for new or changed notes in the background (notes fall back to neighbours meanwhile)
    if (this.playing && prev && prev.tracks !== p.tracks) void prepareProject(p);
    if (this.graph && this.playing && graphShape(p) !== this.graph.shape) {
      // routing or insert effects changed: the graph is rebuilt from the new plan (playback goes on from here)
      void this.start(this.beat);
      this.emit();
      return;
    }
    if (this.graph) {
      if (prev && prev.reverbSize !== p.reverbSize) this.graph.verb.buffer = impulse(this.graph.ctx, Math.max(0.6, p.reverbSize));
      applyMixToGraph(this.graph, p);
      if (this.playing && this.ctx && prev && prev.tracks !== p.tracks) {
        // re-arm automation from now on, and continue the event list from what has not been scheduled yet
        scheduleAutomation(this.graph, p, this.beat, this.ctx.currentTime + 0.01, this.loopEnd());
      }
      if (this.playing && structural) {
        if (retimed) { void this.start(prev ? this.positionIn(prev) : this.beat); return; }
        this.resume();
      }
    }
    this.emit();
  }

  /** Beats after the last region that are played: none, or as many as it takes while recording. */
  private get extra(): number { return this.recording || this.byHand ? RUN_ON : 0; }

  private compile(p: Project): void {
    this.events = compileEvents(p, { metronome: p.metronome.on, until: Math.max(projectEnd(p), p.loop.on ? p.loop.end : 0) + 64 + this.extra });
  }

  /** Go on with the event list from what has not been scheduled yet. */
  private resume(): void {
    this.cursor = this.events.findIndex((e) => e.t >= this.scheduledBeat - 1e-6);
    if (this.cursor < 0) this.cursor = this.events.length;
  }

  /** 3.0 (Phase 17): recording on the play surface starts or ends. Meanwhile the song goes on past its end, as it does for the microphone. */
  runOn(on: boolean): void {
    this.byHand = on;
    if (this.project && this.playing) { this.compile(this.project); this.resume(); }
  }

  /** Mastering assistant listening: A (the unmastered mix at matched loudness) and the mono check. */
  masterMonitor = { bypass: false, mono: false };
  setMasterMonitor(m: Partial<{ bypass: boolean; mono: boolean }>): void {
    this.masterMonitor = { ...this.masterMonitor, ...m };
    this.applyMonitor();
    this.emit();
  }
  private applyMonitor(): void {
    this.graph?.assist?.port.postMessage({ bypass: this.masterMonitor.bypass, mono: this.masterMonitor.mono });
  }

  private loopEnd(): number {
    const p = this.project!;
    return p.loop.on && p.loop.end > p.loop.start ? p.loop.end : Infinity;
  }

  /** Position measured with the tempo map of `p` (the project that was playing before an edit). */
  private positionIn(p: Project): number {
    const cur = this.project;
    this.project = p;
    const b = this.beat;
    this.project = cur;
    return b;
  }

  private beatToTime(beat: number): number {
    if (!this.project) return this.segTime;
    const T = tempoOf(this.project);
    return this.segTime + (T.secAt(beat) - T.secAt(this.segBeat));
  }

  /** Render the instrument samples the project needs; progress is published through `preparing`. */
  async prepare(p: Project): Promise<boolean> {
    if (this.prepSignal) this.prepSignal.cancelled = true;
    const signal = { cancelled: false };
    this.prepSignal = signal;
    await prepareProject(p, (done, total) => {
      if (signal.cancelled) return;
      const next: [number, number] | null = total && done < total ? [done, total] : null;
      if (next?.[0] !== this.preparing?.[0] || next?.[1] !== this.preparing?.[1]) { this.preparing = next; this.emit(); }
    }, signal);
    if (this.prepSignal === signal) { this.prepSignal = null; if (this.preparing) { this.preparing = null; this.emit(); } }
    return !signal.cancelled;
  }

  async preloadClips(): Promise<void> {
    const p = this.live?.sounds ?? this.project;
    if (!p) return;
    const ctx = await unlockAudio();
    for (const t of p.tracks) for (const r of t.regions) if (r.audio) await loadBuffer(r.audio.clipId, ctx).catch(() => null);
    for (const t of p.tracks) if (t.freeze) await loadBuffer(t.freeze.clipId, ctx).catch(() => null);
  }

  /** Start playback. `countInBars` plays clicks before `fromBeat` (used when recording). */
  async play(fromBeat?: number, countInBars = 0): Promise<void> {
    if (this.live) this.live.busy(); else await this.start(fromBeat, countInBars);
  }

  /**
   * 3.0 (Phase 17): play live loops from their first beat. `p` is the performance as a project (src/studio/live.ts);
   * setProject() brings it up to date while it goes on.
   */
  async playLive(p: Project, live: NonNullable<StudioEngine['live']>): Promise<void> {
    if (this.recording) throw new Error('Stop the recording first, then start the live loops.');
    this.pause();
    this.live = live;
    this.cuts = [];
    this.setProject(p);
    try { await this.start(0); } catch (e) { if (this.live === live) this.endLive(); throw e; }
  }

  /** Where tracks change to something else, in beats of the performance (all that are still to come). */
  setCuts(cuts: readonly { track: string; beat: number }[]): void { this.cuts = [...cuts]; }

  private endLive(): void {
    const live = this.live!, at = this.beat;
    this.halt();
    this.live = null;
    this.cuts = [];
    live.end(at);
    this.emit();
  }

  private async start(fromBeat?: number, countInBars = 0): Promise<void> {
    const p = this.project, live = this.live;
    if (!p) return;
    this.ctx = await unlockAudio();
    await this.preloadClips();
    if (!(await this.prepare(live?.sounds ?? p))) return; // a newer start took over
    if (this.live !== live) return; // the performance was ended while its sounds were made
    if (this.project !== p && this.project) return this.start(fromBeat, countInBars);
    if (parseAssistant(p.master.assistant)?.on) await masterModuleReady(this.ctx);
    if (this.playing) this.halt();
    if (this.extra) this.compile(p); // the click goes on after the last region
    const start = Math.max(0, fromBeat ?? this.pausedBeat);
    this.graph = buildGraph(this.ctx, p, this.ctx.destination, { meters: true, gate: !!live });
    this.applyMonitor();
    const T = tempoOf(p);
    const spb = 60 / T.bpmAt(start);
    const bar = meterOf(p).barAt(start).beats;
    const lead = countInBars * bar * spb;
    const t0 = this.ctx.currentTime + 0.08;
    for (let i = 0; i < countInBars * bar; i++) playClick(this.graph, t0 + i * spb, i % bar === 0);
    this.segBeat = start;
    this.segTime = t0 + lead;
    this.segments = [{ beat: start, time: this.segTime }];
    this.cursor = this.events.findIndex((e) => e.t >= start - 1e-6);
    if (this.cursor < 0) this.cursor = this.events.length;
    this.scheduledBeat = start;
    scheduleAutomation(this.graph, p, start, this.segTime, this.loopEnd());
    // audio regions already sounding at the start position
    const lim0 = this.loopEnd() < Infinity && start < this.loopEnd() ? T.secAt(this.loopEnd()) - T.secAt(start) : Infinity;
    for (const ev of this.events) {
      if (ev.kind === 'audio' && ev.t < start && ev.t + ev.d > start) scheduleStudioEvent(this.graph, p, ev, this.segTime, T.secAt(start) - T.secAt(ev.t), lim0);
    }
    this.playing = true;
    this.tick();
    this.timer = setInterval(() => this.tick(), 25);
    this.emit();
  }

  private tick() {
    if (!this.playing || !this.ctx || !this.project || !this.graph) return;
    const p = this.project;
    const horizon = this.ctx.currentTime + 0.25;
    const loopEnd = this.loopEnd();
    const end = loopEnd < Infinity ? loopEnd : projectEnd(p) + this.extra;
    if (this.cuts.length) this.cuts = this.cuts.filter((c) => {
      const at = this.beatToTime(c.beat);
      if (at > horizon) return true;
      this.cutTrack(c.track, Math.max(at, this.ctx!.currentTime));
      return false;
    });
    for (let guard = 0; guard < 4; guard++) {
      while (this.cursor < this.events.length) {
        const ev = this.events[this.cursor];
        if (ev.t >= end - 1e-6) break;
        const time = this.beatToTime(ev.t);
        if (time > horizon) { this.scheduledBeat = this.reached(ev.t, horizon); return; }
        if (time >= this.ctx.currentTime - 0.05) {
          const at = Math.max(time, this.ctx.currentTime);
          scheduleStudioEvent(this.graph, p, ev, at, 0, loopEnd < Infinity ? this.beatToTime(loopEnd) - at : Infinity);
        }
        this.cursor++;
      }
      const endTime = this.beatToTime(end);
      this.scheduledBeat = this.reached(end, horizon);
      if (loopEnd < Infinity && (!this.recording || this.recording.loop)) {
        if (endTime > horizon) return;
        this.segTime = endTime;
        this.segBeat = p.loop.start;
        this.segments.push({ beat: this.segBeat, time: this.segTime });
        if (this.segments.length > 8) this.segments.shift();
        this.cursor = this.events.findIndex((e) => e.t >= p.loop.start - 1e-6);
        if (this.cursor < 0) this.cursor = this.events.length;
        scheduleAutomation(this.graph, p, p.loop.start, this.segTime, loopEnd);
        // audio that started before the loop start (a frozen track's file, long audio regions) joins in part-way
        const T = tempoOf(p);
        const span = T.secAt(loopEnd) - T.secAt(p.loop.start);
        for (const ev of this.events) {
          if (ev.kind === 'audio' && ev.t < p.loop.start && ev.t + ev.d > p.loop.start) scheduleStudioEvent(this.graph, p, ev, this.segTime, T.secAt(p.loop.start) - T.secAt(ev.t), span);
        }
        continue;
      }
      if (!this.extra && this.ctx.currentTime > endTime + 2) this.stop();
      return;
    }
  }

  /**
   * How far the song has been scheduled: up to the horizon, or to `next` when that comes first. An edit made while it
   * plays goes on from here, so what it adds before the next event is heard in the same pass.
   */
  private reached(next: number, horizon: number): number {
    const T = tempoOf(this.project!);
    return Math.max(this.segBeat, Math.min(next, T.beatAt(T.secAt(this.segBeat) + Math.max(0, horizon - this.segTime)) + 2e-6));
  }

  /** End what a track is playing at `at` seconds (what starts then or later is left alone). */
  private cutTrack(id: string, at: number): void {
    const g = this.graph!;
    const t = Math.max(0, at - (g.strips.get(id)?.lead ?? 0));
    g.hosts.get(id)?.release(t);
    for (const c of g.clips) if (c.track === id && c.start < t - 1e-4 && c.end > t) { c.stop(t); c.end = t; }
  }

  private halt() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.graph && this.ctx) {
      const g = this.graph;
      const now = this.ctx.currentTime;
      g.master.gain.cancelScheduledValues(now);
      g.master.gain.setValueAtTime(g.master.gain.value, now);
      g.master.gain.linearRampToValueAtTime(0, now + 0.04);
      g.click.gain.setValueAtTime(0, now);
      setTimeout(() => g.dispose(), 90);
    }
    this.graph = null;
    this.playing = false;
  }

  pause(): void {
    if (this.live) { this.endLive(); return; }
    if (!this.playing) return;
    this.pausedBeat = this.position;
    this.halt();
    this.emit();
  }

  stop(): void {
    if (this.live) { this.endLive(); return; }
    this.halt();
    this.pausedBeat = this.project?.loop.on ? this.project.loop.start : 0;
    this.emit();
  }

  seek(beat: number): void {
    if (this.live) { this.live.busy(); return; }
    const b = Math.max(0, beat);
    if (this.playing) void this.play(b);
    else { this.pausedBeat = b; this.emit(); }
  }

  /** Peak level (0..1+) per track id plus 'master', for meters. */
  levels(): Record<string, number> {
    const out: Record<string, number> = {};
    const g = this.graph;
    if (!g) return out;
    const buf = new Float32Array(1024);
    const peak = (a: AnalyserNode) => {
      const n = Math.min(buf.length, a.fftSize);
      const view = buf.subarray(0, n);
      a.getFloatTimeDomainData(view);
      let m = 0;
      for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(view[i]));
      return m;
    };
    for (const [id, s] of g.strips) if (s.meter) out[id] = peak(s.meter);
    for (const [id, b] of g.buses) if (b.meter) out[id] = peak(b.meter);
    if (g.masterMeter) out.master = peak(g.masterMeter);
    return out;
  }

  /** Audition one note (MIDI pitch) or drum stroke (name) on a track, through that track's channel strip. */
  async preview(track: Track, pitch: number | string, p: Project): Promise<void> {
    const ctx = await unlockAudio();
    const ev: StudioEv = typeof pitch === 'string'
      ? { t: 0, kind: 'hit', track: track.id, h: { t: 0, s: pitch, v: 0.9 } }
      : { t: 0, kind: 'note', track: track.id, n: { t: 0, d: 0.5, p: pitch, v: 0.8 }, d: 0.5 };
    // rendered instruments need this one sample first (a few milliseconds to a quarter second)
    const probe: Track = { ...track, regions: [{ id: 'probe', name: '', start: 0, length: 1, ...(ev.kind === 'hit' ? { hits: [ev.h] } : ev.kind === 'note' ? { notes: [ev.n] } : {}) }] };
    if (track.patch?.engine === 'sampler') await Promise.all(patchSamples(track.patch).map((id) => loadSample(id).catch(() => null)));
    await samples.ensure(trackSpecs(probe, midiToHz(p.tonicMidi)));
    if (this.graph && this.playing && this.project && this.graph.strips.has(track.id)) {
      // while playing, audition through the live channel strip
      scheduleStudioEvent(this.graph, this.project, ev, ctx.currentTime + 0.01);
      return;
    }
    {
      // a small throwaway graph so previews use the track's own channel strip
      const g = buildGraph(ctx, { ...p, tracks: [track] }, ctx.destination);
      scheduleStudioEvent(g, { ...p, tracks: [track] }, ev, ctx.currentTime + 0.01);
      setTimeout(() => g.dispose(), 2500);
    }
  }

  /**
   * Audition a short phrase on a sound that need not be on any track (the sound browser and the instrument editor).
   * Times and lengths are in beats at 100 BPM. A new audition stops the previous one.
   */
  async audition(track: Track, phrase: { notes?: StudioNote[]; hits?: StudioHit[] }, p: Project): Promise<void> {
    const ctx = await unlockAudio();
    const probe: Track = {
      ...track, mix: { ...track.mix, mute: false, solo: false }, automation: { volume: [], pan: [] },
      regions: [{ id: 'probe', name: '', start: 0, length: 16, ...(phrase.notes?.length ? { notes: phrase.notes } : {}), ...(phrase.hits?.length ? { hits: phrase.hits } : {}) }],
    };
    const token = ++this.auditionToken;
    if (track.patch?.engine === 'sampler') await Promise.all(patchSamples(track.patch).map((id) => loadSample(id).catch(() => null)));
    await samples.ensure(trackSpecs(probe, midiToHz(p.tonicMidi)));
    if (token !== this.auditionToken) return; // a newer audition started while this one was loading
    this.auditionGraph?.dispose();
    const q: Project = { ...p, bpm: 100, tracks: [probe] };
    delete q.tempoMap;
    const g = buildGraph(ctx, q, ctx.destination);
    this.auditionGraph = g;
    const t0 = ctx.currentTime + 0.03, spb = 0.6;
    let end = 0;
    const evs = (phrase.notes ?? []).map((n) => ({ t: n.t, kind: 'note' as const, track: probe.id, n, d: n.d }));
    for (const e of isSinger(probe) ? singEvents(q, probe, evs, (b) => b * spb) : evs) { scheduleStudioEvent(g, q, e, t0 + e.t * spb); end = Math.max(end, e.t + e.d); }
    for (const h of phrase.hits ?? []) { scheduleStudioEvent(g, q, { t: h.t, kind: 'hit', track: probe.id, h }, t0 + h.t * spb); end = Math.max(end, h.t + 1); }
    setTimeout(() => { if (this.auditionGraph === g) { g.dispose(); this.auditionGraph = null; } }, (end * spb + 4) * 1000);
  }

  /** Stop an audition at once. */
  stopAudition(): void {
    this.auditionToken++;
    this.auditionGraph?.dispose();
    this.auditionGraph = null;
  }

  // ---------------------------------------------------------------- recording

  async startRecording(targets: RecordTarget[], fromBeat: number, countIn: boolean, mode: { loop?: boolean; punch?: boolean } = {}): Promise<void> {
    if (this.recording || !targets.length) return;
    if (this.live) throw new Error('Live loops are playing. Stop them first, then record.');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('Recording is not supported on this device.');
    const devices = new Map<string, { recorder: MediaRecorder; stream: MediaStream; chunks: Blob[] }>();
    try {
      for (const key of [...new Set(targets.map((t) => t.deviceId ?? ''))]) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { deviceId: key ? { exact: key } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } },
        });
        const recorder = new MediaRecorder(stream);
        const chunks: Blob[] = [];
        recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        devices.set(key, { recorder, stream, chunks });
      }
    } catch (e) {
      for (const d of devices.values()) d.stream.getTracks().forEach((t) => t.stop());
      throw e;
    }
    const p = this.project;
    const loop = mode.loop && p?.loop.on && p.loop.end > p.loop.start ? { start: p.loop.start, end: p.loop.end } : null;
    const punch = !loop && mode.punch && p && p.loop.end > p.loop.start ? { in: p.loop.start, out: p.loop.end } : null;
    const bars = countIn ? 1 : 0;
    this.recording = { targets, devices, startBeat: fromBeat, startedAt: 0, downbeat: 0, loop, punch };
    await this.play(fromBeat, bars);
    const ctx = this.ctx!;
    const waitMs = Math.max(0, (this.segTime - ctx.currentTime) * 1000);
    await new Promise((r) => setTimeout(r, waitMs));
    if (!this.recording) { for (const d of devices.values()) d.stream.getTracks().forEach((t) => t.stop()); return; }
    for (const d of devices.values()) d.recorder.start(250);
    this.recording.startedAt = ctx.currentTime;
    this.recording.downbeat = this.segTime;
    this.emit();
  }

  /**
   * Stop recording. Resolves with each target's recording, or null if nothing was captured. `startBeat` is where
   * clip time 0 lands (corrected for timer jitter); `latency` is each device's input latency to skip.
   */
  async stopRecording(): Promise<RecordResult | null> {
    const rec = this.recording;
    if (!rec) return null;
    const blobs = new Map<string, Blob>();
    for (const [key, d] of rec.devices) {
      const done = new Promise<void>((resolve) => { d.recorder.onstop = () => resolve(); });
      if (d.recorder.state !== 'inactive') d.recorder.stop();
      else d.recorder.onstop?.(new Event('stop'));
      await done;
      d.stream.getTracks().forEach((t) => t.stop());
      if (d.chunks.length) blobs.set(key, new Blob(d.chunks, { type: d.recorder.mimeType || 'audio/webm' }));
    }
    this.recording = null;
    this.pause();
    if (!blobs.size) return null;
    // the recorders started a little after the downbeat (timer jitter); input latency delays what they heard
    const late = Math.max(0, rec.startedAt - rec.downbeat);
    const T = this.project ? tempoOf(this.project) : null;
    const startBeat = T ? T.beatAt(T.secAt(rec.startBeat) + late) : rec.startBeat;
    const takes = rec.targets.flatMap((t) => {
      const blob = blobs.get(t.deviceId ?? '');
      if (!blob) return [];
      const ms = latencyFor(t.deviceId) ?? this.latencyMs;
      return [{ trackId: t.trackId, channel: t.channel, blob, latency: Math.max(0, ms / 1000) }];
    });
    return { startBeat, loop: rec.loop, punch: rec.punch, takes };
  }

  async setMonitoring(on: boolean, deviceId?: string): Promise<void> {
    if (!on) {
      if (this.monitor) { this.monitor.src.disconnect(); this.monitor.gain.disconnect(); this.monitor.stream.getTracks().forEach((t) => t.stop()); }
      this.monitor = null;
      this.emit();
      return;
    }
    const ctx = await unlockAudio();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const src = ctx.createMediaStreamSource(stream);
    const gain = ctx.createGain(); gain.gain.value = 0.9;
    src.connect(gain); gain.connect(ctx.destination);
    this.monitor = { src, gain, stream };
    this.emit();
  }

  /** Estimated output latency of this device, in ms (shown as the default offset). */
  async deviceLatencyMs(): Promise<number> {
    const ctx = await unlockAudio();
    return Math.round(((ctx.baseLatency || 0) + ((ctx as AudioContext & { outputLatency?: number }).outputLatency || 0)) * 1000);
  }
}

export const studioEngine = new StudioEngine();

// ------------------------------------------------------------------------------------------------ offline render

export interface RenderOpts {
  sampleRate?: number;
  /** render only this track (stem); master processing is bypassed */
  onlyTrack?: string;
  /** extra seconds after the last event for reverb/delay tails */
  tail?: number;
  onProgress?: (f: number) => void;
  /** 3.0 (Phase 11): include the mastering assistant (default true; exports run it in the export worker instead) */
  assistant?: boolean;
  /** 3.0 (Phase 11): render only this beat range (the song before it still plays into it: tails, long notes) */
  range?: { start: number; end: number };
  /** 3.0 (Phase 11): stop the render; the promise rejects with an AbortError */
  signal?: AbortSignal;
  /** 3.0 (Phase 11): render these tracks only and take the sum at the master bus input (parallel rendering) */
  part?: { tracks: Set<string>; length: number };
  /** 3.0 (Phase 11): render this track before its pan and fader (freezing) */
  freeze?: string;
}

/**
 * Silence rendered before the song and cut off afterwards. Web Audio compressors (every strip, the master
 * compressor and the limiter) start out fully compressed and release from there, so without it the first notes of
 * an export faded in over a fraction of a second. It also leaves room for look-ahead compensation on the first note.
 */
const PRE_ROLL = 0.5;

const abortError = () => new DOMException('The render was cancelled.', 'AbortError');

/** Seconds a render of `p` lasts (song or range end plus the effect tails). */
export function renderLength(p: Project, opts: Pick<RenderOpts, 'tail' | 'range' | 'onlyTrack' | 'freeze'> = {}): number {
  const T = tempoOf(p);
  const endBeat = opts.range ? opts.range.end : projectEnd(p);
  const bpm0 = T.bpmAt(0);
  const only = opts.freeze ?? opts.onlyTrack;
  // room for the instruments' own delay and reverb tails, beyond the default 3 s
  const buses = opts.freeze ? 0 : Math.max(0, rackTail(p.master.inserts, bpm0, fxTail), ...(p.buses ?? []).map((b) => rackTail(b.inserts, bpm0, fxTail)));
  const fx = buses + Math.max(0, ...p.tracks.filter((t) => !only || t.id === only).map((t) => (t.patch ? fxTail(t.patch.params, bpm0) : 0) + rackTail(t.inserts, bpm0, fxTail)));
  return T.secAt(endBeat) + (opts.tail ?? Math.min(20, Math.max(3, fx + 0.5)));
}

async function loadClips(p: Project, ctx: BaseAudioContext): Promise<void> {
  for (const t of p.tracks) {
    for (const r of t.regions) if (r.audio) await loadBuffer(r.audio.clipId, ctx).catch(() => null);
    if (t.freeze) await loadBuffer(t.freeze.clipId, ctx).catch(() => null);
  }
}

/** Run an offline context to the end, or reject when the signal aborts (the context is then left suspended). */
async function runOffline(ctx: OfflineAudioContext, signal?: AbortSignal): Promise<AudioBuffer> {
  if (!signal) return ctx.startRendering();
  if (signal.aborted) throw abortError();
  const aborted = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(abortError()), { once: true }));
  return Promise.race([ctx.startRendering(), aborted]);
}

/** Drop the pre-roll (and, for a range, the song before it). */
function cut(ctx: BaseAudioContext, rendered: AudioBuffer, fromSec: number): AudioBuffer {
  const sr = rendered.sampleRate;
  const skip = Math.min(rendered.length - 1, Math.round((PRE_ROLL + fromSec) * sr));
  const buf = ctx.createBuffer(rendered.numberOfChannels, Math.max(1, rendered.length - skip), sr);
  for (let c = 0; c < rendered.numberOfChannels; c++) buf.copyToChannel(rendered.getChannelData(c).subarray(skip), c);
  return buf;
}

export async function renderProject(p0: Project, opts: RenderOpts = {}): Promise<AudioBuffer> {
  const sr = opts.sampleRate ?? 44100;
  // freezing renders the track as if it were not frozen, and on its own (the freeze point is before its pan, so no
  // bus or other track is involved); a group of a parallel render builds only its own tracks (every bus stays)
  const p: Project = opts.freeze
    ? { ...p0, tracks: p0.tracks.filter((t) => t.id === opts.freeze).map((t) => ({ ...t, freeze: undefined })), buses: [] }
    : opts.part ? { ...p0, tracks: p0.tracks.filter((t) => opts.part!.tracks.has(t.id)) } : p0;
  const T = tempoOf(p);
  const total = opts.part?.length ?? renderLength(p, opts);
  await prepareProject(p);
  if (opts.signal?.aborted) throw abortError();
  const OAC: typeof OfflineAudioContext = (globalThis as unknown as { OfflineAudioContext: typeof OfflineAudioContext }).OfflineAudioContext;
  const ctx = new OAC(2, Math.ceil((total + PRE_ROLL) * sr), sr);
  await loadClips(p, ctx);
  const single = opts.freeze ?? opts.onlyTrack;
  const stem = !!single || !!opts.part;
  const assistant = !stem && opts.assistant !== false && !!parseAssistant(p.master.assistant)?.on && (await masterModuleReady(ctx));
  const g = buildGraph(ctx, p, ctx.destination, { masterFx: !stem, assistant });
  // mute and solo come from the whole project (a solo in another group silences this one)
  const audible = single ? new Set([single]) : opts.part ? new Set([...audibleTracks(p0)].filter((id) => opts.part!.tracks.has(id))) : audibleTracks(p);
  if (stem) applyMixToGraph(g, p, { masterFx: false, ramp: 0, force: audible });
  if (opts.part) {
    // the group's share of the mix, taken where every track and bus meets: the master bus input (Room and Echo included)
    g.bus.disconnect();
    g.bus.connect(ctx.destination);
  }
  if (opts.freeze) {
    // the signal before the pan: instrument, inserts, channel EQ, saturation and compressor
    const s = g.strips.get(opts.freeze);
    if (s) { s.comp.disconnect(); s.comp.connect(ctx.destination); s.lead = s.rack?.latency ?? 0; }
  }
  scheduleAutomation(g, p, 0, PRE_ROLL, Infinity, audible);
  const endBeat = opts.range?.end ?? Infinity;
  const events = compileEvents(p, { onlyTrack: single }).filter((e) => e.kind !== 'click' && e.t < endBeat && audible.has((e as { track: string }).track));
  const times = events.map((e) => PRE_ROLL + T.secAt(e.t));
  let cursor = 0;
  const until = (sec: number) => {
    while (cursor < events.length && times[cursor] < sec) { scheduleStudioEvent(g, p, events[cursor], times[cursor]); cursor++; }
  };
  const step = 4, end = total + PRE_ROLL;
  if (end > step * 2) {
    let at = step;
    const onSuspend = () => {
      if (opts.signal?.aborted) return; // stays suspended; runOffline has rejected
      until(at + step + 1);
      opts.onProgress?.(Math.min(0.99, at / end));
      at += step;
      if (at < end - 1) ctx.suspend(at).then(onSuspend, () => until(Infinity));
      void ctx.resume();
    };
    ctx.suspend(at).then(onSuspend, () => until(Infinity));
    until(step + 1);
  } else until(Infinity);
  const rendered = await runOffline(ctx, opts.signal);
  const buf = cut(ctx, rendered, opts.range && !opts.part ? T.secAt(opts.range.start) : 0);
  opts.onProgress?.(1);
  return buf;
}

/**
 * The full mix, rendered in parallel where the routing allows (3.0, Phase 11): groups of tracks render in their own
 * offline contexts (each on its own audio thread), their sums are added, and the master section runs once over the
 * total. Falls back to one render for a range, a single group, or one processor.
 */
export async function renderMix(p: Project, opts: RenderOpts & { parallel?: number } = {}): Promise<AudioBuffer> {
  const sr = opts.sampleRate ?? 44100;
  const total = renderLength(p, opts);
  const bytes = (total + PRE_ROLL) * sr * 2 * 4;
  // each context holds its own stereo float buffer: keep the extra renders within about 400 MB
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  const max = opts.parallel ?? Math.max(1, Math.min(6, cores - 1, Math.floor(400e6 / bytes)));
  const groups = opts.range ? null : partitionTracks(p, max);
  if (!groups) return renderProject(p, opts);
  const progress = groups.map(() => 0);
  const parts = await Promise.all(groups.map((ids, i) => renderProject(p, {
    ...opts, onProgress: (f) => { progress[i] = f; opts.onProgress?.(0.9 * progress.reduce((a, b) => a + b, 0) / groups.length); },
    part: { tracks: new Set(ids), length: total },
  })));
  if (opts.signal?.aborted) throw abortError();
  // the master pass: the summed groups through the master inserts, EQ, compressor, limiter, gain and the assistant
  const OAC: typeof OfflineAudioContext = (globalThis as unknown as { OfflineAudioContext: typeof OfflineAudioContext }).OfflineAudioContext;
  const len = parts[0].length;
  const ctx = new OAC(2, Math.ceil(PRE_ROLL * sr) + len, sr);
  const sum = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = sum.getChannelData(c);
    for (const part of parts) {
      const x = part.getChannelData(Math.min(c, part.numberOfChannels - 1));
      for (let i = 0; i < len; i++) d[i] += x[i];
    }
  }
  const masterOnly: Project = { ...p, tracks: [], buses: [] };
  const assistant = opts.assistant !== false && !!parseAssistant(p.master.assistant)?.on && (await masterModuleReady(ctx));
  const g = buildGraph(ctx, masterOnly, ctx.destination, { assistant });
  g.bus.gain.value = 1; // the groups already carry the master bus headroom
  scheduleAutomation(g, masterOnly, 0, PRE_ROLL, Infinity, new Set());
  const src = ctx.createBufferSource();
  src.buffer = sum;
  src.connect(g.bus);
  src.start(PRE_ROLL);
  const rendered = await runOffline(ctx, opts.signal);
  opts.onProgress?.(1);
  return cut(ctx, rendered, 0);
}

/** Trim leading and trailing silence (below -100 dBFS): first sample, and the kept channels. */
function trimSilence(buf: AudioBuffer): { at: number; channels: Float32Array[] } {
  const ch = [0, 1].map((c) => buf.getChannelData(Math.min(c, buf.numberOfChannels - 1)));
  const quiet = 1e-5;
  let a = 0, b = buf.length - 1;
  while (a < buf.length && Math.abs(ch[0][a]) < quiet && Math.abs(ch[1][a]) < quiet) a++;
  while (b > a && Math.abs(ch[0][b]) < quiet && Math.abs(ch[1][b]) < quiet) b--;
  // keep a few ms before the first sound so nothing is cut short
  a = Math.max(0, a - Math.round(buf.sampleRate * 0.005));
  if (a >= buf.length) return { at: 0, channels: [new Float32Array(1), new Float32Array(1)] };
  return { at: a / buf.sampleRate, channels: ch.map((c) => c.slice(a, b + 1)) };
}

/**
 * Freeze a track (3.0, Phase 11): render its instrument, inserts and channel processing at the playback sample rate,
 * store the file as a clip (32-bit float WAV, silence trimmed) and return the track's new freeze field.
 */
export async function freezeTrack(p: Project, trackId: string, opts: { onProgress?: (f: number) => void; signal?: AbortSignal; sampleRate?: number } = {}): Promise<NonNullable<Track['freeze']>> {
  const t = p.tracks.find((x) => x.id === trackId);
  if (!t) throw new Error('No such track.');
  const sampleRate = opts.sampleRate ?? (await unlockAudio()).sampleRate;
  const buf = await renderProject(p, { freeze: trackId, sampleRate, onProgress: opts.onProgress, signal: opts.signal });
  const { at, channels } = trimSilence(buf);
  const clipId = `frz_${trackId}_${freezeKey(p, t)}`;
  const wav = new Blob([encodeWav(channels, sampleRate, 32)], { type: 'audio/wav' });
  await putClip(clipId, wav);
  const keep = new AudioBuffer({ numberOfChannels: 2, length: channels[0].length, sampleRate });
  keep.copyToChannel(channels[0] as Float32Array<ArrayBuffer>, 0);
  keep.copyToChannel(channels[1] as Float32Array<ArrayBuffer>, 1);
  cacheBuffer(clipId, keep);
  return { clipId, key: freezeKey(p, t), at, dur: channels[0].length / sampleRate };
}
