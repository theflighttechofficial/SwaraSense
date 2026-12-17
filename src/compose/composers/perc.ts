// Indian percussion (FEATURES.md F6.6): mridangam, tabla or folk drums playing solkattu syllable groups on the
// nadai's pulses (ta ki ta, ta ka di mi, ta ka ta ki ta...), bass strokes on the tala's angas, and a tihai that
// lands on the sama of the next section. Intensity: velocity and how many pulses sound; complexity: more pulses,
// varied groupings and longer tihais.
import type { Rng } from '../../generate/rng';
import type { Hit } from '../../generate/types';
import { beatInfo, type MusicalContext } from '../context';
import { fillHits, grooveFor, humanise, solveTihai, tihaiPlan } from '../groove';
import type { PlayerParams, TrackPart } from '../part';
import { clamp01, clip, drawOf, effOf, EPS } from './common';
import { fillSpans } from './drums';

export const PERC_STYLES = [
  { id: 'mridangam', label: 'Mridangam' },
  { id: 'tabla', label: 'Tabla' },
  { id: 'folk', label: 'Folk drums (parai, thavil)' },
  { id: 'kuthu68', label: 'Dappankuthu 6/8 (parai, urumi, thavil)' },
  { id: 'melam', label: 'Kerala melam (chenda, ilathalam; panchari stages)' },
] as const;

/** Solkattu groups per nadai; the second of each list is a variation for higher complexity. */
export const SOLKATTU: Record<number, string[][]> = {
  3: [['ta', 'ki', 'ta'], ['ta', 'din', 'gi']],
  4: [['ta', 'ka', 'di', 'mi'], ['ta', 'ka', 'ju', 'na']],
  5: [['ta', 'ka', 'ta', 'ki', 'ta'], ['ta', 'di', 'gi', 'na', 'tom']],
  7: [['ta', 'ki', 'ta', 'ta', 'ka', 'di', 'mi'], ['ta', 'ka', 'di', 'mi', 'ta', 'ki', 'ta']],
  9: [['ta', 'ka', 'di', 'mi', 'ta', 'ka', 'ta', 'ki', 'ta'], ['ta', 'ki', 'ta', 'ta', 'ka', 'di', 'mi', 'ta', 'ka']],
};

/** Syllable to stroke, plus the bass stroke on a sama and on other group starts, per instrument. */
const STROKES: Record<string, { map: Record<string, string>; sama: string; group: string; land: string }> = {
  mridangam: { map: { ta: 'tha', ka: 'ka', di: 'dhi', mi: 'nam', ki: 'ka', ju: 'dhi', na: 'nam', din: 'dhin', gi: 'ka', tom: 'thom' }, sama: 'dhin', group: 'thom', land: 'thom' },
  tabla: { map: { ta: 'na', ka: 'ke', di: 'dhinT', mi: 'na', ki: 'ke', ju: 'tin', na: 'na', din: 'dhinT', gi: 'ge', tom: 'dha' }, sama: 'dha', group: 'ge', land: 'dha' },
  folk: { map: { ta: 'parai', ka: 'thavil_stick', di: 'parai', mi: 'thavil_stick', ki: 'thavil_stick', ju: 'parai', na: 'thavil_stick', din: 'parai', gi: 'thavil_stick', tom: 'thavil_bass' }, sama: 'thavil_bass', group: 'thavil_bass', land: 'thavil_bass' },
};
const FAMILY: Record<string, string> = { mridangam: 'mridangam', tabla: 'tabla', folk: 'folk' };

