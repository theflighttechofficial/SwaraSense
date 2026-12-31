// Transitions player: what happens between sections. A build (snare or drum roll getting denser) and a riser into
// a bigger section, a crash on the next downbeat, and an impact into a drop. Only in the last bar before a section
// change, plus the hits on the change itself.
import type { Rng } from '../../generate/rng';
import type { Hit } from '../../generate/types';
import { fillHits } from '../groove';
import type { MusicalContext } from '../context';
import type { PlayerParams, TrackPart } from '../part';
import { clamp01, clip, effOf } from './common';
import { fillSpans } from './drums';

export const FILL_STYLES = [
  { id: 'kit', label: 'Drum kit builds' },
  { id: 'electronic', label: 'Electronic builds' },
  { id: 'epic', label: 'Cinematic hits' },
  { id: 'folk', label: 'Folk drum rolls' },
] as const;

export function composeFills(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const style = FILL_STYLES.some((s) => s.id === params.style) ? params.style : 'kit';
  const fr = rng.fork(1);
  const cx = clamp01(params.complexity);
  const hits: Hit[] = [];
  const fills: { from: number; to: number }[] = [];
  const spans = fillSpans(ctx, () => (cx < 0.5 ? 2 : 4));
  for (const f of spans) {
    const cur = ctx.sections[f.next - 1], nx = ctx.sections[f.next];
    const e = effOf(params, cur);
    const lift = nx.energy - cur.energy;
    if (lift > 0.05 && e > 0.2) {
      // a build into a bigger section: a roll that gets denser and louder, a riser under it
      hits.push(...fillHits(style, f.from, f.to, ctx.tala.nadai, e, fr));
      if (lift > 0.15 || nx.kind === 'drop') hits.push({ t: f.from, s: 'riser', v: 0.5 + 0.4 * e });
      fills.push({ from: f.from, to: f.to });
    }
    if (e > 0.15) hits.push({ t: f.to, s: style === 'epic' ? 'boom' : 'crash', v: Math.min(1, 0.45 + 0.4 * e + Math.max(0, lift)) });
    if (nx.kind === 'drop' || nx.energy >= 0.95) hits.push({ t: f.to, s: 'impact', v: 0.85 });
  }
  // a loop has no next section: it leads back into its own start (composer version 4)
  if ((params.version ?? 3) >= 4 && ctx.sections.length === 1) {
    const sec = ctx.sections[0], e = effOf(params, sec), from = Math.max(sec.start, sec.end - (cx < 0.5 ? 1 : 2));
    if (e > 0.2) { hits.push(...fillHits(style, from, sec.end, ctx.tala.nadai, e, fr)); fills.push({ from, to: sec.end }); }
  }
  hits.sort((a, b) => a.t - b.t || (a.s < b.s ? -1 : 1));
  return { composer: 'fills', style, notes: [], hits: clip(hits, ctx.length), fills };
}
