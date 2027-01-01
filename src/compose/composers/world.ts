// World players (Phase 15, FEATURES.md F15.2): the Arabic maqam and Javanese gamelan styles of the melody, bass, keys
// and percussion players. New styles only; the players they join are unchanged (index.ts picks by style id).
//
// The rhythm and gong structures are common textbook ones, not from RESEARCH.md: docs/WORLD_PACKS.md lists each as an
// assumption to check. The melodic rules are this program's own simplifications of how the music moves, not copies of
// any piece.
import { assignGamakas } from '../../generate/gamaka';
import type { Rng } from '../../generate/rng';
import type { Hit } from '../../generate/types';
import { getRaga } from '../../theory/ragas';
import { beatInfo, type ContextSection, type MusicalContext, type Range } from '../context';
import { fillHits, grooveFor, humanise } from '../groove';
import type { PartNote, PlayerParams, TrackPart } from '../part';
import { clamp01, clip, drawOf, effOf, EPS, fitPc, grammarFor, monophonic, pc, phraseBeats, ragaPitches, spansOf, strengthAt, tonesOf, velOf, type Span } from './common';
import { fillSpans } from './drums';
import { composeCounter, composeHook, nearestOf, phrase } from './melody';

export const WORLD_PERC_STYLES = [
  { id: 'iqa', label: "Arabic iqa' (darbuka, riq)" },
  { id: 'kendang', label: 'Kendang (Javanese drum)' },
] as const;
export const WORLD_BASS_STYLES = [{ id: 'gongan', label: 'Gong cycle (gong, kempul, kenong)' }] as const;
export const WORLD_KEYS_STYLES = [{ id: 'bonang', label: 'Bonang (paired notes ahead of the tune)' }] as const;
export const WORLD_MELODY_STYLES = [
  { id: 'sayr', label: 'Maqam path (low, middle, high, home)' },
  { id: 'balungan', label: 'Balungan (skeleton melody in fours)' },
] as const;
const HETEROPHONY = { id: 'heterophony', label: 'Heterophony (the same tune, its own way)' } as const;
export const WORLD_COUNTER_STYLES = [HETEROPHONY] as const;
export const WORLD_HOOK_STYLES = [HETEROPHONY] as const;

const spanAt = (spans: Span[]) => {
  let i = 0;
  return (t: number): Span => {
    if (i >= spans.length || spans[i].t > t + EPS) i = 0;
    while (i + 1 < spans.length && spans[i].t + spans[i].d <= t + EPS) i++;
    return spans[i];
  };
};
const plain = (notes: PartNote[]): PartNote[] => notes.map((n) => { const m = { ...n }; delete m.g; return m; });
const tierOf = (cx: number) => (cx < 0.25 ? 0 : cx < 0.5 ? 1 : cx < 0.75 ? 2 : 3);

// ---------------------------------------------------------------------------------------------------------------
// Arabic percussion

type Stroke = 'dum' | 'tak';
/** The strokes that make each iqa', in counts from the start of its cycle. */
export const IQAAT: Readonly<Record<string, readonly (readonly [number, Stroke])[]>> = {
  maqsum: [[0, 'dum'], [0.5, 'tak'], [1.5, 'tak'], [2, 'dum'], [3, 'tak']],
  baladi: [[0, 'dum'], [0.5, 'dum'], [1.5, 'tak'], [2, 'dum'], [3, 'tak']],
  saidi: [[0, 'dum'], [0.5, 'tak'], [1.5, 'dum'], [2, 'dum'], [3, 'tak']],
  samai: [[0, 'dum'], [3, 'tak'], [5, 'dum'], [6, 'dum'], [7, 'tak']],
};

