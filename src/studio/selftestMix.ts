// Phase 10 audio checks (headless Edge): buses, sends, the effects rack, sidechain and automation of any parameter,
// rendered through the same project render as an export, and one live playback captured from the running graph.
import { migrateProject, newTrack, blankProject, type Patch, type Project, type StudioNote } from './model';
import { renderProject, studioEngine, type StudioGraph } from './engine';
import { addInsert, makeStack, setInsertParam } from './mix/ops';
import { buildRack } from './mix/rack';
import { harmonyEdits } from './audio/harmony';
import { segmentNotes } from './audio/flex';
import { applyFlexNotes } from './audio/flexapply';
import { detectPitch } from './tune';
import { ragaPcs } from './edit';
import { unlockAudio } from '../engine/context';
import type { Check } from './selftest';

/** Half-second RMS levels (dBFS) per channel, rounded to 0.01 dB. */
export function windowLevels(buf: AudioBuffer, win = 0.5): [number[], number[]] {
  const n = Math.round(win * buf.sampleRate);
  const out: [number[], number[]] = [[], []];
  for (let c = 0; c < 2; c++) {
    const x = buf.getChannelData(Math.min(c, buf.numberOfChannels - 1));
    for (let i = 0; i + n <= x.length; i += n) {
      let s = 0;
      for (let k = 0; k < n; k++) s += x[i + k] * x[i + k];
      out[c].push(Math.round(100 * 10 * Math.log10(Math.max(1e-12, s / n))) / 100);
    }
  }
  return out;
}

/** The first `beats` of a project, regions cut at that point. */
function firstBeats(p: Project, beats: number): Project {
  return {
    ...p, lengthBeats: beats,
    tracks: p.tracks.map((t) => ({ ...t, regions: t.regions.filter((r) => r.start < beats).map((r) => ({ ...r, length: Math.min(r.length, beats - r.start) })) })),
  };
}

/**
 * Projects whose renders are kept as the pre-Phase 10 reference: the 1.4.0 and 2.0-preview.2 fixtures, and a short
 * project that uses every old mixer control (EQ, compressor, drive, pan, reverb and echo sends, the room size, the
 * echo time and feedback, master EQ, compressor and limiter) with a muted and a soloed track.
 */
export function mixReferenceProjects(inputs: Record<string, unknown>): [string, Project][] {
  const a = migrateProject(inputs['1.4.0']);
  const b = migrateProject(inputs['2.0-preview.2']);
  const m = firstBeats(a, 24);
  const legacy: Project = {
    ...m, reverbSize: 3.2, delay: { beats: 0.5, feedback: 0.55 },
    master: { ...m.master, eq: { low: 2, mid: -1.5, high: 3 }, comp: { on: true, threshold: -20, ratio: 4 }, limiter: { on: true, ceiling: -2 } },
    tracks: m.tracks.map((t, i) => ({
      ...t,
      mix: {
        ...t.mix,
        volume: [0.9, 0.6, 0.5, 0.85, 0.7, 0.8, 0.75][i % 7], pan: [-0.6, 0.5, 0, 0, 0.8, 0, -0.2][i % 7],
        eq: { low: [-6, 3, 0, 5, -2, 2, -4][i % 7], mid: [2, -3, 0, 0, 4, 0, 1][i % 7], high: [5, 0, -6, -3, 2, 3, 2][i % 7] },
        comp: { on: i % 2 === 0, threshold: -28 + i, ratio: 3 + i },
        drive: [0.3, 0, 0.5, 0.2, 0, 0.1, 0][i % 7], reverb: [0.6, 0.3, 0.5, 0, 0.4, 0.2, 0.3][i % 7], delay: [0.5, 0.2, 0, 0, 0.6, 0.1, 0.3][i % 7],
        mute: i === 6,
      },
    })),
  };
  const solo: Project = { ...legacy, tracks: legacy.tracks.map((t, i) => ({ ...t, mix: { ...t.mix, solo: i === 0 || i === 3 } })) };
  return [['1.4.0', a], ['2.0-preview.2', firstBeats(b, 64)], ['old mixer controls', legacy], ['solo', solo]];
}

