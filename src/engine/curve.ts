// Gamaka curves on audio parameters.
import { CURVE_RATE } from '../generate/gamaka';

/**
 * Lets a parameter follow values given at CURVE_RATE, from second `t` on. Nothing may be scheduled on it before that.
 * Chromium (seen in 159, not yet in 130) leaves out a curve that comes after another event when the sound starts later
 * than the curve, as the players of an ensemble do, and nearly always on a buffer source, which reads its pitch once a
 * block. The note would stay where its curve begins: a slide would never leave the swara it comes from.
 */
export function followCurve(param: AudioParam, values: Float32Array, t: number): void {
  param.setValueCurveAtTime(values, t, Math.max(0.01, (values.length - 1) / CURVE_RATE));
}
