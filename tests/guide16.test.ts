// Phase 16 (FEATURES.md F16.1): what the guide voice sings and when. The sound itself is measured in the browser
// (src/studio/selftestVoice.ts).
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/generate/rng';
import { bankFor, CONSONANTS, onsetSeconds, planNote, VOWELS_SUNG, type SungVowel, type Syl } from '../src/studio/instruments/phones';
import { readWords, singLine, type LineNote, type SingOptions } from '../src/studio/instruments/sing';
import { prosodyOf, SUNG_LANGUAGES } from '../src/theory/prosody';
import { check } from './util/check';

const OPTIONS: SingOptions = { words: 'words', vowel: 'aa', lang: 'tamil', swara: () => 'S' };
/** A line of notes 0.4 s long, end to end, with these syllables on them. */
const line = (lys: (string | undefined)[], d = 0.4): LineNote[] => lys.map((ly, i) => ({ t: 1 + i * d, d, midi: 60 + (i % 5), ...(ly ? { ly } : {}) }));
const text = (s: Syl) => `${s.on.join('')}.${s.v}${s.co.length ? `.${s.co.join('')}` : ''}${s.hold ? '~' : ''}${s.open ? '+' : ''}`;

describe('sounds of the guide voice', () => {
  it('has every consonant and vowel the prosody module can name', () => {
    const seen = new Set<string>(), vowels = new Set<string>();
    const lines: [string, 'tamil' | 'telugu' | 'malayalam' | 'kannada'][] = [
      ['காலை நேரம் பூக்கள் பாடும் ஞாயிறு வாழ்க்கை எழில் ஒளி ஐயா ஔவை', 'tamil'], ['ప్రేమ నీవే నా ప్రాణం ఘనమైన ఛాయ ఝరి ఠీవి ఢంకా థ ధ ఫల భాష శ్రీ షష్ హృదయం', 'telugu'],
      ['സ്നേഹം മഴ പോലെ വരും അവൾ പാട്ട് ഞാൻ റോസ്', 'malayalam'], ['ಪ್ರೀತಿ ನಿನ್ನ ಕಣ್ಣು ಳ ಖಗ', 'kannada'],
      ['kaalai neram jhanana phone fast ghoshti chhaya bhoomi kshemam world music', 'tamil'],
    ];
    for (const [l, lang] of lines) for (const s of prosodyOf(l, lang)) { vowels.add(s.vowel); for (const c of [...s.onset, ...s.coda]) seen.add(c); }
    expect([...seen].filter((c) => !CONSONANTS[c])).toEqual([]);
    expect([...vowels].filter((v) => !(v in VOWELS_SUNG))).toEqual([]);
    expect(seen.size).toBeGreaterThan(28);
  });

  it('plans any syllables in order: steps never overlap, vowels start on the beat when there is room', () => {
    const rng = new Rng(16);
    const cs = Object.keys(CONSONANTS), vs = Object.keys(VOWELS_SUNG) as SungVowel[];
    const pick = <T,>(a: readonly T[]) => a[Math.floor(rng.next() * a.length)];
    for (let k = 0; k < 4000; k++) {
      const syl = Array.from({ length: 1 + Math.floor(rng.next() * 2.2) }, (): Syl => ({ on: Array.from({ length: Math.floor(rng.next() * 3.4) }, () => pick(cs)), v: pick(vs), co: Array.from({ length: Math.floor(rng.next() * 2.4) }, () => pick(cs)), ...(rng.next() < 0.15 ? { hold: true } : {}), ...(rng.next() < 0.15 ? { open: true } : {}) }));
      const dur = 0.04 + rng.next() * rng.next() * 3, lead = rng.next() * 0.25;
      const joined = rng.next() < 0.5, next = rng.next() < 0.5 ? Math.min(0.45 * dur, rng.next() * 0.17) : undefined;
      const req = { syl, lead, ...(joined ? { from: { v: pick(vs), midi: 60 } } : { rest: rng.next() * 2 }), ...(next !== undefined ? { next } : {}) };
      const p = planNote(req, dur);
      const tell = () => `${JSON.stringify(req)} ${dur}: ${JSON.stringify(p)}`;
      check(p.start <= 0 && p.start >= -lead - 1e-9 && p.start >= -0.2241, tell);
      for (let i = 1; i < p.segs.length; i++) check(p.segs[i].t >= p.segs[i - 1].t + p.segs[i - 1].ramp - 1e-9, tell);
      check(p.segs.every((s) => s.ramp >= 0 && s.a >= 0 && s.a <= 1 && s.F.every((f) => f >= 200 && f <= 3200)), tell);
      check(p.noises.every((n) => n.d > 0 && n.a > 0 && Number.isFinite(n.t) && n.t < p.off + 0.001), tell);
      check(p.off > p.start + 0.015 && p.vowelAt.length === syl.length && p.vowelAt.every((v, i) => !i || v > p.vowelAt[i - 1]), tell);
      // the first vowel is on the beat when its consonants had room before it, and never later than they need
      const want = onsetSeconds(syl[0]);
      check(Math.abs(p.vowelAt[0] - (lead >= want ? 0 : Math.max(0, Math.min(0.045, want, dur * 0.4) - lead))) < 0.0005, tell);
    }
  });

  it('a voiceless stop is a silence then a burst; a nasal keeps the voice; an s is a hiss without voice', () => {
    const at = (c: string, t: number) => { const p = planNote({ syl: [{ on: [c], v: 'aa', co: [] }], lead: 0.2, from: { v: 'aa', midi: 60 } }, 0.5); return p.segs.filter((s) => s.t + s.ramp <= t + 1e-9).at(-1)!.a; };
    for (const c of ['k', 'T', 'th', 'p', 'ch', 's', 'sh', 'f']) expect(at(c, -0.06), c).toBe(0);
    for (const c of ['m', 'n', 'N', 'ny', 'ng', 'l', 'L', 'zh', 'y', 'v']) expect(at(c, -0.058), c).toBeGreaterThan(0.45);
    for (const c of ['g', 'D', 'dh', 'b', 'j']) { expect(at(c, -0.06), c).toBeGreaterThan(0.1); expect(at(c, -0.06), c).toBeLessThan(0.4); }
    const noises = (c: string) => planNote({ syl: [{ on: [c], v: 'aa', co: [] }], lead: 0.2 }, 0.5).noises;
    expect(noises('s')[0].f).toBeGreaterThan(5000);
    expect(noises('sh')[0].f).toBeLessThan(4000);
    expect(noises('m')).toEqual([]);
    expect(noises('kh').some((n) => n.through)).toBe(true);
    // the k of "ki" is brighter than the k of "ku"
    const k = (v: SungVowel) => planNote({ syl: [{ on: ['k'], v, co: [] }], lead: 0.2 }, 0.5).noises[0].f;
    expect(k('ii')).toBeGreaterThan(k('uu') * 1.5);
  });

  it('keeps the vowels nearly level and the first formant at or above the pitch', () => {
    for (const hz of [110, 165, 220, 330, 494, 700]) for (const v of Object.keys(VOWELS_SUNG) as SungVowel[]) for (const size of [1, 1.16]) {
      const b = bankFor(VOWELS_SUNG[v][0], hz, { size, top: 1, bright: 0.6 });
      expect(b.F[0], v).toBeGreaterThanOrEqual(hz);
      for (let i = 1; i < 5; i++) expect(b.F[i], v).toBeGreaterThan(b.F[i - 1]);
      expect(b.g.every((g) => Number.isFinite(g) && Math.abs(g) < 12), `${v} ${hz}: ${b.g}`).toBe(true);
      expect(Math.sign(b.g[0])).toBe(1); expect(Math.sign(b.g[1])).toBe(-1);
    }
  });
});

