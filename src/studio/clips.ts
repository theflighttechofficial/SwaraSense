// Audio clips (recordings and imported files): blobs live in IndexedDB, decoded buffers in memory.
const DB = 'swarasense-studio';
const STORE = 'clips';
const buffers = new Map<string, AudioBuffer>();

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('Storage for audio is not available here.')); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open audio storage.'));
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Audio storage error.'));
  });
}

export async function putClip(id: string, blob: Blob): Promise<void> {
  await tx('readwrite', (s) => s.put(blob, id));
}

export async function getClipBlob(id: string): Promise<Blob | null> {
  try { return ((await tx('readonly', (s) => s.get(id))) as Blob | undefined) ?? null; } catch { return null; }
}

export async function deleteClip(id: string): Promise<void> {
  buffers.delete(id);
  try { await tx('readwrite', (s) => s.delete(id)); } catch { /* ignore */ }
}

export function cachedBuffer(id: string): AudioBuffer | undefined {
  return buffers.get(id);
}

export function cacheBuffer(id: string, buf: AudioBuffer): void {
  buffers.set(id, buf);
}

/** Decode a stored clip (once) so it can be scheduled. */
export async function loadBuffer(id: string, ctx: BaseAudioContext): Promise<AudioBuffer | null> {
  const hit = buffers.get(id);
  if (hit) return hit;
  const blob = await getClipBlob(id);
  if (!blob) return null;
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  buffers.set(id, buf);
  return buf;
}

/** Peaks for drawing a waveform (max abs per bucket, mono). */
export function peaksOf(buf: AudioBuffer, buckets = 600): number[] {
  const out: number[] = [];
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  const step = Math.max(1, Math.floor(buf.length / buckets));
  for (let i = 0; i < buf.length; i += step) {
    let m = 0;
    for (const d of chans) for (let j = i; j < Math.min(buf.length, i + step); j += 4) m = Math.max(m, Math.abs(d[j]));
    out.push(Math.round(m * 1000) / 1000);
  }
  return out;
}
