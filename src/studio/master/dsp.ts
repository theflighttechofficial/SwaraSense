// 3.0 (Phase 11): the mastering assistant's signal processing and measurement. Pure functions and classes over
// Float32Arrays, with no Web Audio, DOM or React: the same code runs in the live AudioWorklet, in the export worker and
// in Vitest under Node, so what is heard while playing is what is exported.
//
// Chain, in order: corrective EQ (low shelf, one peak, high shelf, each at most ±6 dB) -> three-band glue compression
// (Linkwitz-Riley crossovers at 200 Hz and 3 kHz) -> warmth (gentle saturation) -> stereo width (mid/side) -> input gain
// (the loudness fit) -> true-peak limiter (4x oversampled detection, look-ahead). Everything before the gain is "pre":
// the fit only moves the gain, so finding the loudness is a few cheap limiter passes over one pre-processed buffer.
//
// Loudness follows ITU-R BS.1770-4 (K-weighting, 400 ms blocks with 75% overlap, absolute and relative gates) and
// EBU Tech 3341 short-term loudness (3 s windows). True peak uses a 4x polyphase FIR interpolator (48 taps,
// Kaiser-windowed sinc, BS.1770-4 Annex 2 method; the coefficients are our own design, not the Annex's table).

export type Character = 'transparent' | 'warm' | 'punchy' | 'clean';
export const CHARACTERS: { id: Character; name: string; hint: string }[] = [
  { id: 'transparent', name: 'Transparent', hint: 'Light touch: half-strength EQ fixes, very gentle glue, nothing coloured' },
  { id: 'warm', name: 'Warm', hint: 'Slightly darker top, fuller low end, soft saturation and a slow glue' },
  { id: 'punchy', name: 'Punchy', hint: 'Drums and bass forward: slower attack lets transients through, firmer low-band glue' },
  { id: 'clean', name: 'Clean', hint: 'EQ fixes and the limiter only, no glue or saturation' },
];

export interface GlueBand { thr: number; ratio: number }

/** The assistant's settings, as stored in Project.master.assistant (an optional field; no schema change). */
export interface AssistantSettings {
  on: boolean;
  character: Character;
  /** integrated loudness target, LUFS */
  target: number;
  /** true-peak ceiling, dBTP */
  ceiling: number;
  /** gain into the limiter, dB (found by the loudness fit) */
  gainDb: number;
  /** corrective EQ, dB (each within ±6) and the peak's frequency */
  eq: { low: number; mid: number; midHz: number; high: number };
  /** glue per band (low, mid, high): threshold in dBFS before the gain, and ratio (1 = off) */
  glue: [GlueBand, GlueBand, GlueBand];
  /** saturation amount 0..1 */
  warmth: number;
  /** side level (1 = unchanged) */
  width: number;
  /** A/B: gain (dB) for the unmastered signal so it plays as loud as the master */
  matchDb: number;
  /** what the last analysis measured (for the panel) */
  analysis?: AnalysisSummary;
}

export interface AnalysisSummary {
  lufs: number; shortMax: number; truePeak: number; correlation: number; widthDb: number;
  /** octave-band deviation from the target curve (dB, + = too loud), bands BAND_HZ */
  deviation: number[];
  /** loudness and true peak after mastering */
  outLufs: number; outTruePeak: number;
}

export const BAND_HZ = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -120);
const lin = (d: number) => Math.pow(10, d / 20);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

// ------------------------------------------------------------------------------------------------ biquads

