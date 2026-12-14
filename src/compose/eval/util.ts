// Shared helpers for the composition scorers (FEATURES.md F6.5). Pure: no Web Audio, no DOM.
import type { NoteEv } from '../../generate/types';
import { getRaga, type Raga } from '../../theory/ragas';
import { swaraText } from '../../theory/swaras';
import { pc, swaraToken } from '../chords/model';
import type { MusicalContext } from '../context';
import type { TrackPart } from '../part';

/** What a scorer returns: 0 (poor) to 1 (good), and why, in plain words. */
export interface Score { score: number; reasons: string[] }

export const EPS = 1e-6;
export const clamp01 = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
export const pct = (x: number) => `${Math.round(clamp01(x) * 100)}%`;

/** Weighted mean of the parts that apply (null parts are left out and the weights renormalised). */
export function blend(parts: [number | null, number][]): number {
  let w = 0, s = 0;
  for (const [v, k] of parts) if (v !== null) { w += k; s += k * v; }
  return w > 0 ? clamp01(s / w) : 0;
}

export const sortNotes = <X extends NoteEv>(notes: readonly X[]): X[] => [...notes].sort((a, b) => a.t - b.t || b.p - a.p);

/** The top line: the highest note at each onset, in time order (a chord part's melody line). */
export function topLine<X extends NoteEv>(notes: readonly X[]): X[] {
  const out: X[] = [];
  for (const n of sortNotes(notes)) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.t - n.t) < EPS) continue; // sortNotes puts the highest first
    out.push(n);
  }
  return out;
}

/** Phrases of a line: a new phrase starts after a rest of at least `gap` beats. */
export function phrasesOf<X extends NoteEv>(line: readonly X[], gap = 0.5): X[][] {
  const out: X[][] = [];
  let cur: X[] = [];
  for (const n of line) {
    const prev = cur[cur.length - 1];
    if (prev && n.t - (prev.t + prev.d) >= gap - EPS) { out.push(cur); cur = []; }
    cur.push(n);
  }
  if (cur.length) out.push(cur);
  return out;
}

/** A swara's plain name in the raga's own vocabulary, e.g. "Ga" or "Ma". */
export function swaraName(raga: Pick<Raga, 'labels'>, x: number): string {
  return swaraText(swaraToken(pc(x), raga), 'latinLong', false);
}

export const ragaOf = (ctx: Pick<MusicalContext, 'raga'>) => getRaga(ctx.raga);

/** Bar length in beats (from the starting meter). */
export const barLen = (ctx: Pick<MusicalContext, 'meter'>) => Math.max(1, ctx.meter.num * (4 / ctx.meter.den));

/** 1-based bar number of a time, for reasons such as "at bar 9". */
export const barOf = (ctx: Pick<MusicalContext, 'meter'>, t: number) => Math.floor(t / barLen(ctx) + EPS) + 1;

const q = (x: number) => Math.round(x * 12);

/** Events of a part for n-grams: notes by pitch (top line), else hits by stroke. */
function eventsOf(part: Pick<TrackPart, 'notes' | 'hits'>): { t: number; k: string }[] {
  if (part.notes.length) return topLine(part.notes).map((n) => ({ t: n.t, k: String(n.p) }));
  return [...part.hits].sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0)).map((h) => ({ t: h.t, k: h.s }));
}

/** Distinct n-note figures of a part: pitch (or stroke) and the time to the next event, n in a row. */
export function ngrams(part: Pick<TrackPart, 'notes' | 'hits'>, n = 4): Set<string> {
  const ev = eventsOf(part);
  const out = new Set<string>();
  for (let i = 0; i + n <= ev.length; i++) {
    const key: string[] = [];
    for (let j = 0; j < n; j++) key.push(`${ev[i + j].k}/${j + 1 < n ? q(ev[i + j + 1].t - ev[i + j].t) : ''}`);
    out.add(key.join(' '));
  }
  return out;
}

/** Distinct n-note pitch figures of a pitch list (no rhythm): for the user's stored recent melodies. */
export function pitchNgrams(pitches: readonly number[], n = 4): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + n <= pitches.length; i++) out.add(pitches.slice(i, i + n).join(' '));
  return out;
}

/** Share of figures two sets have in common, against the smaller set (0 when either is empty). */
export function overlap(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  const [s, l] = a.size <= b.size ? [a, b] : [b, a];
  let both = 0;
  for (const x of s) if (l.has(x)) both++;
  return both / s.size;
}
