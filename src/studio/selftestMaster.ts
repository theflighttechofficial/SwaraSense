// Phase 11 audio checks (headless Edge): the mastering assistant's worklet against its JS kernel, live and offline;
// a mastered export of the 1.4 fixture (loudness, true peak, MP3 that decodes to the right length); parallel rendering
// against the single render; track freeze against the live instruments; cancelling and range renders.
import { migrateProject, newTrack, blankProject, type Patch, type Project, type StudioNote } from './model';
import { freezeTrack, renderMix, renderProject, studioEngine, type StudioGraph } from './engine';
import { addInsert } from './mix/ops';
import { MasterChain, runLimit, runPre, suggest, type AssistantSettings } from './master/dsp';
import { runExport } from './master/exportjob';
import { partitionTracks } from './mix/partition';
import { tempoOf } from './tempo';
import { unlockAudio } from '../engine/context';
import type { Check } from './selftest';

const patch = (engine: string, params: Patch['params'] = {}): Patch => ({ id: `test.${engine}`, engine, name: engine, params });
const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -200);

function bareProject(bpm = 120, beats = 16): Project {
  const p = blankProject('master selftest');
  p.bpm = bpm;
  p.lengthBeats = beats;
  p.tracks = [];
  return p;
}

function synthTrack(name: string, notes: StudioNote[], i: number, len = 16) {
  const t = newTrack('instrument', name, i);
  t.patch = patch('synth', { 'osc1.wave': 'saw', 'filter.cutoff': 2500, 'filter.type': 'lp24', 'env1.a': 0.005, 'env1.s': 0.8, 'env1.r': 0.1 });
  t.regions = [{ id: `r${i}`, name, start: 0, length: len, notes }];
  return t;
}

/** A small band: three synth lines, a drum track, inserts on two tracks, reverb and echo sends. */
function band(): Project {
  let p = bareProject(110, 16);
  p.tracks.push(synthTrack('Lead', Array.from({ length: 16 }, (_, k) => ({ t: k, d: 0.8, p: 64 + ((k * 5) % 12), v: 0.7 })), 0));
  p.tracks.push(synthTrack('Bass', Array.from({ length: 8 }, (_, k) => ({ t: k * 2, d: 1.9, p: 40 + ((k * 7) % 12), v: 0.8 })), 1));
  p.tracks.push(synthTrack('Pad', [{ t: 0, d: 8, p: 60, v: 0.5 }, { t: 0, d: 8, p: 64, v: 0.5 }, { t: 8, d: 8, p: 62, v: 0.5 }, { t: 8, d: 8, p: 65, v: 0.5 }], 2));
  const d = newTrack('drums', 'Drums', 3);
  d.regions = [{ id: 'rd', name: 'Beat', start: 0, length: 16, hits: Array.from({ length: 32 }, (_, k) => ({ t: k / 2, s: k % 4 === 0 ? 'kick' : k % 4 === 2 ? 'snare' : 'hat', v: 0.8 })) }];
  p.tracks.push(d);
  p.tracks[0].mix.delay = 0.2;
  p.tracks[2].mix.reverb = 0.4;
  p = addInsert(p, p.tracks[0].id, 'comp', { threshold: -24 }).project;
  p = addInsert(p, p.tracks[1].id, 'sat', { drive: 0.4 }).project;
  return p;
}

/** Largest sample difference (dB below the peak of `a`) between two buffers, `b` shifted by `lag` samples. */
function nullDb(a: Float32Array[], b: Float32Array[], lag = 0): { diff: number; peak: number } {
  let peak = 0, diff = 0;
  for (let c = 0; c < a.length; c++) {
    const n = Math.min(a[c].length, b[c].length - lag);
    for (let i = 0; i < n; i++) {
      peak = Math.max(peak, Math.abs(a[c][i]));
      diff = Math.max(diff, Math.abs(a[c][i] - b[c][i + lag]));
    }
  }
  return { diff: db(diff) - db(peak), peak: db(peak) };
}

const chans = (b: AudioBuffer) => [b.getChannelData(0), b.getChannelData(Math.min(1, b.numberOfChannels - 1))];

