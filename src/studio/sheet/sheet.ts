// A track of the project as the pages of a score (Phase 17, FEATURES.md F17.3): the title, the systems or lines of one of
// the two layouts set on pages with even distances, page numbers. svg.ts shows these pages and pdf.ts saves them. Pure.
import { gamakaSign, putSwara, SIGN_NAMES, swaraSign, swaraWidth, type Block } from './rows';
import { musicOf, PAGES, type Music, type MusicSize, type SheetOptions } from './music';
import { boxOf, putText, shift, textWidth, type Lettering, type Op, type Sheet } from './page';
import { staffOf } from './staff';
import { swaraLines, type Used } from './swara';
import { LETTERS } from './spelling';
import { SYMBOLS, type SymbolId } from './glyphs';
import type { Project } from '../model';

/** Points between two staff lines, and size of the letters in swara notation. */
const SPACE: Record<MusicSize, number> = { small: 4.7, medium: 5.5, large: 6.7 }, LETTER: Record<MusicSize, number> = { small: 9.5, medium: 11.5, large: 14 };
const MARGIN = { side: 45, top: 45, foot: 48 };

const signed = (alter: number): string => (alter > 0 ? '♯' : alter < 0 ? '♭' : '');

/** Title, who it is by, and what one needs to know to read on. */
function headOf(m: Music, o: SheetOptions, env: Lettering, width: number): Block {
  const ops: Op[] = [];
  let y = 21;
  const title = o.title.trim();
  if (title) { const size = Math.min(23, width / Math.max(1e-3, textWidth(title, 'serifB', env))); putText(ops, env, width / 2, y, title, { face: 'serifB', size, at: 'middle', role: 'title' }); y += 21; }
  const sa = m.spelling.tonic, staff = o.kind === 'staff';
  const facts = [m.raga?.name, m.tala?.name.replace(/ \(.*/, ''), `Sa = ${LETTERS[sa.letter]}${signed(sa.alter)}`, staff ? '' : `${Math.round((m.tempos[0]?.bpm ?? 0) * (m.bars[0]?.meter.den ?? 4) / 4)} counts a minute`].filter(Boolean).join('  ·  ');
  putText(ops, env, 0, y, m.track.name, { face: 'serifI', size: 10.5 });
  if (o.credit.trim()) putText(ops, env, width, y, o.credit.trim(), { face: 'serif', size: 10.5, at: 'right' });
  y += 14;
  putText(ops, env, 0, y, facts, { face: 'serif', size: 10.5 });
  if (!staff && m.raga) {
    // the raga going up and coming down
    const size = 10, way = (name: string, steps: readonly number[], x: number): number => {
      putText(ops, env, x, y, name, { face: 'serif', size: 10.5 });
      x += textWidth(name, 'serif', env) * 10.5 + 7;
      for (const p of steps) { const s = swaraSign(m.raga, p, o.script, 'all'), w = swaraWidth(s, env) * size; putSwara(ops, env, x + w / 2, y, s, size); x += w + 0.7 * size; }
      return x;
    };
    y += 18;
    const x = way('Arohanam', m.raga.aro, 0) + 16, own = ops.length;
    if (way('Avarohanam', m.raga.avaro, x) > width) { ops.splice(own); y += 17; way('Avarohanam', m.raga.avaro, 0); }
  }
  return { ops, up: 0, down: y + 6 };
}

/** What the signs on the pages mean, for those that are there. */
function legendOf(m: Music, o: SheetOptions, env: Lettering, width: number, used: Used): Block | null {
  type Entry = [draw: (ops: Op[], x: number, y: number) => number, text: string];
  const size = 8.5, entries: Entry[] = [], sign = (id: SymbolId, s = 4.4, up = 2.6): Entry[0] => (ops, x, y) => { const [a, , z] = SYMBOLS[id].box; ops.push({ k: 'sym', id, x: x - a * s, y: y - up, s }); return (z - a) * s; };
  const text = (s: string, g = 0): Entry[0] => (ops, x, y) => { putText(ops, env, x, y, s, { face: 'sansB', size, ...(g ? { g } : {}) }); return textWidth(s, 'sansB', env) * size; };
  if (o.kind === 'swara') {
    if (used.has('clap')) entries.push([sign('clap', 4.6), 'clap']);
    if (used.has('wave')) entries.push([sign('wave', 4), 'wave']);
    if (used.has('finger')) entries.push([text('1 2 3'), 'finger counts']);
    if (used.has('hold')) entries.push([text(','), 'hold one unit more']);
    if (used.has('hold2')) entries.push([text(';'), 'hold two units more']);
    if (used.has('silence')) entries.push([text(', ;', 0.62), 'silence']);
    const dot = (up: boolean): Entry[0] => (ops, x, y) => { const s = swaraSign(m.raga, up ? 12 : -12, o.script, 'none'), w = swaraWidth(s, env) * size; putSwara(ops, env, x + w / 2, y, s, size); return w; };
    const octaves = m.notes.flatMap((n) => n.keys.map((k) => Math.floor((Math.round(k) - m.middle) / 12)));
    if (octaves.some((x) => x > 0)) entries.push([dot(true), 'an octave higher']);
    if (octaves.some((x) => x < 0)) entries.push([dot(false), 'an octave lower']);
    const pair = ['S', 'P'].map((_, i) => swaraSign(m.raga, 7 * i, o.script, 'none').letter).join(' '), pairW = textWidth(pair, 'sansB', env) * 7.5;
    if (used.has('fast')) entries.push([(ops, x, y) => { ops.push({ k: 'line', x1: x, y1: y - 7, x2: x + pairW, y2: y - 7, w: 0.55 }); putText(ops, env, x, y, pair, { face: 'sansB', size: 7.5 }); return pairW; }, 'twice as fast']);
  }
  if (o.gamakas) {
    const ids = new Set(m.notes.flatMap((n, i) => (n.sign ? [gamakaSign(n.sign, m.notes[i - 1]?.keys[0], n.keys[0])] : [])));
    for (const id of ids) entries.push([sign(id), SIGN_NAMES[id] ?? id]);
  }
  if (!entries.length) return null;
  const ops: Op[] = [{ k: 'line', x1: 0, y1: 0, x2: width, y2: 0, w: 0.4, g: 0.6 }];
  let x = 0, y = 13;
  for (const [draw, name] of entries) {
    const w = textWidth(name, 'serif', env) * size, trial: Op[] = [], own = draw(trial, 0, 0);
    if (x && x + own + 4 + w > width) { x = 0; y += 13.5; }
    draw(ops, x, y);
    putText(ops, env, x + own + 4, y, name, { face: 'serif', size, g: 0.25 });
    x += own + 4 + w + 15;
  }
  return { ops, up: 4, down: y + 3 };
}

/** Sets the blocks on pages: as many as fit, with the space that is left shared out between them when a page is nearly full. */
function paginate(head: Block, blocks: readonly Block[], page: { w: number; h: number }, gap: number): Op[][] {
  const pages: { block: Block; y: number }[][] = [[]], floor = page.h - MARGIN.foot;
  let foot = MARGIN.top + head.down;
  const close = (more: boolean): void => {
    const own = pages[pages.length - 1], left = floor - foot, n = own.length - (pages.length > 1 ? 1 : 0);
    if (n > 0 && left > 0 && (more || left < 0.25 * page.h)) { const each = Math.min(left / n, 1.1 * gap); own.forEach((b, i) => { b.y += each * (pages.length > 1 ? i : i + 1); }); }
  };
  for (const block of blocks) {
    const own = pages[pages.length - 1], fresh = pages.length > 1 && !own.length, y = foot + (fresh ? 0 : gap) + block.up;
    if (own.length && y + block.down > floor) { close(true); pages.push([{ block, y: MARGIN.top + block.up }]); foot = MARGIN.top + block.up + block.down; continue; }
    own.push({ block, y });
    foot = y + block.down;
  }
  close(false);
  return pages.map((own, i) => [...(i ? [] : head.ops.map((op) => shift(op, MARGIN.side, MARGIN.top))), ...own.flatMap(({ block, y }) => block.ops.map((op) => shift(op, MARGIN.side, y)))]);
}

/** The pages of a score. */
export function sheetOf(p: Project, o: SheetOptions, env: Lettering): Sheet {
  const page = PAGES[o.page], width = page.w - 2 * MARGIN.side, track = p.tracks.find((t) => t.id === o.track)!, m = musicOf(p, track);
  const used: Used = new Set();
  let blocks: Block[] | null = null, space = SPACE[o.size];
  if (o.kind === 'swara') { blocks = swaraLines(m, o, env, width, LETTER[o.size], used); space = LETTER[o.size] * 0.62; }
  // a bar that is too full for the line at this size makes the whole score smaller
  while (!blocks) { blocks = staffOf(m, o, env, width, space); if (!blocks) space *= 0.9; }
  const legend = blocks.length ? legendOf(m, o, env, width, used) : null;
  const pages = paginate(headOf(m, o, env, width), legend ? [...blocks, legend] : blocks, page, 1.6 * space);
  if (pages.length > 1) pages.forEach((ops, i) => { putText(ops, env, page.w / 2, page.h - 26, String(i + 1), { face: 'serif', size: 9, at: 'middle' }); if (i && o.title.trim()) putText(ops, env, MARGIN.side, page.h - 26, o.title.trim(), { face: 'serifI', size: 9 }); });
  return { w: page.w, h: page.h, pages };
}

/** The space everything on a page takes, for tests. */
export const pageBox = (ops: readonly Op[]): [number, number, number, number] => ops.map(boxOf).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
