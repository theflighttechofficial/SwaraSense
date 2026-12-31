// Auto-tune for recorded or imported vocal clips (monophonic). Offline, runs in the app:
//   1. pitch detection with YIN on a 16 kHz copy, one frame every 10 ms,
//   2. each voiced frame is pulled toward the nearest allowed note (the song's raga, or all 12 notes),
//      with a retune speed (how fast it gets there), an amount, and "humanize" that keeps the singer's
//      vibrato and slides by correcting the slow pitch line instead of every wobble,
//   3. TD-PSOLA resynthesis: two-period Hann grains taken at pitch marks are overlap-added at the new
//      period, which changes pitch without changing length.
// Retune speed 0 with humanize 0 gives the hard, stepped "robot" effect on purpose.
// Limits: one voice at a time (no chords, no backing track), and breathy or very low voices may be
// detected less reliably; unvoiced parts (breaths, consonants) pass through untouched.

export interface TuneSettings {
  /** 'raga': snap to the notes of the project's raga; 'chromatic': all 12 notes */
  scale: 'raga' | 'chromatic';
  /** milliseconds to reach the target note (0 = instant, the hard-tune effect) */
  speed: number;
  /** 0..1 how much of the way to the target note */
  amount: number;
  /** 0..1 how much natural vibrato and slide to keep */
  humanize: number;
}

export const TUNE_PRESETS: { id: string; name: string; hint: string; s: TuneSettings }[] = [
  { id: 'natural', name: 'Natural', hint: 'Gentle and slow: fixes drifting notes, keeps vibrato and gamaka slides', s: { scale: 'raga', speed: 90, amount: 0.8, humanize: 0.7 } },
  { id: 'pop', name: 'Tight pop', hint: 'Fast and firm, like a polished film-pop vocal', s: { scale: 'raga', speed: 25, amount: 1, humanize: 0.35 } },
  { id: 'hard', name: 'Hard-tune effect', hint: 'Instant steps between notes: the robotic effect used as a sound', s: { scale: 'raga', speed: 0, amount: 1, humanize: 0 } },
];

export interface PitchTrack { hop: number; sr: number; f0: Float32Array; conf: Float32Array }
export interface TuneReport { voiced: number; meanCents: number; maxCents: number }

const DET_SR = 16000;
const FMIN = 70;
const FMAX = 1000;

type Yield = () => Promise<void>;
const noYield: Yield = async () => {};

/** Low-passed, resampled copy for pitch detection. */
function toDetectRate(x: Float32Array, sr: number): Float32Array {
  const k = Math.max(1, Math.round(sr / DET_SR / 1));
  const sm = new Float32Array(x.length);
  // moving average of about one output sample period: a cheap anti-alias filter that is plenty for pitch
  let acc = 0;
  for (let i = 0; i < x.length; i++) { acc += x[i]; if (i >= k) acc -= x[i - k]; sm[i] = acc / Math.min(i + 1, k); }
  const n = Math.floor((x.length * DET_SR) / sr);
  const out = new Float32Array(n);
  const step = sr / DET_SR;
  for (let i = 0; i < n; i++) {
    const p = i * step, j = Math.floor(p), f = p - j;
    out[i] = sm[j] * (1 - f) + (sm[Math.min(sm.length - 1, j + 1)] ?? 0) * f;
  }
  return out;
}

