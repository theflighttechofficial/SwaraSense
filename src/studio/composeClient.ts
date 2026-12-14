// Runs composition jobs in a Web Worker (src/compose/worker.ts), so writing parts never blocks the UI thread.
// Falls back to the main thread (loading the composers on demand) when workers are not available or fail to start.
import type { MusicalContext } from '../compose/context';
import type { ComposeJob, ComposeResult } from '../compose/song';
import type { WorkerRequest, WorkerResponse } from '../compose/worker';

let worker: Worker | null = null;
let broken = false;
let nextId = 1;
const waiting = new Map<number, { resolve: (r: ComposeResult[]) => void; reject: (e: Error) => void }>();

/** How the last composition ran: time from request to result (ms) and where. Shown in the Player panel. */
export const lastCompose = { ms: 0, where: 'main' as 'worker' | 'main' };

class WorkerFailed extends Error {}

function failAll(why: string) {
  for (const w of waiting.values()) w.reject(new WorkerFailed(why));
  waiting.clear();
}

function getWorker(): Worker | null {
  if (broken || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('../compose/worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      if ('error' in e.data) w.reject(new Error(e.data.error));
      else w.resolve(e.data.results);
    };
    worker.onerror = (e) => { e.preventDefault(); broken = true; worker?.terminate(); worker = null; failAll('worker failed'); };
  } catch {
    broken = true;
    worker = null;
  }
  return worker;
}

/** Writes parts for the jobs. Resolves in the same order as `jobs`. */
export async function composeJobs(ctx: MusicalContext, jobs: ComposeJob[], recent?: number[][]): Promise<ComposeResult[]> {
  const t0 = performance.now();
  const w = getWorker();
  if (w) {
    try {
      const res = await new Promise<ComposeResult[]>((resolve, reject) => {
        const id = nextId++;
        waiting.set(id, { resolve, reject });
        w.postMessage({ id, ctx, jobs, recent } satisfies WorkerRequest);
      });
      lastCompose.ms = performance.now() - t0;
      lastCompose.where = 'worker';
      return res;
    } catch (err) {
      if (!(err instanceof WorkerFailed)) throw err;
    }
  }
  const { runJobs } = await import('../compose/song');
  const res = runJobs(ctx, jobs, { recent });
  lastCompose.ms = performance.now() - t0;
  lastCompose.where = 'main';
  return res;
}
