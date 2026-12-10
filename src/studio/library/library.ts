// The sound library: user presets and folders, favourites, recently used sounds, installed packs and imported samples.
// State lives in a small store for the interface; every change is written through to the library storage (IndexedDB).
import { create } from 'zustand';
import { uid, type Patch } from '../model';
import { libraryKV, type KV } from './kv';
import { buildPack, planRemoval, readPack, type PackInfo, type PackRecord } from './packs';
import { presetFile, readPresetFile, userPresetPatch, type UserPreset } from './presetIO';
import { deleteSampleData, importSample, sampleBytes, type SampleMeta } from './sampleStore';
import { patchSamples } from '../instruments/sampler';

export interface LibraryState {
  ready: boolean;
  error: string;
  presets: UserPreset[];
  folders: string[];
  favs: string[];
  recents: string[];
  packs: PackRecord[];
  samples: SampleMeta[];
}

export const useLibrary = create<LibraryState>(() => ({ ready: false, error: '', presets: [], folders: [], favs: [], recents: [], packs: [], samples: [] }));

const RECENT_MAX = 24;
let kvOverride: KV | null = null;
const kv = () => kvOverride ?? libraryKV();
const set = (patch: Partial<LibraryState>) => useLibrary.setState(patch);
const get = () => useLibrary.getState();
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** Load the library from storage (call once; again after switching storage in tests). */
export async function initLibrary(store?: KV): Promise<void> {
  if (store) kvOverride = store;
  try {
    const [presets, packs, samples, folders, favs, recents] = await Promise.all([
      kv().all<UserPreset>('presets'), kv().all<PackRecord>('packs'), kv().all<SampleMeta>('sampleMeta'),
      kv().get<string[]>('kv', 'folders'), kv().get<string[]>('kv', 'favs'), kv().get<string[]>('kv', 'recents'),
    ]);
    set({
      ready: true, error: '',
      presets: presets.map(([, p]) => p).sort(byName), packs: packs.map(([, p]) => p).sort(byName),
      samples: samples.map(([, s]) => s).sort(byName), folders: folders ?? [], favs: favs ?? [], recents: recents ?? [],
    });
  } catch (e) {
    set({ ready: true, error: (e as Error).message });
  }
}

// ------------------------------------------------------------------------------------------------ presets

export interface PresetDraft {
  name: string;
  folder?: string;
  description?: string;
  genres?: string[];
  moods?: string[];
  category?: UserPreset['category'];
  range?: [number, number];
  basedOn?: string;
}

/** Save a track's sound as a new user preset. */
export async function savePreset(patch: Patch, kind: 'instrument' | 'drums', draft: PresetDraft): Promise<UserPreset> {
  const now = Date.now();
  const base = patch.engine === 'sampler' ? 'Sampler' : undefined;
  const preset: UserPreset = {
    id: `user.${uid('p')}`, name: draft.name.trim().slice(0, 80) || patch.name, engine: patch.engine,
    params: { ...patch.params }, ...(patch.zones ? { zones: patch.zones.map((z) => ({ ...z })) } : {}),
    kind, category: draft.category ?? base ?? 'Synth lead', description: (draft.description ?? '').slice(0, 400),
    genres: draft.genres ?? [], moods: draft.moods ?? [], range: draft.range ?? [21, 108], folder: draft.folder ?? '',
    ...(draft.basedOn ? { basedOn: draft.basedOn } : {}), createdAt: now, updatedAt: now,
  };
  await kv().put('presets', preset.id, preset);
  if (preset.folder && !get().folders.includes(preset.folder)) await addFolder(preset.folder);
  set({ presets: [...get().presets, preset].sort(byName) });
  return preset;
}

/** Change a user preset (its sound, name, folder or description). */
export async function updatePreset(id: string, change: Partial<Omit<UserPreset, 'id' | 'createdAt'>>): Promise<UserPreset | null> {
  const old = get().presets.find((p) => p.id === id);
  if (!old) return null;
  const next: UserPreset = { ...old, ...change, id, updatedAt: Date.now() };
  await kv().put('presets', id, next);
  set({ presets: get().presets.map((p) => (p.id === id ? next : p)).sort(byName) });
  return next;
}

export async function deletePreset(id: string): Promise<void> {
  await kv().del('presets', id);
  const s = get();
  set({ presets: s.presets.filter((p) => p.id !== id), favs: s.favs.filter((f) => f !== id), recents: s.recents.filter((r) => r !== id) });
  await kv().put('kv', 'favs', get().favs);
  await kv().put('kv', 'recents', get().recents);
}

