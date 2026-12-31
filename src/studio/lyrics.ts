// Lyrics on a Studio track (Phase 13, FEATURES.md F13.2): which phrase of the tune each line of a lyric sheet is sung
// on, the ways to set it (src/compose/lyricfit.ts), and writing the syllables, and the new rhythm when the tune is
// re-timed, into the track's notes (`StudioNote.ly`). Pure project transforms.
import { contextFromProject } from '../compose/context';
import { HOLD, lineOptions, noteText, singPhrases, type FitChoice, type LineOptions, type LyricFit, type PhraseWindow } from '../compose/lyricfit';
import { flipLength, prosodyOf, scriptOf, type SungLanguage, type Syllable } from '../theory/prosody';
import { parseLyrics } from '../theory/syllables';
import type { Project, Track } from './model';
import { applyPart, partOf, playerOf } from './players';
import { sectionsOf } from './sections';

const EPS = 1e-6;
const PLAIN = { composer: 'melody' as const, style: '', complexity: 0.5, intensity: 0.5, follow: true, seed: 1, version: 3, level: 'musical' as const };

/** The phrases of a track's tune, in order: what lines of lyrics are sung on. */
export function phrasesOfTrack(p: Project, t: Track): PhraseWindow[] {
  return singPhrases(contextFromProject(p), partOf(p, t, playerOf(p, t) ?? PLAIN).notes);
}

export interface LyricRow {
  /** the line as typed */
  text: string;
  syllables: Syllable[];
  /** index of the phrase it is sung on, or -1 when the tune has run out of phrases */
  phrase: number;
  window?: PhraseWindow;
  /** name of the section the phrase is in */
  section: string;
  options?: LineOptions;
}

const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Lines of a lyric sheet laid on the track's phrases. Lines under a header ("[Charanam]") go to the phrases of the
 * section with that name (the next one with it when it comes again); the others go on from where the last line was,
 * starting at beat `from`. `flips` are vowel lengths the user corrected, per line.
 */
export function planLyrics(p: Project, t: Track, sheet: string, lang: SungLanguage, o: { from?: number; flips?: Readonly<Record<number, ReadonlySet<number>>> } = {}): LyricRow[] {
  const ctx = contextFromProject(p);
  const phrases = phrasesOfTrack(p, t);
  const secs = sectionsOf(p);
  const secAt = (beat: number) => secs.findIndex((s) => beat >= s.start - EPS && beat < s.end - EPS);
  /** the first phrase, from phrase `k` on, in a section with this name (-1 when there is none) */
  const phraseIn = (name: string, k: number) => phrases.findIndex((ph, i) => i >= k && words(secs[secAt(ph.from)]?.name ?? '') === name);
  const out: LyricRow[] = [];
  const first = phrases.findIndex((ph) => ph.from >= (o.from ?? 0) - EPS);
  let next = first >= 0 ? first : phrases.length;
  let li = 0;
  for (const block of parseLyrics(sheet)) {
    if (block.name !== 'Lyrics') {
      const name = words(block.name);
      const ahead = phraseIn(name, next), any = phraseIn(name, 0);
      if (ahead >= 0) next = ahead; else if (!out.length && any >= 0) next = any;
    }
    for (const text of block.lines) {
      const syllables = flipLength(prosodyOf(text, lang), o.flips?.[li] ?? new Set());
      const window = phrases[next];
      out.push({ text, syllables, phrase: window ? next : -1, ...(window ? { window, options: lineOptions(ctx, window, syllables) } : {}), section: window ? secs[secAt(window.from)]?.name ?? '' : '' });
      next++;
      li++;
    }
  }
  return out;
}

/** The fit a row would use: the one asked for, else the suggested one. */
export function fitOf(row: LyricRow, choice: FitChoice = row.options?.best ?? 'split'): LyricFit | null {
  const o = row.options;
  if (!o) return null;
  return choice === 'place' ? o.place : choice === 'tweak' ? o.tweak : null;
}

/** Writes one row into the track: its words on the notes as they are, or the phrase re-timed for them. */
export function applyLyricRow(p: Project, trackId: string, row: LyricRow, choice?: FitChoice): Project {
  const fit = fitOf(row, choice);
  const win = row.window;
  const t = p.tracks.find((x) => x.id === trackId);
  if (!fit || !win || !t) return p;
  if ((choice ?? row.options!.best) === 'place') {
    // the notes keep everything they have; they only gain their syllable
    const at = new Map(fit.notes.map((n) => [`${n.t.toFixed(4)}|${n.p + p.tonicMidi}`, n.ly]));
    return { ...p, tracks: p.tracks.map((x) => (x.id !== trackId ? x : { ...x, regions: x.regions.map((r) => (!r.notes ? r : { ...r, notes: r.notes.map((n) => { const ly = at.get(`${(r.start + n.t).toFixed(4)}|${n.p}`); return ly === undefined ? n : { ...n, ly }; }) })) })) };
  }
  const last = win.notes[win.notes.length - 1];
  const end = Math.max(last.t + last.d, fit.notes[fit.notes.length - 1].t + EPS * 10);
  return applyPart(p, trackId, { composer: 'melody', style: '', notes: fit.notes, hits: [], fills: [] }, { from: win.from, to: end });
}

/** Writes every row that fits, with the suggested way for each. Returns the project and how many lines were set. */
export function applyLyrics(p: Project, trackId: string, rows: readonly LyricRow[]): { project: Project; set: number } {
  let q = p, set = 0;
  for (const row of rows) { const n = applyLyricRow(q, trackId, row); if (n !== q) { q = n; set++; } }
  return { project: q, set };
}

/** Takes every syllable off a track's notes (the notes stay). */
export function clearLyrics(p: Project, trackId: string): Project {
  return { ...p, tracks: p.tracks.map((t) => (t.id !== trackId ? t : { ...t, regions: t.regions.map((r) => (r.notes ? { ...r, notes: r.notes.map((n) => { if (n.ly === undefined) return n; const m = { ...n }; delete m.ly; return m; }) } : r)) })) };
}

export const hasLyrics = (t: Track): boolean => t.regions.some((r) => r.notes?.some((n) => n.ly));

/** The words a track sings, one line per phrase, read back from its notes. */
export function lyricsOf(p: Project, t: Track): string {
  const out: string[] = [];
  for (const ph of phrasesOfTrack(p, t)) {
    let line = '';
    for (const n of ph.notes) if (n.ly && n.ly !== HOLD) line += n.ly.endsWith('-') ? n.ly.slice(0, -1) : `${n.ly} `;
    if (line.trim()) out.push(line.trim());
  }
  return out.join('\n');
}

/** The lyric language of a sheet: its script when it has one, else what the user chose. */
export const languageOf = (sheet: string, chosen: SungLanguage): SungLanguage => scriptOf(sheet) ?? chosen;

/** What a note's syllable means for notation: the text, whether its word goes on, and whether it only holds. */
export function syllableOf(ly: string | undefined): { text: string; more: boolean; hold: boolean } | null {
  if (!ly) return null;
  return ly === HOLD ? { text: '', more: false, hold: true } : { text: ly.replace(/-$/, ''), more: ly.endsWith('-'), hold: false };
}

export { HOLD, noteText };
