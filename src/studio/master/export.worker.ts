// 3.0 (Phase 11): export and mastering analysis off the main thread (no long tasks while a song is mastered or encoded).
import { runExport, runSuggest, type ExportJob, type SuggestJob } from './exportjob';

type In = { id: number; kind: 'export'; job: ExportJob } | { id: number; kind: 'suggest'; job: SuggestJob };

self.onmessage = async (e: MessageEvent<In>) => {
  const { id } = e.data;
  try {
    if (e.data.kind === 'suggest') {
      self.postMessage({ id, done: true, settings: runSuggest(e.data.job) });
      return;
    }
    const r = await runExport(e.data.job, (what, f) => self.postMessage({ id, progress: { what, f } }));
    (self as unknown as Worker).postMessage({ id, done: true, bytes: r.bytes, report: r.report }, [r.bytes.buffer]);
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message });
  }
};
