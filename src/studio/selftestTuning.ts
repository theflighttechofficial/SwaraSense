// In-browser audio checks for tuning (part of `npm run test:audio`; `-- --only=tuning` runs just these): the pitch
// every engine renders in a project off equal temperament (FEATURES.md F15.1: within 3 cents of the scale), measured
// on the finished audio of the real engine.
//
// An instrument has a character of its own (vibrato, stretched partials, detuned oscillators), so each note is rendered
// twice, in the scale and in equal temperament, and the distance between the two must be the scale's offset. Engines
// with an exact pitch are measured against the scale directly as well.
import { getInstrument } from '../engine/voices';
import { renderProject } from './engine';
import { hz } from './instruments/dsp';
import { libraryKV, memoryKV, setLibraryKV, type KV } from './library/kv';
import { importSample } from './library/sampleStore';
import { writeWav } from './library/wav';
import { blankProject, newTrack, type Patch, type Project, type SampleZone, type StudioNote, type Track } from './model';
import type { Check } from './selftest';
import { centsOf } from './tuning';
import { getRaga, WORLD_SCALES } from '../theory/ragas';
import type { Tuning } from '../theory/tuning';

const SR = 44100;
/** Seconds between notes: each has died away before the next, so nothing else sounds near the one measured. */
const GAP = 2;

interface Probe { name: string; patch?: Patch; instrument?: string; sa: number; /** when to listen, in seconds from the note's start */ from: number; to: number; /** the sound has an exact pitch */ exact?: boolean }
const patch = (engine: string, params: Patch['params'] = {}, zones?: SampleZone[]): Patch => ({ id: `test.${engine}`, engine, name: engine, params, ...(zones ? { zones } : {}) });

const PROBES: Probe[] = [
  { name: 'Piano', patch: patch('piano'), sa: 60, from: 0.1, to: 0.7 },
  { name: 'Electric piano', patch: patch('epiano', { model: 'rhodes' }), sa: 60, from: 0.1, to: 0.7 },
  { name: 'Plucked string (oud)', patch: patch('pluck', { body: 'oud' }), sa: 60, from: 0.1, to: 0.6 },
  { name: 'Mallet (saron)', patch: patch('mallet', { model: 'saron' }), sa: 60, from: 0.08, to: 0.6 },
  { name: 'Synth', patch: patch('synth', { 'osc1.wave': 'saw', 'filter.cutoff': 2500 }), sa: 60, from: 0.15, to: 0.8, exact: true },
  { name: 'Organ', patch: patch('organ', { db1: 0, db2: 0, db3: 8, db4: 6 }), sa: 60, from: 0.15, to: 0.8, exact: true },
  { name: 'Bowed (violin)', patch: patch('bowed', { model: 'violin' }), sa: 62, from: 0.25, to: 0.85 },
  { name: 'Wind (ney)', patch: patch('wind', { model: 'ney' }), sa: 62, from: 0.25, to: 0.85 },
  { name: '1.4 voice (veena)', instrument: 'veena', sa: 60, from: 0.1, to: 0.6 },
  { name: '1.4 voice (flute)', instrument: 'flute', sa: 60, from: 0.25, to: 0.85 },
];

function scaleProject(pr: Probe, ragaId: string, tuning?: Tuning): Project {
  const p = blankProject('tuning selftest');
  p.bpm = 60;
  p.ragaId = ragaId;
  p.tonicMidi = pr.sa;
  if (tuning) p.tuning = tuning;
  p.master.comp.on = false;
  const t: Track = newTrack('instrument', 'Probe', 0, pr.instrument);
  if (pr.patch) t.patch = pr.patch;
  t.mix.reverb = 0; t.mix.delay = 0;
  const notes: StudioNote[] = getRaga(ragaId).notes.map((n, i) => ({ t: i * GAP, d: 1, p: pr.sa + n, v: 0.75 }));
  t.regions = [{ id: 'r', name: '', start: 0, length: notes.length * GAP, notes }];
  p.tracks = [t];
  return p;
}

/**
 * Frequency of the partial nearest `f`, averaged over a stretch of sound: the signal is turned down to zero at `f` in
 * Hann windows 40 ms apart, and what phase is left moving between them is the distance from `f`.
 */
export function partialHz(x: Float32Array, sr: number, f: number, from: number, to: number): number {
  const win = Math.min(0.2, (to - from) / 2), hop = 0.04, n = Math.round(win * sr);
  const phase = (at: number): [number, number] => {
    const a = Math.round(at * sr);
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)), ph = (2 * Math.PI * f * (a + i)) / sr, v = (x[a + i] ?? 0) * w;
      re += v * Math.cos(ph); im -= v * Math.sin(ph);
    }
    return [Math.atan2(im, re), Math.hypot(re, im)];
  };
  let sum = 0, weight = 0, prev = phase(from);
  for (let at = from + hop; at + win <= to + 1e-9; at += hop) {
    const cur = phase(at);
    let d = cur[0] - prev[0];
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    const w = Math.min(cur[1], prev[1]);
    sum += (d / (2 * Math.PI * hop)) * w; weight += w;
    prev = cur;
  }
  return weight ? f + sum / weight : 0;
}

