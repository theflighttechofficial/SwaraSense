// Swara notation (Phase 17, FEATURES.md F17.3), the way Carnatic songs are printed: one cycle of the tala to a line (a
// long or a busy one on two), a column for every count with its clap, wave or finger over it, | after an anga and ||
// after the cycle, a comma for every unit a swara is held, a line over notes that go twice as fast, the words below.
// Everything is in letter sizes, with y = 0 on the baseline of the swaras, until a finished line is scaled. Pure.
import type { Anga } from '../../generate/rhythm';
import type { Music, SheetOptions, Syllable } from './music';
import { boxOf, poly, putText, textWidth, type Box, type Lettering, type Op } from './page';
import { Q, type Note } from './rhythm';
import { blockOf, chordName, gamakaSign, highest, lowest, putSwara, putWords, swaraOfKey, swaraWidth, type Block, type SwaraSign, type Words } from './rows';

/** Sizes of the other texts, next to the swaras. */
const WORD = 1.02, CHORD = 0.86, SECTION = 1.2, MARK = 0.62, NUMBER = 0.72;
/** Room for the number of the cycle, between counts, and around the line after an anga. */
const LEAD = 1.9, GAP = 0.3, BAR = 0.95;
/** Ink of signs for silence. */
const SILENT = 0.62;

/** One sign: a swara, or held or silent units. */
interface Slot { at: number; len: number; kind: 'note' | 'hold' | 'rest'; note?: Note; /** lines over it */ level: number; /** written as a semicolon */ two: boolean; need: number }
interface Count { at: number; len: number; mark: Anga | null; /** the line after it: 1 the end of an anga, 2 of the cycle */ bar: 0 | 1 | 2; slots: Slot[]; /** so many even notes in it, where the song has another number */ tuplet?: number }
interface Line { cycle: number; counts: Count[] }

const DIVISIONS = [1, 2, 4, 3, 8, 6, 5, 7, 16];
const power = (x: number): boolean => x === 1 || x === 2 || x === 4 || x === 8;

/** The cycles of the song: those of the tala where it fits the bars, one to a bar where it does not. */
function cyclesOf(m: Music): Omit<Count, 'slots'>[][] {
  const out: Omit<Count, 'slots'>[][] = [], { tala } = m;
  for (let b = 0; b < m.bars.length;) {
    const { meter } = m.bars[b], per = tala && meter.den === 4 && tala.beats % meter.num === 0 ? tala.beats / meter.num : 0;
    const same = (k: number): boolean => m.bars[b + k]?.meter.num === meter.num && m.bars[b + k]?.meter.den === meter.den;
    let n = 1;
    while (n < per && same(n)) n++;
    const unit = 4 * Q / meter.den, at = m.bars[b].at, groups = per ? tala!.groups : meter.groups.map((g) => g / unit), ends = new Set<number>(), total = groups.reduce((a, g) => { ends.add(a + g); return a + g; }, 0);
    out.push(Array.from({ length: n * meter.num }, (_, i) => ({ at: at + i * unit, len: unit, mark: per ? tala!.angas[i] : null, bar: i + 1 === total ? 2 : ends.has(i + 1) ? 1 : 0 })));
    b += n;
  }
  return out;
}

/** The division of a count that all starts and ends of notes in it fall on. */
function divisionOf(c: { at: number; len: number }, notes: readonly Note[]): number {
  const edges = notes.flatMap((n) => [n.s, n.e]).filter((x) => x > c.at && x < c.at + c.len).map((x) => x - c.at);
  return DIVISIONS.find((d) => edges.every((e) => e * d % c.len === 0)) ?? 16;
}

