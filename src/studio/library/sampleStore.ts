// Sample manager: imported audio files are stored unchanged (the original bytes), keyed by a content hash, with their
// measured metadata. Decoded buffers are kept in memory for the sampler, least recently used first out.
import { libraryKV, type KV } from './kv';
import { sampleIdOf } from './hash';
import { isWav, parseWav } from './wav';

export interface SampleMeta {
  id: string;
  name: string;
  type: string;
  bytes: number;
  sampleRate: number;
  channels: number;
  frames: number;
  duration: number;
  /** linear peak over all channels */
  peak: number;
  rms: number;
  /** root note, fine tuning (cents) and sustain loop (seconds) from the file's own metadata */
  root?: number;
  fine?: number;
  loop?: { start: number; end: number };
  addedAt: number;
  /** packs that installed this sample */
  packs: string[];
  /** the user imported this file themselves (it stays when packs that also contain it are removed) */
  user?: boolean;
  license?: string;
}

/** Audio file types the sampler accepts. WAV is decoded here at its own rate; the rest by the platform decoder. */
export const SAMPLE_ACCEPT = '.wav,.wave,.ogg,.oga,.opus,.flac,.mp3,.m4a,.aac,audio/wav,audio/x-wav,audio/ogg,audio/flac,audio/mpeg';

export interface Decoded { sampleRate: number; channels: Float32Array[] }

let decodeCtx: BaseAudioContext | null = null;

/** Decode an audio file to channels: WAV in TypeScript (native rate, all bit depths), anything else with Web Audio. */
export async function decodeFile(bytes: Uint8Array): Promise<Decoded & { root?: number; fine?: number; loopFrames?: { start: number; end: number } }> {
  if (isWav(bytes)) {
    try {
      const w = parseWav(bytes);
      return { sampleRate: w.sampleRate, channels: w.channels, root: w.root, fine: w.fine, loopFrames: w.loop };
    } catch (e) {
      // fall back to the platform decoder for WAV variants this reader does not handle (ADPCM, A-law…)
      if (typeof OfflineAudioContext === 'undefined') throw e;
    }
  }
  if (typeof OfflineAudioContext === 'undefined') throw new Error('Only WAV files can be read here.');
  decodeCtx ??= new OfflineAudioContext(2, 1, 48000);
  let buf: AudioBuffer;
  try {
    buf = await decodeCtx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
  } catch {
    throw new Error('This file could not be decoded. Use WAV, or OGG/FLAC/MP3 where the device supports them.');
  }
  return { sampleRate: buf.sampleRate, channels: Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c).slice()) };
}

export function measure(channels: Float32Array[]): { peak: number; rms: number } {
  let peak = 0, sum = 0, n = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > peak) peak = a; sum += ch[i] * ch[i]; n++; }
  return { peak, rms: n ? Math.sqrt(sum / n) : 0 };
}

const baseName = (f: string) => f.replace(/^.*[\\/]/, '');

/**
 * Store an audio file in the library and return its metadata. The same file imported twice is stored once; a pack id
 * records which pack brought it in (a sample stays while any pack, preset or project still uses it).
 */
export async function importSample(bytes: Uint8Array, fileName: string, type = '', opts: { pack?: string; license?: string; kv?: KV } = {}): Promise<SampleMeta> {
  const kv = opts.kv ?? libraryKV();
  const id = await sampleIdOf(bytes);
  const old = await kv.get<SampleMeta>('sampleMeta', id);
  if (old) {
    const next: SampleMeta = opts.pack
      ? { ...old, packs: old.packs.includes(opts.pack) ? old.packs : [...old.packs, opts.pack], ...(opts.license && !old.license ? { license: opts.license } : {}) }
      : { ...old, user: true };
    if (next.packs !== old.packs || next.user !== old.user || next.license !== old.license) await kv.put('sampleMeta', id, next);
    return next;
  }
  const d = await decodeFile(bytes);
  const frames = d.channels[0]?.length ?? 0;
  if (!frames) throw new Error(`${baseName(fileName)} contains no audio.`);
  const { peak, rms } = measure(d.channels);
  const meta: SampleMeta = {
    id, name: baseName(fileName), type: type || (isWav(bytes) ? 'audio/wav' : 'application/octet-stream'), bytes: bytes.length,
    sampleRate: d.sampleRate, channels: d.channels.length, frames, duration: frames / d.sampleRate, peak, rms,
    ...(d.root !== undefined ? { root: d.root } : {}), ...(d.fine ? { fine: d.fine } : {}),
    ...(d.loopFrames ? { loop: { start: d.loopFrames.start / d.sampleRate, end: d.loopFrames.end / d.sampleRate } } : {}),
    addedAt: Date.now(), packs: opts.pack ? [opts.pack] : [], ...(opts.pack ? {} : { user: true }), ...(opts.license ? { license: opts.license } : {}),
  };
  await kv.put('samples', id, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: meta.type }));
  await kv.put('sampleMeta', id, meta);
  if (typeof AudioBuffer !== 'undefined') cacheDecoded(id, d);
  void requestPersistence();
  return meta;
}

