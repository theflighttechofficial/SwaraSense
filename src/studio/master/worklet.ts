// 3.0 (Phase 11): the mastering assistant as an AudioWorklet processor. It runs the same MasterChain as the export
// (src/studio/master/dsp.ts), so playback and the exported file go through one kernel. Settings arrive with the node
// (processorOptions, so an offline render has them from its first sample) and later through the port.
import { MasterChain, parseAssistant } from './dsp';

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor { readonly port: MessagePort; constructor(options?: unknown); }

interface Msg { settings?: unknown; bypass?: boolean; mono?: boolean }

class SwaraMaster extends AudioWorkletProcessor {
  private chain: MasterChain | null = null;
  private bypass = false;
  private mono = false;
  constructor(options?: { processorOptions?: Msg }) {
    super(options);
    this.apply(options?.processorOptions ?? {});
    this.port.onmessage = (e: MessageEvent<Msg>) => this.apply(e.data);
  }
  private apply(m: Msg): void {
    if (m.settings !== undefined) {
      const s = parseAssistant(m.settings);
      this.chain = s && s.on ? new MasterChain(s, sampleRate) : null;
    }
    if (m.bypass !== undefined) this.bypass = m.bypass;
    if (m.mono !== undefined) this.mono = m.mono;
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (!out?.length) return true;
    const L = out[0], R = out[1] ?? out[0];
    const inp = inputs[0];
    if (inp?.length) { L.set(inp[0]); R.set(inp[1] ?? inp[0]); } else { L.fill(0); R.fill(0); }
    if (this.chain) {
      this.chain.bypass = this.bypass;
      this.chain.mono = this.mono;
      this.chain.process(L, R);
    } else if (this.mono) {
      for (let i = 0; i < L.length; i++) { const m = (L[i] + R[i]) / 2; L[i] = m; R[i] = m; }
    }
    return true;
  }
}

registerProcessor('swara-master', SwaraMaster);
