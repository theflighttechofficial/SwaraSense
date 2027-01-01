// The pages of a score before they are a picture or a file (Phase 17, FEATURES.md F17.3): a page is a list of drawing
// operations in points, y down. svg.ts shows the list, pdf.ts writes it, so what is shown is what is printed. Pure.
import { isLatin, LATIN_DOWN, LATIN_UP, latinWidth, type Face } from './fonts';
import { SYMBOLS, type SymbolId } from './glyphs';

/** What an operation stands for, where someone may want to find it again (tests, the preview). */
export type Role = 'head' | 'rest' | 'word' | 'swara' | 'chord' | 'section' | 'bar' | 'title';

/** `g` is a grey level, 0 black (when absent) to 1 white. */
export type Op =
  | { k: 'line'; x1: number; y1: number; x2: number; y2: number; w: number; g?: number }
  | { k: 'fill'; d: string; g?: number }
  | { k: 'stroke'; d: string; w: number; g?: number }
  /** a symbol of glyphs.ts, `s` points to its unit (the space between two staff lines) */
  | { k: 'sym'; id: SymbolId; x: number; y: number; s: number; g?: number; role?: Role }
  /** words the standard fonts have; x is their left end and y their baseline */
  | { k: 'text'; s: string; face: Face; size: number; x: number; y: number; w: number; g?: number; role?: Role }
  /** a word in another script, drawn as an image */
  | { k: 'word'; s: string; face: Face; size: number; x: number; y: number; w: number; up: number; down: number; role?: Role };

export interface Sheet { w: number; h: number; pages: Op[][] }

export interface WordBox { w: number; up: number; down: number }
/** A word in black: 8-bit coverage row by row, with the left end of its baseline at the pixel (x, y). */
export interface WordImage { w: number; h: number; x: number; y: number; alpha: Uint8Array }

/** How words the standard fonts cannot set are measured and drawn: with the browser's fonts (words.ts). */
export interface Lettering {
  /** width, and reach above and below the baseline, at size 1 */
  measure: (s: string, face: Face) => WordBox;
  /** the word drawn `px` pixels to the size */
  draw: (s: string, face: Face, px: number) => WordImage;
}

/** Stand-in where there is no browser: a box for every letter, so that layouts can be made and tested in Node. */
export const boxLettering: Lettering = {
  measure: (s) => ({ w: 0.62 * [...s].filter((c) => !/\p{M}/u.test(c)).length, up: 0.75, down: 0.25 }),
  draw: (s, face, px) => {
    const m = boxLettering.measure(s, face), n = Math.round(m.w / 0.62), w = Math.max(1, Math.ceil(m.w * px)), h = Math.max(1, Math.ceil((m.up + m.down) * px)), cell = w / n;
    const alpha = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = (x % cell) / cell, v = y / h; if (u > 0.08 && u < 0.92 && (u < 0.2 || u > 0.8 || v < 0.1 || v > 0.9)) alpha[y * w + x] = 255; }
    return { w, h, x: 0, y: Math.round(m.up * px), alpha };
  },
};

export const r2 = (x: number): number => Math.round(x * 100) / 100 || 0;
/** A closed polygon. */
export const poly = (...p: readonly (readonly [number, number])[]): string => `M${p.map(([x, y]) => `${r2(x)} ${r2(y)}`).join('L')}Z`;

/** Signs of music in a text ("D♭m7", "♩ = 96"): the symbol, the room it takes, its scale and where it stands, at size 1. */
const SIGNS: Record<string, { id: SymbolId; w: number; s: number; x: number; y: number }> = {
  '♯': { id: 'sharp', w: 0.37, s: 0.27, x: 0.2, y: -0.36 }, '♭': { id: 'flat', w: 0.38, s: 0.34, x: 0.21, y: -0.24 }, '♩': { id: 'crotchet', w: 0.42, s: 0.25, x: 0.18, y: -0.09 },
};

export interface Run { s: string; kind: 'text' | 'word' | 'sign'; w: number; up: number; down: number; x: number }

/**
 * A text as the pieces it is drawn in, at size 1: runs of words the standard fonts have, signs of music, and one image for
 * every other word (so that each distinct word is stored once).
 */
