// In-browser audio self-test. Renders small projects through the real Studio engine (OfflineAudioContext, the same
// graph as live playback and export) and measures what comes out: silence, NaNs, clipping, pitch, timing under a
// tempo map, hi-hat choke, and whether different instruments really sound different.
// Run with `npm run test:audio` (headless Edge via Playwright) or open the app with ?selftest and call
// window.__selftest.run() from the console.
import { noiseBuffer } from '../engine/graph';
import { renderProject } from './engine';
import { samples } from './instruments/cache';
import { TrackHost, trackSpecs } from './instruments/host';
import { getPreset, PRESETS, presetPatch } from './instruments/presets';
import { estimatePitch, fingerprint, fingerprintDistance, hz, rms } from './instruments/dsp';
import { blankProject, migrateProject, newTrack, type Patch, type Project, type StudioHit, type StudioNote, type Track } from './model';
import { projectEnd } from './compile';
import { tempoOf } from './tempo';
import { samplerChecks } from './selftestSampler';
import { fxChecks } from './selftestFx';
import { playChecks, styleChecks } from './selftestPlay';
import { audioEditChecks } from './selftestAudio';
import { mixChecks, type MixRef } from './selftestMix';
import { masterChecks } from './selftestMaster';
import { tuningChecks } from './selftestTuning';
import { voiceChecks } from './selftestVoice';
import { liveChecks } from './selftestLive';
import { touchChecks } from './selftestTouch';

export interface Check { name: string; ok: boolean; detail: string }

const patch = (engine: string, params: Patch['params'] = {}): Patch => ({ id: `test.${engine}`, engine, name: engine, params });

function soloProject(p: Patch | null, notes: StudioNote[], hits: StudioHit[] = [], bpm = 120): Project {
  const prj = blankProject('selftest');
  prj.bpm = bpm;
  prj.master.comp.on = false;
  const t = newTrack(p?.engine === 'drumkit' ? 'drums' : 'instrument', 'Test', 0);
  if (p) t.patch = p;
  t.mix.reverb = 0;
  t.regions = [{ id: 'r', name: '', start: 0, length: 16, ...(notes.length ? { notes } : {}), ...(hits.length ? { hits } : {}) }];
  prj.tracks = [t];
  return prj;
}

function mono(buf: AudioBuffer): Float32Array {
  const a = buf.getChannelData(0), b = buf.numberOfChannels > 1 ? buf.getChannelData(1) : a;
  const out = new Float32Array(buf.length);
  for (let i = 0; i < out.length; i++) out[i] = (a[i] + b[i]) / 2;
  return out;
}

function stats(x: Float32Array): { finite: boolean; peak: number } {
  let peak = 0, finite = true;
  for (let i = 0; i < x.length; i++) { const v = x[i]; if (!Number.isFinite(v)) { finite = false; break; } const a = Math.abs(v); if (a > peak) peak = a; }
  return { finite, peak };
}

const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);

/** Sample-accurate onset times (s): the first sample above a third of the peak with none in the 50 ms before it. */
function onsets(x: Float32Array, sr: number): number[] {
  const thr = stats(x).peak / 3;
  const out: number[] = [];
  const gap = Math.round(0.05 * sr);
  let last = -Infinity;
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]) <= thr) continue;
    if (i - last > gap) out.push(i / sr);
    last = i;
  }
  return out;
}

const ENGINES: { name: string; patch: Patch; midi: number }[] = [
  { name: 'Piano', patch: patch('piano'), midi: 57 },
  { name: 'Electric piano', patch: patch('epiano', { model: 'rhodes' }), midi: 57 },
  { name: 'Nylon guitar', patch: patch('pluck', { body: 'nylon' }), midi: 57 },
  { name: 'Marimba', patch: patch('mallet', { model: 'marimba' }), midi: 69 },
  { name: 'Analogue synth', patch: patch('synth', { 'osc1.wave': 'saw', 'filter.cutoff': 2500, 'filter.type': 'lp24' }), midi: 57 },
  { name: 'Drawbar organ', patch: patch('organ', { db1: 0, db2: 0, db3: 8, db4: 6 }), midi: 57 },
  { name: 'Cello', patch: patch('bowed', { model: 'cello' }), midi: 57 },
  { name: 'Flute', patch: patch('wind', { model: 'flute' }), midi: 69 },
];

