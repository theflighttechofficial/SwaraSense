// Melody, hook and counter-melody players (FEATURES.md F6.3). Pitch choice in layers: a chord tone on the strong
// counts, raga steps along the arohanam or avarohanam on the weak ones, a resting note (nyasa) at the end of each
// phrase. Every pitch is a raga note. Complexity: rhythm vocabulary, leap size and gamaka depth. Intensity:
// velocity, how many onsets play, and where in the register the line sits.
import { assignGamakas } from '../../generate/gamaka';
import type { Grammar } from '../../generate/grammar';
import type { Rng } from '../../generate/rng';
import { getRaga } from '../../theory/ragas';
import type { ContextSection, MusicalContext, Range } from '../context';
import { tihaiPlan } from '../groove';
import type { PartNote, PlayerParams, TrackPart } from '../part';
import { voiceOf, type StyleVoice } from '../personal';
import { clamp01, clip, drawOf, effOf, EPS, grammarFor, grid, monophonic, pc, phraseBeats, spansOf, strengthAt, tonesOf, velOf, type Span } from './common';
import { slowPhrase, type SlowHint } from './slow';

export const MELODY_STYLES = [
  { id: 'film', label: 'Film song (sung phrases)' },
  { id: 'lyrical', label: 'Lyrical (long notes)' },
  { id: 'folk', label: 'Folk (short repeated cells)' },
  { id: 'fast', label: 'Fast swara runs' },
  { id: 'call', label: 'Calls in the interludes (answered by a counter-melody)' },
  { id: 'kriti', label: 'Kriti (sangatis, kalpanaswaram and tihai)' },
  { id: 'melisma', label: 'Melisma (held notes and runs)' },
] as const;

export const HOOK_STYLES = [
  { id: 'loop4', label: 'Four-note loop' },
  { id: 'chant', label: 'Chant (one or two notes)' },
  { id: 'call-response', label: 'Call and response' },
  { id: 'aaa-resolve', label: 'Three times, then resolve' },
  { id: 'motif', label: 'Theme motif (3-5 long notes, high)' },
] as const;

export const COUNTER_STYLES = [
  { id: 'answer', label: 'Answers in the gaps' },
  { id: 'line', label: 'Long-note line under the tune' },
  { id: 'response', label: 'Answers the calls in the interludes' },
] as const;

/** Finds the span (chord and section) at a time; spans are sorted and cover the song. */
function spanFinder(spans: Span[]): (t: number) => Span {
  let i = 0;
  return (t: number) => {
    if (t < spans[i].t - EPS) i = 0;
    while (i + 1 < spans.length && spans[i + 1].t <= t + EPS) i++;
    return spans[i];
  };
}

/** The pitch with one of `pcs` inside `range` nearest to `near`. */
export function nearestOf(pcs: number[], range: Range, near: number): number {
  let best: number | null = null;
  for (let p = Math.ceil(range.lo); p <= range.hi; p++) {
    if (!pcs.includes(pc(p))) continue;
    if (best === null || Math.abs(p - near) < Math.abs(best - near)) best = p;
  }
  return best ?? Math.max(range.lo, Math.min(range.hi, near));
}

/** One raga step from `p` toward `target` (or away from the edge of the range), staying inside the range. */
export function stepToward(g: Grammar, p: number, target: number, range: Range, wiggle: number): number {
  let q: number;
  if (target > p) q = g.up(p);
  else if (target < p) q = g.down(p);
  else q = wiggle < 0.5 ? g.up(p) : g.down(p);
  if (q > range.hi) q = g.down(p);
  if (q < range.lo) q = g.up(p);
  return q >= range.lo && q <= range.hi && g.isNote(q) ? q : p;
}

const STYLE_SUB: Record<string, number> = { lyrical: 1, film: 2, folk: 2, fast: 4 };

/**
 * Writes one phrase from t0 to t1 in a section: onsets, then pitches. Returns the notes and the last pitch. `mine` is
 * the user's own style (Phase 13): it may choose a beat's rhythm or a step instead of the rules here, never the phrase's
 * last note, and on strong counts only among the chord's tones. From composer version 5 on a slow phrase is written by
 * slow.ts, and `how` is for that.
 */
