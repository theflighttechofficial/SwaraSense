// Writing automation from the mixer while the song plays, and drawing lanes by hand. Pure functions on a lane (a
// sorted list of {t: beat, v: value}), so the store keeps one undo step per gesture and the tests need no audio.
//   touch  writes while a control is held; on release the lane glides back to what was there before
//   latch  writes from the first touch and keeps the last value until playback stops
//   read   plays the lane and writes nothing
import type { AutoPoint } from '../model';
import { autoValue } from '../compile';

export type WriteMode = 'read' | 'touch' | 'latch';

export interface WriteState {
  /** where this pass of writing started, and the last beat and value written */
  from: number;
  last: number;
  lastV: number;
  /** the lane before the gesture, to glide back to on a touch release */
  before: AutoPoint[];
}

/** Points closer than this (beats) with nearly the same value are merged, so a slow fader move stays a short lane. */
const MIN_GAP = 1 / 16;

const sorted = (pts: AutoPoint[]) => [...pts].sort((a, b) => a.t - b.t);

/**
 * Write `v` at `beat`. The points the gesture passes over are replaced. A new gesture (or a jump back, as at a loop
 * wrap) starts with the old value just before the first written point, so the lane steps rather than ramps into it.
 */
export function writePoint(lane: AutoPoint[], st: WriteState | null, beat: number, v: number, fallback: number): { lane: AutoPoint[]; st: WriteState } {
  if (!st || beat < st.last - 1e-6) {
    const before = st?.before ?? lane;
    const old = autoValue(lane, beat, fallback);
    const kept = lane.filter((p) => Math.abs(p.t - beat) > 1e-6 && Math.abs(p.t - (beat - 0.01)) > 1e-6);
    const pts = sorted([...kept, ...(beat > 0.01 ? [{ t: beat - 0.01, v: old }] : []), { t: beat, v }]);
    return { lane: pts, st: { from: beat, last: beat, lastV: v, before } };
  }
  // replace what lies between the last written point and here
  let pts = lane.filter((p) => p.t <= st.last + 1e-6 || p.t > beat + 1e-6);
  const lastIdx = pts.findIndex((p) => Math.abs(p.t - st.last) < 1e-6);
  const prev = lastIdx > 0 ? pts[lastIdx - 1] : null;
  // thin: a point close to the last one on a straight line replaces it
  if (lastIdx >= 0 && beat - st.last < MIN_GAP && prev && prev.t >= st.from - 1e-6 && Math.abs(v - st.lastV) < 0.02 * Math.max(1, Math.abs(v))) {
    pts = pts.filter((_, i) => i !== lastIdx);
  }
  pts = sorted([...pts.filter((p) => Math.abs(p.t - beat) > 1e-6), { t: beat, v }]);
  return { lane: pts, st: { ...st, last: beat, lastV: v } };
}

/** A touch is released at `beat`: the lane glides back (over `glide` beats) to what it was before the gesture. */
export function endTouch(lane: AutoPoint[], st: WriteState, beat: number, fallback: number, glide = 0.25): AutoPoint[] {
  const to = beat + glide;
  const back = autoValue(st.before, to, fallback);
  const pts = lane.filter((p) => p.t <= beat + 1e-6 || p.t > to + 1e-6);
  return sorted([...pts.filter((p) => Math.abs(p.t - to) > 1e-6), { t: to, v: back }]);
}

/** Playback stops at `beat` while latched: the last value is held from the last written point to there. */
export function endLatch(lane: AutoPoint[], st: WriteState, beat: number): AutoPoint[] {
  if (beat <= st.last + 1e-6) return lane;
  const pts = lane.filter((p) => p.t <= st.last + 1e-6 || p.t > beat + 1e-6);
  return sorted([...pts, { t: beat, v: st.lastV }]);
}

/** Freehand drawing: the points of a stroke (beat, value pairs in any order) replace the lane between its ends. */
export function drawStroke(lane: AutoPoint[], stroke: AutoPoint[]): AutoPoint[] {
  if (!stroke.length) return lane;
  const s = sorted(stroke);
  const a = s[0].t, b = s[s.length - 1].t;
  const thinned: AutoPoint[] = [];
  for (const p of s) {
    const q = thinned[thinned.length - 1];
    if (q && p.t - q.t < MIN_GAP / 2) { thinned[thinned.length - 1] = p; continue; }
    thinned.push(p);
  }
  return sorted([...lane.filter((p) => p.t < a - 1e-6 || p.t > b + 1e-6), ...thinned]);
}

/** A straight ramp from (a, va) to (b, vb) replaces the lane between a and b. */
export function ramp(lane: AutoPoint[], a: number, va: number, b: number, vb: number): AutoPoint[] {
  const [lo, hi] = a <= b ? [{ t: a, v: va }, { t: b, v: vb }] : [{ t: b, v: vb }, { t: a, v: va }];
  return sorted([...lane.filter((p) => p.t < lo.t - 1e-6 || p.t > hi.t + 1e-6), lo, ...(hi.t - lo.t > 1e-6 ? [hi] : [])]);
}