/** The strokes of a cycle: the iqa' itself, or a dum on each group and a tek inside it for any other tala. */
export function iqaStrokes(ctx: Pick<MusicalContext, 'tala'>): (readonly [number, Stroke])[] {
  const own = IQAAT[ctx.tala.id];
  if (own) return [...own];
  const out: (readonly [number, Stroke])[] = [];
  let b = 0;
  for (const g of ctx.tala.groups) {
    out.push([b, 'dum']);
    if (g > 1) out.push([b + Math.ceil(g / 2), 'tak']);
    b += g;
  }
  return out;
}

/**
 * Darbuka and riq: the iqa' strokes always sound; intensity and complexity fill the pulses between them with light
 * strokes, then the riq's jingles and finger cymbals join in bigger sections. A roll leads into each new section.
 * Taqsim (alapana) sections have no percussion.
 */
export function composeIqa(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const draw = drawOf(params);
  const rr = rng.fork(1), hr = rng.fork(3), fr = rng.fork(4);
  const tier = tierOf(clamp01(params.complexity));
  const { beats, nadai } = ctx.tala;
  const strokes = iqaStrokes(ctx);
  // a long cycle counts eighth notes, so its filling strokes are halves of a count, not quarters
  const sub = beats >= 9 ? 2 : nadai;
  // the main filling slots: eighths in a cycle of four, whole counts in a long one
  const main = sub === 4 ? 2 : sub;
  let hits: Hit[] = [];
  for (const sec of ctx.sections) {
    if (sec.kind === 'alapana') continue;
    const e = effOf(params, sec);
    for (let k = Math.ceil(sec.start * sub - EPS); k / sub < sec.end - EPS; k++) {
      const t = k / sub;
      const at = ((t % beats) + beats) % beats;
      const u = draw(rr);
      const own = strokes.find(([x]) => Math.abs(x - at) < EPS);
      if (own) hits.push({ t, s: own[1], v: Math.min(1, (own[1] === 'dum' ? 0.62 : 0.5) + 0.34 * e + (at === 0 ? 0.08 : 0)) });
      else {
        const p = k % main === 0 ? clamp01((e - 0.12) * 1.7) : tier === 0 ? 0 : clamp01((e - 0.35) * 1.7) * (tier === 1 ? 0.35 : tier === 2 ? 0.7 : 1);
        if (u < p) hits.push({ t, s: k % 2 ? 'ka' : 'tak', v: 0.2 + 0.2 * e });
      }
      if (tier >= 1 && e >= 0.5 && k % main === 0) hits.push({ t, s: 'riq', v: (k % sub === 0 ? 0.34 : 0.24) + 0.16 * e });
      if (tier >= 1 && e >= 0.75 && k % sub === 0) hits.push({ t, s: 'sagat', v: 0.22 + 0.14 * e });
    }
  }
  const fills: { from: number; to: number }[] = [];
  for (const f of fillSpans(ctx, () => (beats >= 9 ? 3 : tier >= 2 ? 2 : 1))) {
    const sec = ctx.sections[f.next - 1];
    if (sec.kind === 'alapana') continue;
    hits = hits.filter((h) => h.t < f.from - EPS || h.t >= f.to - EPS);
    hits.push(...fillHits('iqa', f.from, f.to, nadai, effOf(params, sec), fr));
    fills.push({ from: f.from, to: f.to });
  }
  const keep = (t: number) => beatInfo(ctx, t).isSama;
  hits = humanise(hits, grooveFor(ctx), params.level === 'simple' ? 0 : 0.5, hr, keep).sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : 1));
  return { composer: 'perc', style: 'iqa', notes: [], hits: clip(hits, ctx.length), fills };
}

// ---------------------------------------------------------------------------------------------------------------
// Gamelan: gongs, drum, bonang and the skeleton melody

/** Counts (from the gong) where each cycle's gongs sound. */
export const GONGAN: Readonly<Record<string, { kenong: readonly number[]; kempul: readonly number[] }>> = {
  lancaran: { kenong: [4, 8, 12], kempul: [6, 10, 14] },
  ketawang: { kenong: [8], kempul: [12] },
};

