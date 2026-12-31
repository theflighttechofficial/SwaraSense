// Which sounds each note of a singing track sings, and how the notes join (Phase 16, FEATURES.md F16.1). It reads the
// syllables written on the notes (`StudioNote.ly`), word by word, so that the sounds are those of the whole word: a
// Tamil k between two vowels is sung as a g. phones.ts turns the result into a timeline. Pure.
import { HOLD } from '../../compose/lyricfit';
import { getRaga, labelFor } from '../../theory/ragas';
import { prosodyOf, SUNG_LANGUAGES, type SungLanguage } from '../../theory/prosody';
import type { StudioEv } from '../compile';
import type { Project, Track } from '../model';
import { tunedNote } from '../tuning';
import { onsetSeconds, type SingReq, type SungVowel, type Syl } from './phones';

/** A track played by the guide voice. */
export const isSinger = (t: Pick<Track, 'patch'>): boolean => t.patch?.engine === 'wind' && t.patch.params.model === 'guide';

/** What the voice sings: the words on the notes, one vowel, or the names of the swaras. */
export const SINGS = ['words', 'vowel', 'swaras'] as const;
export type Sings = (typeof SINGS)[number];
export interface SingOptions {
  words: Sings;
  /** for notes without words */
  vowel: SungVowel;
  /** how words in Latin letters are read (other scripts say it themselves) */
  lang: SungLanguage;
  /** the swara of a pitch, such as "G3" */
  swara: (midi: number) => string;
}

/** The instrument's vowel setting as a sung vowel ("ee" as in see, "oo" as in moon, "oh" as in go). */
const VOWEL_OF: Readonly<Record<string, SungVowel>> = { aa: 'aa', ee: 'ii', oo: 'uu', oh: 'oo', mm: 'mm' };
export const vowelOf = (x: unknown): SungVowel => VOWEL_OF[String(x)] ?? 'aa';

const SWARA: Readonly<Record<string, Syl>> = {
  S: { on: ['s'], v: 'aa', co: [] }, R: { on: ['r'], v: 'ii', co: [] }, G: { on: ['g'], v: 'aa', co: [] }, M: { on: ['m'], v: 'aa', co: [] },
  P: { on: ['p'], v: 'aa', co: [] }, D: { on: ['dh'], v: 'aa', co: [] }, N: { on: ['n'], v: 'ii', co: [] },
};

const syllablesOf = (text: string, lang: SungLanguage): Syl[] => prosodyOf(text, lang).map((s) => ({ on: s.onset, v: s.vowel, co: s.coda }));

/** The syllables of the words written over a run of notes: a list per note, 'hold' for "_", null for a note without words. */
export function readWords(texts: readonly (string | undefined)[], lang: SungLanguage): (Syl[] | 'hold' | null)[] {
  const out: (Syl[] | 'hold' | null)[] = texts.map((x) => (x === HOLD ? 'hold' : null));
  let word: number[] = [];
  const flush = () => {
    if (!word.length) return;
    const parts = word.map((i) => texts[i]!.replace(/-$/, ''));
    const whole = syllablesOf(parts.join(''), lang);
    // one syllable to a note: the word is read as a whole; otherwise each note is read on its own
    word.forEach((i, k) => { out[i] = whole.length === word.length ? [whole[k]] : syllablesOf(parts[k], lang); });
    word = [];
  };
  texts.forEach((x, i) => {
    if (x === HOLD) return;
    if (!x) { flush(); return; }
    word.push(i);
    if (!x.endsWith('-')) flush();
  });
  flush();
  return out.map((x) => (Array.isArray(x) && !x.length ? null : x));
}

/** Notes closer than this are sung in one breath. */
const JOIN = 0.06;
export interface LineNote { /** seconds */ t: number; d: number; /** sounding pitch, MIDI */ midi: number; ly?: string }
export interface SungLineNote { d: number; sing: SingReq }

const last = <T,>(a: readonly T[]): T => a[a.length - 1];
/** The vowel a syllable leaves the mouth on: one that goes on over the next note has not reached the end of its diphthong. */
const leaves = (s: Syl): SungVowel => (s.open && (s.v === 'ai' || s.v === 'au') ? 'aa' : s.v);

