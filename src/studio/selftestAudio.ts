// Phase 9 audio checks (headless Edge): time-stretch and pitch-shift through Signalsmith Stretch, and audio regions
// that follow the tempo, rendered through the same project render as an export.
import { renderStretch } from './audio/stretch';
import { timeMap } from './audio/warp';
import { processStaleAudio } from './audio/process';
import { putClip } from './clips';
import { encodeWavPcm } from './exporter';
import { renderProject } from './engine';
import { estimatePitch } from './instruments/dsp';
import { blankProject, newTrack, type Project } from './model';
import type { Check } from './selftest';

const SR = 44100;

/** A click track: a 2 ms decaying burst every `every` seconds. */
function clicks(sec: number, every: number): Float32Array {
  const x = new Float32Array(Math.round(sec * SR));
  for (let t = 0; t < sec - 0.01; t += every) {
    const i0 = Math.round(t * SR);
    for (let k = 0; k < 0.004 * SR; k++) x[i0 + k] = 0.8 * Math.exp(-k / (0.0008 * SR)) * (k % 2 ? -1 : 1);
  }
  return x;
}

/** Onsets: where a 1 ms energy envelope first rises above `th` of the peak, at least `gap` seconds apart. */
function onsets(x: Float32Array, sr: number, gap = 0.2, th = 0.25): number[] {
  const w = Math.round(0.001 * sr);
  const env: number[] = [];
  for (let i = 0; i + w <= x.length; i += w) { let s = 0; for (let k = 0; k < w; k++) s += x[i + k] * x[i + k]; env.push(Math.sqrt(s / w)); }
  const peak = Math.max(...env);
  const out: number[] = [];
  for (let i = 0; i < env.length; i++) if (env[i] > th * peak && (!out.length || i * w / sr - out[out.length - 1] > gap)) out.push((i * w) / sr);
  return out;
}

function sine(sec: number, hz: number): Float32Array {
  const x = new Float32Array(Math.round(sec * SR));
  for (let i = 0; i < x.length; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * hz * i) / SR) * Math.min(1, i / (0.01 * SR), (x.length - i) / (0.01 * SR));
  return x;
}

/**
 * Largest jump in the waveform, in dB against the tone's peak level: the second difference is how far a sample
 * leaves the line through its neighbours. A smooth tone stays far below -40 dB; a click or a gap is a jump near the
 * level itself.
 */
function jumpDb(x: Float32Array, from: number, to: number): number {
  let peak = 0, top = 0;
  for (let i = Math.round(from * SR) + 1; i < Math.round(to * SR) - 1; i++) {
    peak = Math.max(peak, Math.abs(x[i + 1] - 2 * x[i] + x[i - 1]));
    top = Math.max(top, Math.abs(x[i]));
  }
  return 20 * Math.log10(Math.max(1e-12, peak) / Math.max(1e-12, top));
}

