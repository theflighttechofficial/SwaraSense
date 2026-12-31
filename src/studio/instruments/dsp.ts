// Pure DSP renderers for the SwaraSense 2.0 factory instruments.
// Each function computes one note as raw samples (Float32Array, mono) from a physical or spectral model:
//   piano  - modal synthesis: inharmonic string partials, two-stage decay from detuned unison strings, hammer spectrum
//   epiano - tine/reed/FM electric pianos with pickup non-linearity
//   pluck  - extended Karplus-Strong strings (pick position, loss filter, fractional tuning, bridge buzz) plus body models
//   mallet - modal bars, tines, bells and bowls
//   drum   - kick, snare, cymbal, membrane, metal and friction models
// The renders are deterministic (seeded noise) so playback and offline export are identical. The sampler plays them
// back as multisampled, velocity-layered instruments. No recorded samples are used anywhere.

import { FFT, hann } from '../../analysis/fft';

export const RENDER_SR = 44100;

export function rng(seed: number): () => number {
  let s = (seed >>> 0) || 0x2545f491;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const TAU = Math.PI * 2;

// ------------------------------------------------------------------------------------------------ filters

export type BqType = 'lowpass' | 'highpass' | 'bandpass' | 'peaking' | 'notch' | 'lowshelf' | 'highshelf';

/** RBJ cookbook biquad, transposed direct form II. */
export class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private z1 = 0; private z2 = 0;
  constructor(type: BqType, f: number, q: number, sr: number, gainDb = 0) { this.set(type, f, q, sr, gainDb); }
  set(type: BqType, f: number, q: number, sr: number, gainDb = 0): void {
    const w = (TAU * clamp(f, 10, sr * 0.49)) / sr;
    const cw = Math.cos(w), sw = Math.sin(w);
    const alpha = sw / (2 * Math.max(0.05, q));
    const A = Math.pow(10, gainDb / 40);
    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
    switch (type) {
      case 'lowpass': b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
      case 'highpass': b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
      case 'bandpass': b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
      case 'notch': b0 = 1; b1 = -2 * cw; b2 = 1; a0 = 1 + alpha; a1 = -2 * cw; a2 = 1 - alpha; break;
      case 'peaking': b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cw; a2 = 1 - alpha / A; break;
      case 'lowshelf': {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) - (A - 1) * cw + s); b1 = 2 * A * ((A - 1) - (A + 1) * cw); b2 = A * ((A + 1) - (A - 1) * cw - s);
        a0 = (A + 1) + (A - 1) * cw + s; a1 = -2 * ((A - 1) + (A + 1) * cw); a2 = (A + 1) + (A - 1) * cw - s;
        break;
      }
      case 'highshelf': {
        const s = 2 * Math.sqrt(A) * alpha;
        b0 = A * ((A + 1) + (A - 1) * cw + s); b1 = -2 * A * ((A - 1) + (A + 1) * cw); b2 = A * ((A + 1) + (A - 1) * cw - s);
        a0 = (A + 1) - (A - 1) * cw + s; a1 = 2 * ((A - 1) - (A + 1) * cw); a2 = (A + 1) - (A - 1) * cw - s;
        break;
      }
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  run(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
  process(buf: Float32Array, mix = 1): void {
    for (let i = 0; i < buf.length; i++) { const y = this.run(buf[i]); buf[i] = mix === 1 ? y : buf[i] + mix * (y - buf[i]); }
  }
}

// ------------------------------------------------------------------------------------------------ helpers

/** Add a damped sinusoid A r^n sin(wn + phase) from `start`, stopping once it is 80 dB down. */
function addMode(out: Float32Array, sr: number, f: number, amp: number, tau: number, start = 0, phase = 0): void {
  if (amp === 0 || f <= 0 || f >= sr * 0.49 || tau <= 0) return;
  const w = (TAU * f) / sr;
  const r = Math.exp(-1 / (tau * sr));
  const a1 = 2 * r * Math.cos(w), a2 = -r * r;
  const end = Math.min(out.length, start + Math.ceil(9.3 * tau * sr));
  let y2 = amp * Math.sin(phase);
  let y1 = amp * r * Math.sin(w + phase);
  if (start < end) out[start] += y2;
  if (start + 1 < end) out[start + 1] += y1;
  for (let n = start + 2; n < end; n++) {
    const y = a1 * y1 + a2 * y2;
    out[n] += y;
    y2 = y1; y1 = y;
  }
}

/** Sine sweeping exponentially from f0 to f1 (time constant tp) with an exponential amplitude decay tau. */
function addSweep(out: Float32Array, sr: number, f0: number, f1: number, tp: number, tau: number, amp: number, start = 0, shape = 0): void {
  const end = Math.min(out.length, start + Math.ceil(9.3 * tau * sr));
  let ph = 0;
  for (let n = start; n < end; n++) {
    const t = (n - start) / sr;
    const f = f1 + (f0 - f1) * Math.exp(-t / tp);
    ph += (TAU * f) / sr;
    const s = Math.sin(ph);
    out[n] += amp * Math.exp(-t / tau) * (shape > 0 ? Math.tanh(s * (1 + shape * 4)) / Math.tanh(1 + shape * 4) : s);
  }
}

/** Filtered noise burst with attack/decay envelope. */
function addNoise(out: Float32Array, sr: number, r: () => number, tau: number, amp: number, filters: Biquad[], attack = 0.0005, start = 0, len?: number): void {
  const end = Math.min(out.length, start + Math.ceil((len ?? 9.3 * tau) * sr));
  const att = Math.max(1, attack * sr);
  for (let n = start; n < end; n++) {
    const i = n - start;
    let x = r() * 2 - 1;
    for (const f of filters) x = f.run(x);
    out[n] += x * amp * Math.min(1, i / att) * Math.exp(-i / sr / tau);
  }
}

function rampIn(out: Float32Array, samples: number): void {
  const n = Math.min(out.length, Math.max(1, Math.round(samples)));
  for (let i = 0; i < n; i++) out[i] *= i / n;
}

function fadeOut(out: Float32Array, sec: number, sr: number): void {
  const n = Math.min(out.length, Math.round(sec * sr));
  for (let i = 0; i < n; i++) out[out.length - 1 - i] *= i / n;
}

function peak(out: Float32Array): number {
  let m = 0;
  for (let i = 0; i < out.length; i++) { const a = Math.abs(out[i]); if (a > m) m = a; }
  return m;
}

function normalize(out: Float32Array, target: number): Float32Array {
  const m = peak(out);
  if (m > 1e-9) { const g = target / m; for (let i = 0; i < out.length; i++) out[i] *= g; }
  return out;
}

/** scale a buffer so its peak is `target` */
export const normalizePeak = normalize;

/** loudness target for a velocity (keeps layers in natural proportion) */
export const velLevel = (vel: number) => 0.12 + 0.78 * Math.pow(clamp(vel, 0, 1), 1.5);

/** Tilt: tone > 0 brightens, tone < 0 darkens (crossfade with a lowpassed copy). */
function tilt(out: Float32Array, tone: number, sr: number, corner = 1500): void {
  if (Math.abs(tone) < 0.01) return;
  const k = 1 - Math.exp((-TAU * corner) / sr);
  let lp = 0;
  for (let i = 0; i < out.length; i++) {
    lp += k * (out[i] - lp);
    out[i] = tone > 0 ? out[i] + tone * (out[i] - lp) : out[i] * (1 + tone) - tone * lp;
  }
}

// ------------------------------------------------------------------------------------------------ piano

export interface PianoParams {
  /** hammer hardness / brightness 0..1 */ bright: number;
  /** decay time multiplier */ decay: number;
  /** inharmonicity multiplier (0 = harmonic) */ inharm: number;
  /** unison detune in cents */ detune: number;
  /** strike position as a fraction of the string */ hammer: number;
  /** soundboard knock 0..1 */ body: number;
  /** felt softening 0..1 */ felt: number;
  /** hammer / mechanical noise 0..1 */ noise: number;
  /** spectral tilt -1..1 */ tone: number;
  /** prepared-piano objects on the strings 0..1 */ prepared: number;
  /** per-note tuning wander (vintage) 0..1 */ wobble: number;
  /** number of unison strings 1..2 */ strings: number;
  /** sympathetic resonance of the undamped strings 0..1 */ res: number;
}

export const PIANO_DEFAULTS: PianoParams = { bright: 0.6, decay: 1, inharm: 1, detune: 1.2, hammer: 0.12, body: 0.5, felt: 0, noise: 0.3, tone: 0, prepared: 0, wobble: 0, strings: 2, res: 0 };

/**
 * Strings that ring in sympathy with a struck note when their dampers are up: [semitones from the note, which of
 * the note's partials they answer, which of their own harmonics does]. Above the note, a string's fundamental meets
 * one of the note's harmonics; below it, one of the string's harmonics meets the note's fundamental. The strings
 * are tuned in equal temperament, so the twelfths and thirds sit a few cents off the pure ratios and beat gently.
 */
const SYMPATHETIC: [number, number, number][] = [[12, 2, 1], [19, 3, 1], [24, 4, 1], [28, 5, 1], [31, 6, 1], [-12, 1, 2], [-19, 1, 3], [-24, 1, 4]];

export function renderPiano(midi: number, vel: number, params: Partial<PianoParams> = {}, sr = RENDER_SR, seed = 1): Float32Array {
  const P = { ...PIANO_DEFAULTS, ...params };
  const r = rng(seed * 7919 + midi * 131 + Math.round(vel * 97));
  const wob = P.wobble > 0 ? (r() - 0.5) * 24 * P.wobble : 0;
  const f0 = hz(midi) * Math.pow(2, wob / 1200);
  const t60 = clamp(9 * Math.pow(110 / f0, 0.55), 0.5, 14) * P.decay * (1 - 0.6 * P.prepared);
  const len = Math.ceil(Math.min(t60 * 0.85 + 0.25, 8) * sr);
  const out = new Float32Array(len);
  const B = P.inharm * 0.00008 * Math.pow(2, (midi - 21) * 0.0625);
  const hard = clamp(P.bright * (0.3 + 0.8 * vel) * (1 - 0.75 * P.felt), 0.02, 1.3);
  const kc = 2 + 24 * hard;
  const nyq = Math.min(sr * 0.45, 17000);
  const tau1 = t60 / 6.9;
  const cents = P.detune * (0.6 + 0.8 * r());
  for (let k = 1; k <= 40; k++) {
    const fk = k * f0 * Math.sqrt(1 + B * k * k);
    if (fk >= nyq) break;
    const comb = Math.abs(Math.sin(Math.PI * k * P.hammer));
    const amp = (comb + 0.05) * Math.pow(k, -0.55) / (1 + Math.pow(k / kc, 2.2));
    const tk = tau1 / (1 + 3 * Math.pow(fk / 2600, 1.25));
    if (P.strings >= 2) {
      addMode(out, sr, fk * Math.pow(2, cents / 1200), amp * 0.68, tk, 0, 0);
      addMode(out, sr, fk * Math.pow(2, -cents / 1200), amp * 0.32, tk * 2.8, 0, 0);
    } else addMode(out, sr, fk, amp, tk, 0, 0);
  }
  // sympathetic resonance: each answering string builds up over a few tens of milliseconds through the bridge and
  // then decays slowly (it is only lightly coupled); weaker for strings answering with a higher harmonic
  if (P.res > 0) {
    for (const [semi, k, h] of SYMPATHETIC) {
      const m = midi + semi;
      if (m < 21 || m > 108) continue;
      const f = hz(m) * h * Math.pow(2, wob / 1200);
      if (f >= nyq) continue;
      const comb = Math.abs(Math.sin(Math.PI * k * P.hammer));
      const ak = (comb + 0.05) * Math.pow(k, -0.55) / (1 + Math.pow(k / kc, 2.2));
      const amp = 0.3 * P.res * ak / h;
      const tk = (1.6 * tau1) / (1 + 3 * Math.pow(f / 2600, 1.25));
      const phase = r() * TAU;
      addMode(out, sr, f, amp, tk, 0, phase);
      addMode(out, sr, f, -amp, 0.04, 0, phase); // the difference rises from zero: a slow onset
    }
  }
  // prepared piano: screws and rubber on the strings add metallic, inharmonic partials and buzz
  if (P.prepared > 0) {
    for (let i = 0; i < 6; i++) addMode(out, sr, f0 * (1.37 + i * 1.71 + r() * 0.6), 0.25 * P.prepared, 0.25 + r() * 0.4, 0, r() * TAU);
    for (let i = 0; i < out.length; i++) out[i] += P.prepared * 0.12 * Math.tanh(out[i] * 9);
  }
  // hammer knock and soundboard thump
  const knock = new Float32Array(Math.ceil(0.12 * sr));
  if (P.noise > 0) addNoise(knock, sr, r, 0.012 + 0.02 * P.felt, P.noise * 0.06 * (0.4 + vel), [new Biquad('lowpass', 1200 + 4000 * hard, 0.7, sr)]);
  if (P.body > 0) addSweep(knock, sr, 140, 85, 0.02, 0.045, P.body * 0.12 * (0.3 + vel) * clamp(1.3 - (midi - 21) / 70, 0.2, 1.3), 0);
  for (let i = 0; i < knock.length && i < out.length; i++) out[i] += knock[i];
  rampIn(out, (0.0006 + 0.012 * P.felt) * sr);
  tilt(out, P.tone, sr);
  fadeOut(out, Math.min(0.3, len / sr / 3), sr);
  return normalize(out, velLevel(vel));
}

// ------------------------------------------------------------------------------------------------ electric pianos

export interface EPianoParams {
  /** rhodes | wurli | fm | dyno */ model: string;
  /** tine bell / FM brightness 0..1 */ bell: number;
  /** pickup growl 0..1 */ bark: number;
  decay: number;
  tone: number;
}

export function renderEPiano(midi: number, vel: number, params: Partial<EPianoParams> = {}, sr = RENDER_SR, seed = 1): Float32Array {
  const P: EPianoParams = { model: 'rhodes', bell: 0.5, bark: 0.4, decay: 1, tone: 0, ...params };
  const r = rng(seed * 104729 + midi * 7 + Math.round(vel * 31));
  const f0 = hz(midi);
  const t60 = clamp(6 * Math.pow(130 / f0, 0.5), 0.7, 10) * P.decay;
  const len = Math.ceil(Math.min(t60 * 0.8 + 0.2, 7) * sr);
  const out = new Float32Array(len);
  const tau = t60 / 6.9;
  if (P.model === 'fm') {
    // two-operator FM (1:1) plus a 1:14 "tine" pair for the attack click, the classic digital electric piano
    let pc = 0, pm = 0, pc2 = 0, pm2 = 0;
    const i0 = 0.6 + 4.5 * vel * (0.4 + P.bell);
    for (let n = 0; n < len; n++) {
      const t = n / sr;
      const I = i0 * Math.exp(-t / 0.55) + 0.35;
      pm += (TAU * f0) / sr; pc += (TAU * f0) / sr;
      pm2 += (TAU * f0 * 14) / sr; pc2 += (TAU * f0) / sr;
      const body = Math.sin(pc + I * Math.sin(pm)) * Math.exp(-t / tau);
      const tine = Math.sin(pc2 + 2 * vel * Math.exp(-t / 0.04) * Math.sin(pm2)) * Math.exp(-t / 0.06) * 0.25 * P.bell;
      out[n] = body + tine;
    }
  } else if (P.model === 'wurli') {
    // reed: odd-leaning harmonic series, quicker decay, asymmetric clipping and a nasal resonance
    const amps = [1, 0.42, 0.38, 0.2, 0.22, 0.1, 0.12, 0.05];
    const bright = 0.4 + 0.6 * vel;
    amps.forEach((a, i) => addMode(out, sr, f0 * (i + 1), a * Math.pow(bright, i * 0.6), (tau * 0.7) / (1 + 0.45 * i), 0, 0));
    const drive = 1 + 3.5 * P.bark * vel;
    const off = 0.25;
    const norm = Math.tanh(drive * (1 + off)) - Math.tanh(drive * off);
    for (let n = 0; n < len; n++) out[n] = (Math.tanh(drive * (out[n] + off)) - Math.tanh(drive * off)) / norm;
    new Biquad('peaking', 1100, 1.2, sr, 5).process(out);
  } else {
    // tine + tone bar (rhodes, dyno): sine-like body, bell partial on the attack, pickup non-linearity
    const bellAmt = P.bell * (P.model === 'dyno' ? 1.6 : 1);
    addMode(out, sr, f0, 1, tau, 0, 0);
    addMode(out, sr, f0 * 1.0015, 0.25, tau * 1.6, 0, 0);
    addMode(out, sr, f0 * 2, 0.08 + 0.12 * vel, tau / 2, 0, 0);
    addMode(out, sr, f0 * 3, 0.03, tau / 3, 0, 0);
    const bellRatio = clamp(7.3 - (midi - 60) * 0.03, 5.5, 9);
    addMode(out, sr, f0 * bellRatio, bellAmt * (0.25 + 0.75 * vel) * 0.35, 0.09 + 0.05 * r(), 0, 0);
    addMode(out, sr, f0 * bellRatio * 2.03, bellAmt * vel * 0.12, 0.035, 0, 0);
    const bark = P.bark * (P.model === 'dyno' ? 1.3 : 1) * vel;
    const g = 1 + 2.5 * bark;
    for (let n = 0; n < len; n++) { const x = out[n]; out[n] = Math.tanh(g * (x + bark * 0.6 * x * x)) / Math.tanh(g); }
  }
  rampIn(out, 0.0008 * sr);
  tilt(out, P.tone, sr);
  fadeOut(out, Math.min(0.3, len / sr / 3), sr);
  return normalize(out, velLevel(vel));
}

// ------------------------------------------------------------------------------------------------ plucked strings

export interface PluckParams {
  /** loss-filter brightness 0..1 */ bright: number;
  /** decay time multiplier */ decay: number;
  /** pluck position 0.05..0.5 */ pos: number;
  /** body model id (see BODIES) */ body: string;
  /** pick hardness 0..1 */ pick: number;
  /** courses (1..3 strings per note) and their detune in cents */ strings: number;
  detune: number;
  /** extra course an octave up (12-string, harpsichord 4') 0..1 */ octave: number;
  /** bridge buzz (jawari) 0..1 */ buzz: number;
  /** pickup position for electric bodies 0.05..0.5 */ pickup: number;
  /** palm mute amount 0..1 (also used by the "mute" articulation) */ mute: number;
  /** finger/pick noise 0..1 */ noise: number;
  tone: number;
}

export const PLUCK_DEFAULTS: PluckParams = { bright: 0.6, decay: 1, pos: 0.2, body: 'steel', pick: 0.6, strings: 1, detune: 3, octave: 0, buzz: 0, pickup: 0.2, mute: 0, noise: 0.2, tone: 0 };

type BodyDef = { modes: [BqType, number, number, number][]; lp?: number; hp?: number; decay?: number; pickup?: boolean };
/** body resonances as [type, Hz, Q, dB] */
export const BODIES: Record<string, BodyDef> = {
  steel: { modes: [['peaking', 102, 6, 7], ['peaking', 205, 5, 5], ['peaking', 420, 3, 2], ['peaking', 2800, 1.5, 3]], hp: 70 },
  nylon: { modes: [['peaking', 98, 5, 6], ['peaking', 196, 4, 4], ['peaking', 380, 3, 2]], lp: 6000, hp: 60 },
  electric: { modes: [['peaking', 2500, 1.2, 3]], lp: 5500, hp: 80, pickup: true, decay: 1.4 },
  jazz: { modes: [['peaking', 300, 1, 3]], lp: 2600, hp: 80, pickup: true, decay: 1.2 },
  bass: { modes: [['peaking', 90, 1.5, 3], ['peaking', 800, 1, 2]], lp: 3000, hp: 30, pickup: true, decay: 1.6 },
  upright: { modes: [['peaking', 72, 4, 8], ['peaking', 150, 3, 4], ['peaking', 400, 2, -3]], lp: 1800, hp: 35, decay: 0.8 },
  // fretless bass: stopped by the fingertip, so a softer edge, longer sustain and the vocal "mwah" (see renderPluck)
  fretless: { modes: [['peaking', 90, 1.5, 3], ['peaking', 750, 1.2, 2]], lp: 2400, hp: 30, pickup: true, decay: 1.9 },
  veena: { modes: [['peaking', 140, 4, 6], ['peaking', 430, 3, 4], ['peaking', 1600, 2, 3]], hp: 60, decay: 1.5 },
  sitar: { modes: [['peaking', 170, 3, 4], ['peaking', 1200, 2, 4], ['peaking', 3200, 2, 4]], hp: 90, decay: 1.6 },
  harp: { modes: [['peaking', 160, 2, 4], ['peaking', 520, 2, 2]], lp: 7000, hp: 50, decay: 1.6 },
  santoor: { modes: [['peaking', 320, 3, 4], ['peaking', 1250, 2, 4], ['peaking', 4200, 2, 3]], hp: 120, decay: 1.1 },
  harpsichord: { modes: [['peaking', 220, 2, 3], ['peaking', 1800, 1.5, 5]], hp: 100, decay: 0.9 },
  clav: { modes: [['peaking', 1400, 1.5, 6]], lp: 7000, hp: 120, pickup: true, decay: 0.5 },
  sarod: { modes: [['peaking', 240, 3, 4], ['peaking', 900, 2, 5], ['peaking', 2600, 2, 3]], hp: 80, decay: 1.2 },
  banjo: { modes: [['peaking', 310, 3, 6], ['peaking', 2200, 2, 5]], hp: 120, decay: 0.55 },
  koto: { modes: [['peaking', 180, 3, 4], ['peaking', 700, 2, 3]], hp: 70, decay: 1.2 },
  // 3.0 (Phase 15): a deep bowl back and gut or nylon courses, warm and short; and a skin-bridged zither, bright
  oud: { modes: [['peaking', 118, 4, 7], ['peaking', 235, 3, 5], ['peaking', 640, 2, 3], ['peaking', 1900, 1.5, 2]], lp: 5200, hp: 60, decay: 0.8 },
  qanun: { modes: [['peaking', 260, 3, 4], ['peaking', 980, 2, 4], ['peaking', 3400, 2, 4]], hp: 110, decay: 1 },
  synth: { modes: [], decay: 1 },
};

/** One string: Karplus-Strong with a two-point loss filter, first-order allpass fine tuning and optional bridge buzz. */
function ksString(out: Float32Array, sr: number, f: number, t60: number, amp: number, P: PluckParams, hardness: number, darkness: number, r: () => number): void {
  const a = clamp(darkness, 0.02, 0.5); // loss filter y = (1-a) x + a x[-1], delay a samples
  const N = sr / f;
  const L = Math.max(2, Math.floor(N - a));
  const frac = N - a - L;
  const c = (1 - frac) / (1 + frac); // allpass coefficient for the fractional part
  const g = Math.pow(10, -3 / (t60 * f)); // per-period loss for the T60
  const dl = new Float32Array(L);
  // excitation: one period of noise, smoothed by the pick, then the pluck-position comb
  const k = clamp(0.08 + 0.9 * hardness, 0.05, 1);
  let lp = 0;
  for (let i = 0; i < L; i++) { lp += k * (r() * 2 - 1 - lp); dl[i] = lp; }
  const P0 = Math.max(1, Math.round(clamp(P.pos, 0.03, 0.5) * L));
  for (let i = L - 1; i >= P0; i--) dl[i] -= dl[i - P0];
  let mean = 0;
  for (let i = 0; i < L; i++) mean += dl[i];
  mean /= L;
  for (let i = 0; i < L; i++) dl[i] -= mean;
  const barrier = 0.18 * (1 - 0.7 * P.buzz);
  let idx = 0, prev = 0, apIn = 0, apOut = 0;
  for (let n = 0; n < out.length; n++) {
    const x = dl[idx];
    out[n] += x * amp;
    const filtered = (1 - a) * x + a * prev;
    prev = x;
    const ap = c * filtered + apIn - c * apOut;
    apIn = filtered; apOut = ap;
    let v = g * ap;
    if (P.buzz > 0 && v < -barrier) v = -barrier + (v + barrier) * (1 - 0.85 * P.buzz);
    dl[idx] = v;
    idx = idx + 1 === L ? 0 : idx + 1;
  }
}

export function renderPluck(midi: number, vel: number, params: Partial<PluckParams> = {}, sr = RENDER_SR, seed = 1, art = ''): Float32Array {
  const P = { ...PLUCK_DEFAULTS, ...params };
  const body = BODIES[P.body] ?? BODIES.steel;
  const r = rng(seed * 15485863 + midi * 17 + Math.round(vel * 53) + art.length * 991);
  let f0 = hz(midi);
  const mute = Math.max(P.mute, art === 'mute' ? 0.85 : 0);
  let t60 = clamp(4.5 * Math.pow(110 / f0, 0.45), 0.25, 12) * P.decay * (body.decay ?? 1);
  if (mute > 0) t60 = t60 * (1 - mute) + (0.12 + 0.1 * (1 - mute)) * mute;
  let hardness = clamp(P.pick * (0.35 + 0.75 * vel), 0.02, 1.2);
  let darkness = 0.5 - 0.46 * P.bright + 0.3 * mute;
  if (art === 'harm') { f0 *= 2; hardness *= 0.5; darkness = 0.06; t60 *= 1.4; }
  if (art === 'slap') { hardness = 1.25; darkness = 0.04; }
  const len = Math.ceil(Math.min(t60 * 1.05 + 0.15, 10) * sr);
  const out = new Float32Array(len);
  const n = Math.max(1, Math.min(3, Math.round(P.strings)));
  for (let s = 0; s < n; s++) {
    const det = n === 1 ? 0 : (s / (n - 1) - 0.5) * P.detune;
    ksString(out, sr, f0 * Math.pow(2, det / 1200), t60, 1 / n, P, hardness, darkness, r);
  }
  if (P.octave > 0) ksString(out, sr, f0 * 2, t60 * 0.7, 0.5 * P.octave, P, hardness, darkness * 0.8, r);
  // body and pickup
  if (body.pickup) {
    const D = Math.max(1, Math.round(clamp(P.pickup, 0.03, 0.5) * (sr / f0)));
    for (let i = out.length - 1; i >= D; i--) out[i] -= 0.65 * out[i - D];
  }
  for (const [type, f, q, db] of body.modes) new Biquad(type, f, q, sr, db).process(out);
  if (body.lp) new Biquad('lowpass', body.lp * (0.6 + 0.6 * P.bright), 0.7, sr).process(out);
  if (body.hp) new Biquad('highpass', body.hp, 0.7, sr).process(out);
  // pick / finger noise and slap pop
  const nz = P.noise * (art === 'slap' ? 3 : 1);
  if (nz > 0) addNoise(out, sr, r, art === 'slap' ? 0.01 : 0.006, nz * 0.25 * vel, [new Biquad('highpass', 1500, 0.7, sr), new Biquad('lowpass', 7000, 0.7, sr)]);
  if (P.body === 'upright') addSweep(out, sr, 120, 70, 0.02, 0.05, 0.25 * vel, 0);
  // fretless "mwah": the string rolls onto the fingerboard, so a vowel-like resonance opens up after the attack and
  // slowly closes again (a peaking filter swept 420 Hz -> ~1.3 kHz -> back, re-tuned every 32 samples)
  if (P.body === 'fretless') {
    const bq = new Biquad('peaking', 420, 2.5, sr, 0);
    const gain = 7 * (0.5 + 0.5 * vel);
    for (let i = 0; i < out.length; i += 32) {
      const t = i / sr, x = t / 0.09;
      bq.set('peaking', 420 + 900 * x * Math.exp(1 - x), 2.5, sr, gain);
      for (let k = i; k < Math.min(out.length, i + 32); k++) out[k] = bq.run(out[k]);
    }
  }
  rampIn(out, 0.0004 * sr);
  tilt(out, P.tone, sr);
  fadeOut(out, Math.min(0.25, len / sr / 3), sr);
  return normalize(out, velLevel(vel));
}

// ------------------------------------------------------------------------------------------------ mallets and bells

export interface MalletDef { r: number[]; a: number[]; d: number[]; T: number; beat?: number; click?: number }

export const MALLETS: Record<string, MalletDef> = {
  marimba: { r: [1, 3.99, 10.65], a: [1, 0.35, 0.12], d: [1, 0.22, 0.08], T: 1.3, click: 0.4 },
  xylophone: { r: [1, 3.0, 6.0, 9.9], a: [1, 0.45, 0.2, 0.08], d: [1, 0.4, 0.2, 0.1], T: 0.7, click: 0.6 },
  vibes: { r: [1, 3.93, 9.33], a: [1, 0.25, 0.08], d: [1, 0.35, 0.2], T: 4.5, beat: 0.6, click: 0.2 },
  glock: { r: [1, 2.76, 5.4, 8.93], a: [1, 0.55, 0.3, 0.15], d: [1, 0.6, 0.45, 0.3], T: 3, click: 0.3 },
  celesta: { r: [1, 3.0, 6.1, 9.2], a: [1, 0.2, 0.06, 0.02], d: [1, 0.4, 0.2, 0.1], T: 1.6, click: 0.15 },
  kalimba: { r: [1, 5.95, 11.9], a: [1, 0.22, 0.06], d: [1, 0.15, 0.08], T: 2.2, click: 0.5 },
  musicbox: { r: [1, 2.0, 5.2, 9.6], a: [1, 0.15, 0.25, 0.08], d: [1, 0.5, 0.25, 0.12], T: 1.4, click: 0.3 },
  steelpan: { r: [1, 2, 3, 4.03], a: [1, 0.6, 0.35, 0.2], d: [1, 0.7, 0.5, 0.35], T: 1.8, beat: 1.5, click: 0.3 },
  tubular: { r: [1, 2.76, 5.4, 8.93, 13.34], a: [0.55, 1, 0.75, 0.45, 0.2], d: [1, 0.8, 0.6, 0.4, 0.3], T: 6, beat: 0.4, click: 0.5 },
  bell: { r: [0.5, 1, 1.183, 1.506, 2, 2.514, 2.662, 3.011], a: [0.35, 0.7, 0.45, 0.5, 1, 0.3, 0.25, 0.2], d: [1.8, 1, 0.8, 0.7, 0.6, 0.4, 0.35, 0.3], T: 5, beat: 0.8, click: 0.4 },
  bowl: { r: [1, 2.71, 5.15], a: [1, 0.5, 0.25], d: [1, 0.7, 0.5], T: 9, beat: 1.1, click: 0.1 },
  crotales: { r: [1, 2.32, 4.25, 6.63], a: [1, 0.5, 0.3, 0.15], d: [1, 0.7, 0.5, 0.4], T: 4, click: 0.4 },
  jaltarang: { r: [1, 2.02, 3.1], a: [1, 0.3, 0.12], d: [1, 0.4, 0.2], T: 1.6, beat: 0.9, click: 0.35 },
  // 3.0 (Phase 15): Javanese gamelan metals. Bronze bars (saron: bare and bright; gender: thin, over resonators, long),
  // kettles (bonang, with its strong partial a fifth or so up) and a great gong that beats slowly (ombak).
  saron: { r: [1, 2.39, 2.78, 4.75, 5.96], a: [1, 0.32, 0.4, 0.2, 0.12], d: [1, 0.55, 0.45, 0.3, 0.2], T: 1.7, beat: 0.5, click: 0.6 },
  gender: { r: [1, 2.01, 2.57, 4.05], a: [1, 0.16, 0.12, 0.05], d: [1, 0.45, 0.35, 0.2], T: 5, beat: 0.9, click: 0.12 },
  bonang: { r: [1, 1.52, 3.46, 3.92], a: [1, 0.42, 0.24, 0.16], d: [1, 0.6, 0.35, 0.3], T: 1.9, beat: 0.7, click: 0.35 },
  gong: { r: [1, 1.49, 1.67, 2, 2.67, 2.98, 3.98], a: [1, 0.3, 0.22, 0.42, 0.14, 0.1, 0.06], d: [1, 0.7, 0.55, 0.65, 0.4, 0.35, 0.25], T: 7, beat: 1.8, click: 0.15 },
};

export interface MalletParams { model: string; hard: number; decay: number; tone: number }

export function renderMallet(midi: number, vel: number, params: Partial<MalletParams> = {}, sr = RENDER_SR, seed = 1): Float32Array {
  const P: MalletParams = { model: 'marimba', hard: 0.5, decay: 1, tone: 0, ...params };
  const M = MALLETS[P.model] ?? MALLETS.marimba;
  const r = rng(seed * 32452843 + midi * 13 + Math.round(vel * 41));
  const f0 = hz(midi);
  const T = M.T * clamp(Math.pow(262 / f0, 0.4), 0.3, 2.5) * P.decay;
  const len = Math.ceil(Math.min(T * 1.1 + 0.1, 10) * sr);
  const out = new Float32Array(len);
  const hard = clamp(P.hard * (0.3 + 0.9 * vel), 0.05, 1.3);
  M.r.forEach((ratio, i) => {
    const f = f0 * ratio;
    if (f >= sr * 0.45) return;
    const amp = M.a[i] * (i === 0 ? 1 : Math.pow(hard, 0.8 + i * 0.3));
    const tau = (T * M.d[i]) / 6.9;
    if (M.beat) {
      addMode(out, sr, f * Math.pow(2, M.beat / 1200), amp * 0.55, tau, 0, r() * 0.3);
      addMode(out, sr, f * Math.pow(2, -M.beat / 1200), amp * 0.45, tau * 1.15, 0, r() * 0.3);
    } else addMode(out, sr, f, amp, tau, 0, 0);
  });
  if (M.click) addNoise(out, sr, r, 0.004, M.click * hard * 0.2, [new Biquad('bandpass', clamp(f0 * 4, 1500, 9000), 1.2, sr)]);
  rampIn(out, 0.0005 * sr);
  tilt(out, P.tone, sr);
  fadeOut(out, Math.min(0.3, len / sr / 3), sr);
  return normalize(out, velLevel(vel));
}

// ------------------------------------------------------------------------------------------------ drums

export type DrumModel =
  | 'kick' | 'kick808' | 'snare' | 'rim' | 'stick' | 'clap' | 'hat' | 'cymbal' | 'tom' | 'conga' | 'bongo' | 'timbale'
  | 'cowbell' | 'woodblock' | 'shaker' | 'tamb' | 'triangle' | 'frame' | 'chenda' | 'urumi' | 'dhol' | 'morsing' | 'taiko'
  | 'timpani' | 'impact' | 'riser' | 'snap' | 'zap' | 'thavil' | 'mridangam' | 'tabla' | 'ghatam' | 'kanjira' | 'dholak' | 'noise';

export const DRUM_MODELS: DrumModel[] = ['kick', 'kick808', 'snare', 'rim', 'stick', 'clap', 'hat', 'cymbal', 'tom', 'conga', 'bongo', 'timbale', 'cowbell', 'woodblock', 'shaker', 'tamb', 'triangle', 'frame', 'chenda', 'urumi', 'dhol', 'morsing', 'taiko', 'timpani', 'impact', 'riser', 'snap', 'zap', 'thavil', 'mridangam', 'tabla', 'ghatam', 'kanjira', 'dholak', 'noise'];

/** Pad parameters. Common: tune (semitones), decay (x), tone 0..1. The rest are model specific. */
export type DrumParams = Record<string, number>;

const MEMBRANE = [1, 1.594, 2.136, 2.296, 2.653, 2.918];
const HAT_RATIOS = [205.3, 304.4, 369.6, 522.7, 540, 800];

function cymbalPartials(r: () => number, n: number, lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(lo * Math.pow(hi / lo, r()));
  return out;
}

/** Drum models whose sound depends on the `tone` parameter (the instrument editor shows a pad Tone control only for these). */
export const DRUM_TONE_MODELS: ReadonlySet<DrumModel> = new Set<DrumModel>([
  'kick', 'snare', 'clap', 'hat', 'cymbal', 'tom', 'conga', 'bongo', 'taiko', 'timpani', 'frame', 'shaker', 'chenda', 'urumi', 'morsing', 'riser', 'noise',
]);

/** Render one drum hit. `rr` picks a round-robin variation; `tonicHz` lets tuned Indian drums follow Sa. */
export function renderDrum(model: DrumModel, params: DrumParams, vel: number, sr = RENDER_SR, rr = 0, tonicHz = 277.18): Float32Array {
  const tune = Math.pow(2, (params.tune ?? 0) / 12);
  const dec = clamp(params.decay ?? 1, 0.1, 4);
  const tone = clamp(params.tone ?? 0.5, 0, 1);
  const v = clamp(vel, 0, 1);
  const r = rng(0x5eed + DRUM_MODELS.indexOf(model) * 7777 + rr * 131 + Math.round(v * 63) + Math.round((params.tune ?? 0) * 10));
  const bright = 0.4 + 0.6 * v;
  const buf = (sec: number) => new Float32Array(Math.ceil(sec * sr));
  let out: Float32Array;
  const fold = (f: number, lo: number, hi: number) => { let x = f; while (x < lo) x *= 2; while (x >= hi) x /= 2; return x; };
  switch (model) {
    case 'kick': {
      out = buf(0.25 + 0.6 * dec);
      const punch = params.punch ?? 0.5;
      addSweep(out, sr, 55 * tune * (2.4 + 2.6 * punch), 52 * tune, 0.028, 0.16 * dec, 1, 0, params.drive ?? 0.2);
      addNoise(out, sr, r, 0.003, (params.click ?? 0.5) * 0.5 * bright, [new Biquad('highpass', 1800, 0.7, sr), new Biquad('lowpass', 7000 + 4000 * tone, 0.7, sr)]);
      addSweep(out, sr, 400 * tune, 140 * tune, 0.006, 0.012, 0.25 * (params.click ?? 0.5), 0);
      break;
    }
    case 'kick808': {
      out = buf(0.4 + 1.6 * dec);
      const f1 = 49 * tune;
      addSweep(out, sr, f1 * 2.6, f1, 0.022, 0.42 * dec, 1, 0, params.drive ?? 0.35);
      addSweep(out, sr, 900, 300, 0.003, 0.004, 0.15 * (params.click ?? 0.3), 0);
      break;
    }
    case 'snare': {
      out = buf(0.35 + 0.35 * dec);
      const f = 185 * tune;
      addMode(out, sr, f, 0.7, 0.055 * dec, 0, 0);
      addMode(out, sr, f * 1.78, 0.35, 0.035 * dec, 0, 0);
      const snappy = params.snappy ?? 0.7;
      addNoise(out, sr, r, 0.11 * dec, snappy * 0.6 * bright, [new Biquad('highpass', 1400 + 800 * tone, 0.7, sr), new Biquad('lowpass', 8000 + 5000 * tone, 0.7, sr)], 0.0008);
      if (params.rim) { addMode(out, sr, 520 * tune, 0.35 * params.rim, 0.06, 0, 0); addNoise(out, sr, r, 0.004, 0.6 * params.rim, [new Biquad('highpass', 3000, 0.7, sr)]); }
      break;
    }
    case 'rim': {
      out = buf(0.12);
      addMode(out, sr, 1650 * tune, 0.6, 0.012 * dec, 0, 0);
      addMode(out, sr, 470 * tune, 0.5, 0.018 * dec, 0, 0);
      addNoise(out, sr, r, 0.004, 0.4, [new Biquad('bandpass', 3200, 2, sr)]);
      break;
    }
    case 'stick': {
      out = buf(0.1);
      addMode(out, sr, 2300 * tune, 0.5, 0.008 * dec, 0, 0);
      addMode(out, sr, 820 * tune, 0.6, 0.014 * dec, 0, 0);
      addNoise(out, sr, r, 0.003, 0.35, [new Biquad('bandpass', 2500, 1.5, sr)]);
      break;
    }
    case 'clap': {
      out = buf(0.3 + 0.3 * dec);
      const f = new Biquad('bandpass', 1150 * tune * (0.8 + 0.4 * tone), 1.4, sr);
      for (const [d, a] of [[0, 0.7], [0.009, 0.8], [0.019, 0.75], [0.031, 0.6]] as [number, number][]) addNoise(out, sr, r, 0.006, a * bright, [f], 0.0003, Math.round((d + r() * 0.002) * sr), 0.03);
      addNoise(out, sr, r, 0.1 * dec, 0.35 * bright, [new Biquad('bandpass', 1300 * tune, 1.1, sr)], 0.001, Math.round(0.034 * sr));
      break;
    }
    case 'hat': {
      const open = clamp(params.open ?? 0, 0, 1);
      const pedal = (params.pedal ?? 0) > 0;
      const tau = pedal ? 0.012 : 0.03 + open * 0.42 * dec;
      out = buf(tau * 9.3 + 0.02);
      const ph = HAT_RATIOS.map(() => r() * TAU);
      const hp = new Biquad('highpass', 6800 + 1500 * tone, 0.9, sr);
      const bp = new Biquad('bandpass', 10000, 0.7, sr);
      for (let n = 0; n < out.length; n++) {
        let s = 0;
        for (let k = 0; k < 6; k++) s += Math.sin(ph[k] + (TAU * HAT_RATIOS[k] * 2 * tune * n) / sr) > 0 ? 1 : -1;
        const x = hp.run(s / 6 + (r() * 2 - 1) * 0.35);
        out[n] = (bp.run(x) * 0.6 + x * 0.6) * Math.exp(-n / sr / tau) * bright;
      }
      if (pedal) addNoise(out, sr, r, 0.01, 0.3, [new Biquad('bandpass', 900, 1, sr)]);
      break;
    }
    case 'cymbal': {
      const size = clamp(params.size ?? 1, 0.2, 3);
      const trash = params.trash ?? 0;
      const bell = params.bell ?? 0;
      const tau = 0.45 * size * dec;
      out = buf(Math.min(6, tau * 7 + 0.1));
      const parts = cymbalPartials(r, 34, 380 * tune, 11000);
      parts.forEach((f) => addMode(out, sr, f, 0.05 * (0.5 + r()), tau * (0.25 + r() * 0.9) * (f > 5000 ? 0.7 : 1), 0, r() * TAU));
      if (bell > 0) [1, 1.51, 2.13, 2.71].forEach((k, i) => addMode(out, sr, 640 * tune * k, bell * 0.35 / (i + 1), tau * 1.3, 0, 0));
      addNoise(out, sr, r, tau * 0.55, 0.32 * bright, [new Biquad('highpass', 4200 + 2000 * tone, 0.7, sr)], 0.002);
      if (trash > 0) for (let n = 0; n < out.length; n++) out[n] = out[n] * (1 - trash) + trash * Math.tanh(out[n] * 6) * 0.5;
      addNoise(out, sr, r, 0.004, 0.4 * bright, [new Biquad('highpass', 2500, 0.7, sr)]);
      break;
    }
    case 'tom': case 'conga': case 'bongo': case 'taiko': case 'timpani': case 'frame': {
      const base = { tom: 140, conga: 210, bongo: 380, taiko: 78, timpani: 98, frame: 190 }[model];
      const f0 = base * tune;
      const life = { tom: 0.13, conga: 0.1, bongo: 0.055, taiko: 0.32, timpani: 0.6, frame: 0.075 }[model] * dec;
      const slap = params.slap ?? (model === 'bongo' ? 0.3 : 0.1);
      const bend = params.bend ?? (model === 'tom' || model === 'taiko' ? 0.08 : 0.03);
      out = buf(life * 9.3 + 0.05);
      const ratios = model === 'timpani' ? [1, 1.504, 1.742, 2.0, 2.245] : MEMBRANE;
      ratios.forEach((k, i) => {
        const amp = (i === 0 ? 1 : 0.45 / i) * (i > 2 ? bright : 1);
        addSweep(out, sr, f0 * k * (1 + bend), f0 * k, 0.05, life / (1 + i * 0.7), amp * 0.6, 0);
      });
      addNoise(out, sr, r, 0.008 + 0.02 * slap, (0.2 + slap) * 0.45 * bright, [new Biquad('bandpass', f0 * 6 + 1200 * tone, 1, sr)]);
      if ((params.jingle ?? 0) > 0) addNoise(out, sr, r, 0.12, params.jingle * 0.25, [new Biquad('highpass', 6500, 0.7, sr)], 0.003);
      break;
    }
    case 'timbale': {
      out = buf(0.9 * dec + 0.1);
      const f0 = 420 * tune;
      addSweep(out, sr, f0 * 1.04, f0, 0.03, 0.12 * dec, 0.6, 0);
      [3.1, 4.7, 6.3, 7.9].forEach((k, i) => addMode(out, sr, f0 * k, 0.12 / (i + 1), 0.18 * dec, 0, r() * TAU));
      addNoise(out, sr, r, 0.006, 0.4 * bright, [new Biquad('highpass', 2500, 0.7, sr)]);
      break;
    }
    case 'cowbell': {
      out = buf(0.5 * dec + 0.05);
      const bp = new Biquad('bandpass', 2600 * tune, 1.3, sr);
      for (let n = 0; n < out.length; n++) {
        const t = n / sr;
        const s = (Math.sin(TAU * 540 * tune * t) > 0 ? 1 : -1) + (Math.sin(TAU * 800 * tune * t) > 0 ? 1 : -1);
        out[n] = (bp.run(s * 0.5) + s * 0.08) * (t < 0.02 ? 1 : Math.exp(-(t - 0.02) / (0.09 * dec))) * bright;
      }
      break;
    }
    case 'woodblock': {
      out = buf(0.15);
      addMode(out, sr, 1850 * tune, 0.8, 0.022 * dec, 0, 0);
      addMode(out, sr, 1850 * tune * 2.7, 0.2, 0.01 * dec, 0, 0);
      break;
    }
    case 'shaker': {
      out = buf(0.18 * dec + 0.03);
      addNoise(out, sr, r, 0.045 * dec, 0.6 * bright, [new Biquad('bandpass', 6500 + 2500 * tone, 1.3, sr)], 0.012);
      break;
    }
    case 'tamb': {
      out = buf(0.35 * dec + 0.05);
      for (let i = 0; i < 9; i++) addMode(out, sr, 4500 + r() * 6000, 0.05, 0.08 * dec * (0.5 + r()), Math.round(r() * 0.008 * sr), r() * TAU);
      addNoise(out, sr, r, 0.07 * dec, 0.35 * bright, [new Biquad('bandpass', 7200, 1.2, sr)], 0.002);
      break;
    }
    case 'triangle': {
      out = buf(2.2 * dec);
      [1, 2.76, 5.4, 8.93, 13.3].forEach((k, i) => addMode(out, sr, 1180 * tune * k, 0.3 / (i + 1), 0.45 * dec, 0, 0));
      break;
    }
    case 'chenda': {
      // Kerala chenda: very tight goat-skin head struck with curved sticks: a cracking attack over a high, short ring
      out = buf(0.35 * dec + 0.05);
      const f0 = 330 * tune;
      MEMBRANE.slice(0, 4).forEach((k, i) => addSweep(out, sr, f0 * k * 1.06, f0 * k, 0.02, 0.06 * dec / (1 + i * 0.5), 0.5 / (i + 1), 0));
      addNoise(out, sr, r, 0.03 * dec, 0.75 * bright, [new Biquad('bandpass', 2800 + 1500 * tone, 1.1, sr)], 0.0003);
      addNoise(out, sr, r, 0.004, 0.5, [new Biquad('highpass', 4000, 0.7, sr)]);
      break;
    }
    case 'urumi': {
      // urumi: friction drum played by rubbing a stick; the pitch groans up and down
      const dur = 0.5 * dec + 0.2;
      out = buf(dur + 0.1);
      const fA = 160 * tune, fB = fA * (1.6 + 0.4 * tone);
      let ph = 0;
      for (let n = 0; n < out.length; n++) {
        const t = n / sr;
        const x = Math.min(1, t / dur);
        const f = fA + (fB - fA) * Math.sin(Math.PI * x);
        ph += (TAU * f) / sr;
        const saw = (ph / TAU) % 1 * 2 - 1;
        const grit = 0.75 + 0.25 * Math.sin(TAU * 33 * t) + (r() - 0.5) * 0.3;
        out[n] = saw * grit * Math.sin(Math.PI * x) * 0.6;
      }
      new Biquad('lowpass', 2400, 1.2, sr).process(out);
      new Biquad('peaking', 700, 2, sr, 6).process(out);
      break;
    }
    case 'dhol': case 'dholak': {
      // two heads: bass (dagga / "ge") and treble (tilli / "na"); `head` 0 = bass, 1 = treble
      const treble = (params.head ?? 0) > 0.5;
      out = buf(treble ? 0.4 : 0.7 * dec + 0.1);
      if (treble) {
        const f0 = (model === 'dhol' ? 520 : 610) * tune;
        addMode(out, sr, f0, 0.6, 0.07 * dec, 0, 0);
        addMode(out, sr, f0 * 2.01, 0.25, 0.05 * dec, 0, 0);
        addNoise(out, sr, r, 0.012, 0.6 * bright, [new Biquad('highpass', 2500, 0.7, sr)]);
      } else {
        const f0 = (model === 'dhol' ? 75 : 95) * tune;
        addSweep(out, sr, f0 * (model === 'dholak' ? 0.85 : 1.35), f0 * (model === 'dholak' ? 1.25 : 1), model === 'dholak' ? 0.12 : 0.04, 0.12 * dec, 1, 0, 0.2);
        addNoise(out, sr, r, 0.02, 0.3 * bright, [new Biquad('lowpass', 900, 0.7, sr)]);
      }
      break;
    }
    case 'morsing': {
      // jaw harp: a buzzing reed at the tonic with the mouth formant swept by the tongue
      out = buf(0.55 * dec + 0.1);
      const f0 = fold(tonicHz * tune, 90, 180);
      let ph = 0;
      const tmp = new Float32Array(out.length);
      for (let n = 0; n < out.length; n++) { ph += (TAU * f0) / sr; tmp[n] = (((ph / TAU) % 1) * 2 - 1) * Math.exp(-n / sr / (0.18 * dec)); }
      const bp = new Biquad('bandpass', 700, 4, sr);
      for (let n = 0; n < out.length; n++) {
        if (n % 64 === 0) bp.set('bandpass', 600 + 1500 * Math.sin(Math.min(1, n / sr / 0.35) * Math.PI * (0.6 + 0.4 * tone)), 5, sr);
        out[n] = bp.run(tmp[n]) * 2 + tmp[n] * 0.15;
      }
      break;
    }
    case 'thavil': {
      // thavil: thick right head struck with the palm (low, booming) or the left head with a stick (sharp crack)
      const stick = (params.head ?? 0) > 0.5;
      out = buf(stick ? 0.25 : 0.6 * dec);
      if (stick) {
        addNoise(out, sr, r, 0.018, 0.8 * bright, [new Biquad('bandpass', 2400 + 1500 * tone, 1.2, sr)], 0.0002);
        addMode(out, sr, 880 * tune, 0.35, 0.035, 0, 0);
      } else {
        addSweep(out, sr, 95 * tune, 55 * tune, 0.05, 0.13 * dec, 1, 0, 0.3);
        addNoise(out, sr, r, 0.03, 0.35, [new Biquad('lowpass', 500, 0.7, sr)]);
      }
      break;
    }
    case 'mridangam': case 'tabla': {
      // right head with a loaded centre: nearly harmonic modes tuned to Sa. `stroke` 0 open (nam/na), 1 closed (dhi/tin), 2 bass (thom/ge)
      const stroke = Math.round(params.stroke ?? 0);
      const f0 = fold(tonicHz * tune, model === 'tabla' ? 300 : 220, model === 'tabla' ? 600 : 440);
      out = buf(stroke === 0 ? 0.9 * dec : 0.5);
      if (stroke === 2) {
        addSweep(out, sr, model === 'tabla' ? 80 : 120, model === 'tabla' ? 105 : 72, model === 'tabla' ? 0.15 : 0.07, 0.11 * dec, 1, 0);
      } else {
        const life = stroke === 0 ? 0.11 * dec : 0.035;
        [1, 2, 3, 4, 5].forEach((k, i) => addMode(out, sr, f0 * k * (1 + 0.003 * i), (i === 0 ? 0.8 : 0.5 / i) * (i > 1 ? bright : 1), life / (1 + i * 0.5), 0, 0));
        addNoise(out, sr, r, 0.006, 0.35 * bright, [new Biquad('highpass', 3000, 0.7, sr)]);
      }
      break;
    }
    case 'ghatam': {
      const low = (params.stroke ?? 0) > 0.5;
      out = buf(0.3);
      if (low) addSweep(out, sr, 170 * tune, 95 * tune, 0.05, 0.05 * dec, 1, 0);
      else { addSweep(out, sr, 560 * tune, 470 * tune, 0.02, 0.03 * dec, 0.6, 0); addNoise(out, sr, r, 0.008, 0.45 * bright, [new Biquad('bandpass', 2400, 2, sr)]); }
      break;
    }
    case 'kanjira': {
      out = buf(0.4 * dec + 0.05);
      const bend = params.bend ?? 0;
      addSweep(out, sr, 230 * tune * (1 + bend), 190 * tune, 0.06, 0.06 * dec, 0.8, 0);
      addNoise(out, sr, r, 0.07 * dec, 0.25 * bright, [new Biquad('highpass', 6500, 0.7, sr)], 0.002);
      break;
    }
    case 'impact': {
      out = buf(2.2 * dec);
      addSweep(out, sr, 110 * tune, 36 * tune, 0.3, 0.45 * dec, 1, 0, 0.4);
      addNoise(out, sr, r, 0.25 * dec, 0.45, [new Biquad('lowpass', 900, 0.7, sr)], 0.002);
      addNoise(out, sr, r, 0.5 * dec, 0.2 * bright, [new Biquad('highpass', 4500, 0.7, sr)], 0.003);
      break;
    }
    case 'riser': {
      // noise sweep plus a rising tone; `length` in seconds
      const dur = clamp(params.length ?? 2, 0.5, 8);
      out = buf(dur + 0.05);
      const bp = new Biquad('bandpass', 400, 1.6, sr);
      let ph = 0;
      for (let n = 0; n < out.length; n++) {
        const x = Math.min(1, n / sr / dur);
        if (n % 64 === 0) bp.set('bandpass', 300 * Math.pow(30, x), 1.6, sr);
        ph += (TAU * 120 * tune * Math.pow(8, x)) / sr;
        out[n] = (bp.run(r() * 2 - 1) * 0.9 + 0.12 * tone * Math.sin(ph)) * Math.pow(x, 2) * (x < 0.98 ? 1 : (1 - x) / 0.02);
      }
      break;
    }
    case 'snap': {
      out = buf(0.1);
      addNoise(out, sr, r, 0.012, 0.9, [new Biquad('bandpass', 2700 * tune, 2.2, sr)], 0.0002);
      break;
    }
    case 'zap': {
      out = buf(0.3 * dec + 0.05);
      addSweep(out, sr, 3200 * tune, 90 * tune, 0.03, 0.06 * dec, 0.8, 0);
      break;
    }
    case 'noise':
    default: {
      out = buf(0.3 * dec + 0.05);
      addNoise(out, sr, r, 0.06 * dec, 0.6, [new Biquad('bandpass', 1000 + 8000 * tone, 0.8, sr)]);
    }
  }
  rampIn(out, 0.0002 * sr);
  fadeOut(out, Math.min(0.05, out.length / sr / 4), sr);
  return normalize(out, velLevel(v) * clamp(params.level ?? 1, 0, 2));
}

// ------------------------------------------------------------------------------------------------ analysis helpers (tests and self-test)

/** RMS over a window (seconds). */
export function rms(buf: Float32Array, from = 0, to = buf.length): number {
  let s = 0;
  const a = Math.max(0, from), b = Math.min(buf.length, to);
  for (let i = a; i < b; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / Math.max(1, b - a));
}

/** Fundamental estimate by autocorrelation over [lo, hi] Hz. */
export function estimatePitch(buf: Float32Array, sr: number, lo = 40, hi = 2000, start = 0.05, win = 0.2): number {
  const a = Math.floor(start * sr), n = Math.min(Math.floor(win * sr), buf.length - a);
  if (n < 64) return 0;
  const minLag = Math.floor(sr / hi), maxLag = Math.min(n - 1, Math.ceil(sr / lo));
  let best = 0, bestLag = 0;
  const corr: number[] = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += buf[a + i] * buf[a + i + lag];
    corr[lag] = s;
    if (s > best) { best = s; bestLag = lag; }
  }
  // prefer the shortest lag that is almost as strong (avoids octave errors); only a real peak counts, not the edge of
  // the search range (for low notes the correlation at the shortest lag is still high without being a peak)
  for (let lag = minLag + 1; lag < bestLag; lag++) if (corr[lag] > best * 0.92 && corr[lag] > corr[lag - 1] && corr[lag] >= corr[lag + 1]) { bestLag = lag; break; }
  if (!bestLag) return 0;
  const y0 = corr[bestLag - 1] ?? 0, y1 = corr[bestLag], y2 = corr[bestLag + 1] ?? 0;
  const d = (y0 - 2 * y1 + y2) !== 0 ? (0.5 * (y0 - y2)) / (y0 - 2 * y1 + y2) : 0;
  return sr / (bestLag + d);
}