/** Transposed direct form II biquad, one channel. */
export class Biquad {
  b0 = 1; b1 = 0; b2 = 0; a1 = 0; a2 = 0;
  private z1 = 0; private z2 = 0;
  static make(type: 'lowshelf' | 'highshelf' | 'peaking' | 'lowpass' | 'highpass' | 'bandpass', f: number, sr: number, q = Math.SQRT1_2, gainDb = 0): Biquad {
    const b = new Biquad();
    b.set(type, f, sr, q, gainDb);
    return b;
  }
  set(type: 'lowshelf' | 'highshelf' | 'peaking' | 'lowpass' | 'highpass' | 'bandpass', f: number, sr: number, q = Math.SQRT1_2, gainDb = 0): void {
    const w = (2 * Math.PI * Math.min(f, sr * 0.49)) / sr;
    const cw = Math.cos(w), sw = Math.sin(w);
    const A = Math.pow(10, gainDb / 40);
    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
    if (type === 'lowpass' || type === 'highpass' || type === 'bandpass' || type === 'peaking') {
      const alpha = sw / (2 * q);
      if (type === 'lowpass') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; }
      else if (type === 'highpass') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; }
      else if (type === 'bandpass') { b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; }
      else { b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cw; a2 = 1 - alpha / A; }
    } else {
      // shelves with slope S = 1
      const alpha = (sw / 2) * Math.SQRT2;
      const s = 2 * Math.sqrt(A) * alpha;
      if (type === 'lowshelf') {
        b0 = A * (A + 1 - (A - 1) * cw + s); b1 = 2 * A * (A - 1 - (A + 1) * cw); b2 = A * (A + 1 - (A - 1) * cw - s);
        a0 = A + 1 + (A - 1) * cw + s; a1 = -2 * (A - 1 + (A + 1) * cw); a2 = A + 1 + (A - 1) * cw - s;
      } else {
        b0 = A * (A + 1 + (A - 1) * cw + s); b1 = -2 * A * (A - 1 + (A + 1) * cw); b2 = A * (A + 1 + (A - 1) * cw - s);
        a0 = A + 1 - (A - 1) * cw + s; a1 = 2 * (A - 1 - (A + 1) * cw); a2 = A + 1 - (A - 1) * cw - s;
      }
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  tick(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
  reset(): void { this.z1 = 0; this.z2 = 0; }
}

// ------------------------------------------------------------------------------------------------ true peak

const OS = 4, TAPS = 48, PER = TAPS / OS;
/** 4x interpolation filter: Kaiser-windowed sinc (beta 7), each phase normalised to unity DC gain. */
const FIR: Float64Array[] = (() => {
  const bessel0 = (x: number) => { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / (2 * k)) ** 2; s += t; } return s; };
  const beta = 7, mid = (TAPS - 1) / 2;
  const h = new Float64Array(TAPS);
  for (let n = 0; n < TAPS; n++) {
    const x = (n - mid) / OS;
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const r = (n - mid) / mid;
    h[n] = sinc * bessel0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / bessel0(beta);
  }
  const phases: Float64Array[] = [];
  for (let k = 0; k < OS; k++) {
    const p = new Float64Array(PER);
    let s = 0;
    for (let m = 0; m < PER; m++) { p[m] = h[k + OS * m]; s += p[m]; }
    for (let m = 0; m < PER; m++) p[m] /= s;
    phases.push(p);
  }
  return phases;
})();

/** The largest gain any interpolation phase can have: sum of |taps|. */
const FIR_BOUND = Math.max(...FIR.map((p) => p.reduce((a, b) => a + Math.abs(b), 0)));

/** Streaming 4x true-peak detector for one channel: push a sample, get the largest magnitude (sampled or interpolated) near it. */
export class PeakDetector {
  // the last PER samples, written twice so the newest window is always contiguous: hist[pos + 1 .. pos + PER]
  private hist = new Float64Array(2 * PER);
  private pos = 0;
  /** consecutive samples whose magnitude times the interpolator's gain bound stays under `quiet` */
  private calm = 0;
  /** detection delay in input samples (the interpolated values lie between input samples n-6 and n-5) */
  static readonly DELAY = 6;
  /**
   * Push a sample. With `quiet` set, when the last 12 samples are all too small for any interpolated value to reach
   * it, the interpolation is skipped and only the sample values are returned (they are then below `quiet` as well).
   */
  push(x: number, quiet = 0): number {
    const h = this.hist, pos = this.pos;
    h[pos] = x; h[pos + PER] = x;
    this.pos = pos + 1 === PER ? 0 : pos + 1;
    const newest = pos + PER;
    // the phases sit between input samples (offsets 1/8, 3/8, 5/8, 7/8), so the two samples they lie between count too
    const a = Math.abs(h[newest - 5]), b = Math.abs(h[newest - 6]);
    let best = a > b ? a : b;
    if (quiet > 0) {
      this.calm = Math.abs(x) * FIR_BOUND < quiet ? this.calm + 1 : 0;
      if (this.calm >= PER) return best;
    }
    for (let k = 0; k < OS; k++) {
      const p = FIR[k];
      let acc = 0;
      for (let m = 0; m < PER; m++) acc += p[m] * h[newest - m];
      const v = acc < 0 ? -acc : acc;
      if (v > best) best = v;
    }
    return best;
  }
}

/** True peak of channels (dBTP): the largest of the sample peaks and the 4x interpolated values. */
export function truePeakDb(channels: Float32Array[]): number {
  let tp = 0;
  for (const c of channels) {
    const d = new PeakDetector();
    for (let i = 0; i < c.length; i++) {
      const a = Math.abs(c[i]);
      if (a > tp) tp = a;
      const p = d.push(c[i], tp);
      if (p > tp) tp = p;
    }
    for (let i = 0; i < PER; i++) { const p = d.push(0); if (p > tp) tp = p; }
  }
  return db(tp);
}

// ------------------------------------------------------------------------------------------------ loudness

