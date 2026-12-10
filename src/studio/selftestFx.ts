// In-browser audio checks for the instrument effects (part of `npm run test:audio`; `-- --only=fx` runs just these).
// Test signals go through the real effect graph (fx/chain.ts) in an OfflineAudioContext, and what comes out is
// measured: harmonics, filter responses, modulation rates, echo times, reverb decay, dynamic range and latency.
import { FFT } from '../analysis/fft';
import { renderProject } from './engine';
import { buildFxChain } from './fx/chain';
import { fxTail } from './fx/specs';
import { rms } from './instruments/dsp';
import { blankProject, newTrack, type ParamValue, type Patch, type Project, type StudioNote } from './model';
import { projectEnd } from './compile';
import type { Check } from './selftest';

const SR = 44100;
type P = Record<string, ParamValue>;

const sine = (f: number, amp: number, sec: number, start = 0) => (sr: number) => {
  const x = new Float32Array(Math.round(sec * sr));
  for (let i = Math.round(start * sr); i < x.length; i++) x[i] = amp * Math.sin((2 * Math.PI * f * i) / sr) * Math.min(1, (i - start * sr) / 200);
  return [x];
};
const saw = (f: number, amp: number, sec: number) => (sr: number) => [Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => amp * (2 * ((f * i / sr) % 1) - 1))];
const noise = (amp: number, sec: number) => (sr: number) => {
  let s = 12345;
  return [Float32Array.from({ length: Math.round(sec * sr) }, () => { s = (s * 16807) % 2147483647; return amp * (s / 2147483647 * 2 - 1); })];
};
const impulse = (at: number, sec: number) => (sr: number) => { const x = new Float32Array(Math.round(sec * sr)); x[Math.round(at * sr)] = 1; return [x]; };

async function runFx(P: P, input: (sr: number) => Float32Array[], sec: number, bpm = 120): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.round(sec * SR), SR);
  const chans = input(SR);
  const buf = ctx.createBuffer(chans.length, chans[0].length, SR);
  chans.forEach((c, i) => buf.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const fx = buildFxChain(ctx, P, { bpm });
  if (fx) { src.connect(fx.input); fx.output.connect(ctx.destination); } else src.connect(ctx.destination);
  src.start(0);
  return ctx.startRendering();
}

const L = (b: AudioBuffer) => b.getChannelData(0);
const R = (b: AudioBuffer) => b.getChannelData(1);
const M = (b: AudioBuffer) => Float32Array.from(L(b), (v, i) => (v + R(b)[i]) / 2);
const dB = (r: number) => 20 * Math.log10(Math.max(1e-12, r));

/** Amplitude of one frequency over a stretch of signal (Hann-windowed Goertzel). */
function amp(x: Float32Array, from: number, to: number, f: number): number {
  const w = (2 * Math.PI * f) / SR, c = 2 * Math.cos(w);
  let s1 = 0, s2 = 0, wsum = 0;
  const n = to - from;
  for (let i = 0; i < n; i++) {
    const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    wsum += h;
    const s = x[from + i] * h + c * s1 - s2; s2 = s1; s1 = s;
  }
  return (2 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2))) / wsum;
}

/** Harmonic distortion: harmonics 2-10 against the fundamental (amplitude ratio). */
function thd(x: Float32Array, f0: number, from = Math.round(0.3 * SR), to = Math.round(0.8 * SR)): number {
  const a1 = amp(x, from, to, f0);
  let h = 0;
  for (let k = 2; k <= 10 && k * f0 < SR / 2; k++) h += amp(x, from, to, k * f0) ** 2;
  return Math.sqrt(h) / Math.max(1e-12, a1);
}