export function runsOf(s: string, face: Face, env: Lettering): { runs: Run[]; w: number; up: number; down: number } {
  const runs: Run[] = [];
  let x = 0;
  for (const part of s.split(/( +|[♯♭♩])/)) {
    if (!part) continue;
    const kind = SIGNS[part] ? 'sign' : isLatin(part) ? 'text' : 'word', last = runs[runs.length - 1];
    if (kind === 'text' && last?.kind === 'text') { last.s += part; x = last.x + (last.w = latinWidth(last.s, face)); continue; }
    const m = kind === 'word' ? env.measure(part, face) : { w: kind === 'sign' ? SIGNS[part].w : latinWidth(part, face), up: LATIN_UP, down: LATIN_DOWN };
    runs.push({ s: part, kind, ...m, x });
    x += m.w;
  }
  return { runs, w: x, up: Math.max(0, ...runs.map((r) => r.up)), down: Math.max(0, ...runs.map((r) => r.down)) };
}

export const textWidth = (s: string, face: Face, env: Lettering): number => runsOf(s, face, env).w;

export interface TextStyle { face: Face; size: number; /** where x is in the text */ at?: 'left' | 'middle' | 'right'; g?: number; role?: Role }

/** A text on a page: x is its left end, middle or right end, y the baseline. */
export function putText(ops: Op[], env: Lettering, x: number, y: number, s: string, o: TextStyle): void {
  const { runs, w } = runsOf(s, o.face, env);
  const left = x - (o.at === 'middle' ? w / 2 : o.at === 'right' ? w : 0) * o.size;
  const role = o.role ? { role: o.role } : {};
  for (const r of runs) {
    if (!r.s.trim()) continue;
    const at = { s: r.s, face: o.face, size: o.size, x: left + r.x * o.size, y, w: r.w * o.size, ...role }, grey = o.g ? { g: o.g } : {}, sign = SIGNS[r.s];
    if (sign) ops.push({ k: 'sym', id: sign.id, x: at.x + sign.x * o.size, y: y + sign.y * o.size, s: sign.s * o.size, ...grey });
    else ops.push(r.kind === 'text' ? { k: 'text', ...at, ...grey } : { k: 'word', ...at, up: r.up * o.size, down: r.down * o.size });
  }
}

/** An operation `k` times as large (from the corner of the page), then moved. */
export function shift(op: Op, dx: number, dy: number, k = 1): Op {
  const X = (x: number): number => x * k + dx, Y = (y: number): number => y * k + dy;
  if (op.k === 'line') return { ...op, x1: X(op.x1), y1: Y(op.y1), x2: X(op.x2), y2: Y(op.y2), w: op.w * k };
  if (op.k === 'sym') return { ...op, x: X(op.x), y: Y(op.y), s: op.s * k };
  if (op.k === 'text') return { ...op, x: X(op.x), y: Y(op.y), size: op.size * k, w: op.w * k };
  if (op.k === 'word') return { ...op, x: X(op.x), y: Y(op.y), size: op.size * k, w: op.w * k, up: op.up * k, down: op.down * k };
  let i = 0;
  const d = op.d.replace(/-?[\d.]+/g, (v) => String(r2(i++ % 2 ? Y(Number(v)) : X(Number(v)))));
  return op.k === 'fill' ? { ...op, d } : { ...op, d, w: op.w * k };
}

export type Box = [x0: number, y0: number, x1: number, y1: number];

/** The space an operation takes on the page (for a curve, that of its control points). */
export function boxOf(op: Op): Box {
  if (op.k === 'line') { const h = op.w / 2; return [Math.min(op.x1, op.x2) - h, Math.min(op.y1, op.y2) - h, Math.max(op.x1, op.x2) + h, Math.max(op.y1, op.y2) + h]; }
  if (op.k === 'sym') { const [a, b, c, d] = SYMBOLS[op.id].box; return [op.x + a * op.s, op.y + b * op.s, op.x + c * op.s, op.y + d * op.s]; }
  if (op.k === 'text') return [op.x, op.y - LATIN_UP * op.size, op.x + op.w, op.y + LATIN_DOWN * op.size];
  if (op.k === 'word') return [op.x, op.y - op.up, op.x + op.w, op.y + op.down];
  const [a, b, c, d] = pathBox(op.d), h = op.k === 'stroke' ? op.w / 2 : 0;
  return [a - h, b - h, c + h, d + h];
}

export function pathBox(d: string): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  (d.match(/-?[\d.]+/g) ?? []).map(Number).forEach((v, i) => { const k = i % 2; box[k] = Math.min(box[k], v); box[k + 2] = Math.max(box[k + 2], v); });
  return box;
}