const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const mono = (b: AudioBuffer): Float32Array => { const l = b.getChannelData(0), r = b.getChannelData(1); return Float32Array.from(l, (v, i) => (v + r[i]) / 2); };

/** For each note of the scale: how far its render is from equal temperament, and from the scale's exact pitch. */
async function measure(pr: Probe, ragaId: string, tuning?: Tuning): Promise<{ note: number; want: number; moved: number; off: number }[]> {
  const p = scaleProject(pr, ragaId, tuning);
  const eq = scaleProject(pr, ragaId, { mode: 'equal' });
  const [a, b] = [mono(await renderProject(p, { tail: 0.5 })), mono(await renderProject(eq, { tail: 0.5 }))];
  return getRaga(ragaId).notes.map((n, i) => {
    // some 1.4 voices sound an octave away from the note as written
    const want = centsOf(p, pr.sa + n), t = i * GAP, f = hz(pr.sa + n + (pr.instrument ? getInstrument(pr.instrument).octave : 0));
    const tuned = partialHz(a, SR, f * 2 ** (want / 1200), t + pr.from, t + pr.to), plain = partialHz(b, SR, f, t + pr.from, t + pr.to);
    return { note: n, want, moved: cents(tuned, plain), off: cents(tuned, f * 2 ** (want / 1200)) };
  });
}

export async function tuningChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });
  const previous = libraryKV();
  const kv: KV = memoryKV();
  setLibraryKV(kv);
  try {
    // a sampler zone recorded at A3, played over the whole scale
    const tone = Float32Array.from({ length: 2 * SR }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 220 * i) / SR) + 0.2 * Math.sin((2 * Math.PI * 440 * i) / SR));
    const { id } = await importSample(writeWav([tone], SR, {}), 'A3.wav', 'audio/wav', { kv });
    const zone: SampleZone = { sample: id, name: 'A3.wav', root: 57, lo: 0, hi: 127, vlo: 1, vhi: 127 };
    const probes: Probe[] = [...PROBES, { name: 'Sampler', patch: patch('sampler', {}, [zone]), sa: 60, from: 0.1, to: 0.8, exact: true }];

    for (const pr of probes) {
      const rows = await measure(pr, 'maqam-rast');
      const worst = Math.max(...rows.map((r) => Math.abs(r.moved - r.want)));
      const abs = Math.max(...rows.map((r) => Math.abs(r.off)));
      add(`${pr.name} plays Maqam Rast within 3 cents`, worst <= 3 && (!pr.exact || abs <= 3), `quarter tones moved ${rows.filter((r) => r.want).map((r) => r.moved.toFixed(1)).join(', ')} cents (want -50.0), worst error ${worst.toFixed(2)}; from the exact pitch ${abs.toFixed(2)}`);
    }

    // every scale, on an engine with an exact pitch
    const organ = PROBES.find((x) => x.name === 'Organ')!;
    for (const s of WORLD_SCALES.filter((x) => x.id !== 'maqam-rast')) {
      const rows = await measure(organ, s.id);
      const abs = Math.max(...rows.map((r) => Math.abs(r.off)));
      add(`${s.name} sounds at its own cents`, abs <= 3, `steps ${rows.map((r) => (r.note * 100 + r.want + r.off).toFixed(1)).join(' ')}; worst error ${abs.toFixed(2)} cents`);
    }

    // just intonation: the major third of Kalyani against Sa is 5/4
    const rows = await measure(organ, 'kalyani', { mode: 'just' });
    const third = rows.find((r) => r.note === 4)!;
    add('Just intonation plays pure intervals', rows.every((r) => Math.abs(r.off) <= 3) && Math.abs(400 + third.want + third.off - 386.31) <= 3, `Kalyani's Ga sounds ${(400 + third.want + third.off).toFixed(1)} cents above Sa (5/4 is 386.3)`);

    // and a raga nobody retuned is exactly where it was: the two renders are the same samples
    const plain = await renderProject(scaleProject(organ, 'kalyani'), { tail: 0.5 }), equal = await renderProject(scaleProject(organ, 'kalyani', { mode: 'equal' }), { tail: 0.5 });
    const x = plain.getChannelData(0), y = equal.getChannelData(0);
    let diff = 0;
    for (let i = 0; i < x.length; i++) diff = Math.max(diff, Math.abs(x[i] - y[i]));
    add('A raga without a tuning plays in equal temperament', diff === 0, `largest difference ${diff}`);
  } finally {
    setLibraryKV(previous);
  }
  return out;
}