export function phrase(ctx: MusicalContext, params: PlayerParams, at: (t: number) => Span, g: Grammar, t0: number, t1: number, start: number, range: Range, rr: Rng, pr: Rng, style: string, mine: StyleVoice | null = null, how?: SlowHint): { notes: PartNote[]; last: number } {
  if (style === 'lyrical' && (params.version ?? 3) >= 5) return slowPhrase(ctx, params, at, g, t0, t1, start, range, rr, pr, mine, how);
  const draw = drawOf(params);
  const cx = clamp01(params.complexity);
  const nadai = ctx.tala.nadai;
  let sub = STYLE_SUB[style] ?? 2;
  if (cx > 0.6 && sub < 4) sub *= 2;
  if (nadai !== 4) sub = style === 'lyrical' ? 1 : nadai;
  // a singer breathes between two phrases: half a beat from version 5 on, before that only a quarter
  const v5 = (params.version ?? 3) >= 5, breath = Math.min(1, (t1 - t0) / (v5 ? 2 : 4)), pause = v5 ? Math.min(0.5, breath) : breath * 0.25;
  let onsets: { t: number; st: number }[] = [];
  for (const t of grid(t0, t1 - breath, sub)) {
    const u = draw(rr);
    const st = strengthAt(ctx, t);
    const sec = at(t).section;
    const e = effOf(params, sec);
    const first = Math.abs(t - t0) < EPS;
    const pIn = clamp01(e * (0.6 + 0.6 * sec.density) + st * 0.8 - (style === 'lyrical' ? 0.55 : style === 'fast' ? 0.1 : 0.3));
    if (first || u < pIn) onsets.push({ t, st });
  }
  if (mine) onsets = mine.onsets(onsets.map((o) => o.t), t0, t1 - breath).map((t) => ({ t, st: strengthAt(ctx, t) }));
  const raga = getRaga(ctx.raga);
  const maxLeap = 5 + Math.round(7 * cx);
  const notes: PartNote[] = [];
  let cur = start;
  onsets.forEach((o, i) => {
    const sp = at(o.t);
    const e = effOf(params, sp.section);
    const chordPcs = tonesOf(sp.chord).filter((x) => raga.notes.includes(x));
    const last = i === onsets.length - 1;
    let p: number;
    if (last) {
      // end the phrase on a resting note of the raga that fits the chord, else on a chord tone
      const rest = raga.nyasa.filter((x) => chordPcs.includes(x));
      p = nearestOf(rest.length ? rest : chordPcs.length ? chordPcs : [0], range, cur);
    } else if (o.st >= 0.55 && chordPcs.length) {
      // now and then a leap (bigger with complexity), else the nearest chord tone
      const leap = draw(pr) < 0.15 + 0.25 * cx;
      const want = leap ? cur + (draw(pr) < 0.5 ? -1 : 1) * Math.round(3 + (maxLeap - 3) * draw(pr)) : cur;
      p = nearestOf(chordPcs, range, Math.max(range.lo, Math.min(range.hi, want)));
    } else {
      // weak count: one raga step toward the next strong count's chord
      const nxt = onsets.slice(i + 1).find((x) => x.st >= 0.55);
      const tgt = nxt ? nearestOf(tonesOf(at(nxt.t).chord).filter((x) => raga.notes.includes(x)), range, cur) : cur;
      p = stepToward(g, cur, tgt, range, draw(pr));
    }
    if (mine && !last) p = mine.next(notes.map((n) => n.p), range, g, o.st >= 0.55 && chordPcs.length ? (x) => chordPcs.includes(pc(x)) : undefined) ?? p;
    const end = last ? t1 - pause : onsets[i + 1].t;
    notes.push({ t: o.t, d: Math.max(0.1, (end - o.t) * (last ? 1 : 0.95)), p, v: velOf(e, o.st, 0.42, 0.4, 0.1) });
    cur = p;
  });
  return { notes, last: cur };
}

/** Fits the strong-count notes of a reused phrase to the chords at its new place (other notes stay). */
function refit(ctx: MusicalContext, at: (t: number) => Span, notes: PartNote[], range: Range): PartNote[] {
  const raga = getRaga(ctx.raga).notes;
  return notes.map((n) => {
    if (strengthAt(ctx, n.t) < 0.55) return n;
    const pcs = tonesOf(at(n.t).chord).filter((x) => raga.includes(x));
    return pcs.length && !pcs.includes(pc(n.p)) ? { ...n, p: nearestOf(pcs, range, n.p) } : n;
  });
}

const phraseLen = phraseBeats;

/** The lead register of a section, the line sitting higher as the section gets bigger. */
function leadRange(sec: ContextSection): Range {
  return sec.register.lead;
}