/** One note through a bare instrument host (no mixer), for checking presets quickly. */
/** RMS over both channels (power sum), so stereo spread does not read quieter than a centred source. */
function powerRms(buf: AudioBuffer, from: number, to: number): number {
  let s = 0, n = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = Math.max(0, from); i < Math.min(d.length, to); i++) { s += d[i] * d[i]; n++; }
  }
  return n ? Math.sqrt(s / n) : 0;
}

async function patchNote(patch: Patch, midi: number, vel = 0.7, hold = 1.2, tail = 0.5, noiseSeed?: number): Promise<AudioBuffer> {
  const sr = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil((hold + tail) * sr), sr);
  const tr: Track = { ...newTrack('instrument', 'probe', 0), patch, regions: [{ id: 'r', name: '', start: 0, length: 4, notes: [{ t: 0, d: 2, p: midi, v: vel }] }] };
  await samples.ensure(trackSpecs(tr, 261.63));
  const host = new TrackHost(tr, { ctx, noise: noiseBuffer(ctx, noiseSeed), dest: ctx.destination, tonicHz: 261.63 });
  host.note({ t: 0, d: 2, p: midi, v: vel }, 0, hold, 2, 120);
  return ctx.startRendering();
}

const numOf = (P: Patch['params'], k: string, d: number) => (typeof P[k] === 'number' ? (P[k] as number) : d);

/** Lowest fundamental a preset should produce for `midi`: sub-octave layers (16' drawbar, oscillators an octave down, sub oscillator) lower it. */
function expectedHz(p: (typeof PRESETS)[number], midi: number): number {
  const P = p.params;
  let f = hz(midi + numOf(P, 'transpose', 0));
  if (p.engine === 'organ') return numOf(P, 'db1', 8) > 0 ? f / 2 : f;
  if (p.engine === 'synth') {
    let oct = 0;
    for (const k of ['osc1', 'osc2']) {
      const wave = P[`${k}.wave`] ?? (k === 'osc1' ? 'saw' : 'off');
      if (wave === 'off' || numOf(P, `${k}.level`, k === 'osc1' ? 1 : 0.6) <= 0) continue;
      oct = Math.min(oct, numOf(P, `${k}.oct`, 0) + Math.min(0, numOf(P, `${k}.semi`, 0)) / 12);
    }
    if (numOf(P, 'sub.level', 0) > 0) oct = Math.min(oct, -1);
    f *= Math.pow(2, Math.floor(oct + 1e-9));
  }
  return f;
}

/** Attack time of a preset (where its sustained level starts). */
const attackOf = (p: (typeof PRESETS)[number]) => numOf(p.params, p.engine === 'synth' ? 'env1.a' : 'attack', 0.05);

