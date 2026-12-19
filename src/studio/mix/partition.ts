// 3.0 (Phase 11): splitting a project's tracks into groups that can be rendered in separate offline contexts and summed.
// Summing is exact only where everything after the split is linear (gains, pans, the convolution Room and the Echo):
// tracks that meet in a bus with insert effects (compressors, saturation...), or in one further down, or that are
// linked by a sidechain, must render together. The master chain always runs once, on the sum.
import type { Project } from '../model';
import { buildPlan } from './plan';

/** Rough cost of rendering a track, for balancing the groups. */
function weight(p: Project, id: string): number {
  const t = p.tracks.find((x) => x.id === id);
  if (!t) return 0;
  let notes = 0, audio = 0;
  for (const r of t.regions) { notes += (r.notes?.length ?? 0) + (r.hits?.length ?? 0); if (r.audio) audio += r.length; }
  return 1 + (t.inserts?.length ?? 0) * 2 + notes / 150 + audio / 64 + (t.patch?.engine === 'sampler' ? 1 : 0);
}

/**
 * Groups of track ids for parallel rendering, at most `max` of them, balanced by cost. Null when the project cannot
 * be split (one group, or a sidechain into the master inserts).
 */
export function partitionTracks(p: Project, max: number): string[][] | null {
  if (max < 2) return null;
  const plan = buildPlan(p);
  if (plan.nodes.master.sidechains.length) return null;
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  // a bus is non-linear if it, or any bus after it, has insert effects, or a sidechain listens to it
  const keys = new Set(plan.order.flatMap((id) => plan.nodes[id].sidechains.map((s) => s.from)));
  const nonlinear = new Map<string, boolean>();
  const isNonlinear = (id: string | null | undefined, guard = 0): boolean => {
    if (!id || id === 'master' || guard > 64) return false;
    const n = plan.nodes[id];
    if (!n || n.kind === 'return' || n.kind === 'track') return false;
    if (nonlinear.has(id)) return nonlinear.get(id)!;
    const v = n.inserts.length > 0 || keys.has(id) || isNonlinear(n.output, guard + 1);
    nonlinear.set(id, v);
    return v;
  };
  for (const id of plan.order) {
    const n = plan.nodes[id];
    if (n.kind !== 'track' && n.kind !== 'aux' && n.kind !== 'group') continue;
    if (isNonlinear(n.output)) union(id, n.output!);
    for (const s of n.sends) if (isNonlinear(s.to)) union(id, s.to);
    for (const sc of n.sidechains) union(id, sc.from);
  }
  const comps = new Map<string, string[]>();
  for (const t of p.tracks) {
    if (!t.regions.length && !t.freeze) continue;
    const r = find(t.id);
    comps.set(r, [...(comps.get(r) ?? []), t.id]);
  }
  if (comps.size < 2) return null;
  // longest-processing-time first: biggest component into the lightest group
  const items = [...comps.values()].map((ids) => ({ ids, w: ids.reduce((a, id) => a + weight(p, id), 0) })).sort((a, b) => b.w - a.w || a.ids[0].localeCompare(b.ids[0]));
  const groups = Array.from({ length: Math.min(max, items.length) }, () => ({ ids: [] as string[], w: 0 }));
  for (const it of items) {
    let g = groups[0];
    for (const x of groups) if (x.w < g.w) g = x;
    g.ids.push(...it.ids);
    g.w += it.w;
  }
  return groups.filter((g) => g.ids.length).map((g) => g.ids);
}
