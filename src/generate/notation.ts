// Swara notation: parse what the user types (Carnatic-style text, any South Indian script)
// into notes, and turn notes back into editable notation.
import type { Grammar } from './grammar';
import type { Raga } from '../theory/ragas';
import type { NoteEv, Section } from './types';
import { DEFAULT_LABELS } from '../theory/swaras';

export interface ParseError { line: number; col: number; msg: string }
export interface ParseResult {
  notes: NoteEv[];
  sections: { name: string; start: number }[];
  errors: ParseError[];
  outside: { line: number; col: number; token: string }[];
  lengthBeats: number;
}

// Swara syllables in other scripts -> Latin letters (longest first)
const SCRIPT_MAP: [string, string][] = [
  ['ஸ', 'S'], ['ச', 'S'], ['ரி', 'R'], ['க', 'G'], ['ம', 'M'], ['ப', 'P'], ['த', 'D'], ['நி', 'N'],
  ['స', 'S'], ['రి', 'R'], ['గ', 'G'], ['మ', 'M'], ['ప', 'P'], ['ద', 'D'], ['ని', 'N'],
  ['ಸ', 'S'], ['ರಿ', 'R'], ['ಗ', 'G'], ['ಮ', 'M'], ['ಪ', 'P'], ['ದ', 'D'], ['ನಿ', 'N'],
  ['സ', 'S'], ['രി', 'R'], ['ഗ', 'G'], ['മ', 'M'], ['പ', 'P'], ['ധ', 'D'], ['നി', 'N'],
  ['सा', 'S'], ['स', 'S'], ['रे', 'R'], ['ग', 'G'], ['म', 'M'], ['प', 'P'], ['ध', 'D'], ['नि', 'N'],
  ['Ṡ', "S'"], ['Ṣ', 'S.'], ['₁', '1'], ['₂', '2'], ['₃', '3'],
];
const LONG_NAMES: [RegExp, string][] = [
  [/\bsa\b/gi, 'S'], [/\bri\b/gi, 'R'], [/\bre\b/gi, 'R'], [/\bga\b/gi, 'G'], [/\bma\b/gi, 'M'],
  [/\bpa\b/gi, 'P'], [/\b(da|dha)\b/gi, 'D'], [/\bni\b/gi, 'N'],
];

function normalise(line: string): string {
  let s = line;
  for (const [a, b] of SCRIPT_MAP) s = s.split(a).join(b);
  for (const [re, b] of LONG_NAMES) s = s.replace(re, b);
  s = s.replace(/̇/g, "'").replace(/̣/g, '.');
  return s;
}

const isLetter = (c: string) => /[SRGMPDNsrgmpdn]/.test(c);

