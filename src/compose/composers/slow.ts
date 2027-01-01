// A phrase of a slow tune (composer version 5, Phase 17). Up to version 4 a slow phrase was whatever the strong counts
// left of a dense one, in quiet styles often a single held note, so a song could stay on Sa and Pa. Here a phrase has a
// number of notes by the clock, a way to go (up and over, or down and back) and a resting note to arrive at that is not
// the one it came from; the notes between are the best path of raga steps along that way, on chord tones where they are
// held. Pure, like all composers.
import type { Grammar } from '../../generate/grammar';
import type { Rng } from '../../generate/rng';
import { getRaga } from '../../theory/ragas';
import type { MusicalContext, Range } from '../context';
import type { PartNote, PlayerParams } from '../part';
import type { StyleVoice } from '../personal';
import { clamp, clamp01, drawOf, effOf, EPS, grid, pc, ragaPitches, strengthAt, tonesOf, velOf, type Span } from './common';

/** What a phrase is for in its section. */
export interface SlowHint {
  /** ends on a resting note that asks for more, or that closes (Sa above all) */
  end?: 'open' | 'closed';
  /** the rhythm of an earlier phrase (beats from its start), which this one may take over */
  like?: readonly number[];
  /** it goes on from a note, without a breath: another note first */
  on?: boolean;
}

/** Steps along the raga's path from a to b without turning; 0 when the path does not lead there. */
function pathSteps(g: Grammar, a: number, b: number): number {
  let p = a;
  for (let k = 1; k <= 8; k++) {
    p = b > a ? g.up(p) : g.down(p);
    if (p === b) return k;
    if (b > a ? p > b : p < b) return 0;
  }
  return 0;
}

/** How well b follows a: steps best, then small skips; staying on a note is what a slow tune has to avoid. */
function moveScore(g: Grammar, a: number, b: number, maxLeap: number): number {
  if (a === b) return -1.3;
  const k = pathSteps(g, a, b);
  return ([-5, 0.6, 0.25, -0.1, -0.5][k] ?? -1.2) - (Math.abs(b - a) > maxLeap ? 2 : 0);
}

/** One of `items` by weight. */
function pick<T>(items: readonly { x: T; w: number }[], u: number): T {
  let left = u * items.reduce((a, i) => a + i.w, 0);
  for (const i of items) { left -= i.w; if (left < 0) return i.x; }
  return items[items.length - 1].x;
}

/** When the notes of a slow phrase begin: the first count, then the counts that carry a tune, with room between them. */
function slowOnsets(ctx: MusicalContext, params: PlayerParams, t0: number, end: number, want: number, rr: Rng): number[] {
  const draw = drawOf(params), cx = clamp01(params.complexity), second = ctx.tempo.bpm / 60;
  const slots = grid(t0, end - 0.5 + EPS, ctx.tala.nadai === 4 ? 2 : ctx.tala.nadai).filter((t) => t > t0 + EPS);
  const base = slots.map((t) => strengthAt(ctx, t) + 0.6 * draw(rr) - (Math.abs(t - Math.round(t)) < EPS ? 0 : 0.5 - 0.4 * cx));
  const out = [t0];
  while (out.length < want) {
    let best = -1, top = -0.75;
    slots.forEach((t, i) => {
      const before = Math.max(...out.filter((x) => x <= t + EPS)), after = Math.min(end, ...out.filter((x) => x > t + EPS)), gap = Math.min(t - before, after < end ? after - t : Infinity) / second;
      // a long wait is filled before a short one is cut; the last note may be held
      const score = gap < EPS ? -Infinity : base[i] - (gap < 0.4 ? 1.2 : gap < 0.75 ? 0.4 : 0) + (after < end ? 0.6 : 0.35) * Math.min(1, (after - before) / second / 3);
      if (score > top + EPS) { top = score; best = i; }
    });
    if (best < 0) break;
    out.push(slots[best]);
  }
  return out.sort((a, b) => a - b);
}