/** Power spectrum (Hann window, 8192 points) of a stretch starting at `from`. */
function spectrum(x: Float32Array, from: number): Float64Array {
  const n = 8192, fft = new FFT(n), re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = (x[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  fft.transform(re, im);
  return Float64Array.from({ length: n / 2 }, (_, k) => re[k] * re[k] + im[k] * im[k]);
}
const band = (spec: Float64Array, lo: number, hi: number) => {
  const k0 = Math.round((lo * 8192) / SR), k1 = Math.round((hi * 8192) / SR);
  let s = 0;
  for (let k = k0; k <= k1; k++) s += spec[k];
  return s / (k1 - k0 + 1);
};
function centroid(spec: Float64Array): number {
  let a = 0, b = 0;
  for (let k = 1; k < spec.length; k++) { const f = (k * SR) / 8192; a += f * spec[k]; b += spec[k]; }
  return a / Math.max(1e-12, b);
}

/** RMS per 5 ms frame. */
function envelope(x: Float32Array, from = 0, to = x.length): Float32Array {
  const hop = Math.round(0.005 * SR);
  const out = new Float32Array(Math.floor((to - from) / hop));
  for (let j = 0; j < out.length; j++) out[j] = rms(x, from + j * hop, from + (j + 1) * hop);
  return out;
}

/** Dominant modulation rate of an envelope (Hz), by autocorrelation between `lo` and `hi` Hz. */
function modRate(env: Float32Array, lo: number, hi: number): number {
  const fps = 200;
  const mean = env.reduce((s, v) => s + v, 0) / env.length;
  const e = Float32Array.from(env, (v) => v - mean);
  const lags: number[] = [], ac: number[] = [];
  for (let lag = Math.floor(fps / hi); lag <= Math.ceil(fps / lo) && lag < e.length / 2; lag++) {
    let s = 0;
    for (let i = 0; i + lag < e.length; i++) s += e[i] * e[i + lag];
    lags.push(lag); ac.push(s / (e.length - lag));
  }
  const best = Math.max(...ac);
  // the first local maximum close to the best one: the fundamental period, not a multiple of it
  for (let i = 1; i < ac.length - 1; i++) {
    if (ac[i] >= 0.85 * best && ac[i] >= ac[i - 1] && ac[i] >= ac[i + 1]) {
      // parabolic interpolation between frames for a finer period
      const d = (ac[i - 1] - ac[i + 1]) / (2 * (ac[i - 1] - 2 * ac[i] + ac[i + 1]) || 1);
      return fps / (lags[i] + Math.max(-0.5, Math.min(0.5, d)));
    }
  }
  return 0;
}

function corr(a: Float32Array, b: Float32Array): number {
  let ab = 0, aa = 0, bb = 0;
  const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length;
  for (let i = 0; i < a.length; i++) { const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; }
  return ab / Math.sqrt(Math.max(1e-24, aa * bb));
}

const energy = (x: Float32Array, at: number, half = 0.006) => { let s = 0; for (let i = Math.max(0, Math.round((at - half) * SR)); i < Math.min(x.length, Math.round((at + half) * SR)); i++) s += x[i] * x[i]; return s; };

/** Reverb time from the Schroeder energy-decay curve (the -5 to -25 dB slope, times 3). */
function t60(x: Float32Array, from: number): number {
  const edc = new Float64Array(x.length - from);
  let acc = 0;
  for (let i = x.length - 1; i >= from; i--) { acc += x[i] * x[i]; edc[i - from] = acc; }
  const db = (i: number) => 10 * Math.log10(edc[i] / edc[0]);
  let i5 = -1, i25 = -1;
  for (let i = 0; i < edc.length; i++) { if (i5 < 0 && db(i) <= -5) i5 = i; if (db(i) <= -25) { i25 = i; break; } }
  return i5 >= 0 && i25 > i5 ? ((i25 - i5) / SR) * 3 : 0;
}

function onset(x: Float32Array): number {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > peak / 4) return i / SR;
  return -1;
}

function project(patch: Patch, notes: StudioNote[]): Project {
  const p = blankProject('fx selftest');
  p.bpm = 120;
  p.master.comp.on = false;
  const t = newTrack('instrument', 'FX', 0);
  t.patch = patch;
  t.mix.reverb = 0; t.mix.delay = 0;
  t.regions = [{ id: 'r', name: '', start: 0, length: 8, notes }];
  p.tracks = [t];
  return p;
}

export async function fxChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });
  const f2 = (v: number) => v.toFixed(2), f3 = (v: number) => v.toFixed(3);

  // drive pedal
  {
    const t = async (type: string, g: number) => thd(M(await runFx({ 'fx.drive.on': 1, 'fx.drive.type': type, 'fx.drive.gain': g }, sine(220, 0.5, 1), 1)), 220);
    const od = [await t('overdrive', 0.1), await t('overdrive', 0.5), await t('overdrive', 0.9)];
    const fz = await t('fuzz', 0.5);
    add('Drive pedal: more drive, more harmonics; fuzz harsher than overdrive', od[0] < od[1] && od[1] < od[2] && fz > od[1],
      `THD overdrive ${od.map(f3).join(' < ')}, fuzz ${f3(fz)}`);
    const h2 = async (type: string) => { const x = M(await runFx({ 'fx.drive.on': 1, 'fx.drive.type': type, 'fx.drive.gain': 0.5 }, sine(220, 0.5, 1), 1)); return amp(x, 13230, 35280, 440) / amp(x, 13230, 35280, 220); };
    const odh2 = await h2('overdrive'), dsh2 = await h2('distortion');
    add('Overdrive clips asymmetrically (even harmonics), distortion symmetrically', odh2 > 0.02 && dsh2 < odh2 / 4, `2nd harmonic: overdrive ${f3(odh2)}, distortion ${f3(dsh2)}`);
  }

  // amp
  {
    const clean = thd(M(await runFx({ 'fx.amp.on': 1, 'fx.amp.model': 'clean', 'fx.amp.gain': 0.2 }, sine(220, 0.4, 1), 1)), 220);
    const lead = thd(M(await runFx({ 'fx.amp.on': 1, 'fx.amp.model': 'lead', 'fx.amp.gain': 0.8 }, sine(220, 0.4, 1), 1)), 220);
    add('Amp: the lead model at high gain distorts far more than the clean model', lead > 5 * clean && lead > 0.3, `THD clean ${f3(clean)}, lead ${f3(lead)}`);
    const lvl = async (P: P, f: number) => rms(M(await runFx({ 'fx.amp.on': 1, 'fx.amp.model': 'clean', 'fx.amp.gain': 0, ...P }, sine(f, 0.05, 1), 1)), 13230, 35280);
    const bass = dB((await lvl({ 'fx.amp.bass': 1 }, 100)) / (await lvl({ 'fx.amp.bass': 0 }, 100)));
    const treble = dB((await lvl({ 'fx.amp.treble': 1 }, 5000)) / (await lvl({ 'fx.amp.treble': 0 }, 5000)));
    add('Amp tone stack: bass and treble knobs', bass > 12 && treble > 12, `bass 0 to 1 at 100 Hz: +${bass.toFixed(1)} dB; treble 0 to 1 at 5 kHz: +${treble.toFixed(1)} dB`);
  }

  // cabinet
  {
    const tilt = async (P: P) => { const s = spectrum(M(await runFx(P, noise(0.3, 1), 1)), 8000); return dB(Math.sqrt(band(s, 8000, 12000) / band(s, 1000, 3000))); };
    const on = await tilt({ 'fx.cab.on': 1, 'fx.cab.type': '2x12' });
    const off = await tilt({});
    add('Cabinet rolls off the highs like a guitar speaker', on < -25 && off > -6, `8-12 kHz against 1-3 kHz: ${on.toFixed(1)} dB with the cabinet, ${off.toFixed(1)} dB without`);
  }

  // chorus
  {
    const b = await runFx({ 'fx.chorus.on': 1, 'fx.chorus.depth': 0.7, 'fx.chorus.mix': 0.6 }, sine(440, 0.4, 2), 2);
    const c = corr(L(b).subarray(22050, 66150), R(b).subarray(22050, 66150));
    const lv = dB(rms(M(b), 22050, 66150) / (0.4 / Math.SQRT2));
    add('Chorus widens a mono source without changing its level much', c < 0.95 && Math.abs(lv) < 3, `left/right correlation ${f3(c)}, level ${lv.toFixed(1)} dB`);
  }

  // phaser
  {
    // the response is the phaser's output spectrum over the same noise unprocessed, in third-octave bands
    const bands = (s: Float64Array, ref: Float64Array) => Array.from({ length: 16 }, (_, i) => { const lo = 200 * 2 ** (i / 3); return dB(Math.sqrt(band(s, lo, lo * 2 ** (1 / 3)) / band(ref, lo, lo * 2 ** (1 / 3)))); });
    const dryX = M(await runFx({}, noise(0.3, 3), 3));
    const ph = M(await runFx({ 'fx.phaser.on': 1, 'fx.phaser.rate': 0.4, 'fx.phaser.depth': 0.8, 'fx.phaser.feedback': 0.5, 'fx.phaser.mix': 0.5 }, noise(0.3, 3), 3));
    const w1 = Math.round(0.2 * SR), w2 = Math.round(1.45 * SR);
    const a = bands(spectrum(ph, w1), spectrum(dryX, w1)), b2 = bands(spectrum(ph, w2), spectrum(dryX, w2));
    const spread = (v: number[]) => Math.max(...v) - Math.min(...v);
    const moved = a.reduce((s, v, i) => s + Math.abs(v - b2[i]), 0) / a.length;
    add('Phaser cuts notches that move', spread(a) > 10 && moved > 2, `response spread ${spread(a).toFixed(1)} dB across 200 Hz-8 kHz, notches moved ${moved.toFixed(1)} dB on average between two moments`);
  }

  // tremolo and auto-pan
  {
    const b = await runFx({ 'fx.trem.on': 1, 'fx.trem.rate': 5, 'fx.trem.depth': 0.6 }, sine(440, 0.4, 3), 3);
    const env = envelope(M(b), 4410, 3 * SR - 4410);
    const rate = modRate(env, 2, 12);
    const sorted = [...env].sort((x, y) => x - y);
    const ratio = sorted[Math.floor(sorted.length * 0.03)] / sorted[Math.floor(sorted.length * 0.97)];
    add('Tremolo: level moves at the set rate and depth', Math.abs(rate - 5) < 0.3 && Math.abs(ratio - 0.4) < 0.12, `rate ${f2(rate)} Hz (set 5), trough/peak ${f2(ratio)} (expected 0.40)`);
    const s = await runFx({ 'fx.trem.on': 1, 'fx.trem.sync': 1, 'fx.trem.depth': 0.6 }, sine(440, 0.4, 4), 4, 90);
    const sr = modRate(envelope(M(s), 4410, 4 * SR - 4410), 0.5, 4);
    add('Tremolo follows the tempo (one cycle per beat at 90 BPM)', Math.abs(sr - 1.5) < 0.1, `${f2(sr)} Hz (expected 1.50)`);
    const p = await runFx({ 'fx.trem.on': 1, 'fx.trem.stereo': 1, 'fx.trem.rate': 2, 'fx.trem.depth': 1 }, sine(440, 0.4, 3), 3);
    const c = corr(envelope(L(p), 4410, 3 * SR - 4410), envelope(R(p), 4410, 3 * SR - 4410));
    add('Auto-pan moves the sound from side to side', c < -0.5, `left/right envelope correlation ${f2(c)}`);
  }

  // rotary speaker
  {
    const rate = async (speed: string) => modRate(envelope(L(await runFx({ 'fx.rotary.on': 1, 'fx.rotary.speed': speed, 'fx.rotary.depth': 0.8 }, sine(2000, 0.3, 5), 5)), 4410, 5 * SR - 4410), speed === 'fast' ? 3 : 0.4, speed === 'fast' ? 12 : 2);
    const fast = await rate('fast'), slow = await rate('slow');
    add('Rotary speaker: horn turns at the slow and fast speeds', Math.abs(fast - 6.8) < 0.6 && Math.abs(slow - 0.83) < 0.15, `fast ${f2(fast)} Hz (6.8), slow ${f2(slow)} Hz (0.83)`);
  }

  // delay
  {
    const b = await runFx({ 'fx.delay.on': 1, 'fx.delay.sync': 0.5, 'fx.delay.feedback': 0.5, 'fx.delay.mix': 1, 'fx.delay.tone': 1 }, impulse(0.1, 1.2), 1.2);
    const x = M(b);
    let pk = 0, pkAt = 0;
    for (let i = Math.round(0.2 * SR); i < Math.round(0.5 * SR); i++) if (Math.abs(x[i]) > pk) { pk = Math.abs(x[i]); pkAt = i / SR; }
    const e1 = energy(x, 0.35), e2 = energy(x, 0.6);
    const fb = Math.sqrt(e2 / e1);
    add('Delay: echoes at the synced time (1/8 note at 120 BPM) with the set feedback', Math.abs(pkAt - 0.35) < 0.003 && Math.abs(fb - 0.5) < 0.15,
      `first echo at ${(pkAt - 0.1).toFixed(3)} s after the hit (0.250), second/first ${f2(fb)} (0.50)`);
    const pp = await runFx({ 'fx.delay.on': 1, 'fx.delay.mode': 'pingpong', 'fx.delay.time': 0.2, 'fx.delay.feedback': 0.6, 'fx.delay.mix': 1 }, impulse(0.05, 1), 1);
    const first = dB(Math.sqrt(energy(L(pp), 0.25) / Math.max(1e-20, energy(R(pp), 0.25))));
    const second = dB(Math.sqrt(energy(R(pp), 0.45) / Math.max(1e-20, energy(L(pp), 0.45))));
    add('Ping-pong delay alternates between the speakers', first > 20 && second > 20, `first echo left over right ${first.toFixed(0)} dB, second right over left ${second.toFixed(0)} dB`);
  }

  // reverb
  {
    const rt = async (decay: number, type = 'hall') => t60(L(await runFx({ 'fx.reverb.on': 1, 'fx.reverb.type': type, 'fx.reverb.decay': decay, 'fx.reverb.mix': 1, 'fx.reverb.predelay': 0 }, impulse(0.05, decay * 1.6 + 0.3), decay * 1.6 + 0.3)), Math.round(0.052 * SR));
    const long = await rt(2.4), short = await rt(0.7, 'room'), plate = await rt(1.5, 'plate');
    add('Reverb decay time follows the setting', Math.abs(long - 2.4) < 0.6 && Math.abs(short - 0.7) < 0.25 && Math.abs(plate - 1.5) < 0.4,
      `hall 2.4 s: ${f2(long)} s; room 0.7 s: ${f2(short)} s; plate 1.5 s: ${f2(plate)} s`);
  }

  // auto-wah
  {
    const c = async (a: number) => centroid(spectrum(M(await runFx({ 'fx.wah.on': 1, 'fx.wah.sens': 0.7, 'fx.wah.mix': 1 }, saw(110, a, 1), 1)), Math.round(0.4 * SR)));
    const quiet = await c(0.04), loud = await c(0.5);
    add('Auto-wah opens up as the playing gets louder', loud > 1.5 * quiet, `spectral centroid ${quiet.toFixed(0)} Hz soft, ${loud.toFixed(0)} Hz loud`);
  }

  // compressor
  {
    const sig = (sr: number) => { const n = Math.round(1.2 * sr), x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = (i < 0.6 * sr ? 0.03 : 0.5) * Math.sin((2 * Math.PI * 220 * i) / sr); return [x]; };
    const b = M(await runFx({ 'fx.comp.on': 1, 'fx.comp.sustain': 0.9 }, sig, 1.2));
    const range = dB(rms(b, Math.round(0.9 * SR), Math.round(1.15 * SR)) / rms(b, Math.round(0.3 * SR), Math.round(0.55 * SR)));
    add('Compressor narrows the dynamic range', range < 15, `a 24.4 dB step comes out as ${range.toFixed(1)} dB`);
  }

  // a guitar through the amp, cabinet and delay, in a project
  {
    const P: P = { body: 'electric', 'fx.drive.on': 1, 'fx.drive.gain': 0.4, 'fx.amp.on': 1, 'fx.amp.model': 'crunch', 'fx.amp.gain': 0.6, 'fx.cab.on': 1, 'fx.delay.on': 1, 'fx.delay.time': 0.3, 'fx.delay.feedback': 0.4 };
    const prj = project({ id: 'test.gtr', engine: 'pluck', name: 'Crunch', params: P }, [{ t: 0, d: 1, p: 52, v: 0.8 }, { t: 0, d: 1, p: 59, v: 0.8 }, { t: 0, d: 1, p: 64, v: 0.8 }]);
    const buf = await renderProject(prj);
    const x = M(buf);
    let finite = true, peak = 0;
    for (const v of x) { if (!Number.isFinite(v)) { finite = false; break; } peak = Math.max(peak, Math.abs(v)); }
    const end = (projectEnd(prj) * 60) / prj.bpm;
    const tail = fxTail(P, 120);
    add('Guitar through drive, amp, cabinet and delay renders cleanly, with room for the echoes', finite && peak <= 1.0001 && rms(x) > 0.005 && buf.duration >= end + tail,
      `peak ${f3(peak)}, ${buf.duration.toFixed(2)} s rendered for ${end.toFixed(2)} s of music plus a ${tail.toFixed(2)} s effect tail`);
  }

  // level matching at the reference instrument level: switching a unit on changes the tone, not the loudness
  {
    const ref = 0.08 * Math.SQRT2; // a sine at -22 dBFS RMS
    const units: [string, P][] = [
      ['compressor', { 'fx.comp.on': 1, 'fx.comp.sustain': 0.6 }],
      ['overdrive', { 'fx.drive.on': 1, 'fx.drive.gain': 0.5 }],
      ['distortion', { 'fx.drive.on': 1, 'fx.drive.type': 'distortion', 'fx.drive.gain': 0.7 }],
      ['fuzz', { 'fx.drive.on': 1, 'fx.drive.type': 'fuzz', 'fx.drive.gain': 0.5 }],
      ['clean amp', { 'fx.amp.on': 1, 'fx.amp.model': 'clean' }],
      ['crunch amp', { 'fx.amp.on': 1, 'fx.amp.model': 'crunch', 'fx.amp.gain': 0.6 }],
      ['lead amp', { 'fx.amp.on': 1, 'fx.amp.model': 'lead', 'fx.amp.gain': 0.6 }],
      ['bass amp', { 'fx.amp.on': 1, 'fx.amp.model': 'bass' }],
    ];
    const res: string[] = [];
    let worst = 0;
    for (const [name, P] of units) {
      const b = M(await runFx(P, sine(330, ref, 1), 1));
      const d = dB(rms(b, Math.round(0.4 * SR), Math.round(0.9 * SR)) / (ref / Math.SQRT2));
      worst = Math.max(worst, Math.abs(d));
      res.push(`${name} ${d > 0 ? '+' : ''}${d.toFixed(1)}`);
    }
    add('Compressor, drives and amps are level-matched at instrument level', worst < 3, `output against input at -22 dBFS (dB): ${res.join(', ')}`);
  }

  // look-ahead compensation: a compressed synth starts on time
  {
    const notes: StudioNote[] = [{ t: 1, d: 0.5, p: 60, v: 0.8 }];
    const syn = (P: P): Patch => ({ id: 'test.syn', engine: 'synth', name: 'Synth', params: { 'env1.a': 0.001, ...P } });
    const a = onset(M(await renderProject(project(syn({}), notes), { tail: 0.5 })));
    const b = onset(M(await renderProject(project(syn({ 'fx.comp.on': 1 }), notes), { tail: 0.5 })));
    add('Compressor look-ahead is compensated (notes stay in time)', a > 0 && Math.abs(a - b) < 0.0015, `onset ${(a * 1000).toFixed(1)} ms dry, ${(b * 1000).toFixed(1)} ms compressed`);
  }
  return out;
}