/** Every instrument preset: audible, finite, not clipping, in tune (unless inharmonic), and unlike every other preset. */
export async function checkPresets(verbose = false): Promise<Check[]> {
  const out: Check[] = [];
  const list = PRESETS.filter((p) => p.category !== 'Drums' && p.engine !== 'tanpura');
  const rows: { id: string; db: number; fp: number[] }[] = [];
  const bad: string[] = [], tune: string[] = [];
  for (const p of list) {
    const midi = Math.max(p.range[0], Math.min(p.range[1], Math.round((p.range[0] + p.range[1]) / 24) * 12));
    const att = attackOf(p);
    const hold = Math.max(1.2, att + 1);
    // each preset gets its own noise (seeded from its id), as two live instruments would, so the comparison below
    // measures the presets and not one shared noise buffer (Phase 10 made the engine noise seeded)
    const buf = await patchNote(presetPatch(p), midi, 0.7, hold, 0.5, [...p.id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261));
    const x = mono(buf);
    const s = stats(x);
    // momentary loudness (400 ms, as in EBU R128) from the end of the attack: the body of the note, for short plucks and long pads alike
    const from = Math.round(Math.min(att, hold - 0.6) * 44100);
    const level = powerRms(buf, from, from + Math.round(0.4 * 44100));
    if (!s.finite || s.peak >= 1 || level < 0.002) bad.push(`${p.id} (rms ${level.toFixed(4)}, peak ${s.peak.toFixed(2)})`);
    if (!p.tags.includes('inharmonic') && p.category !== 'Synth FX') {
      const want = expectedHz(p, midi);
      const f = estimatePitch(x, 44100, want / 2.5, want * 2.5, Math.max(0.05, Math.min(att, 1)), 0.3);
      const c = f > 0 ? 1200 * Math.log2(f / want) : NaN;
      if (!(Math.abs(c) < 50)) tune.push(`${p.id} ${f.toFixed(1)} Hz (${c.toFixed(0)} c)`);
    }
    rows.push({ id: p.id, db: 20 * Math.log10(Math.max(1e-6, level)), fp: fingerprint(x.subarray(0, 66150)) });
  }
  out.push({ name: `All ${list.length} instrument presets sound`, ok: !bad.length, detail: bad.length ? bad.join('; ') : 'audible, finite, no clipping' });
  out.push({ name: 'Presets are in tune', ok: !tune.length, detail: tune.length ? tune.join('; ') : 'all pitched presets within 50 cents' });
  const close: string[] = [];
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    const d = fingerprintDistance(rows[i].fp, rows[j].fp);
    if (d < 0.05) close.push(`${rows[i].id} ~ ${rows[j].id} (${d.toFixed(3)})`);
  }
  out.push({ name: 'No two presets sound alike', ok: !close.length, detail: close.length ? close.join('; ') : `${rows.length} presets, every pair differs` });
  const dbs = rows.map((r) => r.db).sort((a, b) => a - b);
  const median = dbs[dbs.length >> 1];
  const TOL = 9; // dB either side of the median momentary loudness
  const off = rows.filter((r) => Math.abs(r.db - median) > TOL).map((r) => `${r.id} ${(r.db - median).toFixed(1)} dB`);
  if (verbose) out.push({ name: 'Preset loudness table', ok: true, detail: rows.map((r) => `${r.id} ${(r.db - median).toFixed(1)}`).join(', ') });
  out.push({ name: `Preset loudness is balanced (within ${TOL} dB of the median)`, ok: !off.length, detail: off.length ? off.join('; ') : `median ${median.toFixed(1)} dBFS, range ${(dbs[0] - median).toFixed(1)} to +${(dbs[dbs.length - 1] - median).toFixed(1)} dB` });
  return out;
}

/**
 * Run the checks. `only` limits them to one group: "sampler" (the sampler and sound library), "fx" (instrument
 * effects), "play" (articulations, guitar, keyboard and synth performance features), "styles" or "styles:1/3" (every
 * player-built style, or a share of them), "mix" (Phase 10), "master" (Phase 11:
 * mastering, export, parallel render, freeze), "tuning" (Phase 15: the pitch of every engine off equal temperament),
 * "voice" (Phase 16: the guide voice), "live" (Phase 17: live loops), "touch" (Phase 17: the play surface), "presets" (every factory preset), "base" (the
 * engines, tempo and kits) or "classic" (the 1.4.0 project in full). "mix" and "master" split into ":still" (offline renders) and ":live" (live
 * playback and timed renders, which want the machine to themselves).
 */