/** The gong structure of a tala: a gamelan cycle's own, or gongs on the groups of any other tala. */
export function gonganOf(ctx: Pick<MusicalContext, 'tala'>): { kenong: readonly number[]; kempul: readonly number[] } {
  const own = GONGAN[ctx.tala.id];
  if (own) return own;
  const kenong: number[] = [], kempul: number[] = [];
  let b = 0;
  for (const g of ctx.tala.groups) { if (b > 0) kenong.push(b); if (g >= 4) kempul.push(b + g / 2); b += g; }
  return { kenong, kempul: kempul.map((x) => Math.round(x)) };
}

/** The note of the tune sounding at a beat (or the last one before it), from the melody guide. */
function tuneAt(ctx: MusicalContext): (t: number) => number | null {
  const g = [...(ctx.melodyGuide ?? [])].sort((a, b) => a.t - b.t);
  return (t) => {
    let lo = 0, hi = g.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (g[m].t <= t + 0.05) lo = m + 1; else hi = m; }
    // a note from more than a gatra ago no longer counts
    return lo > 0 && t - g[lo - 1].t < 4 ? g[lo - 1].p : null;
  };
}

/** Gong on the first count of each cycle (always the low Sa), kenong and kempul between, on the tune's own notes. */
export function composeGongan(ctx: MusicalContext, params: PlayerParams): TrackPart {
  const { beats } = ctx.tala;
  const G = gonganOf(ctx);
  const tune = tuneAt(ctx);
  const raga = getRaga(ctx.raga).notes;
  const at = spanAt(spansOf(ctx, params));
  const gong = fitPc(0, { lo: -29, hi: -18 }, -24);
  const high: Range = { lo: -16, hi: -5 }, mid: Range = { lo: -19, hi: -8 };
  const tier = tierOf(clamp01(params.complexity));
  const out: PartNote[] = [];
  for (const sec of ctx.sections) {
    const e = effOf(params, sec);
    for (let b = Math.ceil(sec.start - EPS); b < sec.end - EPS; b++) {
      const count = ((b % beats) + beats) % beats;
      const chord = tonesOf(at(b).chord).filter((x) => raga.includes(x));
      const p = pc(tune(b) ?? chord[count % 2 ? chord.length - 1 : 0] ?? 0);
      if (count === 0) { out.push({ t: b, d: beats, p: gong, v: 0.5 + 0.4 * e }); continue; }
      // in the quietest sections only the gong and the kenong play
      if (G.kenong.includes(count)) out.push({ t: b, d: beats, p: fitPc(p, high, -10), v: 0.36 + 0.34 * e });
      else if (G.kempul.includes(count) && (e >= 0.25 || tier >= 2)) out.push({ t: b, d: beats, p: fitPc(p, mid, -13), v: 0.32 + 0.34 * e });
    }
  }
  return { composer: 'bass', style: 'gongan', notes: clip(monophonic(out), ctx.length), hits: [], fills: [] };
}

/** Kendang strokes per gatra: [beats into the gatra, stroke, priority]; the last gatra of a cycle drives to the gong. */
const GATRA: readonly (readonly [number, string, number])[][] = [
  [[1, 'tak', 1], [2, 'tung', 0], [3, 'dah', 0]],
  [[1, 'tak', 1], [2, 'dah', 0], [3, 'tung', 0], [3.5, 'tung', 2]],
];
const LEAD_IN: readonly (readonly [number, string, number])[] = [[0.5, 'tung', 1], [1, 'dah', 0], [1.5, 'tung', 2], [2, 'tung', 0], [2.5, 'dah', 1], [3, 'dah', 0], [3.5, 'tak', 2]];