function kWeightChain(sr: number): [Biquad, Biquad] {
  // BS.1770 pre-filter (high shelf) and RLB filter (high pass), recomputed for the sample rate
  const shelf = new Biquad();
  {
    const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
    const K = Math.tan((Math.PI * f0) / sr), Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
    const a0 = 1 + K / Q + K * K;
    shelf.b0 = (Vh + (Vb * K) / Q + K * K) / a0; shelf.b1 = (2 * (K * K - Vh)) / a0; shelf.b2 = (Vh - (Vb * K) / Q + K * K) / a0;
    shelf.a1 = (2 * (K * K - 1)) / a0; shelf.a2 = (1 - K / Q + K * K) / a0;
  }
  const hp = new Biquad();
  {
    const f0 = 38.13547087602444, Q = 0.5003270373238773;
    const K = Math.tan((Math.PI * f0) / sr);
    const a0 = 1 + K / Q + K * K;
    hp.b0 = 1; hp.b1 = -2; hp.b2 = 1; hp.a1 = (2 * (K * K - 1)) / a0; hp.a2 = (1 - K / Q + K * K) / a0;
  }
  return [shelf, hp];
}

/** K-weighted mean-square energy (summed over channels) of each 100 ms segment. */
export function segmentEnergy(channels: Float32Array[], sr: number): Float64Array {
  const seg = Math.round(sr / 10);
  const len = channels[0]?.length ?? 0;
  const n = Math.floor(len / seg);
  const out = new Float64Array(n);
  for (const c of channels) {
    const [a, b] = kWeightChain(sr);
    for (let s = 0; s < n; s++) {
      let acc = 0;
      const end = (s + 1) * seg;
      for (let i = s * seg; i < end; i++) { const y = b.tick(a.tick(c[i])); acc += y * y; }
      out[s] += acc / seg;
    }
  }
  return out;
}

const LK = (z: number) => -0.691 + 10 * Math.log10(Math.max(z, 1e-12));

export interface LoudnessFull {
  /** integrated (gated), LUFS */
  lufs: number;
  /** loudest 3 s short-term loudness, LUFS */
  shortMax: number;
  /** loudness range proxy, LU */
  range: number;
}

