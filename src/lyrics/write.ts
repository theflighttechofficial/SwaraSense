// Offline lyric helper. Rule-based, not a language model: it picks lines from the hand-written phrase
// banks in ./bank.ts, fills their slots, and scores each candidate on
//   - fit: syllables close to the number of notes in that line of the melody,
//   - rhyme: the last sound matches its partner line (AABB in verses, couplets in raps),
//   - novelty: lines, words and verse shapes used recently (this sheet and earlier sheets) score lower,
// so suggestions keep changing. The same seed and memory always give the same sheet.
import { Rng } from '../generate/rng';
import { countSyllables } from '../theory/syllables';
import { THEMES, type Role, type ThemeId, type Tri } from './bank';

export type LyricLang = 'tanglish' | 'tamil' | 'english' | 'mix';
const COL: Record<Exclude<LyricLang, 'mix'>, 0 | 1 | 2> = { tanglish: 0, tamil: 1, english: 2 };

export type SectionType = 'intro' | 'hook' | 'verse' | 'prehook' | 'drop' | 'rap' | 'bridge' | 'bgm' | 'outro';

export interface LyricSectionSpec {
  name: string;
  type: SectionType;
  lines: number;
  /** syllable target per line, usually the number of notes in that line of the melody */
  targets?: number[];
}

/** What earlier sheets used, so new suggestions avoid it. Most recent first. */
export interface LyricMemory { ids: string[]; words: string[]; shapes: string[] }
export const emptyMemory = (): LyricMemory => ({ ids: [], words: [], shapes: [] });

export interface LyricLine { section: string; text: string; syl: number; target: number; role: Role; id: string }
export interface LyricResult { text: string; lines: LyricLine[]; ids: string[]; words: string[]; shapes: string[] }

const VERSE_SHAPES: Role[][] = [
  ['image', 'address', 'memory', 'promise'],
  ['question', 'image', 'promise', 'address'],
  ['memory', 'image', 'question', 'promise'],
  ['address', 'memory', 'image', 'boast'],
  ['image', 'memory', 'address', 'question'],
  ['boast', 'image', 'address', 'promise'],
];
const DEFAULT_TARGET: Record<Role, number> = { chant: 5, hook: 9, image: 9, address: 10, memory: 10, promise: 10, question: 9, boast: 10, rap: 14 };
const FALLBACK: Record<Role, Role[]> = {
  chant: ['hook'], hook: ['image', 'promise'], image: ['memory', 'hook'], address: ['question', 'hook'], memory: ['image', 'address'],
  promise: ['hook', 'address'], question: ['address', 'image'], boast: ['promise', 'image', 'hook'], rap: ['boast', 'image'],
};

