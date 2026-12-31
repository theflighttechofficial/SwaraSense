// Web Worker entry for composition, so writing parts never blocks the UI thread. Messages in: { id, ctx, jobs }
// (write parts) or { id, ctx, batches } (idea batches, Phase 7c); out: { id, results }, { id, ideas } or
// { id, error }. (Timing is measured by the caller: composer code never reads a clock.)
import { runBatches, type BatchJob, type Idea } from './batch';
import type { MusicalContext } from './context';
import type { PersonalModel } from './personal';
import { runJobs, type ComposeJob, type ComposeResult } from './song';

export type { BatchJob };
export type WorkerRequest =
  | { id: number; ctx: MusicalContext; jobs: ComposeJob[]; recent?: number[][]; personal?: PersonalModel | null }
  | { id: number; ctx: MusicalContext; batches: BatchJob[]; recent?: number[][]; personal?: PersonalModel | null };
export type WorkerResponse = { id: number; results: ComposeResult[] } | { id: number; ideas: Idea[][] } | { id: number; error: string };

interface Scope { onmessage: ((e: { data: WorkerRequest }) => void) | null; postMessage: (m: WorkerResponse) => void }
const scope = globalThis as unknown as Scope;

scope.onmessage = (e) => {
  const { id, ctx, recent, personal } = e.data;
  try {
    if ('batches' in e.data) scope.postMessage({ id, ideas: runBatches(ctx, e.data.batches, recent, personal) });
    else scope.postMessage({ id, results: runJobs(ctx, e.data.jobs, { recent, personal }) });
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