/** BS.1770-4 integrated loudness and EBU short-term maximum from 100 ms segment energies. */
export function loudnessOf(seg: Float64Array): LoudnessFull {
  const blocks: number[] = [];
  for (let s = 0; s + 4 <= seg.length; s++) blocks.push((seg[s] + seg[s + 1] + seg[s + 2] + seg[s + 3]) / 4);
  const abs = blocks.filter((z) => LK(z) > -70);
  let lufs = -70;
  if (abs.length) {
    const rel = LK(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
    const gated = abs.filter((z) => LK(z) > rel);
    if (gated.length) lufs = LK(gated.reduce((a, b) => a + b, 0) / gated.length);
  }
  let shortMax = -70;
  const shorts: number[] = [];
  let acc = 0;
  for (let s = 0; s < seg.length; s++) {
    acc += seg[s];
    if (s >= 30) acc -= seg[s - 30];
    if (s >= 29) { const L = LK(acc / 30); shorts.push(L); if (L > shortMax) shortMax = L; }
  }
  if (!shorts.length && seg.length) shortMax = LK(acc / seg.length);
  const gatedShort = shorts.filter((x) => x > -70 && x > lufs - 20).sort((a, b) => a - b);
  const q = (f: number) => gatedShort[Math.min(gatedShort.length - 1, Math.floor(f * gatedShort.length))] ?? -70;
  return { lufs, shortMax, range: gatedShort.length ? q(0.95) - q(0.1) : 0 };
}

export const integratedLufs = (channels: Float32Array[], sr: number) => loudnessOf(segmentEnergy(channels, sr)).lufs;

// ------------------------------------------------------------------------------------------------ analysis

/** In-place radix-2 FFT (re, im of length 2^k). */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

/** Octave-band power (dB) of the mid signal: averaged 4096-point Hann-windowed spectra, every frame of the song. */
function octaveBands(L: Float32Array, R: Float32Array, sr: number): number[] {
  const N = 4096;
  const pow = new Float64Array(N / 2);
  const win = new Float64Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  const re = new Float64Array(N), im = new Float64Array(N);
  let frames = 0;
  for (let s = 0; s + N <= L.length; s += N) {
    for (let i = 0; i < N; i++) { re[i] = ((L[s + i] + R[s + i]) / 2) * win[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < N / 2; k++) pow[k] += re[k] * re[k] + im[k] * im[k];
    frames++;
  }
  return BAND_HZ.map((f) => {
    if (f * Math.SQRT2 > sr / 2 || !frames) return -120;
    const lo = Math.max(1, Math.floor((f / Math.SQRT2) * N / sr)), hi = Math.min(N / 2 - 1, Math.ceil((f * Math.SQRT2) * N / sr));
    let e = 0;
    for (let k = lo; k <= hi; k++) e += pow[k];
    return 10 * Math.log10(Math.max(e / frames, 1e-20));
  });
}

export interface Analysis extends LoudnessFull {
  truePeak: number;
  samplePeak: number;
  /** stereo correlation, -1..1 (1 = mono) */
  correlation: number;
  /** side level relative to mid, dB (very negative = nearly mono) */
  widthDb: number;
  /** octave-band levels relative to 1 kHz, dB, bands BAND_HZ */
  bands: number[];
  seconds: number;
}

export function analyse(channels: Float32Array[], sr: number): Analysis {
  const L = channels[0], R = channels[1] ?? channels[0];
  const len = L.length;
  let sp = 0, lr = 0, ll = 0, rr = 0, mm = 0, ss = 0;
  for (let i = 0; i < len; i++) {
    const l = L[i], r = R[i];
    const a = Math.max(Math.abs(l), Math.abs(r));
    if (a > sp) sp = a;
    lr += l * r; ll += l * l; rr += r * r;
    const m = (l + r) / 2, s = (l - r) / 2;
    mm += m * m; ss += s * s;
  }
  const bands = octaveBands(L, R, sr);
  const ref = bands[BAND_HZ.indexOf(1000)];
  const loud = loudnessOf(segmentEnergy(channels, sr));
  return {
    ...loud, truePeak: truePeakDb(channels), samplePeak: db(sp),
    correlation: ll > 0 && rr > 0 ? lr / Math.sqrt(ll * rr) : 1,
    widthDb: mm > 0 ? 10 * Math.log10(Math.max(ss, 1e-20) / mm) : -120,
    bands: bands.map((b) => b - ref), seconds: len / sr,
  };
}

// ------------------------------------------------------------------------------------------------ target curves

/**
 * Octave-band target (dB relative to 1 kHz) for a finished master. The base is a typical modern full-range master
 * (a downward tilt of about 3 dB per octave above 1 kHz, a fuller low end); style families shift it. These figures are
 * assumptions from published average spectra of commercial masters, not measured from any specific song.
 */
export function targetCurve(profile = '', character: Character = 'transparent'): number[] {
  const base = [-3, 3, 3, 1.5, 0.5, 0, -2, -4.5, -7.5, -14];
  const id = profile.toLowerCase();
  const add = (i: number, d: number) => { base[i] += d; };
  if (/kuthu|dance|mass|edm|amapiano|dhol|rap|bounce|anthem|hip-?hop/.test(id)) { add(0, 2); add(1, 2); add(2, 1); add(8, 0.5); }
  else if (/classical|kriti|devotional|bhajan|hindustani|ghazal|alap/.test(id)) { add(0, -2); add(1, -1.5); add(2, -0.5); add(7, 0.5); }
  else if (/lofi/.test(id)) { add(7, -1); add(8, -2); add(9, -3); }
  if (character === 'warm') { add(1, 0.5); add(2, 0.5); add(8, -1); add(9, -1.5); }
  if (character === 'punchy') { add(1, 0.5); add(3, -0.5); add(6, 0.5); }
  return base;
}

// ------------------------------------------------------------------------------------------------ chain

interface Env { att: number; rel: number }
const coef = (sec: number, sr: number) => (sec <= 0 ? 0 : Math.exp(-1 / (sec * sr)));

export interface CharacterParams { glueAttack: number; glueRelease: number; depth: [number, number, number]; ratio: [number, number, number]; eqScale: number; warmth: number; limiterRelease: number }
export const CHARACTER_PARAMS: Record<Character, CharacterParams> = {
  transparent: { glueAttack: 0.02, glueRelease: 0.25, depth: [1.5, 1, 1], ratio: [1.4, 1.3, 1.3], eqScale: 0.5, warmth: 0, limiterRelease: 0.15 },
  warm: { glueAttack: 0.03, glueRelease: 0.35, depth: [2.5, 2, 1.5], ratio: [1.8, 1.6, 1.5], eqScale: 0.7, warmth: 0.25, limiterRelease: 0.2 },
  punchy: { glueAttack: 0.035, glueRelease: 0.12, depth: [4, 2.5, 2], ratio: [2.5, 2, 1.8], eqScale: 0.7, warmth: 0.08, limiterRelease: 0.08 },
  clean: { glueAttack: 0.02, glueRelease: 0.2, depth: [0, 0, 0], ratio: [1, 1, 1], eqScale: 0.8, warmth: 0, limiterRelease: 0.1 },
};

/** The part of the chain before the gain: EQ, glue, warmth and width (stereo, streaming). */
export class PreChain {
  private eq: Biquad[][];
  private xo: { lo: Biquad; mid: Biquad }[];
  private env = [0, 0, 0];
  private target = [1, 1, 1];
  private gain = [1, 1, 1];
  private tick = 0;
  private glue: GlueBand[];
  private envc: Env;
  private warmth: number;
  private width: number;
  private glueOn: boolean;
  constructor(s: AssistantSettings, sr: number) {
    const P = CHARACTER_PARAMS[s.character] ?? CHARACTER_PARAMS.transparent;
    const mk = () => [
      Biquad.make('lowshelf', 110, sr, Math.SQRT1_2, clamp(s.eq.low, -6, 6)),
      Biquad.make('peaking', clamp(s.eq.midHz || 1000, 200, 6000), sr, 0.9, clamp(s.eq.mid, -6, 6)),
      Biquad.make('highshelf', 8000, sr, Math.SQRT1_2, clamp(s.eq.high, -6, 6)),
    ];
    this.eq = [mk(), mk()];
    // complementary split: low = 200 Hz low-pass, rest = input - low; mid = 3 kHz low-pass of rest, high = rest - mid.
    // The bands add back to the input exactly when no band is compressed.
    this.xo = [0, 1].map(() => ({ lo: Biquad.make('lowpass', 200, sr), mid: Biquad.make('lowpass', 3000, sr) }));
    this.glue = s.glue;
    this.glueOn = s.glue.some((b) => b.ratio > 1.001);
    this.envc = { att: coef(P.glueAttack, sr), rel: coef(P.glueRelease, sr) };
    this.warmth = clamp(s.warmth, 0, 1);
    this.width = clamp(s.width, 0, 2);
  }
  /** Process one stereo frame; returns it through out[0], out[1]. */
  frame(l: number, r: number, out: Float64Array): void {
    const e0 = this.eq[0], e1 = this.eq[1];
    l = e0[2].tick(e0[1].tick(e0[0].tick(l)));
    r = e1[2].tick(e1[1].tick(e1[0].tick(r)));
    if (this.glueOn) {
      const xl = this.xo[0], xr = this.xo[1];
      const lowL = xl.lo.tick(l), restL = l - lowL, midL = xl.mid.tick(restL), hiL = restL - midL;
      const lowR = xr.lo.tick(r), restR = r - lowR, midR = xr.mid.tick(restR), hiR = restR - midR;
      const g0 = this.band(0, lowL, lowR), g1 = this.band(1, midL, midR), g2 = this.band(2, hiL, hiR);
      this.tick++;
      l = lowL * g0 + midL * g1 + hiL * g2;
      r = lowR * g0 + midR * g1 + hiR * g2;
    }
    if (this.warmth > 0) {
      const k = 1 + this.warmth * 2;
      // odd-order soft saturation that leaves quiet signals almost untouched (unity slope at 0)
      l = softClip(l * k) / k;
      r = softClip(r * k) / k;
    }
    if (this.width !== 1) {
      const m = (l + r) / 2, s = ((l - r) / 2) * this.width;
      l = m + s; r = m - s;
    }
    out[0] = l; out[1] = r;
  }
  /** Band envelope every sample; the gain itself is recomputed every GLUE_HOP samples (the same in live and export). */
  private band(i: number, l: number, r: number): number {
    const b = this.glue[i];
    if (b.ratio <= 1.001) return 1;
    const lvl = Math.max(Math.abs(l), Math.abs(r));
    const e = this.env[i];
    this.env[i] = lvl > e ? this.envc.att * e + (1 - this.envc.att) * lvl : this.envc.rel * e + (1 - this.envc.rel) * lvl;
    if (this.tick % GLUE_HOP === 0) {
      const over = db(this.env[i]) - b.thr;
      // soft knee 6 dB
      let red = 0;
      if (over > 3) red = over * (1 - 1 / b.ratio);
      else if (over > -3) red = ((over + 3) ** 2 / 12) * (1 - 1 / b.ratio);
      this.target[i] = red > 0 ? lin(-red) : 1;
    }
    // a short linear glide to the new gain, so control-rate steps do not click
    this.gain[i] += (this.target[i] - this.gain[i]) * GLIDE;
    return this.gain[i];
  }
}

const GLUE_HOP = 16;

/** tanh by its [3/2] Padé approximant, clamped (exact at 0 with slope 1; reaches ±1 at ±3). */
function softClip(x: number): number {
  if (x > 3) return 1;
  if (x < -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}
const GLIDE = 1 / 16;

/**
 * True-peak look-ahead limiter (stereo-linked). The gain for each sample is at most what the 4x interpolated peaks
 * around it allow: a backward sliding minimum over the required gains, an upward-only release, then a box average as
 * long as the look-ahead, which can only stay below every required gain it covers. The minimum also spans the
 * interpolator's reach (±6 samples), so every sample that feeds an inter-sample peak is turned down with it.
 * Latency: look-ahead + 12 samples.
 */
export class TruePeakLimiter {
  readonly latency: number;
  private W: number;
  private ceil: number;
  private rel: number;
  private det = [new PeakDetector(), new PeakDetector()];
  private delayL: Float64Array; private delayR: Float64Array; private dpos = 0;
  // sliding minimum over the last W+2 required gains (monotonic deque, ring buffers)
  private qv: Float64Array; private qi: Float64Array; private qh = 0; private qt = 0; private t = 0;
  // box average over the last W smoothed gains
  private box: Float64Array; private bpos = 0; private bsum = 0;
  private h = 1;
  constructor(sr: number, ceilingDb: number, releaseSec: number, lookSec = 0.0015) {
    this.W = Math.max(8, Math.round(lookSec * sr));
    this.latency = this.W + 2 * PeakDetector.DELAY;
    // 0.1 dB of margin covers the gain moving inside one interpolation window
    this.ceil = lin(ceilingDb - 0.1);
    this.rel = 1 - Math.exp(-1 / (Math.max(0.005, releaseSec) * sr));
    this.delayL = new Float64Array(this.latency + 1); this.delayR = new Float64Array(this.latency + 1);
    const n = this.W + 2 * PeakDetector.DELAY + 4;
    this.qv = new Float64Array(n); this.qi = new Float64Array(n);
    this.box = new Float64Array(this.W).fill(1); this.bsum = this.W;
  }
  frame(l: number, r: number, out: Float64Array): void {
    const p = Math.max(this.det[0].push(l, this.ceil), this.det[1].push(r, this.ceil), 1e-9);
    const need = p > this.ceil ? this.ceil / p : 1;
    // push into the min-deque
    const n = this.qv.length;
    while (this.qt !== this.qh && this.qv[(this.qt - 1 + n) % n] >= need) this.qt = (this.qt - 1 + n) % n;
    this.qv[this.qt] = need; this.qi[this.qt] = this.t; this.qt = (this.qt + 1) % n;
    const win = this.W + 2 + 2 * PeakDetector.DELAY;
    while (this.qi[this.qh] <= this.t - win) this.qh = (this.qh + 1) % n;
    const m = this.qv[this.qh];
    this.t++;
    this.h = m < this.h ? m : this.h + (m - this.h) * this.rel;
    this.bsum += this.h - this.box[this.bpos];
    this.box[this.bpos] = this.h;
    this.bpos = (this.bpos + 1) % this.W;
    const g = Math.min(1, this.bsum / this.W);
    // delay line: the sample from `latency` frames ago
    const L = this.delayL.length;
    this.delayL[this.dpos] = l; this.delayR[this.dpos] = r;
    const rd = (this.dpos + 1) % L;
    out[0] = this.delayL[rd] * g; out[1] = this.delayR[rd] * g;
    this.dpos = rd;
  }
}

/** The whole chain for live playback: pre -> gain -> limiter, with the A/B bypass and the mono check. */
export class MasterChain {
  private pre: PreChain;
  private lim: TruePeakLimiter;
  private gain: number;
  private match: number;
  private delayL: Float64Array; private delayR: Float64Array; private dpos = 0;
  private tmp = new Float64Array(2);
  bypass = false;
  mono = false;
  readonly latency: number;
  constructor(s: AssistantSettings, sr: number) {
    this.pre = new PreChain(s, sr);
    this.lim = new TruePeakLimiter(sr, s.ceiling, CHARACTER_PARAMS[s.character]?.limiterRelease ?? 0.15);
    this.gain = lin(s.gainDb);
    this.match = lin(s.matchDb);
    this.latency = this.lim.latency;
    this.delayL = new Float64Array(this.latency + 1); this.delayR = new Float64Array(this.latency + 1);
  }
  /** Process blocks in place (both channels). */
  process(L: Float32Array, R: Float32Array): void {
    const t = this.tmp, D = this.delayL.length;
    for (let i = 0; i < L.length; i++) {
      const l = L[i], r = R[i];
      this.pre.frame(l, r, t);
      this.lim.frame(t[0] * this.gain, t[1] * this.gain, t);
      // the bypassed signal is delayed by the same latency, so A/B switching does not jump in time
      this.delayL[this.dpos] = l; this.delayR[this.dpos] = r;
      const rd = (this.dpos + 1) % D;
      let ol = t[0], or = t[1];
      if (this.bypass) { ol = this.delayL[rd] * this.match; or = this.delayR[rd] * this.match; }
      this.dpos = rd;
      if (this.mono) { const m = (ol + or) / 2; ol = m; or = m; }
      L[i] = ol; R[i] = or;
    }
  }
}

/** Run the pre-chain over a whole buffer. */
export function runPre(channels: Float32Array[], sr: number, s: AssistantSettings): Float32Array[] {
  const L = channels[0], R = channels[1] ?? channels[0];
  const pre = new PreChain(s, sr);
  const oL = new Float32Array(L.length), oR = new Float32Array(L.length);
  const t = new Float64Array(2);
  for (let i = 0; i < L.length; i++) { pre.frame(L[i], R[i], t); oL[i] = t[0]; oR[i] = t[1]; }
  return [oL, oR];
}

/** Gain then limiter over a whole (pre-processed) buffer, latency removed and the tail flushed. */
export function runLimit(pre: Float32Array[], sr: number, s: AssistantSettings, gainDb: number): Float32Array[] {
  const L = pre[0], R = pre[1] ?? pre[0];
  const lim = new TruePeakLimiter(sr, s.ceiling, CHARACTER_PARAMS[s.character]?.limiterRelease ?? 0.15);
  const g = lin(gainDb), lat = lim.latency, n = L.length;
  const oL = new Float32Array(n), oR = new Float32Array(n);
  const t = new Float64Array(2);
  for (let i = 0; i < n + lat; i++) {
    const l = i < n ? L[i] * g : 0, r = i < n ? R[i] * g : 0;
    lim.frame(l, r, t);
    const o = i - lat;
    if (o >= 0) { oL[o] = t[0]; oR[o] = t[1]; }
  }
  return [oL, oR];
}

export interface FitResult { out: Float32Array[]; gainDb: number; lufs: number; truePeak: number; iterations: number }

/**
 * Find the gain into the limiter that brings the master to the loudness target (within 0.1 LU when the ceiling
 * allows), by the secant method on the measured output loudness. A final trim keeps the true peak under the ceiling.
 */
export function fitLoudness(pre: Float32Array[], sr: number, s: AssistantSettings, opts: { maxIter?: number; tol?: number; startDb?: number } = {}): FitResult {
  const tol = opts.tol ?? 0.1;
  const inL = integratedLufs(pre, sr);
  if (inL <= -69) return { out: pre.map((c) => c.slice()), gainDb: 0, lufs: inL, truePeak: truePeakDb(pre), iterations: 0 };
  let g0 = opts.startDb ?? s.target - inL;
  let out = runLimit(pre, sr, s, g0);
  let l0 = integratedLufs(out, sr);
  let it = 1;
  let g1 = g0 + (s.target - l0);
  let best = { g: g0, l: l0, out };
  const maxIter = opts.maxIter ?? 6;
  while (Math.abs(best.l - s.target) > tol && it < maxIter) {
    out = runLimit(pre, sr, s, g1);
    const l1 = integratedLufs(out, sr);
    it++;
    if (Math.abs(l1 - s.target) < Math.abs(best.l - s.target)) best = { g: g1, l: l1, out };
    const slope = Math.abs(g1 - g0) > 1e-6 ? (l1 - l0) / (g1 - g0) : 1;
    const next = g1 + (s.target - l1) / clamp(slope, 0.1, 1.5);
    g0 = g1; l0 = l1; g1 = clamp(next, best.g - 24, best.g + 24);
  }
  out = best.out;
  let tp = truePeakDb(out);
  if (tp > s.ceiling) {
    const trim = lin(s.ceiling - 0.02 - tp);
    out = out.map((c) => { const o = new Float32Array(c.length); for (let i = 0; i < c.length; i++) o[i] = c[i] * trim; return o; });
    tp = truePeakDb(out);
    best.l = integratedLufs(out, sr);
  }
  return { out, gainDb: best.g, lufs: best.l, truePeak: tp, iterations: it };
}

// ------------------------------------------------------------------------------------------------ suggestions

/** Glue thresholds: a few dB below where each band's envelope sits most of the loud time (90th percentile). */
function glueFor(channels: Float32Array[], sr: number, s: AssistantSettings): [GlueBand, GlueBand, GlueBand] {
  const P = CHARACTER_PARAMS[s.character];
  if (P.depth.every((d) => d === 0)) return [{ thr: 0, ratio: 1 }, { thr: 0, ratio: 1 }, { thr: 0, ratio: 1 }];
  const probe: AssistantSettings = { ...s, glue: [{ thr: 0, ratio: 1 }, { thr: 0, ratio: 1 }, { thr: 0, ratio: 1 }], warmth: 0, width: 1 };
  const eqd = runPre(channels, sr, probe);
  const L = eqd[0], R = eqd[1];
  const xo = [0, 1].map(() => ({ lo: Biquad.make('lowpass', 200, sr), mid: Biquad.make('lowpass', 3000, sr) }));
  const hop = Math.round(sr * 0.05);
  const peaks: number[][] = [[], [], []];
  const cur = [0, 0, 0];
  for (let i = 0; i < L.length; i++) {
    const vals: number[] = [];
    for (const [c, x] of [[0, L[i]], [1, R[i]]] as const) {
      const f = xo[c];
      const low = f.lo.tick(x), rest = x - low, mid = f.mid.tick(rest), hi = rest - mid;
      vals.push(Math.abs(low), Math.abs(mid), Math.abs(hi));
    }
    for (let b = 0; b < 3; b++) cur[b] = Math.max(cur[b], vals[b], vals[b + 3]);
    if ((i + 1) % hop === 0) { for (let b = 0; b < 3; b++) { peaks[b].push(db(cur[b])); cur[b] = 0; } }
  }
  return [0, 1, 2].map((b) => {
    const v = peaks[b].filter((x) => x > -60).sort((a, c) => a - c);
    const p90 = v.length ? v[Math.floor(v.length * 0.9)] : -20;
    return { thr: Math.round((p90 - P.depth[b]) * 10) / 10, ratio: P.ratio[b] };
  }) as [GlueBand, GlueBand, GlueBand];
}

export interface Suggestion { settings: AssistantSettings; before: Analysis; after: { lufs: number; truePeak: number }; fit: FitResult }

/**
 * Analyse a mix and build the assistant's settings: corrective EQ toward the target curve (three points, ±6 dB),
 * glue thresholds, width, warmth from the character, then the loudness fit. Deterministic: same input, same settings.
 */
export function suggest(channels: Float32Array[], sr: number, base: Pick<AssistantSettings, 'character' | 'target' | 'ceiling'>, profile = ''): Suggestion {
  const before = analyse(channels, sr);
  const P = CHARACTER_PARAMS[base.character];
  const curve = targetCurve(profile, base.character);
  const dev = before.bands.map((b, i) => (b <= -100 ? 0 : b - curve[i]));
  // overall tilt-free deviation: centre on the 125 Hz..8 kHz average so the EQ only fixes balance, not level
  const core = dev.slice(2, 9);
  const mean = core.reduce((a, b) => a + b, 0) / core.length;
  const d = dev.map((x) => x - mean);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const low = r1(clamp(-((d[1] + d[2]) / 2) * P.eqScale, -6, 6));
  const high = r1(clamp(-((d[8] + d[9] * 0.5) / 1.5) * P.eqScale, -6, 6));
  let mi = 3;
  for (let i = 3; i <= 7; i++) if (Math.abs(d[i]) > Math.abs(d[mi])) mi = i;
  const mid = Math.abs(d[mi]) > 1.5 ? r1(clamp(-d[mi] * P.eqScale, -6, 6)) : 0;
  let width = 1;
  if (before.correlation < 0.15) width = 0.85;
  else if (before.widthDb < -18) width = 1.15;
  const settings: AssistantSettings = {
    on: true, character: base.character, target: base.target, ceiling: base.ceiling, gainDb: 0,
    eq: { low, mid, midHz: BAND_HZ[mi], high },
    glue: [{ thr: 0, ratio: 1 }, { thr: 0, ratio: 1 }, { thr: 0, ratio: 1 }],
    warmth: P.warmth, width, matchDb: 0,
  };
  settings.glue = glueFor(channels, sr, settings);
  const pre = runPre(channels, sr, settings);
  const fit = fitLoudness(pre, sr, settings);
  settings.gainDb = Math.round(fit.gainDb * 100) / 100;
  const after = { lufs: fit.lufs, truePeak: fit.truePeak };
  settings.matchDb = Math.round((after.lufs - before.lufs) * 100) / 100;
  settings.analysis = {
    lufs: r1(before.lufs), shortMax: r1(before.shortMax), truePeak: r1(before.truePeak), correlation: Math.round(before.correlation * 100) / 100,
    widthDb: r1(before.widthDb), deviation: d.map(r1), outLufs: r1(after.lufs), outTruePeak: r1(after.truePeak),
  };
  return { settings, before, after, fit };
}

/** Master a whole buffer with stored settings: the pre-chain, then a fresh loudness fit (the mix may have changed). */
export function masterBuffer(channels: Float32Array[], sr: number, s: AssistantSettings, opts: { refit?: boolean } = {}): FitResult {
  const pre = runPre(channels, sr, s);
  if (opts.refit === false) {
    const out = runLimit(pre, sr, s, s.gainDb);
    return { out, gainDb: s.gainDb, lufs: integratedLufs(out, sr), truePeak: truePeakDb(out), iterations: 1 };
  }
  return fitLoudness(pre, sr, s, { startDb: s.gainDb });
}

export function defaultAssistant(): AssistantSettings {
  return {
    on: false, character: 'transparent', target: -14, ceiling: -1, gainDb: 0,
    eq: { low: 0, mid: 0, midHz: 1000, high: 0 },
    glue: [{ thr: 0, ratio: 1 }, { thr: 0, ratio: 1 }, { thr: 0, ratio: 1 }], warmth: 0, width: 1, matchDb: 0,
  };
}

/** Settings from stored data (unknown or broken fields fall back to the defaults). */
export function parseAssistant(raw: unknown): AssistantSettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<AssistantSettings>;
  const d = defaultAssistant();
  const n = (x: unknown, f: number) => (typeof x === 'number' && Number.isFinite(x) ? x : f);
  const ch = CHARACTERS.some((c) => c.id === r.character) ? (r.character as Character) : d.character;
  const glue = Array.isArray(r.glue) && r.glue.length === 3 ? (r.glue.map((b) => ({ thr: n(b?.thr, 0), ratio: Math.max(1, n(b?.ratio, 1)) })) as AssistantSettings['glue']) : d.glue;
  return {
    on: !!r.on, character: ch, target: clamp(n(r.target, d.target), -30, -5), ceiling: clamp(n(r.ceiling, d.ceiling), -6, 0),
    gainDb: clamp(n(r.gainDb, 0), -40, 40),
    eq: { low: clamp(n(r.eq?.low, 0), -6, 6), mid: clamp(n(r.eq?.mid, 0), -6, 6), midHz: clamp(n(r.eq?.midHz, 1000), 200, 6000), high: clamp(n(r.eq?.high, 0), -6, 6) },
    glue, warmth: clamp(n(r.warmth, 0), 0, 1), width: clamp(n(r.width, 1), 0, 2), matchDb: clamp(n(r.matchDb, 0), -40, 40),
    ...(r.analysis && typeof r.analysis === 'object' ? { analysis: r.analysis } : {}),
  };
}
