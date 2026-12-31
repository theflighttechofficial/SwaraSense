// Prosody of a lyric line for setting it to a tune (FEATURES.md F13.2): syllables with vowel length, weight and
// stress, for Tamil, Telugu, Malayalam and Kannada, in their own scripts or typed in Latin letters (Tanglish and the
// like). Each syllable also carries its sounds (consonants before the vowel, the vowel, consonants after it), which
// the guide vocal sings. Rule-based, no dictionary beyond the short word lists below. Pure: no DOM, no storage.
//
// Rules used:
//   - long vowels: Tamil nedil, Telugu/Malayalam/Kannada deergha (aa, ii, uu, ee, oo) and the diphthongs ai and au;
//     Tamil ai is long only in the first syllable of a word (aikaara kurukkam: it shortens elsewhere).
//   - heavy syllables (guru): a long vowel, or a vowel closed by a consonant (a conjunct or a doubled consonant after
//     it, anusvara, a pulli or chillu consonant).
//   - stress: the first syllable of a word; when that one is short and open and the next has a long vowel, the second.
//   - Malayalam's half-u at the end of a word (samvruthokaram) is sung as a very short syllable.
// Latin spelling does not always show vowel length (e and o above all), so the rules there are a best guess: the
// Lyrics panel lets the user flip any syllable.

export type SungLanguage = 'tamil' | 'telugu' | 'malayalam' | 'kannada';
export const SUNG_LANGUAGES: readonly { id: SungLanguage; name: string }[] = [
  { id: 'tamil', name: 'Tamil' }, { id: 'telugu', name: 'Telugu' }, { id: 'malayalam', name: 'Malayalam' }, { id: 'kannada', name: 'Kannada' },
];

/** Vowels: short and long pairs, the diphthongs, vocalic r, and the Malayalam half-u. */
export type VowelSound = 'a' | 'aa' | 'i' | 'ii' | 'u' | 'uu' | 'e' | 'ee' | 'o' | 'oo' | 'ai' | 'au' | 'R' | 'U';
const LONG: ReadonlySet<string> = new Set(['aa', 'ii', 'uu', 'ee', 'oo', 'ai', 'au']);

export interface Syllable {
  /** as written (in Telugu, Malayalam and Kannada a conjunct is written with the syllable it opens) */
  text: string;
  /** consonants before the vowel: k g ng ch j ny T D N th dh n p b m y r R l L zh v sh s h f and aspirates (kh, bh...) */
  onset: string[];
  vowel: VowelSound;
  /** consonants that close the syllable */
  coda: string[];
  /** a long vowel (or a diphthong) */
  long: boolean;
  /** guru: a long vowel or a closed syllable */
  heavy: boolean;
  /** 1 = the word's stressed syllable, 0.4 = other heavy syllables, 0 = the rest */
  stress: number;
  /** index of the word in the line, and whether the syllable starts or ends it */
  word: number;
  first: boolean;
  last: boolean;
}

// ------------------------------------------------------------------------------------------------ scripts

const BLOCKS: [number, SungLanguage][] = [[0x0b80, 'tamil'], [0x0c00, 'telugu'], [0x0c80, 'kannada'], [0x0d00, 'malayalam']];
const blockOf = (cp: number): { base: number; lang: SungLanguage } | null => {
  for (const [base, lang] of BLOCKS) if (cp >= base && cp < base + 0x80) return { base, lang };
  return null;
};

/** The language a line's script belongs to, or null for Latin letters. */
export function scriptOf(line: string): SungLanguage | null {
  for (const ch of line) { const b = blockOf(ch.codePointAt(0)!); if (b) return b.lang; }
  return null;
}

