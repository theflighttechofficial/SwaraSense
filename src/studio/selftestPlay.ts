// In-browser audio checks for how notes are played (part of `npm run test:audio`; `-- --only=play` runs just these):
// articulations on the realtime, rendered and drum engines, slides, and the guitar's picking patterns and power
// chords. Each check renders a small project through the real engine and measures the result.
import { renderProject } from './engine';
import { estimatePitch, rms } from './instruments/dsp';
import { Yin } from '../analysis/yin';
import { splineAt } from '../generate/gamaka';
import { blankProject, newTrack, type ParamValue, type Patch, type Project, type StudioNote } from './model';
import type { Check } from './selftest';
import { COMPOSERS } from '../compose/composers';
import type { ComposerId } from '../compose/part';
import { runJobs } from '../compose/song';
import { generateSong, paramsForStyle } from '../generate/arrange';
import { projectFromSong } from './fromSong';
import { projectFromProfile } from './fromProfile';
import { PROFILES } from '../compose/styles';
import { contextFor, playerOf } from './players';
import { newPattern } from './drummachine';

const SR = 44100;
type P = Record<string, ParamValue>;

function project(patch: Patch, notes: StudioNote[], kind: 'instrument' | 'drums' = 'instrument'): Project {
  const p = blankProject('play selftest');
  p.bpm = 120;
  p.master.comp.on = false;
  const t = newTrack(kind, 'Play', 0);
  t.patch = patch;
  t.mix.reverb = 0; t.mix.delay = 0;
  t.regions = [{ id: 'r', name: '', start: 0, length: 8, notes }];
  p.tracks = [t];
  return p;
}

async function stereo(patch: Patch, notes: StudioNote[], kind: 'instrument' | 'drums' = 'instrument', tail = 1): Promise<[Float32Array, Float32Array]> {
  const b = await renderProject(project(patch, notes, kind), { tail });
  return [b.getChannelData(0), b.getChannelData(1)];
}

async function mono(patch: Patch, notes: StudioNote[], kind: 'instrument' | 'drums' = 'instrument', tail = 1): Promise<Float32Array> {
  const [l, r] = await stereo(patch, notes, kind, tail);
  return Float32Array.from(l, (v, i) => (v + r[i]) / 2);
}

/**
 * Rate (Hz) of a level modulation between `from` and `to` (samples): the envelope (rectified, three 50 Hz smoothing
 * stages that remove the note's own pitch, 1 ms steps) is autocorrelated and the first peak at least 0.85 of the
 * strongest one is taken, refined by a parabola.
 */
function modRate(x: Float32Array, from: number, to: number, lo = 2, hi = 40): number {
  const k = 1 - Math.exp((-2 * Math.PI * 50) / SR), hop = SR / 1000;
  const env: number[] = [];
  let y1 = 0, y2 = 0, y3 = 0, next = 0;
  for (let i = from; i < to; i++) {
    y1 += k * (Math.abs(x[i]) - y1); y2 += k * (y1 - y2); y3 += k * (y2 - y3);
    if (i - from >= next) { env.push(y3); next += hop; }
  }
  const mean = env.reduce((a, b) => a + b, 0) / env.length;
  const e = env.map((v) => v - mean);
  const minLag = Math.floor(1000 / hi), maxLag = Math.ceil(1000 / lo);
  const ac: number[] = [];
  for (let lag = 0; lag <= maxLag + 1; lag++) { let s2 = 0; for (let i = 0; i + lag < e.length; i++) s2 += e[i] * e[i + lag]; ac.push(s2); }
  let best = -Infinity;
  for (let l = minLag; l <= maxLag; l++) best = Math.max(best, ac[l]);
  // a peak must top its neighbours within 6 ms, so any ripple left by the note's own pitch is not taken for one
  const peak = (l: number) => { for (let j = Math.max(0, l - 6); j <= Math.min(ac.length - 1, l + 6); j++) if (ac[j] > ac[l]) return false; return true; };
  for (let l = Math.max(1, minLag); l <= maxLag; l++) {
    if (ac[l] >= 0.85 * best && peak(l)) {
      const den = ac[l - 1] - 2 * ac[l] + ac[l + 1];
      return 1000 / (l + (den ? (0.5 * (ac[l - 1] - ac[l + 1])) / den : 0));
    }
  }
  return 0;
}