/** The signs of one count, when the song has `unit` of them to a count. */
function slotsOf(c: Omit<Count, 'slots'>, notes: readonly Note[], unit: number): Pick<Count, 'slots' | 'tuplet'> {
  const d = divisionOf(c, notes), finer = d % unit === 0 && power(d / unit), plain = unit % d === 0 || finer, slots: Slot[] = [];
  const sign = (at: number, len: number, level: number): Slot => {
    const note = notes.find((n) => n.s <= at && n.e > at);
    return { at, len, level, two: false, need: 0, kind: !note ? 'rest' : note.s === at ? 'note' : 'hold', ...(note ? { note } : {}) };
  };
  const parts = plain ? unit : d, each = c.len / parts;
  for (let u = 0; u < parts; u++) {
    const a = c.at + u * each, k = plain ? divisionOf({ at: a, len: each }, notes) : 1;
    for (let i = 0; i < k; i++) slots.push(sign(a + i * each / k, each / k, Math.ceil(Math.log2(k))));
    // two held units are one semicolon
    const [p, q] = slots.slice(-2);
    if (q && !q.level && !p.level && !p.two && q.len === p.len && p.kind === q.kind && p.kind !== 'note' && p.note === q.note && (u % 2 === 1) === (parts % 2 === 0) && plain) slots.splice(-2, 2, { ...p, len: p.len + q.len, two: true });
  }
  return { slots, ...(plain ? {} : { tuplet: d }) };
}

/** Widths for parts that need some space each and share the rest by their weight. */
function share(needs: readonly number[], weights: readonly number[], total: number): number[] {
  const need = needs.reduce((a, b) => a + b, 0);
  if (need >= total) return needs.map((n) => n * total / need);
  let lo = 0, hi = total / Math.min(...weights);
  for (let i = 0; i < 40; i++) { const k = (lo + hi) / 2; if (needs.reduce((a, n, j) => a + Math.max(n, k * weights[j]), 0) > total) hi = k; else lo = k; }
  return needs.map((n, j) => Math.max(n, lo * weights[j]));
}

/** Cuts a line in two at the end of the anga, or else the count, that is nearest to its middle. */
function halves(counts: Count[]): [Count[], Count[]] {
  const mid = counts.length / 2, cut = counts.map((_, i) => i).slice(1).sort((a, b) => Number(!counts[a - 1].bar) - Number(!counts[b - 1].bar) || Math.abs(a - mid) - Math.abs(b - mid))[0];
  return [counts.slice(0, cut), counts.slice(cut)];
}

/** Signs that the legend explains only when they are on a page. */
export type Used = Set<'fast' | 'hold' | 'hold2' | 'silence' | 'uneven' | 'clap' | 'wave' | 'finger'>;