export function composePerc(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  if (params.style === 'kuthu68') return composeKuthu68(ctx, params, rng);
  if (params.style === 'melam') return composeMelam(ctx, params, rng);
  const style = PERC_STYLES.some((s) => s.id === params.style) ? params.style : 'mridangam';
  const draw = drawOf(params);
  const rr = rng.fork(1), vr = rng.fork(2), hr = rng.fork(3), fr = rng.fork(4);
  const cx = clamp01(params.complexity);
  const tier = cx < 0.25 ? 0 : cx < 0.5 ? 1 : cx < 0.75 ? 2 : 3;
  const { nadai, beats, groups } = ctx.tala;
  const st = STROKES[style];
  const groupsAt = new Set<number>();
  { let b = 0; for (const g of groups) { groupsAt.add(b); b += g; } }
  let hits: Hit[] = [];
  for (const sec of ctx.sections) {
    if (sec.kind === 'alapana') continue;
    const e = effOf(params, sec);
    const firstBeat = Math.ceil(sec.start - EPS);
    for (let b = firstBeat; b < sec.end - EPS; b++) {
      const count = ((b % beats) + beats) % beats;
      const syl = SOLKATTU[nadai]?.[tier === 3 && draw(vr) < 0.4 ? 1 : 0] ?? SOLKATTU[4][0];
      for (let k = 0; k < nadai; k++) {
        const t = b + k / nadai;
        const u = draw(rr);
        if (k === 0 && count === 0) { hits.push({ t, s: st.sama, v: 0.55 + 0.4 * e }); continue; }
        if (k === 0 && groupsAt.has(count)) { hits.push({ t, s: st.group, v: 0.5 + 0.35 * e }); continue; }
        // pulses: the beat itself always; the rest by tier and intensity
        const L = k === 0 ? 0 : tier === 0 ? 9 : k === Math.floor(nadai / 2) ? 1 : tier >= 2 ? 2 : 9;
        const p = L === 0 ? 1 : L === 9 ? 0 : clamp01((e - (L === 1 ? 0.1 : 0.35)) * 2.6);
        if (u >= p) continue;
        hits.push({ t, s: st.map[syl[k % syl.length]] ?? st.map.ta, v: (k === 0 ? 0.55 : 0.38) + 0.35 * e });
      }
    }
  }
  // the last cycle before each section change: a tihai landing on the next sama, or a plain fill if that start is
  // not a sama
  const spans = fillSpans(ctx, () => (tier >= 2 ? beats : Math.max(1, Math.round(beats / 2)))).filter((f) => ctx.sections[f.next - 1].kind !== 'alapana');
  const fills: { from: number; to: number }[] = [];
  for (const f of spans) {
    const e = effOf(params, ctx.sections[f.next - 1]);
    const plan = beatInfo(ctx, f.to).isSama ? tihaiPlan(ctx, f.to, f.to - f.from) : null;
    if (plan) {
      const from = plan.phrases[0][0];
      hits = hits.filter((h) => h.t < from - EPS || h.t >= f.to - EPS);
      const syl = SOLKATTU[nadai]?.[0] ?? SOLKATTU[4][0];
      plan.phrases.forEach((ph, r) => ph.forEach((t, j) => {
        const lastOfPhrase = j === ph.length - 1;
        const s = lastOfPhrase ? (r === 2 ? st.land : st.group) : st.map[syl[j % syl.length]] ?? st.map.ta;
        hits.push({ t, s, v: Math.min(1, 0.5 + 0.3 * e + (lastOfPhrase ? 0.15 : 0) + 0.05 * r) });
      }));
      fills.push({ from, to: f.to });
    } else {
      hits = hits.filter((h) => h.t < f.from - EPS || h.t >= f.to - EPS);
      hits.push(...fillHits(FAMILY[style], f.from, f.to, nadai, e, fr));
      fills.push({ from: f.from, to: f.to });
    }
  }
  // the tihai's last stroke must land exactly, so samas and tihai strokes are never moved
  const inTihai = (t: number) => fills.some((f) => t >= f.from - EPS && t <= f.to + EPS);
  const keep = (t: number) => beatInfo(ctx, t).isSama || inTihai(t);
  const amount = params.level === 'simple' ? 0 : 0.6;
  hits = humanise(hits, grooveFor(ctx), amount, hr, keep).sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : 1));
  return { composer: 'perc', style, notes: [], hits: clip(hits, ctx.length), fills };
}

