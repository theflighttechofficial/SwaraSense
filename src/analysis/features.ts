// Feature extraction for raga identification.
// Harmonic-summation salience gives a predominant-melody pitch track (works on polyphonic mixes),
// from which we build pitch-class distributions, a swara transcription and a tempo estimate.
import { FFT, hann } from './fft';

export type Quality = 'fast' | 'balanced' | 'thorough';

export interface FeatureOptions {
  quality?: Quality;
  melodyMinHz?: number;
  melodyMaxHz?: number;
  onProgress?: (fraction: number, stage: string) => void;
  /** Yield to the event loop periodically (use when running on the UI thread). */
  cooperative?: boolean;
}

export interface NoteEvent { t: number; d: number; midi: number }

export interface Features {
  sr: number;
  hopSec: number;
  duration: number;
  /** Offset of the note grid from A440 equal temperament, cents in (-50, 50]. */
  tuning: number;
  /** 12-bin pitch-class profiles; index 0 = C. */
  pcdMel: number[];
  pcdStable: number[];
  pcdPoly: number[];
  pcdBass: number[];
  pcdEnd: number[];
  /** Held notes (>= 0.45 s) weighted by length: phrase endings usually rest on Sa / Pa. */
  pcdLong: number[];
  /** Melody histogram in 10-cent bins, index 0 = C (A440 grid, tuning not removed). */
  hist120: number[];
  /** Arrivals by ascent / descent per pitch class (index 0 = C). */
  asc: number[];
  desc: number[];
  notes: NoteEvent[];
  /** Pitch contour, decimated: time (s) and MIDI-cents (NaN = unvoiced). */
  contourT: number[];
  contourC: number[];
  bpm: number;
  bpmConf: number;
  voicedRatio: number;
  melodyMedianMidi: number;
}

const HOP_SEC: Record<Quality, number> = { fast: 0.032, balanced: 0.02, thorough: 0.012 };
const NB = 600; // salience bins: 10 cents from 55 Hz (A1) over 5 octaves
const F_MIN = 55;
const H = 8;
const ALPHA = 0.8;

// cos^2 lookup for the salience kernel (half width 5 bins = 50 cents)
const KW = 5;
const KLUT_N = 1001;
const KLUT = new Float64Array(KLUT_N);
for (let i = 0; i < KLUT_N; i++) {
  const d = (i / (KLUT_N - 1)) * 2 - 1;
  const c = Math.cos((Math.PI * d) / 2);
  KLUT[i] = c * c;
}

const sleep0 = () => new Promise<void>((r) => setTimeout(r, 0));

function pc120(midiCents: number): number {
  const v = (midiCents / 10) % 120;
  return v < 0 ? v + 120 : v;
}

function addFrac(hist: Float64Array | number[], pos: number, w: number, n: number) {
  const i0 = Math.floor(pos);
  const f = pos - i0;
  const a = ((i0 % n) + n) % n;
  const b = (a + 1) % n;
  hist[a] += w * (1 - f);
  hist[b] += w * f;
}

export function pcp12(hist: ArrayLike<number>, tuning: number, sigma = 30): number[] {
  const out = new Array(12).fill(0);
  for (let j = 0; j < 120; j++) {
    const v = hist[j];
    if (!v) continue;
    const c = j * 10;
    for (let s = 0; s < 12; s++) {
      let d = c - (100 * s + tuning);
      d = ((d % 1200) + 1800) % 1200 - 600;
      if (d > 60 || d < -60) continue;
      out[s] += v * Math.exp(-(d * d) / (2 * sigma * sigma));
    }
  }
  return out;
}

function percentile(arr: ArrayLike<number>, p: number): number {
  const a = Array.from(arr).filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return 0;
  return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))];
}

