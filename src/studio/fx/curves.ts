// Pure DSP for the instrument effects: wave-shaper transfer curves and generated reverb impulse responses.
// No Web Audio here, so everything is tested in Node and the same input always gives the same output.

export type ShapeKind = 'overdrive' | 'distortion' | 'fuzz' | 'preamp' | 'power' | 'tape';

const CURVE_LEN = 4096;
const curveCache = new Map<string, Float32Array<ArrayBuffer>>();

/** Input gain (before clipping) for a shape at drive 0..1. */
export function shapeGain(kind: ShapeKind, drive: number): number {
  const d = Math.max(0, Math.min(1, drive));
  switch (kind) {
    case 'overdrive': return 1 + 40 * d * d;
    case 'distortion': return 2 + 120 * d * d;
    case 'fuzz': return 6 + 400 * d * d;
    case 'preamp': return 1 + 60 * d * d;
    case 'power': return 1 + 5 * d;
    case 'tape': return 1 + 3 * d;
  }
}

function shape(kind: ShapeKind, u: number): number {
  switch (kind) {
    case 'overdrive': return Math.tanh(u + 0.25) - Math.tanh(0.25); // soft and asymmetric: even and odd harmonics
    case 'preamp': return Math.tanh(u + 0.1) - Math.tanh(0.1);
    case 'distortion': { // hard clip with a smooth cubic knee: mostly odd harmonics, harsher than tanh
      const a = Math.abs(u);
      return Math.sign(u) * (a < 1 ? 1.5 * a - 0.5 * a * a * a : 1);
    }
    case 'fuzz': { // gated, asymmetric hard clip: square-like, sputters as the note dies away
      const g = Math.sign(u) * Math.max(0, Math.abs(u) - 0.03);
      return g > 0 ? Math.min(0.6, g) / 0.6 : Math.max(-1, g);
    }
    case 'power': return Math.tanh(u);
    case 'tape': return Math.tanh(u) * 0.9 + 0.1 * u / (1 + Math.abs(u));
  }
}

/**
 * Transfer curve for a WaveShaperNode: input -1..1 times the shape's gain, through its clipping function, scaled so
 * the curve spans -1..1. The drive is quantised to 64 steps so curves can be shared.
 */
export function shaperCurve(kind: ShapeKind, drive: number): Float32Array<ArrayBuffer> {
  const q = Math.round(Math.max(0, Math.min(1, drive)) * 64);
  const key = `${kind}:${q}`;
  let c = curveCache.get(key);
  if (!c) {
    const k = shapeGain(kind, q / 64);
    c = new Float32Array(CURVE_LEN) as Float32Array<ArrayBuffer>;
    let peak = 0;
    for (let i = 0; i < CURVE_LEN; i++) {
      const x = (i / (CURVE_LEN - 1)) * 2 - 1;
      c[i] = shape(kind, k * x);
      peak = Math.max(peak, Math.abs(c[i]));
    }
    if (peak > 0) for (let i = 0; i < CURVE_LEN; i++) c[i] /= peak;
    curveCache.set(key, c);
  }
  return c;
}

/**
 * RMS of a sine of RMS `rms` after a shaper curve, as a WaveShaperNode plays it (input clamped to -1..1, linear
 * interpolation between curve points). Used to level-match the drive and amp stages.
 */
export function shapedRms(curve: Float32Array, rms: number): number {
  const n = curve.length, a = rms * Math.SQRT2, N = 256;
  let s = 0;
  for (let i = 0; i < N; i++) {
    const x = Math.max(-1, Math.min(1, a * Math.sin((2 * Math.PI * (i + 0.5)) / N)));
    const pos = ((x + 1) / 2) * (n - 1);
    const k = Math.min(n - 2, Math.floor(pos));
    const y = curve[k] + (pos - k) * (curve[k + 1] - curve[k]);
    s += y * y;
  }
  return Math.sqrt(s / N);
}