export function composeMelody(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  if (params.style === 'call') return composeCall(ctx, params, rng);
  if (params.style === 'kriti') return composeKriti(ctx, params, rng);
  if (params.style === 'melisma') return composeMelisma(ctx, params, rng);
  const style = MELODY_STYLES.some((s) => s.id === params.style) ? params.style : 'film', slow = style === 'lyrical' && (params.version ?? 3) >= 5;
  const g = grammarFor(ctx.raga);
  const rr = rng.fork(1), pr = rng.fork(2), gr = rng.fork(3);
  const mine = voiceOf(params.prior, ctx, () => rng.fork(4));
  const spans = spansOf(ctx, params);
  const at = spanFinder(spans);
  const cx = clamp01(params.complexity);
  const L = phraseLen(ctx);
  const out: PartNote[] = [];
  // the first time a kind of section is written, its phrases are kept, and later sections of that kind reuse them
  const byKind = new Map<string, { t0: number; notes: PartNote[] }[]>();
  let cur = 0;
  for (const sec of ctx.sections) {
    const range = leadRange(sec);
    const e = effOf(params, sec);
    cur = Math.max(range.lo, Math.min(range.hi, Math.round(range.lo + (range.hi - range.lo) * (0.3 + 0.35 * e))));
    const kept = byKind.get(sec.kind);
    const made: { t0: number; notes: PartNote[] }[] = [];
    // structure inside a section: low complexity repeats more (A A A' A), high complexity less (A B A' C)
    // a slow tune asks and answers: every second phrase closes what the one before it left open
    const plan = slow ? (cx < 0.5 ? ['A', 'B', 'A', "B'"] : ['A', 'B', "A'", 'C']) : cx < 0.4 ? ['A', 'A', "A'", 'A'] : cx < 0.75 ? ['A', "A'", 'B', "A'"] : ['A', 'B', "A'", 'C'];
    const bank = new Map<string, PartNote[]>();
    let k = 0;
    for (let t0 = sec.start; t0 < sec.end - EPS; t0 += L, k++) {
      const t1 = Math.min(sec.end, t0 + L);
      const reuse = kept?.[k], how: SlowHint = { end: k % 2 ? 'closed' : 'open', like: bank.get('A')?.map((n) => n.t) };
      let notes: PartNote[];
      if (reuse && Math.abs(t1 - t0 - L) < EPS) {
        notes = refit(ctx, at, reuse.notes.map((n) => ({ ...n, t: n.t - reuse.t0 + t0, g: undefined })), range);
      } else {
        const tag = plan[k % plan.length];
        const base = bank.get(tag[0]);
        if (base && Math.abs(t1 - t0 - L) < EPS) {
          notes = base.map((n) => ({ ...n, t: n.t + t0, g: undefined }));
          if (tag.endsWith("'")) {
            // variation: a new ending from the third-last note on
            const cut = slow ? Math.ceil(notes.length / 2) : Math.max(1, notes.length - 3);
            const from = notes[cut]?.t ?? t1;
            const tail = phrase(ctx, params, at, g, from, t1, notes[cut - 1]?.p ?? cur, range, rr, pr, style, mine, { end: how.end, on: true }).notes;
            notes = [...notes.slice(0, cut), ...tail];
          }
          notes = refit(ctx, at, notes, range);
        } else {
          notes = phrase(ctx, params, at, g, t0, t1, cur, range, rr, pr, style, mine, how).notes;
          if (Math.abs(t1 - t0 - L) < EPS) bank.set(tag[0], notes.map((n) => ({ ...n, t: n.t - t0 })));
        }
      }
      made.push({ t0, notes });
      out.push(...notes);
      if (notes.length) cur = notes[notes.length - 1].p;
    }
    if (!kept) byKind.set(sec.kind, made);
  }
  const line = monophonic(clip(out, ctx.length)).map((n) => { const m = { ...n }; delete m.g; return m; });
  assignGamakas(line, g, style === 'fast' ? 0.15 : 0.2 + 0.5 * cx, 'film', ctx.tempo.bpm, gr);
  return { composer: 'melody', style, notes: line, hits: [], fills: [] };
}

// ---------------------------------------------------------------------------------------------------------------
// Hook

const HOOK_KINDS = new Set(['pallavi', 'drop', 'rap']);

/** Motif rhythms of the hook: [start, length] in beats inside a 4-beat cell. */
const HOOK_RHYTHMS: readonly (readonly [number, number])[][] = [
  [[0, 0.5], [0.5, 0.5], [1, 1], [2, 0.5], [2.5, 1]],
  [[0, 1], [1, 0.5], [1.5, 0.5], [2, 1.5]],
  [[0, 0.75], [0.75, 0.75], [1.5, 0.5], [2, 1.5]],
  [[0.5, 0.5], [1, 0.5], [1.5, 1], [2.5, 1]],
  [[0, 1.5], [1.5, 0.5], [2, 0.5], [2.5, 1]],
];
const CHANT_RHYTHMS: readonly (readonly [number, number])[][] = [
  [[0, 0.5], [0.5, 0.5], [1, 2]],
  [[0, 1], [1.5, 0.5], [2, 1.5]],
  [[0, 1], [1, 1], [2, 1.5]],
];

