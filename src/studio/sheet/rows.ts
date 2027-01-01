// The texts of a score that both layouts print (Phase 17, FEATURES.md F17.3): a swara with its octave dots, a chord name
// spelled like the notes, the line of words with its hyphens and held syllables, the gamaka signs. Pure.
import { CHORD_NOTE_NAMES, chordSuffix } from '../../compose/chords';
import type { ChordEvent } from '../../compose/context';
import { labelFor, type Raga } from '../../theory/ragas';
import { swaraText, type Script } from '../../theory/swaras';
import type { SymbolId } from './glyphs';
import { LATIN_UP } from './fonts';
import { boxOf, putText, runsOf, shift, textWidth, type Box, type Lettering, type Op } from './page';
import type { Music, SheetOptions, Syllable } from './music';
import { LETTERS } from './spelling';

/** A system or a line of a score, drawn around y = 0, and how far it reaches above and below. */
export interface Block { ops: Op[]; up: number; down: number }

/** The block of these operations, `k` times as large. */
export function blockOf(ops: readonly Op[], k: number): Block {
  const out = ops.map((o) => shift(o, 0, 0, k)), boxes = out.map(boxOf);
  return { ops: out, up: Math.max(0, ...boxes.map((b) => -b[1])), down: Math.max(0, ...boxes.map((b) => b[3])) };
}

/** What a swara needs to be printed: its letter, the number when it has one to show, and its octave dots. */
export interface SwaraSign { letter: string; number: string; dots: number }

/** Does the letter alone leave open which note is meant? (The raga has two of that letter, or does not have the note.) */
const unclear = (raga: Raga | null, token: string, pc: number): boolean => !raga || !raga.labels[pc] || Object.values(raga.labels).filter((l) => l[0] === token[0]).length > 1;

export function swaraSign(raga: Raga | null, semis: number, script: Script, numbers: 'all' | 'unclear' | 'none'): SwaraSign {
  const pc = ((semis % 12) + 12) % 12, token = labelFor(raga, pc);
  return { letter: swaraText(token, script, false), number: token.length > 1 && (numbers === 'all' || (numbers === 'unclear' && unclear(raga, token, pc))) ? token[1] : '', dots: Math.floor(semis / 12) };
}

/** The swara of a sounding key. */
export const swaraOfKey = (m: Music, key: number, o: SheetOptions): SwaraSign => swaraSign(m.raga, Math.round(key) - m.middle, o.script, o.variants ? 'unclear' : 'none');

const NUMBER = 0.62, DOT = 0.075;

/** Width of a printed swara at size 1. */
export const swaraWidth = (s: SwaraSign, env: Lettering): number => textWidth(s.letter, 'sansB', env) + (s.number ? NUMBER * textWidth(s.number, 'sans', env) + 0.02 : 0);

/** A swara with its middle at x. */
export function putSwara(ops: Op[], env: Lettering, x: number, y: number, s: SwaraSign, size: number, g = 0): void {
  const own = runsOf(s.letter, 'sansB', env), w = swaraWidth(s, env) * size, left = x - w / 2, latin = own.runs.every((r) => r.kind === 'text');
  putText(ops, env, left, y, s.letter, { face: 'sansB', size, role: 'swara', ...(g ? { g } : {}) });
  if (s.number) putText(ops, env, left + (own.w + 0.02) * size, y + 0.14 * size, s.number, { face: 'sans', size: size * NUMBER, ...(g ? { g } : {}) });
  // further from Indian letters: a dot close below makes one letter into another in Telugu and Kannada
  const up = latin ? LATIN_UP + 0.14 : own.up + 0.2, down = latin ? 0.17 : own.down + 0.27, mid = left + own.w * size / 2;
  for (let i = 0; i < Math.abs(s.dots); i++) {
    const at = s.dots > 0 ? y - (up + i * 0.22) * size : y + (down + i * 0.22) * size;
    ops.push({ k: 'sym', id: 'count', x: mid, y: at, s: DOT / 0.16 * size, ...(g ? { g } : {}) });
  }
}