/** Mean power between two frequencies over a stretch (Goertzel at 25 Hz steps). */
function bandPower(x: Float32Array, from: number, to: number, lo: number, hi: number): number {
  let s2 = 0, n = 0;
  for (let f = lo; f <= hi; f += 25) { s2 += amp(x, from, to, f) ** 2; n++; }
  return s2 / Math.max(1, n);
}

const at = (s: number) => Math.round(s * SR);
const dB = (r: number) => 20 * Math.log10(Math.max(1e-12, r));
const midiOf = (f: number) => 69 + 12 * Math.log2(Math.max(1e-9, f) / 440);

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

/**
 * How much the attack energy rises at time `t` (seconds): energy of the signal's first difference (which stresses
 * attacks) in the 40 ms after `t` over the 40 ms before. A new note gives a large rise; a ringing chord falls (< 1).
 */
function rise(x: Float32Array, t: number): number {
  const e = (a: number, b: number) => {
    let s = 0;
    for (let k = Math.max(1, at(a)); k < Math.min(x.length, at(b)); k++) { const d = x[k] - x[k - 1]; s += d * d; }
    return s;
  };
  return e(t, t + 0.04) / Math.max(1e-12, e(t - 0.04, t));
}

const f1 = (v: number) => v.toFixed(1), f2 = (v: number) => v.toFixed(2);