export interface MixRef { projects: { name: string; L: number[]; R: number[] }[] }

/** Worst difference (dB) between two sets of window levels, over the windows above -50 dBFS. */
function worstDb(got: [number[], number[]], want: { L: number[]; R: number[] }): number {
  let worst = 0;
  for (let c = 0; c < 2; c++) {
    const w = c ? want.R : want.L;
    got[c].forEach((v, i) => { if (i < w.length && w[i] > -50) worst = Math.max(worst, Math.abs(v - w[i])); });
  }
  return worst;
}

const patch = (engine: string, params: Patch['params'] = {}): Patch => ({ id: `test.${engine}`, engine, name: engine, params });
const dbOf = (x: number) => 20 * Math.log10(Math.max(1e-12, x));

function rmsOf(x: Float32Array, a: number, b: number): number {
  let s = 0;
  const i0 = Math.max(0, Math.round(a)), i1 = Math.min(x.length, Math.round(b));
  for (let i = i0; i < i1; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, i1 - i0));
}

function bareProject(bpm = 120, beats = 8): Project {
  const p = blankProject('mix selftest');
  p.bpm = bpm;
  p.lengthBeats = beats;
  p.master.comp.on = false;
  p.master.limiter.on = false;
  p.tracks = [];
  return p;
}

function synthTrack(name: string, notes: StudioNote[], i: number, params: Patch['params'] = {}, len = 8) {
  const t = newTrack('instrument', name, i);
  t.patch = patch('synth', { 'osc1.wave': 'saw', 'filter.cutoff': 2000, 'filter.type': 'lp24', 'env1.a': 0.005, 'env1.s': 1, 'env1.r': 0.05, ...params });
  t.mix.reverb = 0; t.mix.delay = 0;
  t.regions = [{ id: `r${i}`, name, start: 0, length: len, notes }];
  return t;
}

/** Run an insert rack over a signal in an OfflineAudioContext (stereo in and out). */
async function throughRack(slots: Parameters<typeof buildRack>[1], x: Float32Array[], sr = 48000): Promise<Float32Array[]> {
  const ctx = new OfflineAudioContext(2, x[0].length + Math.round(0.05 * sr), sr);
  const buf = ctx.createBuffer(2, x[0].length, sr);
  buf.copyToChannel(x[0] as Float32Array<ArrayBuffer>, 0);
  buf.copyToChannel((x[1] ?? x[0]) as Float32Array<ArrayBuffer>, 1);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const rack = buildRack(ctx, slots, { bpm: 120 })!;
  src.connect(rack.input); rack.output.connect(ctx.destination);
  src.start(0);
  const out = await ctx.startRendering();
  // drop the processing delay so input and output line up
  const lag = Math.round(rack.latency * sr);
  return [out.getChannelData(0).slice(lag, lag + x[0].length), out.getChannelData(1).slice(lag, lag + x[0].length)];
}

const tone = (sec: number, hz: number, amp: number, sr = 48000) => { const x = new Float32Array(Math.round(sec * sr)); for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin((2 * Math.PI * hz * i) / sr); return x; };
const slot = (type: string, params: Record<string, number | string> = {}) => ({ id: `s-${type}`, type, on: true, params });

