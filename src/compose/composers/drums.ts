// Drummer (FEATURES.md F6.3, F6.6). A groove template per style gives every step a priority; intensity decides how
// many priority levels play and how hard, complexity adds ghost notes, open hats and kick variations. Talas that
// do not fall in fours get a pattern from their anga groups and nadai. A fill plays only in the last bar before a
// section change, and a crash marks the next section.
import type { Rng } from '../../generate/rng';
import type { Hit } from '../../generate/types';
import { barBeats } from '../chords/harmonise';
import { beatInfo, type MusicalContext } from '../context';
import { fillHits, grooveFor, humanise } from '../groove';
import type { PlayerParams, TrackPart } from '../part';
import { clamp01, clip, drawOf, effOf, EPS } from './common';

export const DRUM_STYLES = [
  { id: 'pop', label: 'Pop (kick, clap, 808)' },
  { id: 'rock', label: 'Rock kit' },
  { id: 'house', label: 'Four on the floor' },
  { id: 'trap', label: 'Trap (half time, rolling hats)' },
  { id: 'kuthu', label: 'Kuthu (parai and thavil, 3+3+2)' },
  { id: 'lofi', label: 'Lo-fi (laid back)' },
  { id: 'epic', label: 'Cinematic (big drums)' },
  { id: 'soft', label: 'Soft (rim and shaker)' },
] as const;

/**
 * One 4-beat bar in 16 steps per sound. A digit is the step's priority (0 always plays, 1 from low intensity,
 * 2 from medium, 3 only when loud); '.' is silent.
 */
type Template = Record<string, string>;
const TEMPLATES: Record<string, Template> = {
  pop: { kick: '0.....1.0.2.....', clap: '....0.......0...', sub808: '0.........1.....', hat: '1.2.1.2.1.2.1.2.', shaker: '..3...3...3...3.' },
  rock: { kick: '0.....2.0.1.....', snare: '....0.......0...', hat: '0.1.0.1.0.1.0.1.', ohat: '..............3.' },
  house: { kick: '0...0...0...0...', clap: '....1.......1...', ohat: '..1...1...1...1.', hat: '.3.2.3.2.3.2.3.2' },
  trap: { kick: '0......1..2.....', sub808: '0......1..2.....', snare: '........0.......', hat: '0.1.0.1.0.1.0.1.', snap: '..............3.' },
  kuthu: { parai: '0..1..0.0..1..1.', kick: '1...1...1...1...', thavil_bass: '0.....1.0.....1.', clap: '....2.......2...', thavil_stick: '..3...3...3...3.' },
  lofi: { kick: '0......1..1.....', snare: '....0.......0...', hat: '1.2.1.2.1.2.1.2.', crackle: '3.......3.......' },
  epic: { boom: '0.......0.......', taiko: '...1..1.....1.2.', tom_hi: '....2.......2...', shaker: '3.3.3.3.3.3.3.3.' },
  soft: { kick: '0.......1.......', rim: '....0.......1...', shaker: '1.2.1.2.1.2.1.2.' },
};
const BASE_VEL: Record<string, number> = {
  kick: 0.9, snare: 0.85, clap: 0.8, hat: 0.5, ohat: 0.5, sub808: 0.8, shaker: 0.3, parai: 0.85, thavil_bass: 0.75,
  thavil_stick: 0.55, boom: 1, taiko: 0.7, tom_hi: 0.55, rim: 0.6, snap: 0.45, crackle: 0.15, tom: 0.6,
};
const FAMILY: Record<string, string> = { pop: 'kit', rock: 'kit', house: 'electronic', trap: 'electronic', kuthu: 'folk', lofi: 'kit', epic: 'epic', soft: 'kit' };
const GROOVE: Record<string, string> = { lofi: 'laidback', kuthu: 'push', trap: 'straight', house: 'straight' };

/** Does the tala fall in bars of four beats with even groups (so the 16-step templates fit)? */
export const inFours = (ctx: MusicalContext) => ctx.tala.nadai === 4 && ctx.tala.beats % 4 === 0 && ctx.tala.groups.every((g) => g % 2 === 0);

/** Passes priority level L at effective intensity e, for a draw u. Monotone in e. */
const passes = (L: number, e: number, u: number) => L === 0 || u < clamp01((e - [0, 0.15, 0.4, 0.68][Math.min(3, L)]) * 3.2);

/** The bar used for fills: a 4-beat bar when the tala falls in fours, else the tala cycle (or its first group pair). */
export function fillBar(ctx: MusicalContext): number {
  return inFours(ctx) ? barBeats(ctx) : ctx.tala.beats <= 8 ? ctx.tala.beats : ctx.tala.groups.slice(0, 2).reduce((a, b) => a + b, 0);
}

/** The last bar (or a part of it) before each section change: where fills may play. */
export function fillSpans(ctx: MusicalContext, lengthOf: (from: number, to: number, i: number) => number): { from: number; to: number; next: number }[] {
  const out: { from: number; to: number; next: number }[] = [];
  const bar = fillBar(ctx);
  for (let i = 0; i + 1 < ctx.sections.length; i++) {
    const to = ctx.sections[i + 1].start;
    const len = Math.min(bar, lengthOf(to - bar, to, i), to - ctx.sections[i].start);
    if (len > EPS) out.push({ from: to - len, to, next: i + 1 });
  }
  return out;
}