// The South Indian Unicode blocks share one layout, so one table (offset inside the block) serves them all.
const INDEPENDENT: Record<number, VowelSound> = { 0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'ii', 0x09: 'u', 0x0a: 'uu', 0x0b: 'R', 0x0e: 'e', 0x0f: 'ee', 0x10: 'ai', 0x12: 'o', 0x13: 'oo', 0x14: 'au' };
const SIGN: Record<number, VowelSound> = { 0x3e: 'aa', 0x3f: 'i', 0x40: 'ii', 0x41: 'u', 0x42: 'uu', 0x43: 'R', 0x44: 'R', 0x46: 'e', 0x47: 'ee', 0x48: 'ai', 0x4a: 'o', 0x4b: 'oo', 0x4c: 'au', 0x57: 'au' };
const CONSONANT: Record<number, string> = {
  0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'ng', 0x1a: 'ch', 0x1b: 'chh', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'ny',
  0x1f: 'T', 0x20: 'Th', 0x21: 'D', 0x22: 'Dh', 0x23: 'N', 0x24: 'th', 0x25: 'thh', 0x26: 'dh', 0x27: 'dhh', 0x28: 'n', 0x29: 'n',
  0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm', 0x2f: 'y', 0x30: 'r', 0x31: 'R', 0x32: 'l', 0x33: 'L', 0x34: 'zh', 0x35: 'v',
  0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
};
const VIRAMA = 0x4d, ANUSVARA = 0x02, VISARGA = 0x03;
/** Malayalam chillu letters: consonants that only close a syllable. */
const CHILLU: Record<number, string> = { 0x7a: 'N', 0x7b: 'n', 0x7c: 'r', 0x7d: 'l', 0x7e: 'L', 0x7f: 'k', 0x4e: 'r' };

/** The nasal an anusvara stands for before a consonant (m when none follows). */
function homorganic(next: string | undefined): string {
  if (!next) return 'm';
  if (/^(k|g)h?$/.test(next)) return 'ng';
  if (/^(chh?|jh?)$/.test(next)) return 'ny';
  if (/^(T|D)h?$/.test(next)) return 'N';
  if (/^(th|dh|thh|dhh)$/.test(next)) return 'n';
  return 'm';
}

interface Raw { text: string; onset: string[]; vowel: VowelSound; coda: string[] }

/**
 * Tamil letters do not show voicing: a stop is voiceless at the start of a word, when doubled and after another
 * stop, voiced after a nasal and between vowels. `prev` is the consonant just before it, `first` whether it opens the word.
 */
function tamilStop(c: string, prev: string | undefined, first: boolean, doubled: boolean): string {
  if (doubled) return c === 'R' ? 'T' : c;
  if (prev && ['k', 'ch', 'T', 'th', 'p', 'R'].includes(prev)) return c;
  const afterNasal = !!prev && ['ng', 'ny', 'N', 'n', 'm'].includes(prev);
  switch (c) {
    case 'k': return first ? 'k' : 'g';
    case 'ch': return afterNasal ? 'j' : 's';
    case 'T': return 'D';
    case 'th': return first ? 'th' : 'dh';
    case 'p': return first ? 'p' : 'b';
    case 'R': return afterNasal ? 'D' : 'R';
    default: return c;
  }
}

