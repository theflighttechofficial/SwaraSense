// MIDI controller lanes (Phase 8): a region's pitch bend, mod wheel, expression, sustain pedal and aftertouch as
// absolute-beat automation for the track, plus the sustain pedal's effect on note lengths. Pure: the engine schedules
// the lanes (live and offline share one scheduler), compile.ts applies the pedal, the MIDI exporter writes both.
import type { AutoPoint, CcLane, Region, StudioNote, Track } from './model';

/** Value of each lane when nothing is written: no bend, no modulation, full expression, pedal up. */
export const CC_DEFAULT: Record<CcLane, number> = { pb: 0, mod: 0, expr: 1, sus: 0, at: 0 };

/** Pitch-bend range in semitones (the patch's `bend.range`, 2 by default, as on most synths). */
export function bendRange(t: Pick<Track, 'patch'>): number {
  const v = t.patch?.params['bend.range'];
  return typeof v === 'number' && v > 0 ? Math.min(24, v) : 2;
}

const sorted = (pts: AutoPoint[]) => [...pts].sort((a, b) => a.t - b.t);

/**
 * One lane of a track in absolute beats, or null when no region writes it. Inside a region the points are linear
 * ramps (the first value holds from the region start, the last to its end); outside, the lane rests at its default.
 */
export function trackLane(t: Track, lane: CcLane): AutoPoint[] | null {
  const def = CC_DEFAULT[lane];
  const out: AutoPoint[] = [];
  const regions = t.regions.filter((r) => r.cc?.[lane]?.length).sort((a, b) => a.start - b.start);
  if (!regions.length) return null;
  for (const r of regions) {
    const pts = sorted(r.cc![lane]!).filter((p) => p.t >= 0 && p.t <= r.length);
    if (!pts.length) continue;
    const end = r.start + r.length;
    out.push({ t: r.start, v: def }, { t: r.start, v: pts[0].v });
    for (const p of pts) out.push({ t: r.start + p.t, v: p.v });
    out.push({ t: end, v: pts[pts.length - 1].v }, { t: end, v: def });
  }
  return out.length ? out : null;
}

/** Sustain pedal down (value 0.5 or more) at region beat t, from the region's own `sus` lane (steps, not ramps). */
function pedalDown(pts: AutoPoint[], t: number): boolean {
  let v = 0;
  for (const p of pts) { if (p.t <= t + 1e-9) v = p.v; else break; }
  return v >= 0.5;
}

/**
 * Notes held by the region's sustain-pedal lane: a note that ends while the pedal is down rings until the pedal is
 * lifted (or the region ends). Notes are unchanged when the region has no pedal lane.
 */
export function sustainNotes(r: Pick<Region, 'cc' | 'length'>, notes: StudioNote[]): StudioNote[] {
  const pts = r.cc?.sus?.length ? sorted(r.cc.sus) : null;
  if (!pts) return notes;
  const lift = (t: number): number => {
    for (const p of pts) if (p.t > t + 1e-9 && p.v < 0.5) return p.t;
    return r.length;
  };
  return notes.map((n) => {
    const end = n.t + n.d;
    if (!pedalDown(pts, end - 1e-6)) return n;
    return { ...n, d: Math.max(n.d, lift(end - 1e-6) - n.t) };
  });
}