export function getUserPreset(id: string): UserPreset | undefined {
  return get().presets.find((p) => p.id === id);
}

export { userPresetPatch };

// ------------------------------------------------------------------------------------------------ folders, favourites, recents

export async function addFolder(name: string): Promise<void> {
  const n = name.trim().slice(0, 60);
  if (!n || get().folders.includes(n)) return;
  const folders = [...get().folders, n].sort((a, b) => a.localeCompare(b));
  await kv().put('kv', 'folders', folders);
  set({ folders });
}

/** Rename a folder; its presets move with it (merging into an existing folder of the new name). */
export async function renameFolder(from: string, to: string): Promise<void> {
  const n = to.trim().slice(0, 60);
  if (!n || n === from) return;
  const folders = [...new Set(get().folders.map((f) => (f === from ? n : f)))].sort((a, b) => a.localeCompare(b));
  await kv().put('kv', 'folders', folders);
  const moved = get().presets.filter((p) => p.folder === from);
  for (const p of moved) await kv().put('presets', p.id, { ...p, folder: n });
  set({ folders, presets: get().presets.map((p) => (p.folder === from ? { ...p, folder: n } : p)) });
}

/** Remove a folder; its presets move to the top level (nothing is deleted). */
export async function removeFolder(name: string): Promise<void> {
  const folders = get().folders.filter((f) => f !== name);
  await kv().put('kv', 'folders', folders);
  for (const p of get().presets.filter((x) => x.folder === name)) await kv().put('presets', p.id, { ...p, folder: '' });
  set({ folders, presets: get().presets.map((p) => (p.folder === name ? { ...p, folder: '' } : p)) });
}

export async function toggleFavourite(id: string): Promise<void> {
  const favs = get().favs.includes(id) ? get().favs.filter((f) => f !== id) : [id, ...get().favs];
  await kv().put('kv', 'favs', favs);
  set({ favs });
}

/** Record that a sound was used (most recent first, at most 24). */
export async function touchRecent(id: string): Promise<void> {
  const recents = [id, ...get().recents.filter((r) => r !== id)].slice(0, RECENT_MAX);
  await kv().put('kv', 'recents', recents);
  set({ recents });
}

// ------------------------------------------------------------------------------------------------ preset files

export function exportPresets(ids: string[]): Blob {
  const list = get().presets.filter((p) => ids.includes(p.id));
  return new Blob([presetFile(list)], { type: 'application/json' });
}

/** Import presets from a preset file. Sampler presets whose samples are not on this device are imported but flagged. */
export async function importPresetText(text: string): Promise<{ added: UserPreset[]; warnings: string[] }> {
  const { presets, warnings } = readPresetFile(text, () => `user.${uid('p')}`);
  const have = new Set(get().samples.map((s) => s.id));
  for (const p of presets) {
    const missing = (p.zones ?? []).filter((z) => !have.has(z.sample)).length;
    if (missing) warnings.push(`${p.name}: ${missing} sample(s) are not on this device; import the samples or the sound pack`);
    await kv().put('presets', p.id, p);
  }
  set({ presets: [...get().presets, ...presets].sort(byName) });
  return { added: presets, warnings };
}

// ------------------------------------------------------------------------------------------------ samples

/** Import audio files into the sample library. Files that fail to decode are reported, the rest are kept. */
export async function importSampleFiles(files: { name: string; type?: string; bytes: Uint8Array }[]): Promise<{ added: SampleMeta[]; failed: string[] }> {
  const added: SampleMeta[] = [], failed: string[] = [];
  for (const f of files) {
    try { added.push(await importSample(f.bytes, f.name, f.type ?? '', { kv: kv() })); }
    catch (e) { failed.push(`${f.name}: ${(e as Error).message}`); }
  }
  const map = new Map(get().samples.map((s) => [s.id, s]));
  for (const s of added) map.set(s.id, s);
  set({ samples: [...map.values()].sort(byName) });
  return { added, failed };
}

/** Samples used by user presets. */
export function presetSampleRefs(): Set<string> {
  return new Set(get().presets.flatMap((p) => patchSamples(p)));
}

/** Delete an imported sample. Refused (with the reason) while a preset or the project in `refs` still uses it. */
export async function removeSample(id: string, refs: ReadonlySet<string>): Promise<string | null> {
  const users = get().presets.filter((p) => patchSamples(p).includes(id)).map((p) => p.name);
  if (users.length) return `Used by ${users.length} preset(s): ${users.slice(0, 3).join(', ')}${users.length > 3 ? '…' : ''}`;
  if (refs.has(id)) return 'Used by the open project.';
  await deleteSampleData(id, kv());
  set({ samples: get().samples.filter((s) => s.id !== id) });
  return null;
}