export async function run(fixture?: unknown, only?: string, extras?: { mixRef?: MixRef; preview2?: unknown; mix3?: unknown }): Promise<Check[]> {
  if (only === 'classic') return classicChecks(fixture);
  if (only === 'sampler') return samplerChecks();
  if (only === 'fx') return fxChecks();
  if (only === 'play') return playChecks();
  const share = /^styles(?::(\d+)\/(\d+))?$/.exec(only ?? '');
  if (share) return styleChecks(share[1] ? Number(share[1]) - 1 : 0, share[2] ? Number(share[2]) : 1);
  if (only === 'audio') return audioEditChecks();
  if (only === 'tuning') return tuningChecks();
  if (only === 'voice') return voiceChecks();
  if (only === 'live') return liveChecks();
  if (only === 'touch') return touchChecks();
  const part = /^(mix|master)(?::(still|live))?$/.exec(only ?? '');
  if (part?.[1] === 'mix') return mixChecks({ ...extras, fixture }, (part[2] ?? 'all') as 'all' | 'still' | 'live');
  if (part?.[1] === 'master') return masterChecks({ fixture, mix3: extras?.mix3 }, (part[2] ?? 'all') as 'all' | 'still' | 'live');
  if (only === 'presets') return checkPresets(true);
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });
  const prints: { name: string; fp: number[] }[] = [];

  // 1. every 2.0 engine: sound, no NaN, no clipping, in tune
  for (const e of ENGINES) {
    const t0 = performance.now();
    const buf = await renderProject(soloProject(e.patch, [{ t: 0, d: 2, p: e.midi, v: 0.75 }]), { tail: 1 });
    const ms = performance.now() - t0;
    const x = mono(buf);
    const sr = buf.sampleRate;
    const s = stats(x);
    const level = rms(x, Math.round(0.05 * sr), Math.round(0.9 * sr));
    const f0 = estimatePitch(x, sr, 40, 2000, 0.3, 0.3);
    const dev = f0 > 0 ? cents(f0, hz(e.midi)) : NaN;
    const ok = s.finite && s.peak < 1 && level > 0.003 && Math.abs(dev) < 35;
    add(`${e.name} plays in tune`, ok, `rms ${level.toFixed(3)}, peak ${s.peak.toFixed(2)}, ${f0.toFixed(1)} Hz (${dev.toFixed(1)} cents), ${ms.toFixed(0)} ms`);
    prints.push({ name: e.name, fp: fingerprint(x.subarray(0, Math.min(x.length, Math.round(1.5 * sr))), sr) });
  }

  // 2. no two instruments sound alike
  let minD = Infinity, pair = '';
  for (let i = 0; i < prints.length; i++) for (let j = i + 1; j < prints.length; j++) {
    const d = fingerprintDistance(prints[i].fp, prints[j].fp);
    if (d < minD) { minD = d; pair = `${prints[i].name} / ${prints[j].name}`; }
  }
  add('Instruments are distinct', minD > 0.1, `closest pair ${pair}: ${minD.toFixed(3)}`);

  // 3. tempo map: rim shots on beats 1, 4 and 8 with 120 bpm dropping to 60 at beat 4 land at 0.5 s, 2 s and 6 s
  {
    const p = soloProject(patch('drumkit', { kit: 'studio' }), [], [1, 4, 8].map((t) => ({ t, s: 'rim', v: 0.9 })));
    p.tempoMap = [{ beat: 4, bpm: 60 }];
    const buf = await renderProject(p, { tail: 1 });
    // measured from the first hit, so the fixed latency of the mixer's compressors (lookahead) cancels out
    const on = onsets(mono(buf), buf.sampleRate).map((o, _, a) => o - a[0]);
    const want = [0, 1.5, 5.5];
    const ok = on.length === 3 && want.every((w, i) => Math.abs(on[i] - w) < 0.002);
    add('Tempo changes move notes in time', ok, `onsets ${on.map((o) => o.toFixed(4)).join(', ')} s after the first (want 0, 1.5, 5.5)`);
  }

  // 4. a tempo ramp: hits every beat while 60 -> 120 bpm over 8 beats follow the closed-form times
  {
    const p = soloProject(patch('drumkit', { kit: 'dance' }), [], Array.from({ length: 8 }, (_, i) => ({ t: i + 1, s: 'rim', v: 0.9 })), 60);
    p.tempoMap = [{ beat: 8, bpm: 120, ramp: true }];
    const buf = await renderProject(p, { tail: 1 });
    const on = onsets(mono(buf), buf.sampleRate).map((o, _, a) => o - a[0]);
    const T = tempoOf(p);
    const want = Array.from({ length: 8 }, (_, i) => T.secAt(i + 1) - T.secAt(1));
    const worst = on.length === 8 ? Math.max(...want.map((w, i) => Math.abs(on[i] - w))) : Infinity;
    add('Tempo ramps are followed', worst < 0.002, `${on.length} onsets, worst error ${(worst * 1000).toFixed(2)} ms`);
  }

  // 5. hi-hat choke: a closed hat cuts the open hat off
  {
    const open = await renderProject(soloProject(patch('drumkit', { kit: 'studio' }), [], [{ t: 0, s: 'ohat', v: 0.9 }]), { tail: 1 });
    const choked = await renderProject(soloProject(patch('drumkit', { kit: 'studio' }), [], [{ t: 0, s: 'ohat', v: 0.9 }, { t: 0.5, s: 'hat', v: 0.5 }]), { tail: 1 });
    const sr = open.sampleRate;
    const a = rms(mono(open), Math.round(0.6 * sr), Math.round(0.9 * sr));
    const b = rms(mono(choked), Math.round(0.6 * sr), Math.round(0.9 * sr));
    add('Closed hi-hat chokes the open hat', b < a * 0.35, `open tail ${a.toFixed(4)}, choked ${b.toFixed(4)}`);
  }

  // 6. velocity: soft notes are quieter and darker than hard ones
  {
    const soft = mono(await renderProject(soloProject(patch('piano'), [{ t: 0, d: 2, p: 60, v: 0.25 }]), { tail: 0.5 }));
    const hard = mono(await renderProject(soloProject(patch('piano'), [{ t: 0, d: 2, p: 60, v: 0.95 }]), { tail: 0.5 }));
    const ls = rms(soft, 2205, 22050), lh = rms(hard, 2205, 22050);
    add('Velocity changes level', lh > ls * 2, `soft ${ls.toFixed(4)}, hard ${lh.toFixed(4)}`);
  }

  // 6b. guitar: a strummed chord builds up over the strum time; the same chord with strumming off starts at once
  {
    const rise = async (strum: string) => {
      const g = presetPatch(getPreset('gtr.steel')!);
      g.params = { ...g.params, strum, 'strum.speed': 40 };
      const buf = await renderProject(soloProject(g, [60, 64, 67].map((p) => ({ t: 0, d: 2, p, v: 0.8 }))), { tail: 0.5 });
      const x = mono(buf), sr = buf.sampleRate, blk = Math.round(0.002 * sr);
      const env: number[] = [];
      for (let i = 0; i + blk <= Math.min(x.length, sr); i += blk) env.push(rms(x, i, i + blk));
      const top = Math.max(...env);
      const start = env.findIndex((v) => v > top * 0.1);
      return (env.indexOf(top) - start) * 2; // ms from the first string to the loudest moment
    };
    // the plucked body takes a while to reach its loudest point either way; the strum delays it by about the strum time
    const plain = await rise('off'), strummed = await rise('down');
    const want = 40 * (1.2 - 0.4 * 0.8), shift = strummed - plain;
    add('Guitar chords are strummed', shift > want * 0.5 && shift < want * 2, `loudest point ${shift} ms later than with strumming off (strum time ${want.toFixed(0)} ms)`);
  }

  if (only === 'base') { add('Samples render in Web Workers', samples.mode === 'worker', `mode ${samples.mode}, ${samples.size} samples`); return out; }
  out.push(...await classicChecks(fixture));
  out.push(...await checkPresets());
  add('Samples render in Web Workers', samples.mode === 'worker', `mode ${samples.mode}, ${samples.size} samples, ${(samples.bytes / 1048576).toFixed(1)} MB`);
  out.push(...await samplerChecks());
  out.push(...await fxChecks());
  out.push(...await playChecks());
  out.push(...await styleChecks());
  out.push(...await audioEditChecks());
  out.push(...await tuningChecks());
  out.push(...await voiceChecks());
  out.push(...await liveChecks());
  out.push(...await mixChecks({ ...extras, fixture }));
  out.push(...await masterChecks({ fixture, mix3: extras?.mix3 }));
  return out;
}

/** A 1.4.0 project renders through the classic engines, in one context, with the same length as before. */
async function classicChecks(fixture: unknown): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });
  if (fixture) {
    const p = migrateProject(fixture);
    const t0 = performance.now();
    const buf = await renderProject(p, { tail: 3 });
    const ms = performance.now() - t0;
    const x = mono(buf);
    const s = stats(x);
    const expectSec = (projectEnd(p) * 60) / p.bpm + 3;
    const ok = s.finite && s.peak <= 1.0001 && rms(x) > 0.01 && Math.abs(buf.duration - expectSec) < 0.01;
    add('1.4.0 project still renders', ok, `${buf.duration.toFixed(2)} s (1.4.0: ${expectSec.toFixed(2)} s), peak ${s.peak.toFixed(3)}, rendered in ${(ms / 1000).toFixed(1)} s`);
  }
  return out;
}