/** Kendang: a few strokes per gatra, damped taps between them as the music grows, and a lead-in to every gong. */
export function composeKendang(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const draw = drawOf(params);
  const rr = rng.fork(1), hr = rng.fork(3), fr = rng.fork(4);
  const cx = clamp01(params.complexity);
  const tier = tierOf(cx);
  const { beats } = ctx.tala;
  let hits: Hit[] = [];
  for (const sec of ctx.sections) {
    if (sec.kind === 'alapana') continue;
    const e = effOf(params, sec);
    for (let b = Math.ceil(sec.start - EPS); b < sec.end - EPS; b++) {
      const count = ((b % beats) + beats) % beats;
      const g = Math.floor(count / 4), last = count >= beats - 4 && beats >= 8;
      const row = last ? LEAD_IN : GATRA[g % GATRA.length];
      for (const half of [0, 0.5]) {
        const x = (count % 4) + half;
        const u = draw(rr);
        const s = row.find(([o]) => Math.abs(o - x) < EPS);
        if (count === 0 && half === 0) { hits.push({ t: b, s: 'dah', v: 0.55 + 0.35 * e }); continue; }
        if (s && u < (s[2] === 0 ? 1 : clamp01(e * 1.5 - 0.35 * s[2] + 0.25 * tier))) hits.push({ t: b + half, s: s[1], v: 0.42 + 0.36 * e });
        else if (!s && u < clamp01(-0.35 + 0.7 * e + 0.2 * tier)) hits.push({ t: b + half, s: 'ket', v: 0.2 + 0.2 * e });
      }
      if (tier >= 1 && e >= 0.7) hits.push({ t: b, s: 'kecrek', v: 0.24 + 0.14 * e });
    }
  }
  const fills: { from: number; to: number }[] = [];
  for (const f of fillSpans(ctx, () => 2)) {
    const sec = ctx.sections[f.next - 1];
    if (sec.kind === 'alapana') continue;
    hits = hits.filter((h) => h.t < f.from - EPS || h.t >= f.to - EPS);
    hits.push(...fillHits('kendang', f.from, f.to, ctx.tala.nadai, effOf(params, sec) * 0.8, fr));
    fills.push({ from: f.from, to: f.to });
  }
  const keep = (t: number) => beatInfo(ctx, t).isSama;
  hits = humanise(hits, grooveFor(ctx), params.level === 'simple' ? 0 : 0.5, hr, keep).sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : 1));
  return { composer: 'perc', style: 'kendang', notes: [], hits: clip(hits, ctx.length), fills };
}

/**
 * Bonang: takes the tune two notes at a time and plays the pair twice as fast, so that its last note meets the tune's
 * (four notes to a pair, eight at high complexity, the upper octave added at the top). Without a tune it uses the
 * chord's notes.
 */
export function composeBonang(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const draw = drawOf(params);
  const rr = rng.fork(1);
  const tier = tierOf(clamp01(params.complexity));
  const tune = tuneAt(ctx);
  const raga = getRaga(ctx.raga).notes;
  const at = spanAt(spansOf(ctx, params));
  const range: Range = { lo: -3, hi: 12 };
  const n = tier >= 2 ? 8 : 4;
  const out: PartNote[] = [];
  for (const sec of ctx.sections) {
    const e = effOf(params, sec);
    let prev = 4;
    for (let t0 = Math.ceil(sec.start / 2 - EPS) * 2; t0 + 2 <= sec.end + EPS; t0 += 2) {
      const chord = tonesOf(at(t0 + 1).chord).filter((x) => raga.includes(x));
      const a = fitPc(pc(tune(t0 + 1) ?? chord[0] ?? 0), range, prev);
      const b = fitPc(pc(tune(t0 + 2) ?? chord[chord.length - 1] ?? 0), range, a);
      prev = b;
      for (let i = 0; i < n; i++) {
        // the pair's times lead up to its second note: the last one lands on t0 + 2
        const t = t0 + ((i + 1) * 2) / n;
        const u = draw(rr);
        const last = i === n - 1;
        if (t >= sec.end - EPS && !last) continue;
        if (!last && u >= clamp01(0.35 + e * 1.1)) continue;
        // at eight to a pair the third and seventh rest: a b . b a b . b
        if (n === 8 && !last && i % 4 === 2) continue;
        const p = i % 2 ? b : a;
        const v = velOf(e, last ? 0.75 : 0.3, 0.26, 0.36);
        out.push({ t, d: 2 / n, p, v });
        if (tier === 3 && e > 0.55 && i % 2 === 1 && p + 12 <= 19) out.push({ t, d: 2 / n, p: p + 12, v: v * 0.8 });
      }
    }
  }
  return { composer: 'keys', style: 'bonang', notes: clip(out.sort((a, b) => a.t - b.t || a.p - b.p), ctx.length), hits: [], fills: [] };
}

