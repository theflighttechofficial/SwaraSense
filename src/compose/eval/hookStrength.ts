// hookStrength (FEATURES.md F6.5): how memorable a hook is. Repetition with variation (an A A A' shape that resolves),
// a short span (a 9th or less), its own rhythm, and where it sits (from the top of a hook section). Judged on the
// first hook section (pallavi, drop or rap) that has notes, else on the first section with notes.
import type { NoteEv } from '../../generate/types';
import { pc } from '../chords/model';
import type { MusicalContext } from '../context';
import { barLen, blend, EPS, ragaOf, swaraName, topLine, type Score } from './util';

export const HOOK_KINDS = ['pallavi', 'drop', 'rap'];
const q = (x: number) => Math.round(x * 12);

interface Cell { rhythm: string; pitches: number[]; onsets: number[] }

function cellsOf(line: readonly NoteEv[], from: number, to: number, bar: number): Cell[] {
  const out: Cell[] = [];
  for (let t = from; t < to - EPS; t += bar) {
    const ns = line.filter((n) => n.t >= t - EPS && n.t < Math.min(to, t + bar) - EPS);
    out.push({ rhythm: ns.map((n) => q(n.t - t)).join(','), pitches: ns.map((n) => n.p), onsets: ns.map((n) => n.t - t) });
  }
  // a hook that ends early leaves empty cells at the end of the section: they are not part of its shape
  while (out.length && !out[out.length - 1].pitches.length) out.pop();
  return out;
}

const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const shifted = (a: number[], b: number[]) => a.length === b.length && a.length > 1 && a.every((x, i) => x - a[0] === b[i] - b[0]);

/** Do two figures share their first half or their last half (an A' that keeps the opening, or the ending)? */
function halfKept(a: number[], b: number[]): boolean {
  const n = Math.min(a.length, b.length);
  if (n < 2) return false;
  const h = Math.ceil(n / 2);
  let head = true, tail = true;
  for (let i = 0; i < h; i++) {
    if (a[i] !== b[i]) head = false;
    if (a[a.length - 1 - i] !== b[b.length - 1 - i]) tail = false;
  }
  return head || tail;
}

/** Rhythm likeness of two cells: shared onsets against all onsets. */
function rhythmLike(a: Cell, b: Cell): number {
  const A = new Set(a.rhythm.split(',')), B = new Set(b.rhythm.split(','));
  let both = 0;
  for (const x of A) if (B.has(x)) both++;
  return both / (A.size + B.size - both || 1);
}

/** The window a hook is judged in. */
export function hookWindow(notes: readonly NoteEv[], ctx: Pick<MusicalContext, 'sections'>): { from: number; to: number; kind: string; name: string } | null {
  const has = (s: { start: number; end: number }) => notes.some((n) => n.t >= s.start - EPS && n.t < s.end - EPS);
  const s = ctx.sections.find((x) => HOOK_KINDS.includes(x.kind) && has(x)) ?? ctx.sections.find(has);
  return s ? { from: s.start, to: s.end, kind: s.kind, name: s.name } : null;
}

export function hookStrength(notes: readonly NoteEv[], ctx: Pick<MusicalContext, 'sections' | 'meter' | 'raga'>): Score {
  const win = hookWindow(notes, ctx);
  if (!win) return { score: 0, reasons: ['No notes to judge.'] };
  const raga = ragaOf(ctx);
  const bar = barLen(ctx);
  const line = topLine(notes).filter((n) => n.t >= win.from - EPS && n.t < win.to - EPS);
  const reasons: string[] = [];
  const cells = cellsOf(line, win.from, win.to, bar);
  const filled = cells.filter((c) => c.pitches.length);

  // repetition with variation
  let exact = 0, varied = 0;
  for (let i = 1; i < cells.length; i++) {
    const c = cells[i];
    if (!c.pitches.length) continue;
    let best = 0; // 2 = exact repeat, 1 = varied repeat
    for (let j = 0; j < i; j++) {
      const d = cells[j];
      if (!d.pitches.length) continue;
      if (c.rhythm === d.rhythm && same(c.pitches, d.pitches)) { best = 2; break; }
      // a varied repeat: the same (or a close) rhythm with the figure moved, or with its first or last half kept
      const like = c.rhythm === d.rhythm || rhythmLike(c, d) >= 0.75;
      if (like && (shifted(c.pitches, d.pitches) || halfKept(c.pitches, d.pitches))) best = Math.max(best, 1);
    }
    if (best === 2) exact++;
    else if (best === 1) varied++;
  }
  const later = Math.max(1, filled.length - 1);
  const rep = (exact + varied) / later;
  const allSame = filled.length >= 3 && exact === filled.length - 1;
  const form = filled.length < 2 ? 0.3 : 0.6 * rep + 0.4 * (varied > 0 && exact > 0 ? 1 : varied > 0 ? 0.7 : allSame ? 0.3 : 0.5);
  if (filled.length < 2) reasons.push('Too short to repeat: a hook needs a figure that comes back.');
  else if (rep >= 0.6 && varied && exact) reasons.push('Repeats its first figure and then varies it (an A A A\' shape).');
  else if (rep >= 0.6 && allSame) reasons.push('Repeats one figure without any change, which can wear thin.');
  else if (rep >= 0.6) reasons.push('Comes back to its first figure in changed forms.');
  else reasons.push('Rarely repeats a figure, so it is harder to remember.');

  // span
  const ps = line.map((n) => n.p);
  const span = ps.length ? Math.max(...ps) - Math.min(...ps) : 0;
  const spanScore = span <= 14 ? 1 : Math.max(0, 1 - (span - 14) / 10);
  reasons.push(span <= 14 ? `Stays within ${span <= 12 ? 'an octave' : 'a 9th'}, easy to sing back.` : `Spans ${span} semitones, wider than a 9th.`);

  // rhythmic identity: a rhythm that is not plain even notes, and that comes back
  const rhythms = new Map<string, number>();
  for (const c of filled) rhythms.set(c.rhythm, (rhythms.get(c.rhythm) ?? 0) + 1);
  const topRhythm = Math.max(0, ...rhythms.values());
  const uneven = filled.some((c) => new Set(c.onsets.slice(1).map((t, i) => q(t - c.onsets[i]))).size >= 2 || (c.onsets.length > 0 && q(c.onsets[0]) !== 0));
  // even notes have no rhythm of their own, however often they come back
  const rhythm = !filled.length ? 0 : uneven ? 0.4 + 0.6 * Math.min(1, topRhythm / Math.max(2, filled.length / 2)) : 0.2;
  if (uneven && topRhythm >= 2) reasons.push('Has a rhythm of its own that comes back.');
  else if (!uneven) reasons.push('Moves in even notes, so its rhythm does not stand out.');

  // resolution and position
  const last = line[line.length - 1];
  const rest = [0, ...(raga.nyasaKnown ? raga.nyasa : [7])];
  const resolve = last ? (rest.includes(pc(last.p)) ? 1 : 0.3) : 0;
  if (last) reasons.push(resolve === 1 ? `Resolves on ${swaraName(raga, last.p)}.` : `Ends on ${swaraName(raga, last.p)}, which leaves it open.`);
  const first = line[0];
  const position = !HOOK_KINDS.includes(win.kind) ? 0.6 : first && first.t - win.from < bar - EPS ? 1 : 0.5;
  if (HOOK_KINDS.includes(win.kind) && position === 1) reasons.push(`Starts at the top of the ${win.name}.`);

  return { score: blend([[form, 0.35], [spanScore, 0.2], [rhythm, 0.2], [resolve, 0.15], [position, 0.1]]), reasons };
}
