// Time-stretch and pitch-shift with Signalsmith Stretch (MIT; signalsmith-stretch 1.3.2, WASM in an AudioWorklet),
// loaded on demand so the main bundle does not carry it. 3.0, Phase 9, FEATURES.md F9.1.
//
// Every stretch is rendered in an OfflineAudioContext and the result is stored as a clip, so live playback and the
// offline render play the same samples (CLAUDE.md invariant 8) and a project keeps its result (invariant 4).
import type { TimeSegment } from './warp';

export interface StretchOpts {
  /** pitch shift in semitones */
  semis?: number;
  /** keep formants (vowel colour) when shifting a voice */
  formant?: boolean;
}

type StretchNode = AudioWorkletNode & {
  addBuffers(chs: Float32Array[]): Promise<number>;
  schedule(o: Record<string, unknown>): Promise<void>;
  latency(): Promise<number>;
};
type Factory = (ctx: BaseAudioContext, opts?: AudioWorkletNodeOptions) => Promise<StretchNode>;

let factory: Promise<Factory> | null = null;
const load = (): Promise<Factory> => (factory ??= import('signalsmith-stretch').then((m) => (m as unknown as { default: Factory }).default));

/**
 * Render `channels` (at `sr`) through the stretcher: output second `seg.o` reads the source from `seg.i` at speed
 * `seg.rate`, until the next segment. `length` is the output length in seconds.
 */
export async function renderStretch(channels: Float32Array[], sr: number, segments: TimeSegment[], length: number, opts: StretchOpts = {}): Promise<Float32Array[]> {
  const make = await load();
  const OAC: typeof OfflineAudioContext = (globalThis as unknown as { OfflineAudioContext: typeof OfflineAudioContext }).OfflineAudioContext;
  const n = channels.length;
  // probe the stretcher's latency once in a tiny context, then pre-roll by it so the first output is not lost
  const pre = 0.25;
  const total = Math.ceil((length + pre) * sr) + 128;
  const ctx = new OAC(n, total, sr);
  const node = await make(ctx, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [n] });
  node.connect(ctx.destination);
  await node.addBuffers(channels.map((c) => c.slice()));
  const semis = opts.semis ?? 0;
  const common = { active: true, semitones: semis, formantCompensation: !!opts.formant && semis !== 0, formantBaseHz: opts.formant ? 0 : 100 };
  // before the first output second the stretcher reads silence before the clip, at the first speed
  const first = segments[0] ?? { o: 0, i: 0, rate: 1 };
  await node.schedule({ ...common, output: 0, input: first.i - (first.o + pre) * first.rate, rate: first.rate });
  for (const g of segments) await node.schedule({ ...common, output: g.o + pre, input: g.i, rate: g.rate });
  const out = await ctx.startRendering();
  const skip = Math.round(pre * sr);
  const len = Math.max(1, Math.round(length * sr));
  return Array.from({ length: n }, (_, c) => out.getChannelData(c).slice(skip, skip + len));
}