/** |x|, for the auto-wah's envelope follower (full-wave rectifier). */
export function absCurve(): Float32Array<ArrayBuffer> {
  let c = curveCache.get('abs');
  if (!c) {
    c = new Float32Array(1025) as Float32Array<ArrayBuffer>;
    for (let i = 0; i < c.length; i++) c[i] = Math.abs((i / (c.length - 1)) * 2 - 1);
    curveCache.set('abs', c);
  }
  return c;
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type ReverbType = 'room' | 'hall' | 'plate' | 'spring';

const irCache = new Map<string, [Float32Array, Float32Array]>();

/**
 * Stereo impulse response for a reverb type, decaying by 60 dB over `decay` seconds, with damping set by `tone`
 * (0 dark, 1 bright). Room and hall have early reflections; the plate is dense from the start and bright; the spring
 * is a train of dispersive chirps. Scaled to unit energy per channel so the mix control sets the wet level.
 */
export function reverbIR(type: ReverbType, decay: number, tone: number, sr: number): [Float32Array, Float32Array] {
  const d = Math.max(0.2, Math.min(8, decay)), tn = Math.max(0, Math.min(1, tone));
  const key = `${type}|${d.toFixed(2)}|${tn.toFixed(2)}|${sr}`;
  const hit = irCache.get(key);
  if (hit) return hit;
  const len = Math.max(1, Math.min(Math.round(sr * 9.5), Math.round(sr * (d * 1.3 + 0.05))));
  const out: [Float32Array, Float32Array] = [new Float32Array(len), new Float32Array(len)];
  // exp(-k60 t) would reach -60 dB at t = decay, but the damping (highs dying first) steepens the full-band decay by
  // about a fifth, so the envelope is slowed by 1.2 to make the measured reverb time match the setting
  const k60 = 6.9078 / (d * 1.2);
  for (let c = 0; c < 2; c++) {
    const r = rng(1009 + c * 7919 + Math.round(d * 100) * 13 + ['room', 'hall', 'plate', 'spring'].indexOf(type) * 104729);
    const x = out[c];
    if (type === 'spring') {
      // a spring tank: chirps (high to low) repeating every ~35 ms, each one quieter, plus a little diffuse noise
      const period = (c ? 0.0371 : 0.0333), chirp = 0.026;
      for (let m = 0; ; m++) {
        const t0 = 0.004 + m * period;
        const a = Math.exp(-k60 * t0);
        if (a < 1e-3 || t0 >= len / sr) break;
        const n0 = Math.round(t0 * sr), nl = Math.round(chirp * sr);
        const f1 = 3800 * (0.6 + 0.4 * tn), f2 = 280;
        let ph = r() * Math.PI * 2;
        for (let i = 0; i < nl && n0 + i < len; i++) {
          const u = i / nl;
          const f = f1 * Math.pow(f2 / f1, u);
          ph += (2 * Math.PI * f) / sr;
          x[n0 + i] += a * Math.sin(ph) * Math.sin(Math.PI * u) * (m % 2 ? -1 : 1);
        }
      }
      for (let i = 0; i < len; i++) x[i] += (r() * 2 - 1) * 0.08 * Math.exp(-k60 * (i / sr));
    } else {
      const build = type === 'hall' ? 0.06 : type === 'room' ? 0.015 : 0.003; // diffuse build-up time
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        // damping: high frequencies die sooner; the plate stays brighter
        // one-pole coefficient: about 0.95 is open (above 10 kHz at 44.1 kHz), 0.03 is about 200 Hz
        const bright = type === 'plate' ? 0.75 + 0.22 * tn : 0.45 + 0.45 * tn;
        const cut = Math.max(0.03, bright * Math.exp(-t * (1.6 - tn) / d * 2.2));
        lp += cut * ((r() * 2 - 1) - lp);
        const env = Math.exp(-k60 * t) * Math.min(1, t / build);
        x[i] = lp * env;
      }
      if (type !== 'plate') {
        // early reflections: a few discrete echoes off walls before the diffuse tail
        const taps = type === 'room' ? [0.0047, 0.0089, 0.0131, 0.0173, 0.0229, 0.0281] : [0.0191, 0.0277, 0.0353, 0.0431, 0.0547, 0.0683];
        taps.forEach((tt, j) => {
          const i = Math.round((tt + (c ? 0.0011 * (j + 1) : 0)) * sr);
          if (i < len) x[i] += (j % 2 ? -1 : 1) * 0.9 * Math.exp(-k60 * tt) * (1 - j * 0.1);
        });
      }
    }
    let e = 0;
    for (let i = 0; i < len; i++) e += x[i] * x[i];
    const s = e > 0 ? 1 / Math.sqrt(e) : 1;
    for (let i = 0; i < len; i++) x[i] *= s;
  }
  if (irCache.size > 24) irCache.delete(irCache.keys().next().value!);
  irCache.set(key, out);
  return out;
}