export function parseNotation(text: string, g: Grammar, unit = 0.5): ParseResult {
  const notes: NoteEv[] = [];
  const sections: { name: string; start: number }[] = [];
  const errors: ParseError[] = [];
  const outside: { line: number; col: number; token: string }[] = [];
  let t = 0;
  let prevPitch: number | null = null;
  let last: NoteEv | null = null; // note or rest that commas extend
  let lastIsRest = false;
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, li) => {
    const trimmed = raw.trim();
    if (trimmed.startsWith('#')) {
      sections.push({ name: trimmed.replace(/^#+\s*/, '') || 'Section', start: t });
      return;
    }
    const s = normalise(raw);
    const units: number[] = [unit];
    let pendingLower = 0;
    let pendingSlide: 'up' | 'down' | null = null;
    let i = 0;
    const cur = () => units[units.length - 1];
    while (i < s.length) {
      const c = s[i];
      const col = i + 1;
      if (c === ' ' || c === '\t' || c === '|') { i++; continue; }
      if (c === '(' || c === '[') { units.push(cur() / 2); i++; continue; }
      if (c === ')' || c === ']') {
        if (units.length > 1) units.pop();
        else errors.push({ line: li + 1, col, msg: `Unmatched "${c}"` });
        i++;
        continue;
      }
      if (c === ',' || c === '-' || c === ';') {
        const ext = (c === ';' ? 2 : 1) * cur();
        if (last && !lastIsRest) last.d += ext;
        else if (!lastIsRest) errors.push({ line: li + 1, col, msg: 'Comma before any swara' });
        t += ext;
        i++;
        continue;
      }
      if (c === '_') { t += cur(); lastIsRest = true; last = null; i++; continue; }
      if (c === '/') { pendingSlide = 'up'; i++; continue; }
      if (c === '\\') { pendingSlide = 'down'; i++; continue; }
      if (c === '.') { pendingLower++; i++; continue; }
      if (isLetter(c)) {
        const letter = c.toUpperCase();
        i++;
        let variant: string | null = null;
        if (i < s.length && /[123]/.test(s[i])) { variant = s[i]; i++; }
        let oct = -pendingLower;
        pendingLower = 0;
        let kampita = false, nokku = false, accent = false;
        while (i < s.length) {
          const m = s[i];
          if (m === "'" || m === '`' || m === '’') { oct++; i++; }
          else if (m === '.') { oct--; i++; }
          else if (m === '~') { kampita = true; i++; }
          else if (m === '^') { nokku = true; i++; }
          else if (m === '!') { accent = true; i++; }
          else break;
        }
        const { pitch, outside: out } = g.resolveLetter(letter, variant, prevPitch, oct);
        if (out) outside.push({ line: li + 1, col, token: letter + (variant ?? '') });
        const n: NoteEv = { t, d: cur(), p: pitch, v: accent ? 0.95 : 0.8 };
        if (kampita) n.g = { kind: 'kampita', ref: g.neighborAbove(pitch), depth: 0.8, rate: 6 };
        else if (nokku) n.g = { kind: 'nokku', ref: g.neighborAbove(pitch) };
        else if (pendingSlide && prevPitch !== null) n.g = { kind: 'slide', ref: prevPitch };
        else if (pendingSlide) n.g = { kind: 'slide', ref: pendingSlide === 'up' ? g.neighborBelow(pitch) : g.neighborAbove(pitch) };
        pendingSlide = null;
        notes.push(n);
        last = n;
        lastIsRest = false;
        prevPitch = pitch;
        t += cur();
        continue;
      }
      errors.push({ line: li + 1, col, msg: `Unknown symbol "${c}"` });
      i++;
    }
    if (units.length > 1) errors.push({ line: li + 1, col: s.length, msg: 'Missing ")"' });
  });
  return { notes, sections, errors, outside, lengthBeats: t };
}

function isMult(x: number, u: number) {
  const k = x / u;
  return Math.abs(k - Math.round(k)) < 1e-3;
}

export function pickUnit(notes: NoteEv[]): number {
  for (const u of [1, 0.5, 0.25]) if (notes.every((n) => isMult(n.t, u) && isMult(n.d, u))) return u;
  return 0.25;
}

function tokenFor(raga: Raga | null, p: number, kampita: boolean): string {
  const pc = ((p % 12) + 12) % 12;
  const label = (raga && raga.labels[pc]) || DEFAULT_LABELS[pc];
  const letter = label[0];
  let needVariant = !raga || !raga.labels[pc];
  if (raga && !needVariant) {
    const same = Object.values(raga.labels).filter((l) => l[0] === letter);
    needVariant = same.length > 1;
  }
  let tok = letter + (needVariant && label.length > 1 ? label[1] : '');
  const oct = Math.floor(p / 12);
  if (oct > 0) tok += "'".repeat(oct);
  if (oct < 0) tok += '.'.repeat(-oct);
  if (kampita) tok += '~';
  return tok;
}

function extension(units: number): string {
  let s = '';
  let k = Math.round(units);
  while (k >= 2) { s += ';'; k -= 2; }
  if (k === 1) s += ',';
  return s;
}

/** Notes -> notation text. Inserts | at bar boundaries, || + newline per cycle, and # section headings.
 *  `groups` (3.0, Phase 8) puts the bars at the tala's anga groups instead, e.g. 4+2+2 for Adi. */
export function formatNotation(
  notes: NoteEv[],
  raga: Raga | null,
  beatsPerCycle: number,
  barBeats: number,
  sections: Section[] = [],
  unitIn?: number,
  groups?: number[],
): { text: string; unit: number } {
  const sorted = [...notes].sort((a, b) => a.t - b.t);
  const u = unitIn ?? pickUnit(sorted);
  const q = (x: number) => Math.round(x / u) * u;
  const out: string[] = [];
  let line: string[] = [];
  let t = 0;
  // bar lines inside one cycle, in beats from its start
  const inner: number[] = [];
  if (groups && groups.length > 1) { let a = 0; for (const x of groups.slice(0, -1)) { a += x; inner.push(a); } }
  else for (let b = barBeats; b < beatsPerCycle - 1e-6; b += barBeats) inner.push(b);
  let barI = 0;
  let nextBar = inner.length ? inner[0] : Infinity;
  let nextCycle = beatsPerCycle;
  const secQueue = [...sections].sort((a, b) => a.start - b.start);
  const flushLine = () => { if (line.length) out.push(line.join(' ')); line = []; };
  const crossBars = () => {
    while (t >= nextCycle - 1e-6) {
      line.push('||');
      flushLine();
      nextCycle += beatsPerCycle;
      barI = 0;
      nextBar = inner.length ? nextCycle - beatsPerCycle + inner[0] : Infinity;
    }
    while (t >= nextBar - 1e-6 && nextBar < nextCycle - 1e-6) {
      line.push('|');
      barI++;
      nextBar = barI < inner.length ? nextCycle - beatsPerCycle + inner[barI] : Infinity;
    }
  };
  const heading = () => {
    while (secQueue.length && secQueue[0].start <= t + 1e-6) {
      const s = secQueue.shift()!;
      flushLine();
      out.push(`# ${s.name}`);
    }
  };
  for (const n of sorted) {
    const nt = q(n.t);
    if (nt < t - 1e-6) continue; // overlapping note: skip
    heading();
    if (nt > t + 1e-6) {
      // rest
      let rem = Math.round((nt - t) / u);
      while (rem > 0) {
        crossBars();
        heading();
        const toBar = Math.max(1, Math.round((Math.min(nextBar, nextCycle) - t) / u));
        const k = Math.min(rem, toBar);
        line.push('_' + extension(k - 1));
        t += k * u;
        rem -= k;
      }
    }
    crossBars();
    heading();
    const d = Math.max(u, q(n.d));
    line.push(tokenFor(raga, n.p, n.g?.kind === 'kampita') + extension(d / u - 1));
    t += d;
  }
  crossBars();
  flushLine();
  return { text: out.join('\n'), unit: u };
}