/** The original bytes of a stored sample, or null when it is not on this device. */
export async function sampleBytes(id: string, kv: KV = libraryKV()): Promise<Uint8Array | null> {
  const b = await kv.get<Blob | Uint8Array>('samples', id).catch(() => undefined);
  if (!b) return null;
  return b instanceof Uint8Array ? b : new Uint8Array(await b.arrayBuffer());
}

export async function deleteSampleData(id: string, kv: KV = libraryKV()): Promise<void> {
  buffers.delete(id);
  await kv.del('samples', id);
  await kv.del('sampleMeta', id);
}

let persistAsked = false;
async function requestPersistence(): Promise<void> {
  if (persistAsked) return;
  persistAsked = true;
  try { await navigator.storage?.persist?.(); } catch { /* not supported */ }
}

// ------------------------------------------------------------------------------------------------ decoded buffers

const CAP_BYTES = 512 * 1024 * 1024;
const buffers = new Map<string, { buf: AudioBuffer; peak: number }>();
const loading = new Map<string, Promise<AudioBuffer | null>>();
let cachedBytes = 0;

function cacheDecoded(id: string, d: Decoded): AudioBuffer {
  const len = Math.max(1, d.channels[0].length);
  const buf = new AudioBuffer({ length: len, numberOfChannels: d.channels.length, sampleRate: d.sampleRate });
  d.channels.forEach((ch, c) => buf.copyToChannel(ch as Float32Array<ArrayBuffer>, c));
  const old = buffers.get(id);
  if (old) cachedBytes -= old.buf.length * old.buf.numberOfChannels * 4;
  buffers.set(id, { buf, peak: measure(d.channels).peak });
  cachedBytes += len * d.channels.length * 4;
  for (const [k, v] of buffers) {
    if (cachedBytes <= CAP_BYTES || k === id) break;
    buffers.delete(k);
    cachedBytes -= v.buf.length * v.buf.numberOfChannels * 4;
  }
  return buf;
}

/** The decoded buffer of a sample if it is in memory (marks it recently used). */
export function sampleBuffer(id: string): AudioBuffer | null {
  const e = buffers.get(id);
  if (!e) return null;
  buffers.delete(id); buffers.set(id, e);
  return e.buf;
}

/** Peak level of a decoded sample (for normalisation), 1 when unknown. */
export function samplePeak(id: string): number {
  return buffers.get(id)?.peak || 1;
}

/** Decode a stored sample into memory (once). Resolves null when the sample is not on this device. */
export function loadSample(id: string, kv: KV = libraryKV()): Promise<AudioBuffer | null> {
  const hit = buffers.get(id);
  if (hit) return Promise.resolve(hit.buf);
  const running = loading.get(id);
  if (running) return running;
  const p = (async () => {
    const bytes = await sampleBytes(id, kv);
    if (!bytes) return null;
    try { return cacheDecoded(id, await decodeFile(bytes)); } catch { return null; }
  })().finally(() => loading.delete(id));
  loading.set(id, p);
  return p;
}

/** Put decoded channels straight into memory (tests, and samples generated in the app). */
export function putDecoded(id: string, d: Decoded): AudioBuffer {
  return cacheDecoded(id, d);
}

/** Forget decoded buffers (memory pressure, tests). */
export function clearDecoded(): void {
  buffers.clear();
  cachedBytes = 0;
}