function grooveBar(style: string, t0: number, e: number, cx: number, rr: Rng, draw: (r: Rng) => number): Hit[] {
  const out: Hit[] = [];
  const tpl = TEMPLATES[style] ?? TEMPLATES.pop;
  const rows = Object.keys(tpl).sort();
  for (const s of rows) {
    const row = tpl[s];
    for (let k = 0; k < 16; k++) {
      const u = draw(rr);
      const c = row[k];
      if (c === '.') continue;
      const L = Number(c);
      if (!passes(L, e, u)) continue;
      out.push({ t: t0 + k / 4, s, v: Math.min(1, (BASE_VEL[s] ?? 0.6) * (0.6 + 0.4 * e) * (k % 4 === 0 ? 1 : 0.85)) });
    }
  }
  // complexity: ghost snares, an open hat before the next bar, an extra syncopated kick
  const back = tpl.snare ? 'snare' : tpl.clap ? 'clap' : tpl.rim ? 'rim' : null;
  for (const k of [3, 7, 11, 14, 15]) {
    const u = draw(rr);
    if (back && cx > 0.5 && (k === 7 || k === 14) && u < cx - 0.3) out.push({ t: t0 + k / 4, s: back, v: 0.18 + 0.1 * e });
    if (cx > 0.4 && k === 15 && tpl.hat && u < cx * e) out.push({ t: t0 + 14 / 4, s: 'ohat', v: 0.4 });
    if (cx > 0.7 && k === 11 && (tpl.kick || tpl.boom) && u < cx - 0.4) out.push({ t: t0 + k / 4, s: tpl.kick ? 'kick' : 'boom', v: 0.6 });
  }
  return out;
}

/** A pattern from the tala's angas and nadai: kick on group starts, a back-beat in each group, pulses on the hats. */
function talaCycle(ctx: MusicalContext, style: string, t0: number, e: number, cx: number, rr: Rng, draw: (r: Rng) => number): Hit[] {
  const out: Hit[] = [];
  const { groups, nadai } = ctx.tala;
  const tpl = TEMPLATES[style] ?? TEMPLATES.pop;
  const low = tpl.kick ? 'kick' : tpl.boom ? 'boom' : tpl.parai ? 'parai' : 'kick';
  const back = tpl.snare ? 'snare' : tpl.clap ? 'clap' : tpl.rim ? 'rim' : tpl.taiko ? 'taiko' : 'snare';
  const tick = tpl.hat ? 'hat' : tpl.shaker ? 'shaker' : tpl.thavil_stick ? 'thavil_stick' : 'hat';
  let b = 0;
  for (const g of groups) {
    out.push({ t: t0 + b, s: low, v: (BASE_VEL[low] ?? 0.85) * (0.6 + 0.4 * e) });
    if (g >= 2) out.push({ t: t0 + b + Math.floor(g / 2), s: back, v: (BASE_VEL[back] ?? 0.8) * (0.6 + 0.4 * e) });
    for (let c = 0; c < g; c++) {
      for (let k = 0; k < nadai; k++) {
        const u = draw(rr);
        const L = k === 0 ? 0 : k === Math.floor(nadai / 2) ? 1 : cx > 0.5 ? 2 : 3;
        if (!passes(L, e, u)) continue;
        out.push({ t: t0 + b + c + k / nadai, s: tick, v: (BASE_VEL[tick] ?? 0.5) * (k === 0 ? 1 : 0.75) * (0.6 + 0.4 * e) });
      }
    }
    b += g;
  }
  return out;
}

export function composeDrums(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const style = DRUM_STYLES.some((s) => s.id === params.style) ? params.style : 'pop';
  const draw = drawOf(params);
  const rr = rng.fork(1), fr = rng.fork(2), hr = rng.fork(3);
  const cx = clamp01(params.complexity);
  const four = inFours(ctx);
  const unit = four ? 4 : ctx.tala.beats;
  let hits: Hit[] = [];
  for (const sec of ctx.sections) {
    if (sec.kind === 'alapana') continue;
    const e = effOf(params, sec);
    for (let t0 = sec.start; t0 < sec.end - EPS; t0 += unit) {
      const bar = four ? grooveBar(style, t0, e, cx, rr, draw) : talaCycle(ctx, style, t0, e, cx, rr, draw);
      hits.push(...bar.filter((h) => h.t < sec.end - EPS));
    }
  }
  // fills: in the last bar before a section change, longer and denser with intensity and complexity
  const fills = fillSpans(ctx, (_a, _b, i) => {
    const e = effOf(params, ctx.sections[i]);
    return e < 0.35 ? 1 : e < 0.7 || cx < 0.5 ? 2 : 4;
  }).filter((f) => ctx.sections[f.next - 1].kind !== 'alapana');
  for (const f of fills) {
    const e = effOf(params, ctx.sections[f.next - 1]);
    hits = hits.filter((h) => h.t < f.from - EPS || h.t >= f.to - EPS || (h.s === 'kick' && Math.abs(h.t - f.from) < EPS));
    hits.push(...fillHits(FAMILY[style] ?? 'kit', f.from, f.to, ctx.tala.nadai, e, fr));
    const nx = ctx.sections[f.next];
    if (nx.kind !== 'alapana' && (e > 0.3 || nx.energy > ctx.sections[f.next - 1].energy)) hits.push({ t: f.to, s: style === 'epic' ? 'boom' : 'crash', v: 0.55 + 0.35 * e });
  }
  const keep = (t: number) => beatInfo(ctx, t).isSama || Math.abs(t - Math.round(t)) < EPS && (t % unit) < EPS;
  const amount = params.level === 'simple' ? 0 : 0.6 + 0.4 * (1 - cx);
  hits = humanise(hits, grooveFor(ctx, GROOVE[style]), amount, hr, keep).sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : 1));
  return { composer: 'drums', style, notes: [], hits: clip(hits, ctx.length), fills: fills.map(({ from, to }) => ({ from, to })) };
}