/** Play live for `sec` seconds and capture what a node of the master section puts out. */
async function captureLive(p: Project, sec: number, tap: (g: StudioGraph) => AudioNode): Promise<{ x: Float32Array[]; start: number }> {
  const ctx = await unlockAudio();
  const eng = studioEngine as unknown as { graph: StudioGraph | null; segTime: number };
  studioEngine.setProject(p);
  await studioEngine.play(0);
  const g = eng.graph!;
  const proc = ctx.createScriptProcessor(4096, 2, 2);
  const blocks: { t: number; l: Float32Array; r: Float32Array }[] = [];
  proc.onaudioprocess = (e) => { blocks.push({ t: e.playbackTime, l: e.inputBuffer.getChannelData(0).slice(), r: e.inputBuffer.getChannelData(1).slice() }); };
  const sink = ctx.createGain(); sink.gain.value = 0;
  tap(g).connect(proc); proc.connect(sink); sink.connect(ctx.destination);
  const beat0 = eng.segTime;
  await new Promise((r) => setTimeout(r, sec * 1000));
  studioEngine.stop();
  proc.disconnect(); sink.disconnect();
  const sr = ctx.sampleRate;
  const first = blocks[0]?.t ?? beat0;
  const at = (b: { t: number }) => Math.max(0, Math.round((b.t - first) * sr));
  const len = (blocks.length ? at(blocks[blocks.length - 1]) : 0) + 4096;
  const x = [new Float32Array(len), new Float32Array(len)];
  for (const b of blocks) { x[0].set(b.l, at(b)); x[1].set(b.r, at(b)); }
  return { x, start: Math.max(0, Math.round((beat0 - first) * sr)) };
}

const rmsDb = (x: Float32Array, a: number, b: number) => {
  let s = 0;
  const i0 = Math.max(0, a), i1 = Math.min(x.length, b);
  for (let i = i0; i < i1; i++) s += x[i] * x[i];
  return 10 * Math.log10(Math.max(1e-20, s / Math.max(1, i1 - i0)));
};