export async function mixChecks(extras?: { mixRef?: MixRef; preview2?: unknown; fixture?: unknown }): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });

  // 1. old projects render as they did before buses, sends and inserts (old sends now feed the Room and Echo returns)
  if (extras?.mixRef && extras.fixture && extras.preview2) {
    const projects = mixReferenceProjects({ '1.4.0': extras.fixture, '2.0-preview.2': extras.preview2 });
    const details: string[] = [];
    let worstAll = 0;
    for (const [name, p] of projects) {
      const want = extras.mixRef.projects.find((x) => x.name === name);
      if (!want) continue;
      const w = worstDb(windowLevels(await renderProject(p)), want);
      worstAll = Math.max(worstAll, w);
      details.push(`${name} ${w.toFixed(3)} dB`);
    }
    add('Old projects render as before Phase 10 (within 0.1 dB)', details.length === 4 && worstAll <= 0.1, `${details.join(', ')} (half-second windows against the pre-Phase 10 renders)`);

    // a track stack at unity changes nothing: every track of the old-controls project routed through one group bus
    const [, legacy] = projects[2];
    const stacked = makeStack(legacy, legacy.tracks.map((t) => t.id), 'All').project;
    const w = worstDb(windowLevels(await renderProject(stacked)), extras.mixRef.projects.find((x) => x.name === 'old mixer controls')!);
    add('A track stack at 0 dB sounds the same as no stack', w <= 0.1, `${legacy.tracks.length} tracks through one group bus: worst ${w.toFixed(3)} dB`);
  } else add('Old projects render as before Phase 10 (within 0.1 dB)', false, 'reference renders were not passed to the check');

  // 2. sidechain ducking: a held bass note ducks on every kick (the kick is routed to a muted bus: it is not heard,
  //    but the compressor still listens to its fader)
  {
    let p = bareProject(120, 8);
    const bass = synthTrack('Bass', [{ t: 0, d: 8, p: 45, v: 0.8 }], 0, { 'filter.cutoff': 1200 });
    const kick = newTrack('drums', 'Kick', 1);
    kick.patch = patch('drumkit', { kit: 'studio' });
    kick.mix.reverb = 0;
    kick.regions = [{ id: 'k', name: 'kick', start: 0, length: 8, hits: [0, 1, 2, 3, 4, 5, 6, 7].map((t) => ({ t, s: 'kick', v: 1 })) }];
    p.tracks = [bass, kick];
    const st = makeStack(p, [kick.id], 'Key (muted)');
    p = { ...st.project, buses: st.project.buses!.map((b) => (b.id === st.id ? { ...b, mute: true } : b)) };
    const plain = await renderProject(p, { tail: 0.2 });
    const ins = addInsert(p, bass.id, 'comp', { threshold: -40, ratio: 10, release: 0.12, sc: kick.id });
    const ducked = await renderProject(ins.project, { tail: 0.2 });
    const sr = plain.sampleRate;
    const x = plain.getChannelData(0), y = ducked.getChannelData(0);
    // level just after each kick (40-140 ms) and just before the next (380-480 ms), beats 1 to 6
    let on = 0, off = 0, flat = 0;
    for (let k = 1; k <= 6; k++) {
      const b0 = k * 0.5 * sr;
      on += dbOf(rmsOf(y, b0 + 0.04 * sr, b0 + 0.14 * sr)) / 6;
      off += dbOf(rmsOf(y, b0 + 0.38 * sr, b0 + 0.48 * sr)) / 6;
      flat += (dbOf(rmsOf(x, b0 + 0.04 * sr, b0 + 0.14 * sr)) - dbOf(rmsOf(x, b0 + 0.38 * sr, b0 + 0.48 * sr))) / 6;
    }
    const duck = off - on;
    add('Sidechain ducking: the bass drops on every kick', duck >= 6 && Math.abs(flat) < 1, `bass ${duck.toFixed(1)} dB lower 40-140 ms after a kick than before the next one (without the sidechain: ${flat.toFixed(1)} dB); the kick itself is on a muted bus`);
  }

  // 3. automation of a synth's filter cutoff: the live graph (captured while playing) and the offline render match
  {
    const p = bareProject(120, 8);
    const t = synthTrack('Sweep', [{ t: 0, d: 7.5, p: 48, v: 0.8 }], 0);
    t.automation = { volume: [], pan: [], 'inst:cut': [{ t: 0, v: -3 }, { t: 7.5, v: 1 }] };
    p.tracks = [t];
    const ctx = await unlockAudio();
    const sr = ctx.sampleRate;
    const offline = await renderProject(p, { tail: 0.3, sampleRate: sr });
    const win = Math.round(0.02 * sr);
    const feat = (x: Float32Array, i: number) => {
      let e = 0, d = 0;
      for (let k = 1; k < win; k++) { e += x[i + k] * x[i + k]; const q = x[i + k] - x[i + k - 1]; d += q * q; }
      return [10 * Math.log10(Math.max(1e-12, e / win)), 10 * Math.log10(Math.max(1e-12, d / Math.max(1e-12, e)))];
    };
    const ref = offline.getChannelData(0);
    // live capture starts at some unknown point: line it up on the level envelope (within +-0.2 s of the first note)
    const env = (x: Float32Array, n: number, at: number) => Array.from({ length: n }, (_, k) => feat(x, at + k * win)[0]);
    // up to 3.5 s: the note ends at 3.75 s, where a few milliseconds of misalignment would read as level
    const n = Math.floor((3.3 * sr) / win);
    const want = env(ref, n, Math.round(0.2 * sr));
    const med = (v: number[]) => [...v].sort((x, y) => x - y)[v.length >> 1] ?? Infinity;
    // live playback on a busy machine can glitch (output underruns, most likely), which spoils a window or two. A
    // capture passes when 90% of its windows match within 1 dB and the medians stay under 0.3 dB; the live capture is
    // tried up to three times (the offline render is the same every time) and the cleanest one is reported.
    const compare = (live: { x: Float32Array; start: number }) => {
      let best = { lag: 0, err: Infinity };
      for (let lag = Math.max(0, live.start - Math.round(0.2 * sr)); lag < live.start + Math.round(0.2 * sr); lag += 16) {
        if (lag + Math.round(0.2 * sr) + n * win >= live.x.length) break;
        const got = env(live.x, n, lag + Math.round(0.2 * sr));
        const err = got.reduce((a, v, i) => a + Math.abs(v - want[i]), 0) / n;
        if (err < best.err) best = { lag, err };
      }
      let worstLevel = 0, worstBright = 0, sweep = [Infinity, -Infinity];
      const bad: string[] = [];
      const lv: number[] = [], br: number[] = [];
      for (let k = 0; k < n; k++) {
        const a = feat(ref, Math.round(0.2 * sr) + k * win), b = feat(live.x, best.lag + Math.round(0.2 * sr) + k * win);
        if (Math.abs(a[0] - b[0]) > 1 || Math.abs(a[1] - b[1]) > 1) bad.push(`${k}`);
        lv.push(Math.abs(a[0] - b[0])); br.push(Math.abs(a[1] - b[1]));
        worstLevel = Math.max(worstLevel, Math.abs(a[0] - b[0]));
        worstBright = Math.max(worstBright, Math.abs(a[1] - b[1]));
        sweep = [Math.min(sweep[0], a[1]), Math.max(sweep[1], a[1])];
      }
      const ok = isFinite(best.err) && bad.length <= n * 0.1 && med(lv) < 0.3 && med(br) < 0.3 && sweep[1] - sweep[0] > 6;
      return { ok, bad, lv, br, worstLevel, worstBright, sweep };
    };
    let r = compare(await captureLive(p, 4.4)), tries = 1;
    while (!r.ok && tries < 3) {
      const again = compare(await captureLive(p, 4.4));
      tries++;
      if (again.ok || again.bad.length < r.bad.length) r = again;
    }
    add('Automating a filter cutoff sounds the same live and offline', r.ok,
      `cutoff swept 4 octaves; over ${n} windows of 20 ms, live against offline: median ${med(r.lv).toFixed(2)} dB level, ${med(r.br).toFixed(2)} dB brightness; ${n - r.bad.length} of ${n} windows within 1 dB (worst ${r.worstLevel.toFixed(2)} and ${r.worstBright.toFixed(2)} dB${r.bad.length ? `; off by more: windows ${r.bad.slice(0, 12).join(' ')}` : ''}); the sweep moves brightness ${(r.sweep[1] - r.sweep[0]).toFixed(1)} dB; live capture ${tries} of up to 3`);
  }

  // 4. the new rack effects, each on a test signal
  {
    const sr = 48000;
    const lvl = (x: Float32Array) => dbOf(rmsOf(x, 0.1 * sr, x.length - 0.05 * sr));
    // parametric EQ: a +12 dB bell at 1 kHz (Q 2) lifts 1 kHz by 12 dB and leaves 100 Hz alone
    const eq = slot('eq8', { 'b4.freq': 1000, 'b4.gain': 12, 'b4.q': 2 });
    const e1 = lvl((await throughRack([eq], [tone(0.5, 1000, 0.1)]))[0]) - lvl(tone(0.5, 1000, 0.1));
    const e2 = lvl((await throughRack([eq], [tone(0.5, 100, 0.1)]))[0]) - lvl(tone(0.5, 100, 0.1));
    add('Parametric EQ: a +12 dB bell lifts its frequency only', Math.abs(e1 - 12) < 0.3 && Math.abs(e2) < 0.3, `1 kHz ${e1.toFixed(2)} dB, 100 Hz ${e2.toFixed(2)} dB`);
    // multiband compressor at ratio 1: the three bands add back up flat
    const mb = slot('mbcomp', { 'lo.ratio': 1, 'mid.ratio': 1, 'hi.ratio': 1 });
    const devs: string[] = [];
    let worstMb = 0;
    for (const f of [60, 200, 700, 2500, 6000, 12000]) {
      const d = lvl((await throughRack([mb], [tone(0.5, f, 0.1)]))[0]) - lvl(tone(0.5, f, 0.1));
      worstMb = Math.max(worstMb, Math.abs(d));
      devs.push(`${f} Hz ${d.toFixed(2)}`);
    }
    add('Multiband compressor: the crossovers add up flat', worstMb < 0.3, `${devs.join(', ')} dB`);
    // de-esser: a loud 8 kHz tone comes down, a loud 500 Hz tone does not
    const de = slot('deess', { freq: 5000, threshold: -35, ratio: 10 });
    const d1 = lvl((await throughRack([de], [tone(0.6, 8000, 0.4)]))[0]) - lvl(tone(0.6, 8000, 0.4));
    const d2 = lvl((await throughRack([de], [tone(0.6, 500, 0.4)]))[0]) - lvl(tone(0.6, 500, 0.4));
    add('De-esser: sharp highs come down, the body does not', d1 < -6 && Math.abs(d2) < 0.5, `8 kHz ${d1.toFixed(1)} dB, 500 Hz ${d2.toFixed(2)} dB`);
    // gate: a quiet tone below the threshold is cut, a loud one passes
    const gt = slot('gate', { threshold: -40, range: -80, release: 0.05 });
    const g1 = lvl((await throughRack([gt], [tone(0.6, 440, 0.003)]))[0]) - lvl(tone(0.6, 440, 0.003));
    const g2 = lvl((await throughRack([gt], [tone(0.6, 440, 0.3)]))[0]) - lvl(tone(0.6, 440, 0.3));
    add('Noise gate: closes below the threshold, open above', g1 < -30 && Math.abs(g2) < 1, `-50 dBFS tone ${g1.toFixed(1)} dB, -10 dBFS tone ${g2.toFixed(2)} dB (threshold -40 dB)`);
    // transient shaper: plucks (fast attack, slow decay) get a louder start with attack at +1
    const pluck = new Float32Array(Math.round(1.2 * sr));
    for (const t0 of [0.1, 0.5, 0.9]) for (let i = 0; i < 0.3 * sr; i++) pluck[Math.round(t0 * sr) + i] += 0.3 * Math.exp(-i / (0.08 * sr)) * Math.sin((2 * Math.PI * 330 * i) / sr);
    const sh = (await throughRack([slot('transient', { attack: 1 })], [pluck]))[0];
    const ratio = (x: Float32Array) => { let a = 0, b = 0; for (const t0 of [0.5, 0.9]) { a += dbOf(rmsOf(x, (t0 + 0.002) * sr, (t0 + 0.02) * sr)); b += dbOf(rmsOf(x, (t0 + 0.15) * sr, (t0 + 0.25) * sr)); } return (a - b) / 2; };
    const tr = ratio(sh) - ratio(pluck);
    add('Transient shaper: attack +1 makes the start of each note stand out more', tr > 3, `start against decay ${tr.toFixed(1)} dB more than the dry pluck`);
    // stereo imager: width 0 is mono; width 2 doubles the side
    const L = tone(0.5, 440, 0.2), R = tone(0.5, 660, 0.2);
    const m0 = await throughRack([slot('imager', { width: 0 })], [L, R]);
    let diff = 0; for (let i = 0; i < m0[0].length; i++) diff = Math.max(diff, Math.abs(m0[0][i] - m0[1][i]));
    const w2 = await throughRack([slot('imager', { width: 2 })], [L, R]);
    const side = (a: Float32Array[]) => { const s = new Float32Array(a[0].length); for (let i = 0; i < s.length; i++) s[i] = 0.5 * (a[0][i] - a[1][i]); return lvl(s); };
    const sideUp = side(w2) - side([L, R]);
    add('Stereo imager: width 0 is mono, width 2 doubles the side', diff < 1e-4 && Math.abs(sideUp - 6.02) < 0.2, `width 0: L and R differ by at most ${diff.toExponential(1)}; width 2: side ${sideUp.toFixed(2)} dB`);
    // saturation: adds harmonics, stays near the level it was given
    const satOut = (await throughRack([slot('sat', { kind: 'tape', drive: 0.8, tone: 1 })], [tone(0.5, 220, 0.11)]))[0];
    const fund = (x: Float32Array, f: number) => { let re = 0, im = 0; for (let i = Math.round(0.1 * sr); i < Math.round(0.45 * sr); i++) { re += x[i] * Math.cos((2 * Math.PI * f * i) / sr); im += x[i] * Math.sin((2 * Math.PI * f * i) / sr); } return Math.hypot(re, im); };
    const h3 = dbOf(fund(satOut, 660) / fund(satOut, 220));
    const sl = lvl(satOut) - lvl(tone(0.5, 220, 0.11));
    add('Tape saturation: adds harmonics at about the same level', h3 > -45 && Math.abs(sl) < 3, `third harmonic ${h3.toFixed(1)} dB below the fundamental, level ${sl.toFixed(1)} dB`);
    // convolution reverb: a short burst leaves a tail, nothing bad in it
    const burst = new Float32Array(Math.round(3 * sr)); for (let i = 0; i < 0.05 * sr; i++) burst[i] = 0.5 * Math.sin((2 * Math.PI * 500 * i) / sr);
    const rv = (await throughRack([slot('convrev', { type: 'hall', decay: 2, mix: 1 })], [burst]))[0];
    const tail = dbOf(rmsOf(rv, 0.5 * sr, 0.7 * sr)) - dbOf(rmsOf(burst, 0, 0.05 * sr));
    const finite = rv.every(Number.isFinite);
    add('Convolution reverb: a hall tail on generated impulse responses', finite && tail > -45 && tail < -5, `0.5 s after a 50 ms burst the tail is ${tail.toFixed(1)} dB below it`);
  }

  // 5. harmony voices stay in the raga: a sung Mohanam line, moved two raga notes up through Flex-Pitch
  {
    const sr = 44100, tonic = 60, pcs = ragaPcs('mohanam');
    const line = [60, 62, 64, 67, 69, 67, 64];
    const x = new Float32Array(Math.round(line.length * 0.45 * sr));
    let ph = 0;
    for (let i = 0; i < x.length; i++) {
      const k = Math.min(line.length - 1, Math.floor(i / (0.45 * sr)));
      const f = 440 * Math.pow(2, (line[k] + 0.15 * Math.sin(2 * Math.PI * 5.5 * (i / sr)) - 69) / 12);
      ph += (2 * Math.PI * f) / sr;
      x[i] = 0.3 * (Math.sin(ph) + 0.4 * Math.sin(2 * ph) + 0.2 * Math.sin(3 * ph));
    }
    const track = await detectPitch(x, sr);
    const notes = segmentNotes(track);
    const edits = harmonyEdits(notes, tonic, pcs, 2);
    const [y] = await applyFlexNotes([x], sr, edits);
    const after = segmentNotes(await detectPitch(y, sr));
    const inRaga = after.filter((n) => pcs.includes(((Math.round(n.centre) - tonic) % 12 + 12) % 12) && Math.abs(n.centre - Math.round(n.centre)) < 0.3);
    const expect = notes.map((n, i) => Math.round(n.centre + edits[i].shift));
    const got = after.map((n) => Math.round(n.centre));
    add('Harmony voices stay in the raga', notes.length === line.length && after.length >= line.length - 1 && inRaga.length === after.length,
      `Mohanam line ${line.join(' ')}; harmony two raga notes up: wanted ${expect.join(' ')}, heard ${got.join(' ')} (${inRaga.length} of ${after.length} notes in the raga, within 30 cents)`);
  }

  // 6. 32 tracks with inserts: offline render speed and live playback underruns (logged, not gating)
  {
    let p = bareProject(120, 16);
    for (let i = 0; i < 32; i++) {
      const t = synthTrack(`T${i + 1}`, Array.from({ length: 8 }, (_, k) => ({ t: k * 2, d: 1.8, p: 48 + ((i * 5 + k * 3) % 24), v: 0.5 })), i, {}, 16);
      t.mix.volume = 0.15;
      p.tracks.push(t);
    }
    const dry = p;
    for (const t of [...p.tracks]) {
      p = addInsert(p, t.id, 'eq8', { 'b3.gain': 3 }).project;
      p = addInsert(p, t.id, 'comp', { threshold: -24 }).project;
      p = addInsert(p, t.id, 'sat', { drive: 0.3 }).project;
    }
    const speed = async (q: Project) => { const t0 = performance.now(); const buf = await renderProject(q, { tail: 0.5 }); return [buf.duration, (performance.now() - t0) / 1000]; };
    const [dDry, sDry] = await speed(dry);
    const [dur, sec] = await speed(p);
    const ctx = await unlockAudio();
    const stats = (ctx as AudioContext & { playbackStats?: { underrunEvents: number; underrunDuration: number; totalDuration: number } }).playbackStats;
    const before = stats ? { ev: stats.underrunEvents, dur: stats.underrunDuration, tot: stats.totalDuration } : null;
    await captureLive(p, 6);
    const after = stats ? { ev: stats.underrunEvents, dur: stats.underrunDuration, tot: stats.totalDuration } : null;
    const live = before && after ? `${after.ev - before.ev} underruns (${((after.dur - before.dur) * 1000).toFixed(0)} ms) in ${(after.tot - before.tot).toFixed(1)} s of live playback` : 'live underruns not reported by this browser';
    add('32 tracks with 3 inserts each (logged)', dur > 0, `offline: ${dur.toFixed(1)} s in ${sec.toFixed(2)} s (${(dur / sec).toFixed(1)}x real time; the same 32 synth tracks without inserts ${(dDry / sDry).toFixed(1)}x); ${live}`);
    void setInsertParam;
  }
  return out;
}