export function composeHook(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  if (params.style === 'motif') return composeMotif(ctx, params, rng);
  const style = HOOK_STYLES.some((s) => s.id === params.style) ? params.style : 'loop4';
  const draw = drawOf(params);
  const g = grammarFor(ctx.raga);
  const raga = getRaga(ctx.raga);
  const mr = rng.fork(1), rr = rng.fork(2), gr = rng.fork(3);
  const mine = voiceOf(params.prior, ctx, () => rng.fork(4));
  const spans = spansOf(ctx, params);
  const at = spanFinder(spans);
  const cx = clamp01(params.complexity);
  const M = ctx.tala.beats >= 8 ? 4 : ctx.tala.beats;
  const secs = ctx.sections.some((s) => HOOK_KINDS.has(s.kind)) ? ctx.sections.filter((s) => HOOK_KINDS.has(s.kind)) : ctx.sections.filter((s) => s.kind !== 'alapana');
  const top = secs[0]?.register.lead ?? { lo: -5, hi: 15 };
  const hookRange: Range = { lo: Math.round((top.lo + top.hi) / 2) - 2, hi: top.hi };
  // the motif: rhythm cells inside M beats, pitches from raga steps around a home note in the upper register
  const unit = ctx.tala.nadai === 4 ? 0.5 : 1 / ctx.tala.nadai;
  // one of several motif rhythms (Simple, whose draws are all 0.5, gets the middle one of each list)
  const pool = style === 'chant' ? CHANT_RHYTHMS : HOOK_RHYTHMS;
  const cells = pool[Math.min(pool.length - 1, Math.floor(draw(mr) * pool.length))];
  const nCells = cells.length + (style !== 'chant' && cx > 0.6 ? 1 : 0);
  const rhythm: [number, number][] = [];
  for (let i = 0; i < nCells; i++) {
    const c = cells[i % cells.length];
    const t = Math.round((c[0] + (i >= cells.length ? M / 2 : 0)) / unit) * unit;
    if (t < M - unit) rhythm.push([t, Math.max(unit, Math.min(c[1], M - t - unit))]);
  }
  // the home note: one of the raga's resting notes, near the middle of the hook's range
  const homes = [...new Set([0, ...raga.nyasa])].sort((a, b) => a - b);
  const home = nearestOfSet([homes[Math.min(homes.length - 1, Math.floor(draw(mr) * homes.length))]], hookRange, Math.round((hookRange.lo + hookRange.hi) / 2));
  const pitches: number[] = [];
  let p = home;
  for (let i = 0; i < rhythm.length; i++) {
    if (style === 'chant') p = i === 1 ? stepToward(g, home, home + 3, hookRange, draw(mr)) : home;
    else if (i > 0) p = stepToward(g, p, draw(mr) < 0.5 ? hookRange.hi : hookRange.lo, hookRange, draw(mr));
    pitches.push(p);
  }
  if (mine && style !== 'chant') personalMotif(mine, g, hookRange, M, unit, rhythm, pitches);
  const out: PartNote[] = [];
  for (const sec of secs) {
    const e = effOf(params, sec);
    let rep = 0;
    const span = style === 'call-response' ? 2 * M : M;
    for (let t0 = sec.start; t0 + span <= sec.end + EPS; t0 += span, rep++) {
      const u = draw(rr);
      // at low intensity the hook rests every other time; the first statement always plays
      if (rep > 0 && rep % 2 === 1 && u >= clamp01(0.3 + e)) continue;
      const resolve = style === 'aaa-resolve' && rep % 4 === 3;
      rhythm.forEach(([dt, d], i) => {
        let q = pitches[i];
        if (resolve && i === rhythm.length - 1) q = nearestOfSet([0], hookRange, q);
        out.push({ t: t0 + dt, d, p: q, v: velOf(e, strengthAt(ctx, t0 + dt), 0.45, 0.4) });
      });
      if (style === 'call-response') {
        // the answer: the motif again a step lower, ending on Sa
        rhythm.forEach(([dt, d], i) => {
          const q = i === rhythm.length - 1 ? nearestOfSet([0], hookRange, pitches[i]) : stepToward(g, pitches[i], hookRange.lo, hookRange, 0.5);
          out.push({ t: t0 + M + dt, d, p: q, v: velOf(e, strengthAt(ctx, t0 + M + dt), 0.4, 0.4) });
        });
      }
    }
  }
  const line = monophonic(clip(refit(ctx, at, out, hookRange), ctx.length));
  assignGamakas(line, g, 0.15 + 0.3 * cx, 'film', ctx.tempo.bpm, gr);
  return { composer: 'hook', style, notes: line, hits: [], fills: [] };
}

/** The hook's motif re-shaped by the user's own rhythm cells and steps (Phase 13), in place. */
function personalMotif(mine: StyleVoice, g: Grammar, range: Range, M: number, unit: number, rhythm: [number, number][], pitches: number[]): void {
  const base = new Map(rhythm.map(([t], i) => [t, pitches[i]]));
  const ts = mine.onsets(rhythm.map(([t]) => t), 0, M).filter((t) => t < M - unit + EPS);
  if (ts.length < 2) return;
  const line: number[] = [];
  ts.forEach((t, i) => {
    // a start the motif had keeps its pitch, a new one takes the pitch before it, unless the user's steps decide
    const own = base.get(t) ?? line[i - 1] ?? pitches[0];
    line.push(mine.next(line, range, g) ?? own);
  });
  const next = ts.map((t, i): [number, number] => {
    const end = ts[i + 1] ?? M - unit;
    const old = rhythm.find(([x]) => Math.abs(x - t) < EPS);
    return [t, Math.max(unit / 2, Math.min(old ? old[1] : 1, end - t))];
  });
  rhythm.splice(0, rhythm.length, ...next);
  pitches.splice(0, pitches.length, ...line);
}

function nearestOfSet(pcs: number[], range: Range, near: number): number {
  return nearestOf(pcs, range, near);
}

// ---------------------------------------------------------------------------------------------------------------
// Counter-melody

/**
 * Where a second voice can answer a tune that never rests (composer version 4). A sung tune holds the last note of a
 * phrase until the next one begins, so its room is in the tails of its held notes (2 beats or more), once the note has
 * sounded for a beat; one tail a line, and every second line always gets its answer. A dance tune holds nothing: there
 * the answer goes into the two quietest beats at the end of every second line. Lines with a real gap have one already.
 */