export async function masterChecks(extras: { fixture?: unknown; mix3?: unknown } = {}): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });
  const sr = 48000;

  // 1. the worklet in an offline render equals the JS kernel sample for sample
  const settings: AssistantSettings = {
    on: true, character: 'warm', target: -12, ceiling: -1, gainDb: 9, eq: { low: 1.5, mid: -2, midHz: 2000, high: 1 },
    glue: [{ thr: -24, ratio: 1.8 }, { thr: -28, ratio: 1.6 }, { thr: -30, ratio: 1.5 }], warmth: 0.25, width: 1.1, matchDb: -6,
  };
  const p0 = band();
  const pm: Project = { ...p0, master: { ...p0.master, assistant: settings } };
  {
    const withWorklet = await renderProject(pm, { sampleRate: sr });
    const plain = await renderProject(pm, { sampleRate: sr, assistant: false });
    const js = runLimit(runPre(chans(plain), sr, settings), sr, settings, settings.gainDb);
    const lat = new MasterChain(settings, sr).latency;
    const r = nullDb(js, chans(withWorklet), lat);
    add('Mastering worklet matches its kernel (offline render)', r.diff < -90, `difference ${r.diff.toFixed(1)} dB below the peak (${r.peak.toFixed(1)} dBFS) over ${(plain.length / sr).toFixed(1)} s; latency ${lat} samples`);
  }

  // 2. live playback through the worklet sounds like the offline render
  {
    const ctx = await unlockAudio();
    const off = await renderProject(pm, { sampleRate: ctx.sampleRate });
    const live = await captureLive(pm, 5, (g) => g.assist ?? g.master);
    const csr = ctx.sampleRate;
    const win = Math.round(0.05 * csr);
    const ref = off.getChannelData(0);
    const n = Math.floor((3.5 * csr) / win);
    // line up on the level envelope near the expected start
    let best = { lag: live.start, err: Infinity };
    for (let lag = Math.max(0, live.start - Math.round(0.2 * csr)); lag < live.start + Math.round(0.2 * csr); lag += 8) {
      let err = 0;
      for (let k = 0; k < n; k++) err += Math.abs(rmsDb(ref, k * win, (k + 1) * win) - rmsDb(live.x[0], lag + k * win, lag + (k + 1) * win));
      if (err < best.err) best = { lag, err };
    }
    const diffs = Array.from({ length: n }, (_, k) => Math.abs(rmsDb(ref, k * win, (k + 1) * win) - rmsDb(live.x[0], best.lag + k * win, best.lag + (k + 1) * win))).sort((a, b) => a - b);
    const within = diffs.filter((d) => d <= 1).length;
    add('Mastering sounds the same live and offline', !!(studioEngine as unknown as { graph: unknown }) && within >= n * 0.9 && diffs[n >> 1] < 0.3,
      `${within} of ${n} windows of 50 ms within 1 dB, median ${diffs[n >> 1].toFixed(2)} dB, worst ${diffs[n - 1].toFixed(2)} dB`);
    // mono check: both channels carry the same signal
    studioEngine.setMasterMonitor({ mono: true });
    const mono = await captureLive(pm, 2, (g) => g.assist ?? g.master);
    studioEngine.setMasterMonitor({ mono: false });
    let side = 0, mid = 0;
    for (let i = Math.round(0.5 * csr); i < mono.x[0].length; i++) { side += (mono.x[0][i] - mono.x[1][i]) ** 2; mid += (mono.x[0][i] + mono.x[1][i]) ** 2; }
    add('Mono check sums left and right', mid > 0 && 10 * Math.log10((side + 1e-20) / mid) < -80, `side/mid ${(10 * Math.log10((side + 1e-20) / mid)).toFixed(1)} dB`);
  }

  // 3. cancelling a render
  {
    const ac = new AbortController();
    const t0 = performance.now();
    const pr = renderProject(band(), { sampleRate: sr, tail: 30, signal: ac.signal });
    setTimeout(() => ac.abort(), 50);
    let err = '';
    try { await pr; } catch (e) { err = (e as Error).name; }
    add('Cancelling a render stops it', err === 'AbortError', `${err || 'finished instead'} after ${(performance.now() - t0).toFixed(0)} ms`);
  }

  // 4. range render: the loop from beat 4 to 12 plus the tail
  {
    const p = band();
    const buf = await renderProject(p, { sampleRate: sr, range: { start: 4, end: 12 }, tail: 1 });
    const T = tempoOf(p);
    const want = T.secAt(12) - T.secAt(4) + 1;
    add('Range render covers the range and its tail', Math.abs(buf.duration - want) < 0.01, `${buf.duration.toFixed(3)} s (expected ${want.toFixed(3)} s)`);
  }

  // 5. parallel render equals the single render
  for (const [name, raw] of [['band', null], ['3.0 mix fixture (buses, sidechain)', extras.mix3]] as const) {
    if (name !== 'band' && !raw) continue;
    const p = raw ? migrateProject(raw) : band();
    const groups = partitionTracks(p, 4);
    const t0 = performance.now();
    const a = await renderProject(p, { sampleRate: 44100 });
    const t1 = performance.now();
    const b = await renderMix(p, { sampleRate: 44100, parallel: 4 });
    const t2 = performance.now();
    const r = nullDb(chans(a), chans(b));
    add(`Parallel render matches the single render (${name})`, a.length === b.length && r.diff < -60,
      `${groups ? groups.length : 1} group(s); difference ${r.diff.toFixed(1)} dB below the peak; single ${((t1 - t0) / 1000).toFixed(2)} s, parallel ${((t2 - t1) / 1000).toFixed(2)} s`);
  }

  // 6. freeze: a frozen track renders like the live one; then 32 frozen tracks with inserts play live
  {
    const p = band();
    let q = p;
    const t0 = performance.now();
    for (const t of p.tracks) {
      const fz = await freezeTrack(q, t.id, { sampleRate: 44100 });
      q = { ...q, tracks: q.tracks.map((x) => (x.id === t.id ? { ...x, freeze: fz } : x)) };
    }
    const ms = performance.now() - t0;
    const a = await renderProject(p, { sampleRate: 44100 });
    const b = await renderProject(q, { sampleRate: 44100 });
    const r = nullDb(chans(a), chans(b));
    add('Frozen tracks sound like the live tracks', r.diff < -70, `4 tracks frozen in ${(ms / 1000).toFixed(2)} s; mix difference ${r.diff.toFixed(1)} dB below the peak`);
  }
  {
    let p = bareProject(120, 16);
    for (let i = 0; i < 32; i++) {
      const t = synthTrack(`T${i + 1}`, Array.from({ length: 8 }, (_, k) => ({ t: k * 2, d: 1.8, p: 48 + ((i * 5 + k * 3) % 24), v: 0.5 })), i, 16);
      t.mix.volume = 0.15; t.mix.reverb = 0; t.mix.delay = 0;
      p.tracks.push(t);
    }
    for (const t of [...p.tracks]) {
      p = addInsert(p, t.id, 'eq8', { 'b3.gain': 3 }).project;
      p = addInsert(p, t.id, 'comp', { threshold: -24 }).project;
      p = addInsert(p, t.id, 'sat', { drive: 0.3 }).project;
    }
    const ctx = await unlockAudio();
    let q = p;
    const t0 = performance.now();
    for (const t of p.tracks) {
      const fz = await freezeTrack(q, t.id, { sampleRate: ctx.sampleRate });
      q = { ...q, tracks: q.tracks.map((x) => (x.id === t.id ? { ...x, freeze: fz } : x)) };
    }
    const freezeSec = (performance.now() - t0) / 1000;
    const stats = (ctx as AudioContext & { playbackStats?: { underrunEvents: number; underrunDuration: number; totalDuration: number } }).playbackStats;
    const snap = () => (stats ? { ev: stats.underrunEvents, dur: stats.underrunDuration, tot: stats.totalDuration } : null);
    const b0 = snap();
    await captureLive(q, 6, (g) => g.master);
    const b1 = snap();
    const t1 = performance.now();
    const buf = await renderProject(q, { tail: 0.5 });
    const offSec = (performance.now() - t1) / 1000;
    const live = b0 && b1 ? `${b1.ev - b0.ev} underruns (${((b1.dur - b0.dur) * 1000).toFixed(0)} ms) in ${(b1.tot - b0.tot).toFixed(1)} s of live playback` : 'live underruns not reported by this browser';
    add('32 frozen tracks with 3 inserts each (logged)', buf.duration > 0, `froze 32 tracks in ${freezeSec.toFixed(1)} s; offline ${(buf.duration / offSec).toFixed(1)}x real time; ${live}`);
  }

  // 7. the 1.4 fixture: parallel render time, mastered export at -14 LUFS, MP3 that decodes to the right length
  if (extras.fixture) {
    const p = migrateProject(extras.fixture);
    const t0 = performance.now();
    const mix = await renderMix(p, { sampleRate: 44100, assistant: false });
    const renderSec = (performance.now() - t0) / 1000;
    add('1.4.0 project renders within 30 s (parallel)', renderSec <= 30, `${mix.duration.toFixed(1)} s of audio in ${renderSec.toFixed(1)} s (${partitionTracks(p, 6)?.length ?? 1} groups)`);
    const t1 = performance.now();
    const s = suggest(chans(mix), 44100, { character: 'punchy', target: -14, ceiling: -1 }, 'kuthu').settings;
    const suggestSec = (performance.now() - t1) / 1000;
    const t2 = performance.now();
    const wav = await runExport({ channels: chans(mix), sampleRate: 44100, master: s, target: null, ceiling: -1, format: { kind: 'wav', bits: 24 } });
    const masterSec = (performance.now() - t2) / 1000;
    const a = wav.report.after;
    add('Mastered export meets -14 LUFS and -1 dBTP', Math.abs(a.lufs + 14) <= 0.5 && a.truePeak <= -1,
      `${a.lufs.toFixed(2)} LUFS, ${a.truePeak.toFixed(2)} dBTP (mix was ${wav.report.before.lufs.toFixed(1)} LUFS, ${wav.report.before.truePeak.toFixed(1)} dBTP); analysis ${suggestSec.toFixed(1)} s, mastering ${masterSec.toFixed(1)} s`);
    const t3 = performance.now();
    const mp3 = await runExport({ channels: chans(mix), sampleRate: 44100, master: s, target: null, ceiling: -1, format: { kind: 'mp3', kbps: 192 } });
    const mp3Sec = (performance.now() - t3) / 1000;
    const ctx = await unlockAudio();
    const dec = await ctx.decodeAudioData(mp3.bytes.buffer.slice(0) as ArrayBuffer);
    const want = mix.duration;
    const extra = dec.duration - want;
    add('MP3 export decodes back with the right length', extra >= 0 && extra < 0.12 && dec.numberOfChannels === 2,
      `${(mp3.bytes.length / 1e6).toFixed(2)} MB, decoded ${dec.duration.toFixed(3)} s for ${want.toFixed(3)} s (+${(extra * 1000).toFixed(0)} ms encoder delay and padding); encoded in ${mp3Sec.toFixed(1)} s`);
  }
  return out;
}