/** What each note of a line (sorted by start) sings; null for the notes of a chord under its top one: the voice sings one line. */
export function singLine(notes: readonly LineNote[], o: SingOptions): (SungLineNote | null)[] {
  const out: (SungLineNote | null)[] = notes.map(() => null);
  const line: number[] = [];
  notes.forEach((n, i) => {
    const k = line.length - 1;
    if (k >= 0 && n.t - notes[line[k]].t < 0.012) { if (n.midi > notes[line[k]].midi) line[k] = i; return; }
    line.push(i);
  });
  const N = line.map((i, k) => { const n = notes[i], next = notes[line[k + 1]]; return { ...n, d: Math.max(0.02, next ? Math.min(n.d, next.t - n.t) : n.d) }; });
  const gapBefore = (k: number) => (k ? N[k].t - (N[k - 1].t + N[k - 1].d) : N[k].t);
  const joined = (k: number) => k > 0 && k < N.length && gapBefore(k) < JOIN;
  const worded = o.words === 'words' && N.some((n) => n.ly && n.ly !== HOLD);
  const read = worded ? readWords(N.map((n) => n.ly), o.lang) : N.map(() => null);
  // the syllables of each note, held ones resolved to the vowel they hold
  const syls: Syl[][] = [];
  N.forEach((n, k) => {
    if (o.words === 'swaras') { const s = SWARA[o.swara(n.midi)[0]] ?? SWARA.S; syls.push([{ ...s }]); return; }
    const r = read[k];
    if (Array.isArray(r)) { syls.push(r.map((s) => ({ ...s }))); return; }
    const before = syls[k - 1];
    if (joined(k) && before && worded) {
      // the syllable goes on: what closes it moves to its last note
      const s = last(before);
      syls.push([{ on: [], v: s.v, co: s.co, hold: true }]);
      s.open = true;
      return;
    }
    // a vowel; the same note again starts with a little breath
    const again = joined(k) && Math.abs(N[k - 1].midi - n.midi) < 0.5;
    syls.push([{ on: again ? ['h'] : [], v: r === 'hold' && before ? last(before).v : o.vowel, co: [] }]);
  });
  // how far before its beat each note's consonants may start
  const lead = N.map((_, k) => Math.min(onsetSeconds(syls[k][0]), joined(k) ? gapBefore(k) + 0.45 * N[k - 1].d : Math.max(0, gapBefore(k) - (k ? 0.02 : 0))));
  N.forEach(({ d }, k) => {
    const sing: SingReq = { syl: syls[k], lead: lead[k] };
    if (joined(k)) sing.from = { v: leaves(last(syls[k - 1])), midi: N[k - 1].midi };
    else sing.rest = gapBefore(k);
    if (joined(k + 1)) sing.next = lead[k + 1] - gapBefore(k + 1);
    out[line[k]] = { d, sing };
  });
  return out;
}

type NoteEvent = Extract<StudioEv, { kind: 'note' }>;

/**
 * A singing track's note events with what each one sings. The voice has one mouth: of notes that start together the top
 * one is sung, and a note ends where the next begins.
 */
export function singEvents(p: Pick<Project, 'ragaId' | 'tuning' | 'tonicMidi'>, tr: Pick<Track, 'patch'>, events: readonly NoteEvent[], secAt: (beat: number) => number): NoteEvent[] {
  const P = tr.patch?.params ?? {};
  const raga = getRaga(p.ragaId);
  const evs = [...events].sort((a, b) => a.t - b.t || a.n.p - b.n.p);
  const shift = typeof P.transpose === 'number' ? P.transpose : 0;
  const line = evs.map((e): LineNote => { const t = secAt(e.t); return { t, d: secAt(e.t + e.d) - t, midi: e.n.p + shift + tunedNote(p, e.n).cents / 100, ...(e.n.ly ? { ly: e.n.ly } : {}) }; });
  const words = SINGS.find((x) => x === P.words) ?? 'words';
  const lang = SUNG_LANGUAGES.find((l) => l.id === P.lang)?.id ?? 'tamil';
  const sung = singLine(line, { words, vowel: vowelOf(P.vowel), lang, swara: (m) => labelFor(raga, Math.round(m) - shift - p.tonicMidi) });
  return evs.flatMap((e, i) => { const s = sung[i]; return s ? [{ ...e, d: line[i].d > s.d + 1e-6 ? e.d * (s.d / line[i].d) : e.d, sing: s.sing }] : []; });
}
