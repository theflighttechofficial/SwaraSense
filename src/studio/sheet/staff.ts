// The staff of a score (Phase 17, FEATURES.md F17.3): music.ts as systems of five lines with clef, key, notes, rests,
// beams, ties and tuplets, chord names above, swaras and words below. A part that reaches far both ways, like a piano's,
// gets two staves. Lines are broken where the whole song gets the most even spacing. Everything is in staff spaces, with
// y = 0 on the middle line, until a finished system is scaled. Pure.
import type { SymbolId } from './glyphs';
import type { Music, SheetOptions, Syllable } from './music';
import { boxOf, poly, putText, r2, shift, textWidth, type Box, type Lettering, type Op } from './page';
import { divide, Q, writeBars, type Bar, type Note, type Piece, type Tuplet } from './rhythm';
import { blockOf, chordName, gamakaSign, highest, lowest, putSwara, putWords, swaraOfKey, swaraWidth, type Block, type SwaraSign, type Words } from './rows';
import { clefFor, CLEFS, keyLetters, ledgers } from './spelling';

/** Half the width of a note head, the thickness of stems and beams, and the distance between beams. */
const HEAD = 0.63, STEM = 0.12, BEAM = 0.5, BEAMS = 0.78;
/** Sizes of the texts. */
const CHORD = 2.15, SWARA = 1.7, WORD = 2.15, SECTION = 2.4, TEMPO = 2.05, NUMBER = 1.5;

interface Head { y: number; key: number; /** to the other side of its stem, in a chord with seconds */ dx: number; sign?: SymbolId; /** middle of the accidental, from the middle of the note */ sx: number }
interface Item { piece: Piece; heads: Head[]; up: boolean; /** the notes it shares beams with */ beam?: Item[]; /** end of its stem */ tip: number }
type Clef = (typeof CLEFS)[keyof typeof CLEFS];
interface Staff { clef: Clef; bars: Bar[]; items: Item[][] }
/** A place in a bar that something is printed at: a note or a rest on a staff, or only the name of a chord. */
interface Col { at: number; items: Item[]; /** a note starts here */ starts: boolean; chord?: string; left: number; right: number; ideal: number }
/** One printed bar: a bar, or several empty ones. */
interface Cell { bar: Bar; count: number; cols: Col[]; pre: number; section?: string; tempo?: string; meter: boolean; /** room for the names over it */ least: number }
/** A text that has to keep clear of the next one in its row. */
interface Text { row: number; col: number; l: number; r: number; gap: number }
interface Placed { item: Item; x: number }

const SIGN: Record<string, SymbolId> = { '0': 'natural', '1': 'sharp', '-1': 'flat', '2': 'dsharp', '-2': 'dflat', '0.5': 'hsharp', '-0.5': 'hflat', '1.5': 'sharph', '-1.5': 'flath' };
const WIDE: Partial<Record<SymbolId, number>> = { dflat: 1.75, sharph: 1.45, flath: 2.05, natural: 0.75, hsharp: 0.75 };
/** Where the sharps and flats of a key signature stand over the middle line of a treble staff, in steps. */
const SHARPS_AT = [4, 1, 5, 2, -1, 3, 0], FLATS_AT = [0, 3, -1, 2, -2, 1, -3];
const MIDDLE_C = 60;

const ideal = (len: number): number => 2.95 * Math.sqrt(len / (Q / 2));
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
const signW = (sign: SymbolId): number => WIDE[sign] ?? 1.05;
const mod7 = (x: number): number => ((x % 7) + 7) % 7;

/** One staff with the clef that suits the part, or two when chords reach far over and under it. */
function stavesOf(m: Music): Staff[] {
  const steps = (notes: readonly Note[]): number[] => notes.flatMap((n) => n.keys.map((k) => m.spelling.spell(k).step));
  const staff = (bars: Bar[], notes: readonly Note[]): Staff => { const clef = CLEFS[clefFor(steps(notes))]; return { clef, bars, items: itemsOf(m, bars, clef.middle) }; };
  const all = steps(m.notes), one = CLEFS[clefFor(all)].middle, keys = m.notes.flatMap((n) => n.keys), high = keys.filter((k) => Math.round(k) >= MIDDLE_C).length / Math.max(1, keys.length);
  const chords = m.notes.filter((n) => n.keys.length > 1).length > 0.25 * m.notes.length, lines = sum(all.map((s) => ledgers(s, one))) / Math.max(1, all.length);
  if (!chords || lines < 0.5 || high < 0.1 || high > 0.9) return [staff(m.bars, m.notes)];
  return [true, false].map((up) => {
    const notes = m.notes.flatMap((n) => { const own = n.keys.filter((k) => Math.round(k) >= MIDDLE_C === up); return own.length ? [{ ...n, keys: own }] : []; });
    const bars = m.bars.map((b) => ({ ...b, pieces: [] }));
    writeBars(bars, notes, divide(m.beats, notes));
    return staff(bars, notes);
  });
}

