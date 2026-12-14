// Web Worker entry for composition, so writing parts never blocks the UI thread. Message in:
// { id, ctx, jobs }; message out: { id, results } or { id, error }. (Timing is measured by the caller: composer
// code never reads a clock.)
import type { MusicalContext } from './context';
import { runJobs, type ComposeJob, type ComposeResult } from './song';

export interface WorkerRequest { id: number; ctx: MusicalContext; jobs: ComposeJob[]; recent?: number[][] }
export type WorkerResponse = { id: number; results: ComposeResult[] } | { id: number; error: string };

interface Scope { onmessage: ((e: { data: WorkerRequest }) => void) | null; postMessage: (m: WorkerResponse) => void }
const scope = globalThis as unknown as Scope;

scope.onmessage = (e) => {
  const { id, ctx, jobs, recent } = e.data;
  try {
    scope.postMessage({ id, results: runJobs(ctx, jobs, { recent }) });
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