function scriptWord(word: string, lang: SungLanguage): Raw[] {
  const out: Raw[] = [];
  const cps = [...word.normalize('NFC')];
  let cluster: { c: string; text: string }[] = [];
  const flushCoda = () => {
    // consonants with no vowel at the end of the word close the last syllable
    const last = out[out.length - 1];
    if (!cluster.length) return;
    if (last) { for (const x of cluster) { last.coda.push(x.c); last.text += x.text; } }
    else out.push({ text: cluster.map((x) => x.text).join(''), onset: cluster.map((x) => x.c), vowel: 'U', coda: [] });
    cluster = [];
  };
  const open = (vowel: VowelSound, text: string) => {
    const prev = out[out.length - 1];
    let onset = cluster;
    if (prev && cluster.length > 1) {
      if (lang === 'tamil') {
        // pulli consonants are written, and sung, with the syllable before them
        for (const x of cluster.slice(0, -1)) { prev.coda.push(x.c); prev.text += x.text; }
        onset = cluster.slice(-1);
      } else {
        // the first consonant of a conjunct closes the syllable before it, but is written in the conjunct
        prev.coda.push(cluster[0].c);
      }
    }
    const sounds = prev && lang !== 'tamil' && cluster.length > 1 ? cluster.slice(1).map((x) => x.c) : onset.map((x) => x.c);
    out.push({ text: onset.map((x) => x.text).join('') + text, onset: sounds, vowel, coda: [] });
    cluster = [];
  };
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i].codePointAt(0)!;
    const b = blockOf(cp);
    if (!b) continue; // joiners and stray marks
    const o = cp - b.base;
    if (CONSONANT[o]) {
      // the consonant, then its vowel sign, a virama, or the inherent a
      let j = i + 1;
      while (j < cps.length && (cps[j] === '\u200c' || cps[j] === '\u200d')) j++;
      const nx = j < cps.length ? cps[j].codePointAt(0)! - b.base : -1;
      if (nx === VIRAMA) {
        cluster.push({ c: CONSONANT[o], text: cps[i] + cps[j] });
        i = j;
      } else {
        cluster.push({ c: CONSONANT[o], text: cps[i] });
        if (SIGN[nx]) { open(SIGN[nx], cps[j]); i = j; } else open('a', '');
      }
    } else if (INDEPENDENT[o]) { flushCoda(); open(INDEPENDENT[o], cps[i]); }
    else if (o === ANUSVARA || o === VISARGA) {
      const last = out[out.length - 1];
      if (last) { last.coda.push(o === ANUSVARA ? 'M' : 'h'); last.text += cps[i]; }
    } else if (lang === 'malayalam' && CHILLU[o]) {
      const last = out[out.length - 1];
      if (last) { last.coda.push(CHILLU[o]); last.text += cps[i]; }
    }
  }
  if (lang === 'malayalam' && cluster.length && out.length) {
    // the half-u: a last consonant with a virama is its own very short syllable; a doubled one closes the one before
    const prev = out[out.length - 1];
    if (cluster.length > 1) prev.coda.push(cluster[0].c);
    out.push({ text: cluster.map((x) => x.text).join(''), onset: (cluster.length > 1 ? cluster.slice(1) : cluster).map((x) => x.c), vowel: 'U', coda: [] });
    cluster = [];
  }
  flushCoda();
  out.forEach((s, i) => {
    const k = s.coda.length - 1;
    const next = out[i + 1]?.onset[0];
    // anusvara takes the place of the stop after it
    if (s.coda[k] === 'M') s.coda[k] = homorganic(next);
    // Malayalam doubled R is a hard t, and R after n is d-like
    if (lang === 'malayalam' && next === 'R' && (s.coda[k] === 'R' || s.coda[k] === 'n')) {
      out[i + 1].onset[0] = s.coda[k] === 'R' ? 'T' : 'D';
      if (s.coda[k] === 'R') s.coda[k] = 'T';
    }
  });
  if (lang === 'tamil') {
    // voicing, now that neighbours are known
    out.forEach((s, i) => {
      const before = i ? out[i - 1].coda : [];
      const raw = s.onset[0];
      const prev = before[before.length - 1];
      if (raw) s.onset[0] = tamilStop(raw, prev, i === 0, !!prev && prev === raw);
      if (prev && prev === raw && raw === 'R') before[before.length - 1] = 'T';
    });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ Latin letters

const LATIN_VOWEL: [string, VowelSound][] = [
  ['aa', 'aa'], ['ā', 'aa'], ['ae', 'ee'], ['ai', 'ai'], ['au', 'au'], ['a', 'a'],
  ['ee', 'ii'], ['ea', 'ee'], ['ē', 'ee'], ['e', 'e'],
  ['ii', 'ii'], ['ī', 'ii'], ['ie', 'ii'], ['i', 'i'],
  ['oo', 'uu'], ['oa', 'oo'], ['ou', 'au'], ['ō', 'oo'], ['o', 'o'],
  ['uu', 'uu'], ['ū', 'uu'], ['u', 'u'],
];
const LATIN_CONSONANT: [string, string[]][] = [
  ['ksh', ['k', 'sh']], ['chh', ['chh']], ['sh', ['sh']], ['ch', ['ch']], ['th', ['th']], ['dh', ['dh']], ['zh', ['zh']], ['kh', ['kh']], ['gh', ['gh']],
  ['ph', ['ph']], ['bh', ['bh']], ['jh', ['jh']], ['ng', ['ng']], ['nj', ['ny', 'j']], ['gn', ['ny']], ['ny', ['ny']], ['ck', ['k', 'k']], ['qu', ['k', 'v']],
  ['b', ['b']], ['c', ['k']], ['d', ['D']], ['f', ['f']], ['g', ['g']], ['h', ['h']], ['j', ['j']], ['k', ['k']], ['l', ['l']], ['m', ['m']], ['n', ['n']],
  ['p', ['p']], ['q', ['k']], ['r', ['r']], ['s', ['s']], ['t', ['T']], ['v', ['v']], ['w', ['v']], ['x', ['k', 's']], ['y', ['y']], ['z', ['zh']],
];
const LONG_OF: Partial<Record<VowelSound, VowelSound>> = { a: 'aa', i: 'ii', u: 'uu', e: 'ee', o: 'oo' };

/**
 * Words (or word beginnings) whose first e or o is long although Latin spelling writes a single letter. Common song
 * words only; everything else with a single e or o in the first syllable counts as short.
 */
const LONG_EO: Record<SungLanguage, RegExp> = {
  tamil: /^(megam|mele|melum|mel|neram|nera|nesam|nesi|thedi|thedu|theda|then|thene|theeni|thevai|theva|dev|deva|devi|desam|vendum|venum|venaam|vela|velai|vera|veru|vegam|vega|veppa|kelu|kel|ketta|ketten|kett|kekk|kelvi|pesa|pesu|pesi|per|pera|perai|sera|sernthu|serndhu|sevai|seval|eri|edho|etho|eno|en(da|di)$|yen|podhum|pothum|pona|ponen|ponaal|pone|poga|pogum|pogi|poren|poyi|poven|pochu|pola|pole|podu|podra|kovil|koyil|kobam|kolam|kodai|sogam|sokam|soru|thozh|thola|tholil|thottam|thoda|thogai|mogam|moham|mothal|modhal|odi|odum|odu|oda|oram|oramaa|osai|oviyam|jodi|yosi|nokk|roja|thorum|thondr|thonum|thonu|moru)/,
  telugu: /^(prema|premi|nenu|neeve|megham|megh|deva|devi|desam|vela|velu|chethi|cheyi|chese|cheru|chera|chenu|thene|kosam|roj|kopam|lokam|jodi|thodu|thota|pothe|potha|poyi|podham|poye|kodi|koyila|medha|meda|repu|roja|sokam|moham|veyi|vese|velthe|eti|edo|gola|godari)/,
  malayalam: /^(megham|premam|devi|deva|desam|neram|thedi|thedu|mele|kelkk|ketta|kett|keri|vegam|venda|venam|venal|sneham|chettan|chechi|chor|etho|elam|olam|onam|oram|orma|pokaam|pokam|pokum|poka|poyi|pole|poru|thonn|thoni|moham|mohi|roja|kovil|kolam|nokk|njaan|sokam|jodi)/,
  kannada: /^(prema|megha|devi|deva|desha|vela|beku|beda|bere|hegu|hege|helu|hogu|hogi|hoda|kelu|koti|lokada|loka|moha|modala|nodu|noda|odu|roja|sokha|thota|jote|jodi)/,
};

/** Everyday English words that film lyrics borrow, as [text|onset|vowel|coda] syllables (their spelling misleads). */
const ENGLISH: Record<string, string> = {
  love: 'love|l|a|v', life: 'life|l|ai|f', time: 'time|T|ai|m', line: 'line|l|ai|n', mind: 'mind|m|ai|n D', night: 'night|n|ai|T', light: 'light|l|ai|T', high: 'high|h|ai|',
  my: 'my|m|ai|', baby: 'ba|b|ee|,by|b|i|', game: 'game|g|ee|m', name: 'name|n|ee|m', shake: 'shake|sh|ee|k', style: 'style|s T|ai|l', smile: 'smile|s m|ai|l',
  phone: 'phone|f|oo|n', alone: 'a||a|,lone|l|oo|n', home: 'home|h|oo|m', rose: 'rose|r|oo|s', one: 'one|v|a|n', come: 'come|k|a|m', some: 'some|s|a|m', dance: 'dance|D|aa|n s',
  the: 'the|dh|a|', a: 'a||e|', you: 'you|y|uu|', me: 'me|m|ii|', we: 'we|v|ii|', he: 'he|h|ii|', she: 'she|sh|ii|', be: 'be|b|ii|', so: 'so|s|oo|', no: 'no|n|oo|', go: 'go|g|oo|',
  girl: 'girl|g|e|r l', boy: 'boy|b|aa|y', beat: 'beat|b|ii|T', party: 'par|p|aa|r,ty|T|i|', music: 'mu|m y|uu|,sic|s|i|k', crazy: 'cra|k r|ee|,zy|s|i|',
  heart: 'heart|h|aa|r T', hero: 'he|h|ii|,ro|r|oo|', super: 'su|s|uu|,per|p|a|r', world: 'world|v|e|r l D', wait: 'wait|v|ee|T', day: 'day|D|ee|', way: 'way|v|ee|', hey: 'hey|h|ee|', okay: 'o||oo|,kay|k|ee|', bye: 'bye|b|ai|',
};

function englishWord(w: string): Raw[] | null {
  const spec = Object.prototype.hasOwnProperty.call(ENGLISH, w) ? ENGLISH[w] : undefined;
  if (!spec) return null;
  const list = (s: string | undefined) => (s ? s.split(' ').filter(Boolean) : []);
  return spec.split(',').map((x) => { const [text, on, v, co] = x.split('|'); return { text, onset: list(on), vowel: v as VowelSound, coda: list(co) }; });
}

type Tok = { v: VowelSound; text: string; forced?: boolean } | { c: string[]; text: string };

function latinWord(word: string, lang: SungLanguage): Raw[] {
  const w = word.toLowerCase();
  const eng = englishWord(w.replace(/[^a-z]/g, ''));
  if (eng) return eng;
  // letters into vowel and consonant tokens, longest match first; "e:" forces a long vowel
  const toks: Tok[] = [];
  for (let i = 0; i < w.length;) {
    if (w[i] === ':') {
      const last = toks[toks.length - 1];
      if (last && 'v' in last && LONG_OF[last.v]) { last.v = LONG_OF[last.v]!; last.forced = true; last.text += word[i]; }
      i++;
      continue;
    }
    const v = LATIN_VOWEL.find(([s]) => w.startsWith(s, i));
    if (v) { toks.push({ v: v[1], text: word.slice(i, i + v[0].length) }); i += v[0].length; continue; }
    const c = LATIN_CONSONANT.find(([s]) => w.startsWith(s, i));
    if (c) { toks.push({ c: c[1], text: word.slice(i, i + c[0].length) }); i += c[0].length; continue; }
    i++;
  }
  const vowels = toks.map((t, i) => ('v' in t ? i : -1)).filter((i) => i >= 0);
  if (!vowels.length) return [];
  const out: Raw[] = [];
  let at = 0;
  vowels.forEach((vi, k) => {
    const tv = toks[vi] as { v: VowelSound; text: string; forced?: boolean };
    // consonants before this vowel that belong to it: all of them at the start of the word, else those left over
    const before = toks.slice(at, vi) as { c: string[]; text: string }[];
    const s: Raw = { text: before.map((x) => x.text).join('') + tv.text, onset: before.flatMap((x) => x.c), vowel: tv.v, coda: [] };
    if (k === 0 && s.onset.length > 1 && s.onset[0] === 'ny' && s.onset[1] === 'j') s.onset = ['ny']; // "njaan"
    at = vi + 1;
    const nextV = vowels[k + 1];
    const between = toks.slice(at, nextV ?? toks.length) as { c: string[]; text: string }[];
    if (nextV === undefined) {
      for (const x of between) { s.coda.push(...x.c); s.text += x.text; }
      at = toks.length;
    } else {
      const n = between.reduce((a, x) => a + x.c.length, 0);
      if (between.length === 1 && between[0].c.length === 1 && between[0].c[0] === 'ng') {
        // "thanga": the nasal closes this syllable and a g opens the next
        s.coda.push('ng');
        between[0] = { c: ['g'], text: between[0].text };
      } else if (n >= 2) {
        // the last consonant opens the next syllable, with a stop before an r, l, y or v when another precedes them
        const all = between.flatMap((x) => x.c);
        const glide = all.length >= 3 && ['r', 'l', 'y', 'v'].includes(all[all.length - 1]) && /^(k|g|ch|j|T|D|th|dh|p|b|s|sh)h?$/.test(all[all.length - 2]);
        const keep = glide ? 2 : 1;
        // whole tokens move to this syllable's text while enough consonants remain for the next
        let left = n;
        while (between.length && left - between[0].c.length >= keep) { const x = between.shift()!; s.coda.push(...x.c); s.text += x.text; left -= x.c.length; }
        if (left > keep) { const x = between[0]; s.coda.push(...x.c.slice(0, left - keep)); between[0] = { c: x.c.slice(left - keep), text: x.text }; }
      }
      toks.splice(at, nextV - at, ...between);
      const shift = (nextV - at) - between.length;
      if (shift) for (let q = k + 1; q < vowels.length; q++) vowels[q] -= shift;
    }
    out.push(s);
  });
  // vowel length the spelling hides
  const bare = w.replace(/[^a-zāēīōū]/g, '');
  const first = out[0], last = out[out.length - 1];
  if (out.length === 1 && !first.coda.length && LONG_OF[first.vowel]) first.vowel = LONG_OF[first.vowel]!; // "po", "va": an open one-syllable word is long
  else if ((first.vowel === 'e' || first.vowel === 'o') && LONG_EO[lang].test(bare)) first.vowel = LONG_OF[first.vowel]!;
  if (out.length > 1 && !last.coda.length) {
    if (last.vowel === 'e' && (lang === 'tamil' || lang === 'telugu')) last.vowel = 'ee';
    if (last.vowel === 'o') last.vowel = 'oo';
  }
  // Tamil "I" and "we" verb endings: "poven", "nadappom"
  if (lang === 'tamil' && out.length > 1 && last.coda.length === 1 && ((last.vowel === 'e' && last.coda[0] === 'n') || (last.vowel === 'o' && last.coda[0] === 'm'))) last.vowel = LONG_OF[last.vowel]!;
  return out;
}

// ------------------------------------------------------------------------------------------------ lines

/** Words of a line: punctuation, hyphens and anything in brackets left out. */
export function wordsOf(line: string): string[] {
  return line.replace(/\(.*?\)|\[.*?\]/g, ' ').split(/[\s\-–—,.!?;"“”‘’'/|]+/).filter((w) => /[\p{L}\p{M}]/u.test(w));
}

/** The syllables of a lyric line, in singing order. `lang` is used for Latin letters; a script decides for itself. */
export function prosodyOf(line: string, lang: SungLanguage = 'tamil'): Syllable[] {
  const out: Syllable[] = [];
  wordsOf(line).forEach((word, wi) => {
    const script = scriptOf(word);
    const raw = script ? scriptWord(word, script) : latinWord(word, lang);
    const L = script ?? lang;
    const syl = raw.map((s, i): Syllable => {
      const long = LONG.has(s.vowel) && !(L === 'tamil' && s.vowel === 'ai' && i > 0);
      return { ...s, long, heavy: long || s.coda.length > 0, stress: 0, word: wi, first: i === 0, last: i === raw.length - 1 };
    });
    if (syl.length) {
      const second = syl.length > 1 && !syl[0].heavy && syl[1].long ? 1 : 0;
      syl.forEach((s, i) => { s.stress = i === second ? 1 : s.heavy ? 0.4 : 0; });
    }
    out.push(...syl);
  });
  return out;
}

/** The same syllables with some vowels flipped between long and short (indexes the user corrected). */
export function flipLength(syl: readonly Syllable[], flips: ReadonlySet<number>): Syllable[] {
  return syl.map((s, i) => (flips.has(i) ? { ...s, long: !s.long, heavy: !s.long || s.coda.length > 0 } : s));
}

/** A line cut in two at the word boundary nearest the middle (a comma wins when it is close). Null for one word. */
export function splitLine(line: string, lang: SungLanguage = 'tamil'): [string, string] | null {
  const parts = line.trim().split(/(\s+)/);
  const words = parts.filter((x) => x.trim());
  if (words.length < 2) return null;
  const counts = words.map((w) => prosodyOf(w, lang).length);
  const total = counts.reduce((a, b) => a + b, 0);
  let best = 1, bestCost = Infinity, acc = 0;
  for (let k = 1; k < words.length; k++) {
    acc += counts[k - 1];
    const cost = Math.abs(acc - total / 2) - (/[,;:.!?]$/.test(words[k - 1]) ? 2.5 : 0);
    if (cost < bestCost) { bestCost = cost; best = k; }
  }
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
}