/** Shapes of a gatra, in scale steps from its last (strongest) note: the three notes before it. */
const CONTOURS: readonly (readonly [number, number, number])[] = [[3, 2, 1], [2, 1, 2], [1, 2, 1], [-3, -2, -1], [1, -1, 1], [2, 3, 1], [-1, 1, -1]];

/**
 * Balungan: the skeleton melody of a gamelan piece, one even note per count in groups of four that lean on their last
 * note. The last note of a cycle is Sa and meets the gong. Cycles repeat (A A B A) and return when a section comes
 * back; from composer version 5 on the theme also returns in the full cue (a drop). Low complexity plays every other note (long notes, two to a gatra). No gamakas: these are struck bars.
 */
export function composeBalungan(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const draw = drawOf(params);
  const pr = rng.fork(2);
  const raga = getRaga(ctx.raga);
  const at = spanAt(spansOf(ctx, params));
  const long = clamp01(params.complexity) < 0.3;
  const C = ctx.tala.beats % 4 === 0 ? Math.max(8, ctx.tala.beats) : phraseBeats(ctx);
  const out: PartNote[] = [];
  // each cycle as steps in the scale of the section it was written for
  const byKind = new Map<string, { row: number[]; scale: number[] }[]>(), returns = (params.version ?? 3) >= 5;
  for (const sec of ctx.sections) {
    const range = sec.register.lead;
    const pitches = ragaPitches(ctx.raga, range);
    if (!pitches.length) continue;
    const e = effOf(params, sec);
    const near = (p: number) => pitches.reduce((b, x, i) => (Math.abs(x - p) < Math.abs(pitches[b] - p) ? i : b), 0);
    const theme = returns && sec.kind === 'drop' ? 'pallavi' : sec.kind, cycles = byKind.get(theme) ?? [];
    byKind.set(theme, cycles);
    let cur = near(Math.round(range.lo + (range.hi - range.lo) * (0.3 + 0.3 * e)));
    const home = near(nearestOf([0], range, pitches[cur]));
    out.push({ t: sec.start, d: 1, p: pitches[home], v: velOf(e, 1, 0.42, 0.36) });
    const line = (tag: number, t0: number): number[] => {
      // indexes into the section's scale, one per count 1..C (the last is the next gong)
      const known = cycles[tag];
      if (known) return returns ? known.row.map((i) => { const p = known.scale[Math.min(i, known.scale.length - 1)]; return near(fitPc(pc(p), range, p)); }) : known.row;
      const row: number[] = [];
      for (let g = 0; g < C / 4; g++) {
        const end = t0 + 4 * (g + 1);
        const chord = at(Math.min(end, sec.end) - EPS).chord;
        const pcs = chord.quality === '5' ? [...raga.notes, ...raga.nyasa] : tonesOf(chord).filter((x) => raga.notes.includes(x));
        const want = pcs[Math.min(pcs.length - 1, Math.floor(draw(pr) * pcs.length))] ?? 0;
        const goal = g === C / 4 - 1 ? home : near(nearestOf([want], range, pitches[cur] + Math.round((draw(pr) - 0.5) * 6)));
        const shape = CONTOURS[Math.min(CONTOURS.length - 1, Math.floor(draw(pr) * CONTOURS.length))];
        for (const s of shape) row.push(Math.max(0, Math.min(pitches.length - 1, goal + s)));
        row.push(goal);
        cur = goal;
      }
      cycles[tag] = { row, scale: pitches };
      return row;
    };
    let k = 0;
    for (let t0 = sec.start; t0 < sec.end - EPS; t0 += C, k++) {
      const row = line([0, 0, 1, 0][k % 4], t0);
      row.forEach((i, j) => {
        const t = t0 + j + 1;
        // the note on the next section's first count belongs to that section
        if (t >= sec.end - EPS) return;
        const strong = (j + 1) % 4 === 0;
        if (long && j % 2 === 0) return;
        out.push({ t, d: 2, p: pitches[Math.min(i, pitches.length - 1)], v: velOf(e, strong ? 0.8 : j % 2 ? 0.45 : 0.25, 0.4, 0.36) });
      });
    }
  }
  return { composer: 'melody', style: 'balungan', notes: monophonic(clip(out, ctx.length)), hits: [], fills: [] };
}