export async function playChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });

  // articulations on a realtime synth: staccato length, accent and ghost level
  {
    // full velocity response, so the level follows the velocity the articulation plays at (0.6 here)
    const syn: Patch = { id: 'test.syn', engine: 'synth', name: 'Synth', params: { 'env1.a': 0.002, 'env1.s': 1, 'env1.r': 0.05, 'amp.vel': 1 } };
    const note = (a?: string): StudioNote[] => [{ t: 0, d: 1, p: 60, v: 0.6, ...(a ? { a } : {}) }];
    const [plain, stacc, accent, ghost] = await Promise.all([undefined, 'stacc', 'accent', 'ghost'].map((a) => mono(syn, note(a), 'instrument', 0.5)));
    const held = rms(plain, at(0.25), at(0.45)), short = rms(stacc, at(0.25), at(0.45));
    add('Staccato shortens a synth note', dB(short / held) < -30, `level 0.25-0.45 s into the note: ${f1(dB(short / held))} dB against the held note`);
    const lv = (x: Float32Array) => rms(x, at(0.05), at(0.4));
    const up = dB(lv(accent) / lv(plain)), down = dB(lv(ghost) / lv(plain));
    add('Accents play louder and ghost notes softer', up > 1.5 && down < -5, `accent ${up > 0 ? '+' : ''}${f1(up)} dB, ghost ${f1(down)} dB against a plain note (velocity 0.6, full velocity response)`);
  }

  // staccato on rendered engines: the piano's damper, and a marimba that would otherwise ring out
  {
    const piano: Patch = { id: 'test.piano', engine: 'piano', name: 'Piano', params: {} };
    const n = (a?: string): StudioNote[] => [{ t: 0, d: 2, p: 60, v: 0.7, ...(a ? { a } : {}) }];
    const [a, b] = await Promise.all([mono(piano, n()), mono(piano, n('stacc'))]);
    const r = dB(rms(b, at(0.4), at(0.9)) / rms(a, at(0.4), at(0.9)));
    const mal: Patch = { id: 'test.mallet', engine: 'mallet', name: 'Marimba', params: { model: 'vibes' } };
    const [c, d] = await Promise.all([mono(mal, n()), mono(mal, n('stacc'))]);
    const r2 = dB(rms(d, at(0.5), at(1.0)) / rms(c, at(0.5), at(1.0)));
    add('Staccato damps rendered notes (piano, and vibraphone that rings out)', r < -20 && r2 < -20, `piano ${f1(r)} dB, vibraphone ${f1(r2)} dB after 0.4-0.5 s`);
  }

  // a ghost note on a drum kit
  {
    const kit: Patch = { id: 'test.kit', engine: 'drumkit', name: 'Kit', params: { kit: 'studio' } };
    const hit = (a?: string): StudioNote[] => [{ t: 0, d: 0.25, p: 38, v: 0.8, ...(a ? { a } : {}) }];
    const [a, b] = await Promise.all([mono(kit, hit(), 'drums', 0.5), mono(kit, hit('ghost'), 'drums', 0.5)]);
    const r = dB(rms(b, 0, at(0.3)) / rms(a, 0, at(0.3)));
    add('Ghost notes on a drum kit are quieter', r < -4, `snare ghost note ${f1(r)} dB against a plain hit`);
  }

  // slide in: the note starts at the pitch of the one before and glides up
  {
    const syn: Patch = { id: 'test.syn', engine: 'synth', name: 'Synth', params: { 'env1.a': 0.002, 'env1.s': 1, 'env1.r': 0.005, 'osc1.wave': 'triangle', 'filter.cutoff': 18000 } };
    const line = (a?: string): StudioNote[] => [{ t: 0, d: 1, p: 57, v: 0.7 }, { t: 1, d: 1, p: 60, v: 0.7, ...(a ? { a } : {}) }];
    const [plain, slide] = await Promise.all([mono(syn, line(), 'instrument', 0.3), mono(syn, line('slide'), 'instrument', 0.3)]);
    const early = (x: Float32Array) => midiOf(estimatePitch(x, SR, 150, 600, 0.51, 0.025));
    const late = (x: Float32Array) => midiOf(estimatePitch(x, SR, 150, 600, 0.8, 0.1));
    const e0 = early(plain), e1 = early(slide), l1 = late(slide);
    add('Slide-in glides from the previous note', e0 > 59.6 && e1 < 59 && Math.abs(l1 - 60) < 0.3,
      `10-35 ms into the note: ${f2(e1)} with the slide, ${f2(e0)} without; settles on ${f2(l1)} (C4 = 60)`);
  }

  // Phase 8: controller lanes play. A pitch-bend lane at full scale raises the note by the bend range (2 semitones);
  // an expression lane at half level lowers it by about 6 dB. Live playback uses the same scheduler as this render.
  {
    const syn: Patch = { id: 'test.syn', engine: 'synth', name: 'Synth', params: { 'env1.a': 0.002, 'env1.s': 1, 'env1.r': 0.005, 'osc1.wave': 'triangle', 'filter.cutoff': 18000 } };
    const withCc = (cc: NonNullable<Project['tracks'][number]['regions'][number]['cc']>) => {
      const p = project(syn, [{ t: 0, d: 3, p: 60, v: 0.7 }]);
      p.tracks[0].regions[0].cc = cc;
      return renderProject(p, { tail: 0.3 }).then((b) => Float32Array.from(b.getChannelData(0), (v, i) => (v + b.getChannelData(1)[i]) / 2));
    };
    const [bent, plain, soft] = await Promise.all([
      withCc({ pb: [{ t: 0, v: 0 }, { t: 1, v: 0 }, { t: 2, v: 1 }] }),
      withCc({}),
      withCc({ expr: [{ t: 0, v: 1 }, { t: 1, v: 0.5 }] }),
    ]);
    const pitchAt = (x: Float32Array, sec: number) => midiOf(estimatePitch(x, SR, 150, 800, sec, 0.1));
    const b0 = pitchAt(bent, 0.25), b1 = pitchAt(bent, 1.2);
    add('A pitch-bend lane bends the note by the bend range', Math.abs(b0 - 60) < 0.3 && Math.abs(b1 - 62) < 0.3, `${f2(b0)} at the start, ${f2(b1)} after the bend reaches full scale (C4 = 60, range 2 semitones)`);
    const lv = (x: Float32Array) => rms(x, Math.round(0.9 * SR), Math.round(1.3 * SR));
    const drop = dB(lv(soft) / lv(plain));
    add('An expression lane lowers the level', drop < -4.5 && drop > -8, `${f1(drop)} dB at expression 0.5`);
  }

  // Phase 8: a drawn gamaka curve, rendered on a synth and on a sampled (rendered-buffer) engine and tracked with YIN,
  // follows the curve within 20 cents
  {
    const curve = [{ t: 0, c: -200 }, { t: 0.35, c: 150 }, { t: 0.7, c: 0 }, { t: 1, c: 0 }];
    const note: StudioNote = { t: 0, d: 4, p: 60, v: 0.8, g: { kind: 'curve', curve, tempo: false } };
    const syn: Patch = { id: 'test.syn', engine: 'synth', name: 'Synth', params: { 'env1.a': 0.002, 'env1.s': 1, 'env1.r': 0.005, 'osc1.wave': 'triangle', 'filter.cutoff': 18000 } };
    const p = project(syn, [note]);
    p.bpm = 60;
    const b = await renderProject(p, { tail: 0.2 });
    const x = Float32Array.from(b.getChannelData(0), (v, i) => (v + b.getChannelData(1)[i]) / 2);
    const yin = new Yin(SR, 2048, 150, 800);
    let worst = 0, n = 0;
    for (let sec = 0.2; sec <= 3.6; sec += 0.2) {
      const at = Math.round(sec * SR) - 1024;
      const f = yin.detect(x.subarray(at, at + 2048)).hz;
      if (!f) continue;
      const want = 60 + splineAt(curve, sec / 4) / 100;
      worst = Math.max(worst, Math.abs(midiOf(f) - want) * 100);
      n++;
    }
    add('A drawn gamaka curve plays as drawn (tracked with YIN, within 20 cents)', n >= 15 && worst <= 20, `${n} frames, worst ${f1(worst)} cents off the curve`);
  }

  // 3.0 (Phase 17): and on every engine, with every player of an ensemble, wherever the note starts. Chromium can leave a
  // curve out (src/engine/curve.ts); at 48 kHz a whole second is where one of its blocks begins
  {
    const g: StudioNote['g'] = { kind: 'curve', curve: [{ t: 0, c: 0 }, { t: 0.2, c: 0 }, { t: 0.4, c: 400 }, { t: 1, c: 400 }], tempo: false };
    const sounds: [string, Patch | string][] = [
      ...([['synth', {}], ['organ', {}], ['bowed', { model: 'violin' }], ['bowed', { model: 'violin', ensemble: 6 }], ['wind', { model: 'flute' }], ['wind', { model: 'choir', ensemble: 6 }],
        ['wind', { model: 'guide' }], ['wind', { model: 'guide', ensemble: 6 }], ['piano', {}], ['epiano', { model: 'rhodes' }], ['pluck', { body: 'veena' }], ['mallet', { model: 'saron' }]] as [string, P][])
        .map(([engine, params]): [string, Patch] => [`${params.model ?? params.body ?? engine}${params.ensemble ? ` x${params.ensemble}` : ''}`, { id: 'test.curve', engine, name: engine, params }]),
      ['1.4 veena', 'veena'], ['1.4 violin', 'violin'],
    ];
    const weak: string[] = [], leads: number[] = [];
    await Promise.all(sounds.map(async ([name, sound]) => {
      const starts = [1, 4.3701], p = project(typeof sound === 'string' ? { id: '', engine: '', name: '', params: {} } : sound, starts.map((t) => ({ t, d: 2, p: 60, v: 0.8, g })));
      p.bpm = 60;
      if (typeof sound === 'string') { delete p.tracks[0].patch; p.tracks[0].instrument = sound; }
      const b = await renderProject(p, { tail: 0.2, sampleRate: 48000 }), x = Float32Array.from(b.getChannelData(0), (v, i) => (v + b.getChannelData(1)[i]) / 2);
      // the swara it goes to against the one it comes from, while it rests there
      const partial = (hz: number, from: number) => {
        let re = 0, im = 0;
        const a = Math.round(from * 48000), n = 38400;
        for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)), ph = (2 * Math.PI * hz * i) / 48000; re += x[a + i] * w * Math.cos(ph); im += x[a + i] * w * Math.sin(ph); }
        return Math.hypot(re, im);
      };
      for (const t of starts) { const lead = dB(partial(329.63, t + 1) / partial(261.63, t + 1)); leads.push(lead); if (!(lead > 20)) weak.push(`${name} at ${t} s (${f1(lead)} dB)`); }
    }));
    add('Gamakas are heard on every engine and by every player', !weak.length, weak.length ? `stays behind: ${weak.join(', ')}` : `${leads.length} notes that go from Sa to Ga, Sa at least ${f1(Math.min(...leads))} dB below when they have arrived`);
  }

  // Phase 8: a drum-machine region plays its pattern (a kick on each beat, 0.5 s apart at 120 BPM); a muted lane is silent
  {
    const kit: Patch = { id: 'test.kit', engine: 'drumkit', name: 'Kit', params: { kit: 'studio' } };
    const withPattern = (mute: boolean) => {
      const p = project(kit, [], 'drums');
      const pt = newPattern('P', ['kick'], 4, 4);
      if (mute) pt.lanes[0].mute = true;
      p.tracks[0].patterns = [pt];
      p.tracks[0].regions = [{ id: 'r', name: '', start: 0, length: 4, pattern: pt.id }];
      return renderProject(p, { tail: 0.3 }).then((b) => Float32Array.from(b.getChannelData(0), (v, i) => (v + b.getChannelData(1)[i]) / 2));
    };
    const [on, off] = await Promise.all([withPattern(false), withPattern(true)]);
    const beats = [0, 0.5, 1, 1.5].map((s) => rms(on, at(s), at(s + 0.08)));
    const gaps = [0.4, 0.9, 1.4].map((s) => rms(on, at(s), at(s + 0.08)));
    const ratio = dB(Math.min(...beats) / Math.max(...gaps));
    add('A drum-machine pattern plays its steps', ratio > 10 && rms(off, 0, at(2)) < 1e-4, `each beat ${f1(ratio)} dB above the gaps between; muted lane rms ${rms(off, 0, at(2)).toExponential(1)}`);
  }

  // guitar: an arpeggio picking pattern plays the chord one string per eighth note
  {
    const gtr: Patch = { id: 'test.gtr', engine: 'pluck', name: 'Guitar', params: { body: 'nylon', voicing: 'standard', strum: 'arpeggio' } };
    const C: StudioNote[] = [60, 64, 67].map((p) => ({ t: 0, d: 2, p, v: 0.8 }));
    const x = await mono(gtr, C, 'instrument', 0.5);
    // a new string on every eighth note (0.25 s at 120 BPM), nothing new halfway between
    const on = [0.25, 0.5, 0.75].map((t) => rise(x, t)), off = [0.125, 0.375, 0.625].map((t) => rise(x, t));
    const ok = on.every((r) => r > 2) && off.every((r) => r < 1.3);
    add('Arpeggio picking plays one string per eighth note', ok, `attack rises ${on.map(f1).join(', ')} on the eighths, ${off.map(f2).join(', ')} between`);
  }

  // guitar: power chords leave out the third
  {
    const params: P = { body: 'electric', voicing: 'standard', strum: 'off' };
    const C: StudioNote[] = [60, 64, 67].map((p) => ({ t: 0, d: 2, p, v: 0.8 }));
    const full = await mono({ id: 'test.gtr', engine: 'pluck', name: 'Guitar', params }, C);
    const power = await mono({ id: 'test.gtr', engine: 'pluck', name: 'Guitar', params: { ...params, 'chord.style': 'power' } }, C);
    // E4 (the third, 329.6 Hz) against G3 (the fifth, 196 Hz), 0.1-0.6 s after the strum
    const third = (x: Float32Array) => amp(x, at(0.1), at(0.6), 329.63) / amp(x, at(0.1), at(0.6), 196);
    const a = dB(third(full)), b = dB(third(power));
    add('Power chords leave out the third', b < a - 15, `E against G: ${f1(a)} dB in the full chord, ${f1(b)} dB in the power chord`);
  }

  // an export starts at full level: the first note (on beat 1) sounds like the same note a second later
  {
    const piano: Patch = { id: 'test.piano', engine: 'piano', name: 'Piano', params: {} };
    const x = await mono(piano, [{ t: 0, d: 2, p: 57, v: 0.8 }, { t: 2, d: 2, p: 57, v: 0.8 }], 'instrument', 0.3);
    const d = dB(rms(x, 0, at(0.05)) / rms(x, at(1), at(1.05)));
    add('The first note of an export starts at full level', Math.abs(d) < 1, `attack of the note on beat 1 against the same note a second later: ${d > 0 ? '+' : ''}${f1(d)} dB`);
  }

  // keyboards: stereo spread by pitch, the sustain pedal and sympathetic resonance
  {
    const piano = (P: P): Patch => ({ id: 'test.piano', engine: 'piano', name: 'Piano', params: P });
    const [lowL, lowR] = await stereo(piano({ spread: 1 }), [{ t: 0, d: 1, p: 36, v: 0.7 }]);
    const [hiL, hiR] = await stereo(piano({ spread: 1 }), [{ t: 0, d: 1, p: 88, v: 0.7 }]);
    const side = (l: Float32Array, r: Float32Array) => dB(rms(r, 0, at(0.5)) / rms(l, 0, at(0.5)));
    const lo = side(lowL, lowR), hi = side(hiL, hiR);
    add('Stereo spread places low notes left and high notes right', lo < -3 && hi > 3, `right against left: C2 ${f1(lo)} dB, E6 ${hi > 0 ? '+' : ''}${f1(hi)} dB`);

    const short: StudioNote[] = [{ t: 0, d: 0.5, p: 60, v: 0.7 }];
    const [dry, ped] = await Promise.all([mono(piano({}), short), mono(piano({ pedal: 'bar' }), short)]);
    // against the attack, so a fully damped note (silence) reads as a number too
    const left = (x: Float32Array) => dB(rms(x, at(1), at(1.5)) / rms(x, 0, at(0.2)));
    const l1 = left(ped), l0 = Math.max(-120, left(dry));
    add('The sustain pedal keeps a short note ringing to the end of the bar', l1 > l0 + 15, `1.0-1.5 s after a 0.25 s note, against its attack: ${f1(l1)} dB with the pedal (bar mode), ${l0 <= -120 ? 'silent' : `${f1(l0)} dB`} without`);

    const [plain, res] = await Promise.all([mono(piano({}), [{ t: 0, d: 6, p: 48, v: 0.7 }], 'instrument', 0.5), mono(piano({ res: 1 }), [{ t: 0, d: 6, p: 48, v: 0.7 }], 'instrument', 0.5)]);
    const a0 = dB(rms(res, 0, at(0.02)) / rms(plain, 0, at(0.02))), a1 = dB(rms(res, at(1.5), at(2.5)) / rms(plain, at(1.5), at(2.5)));
    add('Sympathetic resonance builds a halo after the attack', a1 > a0 + 0.8, `level change with resonance: ${f1(a0)} dB in the attack, ${a1 > 0 ? '+' : ''}${f1(a1)} dB after 1.5 s`);
  }

  // fretless bass: the "mwah" opens up the mids after the attack
  {
    const bass = (body: string): Patch => ({ id: 'test.bass', engine: 'pluck', name: 'Bass', params: { body } });
    const n: StudioNote[] = [{ t: 0, d: 2, p: 36, v: 0.8 }];
    const [fretted, fretless] = await Promise.all([mono(bass('bass'), n), mono(bass('fretless'), n)]);
    const mids = (x: Float32Array) => dB(bandPower(x, at(0.06), at(0.16), 700, 1500) / bandPower(x, at(0.06), at(0.16), 60, 300));
    const a = mids(fretted), b = mids(fretless);
    add('Fretless bass has its vocal "mwah" after the attack', b > a + 3, `700-1500 Hz against 60-300 Hz, 60-160 ms in: ${f1(b)} dB fretless, ${f1(a)} dB fretted`);
  }

  // bowed strings: expression swell, spiccato, tremolo speed
  {
    const cello = (P: P): Patch => ({ id: 'test.bow', engine: 'bowed', name: 'Cello', params: { model: 'cello', attack: 0.02, vib: 0, ...P } });
    const long: StudioNote[] = [{ t: 0, d: 4, p: 48, v: 0.7 }];
    const [flat, swell] = await Promise.all([mono(cello({}), long, 'instrument', 0.5), mono(cello({ swell: 1 }), long, 'instrument', 0.5)]);
    const rise = (x: Float32Array) => dB(rms(x, at(1.2), at(1.4)) / rms(x, at(0.1), at(0.2)));
    const r0 = rise(flat), r1 = rise(swell);
    add('Expression swell leans into held bowed notes', r1 > r0 + 4, `level 1.2 s in against 0.1 s in: ${f1(r1)} dB with the swell, ${f1(r0)} dB without`);

    const one: StudioNote[] = [{ t: 0, d: 1, p: 55, v: 0.7 }];
    const [legato, spicc] = await Promise.all([mono(cello({}), one, 'instrument', 0.5), mono(cello({ stroke: 'spiccato' }), one, 'instrument', 0.5)]);
    const cut = dB(rms(spicc, at(0.25), at(0.45)) / rms(legato, at(0.25), at(0.45)));
    add('Spiccato bow stroke plays every note short', cut < -30, `0.25-0.45 s into a half-second note: ${f1(cut)} dB against the normal stroke`);

    const trem = await mono(cello({ 'trem.rate': 8 }), [{ t: 0, d: 4, p: 55, v: 0.7, a: 'trem' }], 'instrument', 0.3);
    const rate = modRate(trem, at(0.4), at(1.9));
    add('Bowed tremolo follows its speed setting', Math.abs(rate - 8) < 0.3, `${f2(rate)} strokes per second (set to 8)`);
  }

  // winds: tonguing and flutter-tongue
  {
    const flute = (P: P): Patch => ({ id: 'test.flute', engine: 'wind', name: 'Flute', params: { model: 'flute', breath: 0, vib: 0, ...P } });
    const n: StudioNote[] = [{ t: 0, d: 1, p: 72, v: 0.7 }];
    const [soft, hard] = await Promise.all([mono(flute({}), n, 'instrument', 0.3), mono(flute({ tongue: 1 }), n, 'instrument', 0.3)]);
    const edge = (x: Float32Array) => { let s2 = 0; for (let i = 1; i < at(0.02); i++) { const d = x[i] - x[i - 1]; s2 += d * d; } return s2; };
    const t1 = 10 * Math.log10(edge(hard) / Math.max(1e-20, edge(soft)));
    add('Tonguing gives wind notes a consonant attack', t1 > 6, `attack-edge energy in the first 20 ms: ${t1 > 0 ? '+' : ''}${f1(t1)} dB with tonguing`);

    const fl = await mono(flute({}), [{ t: 0, d: 4, p: 72, v: 0.7, a: 'flutter' }], 'instrument', 0.3);
    const rate = modRate(fl, at(0.3), at(1.8), 8, 60);
    add('Flutter-tongue flutters about 25 times a second', Math.abs(rate - 25) < 1.5, `${f2(rate)} Hz`);
  }

  // synth: the arpeggiator and step modulation
  {
    const syn = (P: P): Patch => ({ id: 'test.syn', engine: 'synth', name: 'Synth', params: { 'osc1.wave': 'triangle', 'filter.cutoff': 18000, 'env1.a': 0.002, 'env1.s': 1, 'env1.r': 0.01, ...P } });
    const C: StudioNote[] = [60, 64, 67].map((p) => ({ t: 0, d: 1, p, v: 0.8 }));
    const x = await mono(syn({ 'arp.mode': 'up', 'arp.rate': 0.25, 'arp.gate': 0.8 }), C, 'instrument', 0.3);
    const got = [0, 1, 2, 3].map((k) => midiOf(estimatePitch(x, SR, 150, 600, k * 0.125 + 0.015, 0.07)));
    const want = [60, 64, 67, 60];
    add('Arpeggiator plays a held chord one note per sixteenth, upwards', got.every((m, i) => Math.abs(m - want[i]) < 0.3), `pitches ${got.map(f1).join(', ')} at 0.125 s steps (want ${want.join(', ')})`);

    const seq: P = { 'osc1.wave': 'saw', 'm1.src': 'seq', 'm1.dst': 'amp', 'm1.amt': 0.5, 'seq.rate': 0.25, ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((i) => [`seq.${i}`, i % 2 ? 1 : -1])) };
    const y = await mono(syn(seq), [{ t: 0, d: 2, p: 57, v: 0.8 }], 'instrument', 0.3);
    const lv = [0, 1, 2, 3, 4, 5].map((k) => rms(y, at(k * 0.125 + 0.02), at(k * 0.125 + 0.105)));
    const swing = Math.min(...[0, 2, 4].map((k) => dB(lv[k] / lv[k + 1])));
    add('Step modulation steps the level at the tempo', swing > 6, `odd steps against even steps: at least ${f1(swing)} dB (steps of 1/16 at 120 BPM)`);
  }

  // 3.0 players: every player's part (first 16 beats of a generated song) renders cleanly on the song's own sounds
  {
    const params = { ...paramsForStyle('film80s', { ragaId: 'kalyani' }), seed: 7, genVersion: 2, structure: 'short' as const };
    const src = projectFromSong(generateSong(params), params);
    const ctx = { ...contextFor(src), chordTrack: [] };
    const roles: Record<string, ComposerId> = { lead: 'melody', counter: 'counter', pad: 'strings', bass: 'bass', arp: 'guitar', perc: 'drums' };
    const jobs = src.tracks.filter((t) => roles[t.role ?? '']).map((t) => ({ id: t.id, settings: { ...playerOf(src, t)!, composer: roles[t.role!] } }));
    jobs.forEach((j) => { j.settings.style = COMPOSERS[j.settings.composer].defaults.style; });
    const res = runJobs(ctx, jobs);
    const p: Project = { ...src, lengthBeats: 16, markers: [], tempoMap: undefined };
    p.master.comp.on = false;
    p.tracks = src.tracks.filter((t) => res.some((r) => r.id === t.id)).map((t) => {
      const part = res.find((r) => r.id === t.id)!.part;
      const notes = part.notes.filter((n) => n.t < 16).map((n) => ({ t: n.t, d: Math.min(n.d, 16 - n.t), p: src.tonicMidi + n.p, v: n.v, ...(n.a ? { a: n.a } : {}) }));
      const hits = part.hits.filter((h) => h.t < 16);
      return { ...t, regions: [{ id: `r_${t.id}`, name: '', start: 0, length: 16, ...(t.kind === 'drums' ? { hits } : { notes }) }] };
    });
    const b = await renderProject(p, { tail: 1 });
    const l = b.getChannelData(0), r = b.getChannelData(1);
    let peak = 0, bad = 0;
    for (let i = 0; i < l.length; i++) { if (!Number.isFinite(l[i]) || !Number.isFinite(r[i])) bad++; else peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i])); }
    const level = rms(l, 0, l.length);
    add('Parts written by the 3.0 players render cleanly', bad === 0 && level > 1e-3 && peak <= 1, `${p.tracks.length} tracks (${jobs.map((j) => j.settings.composer).join(', ')}): rms ${dB(level).toFixed(1)} dBFS, peak ${f2(peak)}, ${bad} bad samples`);
  }

  return out;
}

