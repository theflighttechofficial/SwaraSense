// 3.0 (Phase 11): main-thread side of the export worker. Each job gets its own worker, so cancelling terminates it
// at once and nothing half-written is saved.
import type { AssistantSettings } from './dsp';
import type { ExportJob, ExportReport, SuggestJob } from './exportjob';

const abortError = () => new DOMException('Cancelled', 'AbortError');

function run<T>(msg: { kind: 'export' | 'suggest'; job: ExportJob | SuggestJob }, onProgress?: (what: string, f: number) => void, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) { reject(abortError()); return; }
    const w = new Worker(new URL('./export.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => { w.terminate(); reject(abortError()); };
    signal?.addEventListener('abort', stop, { once: true });
    w.onmessage = (e) => {
      const d = e.data;
      if (d.progress) { onProgress?.(d.progress.what, d.progress.f); return; }
      signal?.removeEventListener('abort', stop);
      w.terminate();
      if (d.error) reject(new Error(d.error)); else resolve(d as T);
    };
    w.onerror = (e) => { signal?.removeEventListener('abort', stop); w.terminate(); reject(new Error(e.message || 'Export worker failed.')); };
    const transfer = msg.job.channels.map((c) => c.buffer as ArrayBuffer);
    w.postMessage({ id: 1, ...msg }, [...new Set(transfer)]);
  });
}

/** Master (or loudness-match), measure and encode in a worker. The channel buffers are transferred (unusable after). */
export async function exportInWorker(job: ExportJob, onProgress?: (what: string, f: number) => void, signal?: AbortSignal): Promise<{ bytes: Uint8Array; report: ExportReport }> {
  return run({ kind: 'export', job }, onProgress, signal);
}

/** Analyse a mix and suggest mastering settings, in a worker. */
export async function suggestInWorker(job: SuggestJob, signal?: AbortSignal): Promise<AssistantSettings> {
  return (await run<{ settings: AssistantSettings }>({ kind: 'suggest', job }, undefined, signal)).settings;
}