/** YIN pitch track: f0 in Hz (0 = unvoiced) every `hop` seconds. */
export async function detectPitch(x: Float32Array, sr: number, yieldFn: Yield = noYield): Promise<PitchTrack> {
  const y = toDetectRate(x, sr);
  const hopN = 160; // 10 ms at 16 kHz
  const tauMin = Math.floor(DET_SR / FMAX), tauMax = Math.ceil(DET_SR / FMIN);
  const W = 400; // 25 ms integration window
  const frames = Math.max(0, Math.floor((y.length - W - tauMax) / hopN) + 1);
  const f0 = new Float32Array(frames), conf = new Float32Array(frames);
  const d = new Float32Array(tauMax + 1);
  for (let fi = 0; fi < frames; fi++) {
    if (fi % 200 === 199) await yieldFn();
    const s = fi * hopN;
    let energy = 0;
    for (let j = 0; j < W; j++) energy += y[s + j] * y[s + j];
    if (energy / W < 1e-6) continue; // below about -60 dBFS: silence
    d[0] = 0;
    for (let tau = 1; tau <= tauMax; tau++) {
      let sum = 0;
      for (let j = 0; j < W; j++) { const v = y[s + j] - y[s + j + tau]; sum += v * v; }
      d[tau] = sum;
    }
    // cumulative mean normalised difference
    let run = 0;
    let best = -1;
    for (let tau = 1; tau <= tauMax; tau++) {
      run += d[tau];
      d[tau] = run > 0 ? (d[tau] * tau) / run : 1;
    }
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (d[tau] < 0.15) {
        while (tau + 1 <= tauMax && d[tau + 1] < d[tau]) tau++;
        best = tau;
        break;
      }
    }
    if (best < 0) continue;
    // parabolic interpolation around the minimum
    const a = d[best - 1] ?? d[best], b = d[best], c = d[best + 1] ?? d[best];
    const den = a - 2 * b + c;
    const shift = Math.abs(den) > 1e-9 ? (0.5 * (a - c)) / den : 0;
    const tau = best + Math.max(-0.5, Math.min(0.5, shift));
    f0[fi] = DET_SR / tau;
    conf[fi] = 1 - Math.min(1, b);
  }
  // 3-frame median removes single-frame octave errors
  const med = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const v = [f0[i - 1] ?? f0[i], f0[i], f0[i + 1] ?? f0[i]];
    med[i] = f0[i] ? v.filter((q) => q > 0).sort((p, q) => p - q)[Math.floor(v.filter((q) => q > 0).length / 2)] : 0;
  }
  return { hop: hopN / DET_SR, sr, f0: med, conf };
}

const midiOf = (f: number) => 69 + 12 * Math.log2(f / 440);

/**
 * Nearest allowed pitch (MIDI). `pcs` are pitch classes relative to `tonicMidi`; they may be fractions, for a scale tuned
 * off equal temperament (3.0, Phase 15).
 */
export function nearestAllowed(m: number, tonicMidi: number, pcs: number[] | null): number {
  if (!pcs || !pcs.length) return Math.round(m);
  let best = Math.round(m), dist = Infinity;
  for (const pc of pcs) {
    const low = tonicMidi + pc + 12 * Math.floor((m - tonicMidi - pc) / 12);
    for (const c of [low, low + 12]) {
      const dd = Math.abs(m - c);
      if (dd < dist - 1e-9 || (dd < dist + 1e-9 && c < best)) { dist = dd; best = c; }
    }
  }
  return best;
}

/** Correction in semitones for every pitch frame. */
export function correctionCurve(track: PitchTrack, s: TuneSettings, tonicMidi: number, pcs: number[] | null): Float32Array {
  const n = track.f0.length;
  const out = new Float32Array(n);
  const lpA = 1 - Math.exp(-track.hop / 0.15); // slow pitch line, below vibrato rate
  const spA = s.speed <= 0 ? 1 : 1 - Math.exp(-track.hop / (s.speed / 1000));
  let lp = 0, corr = 0, target = NaN, wasVoiced = false;
  for (let i = 0; i < n; i++) {
    const f = track.f0[i];
    if (!f) { corr = 0; wasVoiced = false; out[i] = 0; continue; }
    const m = midiOf(f);
    lp = wasVoiced ? lp + (m - lp) * lpA : m;
    const nearest = nearestAllowed(lp, tonicMidi, s.scale === 'raga' ? pcs : null);
    // stay on the current note until the voice is clearly closer to another one (no flutter between notes)
    if (!wasVoiced || Number.isNaN(target) || Math.abs(lp - target) > 0.65) target = nearest;
    const base = s.humanize * lp + (1 - s.humanize) * m;
    const raw = (target - base) * Math.max(0, Math.min(1, s.amount));
    corr = wasVoiced ? corr + (raw - corr) * spA : (s.speed <= 0 ? raw : raw * spA);
    out[i] = corr;
    wasVoiced = true;
  }
  return out;
}