/** Last sound of a line, for rhyming. Latin: from the last vowel group on; Tamil script: the last two letters. */
export function rhymeKey(line: string): string {
  const words = line.replace(/[!?.,;:"'“”‘’()-]+/g, ' ').trim().split(/\s+/);
  const w = words[words.length - 1] ?? '';
  if (/[஀-௿]/.test(w)) return w.slice(-2);
  const lw = w.toLowerCase().replace(/[^a-z]/g, '');
  const m = lw.match(/[aeiouy]+[^aeiouy]*$/);
  const tail = m ? m[0] : lw.slice(-2);
  return tail.length >= 2 ? tail : lw.slice(-2);
}

interface Cand { text: string; id: string; role: Role; words: string[]; off?: boolean }

function fillSlots(tpl: string, theme: (typeof THEMES)[ThemeId], col: 0 | 1 | 2, rng: Rng, words: string[]): string {
  return tpl.replace(/\{([anpt])\}/g, (_, k: 'a' | 'n' | 'p' | 't') => {
    const pick = rng.pick(theme.fill[k]);
    words.push(`${k}:${pick[0]}`);
    return pick[col];
  });
}

function candidates(themeId: ThemeId, role: Role, col: 0 | 1 | 2, rng: Rng): Cand[] {
  const theme = THEMES[themeId];
  // lines of related roles stand in when this theme has few (or no) lines of the role itself
  const pool: [Role, Tri[]][] = [[role, theme.lines[role] ?? []]];
  for (const r of FALLBACK[role]) pool.push([r, theme.lines[r] ?? []]);
  const out: Cand[] = [];
  for (const [r, list] of pool) {
    list.forEach((tri, i) => {
      const id = `${themeId}.${r}.${i}`;
      const tries = /\{[anpt]\}/.test(tri[col]) ? 4 : 1;
      for (let k = 0; k < tries; k++) {
        const words: string[] = [];
        let text = fillSlots(tri[col], theme, col, rng, words);
        text = text[0].toUpperCase() + text.slice(1);
        out.push({ text, id, role: r, words, off: r !== role });
      }
    });
  }
  return out;
}

/** Write a lyric sheet for the given sections. */
export function writeLyrics(opts: { sections: LyricSectionSpec[]; theme: ThemeId; lang: LyricLang; seed: number; memory?: LyricMemory }): LyricResult {
  const rng = new Rng(opts.seed);
  const mem = opts.memory ?? emptyMemory();
  const usedIds = new Set<string>();
  const usedWords = new Map<string, number>();
  const lines: LyricLine[] = [];
  const shapes: string[] = [];
  const out: string[] = [];
  const seen = new Set<string>();
  let hookChant: Cand | null = null;

  const colFor = (type: SectionType): 0 | 1 | 2 => {
    if (opts.lang !== 'mix') return COL[opts.lang];
    return type === 'rap' ? 0 : 1; // mix: Tamil script for sung parts, Tanglish for rap
  };

  const choose = (role: Role, target: number, col: 0 | 1 | 2, rhymeWith: string | null, salt: number): Cand => {
    const cands = candidates(opts.theme, role, col, rng.fork(salt));
    let best: Cand | null = null;
    let bestScore = -Infinity;
    for (const c of cands) {
      const syl = countSyllables(c.text);
      let s = -1.5 * Math.abs(syl - target) - (syl > target + 2 ? 2 : 0);
      if (c.off) s -= 4;
      if (usedIds.has(c.id)) s -= 40; // never repeat a line inside one sheet unless nothing else is left
      const recent = mem.ids.indexOf(c.id);
      if (recent >= 0) s -= 7 * (1 - recent / Math.max(40, mem.ids.length));
      for (const w of c.words) { s -= 2.5 * (usedWords.get(w) ?? 0); if (mem.words.includes(w)) s -= 1; }
      if (rhymeWith && rhymeKey(c.text) === rhymeWith) s += 3;
      s += rng.next() * 1.5;
      if (s > bestScore) { bestScore = s; best = c; }
    }
    return best ?? { text: '', id: 'none', role, words: [] };
  };

  const take = (sec: LyricSectionSpec, i: number, c: Cand, target: number) => {
    usedIds.add(c.id);
    for (const w of c.words) usedWords.set(w, (usedWords.get(w) ?? 0) + 1);
    lines.push({ section: sec.name, text: c.text, syl: countSyllables(c.text), target, role: c.role, id: c.id });
    out.push(c.text);
    void i;
  };

  opts.sections.forEach((sec, si) => {
    if (sec.type === 'intro' || sec.type === 'outro' || sec.type === 'bgm' || sec.type === 'drop') return;
    if (seen.has(sec.name)) return; // a repeated block sings the same words
    seen.add(sec.name);
    const col = colFor(sec.type);
    out.push(`[${sec.name}]`);
    const target = (i: number, role: Role) => sec.targets?.[i] || DEFAULT_TARGET[role];
    let roles: Role[];
    if (sec.type === 'hook') roles = Array.from({ length: sec.lines }, (_, i) => (i % 2 === 0 ? 'chant' : 'hook'));
    else if (sec.type === 'rap') roles = Array.from({ length: sec.lines }, () => 'rap');
    else if (sec.type === 'prehook') roles = rng.pick([['question', 'promise'], ['image', 'question'], ['address', 'promise']] as Role[][]);
    else if (sec.type === 'bridge') roles = rng.pick([['memory', 'promise'], ['question', 'promise'], ['image', 'address']] as Role[][]);
    else {
      // verse: pick a line-shape not used recently
      const scored = VERSE_SHAPES.map((sh, k) => ({ k, s: -(mem.shapes.indexOf(sh.join('-')) >= 0 ? 10 - Math.min(9, mem.shapes.indexOf(sh.join('-'))) : 0) - (shapes.includes(sh.join('-')) ? 20 : 0) + rng.next() * 2 }));
      scored.sort((a, b) => b.s - a.s);
      const sh = VERSE_SHAPES[scored[0].k];
      shapes.push(sh.join('-'));
      roles = sh;
    }
    while (roles.length < sec.lines) roles = roles.concat(roles);
    roles = roles.slice(0, sec.lines);
    let prev: string | null = null;
    roles.forEach((role, i) => {
      const tg = target(i, role);
      if (sec.type === 'hook' && role === 'chant' && hookChant && i > 0) {
        // the chant repeats inside the hook: that repetition is what makes it catchy
        take(sec, i, hookChant, tg);
        return;
      }
      const rhymeWith = i % 2 === 1 ? prev : null;
      const c = choose(role, tg, col, rhymeWith, si * 31 + i);
      if (sec.type === 'hook' && role === 'chant') hookChant = c;
      take(sec, i, c, tg);
      prev = rhymeKey(c.text);
    });
    out.push('');
  });

  const ids = [...new Set(lines.map((l) => l.id))];
  const words = [...usedWords.keys()];
  return { text: out.join('\n').trim() + '\n', lines, ids, words, shapes };
}

/** Add a sheet to the memory (most recent first, capped). */
export function remember(mem: LyricMemory, r: Pick<LyricResult, 'ids' | 'words' | 'shapes'>): LyricMemory {
  const merge = (a: string[], b: string[], cap: number) => [...b, ...a.filter((x) => !b.includes(x))].slice(0, cap);
  return { ids: merge(mem.ids, r.ids, 240), words: merge(mem.words, r.words, 160), shapes: merge(mem.shapes, r.shapes, 12) };
}

const KEY = 'swarasense.lyricMemory.v1';
export function loadLyricMemory(): LyricMemory {
  try {
    const raw = localStorage.getItem(KEY);
    const m = raw ? JSON.parse(raw) : null;
    return m && Array.isArray(m.ids) ? { ids: m.ids, words: m.words ?? [], shapes: m.shapes ?? [] } : emptyMemory();
  } catch { return emptyMemory(); }
}
export function saveLyricMemory(m: LyricMemory): void {
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* storage full or blocked: suggestions still work, they just repeat sooner */ }
}
export function clearLyricMemory(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
