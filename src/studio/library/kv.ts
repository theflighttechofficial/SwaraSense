// Storage for the sound library: user presets, folders, favourites, recently used sounds, installed packs, and the
// imported sample files with their metadata. In the app this is an IndexedDB database on the device; the tests use the
// in-memory version, which behaves the same.

export type StoreName = 'samples' | 'sampleMeta' | 'presets' | 'packs' | 'kv';
const STORES: StoreName[] = ['samples', 'sampleMeta', 'presets', 'packs', 'kv'];

export interface KV {
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  put(store: StoreName, key: string, value: unknown): Promise<void>;
  del(store: StoreName, key: string): Promise<void>;
  all<T>(store: StoreName): Promise<[string, T][]>;
}

export function memoryKV(): KV {
  const db = new Map<StoreName, Map<string, unknown>>(STORES.map((s) => [s, new Map()]));
  return {
    async get<T>(s: StoreName, k: string) { return db.get(s)!.get(k) as T | undefined; },
    async put(s: StoreName, k: string, v: unknown) { db.get(s)!.set(k, v); },
    async del(s: StoreName, k: string) { db.get(s)!.delete(k); },
    async all<T>(s: StoreName) { return [...db.get(s)!.entries()] as [string, T][]; },
  };
}

const DB_NAME = 'swarasense-library';

export function idbKV(name = DB_NAME): KV {
  let opening: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('Storage for the sound library is not available on this device.')); return; }
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => { for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Could not open the sound library storage.'));
      req.onblocked = () => reject(new Error('The sound library storage is in use by another window.'));
    });
    opening.catch(() => { opening = null; });
    return opening;
  };
  const run = async <T>(s: StoreName, mode: IDBTransactionMode, fn: (st: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(s, mode);
      const req = fn(tx.objectStore(s));
      let result: T;
      req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? req.error ?? new Error('Sound library storage error.'));
      tx.onabort = () => reject(tx.error ?? new Error('Sound library storage was full or blocked.'));
    });
  };
  return {
    get: <T>(s: StoreName, k: string) => run<T | undefined>(s, 'readonly', (st) => st.get(k) as IDBRequest<T | undefined>),
    put: async (s, k, v) => { await run(s, 'readwrite', (st) => st.put(v, k)); },
    del: async (s, k) => { await run(s, 'readwrite', (st) => st.delete(k)); },
    all: async <T>(s: StoreName) => {
      const db = await open();
      return new Promise<[string, T][]>((resolve, reject) => {
        const tx = db.transaction(s, 'readonly');
        const out: [string, T][] = [];
        const req = tx.objectStore(s).openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (c) { out.push([String(c.key), c.value as T]); c.continue(); }
        };
        tx.oncomplete = () => resolve(out);
        tx.onerror = () => reject(tx.error ?? new Error('Sound library storage error.'));
      });
    },
  };
}

let current: KV | null = null;

/** The library storage in use: IndexedDB in the app, or whatever `setLibraryKV` installed (tests). */
export function libraryKV(): KV {
  if (!current) current = typeof indexedDB !== 'undefined' ? idbKV() : memoryKV();
  return current;
}

export function setLibraryKV(kv: KV): void {
  current = kv;
}
