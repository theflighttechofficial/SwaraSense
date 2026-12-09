// Rendered-sample cache and render pool.
// Samples are rendered once per spec (instrument settings + pitch + velocity layer + round robin), in Web Workers when
// available (the UI never waits on DSP) and otherwise on the main thread in small slices with yields in between.
// The cache is LRU-bounded; samples are AudioBuffers, which any AudioContext or OfflineAudioContext can play.
import { RENDER_SR } from './dsp';
import { renderSpec, specKey, type RenderSpec } from './render';

const CAP_BYTES = 320 * 1024 * 1024;

type Sample = AudioBuffer | Float32Array;

interface Job { id: number; spec: RenderSpec; key: string; resolve: (d: Float32Array) => void; reject: (e: Error) => void }

class RenderPool {
  private workers: Worker[] = [];
  private idle: Worker[] = [];
  private queue: Job[] = [];
  private running = new Map<Worker, Job>();
  private broken = typeof Worker === 'undefined';
  private nextId = 1;
  private mainBusy = false;

  private spawn(): void {
    if (this.broken || this.workers.length) return;
    const n = Math.max(1, Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1));
    try {
      for (let i = 0; i < n; i++) {
        const w = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (e: MessageEvent) => this.done(w, e.data as { id: number; data?: Float32Array; error?: string });
        w.onerror = () => this.fail(w);
        this.workers.push(w);
        this.idle.push(w);
      }
    } catch {
      this.broken = true;
      for (const w of this.workers) w.terminate();
      this.workers = []; this.idle = [];
    }
  }

  private done(w: Worker, m: { id: number; data?: Float32Array; error?: string }): void {
    const job = this.running.get(w);
    this.running.delete(w);
    this.idle.push(w);
    if (job && job.id === m.id) {
      if (m.data) job.resolve(m.data);
      else job.reject(new Error(m.error ?? 'render failed'));
    }
    this.pump();
  }

  private fail(w: Worker): void {
    // a worker that cannot start (blocked module workers, CSP): render everything on the main thread from now on
    const job = this.running.get(w);
    this.running.delete(w);
    this.broken = true;
    for (const x of this.workers) x.terminate();
    this.workers = []; this.idle = [];
    if (job) this.queue.unshift(job);
    for (const [, j] of this.running) this.queue.unshift(j);
    this.running.clear();
    this.pump();
  }

  render(spec: RenderSpec, key: string, urgent = false): Promise<Float32Array> {
    return new Promise((resolve, reject) => {
      const job = { id: this.nextId++, spec, key, resolve, reject };
      if (urgent) this.queue.unshift(job); else this.queue.push(job);
      this.spawn();
      this.pump();
    });
  }

  private pump(): void {
    if (!this.broken) {
      while (this.idle.length && this.queue.length) {
        const w = this.idle.pop()!;
        const job = this.queue.shift()!;
        this.running.set(w, job);
        w.postMessage({ id: job.id, spec: job.spec });
      }
      return;
    }
    if (this.mainBusy || !this.queue.length) return;
    this.mainBusy = true;
    // main-thread fallback: one render per macrotask so input and audio callbacks keep running
    setTimeout(() => {
      const job = this.queue.shift();
      this.mainBusy = false;
      if (job) {
        try { job.resolve(renderSpec(job.spec)); } catch (e) { job.reject(e instanceof Error ? e : new Error(String(e))); }
      }
      this.pump();
    }, 0);
  }

  get pending(): number { return this.queue.length + this.running.size; }
  /** 'worker' while renders run in Web Workers, 'main' after falling back to the main thread */
  get mode(): 'worker' | 'main' { return this.broken ? 'main' : 'worker'; }
}

function toSample(data: Float32Array): Sample {
  if (typeof AudioBuffer === 'undefined') return data;
  const b = new AudioBuffer({ length: Math.max(1, data.length), numberOfChannels: 1, sampleRate: RENDER_SR });
  b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  return b;
}

const bytesOf = (s: Sample) => (s instanceof Float32Array ? s.byteLength : s.length * 4);

export class SampleCache {
  private map = new Map<string, Sample>();
  private inflight = new Map<string, Promise<void>>();
  private pool = new RenderPool();
  bytes = 0;
  cap = CAP_BYTES;

  has(key: string): boolean { return this.map.has(key); }

  /** The sample for `key` (and marks it recently used), or null when it has not been rendered yet. */
  get(key: string): AudioBuffer | null {
    const s = this.map.get(key);
    if (!s) return null;
    this.map.delete(key); this.map.set(key, s);
    return s instanceof Float32Array ? null : s;
  }

  /** Raw samples (for tests and analysis). */
  data(key: string): Float32Array | null {
    const s = this.map.get(key);
    if (!s) return null;
    return s instanceof Float32Array ? s : s.getChannelData(0);
  }

  private put(key: string, data: Float32Array): void {
    const s = toSample(data);
    const old = this.map.get(key);
    if (old) this.bytes -= bytesOf(old);
    this.map.set(key, s);
    this.bytes += bytesOf(s);
    // evict least recently used, but never what was just added
    for (const [k, v] of this.map) {
      if (this.bytes <= this.cap || k === key) break;
      this.map.delete(k);
      this.bytes -= bytesOf(v);
    }
  }

  /** Render one spec (no-op when cached or already rendering). */
  request(spec: RenderSpec, urgent = false): Promise<void> {
    const key = specKey(spec);
    if (this.map.has(key)) return Promise.resolve();
    const running = this.inflight.get(key);
    if (running) return running;
    const p = this.pool.render(spec, key, urgent)
      .then((d) => { this.put(key, d); })
      .catch(() => { /* a failed render leaves the note silent rather than breaking playback */ })
      .finally(() => { this.inflight.delete(key); });
    this.inflight.set(key, p);
    return p;
  }

  /** Render everything in `specs` that is missing; resolves when all are ready. */
  async ensure(specs: RenderSpec[], onProgress?: (done: number, total: number) => void, signal?: { cancelled: boolean }): Promise<void> {
    const seen = new Set<string>();
    const todo: RenderSpec[] = [];
    for (const s of specs) {
      const k = specKey(s);
      if (seen.has(k) || this.map.has(k)) continue;
      seen.add(k);
      todo.push(s);
    }
    if (!todo.length) { onProgress?.(0, 0); return; }
    let done = 0;
    onProgress?.(0, todo.length);
    await Promise.all(todo.map((s) => this.request(s).then(() => {
      done++;
      if (!signal?.cancelled) onProgress?.(done, todo.length);
    })));
  }

  /** Synchronous render on the calling thread (offline tests; small previews). */
  renderNow(spec: RenderSpec): void {
    const key = specKey(spec);
    if (!this.map.has(key)) this.put(key, renderSpec(spec));
  }

  clear(): void { this.map.clear(); this.bytes = 0; }

  get pending(): number { return this.pool.pending; }
  get size(): number { return this.map.size; }
  get mode(): 'worker' | 'main' { return this.pool.mode; }
}

export const samples = new SampleCache();
