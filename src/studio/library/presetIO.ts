// User presets: the type, validation of presets read from files and packs, and conversion to and from track patches.
// A preset is a sound engine with its parameters (and, for the sampler, its zones). Validation keeps only parameters
// the engine actually reads, with values in range, so an imported preset can never add a control that does nothing.
import { zonesOf, type ParamValue, type Patch, type SampleZone } from '../model';
import { ENGINE_PARAMS, paramProblems } from '../instruments/params';
import { PRESET_CATEGORIES, type PresetCategory } from '../instruments/presets';
import { isLegacyEngine } from '../instruments/host';

export type UserCategory = PresetCategory | 'Sampler';

export interface UserPreset {
  /** "user.<id>" for presets saved here, "pack.<pack>.<n>" for presets installed from a sound pack */
  id: string;
  name: string;
  category: UserCategory;
  engine: string;
  params: Record<string, ParamValue>;
  zones?: SampleZone[];
  kind: 'instrument' | 'drums';
  description: string;
  genres: string[];
  moods: string[];
  /** comfortable written range (MIDI) */
  range: [number, number];
  /** user folder ("" = top level) */
  folder: string;
  /** factory or user preset this one was made from */
  basedOn?: string;
  /** pack that installed it */
  pack?: string;
  createdAt: number;
  updatedAt: number;
}

export const PRESET_FILE_FORMAT = 'swarasense-presets';

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const strList = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string').slice(0, 12) : []);

/** Default category for an engine when a preset does not name a known one. */
export function categoryFor(engine: string): UserCategory {
  switch (engine) {
    case 'piano': return 'Piano';
    case 'epiano': return 'Electric piano';
    case 'organ': return 'Organ';
    case 'mallet': return 'Mallets';
    case 'pluck': return 'Guitar';
    case 'bowed': return 'Strings';
    case 'wind': return 'Woodwind';
    case 'synth': return 'Synth lead';
    case 'drumkit': return 'Drums';
    default: return 'Sampler';
  }
}

/**
 * Check a preset read from a file or a pack. Returns the cleaned preset and what was dropped, or null with a reason
 * when the preset cannot be used at all (unknown engine, the classic 1.4 voices, a sampler without zones).
 */
export function validatePreset(raw: unknown, id: string): { preset: UserPreset | null; warnings: string[] } {
  const warnings: string[] = [];
  if (!isObj(raw)) return { preset: null, warnings: ['not a preset'] };
  const engine = typeof raw.engine === 'string' ? raw.engine : '';
  const name = String(raw.name ?? 'Untitled sound').slice(0, 80).trim() || 'Untitled sound';
  if (!ENGINE_PARAMS[engine] || isLegacyEngine(engine)) return { preset: null, warnings: [`${name}: unknown sound engine "${engine}"`] };
  const params: Record<string, ParamValue> = {};
  if (isObj(raw.params)) {
    for (const [k, v] of Object.entries(raw.params)) {
      if (typeof v !== 'number' && typeof v !== 'string') continue;
      if (paramProblems(engine, { [k]: v }).length) { warnings.push(`${name}: dropped ${k}`); continue; }
      params[k] = v;
    }
  }
  let zones: SampleZone[] | undefined;
  if (engine === 'sampler') {
    zones = zonesOf(raw.zones) ?? [];
    if (!zones.length) return { preset: null, warnings: [`${name}: a sampler preset needs at least one sample zone`] };
  }
  const category = PRESET_CATEGORIES.includes(raw.category as PresetCategory) || raw.category === 'Sampler' ? (raw.category as UserCategory) : categoryFor(engine);
  const drums = engine === 'drumkit' || (engine === 'sampler' && (raw.kind === 'drums' || (zones ?? []).every((z) => !!z.pad)));
  let range: [number, number] = [21, 108];
  if (Array.isArray(raw.range) && raw.range.length === 2 && raw.range.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    const [a, b] = raw.range as number[];
    range = [Math.max(0, Math.min(127, Math.round(Math.min(a, b)))), Math.max(0, Math.min(127, Math.round(Math.max(a, b))))];
  } else if (zones?.length) range = [Math.min(...zones.map((z) => z.lo)), Math.max(...zones.map((z) => z.hi))];
  const now = Date.now();
  const preset: UserPreset = {
    id, name, category, engine, params, kind: drums ? 'drums' : 'instrument',
    description: String(raw.description ?? '').slice(0, 400),
    genres: strList(raw.genres), moods: strList(raw.moods), range,
    folder: typeof raw.folder === 'string' ? raw.folder.slice(0, 60) : '',
    ...(typeof raw.basedOn === 'string' ? { basedOn: raw.basedOn } : {}),
    ...(zones ? { zones } : {}),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now,
  };
  return { preset, warnings };
}

/** The track patch for a user preset (a copy). */
export function userPresetPatch(p: UserPreset): Patch {
  return { id: p.id, engine: p.engine, name: p.name, params: { ...p.params }, ...(p.zones ? { zones: p.zones.map((z) => ({ ...z })) } : {}) };
}

/** What gets written to a preset file: the sound and its description, without ids, dates or pack membership. */
export function portable(p: UserPreset): Record<string, unknown> {
  return {
    name: p.name, category: p.category, engine: p.engine, kind: p.kind, params: p.params, ...(p.zones ? { zones: p.zones } : {}),
    description: p.description, genres: p.genres, moods: p.moods, range: p.range, ...(p.basedOn ? { basedOn: p.basedOn } : {}),
  };
}

/** A .swarapreset.json file holding presets. Sampler presets list their samples by id; packs carry the sample files. */
export function presetFile(list: UserPreset[]): string {
  return JSON.stringify({ format: PRESET_FILE_FORMAT, version: 1, presets: list.map(portable) }, null, 1);
}

/** Read a preset file: the valid presets (with fresh ids from `makeId`) and warnings for what was skipped or cleaned. */
export function readPresetFile(text: string, makeId: () => string): { presets: UserPreset[]; warnings: string[] } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('This is not a preset file (not JSON).'); }
  const list = isObj(raw) && raw.format === PRESET_FILE_FORMAT && Array.isArray(raw.presets) ? raw.presets : isObj(raw) && typeof raw.engine === 'string' ? [raw] : null;
  if (!list) throw new Error('This is not a SwaraSense preset file.');
  const presets: UserPreset[] = [];
  const warnings: string[] = [];
  for (const r of list) {
    const v = validatePreset(r, makeId());
    warnings.push(...v.warnings);
    if (v.preset) presets.push({ ...v.preset, folder: '' });
  }
  return { presets, warnings };
}