export async function extractFeatures(x: Float32Array, sr: number, opt: FeatureOptions = {}): Promise<Features> {
  const quality = opt.quality ?? 'balanced';
  const progress = opt.onProgress ?? (() => {});
  const hopSec = HOP_SEC[quality];
  const hop = Math.max(64, Math.round(sr * hopSec));
  const winLen = Math.pow(2, Math.round(Math.log2(0.12 * sr)));
  const nfft = winLen * 2;
  const fft = new FFT(nfft);
  const win = hann(winLen);
  let wsum = 0;
  for (let i = 0; i < winLen; i++) wsum += win[i];
  const ampScale = 2 / wsum;
  const df = sr / nfft;
  const kMin = Math.max(2, Math.ceil(50 / df));
  const kMax = Math.min(nfft / 2 - 2, Math.floor(Math.min(5000, sr / 2 - 100) / df));
  const kFluxMin = Math.max(1, Math.ceil(30 / df));
  const kFluxMax = Math.min(nfft / 2 - 1, Math.floor(Math.min(6000, sr / 2 - 100) / df));

  const minHz = opt.melodyMinHz ?? 80;
  const maxHz = opt.melodyMaxHz ?? 1100;
  const bLo = Math.max(1, Math.floor(120 * Math.log2(minHz / F_MIN)));
  const bHi = Math.min(NB - 2, Math.ceil(120 * Math.log2(maxHz / F_MIN)));
  const bBassHi = Math.min(NB - 2, Math.ceil(120 * Math.log2(220 / F_MIN)));

  const nFrames = Math.max(0, Math.floor((x.length - winLen) / hop) + 1);
  const melody = new Float64Array(nFrames).fill(NaN); // MIDI-cents
  const salMax = new Float64Array(nFrames);
  const rms = new Float64Array(nFrames);
  const flux = new Float64Array(nFrames);
  const polyHist = new Float64Array(120);
  const bassHist = new Float64Array(120);

  const S = new Float64Array(NB);
  const SB = new Float64Array(NB);
  const hasPk = new Uint8Array(NB);
  const fa = new Float64Array(winLen);
  const fb = new Float64Array(winLen);
  const ma = new Float64Array(nfft / 2 + 1);
  const mb = new Float64Array(nfft / 2 + 1);
  const prevLog = new Float64Array(nfft / 2 + 1);
  let havePrev = false;
  const pkF = new Float64Array(64);
  const pkA = new Float64Array(64);

  const fillFrame = (t: number, out: Float64Array) => {
    const off = t * hop;
    let e = 0;
    for (let i = 0; i < winLen; i++) {
      const v = x[off + i] || 0;
      e += v * v;
      out[i] = v * win[i];
    }
    rms[t] = Math.sqrt(e / winLen);
  };

  const processSpectrum = (t: number, mag: Float64Array) => {
    // spectral flux (onsets)
    let fl = 0;
    for (let k = kFluxMin; k <= kFluxMax; k++) {
      const lg = Math.log(1 + 100 * mag[k] * ampScale);
      if (havePrev) {
        const dlt = lg - prevLog[k];
        if (dlt > 0) fl += dlt;
      }
      prevLog[k] = lg;
    }
    havePrev = true;
    flux[t] = fl;

    // spectral peaks
    let fmax = 0;
    for (let k = kMin; k <= kMax; k++) if (mag[k] > fmax) fmax = mag[k];
    S.fill(0);
    if (fmax <= 1e-9) return;
    const thr = fmax * 0.01;
    let np = 0;
    let minIdx = 0;
    for (let k = kMin; k <= kMax; k++) {
      const m = mag[k];
      if (m <= thr || m <= mag[k - 1] || m < mag[k + 1]) continue;
      const a = Math.log(mag[k - 1] + 1e-12), b = Math.log(m + 1e-12), c = Math.log(mag[k + 1] + 1e-12);
      const den = a - 2 * b + c;
      const p = den !== 0 ? (0.5 * (a - c)) / den : 0;
      const f = (k + p) * df;
      const amp = Math.exp(b - 0.25 * (a - c) * p);
      if (np < 40) {
        pkF[np] = f; pkA[np] = amp; np++;
        if (np === 40) { minIdx = 0; for (let i = 1; i < 40; i++) if (pkA[i] < pkA[minIdx]) minIdx = i; }
      } else if (amp > pkA[minIdx]) {
        pkF[minIdx] = f; pkA[minIdx] = amp;
        minIdx = 0; for (let i = 1; i < 40; i++) if (pkA[i] < pkA[minIdx]) minIdx = i;
      }
    }
    // harmonic summation (+ a separate low-register salience from low peaks only)
    hasPk.fill(0);
    SB.fill(0);
    for (let i = 0; i < np; i++) {
      const f = pkF[i];
      const a = pkA[i];
      const c1 = 120 * Math.log2(f / F_MIN);
      for (let b = Math.max(0, Math.ceil(c1 - 4)); b <= Math.min(NB - 1, Math.floor(c1 + 4)); b++) hasPk[b] = 1;
      let w = a;
      for (let h = 1; h <= H; h++, w *= ALPHA) {
        const f0 = f / h;
        if (f0 < F_MIN) break;
        const c = 120 * Math.log2(f0 / F_MIN);
        if (c > NB - 1) continue;
        const b0 = Math.max(0, Math.ceil(c - KW));
        const b1 = Math.min(NB - 1, Math.floor(c + KW));
        const lowOk = f < 450 && h <= 4;
        for (let b = b0; b <= b1; b++) {
          const d = (b - c) / KW; // -1..1
          const k = w * KLUT[Math.round((d + 1) * 0.5 * (KLUT_N - 1))];
          S[b] += k;
          if (lowOk && b <= bBassHi) SB[b] += k;
        }
      }
    }
    // a pitch whose fundamental has no spectral peak is likely a sub-harmonic ghost
    for (let b = 0; b < NB; b++) if (!hasPk[b]) S[b] *= 0.5;
    // melody: argmax in range
    let bm = bLo;
    let best = -1;
    let gmax = 0;
    for (let b = 0; b < NB; b++) if (S[b] > gmax) gmax = S[b];
    for (let b = bLo; b <= bHi; b++) if (S[b] > best) { best = S[b]; bm = b; }
    if (best <= 0) return;
    const y0 = S[bm - 1], y1 = S[bm], y2 = S[bm + 1];
    const den = y0 - 2 * y1 + y2;
    const pOff = den !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den)) : 0;
    melody[t] = 3300 + 10 * (bm + pOff);
    salMax[t] = best;
    // poly: top 4 local maxima
    const lim = gmax * 0.3;
    const tops: [number, number][] = [];
    for (let b = 1; b < NB - 1; b++) {
      const v = S[b];
      if (v < lim || v <= S[b - 1] || v < S[b + 1] || !hasPk[b]) continue;
      tops.push([v, b]);
    }
    tops.sort((p, q) => q[0] - p[0]);
    for (let i = 0; i < Math.min(4, tops.length); i++) {
      const [v, b] = tops[i];
      addFrac(polyHist, pc120(3300 + 10 * b), v / gmax, 120);
    }
    // bass (from low peaks only)
    let bb = 0, bv = 0;
    for (let b = 0; b <= bBassHi; b++) if (SB[b] > bv && hasPk[b]) { bv = SB[b]; bb = b; }
    if (bv > 0 && bv > gmax * 0.15) addFrac(bassHist, pc120(3300 + 10 * bb), Math.min(1, bv / gmax), 120);
  };

  progress(0, 'Tracking melody');
  for (let t = 0; t < nFrames; t += 2) {
    fillFrame(t, fa);
    const hasB = t + 1 < nFrames;
    if (hasB) fillFrame(t + 1, fb);
    fft.magPair(fa, hasB ? fb : null, ma, hasB ? mb : null);
    processSpectrum(t, ma);
    if (hasB) processSpectrum(t + 1, mb);
    if ((t & 63) === 0) {
      progress((0.85 * t) / Math.max(1, nFrames), 'Tracking melody');
      if (opt.cooperative) await sleep0();
    }
  }

  // ---- voicing ----
  progress(0.86, 'Reading swaras');
  const rmsRef = percentile(rms, 0.95);
  const salRef = percentile(salMax, 0.95);
  let voiced = 0;
  for (let t = 0; t < nFrames; t++) {
    if (!Number.isFinite(melody[t]) || rms[t] < rmsRef * 0.04 || salMax[t] < salRef * 0.12) melody[t] = NaN;
    else voiced++;
  }

  // octave-jump repair against a running median (~0.6 s)
  const half = Math.max(3, Math.round(0.3 / hopSec));
  const fixed = new Float64Array(melody);
  const buf: number[] = [];
  for (let t = 0; t < nFrames; t++) {
    if (!Number.isFinite(melody[t])) continue;
    buf.length = 0;
    for (let u = Math.max(0, t - half); u <= Math.min(nFrames - 1, t + half); u++) if (Number.isFinite(melody[u])) buf.push(melody[u]);
    buf.sort((a, b) => a - b);
    const med = buf[buf.length >> 1];
    let v = melody[t];
    while (v - med > 850) v -= 1200;
    while (med - v > 850) v += 1200;
    fixed[t] = v;
  }
  // 3-point median smoothing
  const mel = new Float64Array(fixed);
  for (let t = 1; t < nFrames - 1; t++) {
    const a = fixed[t - 1], b = fixed[t], c = fixed[t + 1];
    if (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c)) mel[t] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
  }

  // ---- histograms ----
  const hist = new Float64Array(120);
  const histStable = new Float64Array(120);
  const histEnd = new Float64Array(120);
  let cs = 0, sn = 0, csAll = 0, snAll = 0, nStable = 0;
  const voicedIdx: number[] = [];
  for (let t = 0; t < nFrames; t++) if (Number.isFinite(mel[t])) voicedIdx.push(t);
  const endStart = voicedIdx.length ? voicedIdx[Math.floor(voicedIdx.length * 0.85)] : nFrames;
  const k2 = Math.max(1, Math.round(0.04 / hopSec));
  for (const t of voicedIdx) {
    const c = mel[t];
    const p = pc120(c);
    addFrac(hist, p, 1, 120);
    const th = (2 * Math.PI * (((c % 100) + 100) % 100)) / 100;
    csAll += Math.cos(th); snAll += Math.sin(th);
    const a = mel[t - k2], b = mel[t + k2];
    if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(c - a) < 25 && Math.abs(b - c) < 25) {
      addFrac(histStable, p, 1, 120);
      cs += Math.cos(th); sn += Math.sin(th);
      nStable++;
    }
    if (t >= endStart) addFrac(histEnd, p, 1, 120);
  }
  const tuning = nStable >= 40 ? (Math.atan2(sn, cs) * 100) / (2 * Math.PI) : (Math.atan2(snAll, csAll) * 100) / (2 * Math.PI);

  // ---- note segmentation ----
  const minRun = Math.max(2, Math.round(0.06 / hopSec));
  type Run = { n: number; s: number; e: number };
  const runs: Run[] = [];
  let cur: Run | null = null;
  for (let t = 0; t < nFrames; t++) {
    const c = mel[t];
    if (!Number.isFinite(c)) { if (cur) { runs.push(cur); cur = null; } continue; }
    const n = Math.round((c - tuning) / 100);
    if (cur && cur.n === n && cur.e === t - 1) cur.e = t;
    else { if (cur) runs.push(cur); cur = { n, s: t, e: t }; }
  }
  if (cur) runs.push(cur);
  const kept = runs.filter((r) => r.e - r.s + 1 >= minRun);
  const merged: Run[] = [];
  const gapMax = Math.max(1, Math.round(0.09 / hopSec));
  for (const r of kept) {
    const last = merged[merged.length - 1];
    if (last && last.n === r.n && r.s - last.e <= gapMax) last.e = r.e;
    else merged.push({ ...r });
  }
  const notes: NoteEvent[] = merged.map((r) => ({ t: r.s * hopSec, d: (r.e - r.s + 1) * hopSec, midi: r.n }));
  const asc = new Array(12).fill(0);
  const desc = new Array(12).fill(0);
  const pcdLong = new Array(12).fill(0);
  for (const n of notes) if (n.d >= 0.45) pcdLong[((n.midi % 12) + 12) % 12] += Math.min(n.d, 3);
  for (let i = 1; i < notes.length; i++) {
    const a = notes[i - 1], b = notes[i];
    if (b.t - (a.t + a.d) > 0.6) continue;
    const jump = b.midi - a.midi;
    if (jump === 0 || Math.abs(jump) > 5) continue; // leaps and octave glitches say little about aro/avaro
    const pc = ((b.midi % 12) + 12) % 12;
    const w = Math.min(1, Math.min(a.d, b.d) / 0.12);
    if (jump > 0) asc[pc] += w;
    else desc[pc] += w;
  }

  // ---- tempo from onset envelope ----
  progress(0.93, 'Estimating tempo');
  let bpm = 0, bpmConf = 0;
  if (nFrames > 64) {
    const win2 = Math.max(3, Math.round(0.4 / hopSec));
    const o = new Float64Array(nFrames);
    let acc = 0;
    const pre = new Float64Array(nFrames + 1);
    for (let t = 0; t < nFrames; t++) { acc += flux[t]; pre[t + 1] = acc; }
    for (let t = 0; t < nFrames; t++) {
      const a = Math.max(0, t - win2), b = Math.min(nFrames, t + win2 + 1);
      const mean = (pre[b] - pre[a]) / (b - a);
      o[t] = Math.max(0, flux[t] - mean);
    }
    const lagMin = Math.max(2, Math.floor(60 / 220 / hopSec));
    const lagMax = Math.min(nFrames - 2, Math.ceil(60 / 50 / hopSec));
    const r = new Float64Array(lagMax + 2);
    let rmean = 0, cnt = 0;
    for (let L = lagMin; L <= lagMax + 1; L++) {
      let s = 0;
      for (let t = 0; t + L < nFrames; t++) s += o[t] * o[t + L];
      r[L] = s / (nFrames - L);
      rmean += r[L]; cnt++;
    }
    rmean /= Math.max(1, cnt);
    let bestL = lagMin, bestV = -Infinity;
    for (let L = lagMin; L <= lagMax; L++) {
      const b = 60 / (L * hopSec);
      const w = Math.exp(-0.5 * Math.pow(Math.log2(b / 105) / 0.85, 2));
      const v = r[L] * w;
      if (v > bestV) { bestV = v; bestL = L; }
    }
    const y0 = r[bestL - 1] ?? r[bestL], y1 = r[bestL], y2 = r[bestL + 1] ?? r[bestL];
    const den = y0 - 2 * y1 + y2;
    const pOff = den !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den)) : 0;
    bpm = 60 / ((bestL + pOff) * hopSec);
    const rmax = Math.max(...Array.from(r.subarray(lagMin, lagMax + 1)));
    bpmConf = rmax > 0 ? Math.max(0, Math.min(1, (r[bestL] - rmean) / (rmax - rmean + 1e-12))) : 0;
  }

  // ---- contour (decimated) ----
  const step = Math.max(1, Math.ceil(nFrames / 6000));
  const contourT: number[] = [];
  const contourC: number[] = [];
  for (let t = 0; t < nFrames; t += step) {
    contourT.push(t * hopSec);
    contourC.push(Number.isFinite(mel[t]) ? Math.round(mel[t]) : NaN);
  }
  const vals = voicedIdx.map((t) => mel[t]).sort((a, b) => a - b);
  const melodyMedianMidi = vals.length ? vals[vals.length >> 1] / 100 : 60;

  progress(1, 'Done');
  return {
    sr,
    hopSec,
    duration: x.length / sr,
    tuning,
    pcdMel: pcp12(hist, tuning),
    pcdStable: pcp12(histStable, tuning),
    pcdPoly: pcp12(polyHist, tuning),
    pcdBass: pcp12(bassHist, tuning),
    pcdEnd: pcp12(histEnd, tuning),
    pcdLong,
    hist120: Array.from(hist),
    asc,
    desc,
    notes,
    contourT,
    contourC,
    bpm,
    bpmConf,
    voicedRatio: nFrames ? voiced / nFrames : 0,
    melodyMedianMidi,
  };
}