function roomUnder(ctx: MusicalContext, guide: readonly { t: number; d: number }[], gaps: readonly [number, number][], cx: number, rng: Rng): [number, number][] {
  const out: [number, number][] = [];
  const tails: [number, number][] = [];
  guide.forEach((n, i) => {
    const end = Math.min(n.t + n.d, guide[i + 1]?.t ?? Infinity), from = n.t + Math.max(1, 0.4 * n.d);
    if (n.d >= 2 - EPS && end - from >= 1 - EPS) tails.push([from, end]);
  });
  const L = ctx.tala.beats * Math.ceil(7 / ctx.tala.beats);
  const inside = (a: number, b: number) => ([x]: readonly [number, number]) => x >= a - EPS && x < b - EPS;
  for (const sec of ctx.sections) {
    for (let t = sec.start; t < sec.end - EPS; t += 2 * L) {
      const lines = [t, t + L].filter((a) => a + L <= sec.end + EPS);
      let any = false;
      lines.forEach((a, k) => {
        const u = rng.next();
        if (gaps.some(inside(a, a + L))) { any = true; return; }
        const here = tails.filter(inside(a, a + L));
        if (!here.length) return;
        any = true;
        if (k === lines.length - 1 || u < 0.3 + 0.5 * cx) out.push(here.reduce((x, y) => (y[1] - y[0] > x[1] - x[0] + EPS ? y : x)));
      });
      const last = lines[lines.length - 1];
      if (any || last === undefined || !guide.some((n) => n.t >= last - EPS && n.t < last + L - EPS)) continue;
      let best = last + L - 2, fewest = Infinity;
      for (let b = last + Math.floor(L / 2); b + 2 <= last + L + EPS; b++) {
        const n = guide.filter((x) => x.t >= b - EPS && x.t < b + 2 - EPS).length;
        if (n <= fewest) { fewest = n; best = b; }
      }
      out.push([best, best + 2]);
    }
  }
  return out;
}

export function composeCounter(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  if (params.style === 'response') return composeResponse(ctx, params, rng);
  const style = COUNTER_STYLES.some((s) => s.id === params.style) ? params.style : 'answer';
  const draw = drawOf(params);
  const g = grammarFor(ctx.raga);
  const raga = getRaga(ctx.raga).notes;
  const rr = rng.fork(1), pr = rng.fork(2), gr = rng.fork(3);
  const mine = voiceOf(params.prior, ctx, () => rng.fork(4));
  const spans = spansOf(ctx, params);
  const at = spanFinder(spans);
  const cx = clamp01(params.complexity);
  const out: PartNote[] = [];
  if (style === 'line') {
    // one long note per chord (two at high complexity), moving to the nearest chord tone, avoiding the root
    let cur: number | null = null;
    for (const s of spans) {
      const e = effOf(params, s.section);
      const range = s.section.register.counter;
      const pcs = tonesOf(s.chord).filter((x) => raga.includes(x));
      const pref = pcs.length > 1 ? pcs.slice(1) : pcs;
      const parts = cx > 0.6 && s.d >= 2 ? 2 : 1;
      for (let k = 0; k < parts; k++) {
        const t = s.t + (k * s.d) / parts;
        const u = draw(rr);
        if (k > 0 && u >= clamp01(e)) continue;
        const near: number = cur ?? Math.round((range.lo + range.hi) / 2);
        const p = k === 0 ? nearestOf(pref.length ? pref : [0], range, near) : stepToward(g, near, near + (draw(pr) < 0.5 ? 2 : -2), range, draw(pr));
        out.push({ t, d: s.d / parts, p, v: velOf(e, 0.75, 0.3, 0.4) });
        cur = p;
      }
    }
  } else {
    // answers: short phrases in the gaps of the tune (or in the second half of each bar when there is no tune)
    const guide = [...(ctx.melodyGuide ?? [])].sort((a, b) => a.t - b.t);
    const gaps: [number, number][] = [], v4 = (params.version ?? 3) >= 4;
    if (guide.length) {
      let end = 0;
      for (const n of guide) { if (n.t - end >= 1 - EPS) gaps.push([end, n.t]); end = Math.max(end, n.t + n.d); }
      if (ctx.length - end >= 1) gaps.push([end, ctx.length]);
      if (v4) { gaps.push(...roomUnder(ctx, guide, gaps, cx, rng.fork(5))); gaps.sort((x, y) => x[0] - y[0]); }
    } else {
      const bar = ctx.tala.beats >= 8 ? 4 : ctx.tala.beats;
      for (let t = 0; t + bar <= ctx.length + EPS; t += bar) gaps.push([t + bar / 2, t + bar]);
    }
    const sub = ctx.tala.nadai === 4 ? (cx > 0.6 ? 4 : 2) : ctx.tala.nadai;
    let cur: number | null = null;
    for (const [a, b] of gaps) {
      const from = a + 0.25, to = Math.min(b - 0.25, from + 4);
      if (to - from < 0.5) continue;
      const sp = at(from);
      if (sp.section.kind === 'alapana') continue;
      const e = effOf(params, sp.section);
      const range = sp.section.register.counter;
      // a section in another register: carry on from the same note in that octave (version 3 walked there)
      if (v4 && cur !== null) { while (cur > range.hi) cur -= 12; while (cur < range.lo) cur += 12; }
      const target = nearestOf(tonesOf(at(to - EPS).chord).filter((x) => raga.includes(x)), range, cur ?? Math.round((range.lo + range.hi) / 2));
      let p: number = cur === null ? target : stepToward(g, cur, target + (draw(pr) < 0.5 ? 3 : -3), range, draw(pr));
      const ts = grid(from, to, sub);
      const picked = ts.filter((t, i) => i === 0 || draw(rr) < clamp01(e * 1.2 + strengthAt(ctx, t) * 0.6 - 0.2));
      const answer: number[] = [];
      picked.forEach((t, i) => {
        if (i > 0) p = i === picked.length - 1 ? target : stepToward(g, p, target, range, draw(pr));
        if (mine && i > 0 && i < picked.length - 1) p = mine.next(answer, range, g) ?? p;
        answer.push(p);
        const end = picked[i + 1] ?? to;
        out.push({ t, d: Math.max(0.1, (end - t) * 0.92), p, v: velOf(e, strengthAt(ctx, t), 0.32, 0.4) });
      });
      cur = p;
    }
  }
  const line = monophonic(clip(out, ctx.length));
  assignGamakas(line, g, 0.15 + 0.35 * cx, 'film', ctx.tempo.bpm, gr);
  return { composer: 'counter', style, notes: line, hits: [], fills: [] };
}