/** The song as lines `width` points wide, with letters of `size` points. Notes in `used` which signs it took. */
export function swaraLines(m: Music, o: SheetOptions, env: Lettering, width: number, size: number, used: Used): Block[] {
  const W = width / size - LEAD, cycles = cyclesOf(m);
  // units to a count: three, five or seven when most counts are divided so, otherwise four when many need them, or two
  const own = cycles.flat().map((c) => divisionOf(c, notesIn(m, c))).filter((d) => d > 1), part = (n: number): number => own.filter((d) => d % n === 0).length / Math.max(1, own.length);
  const unit = [3, 5, 7].find((n) => part(n) > 0.6) ?? (part(4) > 0.12 ? 4 : 2);

  const signsOf = (s: Slot): SwaraSign[] => (s.kind === 'note' ? [...s.note!.keys].reverse().map((k) => swaraOfKey(m, k, o)) : []);
  const heads = new Map(o.sections ? m.sections.map((s) => [s.at, s.name]) : []);
  const chords = o.chords ? m.chords.map((c) => ({ at: c.at, name: chordName(m, c.ch) })).filter((c, i, a) => !i || c.name !== a[i - 1].name) : [];

  const lines: Line[] = [], silent: { line: number; cycles: number; at: number }[] = [];
  cycles.forEach((c, i) => {
    const end = c[c.length - 1].at + c[0].len, sounds = m.notes.some((n) => n.s < end && n.e > c[0].at), last = silent[silent.length - 1];
    if (!sounds) { if (last && last.line === lines.length && !heads.has(c[0].at)) last.cycles++; else silent.push({ line: lines.length, cycles: 1, at: c[0].at }); return; }
    lines.push({ cycle: i + 1, counts: c.map((x) => ({ ...x, ...slotsOf(x, notesIn(m, x), unit) })) });
  });
  for (const l of lines) needs(l.counts);
  for (const c of lines.flatMap((l) => l.counts)) { if (c.tuplet) used.add('uneven'); for (const s of c.slots) { if (s.level) used.add('fast'); if (s.kind === 'rest') used.add('silence'); else if (s.kind === 'hold') used.add(s.two ? 'hold2' : 'hold'); } }
  const wide = (counts: readonly Count[]): number => counts.reduce((a, c) => a + c.slots.reduce((b, s) => b + s.need, 0) + GAP + (c.bar ? BAR : 0), 0);
  // the whole song gets the same lines: a cycle on one, or on two, three, … when most would be too full
  const cut = (counts: Count[], n: number): Count[][] => { if (n < 2 || counts.length < 2) return [counts]; const [a, b] = halves(counts); return [...cut(a, n / 2), ...cut(b, n / 2)]; };
  let parts = 1;
  while (parts < 8 && lines.flatMap((l) => cut(l.counts, parts)).filter((c) => wide(c) > W).length > 0.1 * lines.length * parts) parts *= 2;
  const fit = (counts: Count[]): Count[][] => (wide(counts) <= W || counts.length < 2 ? [counts] : halves(counts).flatMap(fit));

  const out: Block[] = [];
  let open: Syllable | null = null;
  lines.concat({ cycle: 0, counts: [] }).forEach((l, i) => {
    for (const s of silent.filter((x) => x.line === i)) out.push(blockOf(silence(s), size));
    if (l.counts.length) for (const [k, counts] of cut(l.counts, parts).flatMap(fit).entries()) out.push(blockOf(draw(counts, k ? null : l.cycle, i === lines.length - 1 && counts[counts.length - 1] === l.counts[l.counts.length - 1]), size));
  });
  return out;

  /** The least width of every sign, so that swaras, words and chord names keep clear of each other. */
  function needs(counts: Count[]): void {
    const slots = counts.flatMap((c) => c.slots);
    for (const s of slots) { const w = signsOf(s).map((x) => swaraWidth(x, env)); s.need = w.length ? Math.max(...w) + (s.level ? 0.2 : 0.34) : s.two ? 0.62 : 0.5; }
    const clear = (marks: { slot: number; w: number }[]): void => marks.forEach(({ slot, w }, i) => {
      const to = marks[i + 1]?.slot ?? slots.length, short = w - slots.slice(slot, to).reduce((a, s) => a + s.need, 0);
      if (short > 0) for (let k = slot; k < to; k++) slots[k].need += short / (to - slot);
    });
    if (o.words) clear(slots.flatMap((s, i) => { const syl = s.kind === 'note' ? m.words.get(s.note!) : undefined; return syl ? [{ slot: i, w: textWidth(syl.text, 'serif', env) * WORD + (syl.more ? 0.62 : 0.4) }] : []; }));
    clear(slots.flatMap((s, i) => { const c = chords.find((x) => x.at >= s.at && x.at < s.at + s.len); return c ? [{ slot: i, w: textWidth(c.name, 'sansB', env) * CHORD + 0.5 }] : []; }));
  }

  /** Cycles in which the track is silent. */
  function silence(s: { cycles: number; at: number }): Op[] {
    const ops: Op[] = [], text = s.cycles === 1 ? 'one cycle without notes' : `${s.cycles} cycles without notes`, w = textWidth(text, 'serifI', env) * 0.9, mid = LEAD + W / 2, name = heads.get(s.at);
    for (const [a, z] of [[LEAD, mid - w / 2 - 0.8], [mid + w / 2 + 0.8, LEAD + W]]) ops.push({ k: 'line', x1: a, y1: -0.25, x2: z, y2: -0.25, w: 0.04, g: SILENT });
    putText(ops, env, mid, 0, text, { face: 'serifI', size: 0.9, at: 'middle', g: 0.35, role: 'rest' });
    if (name) putText(ops, env, 0, -1.3, name, { face: 'serifB', size: SECTION, role: 'section' });
    return ops;
  }

  function draw(counts: Count[], cycle: number | null, final: boolean): Op[] {
    const ops: Op[] = [], line = (x1: number, y1: number, x2: number, y2: number, w: number): number => ops.push({ k: 'line', x1, y1, x2, y2, w });
    const fixed = counts.reduce((a, c) => a + GAP + (c.bar ? BAR : 0), 0), columns = share(counts.map((c) => c.slots.reduce((a, s) => a + s.need, 0)), counts.map((c) => c.len), W - fixed);
    const at: { slot: Slot; x: number; w: number; count: number }[] = [], starts: number[] = [], rows = Math.max(1, ...counts.flatMap((c) => c.slots.map((s) => (s.kind === 'note' ? s.note!.keys.length : 1))));
    let x = LEAD;
    const foot = (rows - 1) * 1.35;
    counts.forEach((c, i) => {
      const widths = share(c.slots.map((s) => s.need), c.slots.map((s) => s.len), columns[i]);
      starts.push(x);
      c.slots.forEach((slot, k) => { at.push({ slot, x, w: widths[k], count: i }); x += widths[k]; });
      x += GAP;
      if (!c.bar) return;
      const mid = x + BAR / 2 - GAP - 0.1, edge = i === counts.length - 1 ? LEAD + W : mid + 0.06, top = -0.95, end = foot + 0.28;
      if (c.bar === 2 && final) { line(edge - 0.3, top, edge - 0.3, end, 0.06); ops.push({ k: 'fill', d: poly([edge - 0.15, top], [edge, top], [edge, end], [edge - 0.15, end]) }); }
      else { line(edge - 0.03, top, edge - 0.03, end, 0.06); if (c.bar === 2) line(edge - 0.25, top, edge - 0.25, end, 0.06); }
      x += BAR;
    });

    // swaras, and the units they are held or the track is silent
    for (const { slot, x: left } of at) {
      if (slot.kind === 'note') signsOf(slot).forEach((s, r) => putSwara(ops, env, left + swaraWidth(s, env) / 2, r * 1.35, s, 1));
      else putText(ops, env, left + 0.04, 0, slot.two ? ';' : ',', { face: 'serifB', size: 1.15, ...(slot.kind === 'rest' ? { g: SILENT } : {}), role: 'rest' });
    }
    // lines over faster notes, a bracket with a number over an uneven division
    counts.forEach((c, i) => {
      const mine = at.filter((q) => q.count === i), right = (q: (typeof at)[number]): number => q.x + (q.slot.kind === 'note' ? swaraWidth(signsOf(q.slot)[0], env) : 0.3);
      for (let l = 1; l <= 4; l++) for (let a = 0; a < mine.length; a++) {
        if (mine[a].slot.level < l) continue;
        let z = a;
        while (mine[z + 1]?.slot.level >= l) z++;
        const y = -1.08 - (l - 1) * 0.16;
        line(mine[a].x - 0.02, y, right(mine[z]) + 0.02, y, 0.06);
        a = z;
      }
      if (!c.tuplet) return;
      const a = mine[0].x, z = right(mine[mine.length - 1]), mid = (a + z) / 2, y = -1.22;
      putText(ops, env, mid, y + 0.2, String(c.tuplet), { face: 'serifI', size: 0.72, at: 'middle' });
      for (const [p, q, e] of [[a, mid - 0.32, a], [mid + 0.32, z, z]]) { line(p, y, q, y, 0.045); line(e, y, e, y + 0.16, 0.045); }
    });

    const boxes: Box[] = ops.map(boxOf);
    let was = ops.length;
    const grow = (): void => { boxes.push(...ops.slice(was).map(boxOf)); was = ops.length; }, top = (or: number): number => boxes.reduce((a, b) => Math.min(a, b[1]), or);
    if (o.gamakas) for (const { slot, x: left } of at) {
      const n = slot.note;
      if (slot.kind !== 'note' || !n!.sign) continue;
      const mid = left + swaraWidth(signsOf(slot)[0], env) / 2, before = m.notes[m.notes.indexOf(n!) - 1];
      ops.push({ k: 'sym', id: gamakaSign(n!.sign, before?.keys[0], n!.keys[0]), x: mid, y: highest(boxes, mid - 0.4, mid + 0.4, -0.9) - 0.3, s: 0.46 });
    }
    grow();
    const from = counts[0].at, to = counts[counts.length - 1].at + counts[0].len, xAt = (tick: number): number => { const q = at.filter((p) => p.slot.at <= tick).pop() ?? at[0]; return q.x + q.w * Math.max(0, tick - q.slot.at) / q.slot.len; };
    const named = chords.filter((c) => c.at >= from - 1 && c.at < to);
    if (named.length) { const y = top(-0.9) - 0.42; for (const c of named) putText(ops, env, xAt(c.at), y, c.name, { face: 'sansB', size: CHORD, role: 'chord' }); grow(); }
    if (counts.some((c) => c.mark)) {
      const y = top(-0.9) - 0.5;
      counts.forEach((c, i) => {
        const mid = starts[i] + 0.34;
        if (c.mark && c.mark !== '-') used.add(c.mark === 'clap' || c.mark === 'wave' ? c.mark : 'finger');
        if (c.mark?.startsWith('f')) putText(ops, env, mid, y + 0.25, c.mark[1], { face: 'sans', size: MARK + 0.1, at: 'middle', g: 0.35 });
        else ops.push({ k: 'sym', id: c.mark === 'clap' ? 'clap' : c.mark === 'wave' ? 'wave' : 'count', x: mid, y, s: c.mark === 'wave' ? 0.42 : 0.48, g: 0.35 });
      });
      grow();
    }
    const names = counts.flatMap((c, i) => { const name = heads.get(c.at), t = m.tempos.find((q) => q.at > 0 && q.at >= c.at && q.at < c.at + c.len); return name || t ? [{ x: i ? starts[i] : 0, name, tempo: t?.text ?? '' }] : []; });
    for (const n of names) {
      const y = top(-0.9) - 0.55, w = n.name ? textWidth(n.name, 'serifB', env) * SECTION + 0.6 : 0;
      if (n.name) putText(ops, env, n.x, y, n.name, { face: 'serifB', size: SECTION, role: 'section' });
      if (n.tempo) putText(ops, env, n.x + w, y, n.tempo, { face: 'serif', size: 1 });
    }
    if (cycle !== null) putText(ops, env, 0, 0, String(cycle), { face: 'sans', size: NUMBER, g: 0.35, role: 'bar' });

    if (o.words && m.words.size) {
      const words: Words[] = at.flatMap(({ slot, x: left }) => { const syl = slot.kind === 'note' ? m.words.get(slot.note!) : undefined; return syl ? [{ syl, x0: left, x1: left + textWidth(syl.text, 'serif', env) * WORD }] : []; });
      if (words.length || open) {
        const y = Math.max(foot + 0.4, ...words.map((q) => lowest(boxes.slice(0, was), q.x0, q.x1, foot) + 0.12)) + 0.95 * WORD;
        const heldTo = (start: number): number | null => { const q = at.find((p) => p.slot.note?.s === start); return q ? q.x + swaraWidth(swaraOfKey(m, q.slot.note!.keys[0], o), env) : null; };
        open = putWords(ops, words, y, WORD, { left: LEAD, right: LEAD + W - 0.5 }, heldTo, open, env);
      }
    }
    return ops;
  }
}

/** The notes that sound in a count (they are in time order and never overlap). */
function notesIn(m: Music, c: { at: number; len: number }): Note[] {
  const { notes } = m;
  let lo = 0, hi = notes.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (notes[mid].e <= c.at) lo = mid + 1; else hi = mid; }
  const out: Note[] = [];
  for (let i = lo; i < notes.length && notes[i].s < c.at + c.len; i++) out.push(notes[i]);
  return out;
}