/** The notes and rests of every bar with their accidentals, stems and beams decided. */
function itemsOf(m: Music, bars: readonly Bar[], middle: number): Item[][] {
  let before = new Map<number, number>();
  return bars.map((bar) => {
    const now = new Map<number, number>();
    const items = bar.pieces.filter((p) => !p.full).map((piece): Item => {
      const heads = (piece.note?.keys ?? []).map((key): Head => {
        const { step, alter } = m.spelling.spell(key), usual = m.spelling.key[mod7(step)];
        const held = now.get(step), elsewhere = [...now].some(([s, a]) => s !== step && mod7(s) === mod7(step) && a !== alter), last = before.get(step);
        // an accidental lasts to the end of its bar; a sign also tells the reader that the one of the bar before is over
        const show = piece.first && (held === undefined ? alter !== usual || elsewhere || (last !== undefined && last !== alter) : held !== alter);
        if (show || held === undefined) now.set(step, alter);
        return { y: (middle - step) / 2, key, dx: 0, sx: 0, ...(show ? { sign: SIGN[alter] ?? 'natural' } : {}) };
      });
      return { piece, heads, up: false, tip: 0 };
    });
    before = new Map([...now].filter(([s, a]) => a !== m.spelling.key[mod7(s)]));
    // beams: inside a beat, or a group of eighths; four plain eighths of a half bar together
    const { meter } = bar, stops = new Set<number>();
    meter.groups.reduce((at, g) => { for (let x = 0; x < g; x += meter.den >= 8 ? g : Q) stops.add(at + x); return at + g; }, bar.at);
    if (meter.den === 4 && meter.num % 4 === 0) for (let a = bar.at; a < bar.at + bar.len; a += 2 * Q) {
      const four = items.filter((i) => i.piece.at >= a && i.piece.at < a + 2 * Q);
      if (four.length === 4 && four.every((i) => i.heads.length && i.piece.value === 8 && !i.piece.dots && !i.piece.tuplet)) stops.delete(a + Q);
    }
    let run: Item[] = [];
    const close = (): void => { if (run.length > 1) for (const i of run) i.beam = run; run = []; };
    for (const i of items) {
      const last = run[run.length - 1]?.piece;
      if (last && (last.tuplet !== i.piece.tuplet || stops.has(i.piece.at))) close();
      if (i.heads.length && i.piece.value >= 8) run.push(i); else close();
    }
    close();
    for (const i of items) {
      const all = (i.beam ?? [i]).flatMap((x) => x.heads.map((h) => h.y));
      i.up = Math.max(...all) > -Math.min(...all);
      arrange(i);
    }
    return items;
  });
}

/** Heads a second apart stand on both sides of the stem, accidentals in as few columns as keep them clear of each other. */
function arrange(i: Item): void {
  const order = i.up ? i.heads : [...i.heads].reverse();
  order.forEach((h, k) => { const p = order[k - 1]; if (p && Math.abs(p.y - h.y) < 0.9 && !p.dx) h.dx = i.up ? 2 * HEAD - 0.1 : 0.1 - 2 * HEAD; });
  const columns: { foot: number; w: number }[] = [];
  const signs = [...i.heads].reverse().filter((h) => h.sign).map((h) => {
    let c = columns.findIndex((x) => h.y - x.foot >= 2.7);
    if (c < 0) c = columns.push({ foot: 0, w: 0 }) - 1;
    columns[c] = { foot: h.y, w: Math.max(columns[c].w, signW(h.sign!)) };
    return { h, c };
  });
  const out = HEAD + (i.heads.some((h) => h.dx < 0) ? 2 * HEAD - 0.1 : 0) + 0.2;
  for (const { h, c } of signs) h.sx = -(out + sum(columns.slice(0, c).map((x) => x.w)) + columns[c].w / 2);
}

/** How far a note or rest reaches to both sides of its place. */
function sizeOf({ piece: p, heads, beam, up }: Item): { left: number; right: number } {
  if (!heads.length) { const w = p.value >= 16 ? 0.8 : 0.6; return { left: w, right: w + 0.55 * p.dots }; }
  const half = p.value === 1 ? 0.87 : HEAD, flag = p.value >= 8 && !beam && up ? HEAD + 1 : 0;
  return {
    left: Math.max(half + Math.max(0, ...heads.map((h) => -h.dx)), ...heads.map((h) => (h.sign ? signW(h.sign) / 2 - h.sx : 0))),
    right: Math.max(half + Math.max(0, ...heads.map((h) => h.dx)) + (p.dots ? 0.3 + 0.5 * p.dots : 0), flag),
  };
}