// ---------------------------------------------------------------------------------------------------------------
// Phase 7b (FEATURES.md F7.2): dappankuthu in 6/8 and Kerala melam. New styles only: the ones above are unchanged.

/**
 * Dappankuthu: each count is a dotted beat of three pulses (tisra; two counts make a 6/8 bar). Layers: thavil
 * bass on every count and on the last pulse of odd counts (dum . ka), parai on the off-pulses, the thavil stick on
 * the middle pulse of even counts, an urumi roar at the top of each bar in bigger sections, and a parai roll in the
 * last bar before a section change. Every stroke sits on the tala's pulse grid.
 */
function composeKuthu68(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const draw = drawOf(params);
  const rr = rng.fork(1), hr = rng.fork(3), fr = rng.fork(4);
  const cx = clamp01(params.complexity);
  const tier = cx < 0.25 ? 0 : cx < 0.5 ? 1 : cx < 0.75 ? 2 : 3;
  const n = ctx.tala.nadai; // three in 6/8; any other nadai keeps its own grid
  const bar = ctx.tala.beats >= 8 ? 4 : ctx.tala.beats;
  let hits: Hit[] = [];
  for (const sec of ctx.sections) {
    if (sec.kind === 'alapana') continue;
    const e = effOf(params, sec);
    for (let b = Math.ceil(sec.start - EPS); b < sec.end - EPS; b++) {
      const odd = b % 2 === 1;
      for (let k = 0; k < n; k++) {
        const t = b + k / n;
        const u = draw(rr);
        if (k === 0) {
          hits.push({ t, s: 'thavil_bass', v: (beatInfo(ctx, t).isSama ? 0.95 : 0.75) * (0.7 + 0.3 * e) });
          if ((b - Math.ceil(sec.start - EPS)) % bar === 0 && tier >= 1 && e >= 0.6) hits.push({ t, s: 'urumi', v: 0.5 + 0.4 * e });
          continue;
        }
        if (k === n - 1 && odd && u < clamp01(0.3 + e)) { hits.push({ t, s: 'thavil_bass', v: 0.55 + 0.3 * e }); continue; }
        if (k === Math.floor(n / 2) && !odd && tier >= 1) { hits.push({ t, s: 'thavil_stick', v: 0.6 + 0.3 * e }); continue; }
        // parai on the off-pulses: more of them with intensity and complexity
        if (u < clamp01(-0.1 + 0.6 * e + 0.25 * tier)) hits.push({ t, s: 'parai', v: (k === 1 ? 0.62 : 0.5) + 0.3 * e });
      }
    }
  }
  const spans = fillSpans(ctx, () => bar);
  const fills: { from: number; to: number }[] = [];
  for (const f of spans) {
    const e = effOf(params, ctx.sections[f.next - 1]);
    hits = hits.filter((h) => h.t < f.from - EPS || h.t >= f.to - EPS);
    hits.push(...fillHits('folk', f.from, f.to, n, e, fr));
    fills.push({ from: f.from, to: f.to });
  }
  const keep = (t: number) => beatInfo(ctx, t).isSama;
  hits = humanise(hits, grooveFor(ctx), params.level === 'simple' ? 0 : 0.4, hr, keep).sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : 1));
  return { composer: 'perc', style: 'kuthu68', notes: [], hits: clip(hits, ctx.length), fills };
}

/** Panchari stage lengths in beats: each stage is half the one before. */
export const PANCHARI = [96, 48, 24, 12, 6] as const;
/** The muri (the closing flourish) after the stages, in beats. */
export const MURI = 6;

/**
 * The panchari stages of a span: five stages of 96, 48, 24, 12 and 6 beats, then a 6-beat muri, scaled so the
 * whole fits [from, to) (a 192-beat span gives exactly those lengths).
 */