// ------------------------------------------------------------------------------------------------ packs

export interface InstallReport { pack: PackRecord; presets: number; samples: number; newSamples: number; warnings: string[]; replaced: boolean }

/** Install a sound pack. Re-installing a pack with the same id replaces its presets (samples are shared, never duplicated). */
export async function installPack(bytes: Uint8Array): Promise<InstallReport> {
  const { info, presets, samples, warnings } = await readPack(bytes);
  const before = new Set(get().samples.map((s) => s.id));
  const replaced = get().packs.some((p) => p.id === info.id);
  if (replaced) for (const p of get().presets.filter((x) => x.pack === info.id)) await kv().del('presets', p.id);
  const metas: SampleMeta[] = [];
  for (const s of samples) metas.push(await importSample(s.bytes, s.name, '', { pack: info.id, license: info.license, kv: kv() }));
  for (const p of presets) await kv().put('presets', p.id, p);
  const record: PackRecord = { ...info, presets: presets.map((p) => p.id), samples: metas.map((m) => m.id), installedAt: Date.now() };
  await kv().put('packs', info.id, record);
  const sm = new Map(get().samples.map((s) => [s.id, s]));
  for (const m of metas) sm.set(m.id, m);
  set({
    packs: [...get().packs.filter((p) => p.id !== info.id), record].sort(byName),
    presets: [...get().presets.filter((p) => p.pack !== info.id), ...presets].sort(byName),
    samples: [...sm.values()].sort(byName),
  });
  return { pack: record, presets: presets.length, samples: metas.length, newSamples: metas.filter((m) => !before.has(m.id)).length, warnings, replaced };
}

export interface RemovalReport { presets: number; deleted: number; kept: number }

/**
 * Remove a pack: its presets go, and its samples are deleted unless another pack, a user import, a remaining preset
 * or `projectRefs` (the open project and its undo history) still uses them.
 */
export async function removePack(id: string, projectRefs: ReadonlySet<string>): Promise<RemovalReport> {
  const pack = get().packs.find((p) => p.id === id);
  if (!pack) return { presets: 0, deleted: 0, kept: 0 };
  const gone = get().presets.filter((p) => p.pack === id);
  for (const p of gone) await kv().del('presets', p.id);
  const remaining = get().presets.filter((p) => p.pack !== id);
  const refs = new Set([...projectRefs, ...remaining.flatMap((p) => patchSamples(p))]);
  const plan = planRemoval(id, get().samples, refs);
  for (const sid of plan.remove) await deleteSampleData(sid, kv());
  const untagged = new Map<string, SampleMeta>();
  for (const s of get().samples) {
    if (!plan.keep.includes(s.id)) continue;
    const next = { ...s, packs: s.packs.filter((p) => p !== id) };
    untagged.set(s.id, next);
    await kv().put('sampleMeta', s.id, next);
  }
  await kv().del('packs', id);
  const goneIds = new Set(gone.map((p) => p.id));
  const s = get();
  set({
    packs: s.packs.filter((p) => p.id !== id), presets: remaining,
    samples: s.samples.filter((x) => !plan.remove.includes(x.id)).map((x) => untagged.get(x.id) ?? x),
    favs: s.favs.filter((f) => !goneIds.has(f)), recents: s.recents.filter((r) => !goneIds.has(r)),
  });
  await kv().put('kv', 'favs', get().favs);
  await kv().put('kv', 'recents', get().recents);
  return { presets: gone.length, deleted: plan.remove.length, kept: plan.keep.length };
}

/** Make a pack from user presets and every sample they use. Fails if a sample is missing from this device. */
export async function exportPack(info: PackInfo, presetIds: string[]): Promise<Blob> {
  const presets = get().presets.filter((p) => presetIds.includes(p.id));
  if (!presets.length) throw new Error('Choose at least one preset for the pack.');
  if (!info.license.trim()) throw new Error('State the licence of the sounds before sharing them.');
  const ids = [...new Set(presets.flatMap((p) => patchSamples(p)))];
  const metas = new Map(get().samples.map((s) => [s.id, s]));
  const files = [];
  for (const id of ids) {
    const bytes = await sampleBytes(id, kv());
    if (!bytes) throw new Error(`A sample used by these presets is not on this device (${metas.get(id)?.name ?? id}).`);
    files.push({ id, name: metas.get(id)?.name ?? `${id}.wav`, bytes });
  }
  return buildPack(info, presets, files);
}
