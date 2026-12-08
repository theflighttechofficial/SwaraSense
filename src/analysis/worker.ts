// Web Worker entry: runs the heavy analysis off the UI thread.
import { analyzeSamples, type AnalyzeOptions } from './analyze';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent) => void) | null;
  postMessage: (msg: unknown) => void;
};

ctx.onmessage = async (e: MessageEvent) => {
  const { id, samples, sr, options } = e.data as { id: number; samples: Float32Array; sr: number; options: AnalyzeOptions };
  try {
    const result = await analyzeSamples(samples, sr, {
      ...options,
      onProgress: (p, stage) => ctx.postMessage({ id, type: 'progress', p, stage }),
    });
    ctx.postMessage({ id, type: 'done', result });
  } catch (err) {
    ctx.postMessage({ id, type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