export function pancharistages(from: number, to: number): { stages: { from: number; to: number }[]; muri: { from: number; to: number }; unit: number } {
  const unit = (to - from) / (PANCHARI.reduce((a, b) => a + b, 0) + MURI);
  const stages: { from: number; to: number }[] = [];
  let t = from;
  for (const len of PANCHARI) { stages.push({ from: t, to: t + len * unit }); t += len * unit; }
  return { stages, muri: { from: t, to }, unit };
}

/**
 * Kerala melam in panchari stages: each stage plays four cycles of six aksharas, so the strokes double in speed
 * from stage to stage. Chenda valamthala (bass) on the cycle's first and fourth aksharas, ilathalam on every
 * akshara (open at the cycle's start), chenda edamthala rolls filling each akshara more densely with intensity.
 * The muri: a three-times phrase ending on the last stroke. Sections that are not big enough for the stages
 * (under 24 beats) play the fastest stage throughout.
 */
function composeMelam(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const draw = drawOf(params);
  const rr = rng.fork(1);
  const cx = clamp01(params.complexity);
  const n = ctx.tala.nadai;
  const hits: Hit[] = [];
  const fills: { from: number; to: number }[] = [];
  const stage = (from: number, to: number, e: number) => {
    const a = (to - from) / 24; // akshara length
    const sub = Math.max(1, Math.min(n, Math.round(a * n)));
    for (let i = 0; i < 24; i++) {
      const t = from + i * a;
      const ak = i % 6;
      if (ak === 0 || ak === 3) hits.push({ t, s: 'chenda_low', v: (ak === 0 ? 0.85 : 0.7) * (0.75 + 0.25 * e) });
      hits.push({ t, s: ak === 0 ? 'ilathalam' : 'ilathalam_closed', v: 0.5 + 0.3 * e });
      for (let j = 0; j < sub; j++) {
        const u = draw(rr);
        if (j > 0 && u >= clamp01(0.25 + 0.5 * e + 0.3 * cx)) continue;
        hits.push({ t: t + (j * a) / sub, s: 'chenda', v: (j === 0 ? 0.7 : 0.5) + 0.25 * e });
      }
    }
  };
  for (const sec of ctx.sections) {
    if (sec.kind === 'alapana') continue;
    const e = effOf(params, sec);
    const len = sec.end - sec.start;
    if (len < 24 - EPS) { for (let t = sec.start; t + 6 <= sec.end + EPS; t += 6) stage(t, t + 6, e); continue; }
    const plan = pancharistages(sec.start, sec.end);
    for (const st of plan.stages) stage(st.from, st.to, e);
    // the muri: one phrase three times with equal gaps (3p + 2g pulses), its last stroke on the final pulse
    const m = plan.muri;
    const R = Math.round((m.to - m.from) * n);
    const tih = solveTihai(R) ?? { p: Math.max(1, Math.floor(R / 3)), g: 0 };
    const from = m.to - (3 * tih.p + 2 * tih.g) / n;
    for (let k = 0; k < 3; k++) for (let j = 0; j < tih.p; j++) {
      const t = from + (k * (tih.p + tih.g) + j) / n;
      const end = k === 2 && j === tih.p - 1;
      hits.push({ t, s: end || j === 0 ? 'chenda_low' : 'chenda', v: Math.min(1, 0.65 + 0.1 * k + 0.25 * e) });
      if (end) hits.push({ t, s: 'ilathalam', v: 0.9 });
    }
    fills.push({ from: m.from, to: m.to });
  }
  // every stroke on the tala's pulse grid (stages of a section that is not 192 beats long fall between pulses)
  const seen = new Set<string>();
  const out = hits.map((h) => ({ ...h, t: Math.round(h.t * n) / n })).filter((h) => {
    const k = `${h.t}|${h.s}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  out.sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : 1));
  return { composer: 'perc', style: 'melam', notes: [], hits: clip(out, ctx.length), fills };
}
