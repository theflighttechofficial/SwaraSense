// Syllable counting for lyric lines in Tamil script, Tanglish (Tamil in Latin letters) and English.

const TAMIL_VOWEL = /[அ-ஔ]/;
const TAMIL_CONS = /[க-ஹ]/;
const PULLI = '்';

/** Tamil script: every vowel letter and every consonant not silenced by a pulli (்) is one sung syllable. */
function tamilCount(word: string): number {
  let n = 0;
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    if (TAMIL_VOWEL.test(ch)) n++;
    else if (TAMIL_CONS.test(ch) && word[i + 1] !== PULLI) n++;
  }
  return n;
}

/** Latin letters: groups of vowels, with a silent final "e" dropped for English-looking words. */
function latinCount(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  const groups = w.match(/[aeiou]+|(?<![aeiou])y(?![aeiou])/g)?.length ?? 0;
  let n = groups;
  if (n > 1 && /[^aeiouy]e$/.test(w) && !/(le|ee)$/.test(w)) n--; // "love", "time" -> 1
  return Math.max(1, n);
}

export function countSyllables(line: string): number {
  const clean = line.replace(/\(.*?\)|\[.*?\]/g, ' ');
  let n = 0;
  for (const word of clean.split(/[\s\-–—,.!?;:"'“”‘’/]+/)) {
    if (!word) continue;
    if (/[஀-௿]/.test(word)) n += tamilCount(word) + latinCount(word.replace(/[஀-௿]/g, ''));
    else n += latinCount(word);
  }
  return n;
}

export interface LyricSection { name: string; lines: string[] }

/** Split a lyric sheet on "[Hook]" or "# Hook" headers. Lines before any header go in "Lyrics". */
export function parseLyrics(text: string): LyricSection[] {
  const out: LyricSection[] = [];
  let cur: LyricSection | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^\[(.+)\]$/) || line.match(/^#\s*(.+)$/);
    if (m) { cur = { name: m[1].trim(), lines: [] }; out.push(cur); continue; }
    if (!line) continue;
    if (!cur) { cur = { name: 'Lyrics', lines: [] }; out.push(cur); }
    cur.lines.push(line);
  }
  return out;
}

export type Fit = 'good' | 'long' | 'short' | 'empty';

/** Compare words to notes: one syllable per note is ideal; a few spare notes can be held (melisma). */
export function fitFor(syllables: number, notes: number): Fit {
  if (!syllables) return 'empty';
  if (syllables > notes + 2) return 'long';
  if (syllables < Math.max(1, notes - 4)) return 'short';
  return 'good';
}
