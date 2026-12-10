// Sound packs: a .swarapack file is a ZIP holding manifest.json, presets/*.json and samples/<id>.<ext>. Every sample's
// id is the hash of its bytes, so a damaged or altered file is refused, and the same file shared by several packs (or
// already imported) is stored once. Removing a pack never deletes a sample that a preset or a project still uses.
import { zipFiles } from '../../platform/zip';
import { readZip } from '../../platform/unzip';
import { sampleIdOf } from './hash';
import { portable, validatePreset, type UserPreset } from './presetIO';
import type { SampleMeta } from './sampleStore';

export const PACK_FORMAT = 'swarasense-pack';

export interface PackInfo {
  /** short id: letters, digits and dashes */
  id: string;
  name: string;
  author: string;
  version: string;
  /** licence of the sounds; shown in the browser and stored with each sample */
  license: string;
  description: string;
}

export interface PackRecord extends PackInfo {
  presets: string[];
  samples: string[];
  installedAt: number;
}

export interface PackSample { id: string; name: string; bytes: Uint8Array }

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'pack';
const ext = (name: string) => (/\.([a-z0-9]{2,5})$/i.exec(name)?.[1] ?? 'bin').toLowerCase();

/** Build a pack from presets and the sample files they use. */
export async function buildPack(info: PackInfo, presets: UserPreset[], samples: PackSample[]): Promise<Blob> {
  const enc = new TextEncoder();
  const files: { name: string; data: Blob }[] = [];
  const sampleEntries = samples.map((s) => ({ file: `samples/${s.id}.${ext(s.name)}`, id: s.id, name: s.name }));
  const presetEntries = presets.map((p, i) => `presets/${String(i + 1).padStart(3, '0')}-${slug(p.name)}.json`);
  const { version: packVersion, ...rest } = info;
  const manifest = { format: PACK_FORMAT, version: 1, ...rest, packVersion, id: slug(info.id), presets: presetEntries, samples: sampleEntries };
  files.push({ name: 'manifest.json', data: new Blob([enc.encode(JSON.stringify(manifest, null, 1))]) });
  presets.forEach((p, i) => files.push({ name: presetEntries[i], data: new Blob([enc.encode(JSON.stringify(portable(p), null, 1))]) }));
  samples.forEach((s, i) => files.push({ name: sampleEntries[i].file, data: new Blob([s.bytes as Uint8Array<ArrayBuffer>]) }));
  return zipFiles(files);
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/**
 * Read and check a pack: the manifest, every sample (its bytes must hash to its id) and every preset (cleaned like an
 * imported preset). Preset ids become "pack.<pack id>.<n>". Throws when the pack is not usable at all.
 */
export async function readPack(bytes: Uint8Array): Promise<{ info: PackInfo; presets: UserPreset[]; samples: PackSample[]; warnings: string[] }> {
  const entries = await readZip(bytes);
  const byName = new Map(entries.map((e) => [e.name.replace(/^\.?\//, ''), e.data]));
  const mf = byName.get('manifest.json');
  if (!mf) throw new Error('This is not a SwaraSense sound pack (no manifest.json).');
  let m: unknown;
  try { m = JSON.parse(new TextDecoder().decode(mf)); } catch { throw new Error('The pack manifest is not valid JSON.'); }
  if (!isObj(m) || m.format !== PACK_FORMAT) throw new Error('This is not a SwaraSense sound pack.');
  if (typeof m.version === 'number' && m.version > 1) throw new Error('This pack was made by a newer SwaraSense.');
  const info: PackInfo = {
    id: slug(String(m.id ?? m.name ?? 'pack')), name: String(m.name ?? 'Untitled pack').slice(0, 80),
    author: String(m.author ?? '').slice(0, 80), version: String(m.packVersion ?? '1').slice(0, 20),
    license: String(m.license ?? '').slice(0, 400), description: String(m.description ?? '').slice(0, 600),
  };
  if (!info.license.trim()) throw new Error('The pack does not state a licence for its sounds, so it was not installed.');
  const warnings: string[] = [];
  const samples: PackSample[] = [];
  for (const s of Array.isArray(m.samples) ? m.samples : []) {
    if (!isObj(s) || typeof s.file !== 'string') continue;
    const data = byName.get(s.file);
    if (!data) throw new Error(`The pack is missing ${s.file}.`);
    const id = await sampleIdOf(data);
    if (typeof s.id === 'string' && s.id !== id) throw new Error(`${s.file} does not match the pack's checksum (damaged or modified).`);
    samples.push({ id, name: String(s.name ?? s.file.replace(/^.*\//, '')), bytes: data });
  }
  const have = new Set(samples.map((s) => s.id));
  const presets: UserPreset[] = [];
  let n = 0;
  for (const file of Array.isArray(m.presets) ? m.presets : []) {
    const data = typeof file === 'string' ? byName.get(file) : undefined;
    if (!data) { warnings.push(`missing preset file ${String(file)}`); continue; }
    let raw: unknown;
    try { raw = JSON.parse(new TextDecoder().decode(data)); } catch { warnings.push(`${file} is not valid JSON`); continue; }
    const v = validatePreset(raw, `pack.${info.id}.${++n}`);
    warnings.push(...v.warnings);
    if (!v.preset) continue;
    const missing = (v.preset.zones ?? []).filter((z) => !have.has(z.sample));
    if (missing.length) warnings.push(`${v.preset.name}: ${missing.length} zone(s) use samples that are not in the pack`);
    presets.push({ ...v.preset, pack: info.id, folder: '' });
  }
  return { info, presets, samples, warnings };
}

/**
 * Which samples removing pack `packId` deletes: those no other pack installed, that the user did not import
 * themselves, and that nothing in `refs` (presets, the open project, its undo history) uses. Every other sample of the
 * pack stays and only loses the pack's tag.
 */
export function planRemoval(packId: string, metas: readonly SampleMeta[], refs: ReadonlySet<string>): { remove: string[]; keep: string[] } {
  const remove: string[] = [], keep: string[] = [];
  for (const s of metas) {
    if (!s.packs.includes(packId)) continue;
    const others = s.packs.filter((p) => p !== packId);
    if (!others.length && !s.user && !refs.has(s.id)) remove.push(s.id); else keep.push(s.id);
  }
  return { remove, keep };
}
