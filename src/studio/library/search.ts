// Sound-browser search: one list of factory and user presets, filtered by category, subcategory, genre, mood, folder,
// pack, favourites or recents, and ranked by how well the words typed match the name, the tags and the description.
import { PRESETS } from '../instruments/presets';
import { GENRES, MOODS, metaOf } from './meta';
import type { UserPreset } from './presetIO';

export interface SoundItem {
  id: string;
  name: string;
  category: string;
  sub: string;
  genres: string[];
  moods: string[];
  /** character words (acoustic, bright, warm…) */
  tags: string[];
  description: string;
  engine: string;
  kind: 'instrument' | 'drums';
  source: 'factory' | 'user' | 'pack';
  folder?: string;
  pack?: string;
}

let factory: SoundItem[] | null = null;

/** The 133 factory presets as browser items. */
export function factoryItems(): SoundItem[] {
  factory ??= PRESETS.map((p) => {
    const m = metaOf(p.id);
    return {
      id: p.id, name: p.name, category: p.category, sub: m.sub, genres: m.genres, moods: m.moods, tags: p.tags,
      description: p.description, engine: p.engine, kind: p.category === 'Drums' ? 'drums' : 'instrument', source: 'factory',
    };
  });
  return factory;
}

export function userItem(p: UserPreset): SoundItem {
  return {
    id: p.id, name: p.name, category: p.category, sub: p.engine === 'sampler' ? 'Sampler instruments' : p.basedOn ? 'Edited presets' : 'My sounds',
    genres: p.genres, moods: p.moods, tags: p.engine === 'sampler' ? ['sampled', `${p.zones?.length ?? 0} zones`] : [],
    description: p.description, engine: p.engine, kind: p.kind, source: p.pack ? 'pack' : 'user', folder: p.folder, pack: p.pack,
  };
}

export interface SoundFilter {
  q?: string;
  kind?: 'instrument' | 'drums';
  category?: string;
  sub?: string;
  genres?: string[];
  moods?: string[];
  /** only these ids (favourites, recents), kept in this order when there is no text query */
  ids?: string[];
  source?: SoundItem['source'];
  folder?: string;
  pack?: string;
}

/** Words that should find each other ("flute" finds the bansuri, "drums" finds the kits). */
const SYNONYMS: Record<string, string[]> = {
  flute: ['bansuri', 'piccolo'], drum: ['kit', 'percussion'], drums: ['kit', 'percussion'], keys: ['piano', 'organ', 'keyboard'],
  vocal: ['choir', 'voice', 'formant'], voice: ['choir', 'vocal'], strings: ['violin', 'cello', 'viola', 'section'], violin: ['fiddle'],
  bass: ['808', 'sub'], guitar: ['acoustic', 'electric', 'nylon', 'steel'], epiano: ['electric piano', 'tine', 'rhodes'], tabla: ['hindustani'],
  mridangam: ['carnatic'], kuthu: ['tamil folk', 'parai', 'thavil'], dhol: ['bollywood'], darbuka: ['arabic'], reed: ['harmonium', 'clarinet', 'oboe', 'sax'],
};

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

function score(it: SoundItem, words: string[]): number {
  const name = norm(it.name);
  const nameWords = name.split(/[^a-z0-9]+/);
  const meta = norm([it.category, it.sub, ...it.tags, ...it.genres.map((g) => GENRES[g] ?? g), ...it.moods.map((m) => MOODS[m] ?? m), it.engine].join(' '));
  const metaWords = meta.split(/[^a-z0-9]+/);
  const desc = norm(it.description);
  // a typed word may match anywhere; a related word only counts as a whole word in the name or the tags,
  // so "flute" finds the bansuri but not every description that happens to contain a synonym's letters
  const typed = (v: string) => (name.startsWith(v) ? 10 : nameWords.some((x) => x.startsWith(v)) ? 7 : name.includes(v) ? 4 : meta.includes(v) ? 3 : desc.includes(v) ? 1 : 0);
  const related = (v: string) => v.includes(' ')
    ? (name.includes(v) ? 7 : meta.includes(v) ? 3 : 0)
    : (name.startsWith(v) ? 10 : nameWords.some((x) => x.startsWith(v)) ? 7 : metaWords.some((x) => x.startsWith(v)) ? 3 : 0);
  let total = 0;
  for (const w of words) {
    let best = typed(w);
    for (const v of SYNONYMS[w] ?? []) best = Math.max(best, 0.6 * related(v));
    if (!best) return 0; // every word must match somewhere
    total += best;
  }
  return total;
}

/** Filter and rank. With no words typed the order is category order (or the order of `ids`), then name. */
export function searchSounds(items: readonly SoundItem[], f: SoundFilter): SoundItem[] {
  const words = norm(f.q ?? '').split(/\s+/).filter(Boolean);
  const idSet = f.ids ? new Set(f.ids) : null;
  const rows: { it: SoundItem; s: number }[] = [];
  for (const it of items) {
    if (f.kind && it.kind !== f.kind) continue;
    if (f.category && it.category !== f.category) continue;
    if (f.sub && it.sub !== f.sub) continue;
    if (f.genres?.length && !f.genres.every((g) => it.genres.includes(g))) continue;
    if (f.moods?.length && !f.moods.every((m) => it.moods.includes(m))) continue;
    if (idSet && !idSet.has(it.id)) continue;
    if (f.source && it.source !== f.source) continue;
    if (f.folder !== undefined && (it.folder ?? '') !== f.folder) continue;
    if (f.pack && it.pack !== f.pack) continue;
    const s = words.length ? score(it, words) : 1;
    if (s > 0) rows.push({ it, s });
  }
  if (words.length) rows.sort((a, b) => b.s - a.s || a.it.name.localeCompare(b.it.name));
  else if (f.ids) { const order = new Map(f.ids.map((id, i) => [id, i])); rows.sort((a, b) => order.get(a.it.id)! - order.get(b.it.id)!); }
  return rows.map((r) => r.it);
}

/** Subcategories present in a category, in first-seen order. */
export function subsOf(items: readonly SoundItem[], category: string): string[] {
  return [...new Set(items.filter((i) => i.category === category).map((i) => i.sub))];
}