const isEmpty = (staves: readonly Staff[], b: number): boolean => staves.every((s) => s.bars[b].pieces[0]?.full);

/** The width of a section's name, and of what is said about the tempo, over a bar. */
const nameW = (c: Cell, env: Lettering): number => (c.section ? textWidth(c.section, 'serifB', env) * SECTION + 1.2 : 0);
const headingW = (c: Cell, env: Lettering): number => nameW(c, env) + (c.tempo ? textWidth(c.tempo, 'serif', env) * TEMPO + 1.2 : 0);

/** The bars as they are printed: empty bars in a row become one, and the chord names get their places. */
function cellsOf(m: Music, o: SheetOptions, staves: readonly Staff[], env: Lettering): Cell[] {
  const cells: Cell[] = [], name = new Map(o.sections ? m.sections.map((s) => [s.at, s.name]) : []);
  let said = '';
  m.bars.forEach((bar, b) => {
    const end = bar.at + bar.len, last = cells[cells.length - 1], before = m.bars[b - 1];
    if (name.has(bar.at)) said = '';
    const chords = new Map<number, string>();
    for (const c of o.chords ? m.chords : []) {
      const at = Math.max(bar.at, Math.round(c.at / (Q / 2)) * Q / 2), text = chordName(m, c.ch);
      if (at >= end || c.at < bar.at - Q / 4 || c.at >= end || text === said) continue;
      chords.set(at, said = text);
    }
    const meter = !before || before.meter.num !== bar.meter.num || before.meter.den !== bar.meter.den;
    const tempo = m.tempos.find((t) => t.at >= bar.at && t.at < end)?.text;
    if (isEmpty(staves, b) && !chords.size && !meter && !tempo && !name.has(bar.at) && last && isEmpty(staves, last.bar.index) && last.cols.length === 1) { last.count++; last.cols[0].ideal = 8; return; }
    const items = staves.flatMap((s) => s.items[b]), times = [...new Set([bar.at, ...items.map((i) => i.piece.at), ...chords.keys()])].sort((x, y) => x - y);
    const cols = times.map((at, i): Col => {
      const own = items.filter((x) => x.piece.at === at), sizes = own.map(sizeOf), chord = chords.get(at);
      return { at, items: own, starts: own.some((x) => x.piece.note && x.piece.first), left: Math.max(0, ...sizes.map((x) => x.left)), right: Math.max(0, ...sizes.map((x) => x.right)), ideal: items.length ? ideal((times[i + 1] ?? end) - at) : Math.max(4, 5.5 / times.length), ...(chord ? { chord } : {}) };
    });
    cells.push({ bar, count: 1, cols, pre: Math.max(1.45, cols[0].left + 0.55) + (meter && b ? 2.4 : 0), meter, least: 0, ...(name.has(bar.at) ? { section: name.get(bar.at)! } : {}), ...(tempo ? { tempo } : {}) });
  });
  // the bars up to the next name share the room that a name needs
  cells.forEach((c, i) => {
    if (!c.section && !c.tempo) return;
    const next = cells.findIndex((x, j) => j > i && (x.section || x.tempo)), n = (next < 0 ? cells.length : next) - i;
    for (let j = i; j < i + n; j++) cells[j].least = headingW(c, env) / n;
  });
  return cells;
}

/**
 * Places of the columns of some bars at a stretch of `k`, and where each bar ends. A text stays inside the bar of its
 * note, so a system is exactly as wide as its bars are on their own.
 */
function spread(cells: readonly Cell[], texts: readonly Text[], k: number, from: number): { xs: number[]; ends: number[] } {
  const xs: number[] = [], ends: number[] = [];
  let x = from, t = 0;
  for (const c of cells) {
    const clear = [x, x, x], start = x;
    x += c.pre;
    c.cols.forEach((col, i) => {
      const before = c.cols[i - 1], own = t;
      if (before) x += Math.max(before.right + col.left + 0.3, k * before.ideal);
      for (; t < texts.length && texts[t].col === xs.length; t++) { const w = texts[t]; x = Math.max(x, clear[w.row] + w.l + w.gap / (i ? 1 : 2)); }
      for (let j = own; j < t; j++) clear[texts[j].row] = x + texts[j].r;
      xs.push(x);
    });
    const last = c.cols[c.cols.length - 1];
    ends.push(x = Math.max(x + last.right + 0.7, x + k * last.ideal, start + c.least, ...clear.map((e) => e + 0.25)));
  }
  return { xs, ends };
}

/** Stretches at which the width of a bar is known when the lines are broken. */
const STRETCH = [0, 0.55, 0.75, 0.9, 1, 1.15, 1.35, 1.65, 2.1, 2.8, 4];