// ---------------------------------------------------------------------------------------------------------------
// Phase 7b styles (FEATURES.md F7.2): call and response interludes, the kriti form with sangatis and a
// kalpanaswaram ending in a tihai, melisma, and a hero theme motif. New styles only: the styles above are unchanged.

/** Pitch classes of Sa and the resting notes that `range` holds (else any raga note in it): safe ending notes. */
function homesIn(raga: { notes: number[]; nyasa: number[] }, range: Range): number[] {
  const has = (pcv: number) => { for (let q = Math.ceil(range.lo); q <= range.hi; q++) if (pc(q) === pcv) return true; return false; };
  const all = [...new Set([0, ...raga.nyasa])].sort((a, b) => a - b);
  return all.some(has) ? all.filter(has) : raga.notes.filter(has);
}

/** Interludes trade calls and answers in blocks of this many beats: the call in the first half, the answer after. */
export const exchangeBlock = (ctx: MusicalContext) => 2 * (ctx.tala.beats >= 8 ? 4 : ctx.tala.beats);
const inFirstHalf = (ctx: MusicalContext, sec: ContextSection, t: number) => {
  const B = exchangeBlock(ctx);
  return ((t - sec.start) % B + B) % B < B / 2 - EPS;
};

/** A film melody that, in interludes, plays only the call (the first half of each block) and leaves room. */
function composeCall(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const base = composeMelody(ctx, { ...params, style: 'film' }, rng);
  const B = exchangeBlock(ctx);
  const notes = base.notes.filter((n) => {
    const sec = ctx.sections.find((x) => n.t >= x.start - EPS && n.t < x.end - EPS);
    return !sec || sec.kind !== 'interlude' || inFirstHalf(ctx, sec, n.t);
  }).map((n) => {
    const sec = ctx.sections.find((x) => n.t >= x.start - EPS && n.t < x.end - EPS);
    if (!sec || sec.kind !== 'interlude') return n;
    const half = sec.start + Math.floor((n.t - sec.start) / B + EPS) * B + B / 2;
    return n.t + n.d > half ? { ...n, d: Math.max(0.1, half - n.t) } : n;
  });
  return { ...base, style: 'call', notes };
}

/**
 * The answer to each interlude call: the call's rhythm a block-half later, a raga step lower, ending on a resting
 * note. Outside interludes it answers in the gaps of the tune (the 'answer' style).
 */
function composeResponse(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const g = grammarFor(ctx.raga);
  const raga = getRaga(ctx.raga);
  const base = composeCounter(ctx, { ...params, style: 'answer' }, rng.fork(11));
  const inter = ctx.sections.filter((x) => x.kind === 'interlude');
  const inInter = (t: number) => inter.some((x) => t >= x.start - EPS && t < x.end - EPS);
  // the calls: the melody guide, or (without one) the melody the 'call' style would write
  const calls = ctx.melodyGuide?.length ? ctx.melodyGuide : composeCall(ctx, { ...params, style: 'call' }, rng.fork(12)).notes;
  const B = exchangeBlock(ctx);
  const out: PartNote[] = base.notes.filter((n) => !inInter(n.t));
  for (const sec of inter) {
    const range = sec.register.counter;
    const e = effOf(params, sec);
    for (let b0 = sec.start; b0 + B <= sec.end + EPS; b0 += B) {
      const call = calls.filter((n) => n.t >= b0 - EPS && n.t < b0 + B / 2 - EPS).sort((a, c) => a.t - c.t);
      if (!call.length) continue;
      call.forEach((n, i) => {
        const last = i === call.length - 1;
        let p = g.down(n.p);
        while (p > range.hi) p -= 12;
        while (p < range.lo) p += 12;
        if (last) p = nearestOf(homesIn(raga, range), range, p);
        const t = n.t + B / 2;
        const end = last ? b0 + B - 0.25 : call[i + 1].t + B / 2;
        out.push({ t, d: Math.max(0.1, Math.min(n.d, end - t)), p, v: velOf(e, strengthAt(ctx, t), 0.34, 0.4) });
      });
    }
  }
  const line = monophonic(clip(out, ctx.length)).map((n) => { const m = { ...n }; delete m.g; return m; });
  assignGamakas(line, g, 0.15 + 0.35 * clamp01(params.complexity), 'film', ctx.tempo.bpm, rng.fork(13));
  return { composer: 'counter', style: 'response', notes: line, hits: [], fills: [] };
}