export function slowPhrase(ctx: MusicalContext, params: PlayerParams, at: (t: number) => Span, g: Grammar, t0: number, t1: number, start: number, range: Range, rr: Rng, pr: Rng, mine: StyleVoice | null = null, how: SlowHint = {}): { notes: PartNote[]; last: number } {
  const draw = drawOf(params), cx = clamp01(params.complexity), raga = getRaga(ctx.raga);
  const len = t1 - t0, breath = Math.min(1, len / 4), sung = len - breath, sec = at(t0).section, e = effOf(params, sec);
  // about a note a second, fewer in quiet sections and in an alap
  const rate = ((0.45 + 0.65 * e) * (0.75 + 0.6 * sec.density) + 0.2 * cx) * (sec.kind === 'alapana' ? 0.7 : 1);
  const want = Math.max(Math.round(sung * 60 / ctx.tempo.bpm * rate), Math.min(3, Math.floor(sung + EPS)), 1);
  const same = draw(rr);
  let onsets = how.like && same < 0.6 ? how.like.map((t) => t0 + t).filter((t) => t < t1 - breath - EPS) : slowOnsets(ctx, params, t0, t1 - breath, want, rr);
  if (mine) onsets = mine.onsets(onsets, t0, t1 - breath);

  const tones = (t: number): number[] => tonesOf(at(t).chord).filter((x) => raga.notes.includes(x));
  const states = ragaPitches(ctx.raga, range), n = onsets.length, maxLeap = 5 + Math.round(5 * cx);
  const nearest = (pcs: readonly number[], near: number): number[] => states.filter((p) => pcs.includes(pc(p))).sort((a, b) => Math.abs(a - near) - Math.abs(b - near) || a - b);
  const firstTones = nearest(tones(onsets[0]).length ? tones(onsets[0]) : [0], start).filter((p, _, all) => !how.on || p !== start || all.length === 1);
  const first = (draw(pr) < 0.35 ? firstTones[1] : undefined) ?? firstTones[0] ?? g.nearestNote(start);
  // where it arrives: a resting note of the raga that fits the chord, a third to a fifth away from where it begins
  const goalTones = tones(onsets[n - 1]), rest = raga.nyasa.filter((x) => goalTones.includes(x)), homes = rest.length > 1 || !goalTones.length ? [...rest, ...(goalTones.length ? [] : [0])] : goalTones;
  const goals = states.filter((p) => homes.includes(pc(p)) && p !== first && Math.abs(p - first) <= 9)
    .map((p) => ({ x: p, w: Math.exp(-Math.abs(Math.abs(p - first) - 4) / 2.5) * (raga.nyasa.includes(pc(p)) ? 2.5 : 1) * (!how.end ? 1 : (pc(p) === 0) === (how.end === 'closed') ? 2.5 : 1) }));
  const goalDraw = draw(pr), goal = goals.length ? pick(goals, goalDraw) : first;

  let line = n === 1 ? [goal] : [first, goal];
  if (n > 2) {
    // the way there: over the top more often than through the valley
    const side = draw(pr) < 0.7 ? 1 : -1, bulge = side * (2 + 3.5 * draw(pr));
    const height = (i: number): number => clamp(first + (goal - first) * i / (n - 1) + bulge * Math.sin(Math.PI * i / (n - 1)), range.lo, range.hi);
    const fits = onsets.map((t, i) => { const pcs = tones(t), held = (onsets[i + 1] ?? t1) - t, k = Math.max(strengthAt(ctx, t) - 0.3, held >= 1.5 - EPS ? 0.5 : 0); return (p: number): number => (!pcs.length || k <= 0 ? 0 : pcs.includes(pc(p)) ? k : -0.6 * k); });
    // best[i][s]: the score of the best line whose note i is states[s], and the state it came from
    let best = states.map((p) => ({ score: p === first ? 0 : -Infinity, back: [] as number[] }));
    for (let i = 1; i < n; i++) {
      const own = states.map((p) => (i === n - 1 ? (p === goal ? 0 : -Infinity) : fits[i](p) - 0.2 * Math.abs(p - height(i)) + 0.7 * (draw(pr) - 0.5)));
      best = states.map((p, s) => {
        let score = -Infinity, from = -1;
        if (own[s] > -Infinity) best.forEach((b, r) => { const x = b.score + moveScore(g, states[r], p, maxLeap); if (x > score + EPS) { score = x; from = r; } });
        return from < 0 ? { score: -Infinity, back: [] } : { score: score + own[s], back: [...best[from].back, from] };
      });
    }
    const end = best[states.indexOf(goal)];
    if (end && end.score > -Infinity) line = [...end.back.map((s) => states[s]), goal];
  }
  const notes: PartNote[] = [];
  onsets.forEach((t, i) => {
    const last = i === n - 1, st = strengthAt(ctx, t), pcs = tones(t);
    let p = line[i] ?? goal;
    if (mine && !last) p = mine.next(notes.map((x) => x.p), range, g, st >= 0.55 && pcs.length ? (x) => pcs.includes(pc(x)) : undefined) ?? p;
    notes.push({ t, d: Math.max(0.1, ((last ? t1 - Math.min(0.5, breath) : onsets[i + 1]) - t) * (last ? 1 : 0.97)), p, v: velOf(e, st, 0.42, 0.4, 0.1) });
  });
  return { notes, last: notes[notes.length - 1].p };
}