/** The name of a chord, with its root spelled as the staff spells that note. */
export function chordName(m: Music, ch: ChordEvent): string {
  const name = (x: number): string => {
    const { letter, alter } = m.spelling.name(x), plain = CHORD_NOTE_NAMES[(((m.sa + x) % 12) + 12) % 12];
    return Math.abs(alter) > 1 || (alter && [0, 4, 5, 11].includes((((m.sa + x) % 12) + 12) % 12)) ? plain.replace('#', '♯').replace(/(?<=[A-G])b/, '♭') : LETTERS[letter] + (alter > 0 ? '♯' : alter < 0 ? '♭' : '');
  };
  return name(ch.root) + chordSuffix(ch.quality, ch.extensions).replace(/b(?=\d)/g, '♭').replace(/#(?=\d)/g, '♯') + (ch.bass !== undefined && (ch.bass - ch.root) % 12 ? `/${name(ch.bass)}` : '');
}

/** The sign over a note for its gamaka. */
export function gamakaSign(name: string, from: number | undefined, key: number): SymbolId {
  switch (name) {
    case 'vibrato': return 'kampita';
    case 'slide': return from !== undefined && from > key ? 'jarudown' : 'jaruup';
    case 'jaru-up': return 'jaruup';
    case 'jaru-down': return 'jarudown';
    case 'kampita': case 'nokku': case 'odukkal': case 'orikkai': case 'sphuritam': case 'pratyahatam': case 'khandippu': return name;
    default: return 'curve';
  }
}
/** What the legend calls a gamaka sign. */
export const SIGN_NAMES: Partial<Record<SymbolId, string>> = {
  kampita: 'kampita: shake the note', nokku: 'nokku: a flick from above', odukkal: 'odukkal: a push up from below', orikkai: 'orikkai: a flick up at the end', sphuritam: 'sphuritam: a touch of the note below',
  pratyahatam: 'pratyahatam: a touch of the note above', khandippu: 'khandippu: a sharp start', jaruup: 'jaru: slide up into the note', jarudown: 'jaru: slide down into the note', curve: 'a pitch line drawn by hand',
};

/** A syllable under the music, from the left to the right end of its text. */
export interface Words { syl: Syllable; x0: number; x1: number }

/**
 * The line of words of one system: hyphens where a word goes on, a line where its last syllable is held. `heldTo` gives
 * the place up to which the note that starts at a tick is held, when that is in this system. `open` is the syllable that
 * was still being sung when the system before ended; the one that is when this one ends is returned.
 */
export function putWords(ops: Op[], placed: readonly Words[], y: number, size: number, edges: { left: number; right: number }, heldTo: (start: number) => number | null, open: Syllable | null, env: Lettering): Syllable | null {
  const between = (syl: Syllable, from: number, next: number, last: boolean): void => {
    if (syl.more) {
      const gap = next - from, n = gap < 0.5 * size ? 0 : Math.max(1, Math.floor(gap / (5 * size))), w = 0.24 * size;
      for (let i = 0; i < n; i++) { const x = from + gap * (i + 0.5) / n; ops.push({ k: 'line', x1: x - w / 2, y1: y - 0.25 * size, x2: x + w / 2, y2: y - 0.25 * size, w: 0.06 * size }); }
      return;
    }
    const to = heldTo(syl.to.s) ?? (last ? edges.right : null);
    if (to !== null && Math.min(to, next) - from > 0.6 * size) ops.push({ k: 'line', x1: from + 0.12 * size, y1: y + 0.02 * size, x2: Math.min(to, next - 0.2 * size), y2: y + 0.02 * size, w: 0.045 * size });
  };
  if (open) between(open, edges.left, placed[0]?.x0 ?? edges.right, !placed.length);
  placed.forEach((p, i) => {
    putText(ops, env, p.x0, y, p.syl.text, { face: 'serif', size, role: 'word' });
    between(p.syl, p.x1, placed[i + 1]?.x0 ?? edges.right, i === placed.length - 1);
  });
  const end = placed[placed.length - 1]?.syl ?? open;
  return end && (end.more || heldTo(end.to.s) === null) ? end : null;
}

/** Highest point (least y) of the boxes that touch x0 to x1, or `or` when there is none. */
export const highest = (boxes: readonly Box[], x0: number, x1: number, or: number): number => boxes.reduce((a, b) => (b[2] > x0 && b[0] < x1 ? Math.min(a, b[1]) : a), or);
export const lowest = (boxes: readonly Box[], x0: number, x1: number, or: number): number => boxes.reduce((a, b) => (b[2] > x0 && b[0] < x1 ? Math.max(a, b[3]) : a), or);
