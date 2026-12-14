// Indian percussion (FEATURES.md F6.6): mridangam, tabla or folk drums playing solkattu syllable groups on the
// nadai's pulses (ta ki ta, ta ka di mi, ta ka ta ki ta...), bass strokes on the tala's angas, and a tihai that
// lands on the sama of the next section. Intensity: velocity and how many pulses sound; complexity: more pulses,
// varied groupings and longer tihais.
import type { Rng } from '../../generate/rng';
import type { Hit } from '../../generate/types';
import { beatInfo, type MusicalContext } from '../context';
import { fillHits, grooveFor, humanise, tihaiPlan } from '../groove';
import type { PlayerParams, TrackPart } from '../part';
import { clamp01, clip, drawOf, effOf, EPS } from './common';
import { fillSpans } from './drums';

export const PERC_STYLES = [
  { id: 'mridangam', label: 'Mridangam' },
  { id: 'tabla', label: 'Tabla' },
  { id: 'folk', label: 'Folk drums (parai, thavil)' },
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