// ---------------------------------------------------------------------------------------------------------------
// Maqam melody

/** Where a section's melody sits on the path of a maqam: around the tonic, the middle resting note, or the octave. */
export type Zone = 'low' | 'middle' | 'high' | 'home';
export function zoneOf(ctx: Pick<MusicalContext, 'length'>, sec: Pick<ContextSection, 'start' | 'end'>, last: boolean): Zone {
  if (last) return 'home';
  const x = (sec.start + sec.end) / 2 / Math.max(1, ctx.length);
  return x < 0.28 ? 'low' : x < 0.58 ? 'middle' : x < 0.86 ? 'high' : 'home';
}

/**
 * Sayr, the path of a maqam: the song opens low around the tonic, moves up to the scale's middle resting note, reaches
 * the octave, and comes home. Each phrase ends on its zone's resting note; each section closes with a stepwise descent
 * (a qafla) to it. The refrain (pallavi sections) is one tune that comes back the same every time: a phrase left open
 * on the middle resting note, then the same phrase closed on the tonic. Ornaments are slides, short turns and vibrato,
 * never the Carnatic kampita.
 */
export function composeSayr(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const g = grammarFor(ctx.raga);
  const raga = getRaga(ctx.raga);
  const rr = rng.fork(1), pr = rng.fork(2), gr = rng.fork(3);
  const at = spanAt(spansOf(ctx, params));
  const L = phraseBeats(ctx);
  const cx = clamp01(params.complexity);
  const middle = raga.nyasa.find((x) => x !== 0) ?? 7;
  const out: PartNote[] = [];
  const lastTune = ctx.sections.length - 1;
  /** The last beats before a phrase's end become four steps down to `goal`, held. */
  const qafla = (notes: PartNote[], t0: number, t1: number, range: Range, goal: number, e: number): PartNote[] => {
    const lastNote = notes[notes.length - 1];
    const from = Math.max(t0 + 1, Math.floor((lastNote?.t ?? t1 - 2) * 2) / 2 - 1.5);
    const steps = [g.up(goal, 3), g.up(goal, 2), g.up(goal, 1)].map((p) => (p <= range.hi && g.isNote(p) ? p : goal));
    const kept = notes.filter((n) => n.t < from - EPS);
    steps.forEach((p, i) => kept.push({ t: from + i * 0.5, d: 0.48, p, v: velOf(e, strengthAt(ctx, from + i * 0.5), 0.42, 0.4) }));
    kept.push({ t: from + 1.5, d: Math.max(0.5, t1 - 0.5 - (from + 1.5)), p: goal, v: velOf(e, 0.8, 0.42, 0.4) });
    return kept;
  };
  /** The refrain's phrase, open and closed, timed from 0; written for the first refrain. */
  let refrain: { open: PartNote[]; closed: PartNote[]; e: number } | null = null;
  ctx.sections.forEach((sec, si) => {
    const R = sec.register.lead;
    const e = effOf(params, sec);
    const zone = zoneOf(ctx, sec, si === lastTune);
    const sub = (lo: number, hi: number): Range => ({ lo: Math.max(R.lo, lo), hi: Math.max(Math.max(R.lo, lo) + 5, Math.min(R.hi, hi)) });
    if (sec.kind === 'pallavi') {
      const home = sub(-1, 12);
      if (!refrain) {
        const t0 = sec.start, tune = phrase(ctx, params, at, g, t0, t0 + L, nearestOf([0], home, 4), home, rr, pr, 'film').notes;
        const last = tune[tune.length - 1];
        const open = tune.map((n) => (n === last ? { ...n, p: nearestOf([middle], home, n.p) } : { ...n }));
        const back = (ns: PartNote[]) => ns.map((n) => ({ ...n, t: n.t - t0 }));
        refrain = { open: back(open), closed: back(qafla(tune, t0, t0 + L, home, nearestOf([0], home, 0), e)), e };
      }
      const louder = velOf(e, 0.6, 0.42, 0.4) / velOf(refrain.e, 0.6, 0.42, 0.4);
      const lines = Math.ceil((sec.end - sec.start) / L - EPS);
      for (let k = 0; k < lines; k++) {
        const t0 = sec.start + k * L;
        for (const n of k % 2 || k === lines - 1 ? refrain.closed : refrain.open) if (t0 + n.t < sec.end - EPS) out.push({ ...n, t: t0 + n.t, d: Math.min(n.d, sec.end - t0 - n.t), v: clamp01(n.v * louder) });
      }
      return;
    }
    const range = zone === 'low' || zone === 'home' ? sub(-5, 7) : zone === 'middle' ? sub(0, 11) : sub(4, 16);
    const rest = zone === 'middle' ? middle : 0;
    let cur = nearestOf([rest], range, Math.round((range.lo + range.hi) / 2));
    const style = sec.kind === 'alapana' ? 'lyrical' : 'film';
    for (let t0 = sec.start; t0 < sec.end - EPS; t0 += L) {
      const t1 = Math.min(sec.end, t0 + L);
      const notes = phrase(ctx, params, at, g, t0, t1, cur, range, rr, pr, style).notes;
      const closing = t1 >= sec.end - EPS;
      if (closing && t1 - t0 >= 4 && zone !== 'middle') {
        const goal = nearestOf([rest], range, notes[notes.length - 1]?.p ?? cur);
        out.push(...qafla(notes, t0, t1, range, goal, e));
        cur = goal;
        continue;
      }
      if (notes.length) { const l = notes[notes.length - 1]; l.p = nearestOf([rest], range, l.p); cur = l.p; }
      out.push(...notes);
    }
  });
  const line = plain(monophonic(clip(out, ctx.length)));
  assignGamakas(line, g, 0.3 + 0.45 * cx, 'film', ctx.tempo.bpm, gr);
  for (const n of line) if (n.g?.kind === 'kampita') n.g = { kind: 'vibrato', depth: 0.6 };
  return { composer: 'melody', style: 'sayr', notes: line, hits: [], fills: [] };
}