/** TD-PSOLA: shift pitch by `semis` (per pitch frame) keeping the timing. */
export async function psola(x: Float32Array, sr: number, track: PitchTrack, semis: Float32Array, yieldFn: Yield = noYield): Promise<Float32Array> {
  const N = x.length;
  const frameAt = (i: number) => Math.min(track.f0.length - 1, Math.max(0, Math.round(i / sr / track.hop)));
  const unvoicedHop = Math.round(sr * 0.005);
  // analysis marks: one per pitch period in voiced parts. The first mark of a voiced run sits on the
  // waveform's biggest peak; the rest follow at exactly one period apart, so the grains stay in phase.
  const marks: number[] = [];
  const periods: number[] = [];
  let pos = 0;
  let inVoiced = false;
  while (pos < N) {
    const i = Math.round(pos);
    const f = track.f0.length ? track.f0[frameAt(i)] : 0;
    if (f > 0) {
      const P = sr / f;
      if (!inVoiced) {
        let pk = i, pv = -1;
        for (let j = i; j < Math.min(N, i + Math.ceil(P)); j++) { const v = Math.abs(x[j]); if (v > pv) { pv = v; pk = j; } }
        pos = pk;
        inVoiced = true;
      }
      if (pos >= N) break;
      marks.push(Math.round(pos)); periods.push(P);
      pos += P;
    } else {
      inVoiced = false;
      marks.push(i); periods.push(unvoicedHop);
      pos += unvoicedHop;
    }
  }
  const out = new Float32Array(N);
  const wsum = new Float32Array(N);
  let k = 0;
  let ts = marks[0] ?? 0;
  let count = 0;
  while (ts < N && marks.length) {
    while (k + 1 < marks.length && Math.abs(marks[k + 1] - ts) <= Math.abs(marks[k] - ts)) k++;
    const m = marks[k];
    const P = Math.max(2, Math.round(periods[k]));
    const voiced = track.f0[frameAt(m)] > 0;
    const ratio = voiced ? Math.pow(2, (semis[frameAt(m)] ?? 0) / 12) : 1;
    const t0 = Math.round(ts);
    for (let j = -P; j <= P; j++) {
      const src = m + j, dst = t0 + j;
      if (src < 0 || src >= N || dst < 0 || dst >= N) continue;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * j) / P);
      out[dst] += x[src] * w;
      wsum[dst] += w;
    }
    ts += voiced ? periods[k] / ratio : P;
    if (++count % 4000 === 0) await yieldFn();
  }
  for (let j = 0; j < N; j++) out[j] = wsum[j] > 1e-3 ? out[j] / Math.max(wsum[j], 0.6) : 0;
  return out;
}

/** Auto-tune a mono signal. Returns the processed audio and a short report. */
export async function autotune(x: Float32Array, sr: number, s: TuneSettings, tonicMidi: number, pcs: number[] | null, yieldFn: Yield = noYield): Promise<{ out: Float32Array; report: TuneReport; track: PitchTrack }> {
  const track = await detectPitch(x, sr, yieldFn);
  const semis = correctionCurve(track, s, tonicMidi, pcs);
  const out = await psola(x, sr, track, semis, yieldFn);
  let voiced = 0, sum = 0, max = 0;
  for (let i = 0; i < semis.length; i++) if (track.f0[i] > 0) { voiced++; const c = Math.abs(semis[i]) * 100; sum += c; if (c > max) max = c; }
  return { out, track, report: { voiced: semis.length ? voiced / semis.length : 0, meanCents: voiced ? sum / voiced : 0, maxCents: max } };
}

/** Auto-tune every channel of a clip with one pitch track taken from the mono mix (keeps stereo images aligned). */
export async function autotuneChannels(channels: Float32Array[], sr: number, s: TuneSettings, tonicMidi: number, pcs: number[] | null, yieldFn: Yield = noYield): Promise<{ out: Float32Array[]; report: TuneReport }> {
  const n = channels[0]?.length ?? 0;
  const mono = new Float32Array(n);
  for (const c of channels) for (let i = 0; i < n; i++) mono[i] += c[i] / channels.length;
  const first = await autotune(mono, sr, s, tonicMidi, pcs, yieldFn);
  if (channels.length === 1) return { out: [first.out], report: first.report };
  const semis = correctionCurve(first.track, s, tonicMidi, pcs);
  const out: Float32Array[] = [];
  for (const c of channels) out.push(await psola(c, sr, first.track, semis, yieldFn));
  return { out, report: first.report };
}
