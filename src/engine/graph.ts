// Audio graph for a song (shared by live playback and offline rendering) and event scheduling.
import type { MixChannel, MixId, Song } from '../generate/types';
import { MIX_IDS } from '../generate/types';
import { gamakaCurve } from '../generate/gamaka';
import { getInstrument, type VoiceCtx } from './voices';
import { playStroke, type DrumCtx } from './drums';
import { tanpuraPluck } from './tanpura';
import { midiToHz } from '../theory/swaras';
import { seededRandom } from './seeded';

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
export function noiseBuffer(ctx: BaseAudioContext, seed = 0x5eed): AudioBuffer {
  let b = seed === 0x5eed ? noiseCache.get(ctx) : undefined;
  if (!b) {
    b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const d = b.getChannelData(0);
    const rnd = seededRandom(seed);
    for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
    if (seed === 0x5eed) noiseCache.set(ctx, b);
  }
  return b;
}

export function impulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  const pre = Math.floor(ctx.sampleRate * 0.018);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    const rnd = seededRandom(0x1a7e + c);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const x = (i - pre) / (len - pre);
      const k = 0.15 + 0.8 * x; // darker as it decays
      lp = lp + (1 - k) * ((rnd() * 2 - 1) - lp);
      d[i] = lp * Math.pow(1 - x, 2.2) * (c ? 0.95 : 1);
    }
  }
  return buf;
}

export interface Channel { input: GainNode; gain: GainNode; pan: StereoPannerNode | null; send: GainNode }

export interface Graph {
  ctx: BaseAudioContext;
  master: GainNode;
  analyser: AnalyserNode | null;
  channels: Record<MixId, Channel>;
  noise: AudioBuffer;
  disconnect: () => void;
}

export function createGraph(ctx: BaseAudioContext, song: Song, destination: AudioNode = ctx.destination, withAnalyser = false): Graph {
  const master = ctx.createGain();
  master.gain.value = 0.9;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 8;
  comp.ratio.value = 3;
  comp.attack.value = 0.008;
  comp.release.value = 0.22;
  const bus = ctx.createGain();
  bus.gain.value = 0.8;
  const verb = ctx.createConvolver();
  verb.buffer = impulse(ctx, Math.max(0.8, song.reverbSize));
  const verbIn = ctx.createGain();
  verbIn.gain.value = 1;
  const verbOut = ctx.createGain();
  verbOut.gain.value = 0.55;
  verbIn.connect(verb);
  verb.connect(verbOut);
  verbOut.connect(bus);
  bus.connect(comp);
  comp.connect(master);
  let analyser: AnalyserNode | null = null;
  if (withAnalyser && 'createAnalyser' in ctx) {
    analyser = (ctx as AudioContext).createAnalyser();
    analyser.fftSize = 1024;
    master.connect(analyser);
  }
  master.connect(destination);
  const channels = {} as Record<MixId, Channel>;
  for (const id of MIX_IDS) {
    const input = ctx.createGain();
    const gain = ctx.createGain();
    const send = ctx.createGain();
    let pan: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === 'function') {
      pan = ctx.createStereoPanner();
      input.connect(pan);
      pan.connect(gain);
    } else input.connect(gain);
    gain.connect(bus);
    gain.connect(send);
    send.connect(verbIn);
    channels[id] = { input, gain, pan, send };
  }
  const g: Graph = {
    ctx,
    master,
    analyser,
    channels,
    noise: noiseBuffer(ctx),
    disconnect: () => {
      try { master.disconnect(); } catch { /* already gone */ }
    },
  };
  applyMix(g, song.mix);
  return g;
}

export function applyMix(g: Graph, mix: Record<MixId, MixChannel>, ramp = 0.03): void {
  const anySolo = MIX_IDS.some((id) => mix[id]?.solo);
  const now = 'currentTime' in g.ctx ? g.ctx.currentTime : 0;
  for (const id of MIX_IDS) {
    const m = mix[id];
    const ch = g.channels[id];
    if (!m || !ch) continue;
    const audible = !m.mute && (!anySolo || m.solo);
    ch.gain.gain.setTargetAtTime(audible ? m.gain : 0, now, ramp);
    ch.send.gain.setTargetAtTime(m.reverb, now, ramp);
    if (ch.pan) ch.pan.pan.setTargetAtTime(m.pan, now, ramp);
  }
}

export type Ev =
  | { t: number; kind: 'note'; track: number; i: number }
  | { t: number; kind: 'hit'; i: number }
  | { t: number; kind: 'drone'; i: number };

export function buildEvents(song: Song): Ev[] {
  const ev: Ev[] = [];
  song.tracks.forEach((tr, ti) => tr.notes.forEach((n, i) => ev.push({ t: n.t, kind: 'note', track: ti, i })));
  song.hits.forEach((h, i) => ev.push({ t: h.t, kind: 'hit', i }));
  song.drone.forEach((d, i) => ev.push({ t: d.t, kind: 'drone', i }));
  ev.sort((a, b) => a.t - b.t);
  return ev;
}

export function scheduleEvent(g: Graph, song: Song, ev: Ev, time: number): void {
  const spb = 60 / song.bpm;
  if (ev.kind === 'note') {
    const tr = song.tracks[ev.track];
    const n = tr.notes[ev.i];
    const inst = getInstrument(tr.instrument);
    const sec = Math.max(0.03, n.d * spb);
    const v: VoiceCtx = { ctx: g.ctx, out: g.channels[tr.id].input, noise: g.noise };
    inst.play(v, { t: time, dur: sec, freq: midiToHz(song.tonicMidi + n.p + inst.octave), vel: n.v, curve: gamakaCurve(n, sec) });
  } else if (ev.kind === 'hit') {
    const h = song.hits[ev.i];
    const v: DrumCtx = { ctx: g.ctx, out: g.channels.perc.input, noise: g.noise, tonicHz: midiToHz(song.tonicMidi) };
    playStroke(v, h.s, time, h.v);
  } else {
    const d = song.drone[ev.i];
    tanpuraPluck({ ctx: g.ctx, out: g.channels.drone.input, noise: g.noise }, time, midiToHz(song.tonicMidi - 12 + d.p), d.v);
  }
}

export function songSeconds(song: Song): number {
  return (song.lengthBeats * 60) / song.bpm;
}