export async function audioEditChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });

  // 1. a 120 BPM click loop follows a 100 BPM project: every click lands on the project's beat (within 10 ms)
  {
    const loop = clicks(8, 0.5);
    const p = { bpm: 100, timeSig: { num: 4, den: 4 } };
    const map = timeMap(p, { start: 0 }, { bpm: 120, warp: [{ s: 0, b: 0 }] }, 8);
    const [y] = await renderStretch([loop], SR, map.segments, map.length);
    const got = onsets(y, SR);
    const want = Array.from({ length: 16 }, (_, k) => k * 0.6);
    const err = want.map((t) => Math.min(...got.map((g) => Math.abs(g - t))) * 1000);
    const worst = Math.max(...err);
    add('A 120 BPM loop follows a 100 BPM project (stretch onset error under 10 ms)', got.length === 16 && worst < 10,
      `${got.length} of 16 clicks found, worst onset error ${worst.toFixed(1)} ms, output ${(y.length / SR).toFixed(2)} s for 8 s at 120 BPM (9.60 s expected)`);
  }

  // 2. pitch shift by +12 and -12 semitones: the pitch moves an octave and the waveform has no clicks
  {
    const x = sine(2, 220);
    const map = [{ o: 0, i: 0, rate: 1 }];
    const [up] = await renderStretch([x], SR, map, 2, { semis: 12 });
    const [down] = await renderStretch([x], SR, map, 2, { semis: -12 });
    const fu = estimatePitch(up, SR, 100, 1000, 1, 0.3), fd = estimatePitch(down, SR, 50, 500, 1, 0.3);
    const cu = jumpDb(up, 0.3, 1.7), cd = jumpDb(down, 0.3, 1.7);
    add('Pitch shift of +12 and -12 semitones moves an octave without clicks', Math.abs(fu - 440) < 4 && Math.abs(fd - 110) < 1.5 && cu < -40 && cd < -40,
      `220 Hz shifted to ${fu.toFixed(1)} Hz and ${fd.toFixed(1)} Hz; largest waveform jump ${cu.toFixed(1)} and ${cd.toFixed(1)} dB below the level (a click is near 0 dB; the check wants below -40 dB)`);
  }

  // 3. an audio region that follows the tempo, baked from its stored recording, renders on the project's beats
  {
    const id = `selftest-flex-${Date.now()}`;
    await putClip(id, encodeWavPcm([clicks(4, 0.5)], SR, { bits: 24 }));
    let p: Project = blankProject('flex selftest');
    p.bpm = 100;
    p.master.comp.on = false;
    p.master.limiter.on = false;
    const t = newTrack('audio', 'Loop', 0);
    t.mix.reverb = 0; t.mix.delay = 0; t.mix.comp.on = false;
    t.regions = [{ id: 'r', name: 'loop', start: 4, length: 8, audio: { clipId: id, offset: 0, duration: 4, gain: 1, fadeIn: 0, fadeOut: 0, flex: { bpm: 120, warp: [{ s: 0, b: 0 }] } } }];
    p.tracks = [t];
    // the same clip without tempo follow, placed at the same beat, gives the render path's own start
    const plain: Project = { ...p, tracks: [{ ...t, regions: [{ ...t.regions[0], audio: { ...t.regions[0].audio!, flex: undefined } }] }] };
    const r0 = onsets((await renderProject(plain, { tail: 0.5 })).getChannelData(0), SR)[0];
    const ctx = new OfflineAudioContext(1, 1, SR);
    p = await processStaleAudio(p, ctx);
    const a = p.tracks[0].regions[0].audio!;
    const buf = await renderProject(p, { tail: 0.5 });
    const x = buf.getChannelData(0);
    const got = onsets(x, SR);
    const want = Array.from({ length: 8 }, (_, k) => r0 + k * 0.6);
    const worst = Math.max(...want.map((w) => Math.min(...got.map((g) => Math.abs(g - w))) * 1000));
    add('An audio region follows the project tempo (baked, then rendered)', a.clipId !== id && !!a.baked && got.length === 8 && worst < 10,
      `clip baked to ${a.duration.toFixed(2)} s, offset ${a.offset.toFixed(4)}; onsets ${got.map((g) => g.toFixed(3)).join(' ')}; ${got.length} of 8 clicks, worst ${worst.toFixed(1)} ms from the beat (the unstretched clip starts at ${r0.toFixed(3)} s; beats 0.60 s apart)`);
  }

  // 4. an equal-power fade-in is 3 dB down half way, live and offline alike (one scheduler)
  {
    const id = `selftest-fade-${Date.now()}`;
    await putClip(id, encodeWavPcm([sine(3, 330)], SR, { bits: 24 }));
    const p: Project = blankProject('fade selftest');
    p.bpm = 120;
    p.master.comp.on = false;
    p.master.limiter.on = false;
    const t = newTrack('audio', 'Tone', 0);
    t.mix.reverb = 0; t.mix.delay = 0; t.mix.comp.on = false;
    t.regions = [{ id: 'r', name: 'tone', start: 0, length: 6, audio: { clipId: id, offset: 0, duration: 3, gain: 1, fadeIn: 1, fadeOut: 0, fadeShape: 'equal' } }];
    p.tracks = [t];
    const x = (await renderProject(p, { tail: 0.2 })).getChannelData(0);
    const lv = (a: number, b: number) => { let q = 0; for (let i = Math.round(a * SR); i < Math.round(b * SR); i++) q += x[i] * x[i]; return Math.sqrt(q / ((b - a) * SR)); };
    const mid = 20 * Math.log10(lv(0.48, 0.52) / lv(1.8, 2.2));
    add('An equal-power fade is 3 dB down half way', Math.abs(mid + 3) < 0.6, `${mid.toFixed(2)} dB at the middle of a 1 s fade (a linear fade gives -6 dB)`);
  }
  return out;
}