/** Cuts the bars into systems, so that the stretch is as even as it can be over the whole song. Gives the first bar of each. */
function breaks(cells: readonly Cell[], widths: readonly number[][], room: (first: number) => number): number[] {
  const n = cells.length, best = new Array<number>(n + 1).fill(Infinity), from = new Array<number>(n + 1).fill(0);
  best[0] = 0;
  for (let i = 0; i < n; i++) {
    const total = STRETCH.map(() => 0), width = room(i);
    for (let j = i; j < n && j < i + 10; j++) {
      STRETCH.forEach((_, s) => { total[s] += widths[j][s]; });
      if (total[0] > width && j > i) break;
      const s = total.findIndex((w) => w >= width), k = s < 0 ? 4.5 : s === 0 ? 0 : STRETCH[s - 1] + (STRETCH[s] - STRETCH[s - 1]) * (width - total[s - 1]) / (total[s] - total[s - 1] || 1);
      const bad = k >= 1 ? ((k - 1) / 0.55) ** 2 : ((1 - k) / 0.3) ** 2, bars = j - i + 1, inside = cells.slice(i + 1, j + 1).filter((c) => c.section).length;
      // a new section likes a new line, and four bars to a line are easy to count
      const cost = (j === n - 1 && k > 1 ? Math.min(bad, 0.6) : bad) + 0.35 + 1.4 * inside + (bars === 4 ? 0 : bars % 2 ? 0.3 : 0.12);
      if (best[i] + cost < best[j + 1]) { best[j + 1] = best[i] + cost; from[j + 1] = i; }
    }
  }
  const out: number[] = [];
  for (let j = n; j > 0; j = from[j]) out.unshift(from[j]);
  return out;
}

/** An arc between two notes, `dir` -1 over them or 1 under them. */
function arc(x0: number, x1: number, y: number, dir: number): Op {
  const w = x1 - x0, h = dir * Math.min(1.25, 0.4 + 0.1 * w), a = Math.min(1.6, 0.28 * w), t = 0.2 * dir;
  return { k: 'fill', d: `M${r2(x0)} ${r2(y)}C${r2(x0 + a)} ${r2(y + h)} ${r2(x1 - a)} ${r2(y + h)} ${r2(x1)} ${r2(y)}C${r2(x1 - a)} ${r2(y + h + t)} ${r2(x0 + a)} ${r2(y + h + t)} ${r2(x0)} ${r2(y)}Z` };
}

/** The brace in front of two staves. */
function brace(y0: number, y1: number): Op {
  const mid = (y0 + y1) / 2, h = (y1 - y0) / 2, x = -0.35, p = (...v: number[]): string => v.map(r2).join(' ');
  return { k: 'fill', d: `M${p(x, y0)}C${p(x - 1.5, y0 + 0.3 * h, x + 0.1, mid - 0.3 * h, x - 1.05, mid)}C${p(x + 0.1, mid + 0.3 * h, x - 1.5, y1 - 0.3 * h, x, y1)}C${p(x - 0.95, y1 - 0.34 * h, x + 0.6, mid + 0.34 * h, x - 1.05, mid)}C${p(x + 0.6, mid - 0.34 * h, x - 0.95, y0 + 0.34 * h, x, y0)}Z` };
}

const lineOp = (x1: number, y1: number, x2: number, y2: number, w: number): Op => ({ k: 'line', x1, y1, x2, y2, w });

