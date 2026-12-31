// Runs composition jobs in a Web Worker (src/compose/worker.ts), so writing parts never blocks the UI thread.
// Falls back to the main thread (loading the composers on demand) when workers are not available or fail to start.
import type { Idea } from '../compose/batch';
import type { MusicalContext } from '../compose/context';
import type { ComposeJob, ComposeResult } from '../compose/song';
import type { BatchJob, WorkerRequest, WorkerResponse } from '../compose/worker';
import type { PersonalModel } from '../compose/personal';

let worker: Worker | null = null;
let broken = false;
let nextId = 1;
const waiting = new Map<number, { resolve: (r: ComposeResult[] | Idea[][]) => void; reject: (e: Error) => void }>();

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
      else w.resolve('ideas' in e.data ? e.data.ideas : e.data.results);
    };
    worker.onerror = (e) => { e.preventDefault(); broken = true; worker?.terminate(); worker = null; failAll('worker failed'); };
  } catch {
    broken = true;
    worker = null;
  }
  return worker;
}

/** Writes parts for the jobs. Resolves in the same order as `jobs`. */
export async function composeJobs(ctx: MusicalContext, jobs: ComposeJob[], recent?: number[][], personal?: PersonalModel | null): Promise<ComposeResult[]> {
  const t0 = performance.now();
  const w = getWorker();
  if (w) {
    try {
      const res = await new Promise<ComposeResult[]>((resolve, reject) => {
        const id = nextId++;
        waiting.set(id, { resolve: (r) => resolve(r as ComposeResult[]), reject });
        w.postMessage({ id, ctx, jobs, recent, ...(jobs.some((j) => j.settings.personal) ? { personal } : {}) } satisfies WorkerRequest);
      });
      lastCompose.ms = performance.now() - t0;
      lastCompose.where = 'worker';
      return res;
    } catch (err) {
      if (!(err instanceof WorkerFailed)) throw err;
    }
  }
  const { runJobs } = await import('../compose/song');
  const res = runJobs(ctx, jobs, { recent, personal });
  lastCompose.ms = performance.now() - t0;
  lastCompose.where = 'main';
  return res;
}

/** Idea batches for several players (Phase 7c), in the worker when there is one. Resolves in the order of `batches`. */
export async function composeBatches(ctx: MusicalContext, batches: BatchJob[], recent?: number[][], personal?: PersonalModel | null): Promise<Idea[][]> {
  const t0 = performance.now();
  const w = getWorker();
  if (w) {
    try {
      const res = await new Promise<Idea[][]>((resolve, reject) => {
        const id = nextId++;
        waiting.set(id, { resolve: (r) => resolve(r as Idea[][]), reject });
        w.postMessage({ id, ctx, batches, recent, ...(batches.some((b) => b.settings.personal) ? { personal } : {}) } satisfies WorkerRequest);
      });
      lastCompose.ms = performance.now() - t0;
      lastCompose.where = 'worker';
      return res;
    } catch (err) {
      if (!(err instanceof WorkerFailed)) throw err;
    }
  }
  const { runBatches } = await import('../compose/batch');
  const res = runBatches(ctx, batches, recent, personal);
  lastCompose.ms = performance.now() - t0;
  lastCompose.where = 'main';
  return res;
}
