// Live capture for the in-browser audio checks: plays a project and records what nodes of the running graph put out.
// An AudioWorklet numbers every block with the context's own frame count, so the capture is exact to the sample whatever
// the main thread is doing (a ScriptProcessor's block times jitter, which reads as clicks between its blocks).
import { unlockAudio } from '../engine/context';
import { studioEngine, type StudioGraph } from './engine';
import type { Project } from './model';

const BLOCK = 4096;
const CODE = `registerProcessor('swara-capture', class extends AudioWorkletProcessor {
  constructor(o) { super(); this.n = 0; this.f = 0; this.b = Array.from({ length: o.processorOptions.channels }, () => new Float32Array(${BLOCK})); }
  process(inputs) {
    const n = this.n, one = inputs.length === 1;
    if (!n) this.f = currentFrame;
    this.b.forEach((b, c) => {
      const x = one ? inputs[0][c] || inputs[0][0] : inputs[c][0];
      if (x) b.set(x, n); else b.fill(0, n, n + 128);
    });
    this.n = n + 128;
    if (this.n >= ${BLOCK}) { this.port.postMessage({ f: this.f, x: this.b.map((b) => b.slice()) }); this.n = 0; }
    return true;
  }
});`;

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();
function loadCapture(ctx: AudioContext): Promise<void> {
  let p = loaded.get(ctx);
  if (!p) {
    const url = URL.createObjectURL(new Blob([CODE], { type: 'text/javascript' }));
    p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    loaded.set(ctx, p);
  }
  return p;
}

export interface Capture {
  /** left and right of one node, or one channel for each of several */
  x: Float32Array[];
  /** the sample where beat 0 is heard (from the engine's start time) */
  start: number;
}

/**
 * Capture live playback for `sec` seconds: `begin` starts it (and may go on doing things while it plays). `taps` names
 * the nodes to listen to: one in stereo, or several with their channels mixed to one each.
 */
export async function capture(begin: () => Promise<unknown>, sec: number, taps: (g: StudioGraph) => AudioNode[]): Promise<Capture> {
  const ctx = await unlockAudio();
  await loadCapture(ctx);
  const eng = studioEngine as unknown as { graph: StudioGraph | null; segTime: number };
  await begin();
  const from = taps(eng.graph!), many = from.length > 1, channels = many ? from.length : 2;
  const node = new AudioWorkletNode(ctx, 'swara-capture', { numberOfInputs: from.length, numberOfOutputs: 1, channelCount: many ? 1 : 2, channelCountMode: 'explicit', processorOptions: { channels } });
  const blocks: { f: number; x: Float32Array[] }[] = [];
  node.port.onmessage = (e) => blocks.push(e.data);
  const sink = ctx.createGain(); sink.gain.value = 0;
  from.forEach((n, i) => n.connect(node, 0, i));
  node.connect(sink); sink.connect(ctx.destination);
  const beat0 = eng.segTime;
  await new Promise((r) => setTimeout(r, sec * 1000));
  studioEngine.stop();
  for (const n of from) { try { n.disconnect(node); } catch { /* the graph is gone with the transport */ } }
  node.disconnect(); sink.disconnect();
  node.port.onmessage = null;
  const first = blocks[0]?.f ?? 0;
  const len = blocks.length ? blocks[blocks.length - 1].f - first + BLOCK : 0;
  const x = Array.from({ length: channels }, () => new Float32Array(len));
  for (const b of blocks) b.x.forEach((y, c) => x[c].set(y, b.f - first));
  return { x, start: Math.max(0, Math.round(beat0 * ctx.sampleRate) - first) };
}

/** Play a project live for `sec` seconds and capture what a node of its graph puts out (the master, by default). */
export function captureLive(p: Project, sec: number, tap: (g: StudioGraph) => AudioNode = (g) => g.master): Promise<Capture> {
  return capture(async () => { studioEngine.setProject(p); await studioEngine.play(0); }, sec, (g) => [tap(g)]);
}