/** The staff of a track as systems `width` points wide, or null when a bar has no room at this size. */
export function staffOf(m: Music, o: SheetOptions, env: Lettering, width: number, space: number): Block[] | null {
  const W = width / space, staves = stavesOf(m), cells = cellsOf(m, o, staves, env);
  if (!cells.length) return [];
  const signs = keyLetters(m.spelling.fifths), sharp = m.spelling.fifths > 0, step = sharp ? 1.05 : 0.98;
  const keyX = 3.6, timeX = keyX + signs.length * step + (signs.length ? 0.7 : 0);
  const timeW = (c: Cell): number => 1.5 * Math.max(String(c.bar.meter.num).length, String(c.bar.meter.den).length);
  /** where the first bar of a system starts */
  const headW = (first: number): number => (first ? timeX - 0.5 : timeX + timeW(cells[0]) - 0.3);

  const words = new Map([...m.words].map(([n, syl]) => [n.s, syl]));
  const sungAt = (c: Col): Syllable | undefined => (o.words && c.starts ? words.get(c.at) : undefined);
  const swarasAt = (c: Col): SwaraSign[] => (o.swaras ? c.items.filter((i) => i.piece.first).flatMap((i) => i.heads.map((h) => h.key)).sort((a, b) => b - a).map((k) => swaraOfKey(m, k, o)) : []);
  // the texts that the spacing respects, in rows: 0 chord names, 1 words, 2 swaras
  const textsOf = (own: readonly Cell[]): Text[] => own.flatMap((c) => c.cols).flatMap((c, col): Text[] => {
    const out: Text[] = [], syl = sungAt(c), sw = swarasAt(c);
    if (c.chord) out.push({ row: 0, col, l: HEAD, r: textWidth(c.chord, 'sansB', env) * CHORD - HEAD, gap: 1.3 });
    if (syl) { const w = textWidth(syl.text, 'serif', env) * WORD / 2; out.push({ row: 1, col, l: w, r: w + (syl.more ? 0.65 : 0), gap: 0.5 }); }
    if (sw.length) { const w = Math.max(...sw.map((s) => swaraWidth(s, env))) * SWARA / 2; out.push({ row: 2, col, l: w, r: w, gap: 0.35 }); }
    return out;
  });
  const widths = cells.map((c) => { const t = textsOf([c]); return STRETCH.map((k) => spread([c], t, k, 0).ends[0]); });
  if (cells.some((_, i) => widths[i][0] > W - headW(i))) return null;
  const starts = breaks(cells, widths, (i) => W - headW(i));

  let open: Syllable | null = null;
  return starts.map((first, s) => {
    const own = cells.slice(first, starts[s + 1] ?? cells.length), texts = textsOf(own), from = headW(first), final = first + own.length === cells.length;
    const endAt = (k: number): number => { const e = spread(own, texts, k, from).ends; return e[e.length - 1]; };
    let lo = 0, hi = 12;
    for (let i = 0; i < 26; i++) { const k = (lo + hi) / 2; if (endAt(k) > W) hi = k; else lo = k; }
    // the last line is left short when it has too little to fill it
    const short = final && lo > 1.5, { xs, ends } = spread(own, texts, short ? 1.15 : lo, from), right = short ? ends[ends.length - 1] : W;
    ends[ends.length - 1] = right;
    return blockOf(system(first, own, xs, ends, right, final), space);
  });

  function system(first: number, own: Cell[], xs: number[], ends: number[], right: number, final: boolean): Op[] {
    const cols = own.flatMap((c) => c.cols).map((c, i) => ({ c, x: xs[i] })), placed = staves.map((_, k) => cols.flatMap(({ c, x }) => c.items.filter((i) => isOn(k, i)).map((item) => ({ item, x }))));
    const drawn = staves.map((st, k) => staffLine(st, placed[k], first, own, ends, right)), lines: Op[] = [], ops: Op[] = [...drawn[0]];
    let low = 0;
    if (drawn[1]) {
      // the second staff as near as what hangs under the first one lets it
      const under = drawn[0].map(boxOf);
      low = Math.max(9, ...drawn[1].map(boxOf).map((b) => lowest(under, b[0] - 0.2, b[2] + 0.2, 2) - b[1] + 0.9));
      ops.push(...drawn[1].map((op) => shift(op, 0, low)));
      lines.push(brace(-2, low + 2), lineOp(0.05, -2, 0.05, low + 2, 0.1));
    }
    for (const at of staves.length > 1 ? [0, low] : [0]) for (let y = -2; y <= 2; y++) lines.push(lineOp(0, at + y, right, at + y, 0.09));
    // bar lines: double before a new section, thin and thick at the end
    own.forEach((_, n) => {
      const x = ends[n], next = own[n + 1] ?? cells[first + own.length], foot = low + 2;
      if (!next) lines.push(lineOp(x - 0.95, -2, x - 0.95, foot, 0.16), { k: 'fill', d: poly([x - 0.5, -2], [x, -2], [x, foot], [x - 0.5, foot]) });
      else { if (next.section) lines.push(lineOp(x - 0.6, -2, x - 0.6, foot, 0.16)); lines.push(lineOp(x - 0.08, -2, x - 0.08, foot, 0.16)); }
    });

    // rows over the staff: gamaka signs, chord names, sections and tempo
    const boxes: Box[] = ops.map(boxOf);
    let was = ops.length;
    const grow = (): void => { boxes.push(...ops.slice(was).map(boxOf)); was = ops.length; };
    if (o.gamakas) cols.forEach(({ c, x }) => {
      const n = c.items.find((i) => i.piece.first && i.piece.note?.sign)?.piece.note;
      if (!n) return;
      const before = m.notes[m.notes.findIndex((q) => q.s === n.s) - 1];
      ops.push({ k: 'sym', id: gamakaSign(n.sign!, before?.keys[0], n.keys[0]), x, y: Math.min(-2.75, highest(boxes, x - 0.9, x + 0.9, -2) - 0.7), s: 1 });
    });
    grow();
    if (first) { putText(ops, env, 0, Math.min(-2.9, highest(boxes, 0, 2, -2) - 0.5), String(own[0].bar.index + 1), { face: 'sans', size: NUMBER, g: 0.35, role: 'bar' }); grow(); }
    const chords = cols.flatMap(({ c, x }) => (c.chord ? [{ text: c.chord, x: x - HEAD }] : []));
    if (chords.length) {
      const y = Math.min(-3, ...chords.map((c) => highest(boxes, c.x - 0.2, c.x + textWidth(c.text, 'sansB', env) * CHORD + 0.2, -2.2) - 0.75));
      for (const c of chords) putText(ops, env, c.x, y, c.text, { face: 'sansB', size: CHORD, role: 'chord' });
      grow();
    }
    const heads = own.map((c, n) => ({ c, x: n ? ends[n - 1] : 0 })).filter(({ c }) => c.section || c.tempo);
    if (heads.length) {
      const y = Math.min(-3.6, ...heads.map(({ c, x }) => highest(boxes, x - 0.3, x + headingW(c, env) - 0.9, -2.6) - 0.95));
      for (const { c, x } of heads) {
        if (c.section) putText(ops, env, x, y, c.section, { face: 'serifB', size: SECTION, role: 'section' });
        if (c.tempo) putText(ops, env, x + nameW(c, env), y, c.tempo, { face: 'serif', size: TEMPO });
      }
    }

    // and under it: swaras, words
    const floor = low + 2, sung = cols.flatMap(({ c, x }) => { const s = swarasAt(c); return s.length ? [{ s, x }] : []; }), row = 1.45 * SWARA;
    let y = floor;
    if (sung.length) {
      const w = (s: SwaraSign[]): number => Math.max(...s.map((q) => swaraWidth(q, env))) * SWARA / 2 + 0.15;
      y = Math.max(floor + 1.1, ...sung.map(({ s, x }) => lowest(boxes, x - w(s), x + w(s), floor) + 0.6)) + 0.95 * SWARA;
      for (const { s, x } of sung) s.forEach((q, r) => putSwara(ops, env, x, y + r * row, q, SWARA));
      y += (Math.max(...sung.map(({ s }) => s.length)) - 1) * row + 0.35;
    }
    const text = cols.flatMap(({ c, x }): Words[] => { const syl = sungAt(c); if (!syl) return []; const w = textWidth(syl.text, 'serif', env) * WORD / 2; return [{ syl, x0: x - w, x1: x + w }]; });
    if (text.length || open) {
      y = Math.max(y, sung.length ? 0 : Math.max(floor + 1.1, ...text.map((q) => lowest(boxes, q.x0 - 0.1, q.x1 + 0.1, floor) + 0.5))) + 0.95 * WORD;
      const heldTo = (start: number): number | null => { const at = placed.flat().filter((q) => q.item.piece.note?.s === start).pop(); return at && !at.item.piece.tied ? at.x + HEAD : null; };
      open = putWords(ops, text, y, WORD, { left: headW(first) + 0.4, right: right - (final ? 1.5 : 0.3) }, heldTo, open, env);
    }
    return [...lines, ...ops];
  }

  function isOn(k: number, i: Item): boolean { return staves.length === 1 || staves[k].items[barOf(i.piece.at)].includes(i); }
  function barOf(tick: number): number { let lo = 0, hi = m.bars.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (m.bars[mid].at <= tick) lo = mid; else hi = mid - 1; } return lo; }

  /** What stands on one staff of a system: clef, key, meter, notes, rests. */
  function staffLine(st: Staff, placed: Placed[], first: number, own: readonly Cell[], ends: readonly number[], right: number): Op[] {
    const ops: Op[] = [], line = (x1: number, y1: number, x2: number, y2: number, w: number): number => ops.push(lineOp(x1, y1, x2, y2, w)), { clef } = st;
    ops.push({ k: 'sym', id: clef.sign, x: 0.45, y: clef.sign === 'gclef' ? 1 : -1, s: 1 });
    if (clef.eight) putText(ops, env, 1.9, clef.eight < 0 ? (clef.sign === 'gclef' ? 5 : 3.4) : -3.75, '8', { face: 'serifI', size: 1.7, at: 'middle' });
    (sharp ? SHARPS_AT : FLATS_AT).slice(0, signs.length).forEach((s, i) => ops.push({ k: 'sym', id: sharp ? 'sharp' : 'flat', x: keyX + (i + 0.5) * step, y: -(s - (clef.sign === 'fclef' ? 2 : 0)) / 2, s: 1 }));
    own.forEach((c, n) => {
      const start = n ? ends[n - 1] : 0;
      if (c.meter) [c.bar.meter.num, c.bar.meter.den].forEach((v, r) => { const t = String(v), x = (n ? start + 0.55 : timeX) + timeW(c) / 2; [...t].forEach((d, i) => ops.push({ k: 'sym', id: `d${d}` as SymbolId, x: x + (i - (t.length - 1) / 2) * 1.4, y: r ? 1 : -1, s: 1 })); });
      if (!st.bars[c.bar.index].pieces[0].full) return;
      const a = n ? start : headW(first), mid = (a + ends[n]) / 2;
      if (c.count === 1) { ops.push({ k: 'sym', id: 'rest1', x: mid, y: -1, s: 1, role: 'rest' }); return; }
      const half = Math.min(4.5, (ends[n] - a) / 2 - 1);
      line(mid - half, 0, mid + half, 0, 0.62);
      for (const e of [mid - half, mid + half]) line(e, -1, e, 1, 0.14);
      [...String(c.count)].forEach((d, i, all) => ops.push({ k: 'sym', id: `d${d}` as SymbolId, x: mid + (i - (all.length - 1) / 2) * 1.3, y: -3.3, s: 0.85, role: 'rest' }));
    });

    stems();
    const done = new Set<Tuplet>();
    placed.forEach((at, i) => {
      draw(at);
      const { piece, heads } = at.item, next = placed[i + 1];
      for (const h of piece.tied ? heads : []) tie(at.item, h, at.x + 0.42, next ? next.x - 0.42 : right - 0.25);
      if (!i && piece.note && !piece.first) for (const h of heads) tie(at.item, h, at.x - 2.1, at.x - 0.42);
      if (piece.tuplet && !done.has(piece.tuplet)) { done.add(piece.tuplet); tuplet(piece.tuplet); }
    });
    return ops;

    /** Ends of the stems: 3½ spaces from the note, at least on the middle line, on a beam where there is one. */
    function stems(): void {
      const xOf = new Map(placed.map(({ item, x }) => [item, x]));
      for (const { item } of placed) {
        const { heads, piece } = item;
        if (!heads.length || piece.value === 1 || (item.beam && item.beam[0] !== item)) continue;
        const dir = item.up ? -1 : 1, far = (i: Item): number => (i.up ? i.heads[i.heads.length - 1] : i.heads[0]).y;
        if (!item.beam) { const y = far(item) + dir * (piece.value >= 32 ? 4.2 : 3.5); item.tip = item.up ? Math.min(y, 0) : Math.max(y, 0); continue; }
        const g = item.beam, sx = (i: Item): number => xOf.get(i)! + (item.up ? HEAD : -HEAD), x0 = sx(g[0]), dx = sx(g[g.length - 1]) - x0;
        const a = far(g[0]), z = far(g[g.length - 1]), inner = g.slice(1, -1).map((i) => dir * far(i));
        // a beam leans with its notes, but little; not at all when a note between them stands out
        const rise = inner.some((v) => v > Math.max(dir * a, dir * z) + 0.1) ? 0 : Math.sign(z - a) * Math.min(Math.abs(z - a) * 0.45, 0.11 * dx, 1.2);
        const lean = (i: Item): number => rise * (sx(i) - x0) / dx;
        const tips = g.map((i) => dir * (far(i) - lean(i)) + 2.9 + (i.piece.value >= 16 ? 0.35 : 0) + (i.piece.value >= 32 ? 0.8 : 0));
        const base = dir * Math.max(...tips, ...g.map((i) => -dir * lean(i)));
        for (const i of g) i.tip = Math.round(base * 4) / 4 + lean(i);
      }
    }

    function draw({ item, x }: Placed): void {
      const { piece: p, heads, up, tip, beam } = item;
      if (!heads.length) {
        const id = ({ 1: 'rest1', 2: 'rest2', 4: 'rest4', 8: 'rest8', 16: 'rest16' } as Record<number, SymbolId>)[p.value] ?? 'rest32';
        ops.push({ k: 'sym', id, x, y: p.value === 1 ? -1 : 0, s: 1, role: 'rest' });
        for (let d = 0; d < p.dots; d++) ops.push({ k: 'sym', id: 'dot', x: x + 1 + 0.5 * d, y: -0.5, s: 1 });
        return;
      }
      const half = p.value === 1 ? 0.87 : HEAD, out = half + Math.max(0, ...heads.map((h) => h.dx)), dots = new Set<number>();
      for (const side of [-1, 1]) for (let l = 3; l <= Math.max(...heads.map((h) => side * h.y)); l++) {
        const over = heads.filter((h) => side * h.y >= l);
        line(x + Math.min(...over.map((h) => h.dx)) - half - 0.33, side * l, x + Math.max(...over.map((h) => h.dx)) + half + 0.33, side * l, 0.14);
      }
      for (const h of heads) {
        ops.push({ k: 'sym', id: p.value === 1 ? 'whole' : p.value === 2 ? 'half' : 'black', x: x + h.dx, y: h.y, s: 1, role: 'head' });
        if (h.sign) ops.push({ k: 'sym', id: h.sign, x: x + h.sx, y: h.y, s: 1 });
        if (!p.dots) continue;
        let y = Number.isInteger(h.y) ? h.y - 0.5 : h.y;
        if (dots.has(y)) y = h.y + 0.5;
        dots.add(y);
        for (let d = 0; d < p.dots; d++) ops.push({ k: 'sym', id: 'dot', x: x + out + 0.42 + 0.5 * d, y, s: 1 });
      }
      if (p.value === 1) return;
      const sx = x + (up ? HEAD - STEM / 2 : STEM / 2 - HEAD);
      line(sx, up ? heads[0].y - 0.16 : heads[heads.length - 1].y + 0.16, sx, tip, STEM);
      if (!beam) { if (p.value >= 8) ops.push({ k: 'sym', id: `flag${Math.min(3, Math.log2(p.value) - 2)}${up ? '' : 'd'}` as SymbolId, x: sx - STEM / 2, y: tip, s: 1 }); return; }
      if (beam[0] !== item) return;
      const all = beam.map((i) => ({ i, x: placed.find((q) => q.item === i)!.x + (up ? HEAD : -HEAD) })), levels = (i: Item): number => Math.log2(i.piece.value) - 2, dir = up ? 1 : -1;
      const a0 = all[0], az = all[all.length - 1], yAt = (at: number): number => a0.i.tip + (az.i.tip - a0.i.tip) * (at - a0.x) / (az.x - a0.x);
      const bar = (a: number, z: number, level: number): void => { const d = dir * level * BEAMS; ops.push({ k: 'fill', d: poly([a, yAt(a) + d], [z, yAt(z) + d], [z, yAt(z) + d + dir * BEAM], [a, yAt(a) + d + dir * BEAM]) }); };
      for (let l = 0; l < 3; l++) for (let i = 0; i < all.length; i++) {
        if (levels(all[i].i) <= l) continue;
        let j = i;
        while (j + 1 < all.length && levels(all[j + 1].i) > l && !(l > 1 && all[j + 1].i.piece.at % (Q / 2) === 0)) j++;
        if (j > i) bar(all[i].x - (up ? STEM : 0), all[j].x + (up ? 0 : STEM), l);
        else {
          // a short beam points to the note it makes a beat with
          const q = all[i].i.piece, toRight = i === 0 || (i < all.length - 1 && Math.round((q.at % Q) / q.len) % 2 === 0), edge = all[i].x - (up ? STEM / 2 : -STEM / 2);
          bar(toRight ? edge : edge - 1.15, toRight ? edge + 1.15 : edge, l);
        }
        i = j;
      }
    }

    /** A tie: on the side away from the stem, in a chord over its upper notes and under its lower ones. */
    function tie({ heads, up, piece }: Item, h: Head, x0: number, x1: number): void {
      const dir = heads.length === 1 ? (up && piece.value > 1 ? 1 : -1) : heads.indexOf(h) >= heads.length / 2 ? -1 : 1, mid = (x0 + x1) / 2, half = Math.max(0.6, (x1 - x0) / 2);
      ops.push(arc(mid - half, mid + half, h.y + 0.62 * dir, dir));
    }

    function tuplet(t: Tuplet): void {
      const all = placed.filter((q) => q.item.piece.tuplet === t), a = all[0], z = all[all.length - 1], beamed = a.item.beam?.length === all.length;
      const notes = all.filter((q) => q.item.heads.length), up = notes.filter((q) => q.item.up).length * 2 >= notes.length, dir = up ? -1 : 1;
      const x0 = a.x - HEAD, x1 = z.x + HEAD, mid = (x0 + x1) / 2 + (beamed ? (up ? HEAD : -HEAD) / 2 : 0);
      const reach = notes.flatMap((q) => [q.item.piece.value > 1 ? dir * q.item.tip : 0, ...q.item.heads.map((h) => dir * h.y + 0.6)]);
      const edge = beamed ? dir * (a.item.tip + z.item.tip) / 2 + 0.3 : Math.max(2.3, ...reach) + 0.9;
      putText(ops, env, mid, dir * edge + (up ? 0 : 1.25) + (beamed ? 0 : up ? 0.6 : -0.6), String(t.n), { face: 'serifI', size: 1.9, at: 'middle' });
      if (beamed) return;
      const y = dir * edge, gap = 0.75;
      for (const [p, q] of [[x0, mid - gap], [mid + gap, x1]]) line(p, y, q, y, 0.12);
      for (const e of [x0, x1]) line(e, y, e, y - dir * 0.7, 0.12);
    }
  }
}