/** Ornaments for sangati r (r = 1, 2, ...): each later sangati adds one more (a repeated note, then turns). */
function sangati(g: Grammar, line: PartNote[], r: number, range: Range): PartNote[] {
  const out = line.map((n) => ({ ...n }));
  // the longest notes are ornamented first, in time order among equals
  const order = out.map((n, i) => ({ n, i })).filter(({ n }) => n.d >= 0.5 - EPS).sort((a, b) => b.n.d - a.n.d || a.i - b.i).slice(0, r).map((x) => x.i).sort((a, b) => b - a);
  for (const [k, i] of order.entries()) {
    const n = out[i];
    const half = n.d / 2;
    const up = g.up(n.p);
    // even ornaments: a janta (the note struck twice); odd ones: a turn from the note above
    const first: PartNote = k % 2 === 0 ? { ...n, d: half * 0.95 } : { ...n, d: half * 0.95, p: up <= range.hi ? up : n.p };
    const second: PartNote = { ...n, t: n.t + half, d: half };
    out.splice(i, 1, first, second);
  }
  return out;
}

/**
 * Kriti: an alapana-like slow line, then each section's first line and its sangatis (each repeat adds an
 * ornament), a kalpanaswaram of fast swara runs that ends in a tihai landing on the next sama, and a final Sa held
 * from that sama.
 */
function composeKriti(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const g = grammarFor(ctx.raga);
  const raga = getRaga(ctx.raga);
  const rr = rng.fork(1), pr = rng.fork(2), gr = rng.fork(3);
  const mine = voiceOf(params.prior, ctx, () => rng.fork(4));
  const at = spanFinder(spansOf(ctx, params));
  const L = phraseLen(ctx);
  const out: PartNote[] = [];
  const tihaiNotes: PartNote[] = [];
  let cur = 0;
  ctx.sections.forEach((sec, si) => {
    const range = sec.register.lead;
    const e = effOf(params, sec);
    if (sec.kind === 'tihai' && si === ctx.sections.length - 1) {
      // the landing: Sa from the sama to the end
      out.push({ t: sec.start, d: sec.end - sec.start, p: nearestOf([0], range, cur), v: velOf(e, 1, 0.5, 0.4) });
      return;
    }
    const style = sec.kind === 'alapana' ? 'lyrical' : sec.kind === 'kalpanaswaram' ? 'fast' : 'film';
    let base: PartNote[] | null = null;
    let r = 0;
    const next = ctx.sections[si + 1];
    // the kalpanaswaram's last cycle becomes a tihai landing on the next section's sama
    const tihai = sec.kind === 'kalpanaswaram' && next ? tihaiPlan(ctx, sec.end, ctx.tala.beats) : null;
    const stop = tihai ? tihai.phrases[0][0] : sec.end;
    for (let t0 = sec.start; t0 < stop - EPS; t0 += L) {
      const t1 = Math.min(stop, t0 + L);
      let notes: PartNote[];
      if (style === 'film' && base && Math.abs(t1 - t0 - L) < EPS) {
        r++;
        notes = sangati(g, base.map((n) => ({ ...n, t: n.t + t0 })), r, range);
      } else {
        notes = phrase(ctx, params, at, g, t0, t1, cur, range, rr, pr, style, mine).notes;
        if (style === 'film' && Math.abs(t1 - t0 - L) < EPS) base = notes.map((n) => ({ ...n, t: n.t - t0 }));
      }
      out.push(...notes);
      if (notes.length) cur = notes[notes.length - 1].p;
    }
    if (tihai) {
      // one phrase, three times: a walk down the avarohanam to Sa; the landing is the next section's Sa
      const n = tihai.p;
      const top = nearestOf([0], range, cur) + 12 <= range.hi ? nearestOf([0], range, cur) + 12 : nearestOf([0], range, cur);
      const pitches: number[] = [];
      let p = top;
      for (let j = 0; j < n; j++) { pitches.push(p); const d = g.down(p); if (d >= range.lo) p = d; }
      const step = 1 / tihai.nadai;
      tihai.phrases.forEach((ph, k) => ph.forEach((t, j) => {
        if (k === 2 && j === ph.length - 1) return; // the sama itself belongs to the next section
        tihaiNotes.push({ t, d: step * 0.9, p: pitches[j], v: velOf(e, strengthAt(ctx, t), 0.45, 0.4) });
      }));
    }
  });
  const line = monophonic(clip(out, ctx.length)).map((n) => { const m = { ...n }; delete m.g; return m; });
  assignGamakas(line, g, 0.3 + 0.5 * clamp01(params.complexity), 'carnatic', ctx.tempo.bpm, gr);
  // tihai notes go in after the gamakas, plain, so the three phrases stay identical
  const all = [...line.filter((n) => !tihaiNotes.some((x) => Math.abs(x.t - n.t) < EPS)), ...tihaiNotes].sort((a, b) => a.t - b.t);
  void raga;
  return { composer: 'melody', style: 'kriti', notes: monophonic(all), hits: [], fills: [] };
}

