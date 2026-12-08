// Browser side of identification: decode a file, draw its overview, run analysis in a worker (or inline).
import { analyzeSamples, toMono, type AnalysisResult, type AnalyzeOptions } from './analyze';
import type { Quality } from './features';
import { audioContext } from '../engine/context';

export async function decodeFile(file: Blob): Promise<AudioBuffer> {
  const data = await file.arrayBuffer();
  const ctx = audioContext();
  return await new Promise<AudioBuffer>((resolve, reject) => {
    // callback form keeps older Safari happy
    const p = ctx.decodeAudioData(data, resolve, (e) => reject(e ?? new Error('Could not decode this audio file')));
    if (p && typeof (p as Promise<AudioBuffer>).catch === 'function') (p as Promise<AudioBuffer>).catch(reject);
  });
}

export function peaksOf(buf: AudioBuffer, n = 900): number[] {
  const ch = buf.getChannelData(0);
  const step = Math.max(1, Math.floor(ch.length / n));
  const out: number[] = [];
  let max = 0;
  for (let i = 0; i < n; i++) {
    let m = 0;
    const s = i * step;
    for (let j = 0; j < step && s + j < ch.length; j += 4) m = Math.max(m, Math.abs(ch[s + j]));
    out.push(m);
    max = Math.max(max, m);
  }
  return out.map((v) => (max ? v / max : 0));
}

const CAP: Record<Quality, number> = { fast: 60, balanced: 150, thorough: 420 };

/** Region actually analysed: the user's selection, or a centred window capped by quality. */
export function analysisWindow(duration: number, region: [number, number] | null, quality: Quality): [number, number] {
  const [a, b] = region ?? [0, duration];
  const len = b - a;
  const cap = CAP[quality];
  if (len <= cap) return [a, b];
  const mid = a + len * 0.5;
  return [Math.max(a, mid - cap / 2), Math.min(b, mid + cap / 2)];
}

let worker: Worker | null = null;
let workerBroken = false;
let reqId = 0;

function getWorker(): Worker | null {
  if (workerBroken) return null;
  if (!worker) {
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    } catch {
      workerBroken = true;
      return null;
    }
  }
  return worker;
}

export async function analyzeBuffer(
  buf: AudioBuffer,
  window: [number, number],
  opts: AnalyzeOptions,
  onProgress: (p: number, stage: string) => void,
): Promise<AnalysisResult> {
  onProgress(0.02, 'Preparing audio');
  const { data, sr } = await toMono(buf, 16000, window[0], window[1]);
  const w = getWorker();
  if (w) {
    try {
      return await new Promise<AnalysisResult>((resolve, reject) => {
        const id = ++reqId;
        const timeout = setTimeout(() => reject(new Error('worker-timeout')), 120000);
        const onMsg = (e: MessageEvent) => {
          const m = e.data;
          if (m.id !== id) return;
          if (m.type === 'progress') onProgress(0.05 + 0.95 * m.p, m.stage);
          else {
            clearTimeout(timeout);
            w.removeEventListener('message', onMsg);
            w.removeEventListener('error', onErr);
            if (m.type === 'done') resolve(m.result);
            else reject(new Error(m.message));
          }
        };
        const onErr = () => {
          clearTimeout(timeout);
          w.removeEventListener('message', onMsg);
          w.removeEventListener('error', onErr);
          reject(new Error('worker-failed'));
        };
        w.addEventListener('message', onMsg);
        w.addEventListener('error', onErr);
        const { onProgress: _drop, ...plain } = opts;
        void _drop;
        w.postMessage({ id, samples: data, sr, options: plain });
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg !== 'worker-failed' && msg !== 'worker-timeout') throw err;
      workerBroken = true;
      worker?.terminate();
      worker = null;
    }
  }
  return analyzeSamples(data, sr, { ...opts, cooperative: true, onProgress: (p, s) => onProgress(0.05 + 0.95 * p, s) });
}
