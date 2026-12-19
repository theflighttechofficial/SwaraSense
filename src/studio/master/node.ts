// 3.0 (Phase 11): loading the mastering worklet into an audio context and making its node.
import workletUrl from './worklet.ts?worker&url';

const ready = new WeakMap<BaseAudioContext, Promise<boolean>>();

/** Load the worklet module once per context. Resolves false where AudioWorklet is missing (the chain is then skipped). */
export function ensureMasterModule(ctx: BaseAudioContext): Promise<boolean> {
  let p = ready.get(ctx);
  if (!p) {
    p = ctx.audioWorklet ? ctx.audioWorklet.addModule(workletUrl).then(() => true, () => false) : Promise.resolve(false);
    ready.set(ctx, p);
  }
  return p;
}

const loaded = new WeakSet<BaseAudioContext>();
/** Mark a context whose module finished loading (buildGraph is synchronous and checks this). */
export async function masterModuleReady(ctx: BaseAudioContext): Promise<boolean> {
  const ok = await ensureMasterModule(ctx);
  if (ok) loaded.add(ctx);
  return ok;
}
export const hasMasterModule = (ctx: BaseAudioContext) => loaded.has(ctx);

export type MasterNode = AudioWorkletNode & { last?: string };

export function createMasterNode(ctx: BaseAudioContext, settings: unknown): MasterNode {
  const node = new AudioWorkletNode(ctx, 'swara-master', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', processorOptions: { settings } }) as MasterNode;
  node.last = JSON.stringify(settings ?? null);
  return node;
}

/** Send new settings to a running node (only when they changed). */
export function updateMasterNode(node: MasterNode, settings: unknown): void {
  const s = JSON.stringify(settings ?? null);
  if (s === node.last) return;
  node.last = s;
  node.port.postMessage({ settings });
}