/**
 * Play a project live for `sec` seconds and capture what the master puts out. `start` is the sample where beat 0 is
 * heard (from the engine's start time and each captured block's playback time).
 */
async function captureLive(p: Project, sec: number): Promise<{ x: Float32Array; start: number }> {
  const ctx = await unlockAudio();
  const eng = studioEngine as unknown as { graph: StudioGraph | null; segTime: number };
  studioEngine.setProject(p);
  await studioEngine.play(0);
  const g = eng.graph!;
  const proc = ctx.createScriptProcessor(4096, 2, 2);
  const blocks: { t: number; d: Float32Array }[] = [];
  proc.onaudioprocess = (e) => { blocks.push({ t: e.playbackTime, d: e.inputBuffer.getChannelData(0).slice() }); };
  const sink = ctx.createGain(); sink.gain.value = 0;
  g.master.connect(proc); proc.connect(sink); sink.connect(ctx.destination);
  const beat0 = eng.segTime;
  await new Promise((r) => setTimeout(r, sec * 1000));
  studioEngine.stop();
  proc.disconnect(); sink.disconnect();
  const sr = ctx.sampleRate;
  // place each block at its own playback time, so a block the processor skipped under load leaves a gap instead of
  // shifting everything after it
  const first = blocks[0]?.t ?? beat0;
  const at = (b: { t: number }) => Math.max(0, Math.round((b.t - first) * sr));
  const x = new Float32Array((blocks.length ? at(blocks[blocks.length - 1]) : 0) + 4096);
  for (const b of blocks) x.set(b.d, at(b));
  return { x, start: Math.max(0, Math.round((beat0 - first) * sr)) };
}