// ---------------------------------------------------------------------------------------------------------------
// The same tune on a second instrument

/**
 * Heterophony: a second instrument plays the tune its own way, in its own register. It leaves out some quick notes,
 * breaks long ones into turns, repeated notes and runs that lead to the next, and comes in a little late now and then.
 * This is how a small Arabic ensemble plays together, and how the soft instruments of a gamelan follow the skeleton
 * melody. It is silent where the tune is; with no tune in the song at all the player falls back to its usual style.
 */
function heterophony(composer: 'counter' | 'hook') {
  return (ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart => {
    const tune = [...(ctx.melodyGuide ?? [])].sort((a, b) => a.t - b.t);
    if (!tune.length) return { ...(composer === 'hook' ? composeHook(ctx, { ...params, style: 'loop4' }, rng) : composeCounter(ctx, { ...params, style: 'answer' }, rng)), style: 'heterophony' };
    const draw = drawOf(params);
    const g = grammarFor(ctx.raga);
    const rr = rng.fork(1), pr = rng.fork(2), gr = rng.fork(3);
    const cx = clamp01(params.complexity);
    const q = ctx.tala.nadai === 4 ? 0.25 : 1 / ctx.tala.nadai;
    const out: PartNote[] = [];
    let cur: number | null = null;
    for (const sec of ctx.sections) {
      const e = effOf(params, sec);
      const range = composer === 'hook' ? sec.register.lead : sec.register.counter;
      const inside = (p: number) => p >= range.lo && p <= range.hi;
      const all = tune.filter((n) => n.t >= sec.start - EPS && n.t < sec.end - EPS);
      // the notes that carry the tune always stay; the quick ones between them come with complexity
      const kept = all.filter((n, k) => {
        const u = draw(rr);
        return k === 0 || k === all.length - 1 || n.d >= 1 - EPS || strengthAt(ctx, n.t) >= 0.5 || u < clamp01(0.25 + 0.6 * cx + 0.3 * (e - 0.5));
      });
      const pitch: number[] = [];
      for (const n of kept) { cur = fitPc(pc(n.p), range, cur ?? Math.round((range.lo + range.hi) / 2)); pitch.push(cur); }
      kept.forEach((n, k) => {
        const p = pitch[k], next = kept[k + 1];
        const until = Math.min(sec.end, next ? next.t : sec.end, n.t + n.d + 1);
        const strong = strengthAt(ctx, n.t);
        const u = draw(rr), w = draw(pr);
        const late = until - n.t >= 1 && k > 0 && strong < 1 && u < 0.3 ? q : 0;
        const t = n.t + late, d = until - t;
        const v = velOf(e, strong, 0.32, 0.38);
        if (d < 1 - EPS || draw(rr) >= 0.2 + 0.7 * cx) { out.push({ t, d: d * 0.95, p, v }); return; }
        // a long note: a run of steps to the next one, a turn, or the note struck again
        const run: number[] = [];
        if (next) { let x = p; while (run.length < 3) { x = pitch[k + 1] > x ? g.up(x) : g.down(x); if (x === pitch[k + 1] || !inside(x) || (pitch[k + 1] - x) * (pitch[k + 1] - p) <= 0) break; run.push(x); } }
        if (run.length && w < 0.55) {
          const from = until - run.length * q;
          out.push({ t, d: Math.max(q, (from - t) * 0.95), p, v });
          run.forEach((x, i) => { if (from + i * q > t + EPS) out.push({ t: from + i * q, d: q * 0.9, p: x, v: v * 0.85 }); });
        } else if (w < 0.8 && inside(g.up(p))) {
          out.push({ t, d: q, p, v }, { t: t + q, d: q, p: g.up(p), v: v * 0.85 }, { t: t + 2 * q, d: (d - 2 * q) * 0.95, p, v: v * 0.9 });
        } else {
          const half = Math.max(q, Math.floor(d / 2 / q) * q);
          out.push({ t, d: half * 0.9, p, v }, { t: t + half, d: (d - half) * 0.95, p, v: v * 0.85 });
        }
      });
    }
    const line = plain(monophonic(clip(out, ctx.length)));
    assignGamakas(line, g, 0.15 + 0.35 * cx, 'film', ctx.tempo.bpm, gr);
    for (const n of line) if (n.g?.kind === 'kampita') n.g = { kind: 'vibrato', depth: 0.5 };
    return { composer, style: 'heterophony', notes: line, hits: [], fills: [] };
  };
}

export const WORLD_STYLES: Readonly<Record<string, (ctx: MusicalContext, params: PlayerParams, rng: Rng) => TrackPart>> = {
  'perc/iqa': composeIqa, 'perc/kendang': composeKendang, 'bass/gongan': composeGongan, 'keys/bonang': composeBonang,
  'melody/sayr': composeSayr, 'melody/balungan': composeBalungan,
  'counter/heterophony': heterophony('counter'), 'hook/heterophony': heterophony('hook'),
};