/** Magnitude spectrum (2048-point FFT, Hann window) of the window starting at `start` seconds. */
export function spectrum(buf: Float32Array, start = 0.02, n = 2048, sr = RENDER_SR): Float64Array {
  const a = Math.max(0, Math.floor(start * sr));
  const frame = new Float64Array(n);
  const w = hann(n);
  for (let i = 0; i < n && a + i < buf.length; i++) frame[i] = buf[a + i] * w[i];
  const mag = new Float64Array(n / 2 + 1);
  new FFT(n).magPair(frame, null, mag, null);
  return mag;
}

/** Spectral centroid (Hz). */
export function centroid(buf: Float32Array, sr: number, start = 0.02): number {
  const mag = spectrum(buf, start, 2048, sr);
  let num = 0, den = 0;
  for (let k = 1; k < mag.length; k++) { num += mag[k] * (k * sr) / 2048; den += mag[k]; }
  return den > 0 ? num / den : 0;
}

/** Coarse timbre fingerprint: log energy in 24 log-spaced bands at two moments plus the decay shape. */
export function fingerprint(buf: Float32Array, sr = RENDER_SR): number[] {
  const out: number[] = [];
  for (const at of [0.01, 0.25]) {
    const mag = spectrum(buf, at, 2048, sr);
    for (let b = 0; b < 24; b++) {
      const lo = Math.floor(2 + Math.pow(2, b * 0.4) - 1), hi = Math.floor(2 + Math.pow(2, (b + 1) * 0.4) - 1);
      let e = 0;
      for (let k = lo; k <= Math.min(hi, mag.length - 1); k++) e += mag[k] * mag[k];
      out.push(Math.log10(1e-9 + e));
    }
  }
  for (const [a, b] of [[0, 0.05], [0.05, 0.2], [0.2, 0.5], [0.5, 1], [1, 2]]) out.push(Math.log10(1e-6 + rms(buf, a * sr, b * sr)) * 4);
  return out;
}

/** Distance between two fingerprints (mean absolute difference after removing overall level). */
export function fingerprintDistance(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let ma = 0, mb = 0;
  for (let i = 0; i < 48 && i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= Math.min(48, n); mb /= Math.min(48, n);
  let d = 0;
  for (let i = 0; i < n; i++) d += Math.abs(i < 48 ? (a[i] - ma) - (b[i] - mb) : a[i] - b[i]);
  return d / n;
}