describe('words on the notes', () => {
  it('reads a word over its notes as a whole: a Tamil k between vowels is a g, one that opens the word is a k', () => {
    const r = readWords(['கா-', 'கம்'], 'tamil') as Syl[][];
    expect(r.map((x) => x[0].on)).toEqual([['k'], ['g']]);
    expect(r[1][0].co).toEqual(['m']);
    const split = readWords(['thaa-', 'ma-', 'rai', undefined, 'poo'], 'tamil');
    expect(split.map((x) => (Array.isArray(x) ? x.map(text).join(' ') : x))).toEqual(['th.aa', 'm.a', 'r.ai', null, 'p.uu']);
  });

  it('a held note goes on with the vowel, and what closes the syllable waits for its last note', () => {
    const s = singLine(line(['kaan', '_', '_', 'paa-', 'dai']), OPTIONS).map((x) => x!.sing);
    expect(s.map((x) => x.syl.map(text).join(' '))).toEqual(['k.aa.n+', '.aa.n~+', '.aa.n~', 'p.aa', 'D.ai']);
    // the diphthong "ai" stays open until its last note
    const d = singLine(line(['kai', '_']), OPTIONS).map((x) => x!.sing);
    expect(d.map((x) => text(x.syl[0]))).toEqual(['k.ai+', '.ai~']);
    expect(d[1].from!.v).toBe('aa');
    // notes without words in the middle of a sung line hold too; after a rest they are a vowel
    const m = singLine([...line(['paa', undefined]), { t: 3, d: 0.4, midi: 60 }], OPTIONS).map((x) => x!.sing);
    expect(m.map((x) => text(x.syl[0]))).toEqual(['p.aa+', '.aa~', '.aa']);
    expect(m[2].from).toBeUndefined();
    expect(m[2].rest).toBeGreaterThan(1);
  });

  it('consonants take their time from the note before, and that note ends where they begin', () => {
    const s = singLine(line(['paa', 'saa', 'raa']), OPTIONS).map((x) => x!);
    for (let i = 1; i < 3; i++) {
      expect(s[i].sing.lead).toBeCloseTo(onsetSeconds(s[i].sing.syl[0]), 6);
      expect(s[i - 1].sing.next).toBeCloseTo(s[i].sing.lead, 6);
      const before = planNote(s[i - 1].sing, s[i - 1].d), after = planNote(s[i].sing, s[i].d);
      expect(before.off).toBeCloseTo(0.4 + after.start, 6);
      expect(after.vowelAt[0]).toBeCloseTo(0, 6);
    }
    // on short notes they are squeezed to under half of the note before
    const fast = singLine(line(['saa', 'saa', 'saa'], 0.12), OPTIONS).map((x) => x!);
    expect(fast[1].sing.lead).toBeCloseTo(0.45 * 0.12, 6);
    // the first note of a song has no time before it
    const first = singLine([{ t: 0, d: 0.5, midi: 60, ly: 'saa' }], OPTIONS)[0]!;
    expect(first.sing.lead).toBe(0);
    expect(planNote(first.sing, first.d).vowelAt[0]).toBeCloseTo(0.045, 6);
  });

  it('sings one line: the top note of a chord, each note until the next', () => {
    const s = singLine([{ t: 0.5, d: 2, midi: 55 }, { t: 0.5, d: 2, midi: 62 }, { t: 1, d: 0.5, midi: 60 }], OPTIONS);
    expect(s[0]).toBeNull();
    expect(s[1]!.d).toBeCloseTo(0.5, 6);
    expect(s[2]!.sing.from).toEqual({ v: 'aa', midi: 62 });
  });

  it('without words it sings a vowel, or the swaras by name', () => {
    const v = singLine(line([undefined, undefined, undefined]), { ...OPTIONS, vowel: 'oo' }).map((x) => text(x!.sing.syl[0]));
    expect(v).toEqual(['.oo', '.oo', '.oo']);
    const again = singLine([0, 1].map((i) => ({ t: 1 + i * 0.4, d: 0.4, midi: 60 })), OPTIONS).map((x) => text(x!.sing.syl[0]));
    expect(again).toEqual(['.aa', 'h.aa']);
    const names = ['S', 'R2', 'G3', 'M1', 'P', 'D2', 'N3'];
    const s = singLine(names.map((_, i) => ({ t: 1 + i, d: 0.9, midi: i, ly: 'kaa' })), { ...OPTIONS, words: 'swaras', swara: (m) => names[m] }).map((x) => text(x!.sing.syl[0]));
    expect(s).toEqual(['s.aa', 'r.ii', 'g.aa', 'm.aa', 'p.aa', 'dh.aa', 'n.ii']);
  });

  it('sings every language it can read', () => {
    const word: Record<string, [string, string]> = { tamil: ['நிலா', 'n.i l.aa'], telugu: ['ప్రేమ', 'pr.ee m.a'], malayalam: ['മഴ', 'm.a zh.a'], kannada: ['ಪ್ರೀತಿ', 'pr.ii th.i'] };
    for (const l of SUNG_LANGUAGES) expect((readWords([word[l.id][0]], l.id)[0] as Syl[]).map(text).join(' '), l.id).toBe(word[l.id][1]);
  });
});