/** Melisma: held notes on chord tones and resting notes, joined by quick stepwise runs. */
function composeMelisma(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const g = grammarFor(ctx.raga);
  const raga = getRaga(ctx.raga);
  const draw = drawOf(params);
  const rr = rng.fork(1), gr = rng.fork(3);
  const at = spanFinder(spansOf(ctx, params));
  const cx = clamp01(params.complexity);
  const L = phraseLen(ctx);
  const step = ctx.tala.nadai === 4 ? 0.25 : 1 / ctx.tala.nadai;
  const out: PartNote[] = [];
  let cur = 0;
  for (const sec of ctx.sections) {
    const range = sec.register.lead;
    const e = effOf(params, sec);
    cur = Math.max(range.lo, Math.min(range.hi, cur));
    for (let t0 = sec.start; t0 < sec.end - EPS; t0 += L) {
      const t1 = Math.min(sec.end, t0 + L) - Math.min(1, L / 4); // a breath at the end of each phrase
      let t = t0;
      while (t < t1 - EPS) {
        const hold = Math.min(t1 - t, 1.5 + Math.floor(draw(rr) * 4) * 0.5);
        const pcs = tonesOf(at(t).chord).filter((x) => raga.notes.includes(x));
        const p = nearestOf(pcs.length ? pcs : raga.nyasa, range, cur + Math.round((draw(rr) - 0.5) * 8));
        out.push({ t, d: hold * 0.97, p, v: velOf(e, strengthAt(ctx, t), 0.4, 0.4) });
        t += hold;
        cur = p;
        // a run of 3-6 quick notes toward a new target
        const n = Math.min(Math.floor((t1 - t) / step), 3 + Math.round(3 * cx * draw(rr)));
        if (n < 3) break;
        const target = nearestOf(raga.nyasa.length ? raga.nyasa : [0], range, cur + (draw(rr) < 0.5 ? 5 : -5));
        for (let j = 0; j < n; j++) {
          cur = stepToward(g, cur, target, range, draw(rr));
          out.push({ t, d: step * 0.9, p: cur, v: velOf(e, strengthAt(ctx, t), 0.34, 0.35) });
          t += step;
        }
      }
    }
  }
  const line = monophonic(clip(out, ctx.length)).map((n) => { const m = { ...n }; delete m.g; return m; });
  assignGamakas(line, g, 0.35 + 0.4 * cx, 'film', ctx.tempo.bpm, gr);
  return { composer: 'melody', style: 'melisma', notes: line, hits: [], fills: [] };
}

/**
 * A hero theme motif: 3-5 long notes high in the register, stated every two bars in the hook sections, moved up a
 * raga step every other time and brought home to Sa at the end of each section.
 */
function composeMotif(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const g = grammarFor(ctx.raga);
  const raga = getRaga(ctx.raga);
  const draw = drawOf(params);
  const mr = rng.fork(1), gr = rng.fork(3);
  const cx = clamp01(params.complexity);
  const M = ctx.tala.beats >= 8 ? 4 : ctx.tala.beats;
  const n = 3 + Math.min(2, Math.floor(cx * 3));
  const RHYTHMS: Record<number, number[]> = { 3: [1.5, 0.5, 2], 4: [1, 0.5, 0.5, 2], 5: [1, 0.5, 0.5, 1, 1] };
  const durs = RHYTHMS[n].map((d) => (d * M) / 4);
  const secs = ctx.sections.some((x) => HOOK_KINDS.has(x.kind)) ? ctx.sections.filter((x) => HOOK_KINDS.has(x.kind)) : ctx.sections.filter((x) => x.kind !== 'alapana' && x.kind !== 'intro');
  const top = secs[0]?.register.lead ?? { lo: -5, hi: 15 };
  const range: Range = { lo: Math.round((top.lo + top.hi) / 2), hi: top.hi };
  // a home note (Sa or a resting note) that the theme's range holds, else any raga note in it
  const homes = homesIn(raga, range);
  const end = homes.includes(0) ? [0] : homes;
  let p = nearestOf([homes[Math.min(homes.length - 1, Math.floor(draw(mr) * homes.length))]], range, range.lo + 3);
  const motif: number[] = [p];
  for (let i = 1; i < n; i++) {
    p = draw(mr) < 0.5 ? g.up(p, 1 + Math.floor(draw(mr) * 2)) : g.down(p);
    p = Math.max(range.lo, Math.min(range.hi, p));
    motif.push(g.isNote(p) ? p : motif[i - 1]);
  }
  const out: PartNote[] = [];
  for (const sec of secs) {
    const e = effOf(params, sec);
    let rep = 0;
    for (let t0 = sec.start; t0 + 2 * M <= sec.end + EPS; t0 += 2 * M, rep++) {
      const lift = rep % 2 === 1 ? 1 : 0;
      const last = t0 + 4 * M > sec.end + EPS;
      let t = t0;
      motif.forEach((m, i) => {
        let q = lift ? g.up(m) : m;
        if (q > range.hi) q = m;
        if (last && i === motif.length - 1) q = nearestOf(end, range, q);
        out.push({ t, d: durs[i] * 0.97, p: q, v: velOf(e, strengthAt(ctx, t), 0.5, 0.4) });
        t += durs[i];
      });
    }
  }
  const line = monophonic(clip(out, ctx.length));
  assignGamakas(line, g, 0.1 + 0.2 * cx, 'film', ctx.tempo.bpm, gr);
  return { composer: 'hook', style: 'motif', notes: line, hits: [], fills: [] };
}