/**
 * Phase 7b/7d: each player-built profile (South Indian, Kannada and Hindi film, the world packs), built as a Studio
 * project, renders 16 beats from its biggest section on its own presets, through the normal master chain. `part` of
 * `parts` runs a share of them, so several pages can do the work side by side.
 */
export async function styleChecks(part = 0, parts = 1): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });
  for (const prof of PROFILES.filter((x) => !x.legacy).filter((_, i) => i % parts === part)) {
    const src = projectFromProfile(prof, { seed: 11, raga: 'mohanam' });
    const ctx = contextFor(src);
    const big = [...ctx.sections].sort((a, c) => c.energy - a.energy || a.start - c.start)[0];
    const from = big.start, len = Math.min(16, big.end - big.start);
    const p: Project = { ...src, lengthBeats: len, markers: [], tempoMap: undefined, bpm: ctx.tempo.bpm };
    p.tracks = src.tracks.map((t) => {
      const notes: StudioNote[] = [];
      const hits: { t: number; s: string; v: number }[] = [];
      for (const r of t.regions) {
        for (const n of r.notes ?? []) { const at0 = r.start + n.t - from; if (at0 >= 0 && at0 < len) notes.push({ ...n, t: at0, d: Math.min(n.d, len - at0) }); }
        for (const h of r.hits ?? []) { const at0 = r.start + h.t - from; if (at0 >= 0 && at0 < len) hits.push({ ...h, t: at0 }); }
      }
      return { ...t, regions: [{ id: `r_${t.id}`, name: '', start: 0, length: len, ...(t.kind === 'drums' ? { hits } : { notes }) }] };
    });
    const b = await renderProject(p, { tail: 1 });
    const l = b.getChannelData(0), r = b.getChannelData(1);
    let peak = 0, bad = 0;
    for (let i = 0; i < l.length; i++) { if (!Number.isFinite(l[i]) || !Number.isFinite(r[i])) bad++; else peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i])); }
    const level = rms(l, 0, l.length);
    add(`Style "${prof.name}" renders: not silent, no clipping, no bad samples`, bad === 0 && level > 1e-3 && peak <= 1, `${p.tracks.length} tracks, ${big.name} beats ${from}-${from + len}: rms ${dB(level).toFixed(1)} dBFS, peak ${f2(peak)}, ${bad} bad samples`);
  }

  return out;
}
