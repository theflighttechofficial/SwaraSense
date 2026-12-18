// Recording: where a recording lands, punch in and out, loop recording into takes, and comping (3.0, Phase 9,
// FEATURES.md F9.4). Pure: no DOM, no audio. The engine records; these functions decide what the recording becomes.
import type { AudioClipRef, Project } from './model';
import { tempoOf } from './tempo';

export interface RecordedSpan {
  /** beat where the recording's second 0 belongs */
  startBeat: number;
  /** input latency to skip, seconds */
  latency: number;
  /** recorded length, seconds */
  duration: number;
  /** the loop range when loop recording */
  loop?: { start: number; end: number } | null;
  /** punch range: only this part is kept */
  punch?: { in: number; out: number } | null;
}

export interface TakePlan {
  start: number;
  length: number;
  /** seconds into the recording where each take's region start is (one per pass when loop recording) */
  offsets: number[];
}

/** The region a recording makes, and its takes: one take, a punched part, or one take per pass of the loop. */
export function planTakes(p: Project, r: RecordedSpan): TakePlan | null {
  const T = tempoOf(p);
  const secTo = (b: number) => T.secAt(b) - T.secAt(r.startBeat);
  const usable = r.duration - r.latency;
  if (usable < 0.05) return null;
  if (r.loop && r.loop.end > r.loop.start) {
    const first = secTo(r.loop.start);
    const pass = T.secAt(r.loop.end) - T.secAt(r.loop.start);
    const offsets: number[] = [];
    // a pass counts when it began after the recording did (within 50 ms: the recorder starts a few milliseconds
    // after the downbeat) and at least half of it was recorded
    for (let k = 0; k < 256; k++) {
      const at = first + k * pass;
      if (at + pass * 0.5 > usable) break;
      if (at >= -0.05) offsets.push(r.latency + Math.max(0, at));
    }
    return offsets.length ? { start: r.loop.start, length: r.loop.end - r.loop.start, offsets } : null;
  }
  if (r.punch && r.punch.out > r.punch.in) {
    const a = Math.max(r.punch.in, r.startBeat);
    const endBeat = T.beatAt(T.secAt(r.startBeat) + usable);
    const b = Math.min(r.punch.out, endBeat);
    if (b - a < 1e-3) return null;
    return { start: a, length: b - a, offsets: [r.latency + secTo(a)] };
  }
  return { start: r.startBeat, length: T.beatAt(T.secAt(r.startBeat) + usable) - r.startBeat, offsets: [r.latency] };
}

/** One piece of a comp: region seconds `from`..`to` come from take `take`. */
export interface CompSeg { take: number; from: number; to: number }

/** Choose take `take` for `from`..`to`: the new piece replaces what it covers; touching pieces of one take join. */
export function swipe(segs: CompSeg[], take: number, from: number, to: number): CompSeg[] {
  const a = Math.min(from, to), b = Math.max(from, to);
  if (b - a < 1e-3) return segs;
  const out: CompSeg[] = [];
  for (const s of segs) {
    if (s.to <= a || s.from >= b) { out.push(s); continue; }
    if (s.from < a) out.push({ ...s, to: a });
    if (s.to > b) out.push({ ...s, from: b });
  }
  out.push({ take, from: a, to: b });
  out.sort((x, y) => x.from - y.from);
  const joined: CompSeg[] = [];
  for (const s of out) {
    const last = joined[joined.length - 1];
    if (last && last.take === s.take && Math.abs(last.to - s.from) < 1e-6) last.to = s.to;
    else joined.push({ ...s });
  }
  return joined;
}

/** Which take plays at region second `t` (the last take where no piece covers it). */
export function takeAt(segs: CompSeg[], takes: number, t: number): number {
  return segs.find((s) => t >= s.from && t < s.to)?.take ?? takes - 1;
}

/**
 * The comped audio: for each region second, the samples of the take chosen there. `takes[k][c]` is take k's
 * channel c, already lined up so sample 0 is the region start. Joins between takes crossfade over `xfadeSec`
 * (equal power), centred on the join.
 */
export function compAudio(takes: Float32Array[][], segs: CompSeg[], sr: number, length: number, xfadeSec = 0.01): Float32Array[] {
  const ch = Math.max(...takes.map((t) => t.length));
  const n = Math.round(length * sr);
  const pick = new Int16Array(n);
  for (let i = 0; i < n; i++) pick[i] = takeAt(segs, takes.length, i / sr);
  const half = Math.max(1, Math.round((xfadeSec * sr) / 2));
  const sample = (k: number, c: number, i: number) => { const t = takes[k]; const d = t[Math.min(c, t.length - 1)]; return i < d.length ? d[i] : 0; };
  const out = Array.from({ length: ch }, () => new Float32Array(n));
  for (let c = 0; c < ch; c++) for (let i = 0; i < n; i++) out[c][i] = sample(pick[i], c, i);
  // crossfades at each change of take
  for (let i = 1; i < n; i++) {
    if (pick[i] === pick[i - 1]) continue;
    const from = pick[i - 1], to = pick[i];
    for (let j = -half; j < half; j++) {
      const k = i + j;
      if (k < 0 || k >= n) continue;
      const x = (j + half) / (2 * half);
      const gIn = Math.sin((x * Math.PI) / 2), gOut = Math.cos((x * Math.PI) / 2);
      for (let c = 0; c < ch; c++) out[c][k] = gOut * sample(from, c, k) + gIn * sample(to, c, k);
    }
  }
  return out;
}

/** The takes' clip references for a plan: the same recording, each at its own offset. */
export function takeRefs(base: Omit<AudioClipRef, 'offset'>, plan: TakePlan): AudioClipRef[] {
  return plan.offsets.map((offset) => ({ ...base, offset }));
}

// ------------------------------------------------------------------------------------------------ latency

const LAT_KEY = 'swarasense-latency-by-device';

/** Stored input latency (ms) for each input device; 'default' is the system input. */
export function latencyFor(deviceId: string | undefined, store: Pick<Storage, 'getItem'> | null = globalThis.localStorage ?? null): number | null {
  try {
    const m = JSON.parse(store?.getItem(LAT_KEY) ?? '{}') as Record<string, number>;
    const v = m[deviceId || 'default'];
    return Number.isFinite(v) ? v : null;
  } catch { return null; }
}

export function setLatencyFor(deviceId: string | undefined, ms: number, store: Pick<Storage, 'getItem' | 'setItem'> | null = globalThis.localStorage ?? null): void {
  try {
    const m = JSON.parse(store?.getItem(LAT_KEY) ?? '{}') as Record<string, number>;
    m[deviceId || 'default'] = Math.round(ms);
    store?.setItem(LAT_KEY, JSON.stringify(m));
  } catch { /* private mode */ }
}

/** Round trip above this is too slow to play along to (FEATURES.md F9.4, Android). */
export const ROUND_TRIP_WARN_MS = 80;
