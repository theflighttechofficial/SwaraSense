// Sampler engine: plays the user's own samples, mapped by key and velocity zones (see SampleZone in model.ts).
// Each voice is an AudioBufferSourceNode reading the zone's part of the sample (start and end markers, optional sustain
// loop), pitched by the distance from the zone's root note plus the note's gamaka curve, through an amplitude envelope,
// an optional filter with its own envelope, and pan. Zone choice, round robins and drum pads are plain functions so
// they can be tested without audio.
import { CURVE_RATE } from '../../generate/gamaka';
import type { Patch, SampleZone } from '../model';
import { fallbackFor } from './kits';
import { num, str, velCurve, type NoteReq, type Params, type Voice, type VoiceHost } from './realtime';

/** Indices of the zones that answer a key at a velocity (1..127). More than one: they take turns (round robin). */
export function zonesAt(zones: readonly SampleZone[], midi: number, vel127: number): number[] {
  const out: number[] = [];
  const k = Math.round(midi);
  zones.forEach((z, i) => { if (k >= z.lo && k <= z.hi && vel127 >= z.vlo && vel127 <= z.vhi) out.push(i); });
  return out;
}

/** Pitch offset of a zone for a key, in cents: the distance from its root (unless pitch tracking is off) plus fine tuning. */
export function zoneDetune(z: SampleZone, midi: number): number {
  return (z.track === false ? 0 : (midi - z.root) * 100) + (z.tune ?? 0);
}

/** Linear gain of a zone: its gain in dB, and full-scale normalisation from the sample's peak when switched on (max +24 dB). */
export function zoneGain(z: SampleZone, peak: number): number {
  const g = Math.pow(10, (z.gain ?? 0) / 20);
  return z.normalize && peak > 0 ? g * Math.min(15.85, 1 / peak) : g;
}

/** The playable part of a zone in a sample of `duration` seconds: start, end, and the sustain loop when it is valid. */
export function zoneSpan(z: SampleZone, duration: number): { start: number; end: number; loop: [number, number] | null } {
  const start = Math.max(0, Math.min(duration - 0.001, z.start ?? 0));
  const end = z.end && z.end > start ? Math.min(z.end, duration) : duration;
  const ls = z.loopStart ?? start, le = z.loopEnd ?? end;
  const loop: [number, number] | null = z.loop && le - ls >= 0.002 && ls >= 0 && le <= duration ? [ls, le] : null;
  return { start, end, loop };
}

/** Drum pads a sampler instrument offers on drum tracks, in key order (each pad once). */
export function samplerPads(zones: readonly SampleZone[]): { id: string; name: string; note: number }[] {
  const seen = new Map<string, { id: string; name: string; note: number }>();
  for (const z of [...zones].sort((a, b) => a.lo - b.lo)) {
    if (!z.pad || seen.has(z.pad)) continue;
    seen.set(z.pad, { id: z.pad, name: z.name.replace(/\.[a-z0-9]{2,5}$/i, ''), note: z.lo });
  }
  return [...seen.values()];
}

/** The pad that plays drum hit `s` on a sampler kit: the pad itself, or the nearest stand-in the kits use (null: silent). */
export function samplerPadFor(zones: readonly SampleZone[], s: string): string | null {
  const pads = new Set(zones.map((z) => z.pad).filter((p): p is string => !!p));
  return fallbackFor(s, (x) => pads.has(x));
}

/** Every sample a patch uses. */
export function patchSamples(p: Pick<Patch, 'zones'> | undefined): string[] {
  return [...new Set((p?.zones ?? []).map((z) => z.sample))];
}

const FILTERS = ['off', 'lp12', 'lp24', 'hp12', 'bp'];
export const SAMPLER_FILTERS = FILTERS;

const clampHz = (f: number) => Math.max(20, Math.min(20000, f));

/** Start one sampler voice. `peak` is the sample's measured peak (for normalisation). */
export function samplerVoice(h: VoiceHost, P: Params, n: NoteReq, z: SampleZone, buf: AudioBuffer, peak: number): Voice {
  const { ctx } = h;
  const t = n.time;
  const oneshot = num(P, 'oneshot', 0) > 0;
  const span = zoneSpan(z, buf.duration);
  const loop = oneshot ? null : span.loop;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  if (loop) { src.loop = true; src.loopStart = loop[0]; src.loopEnd = loop[1]; }

  // pitch: distance from the root, gamaka curve, glide from the previous note, live pitch bend
  const base = zoneDetune(z, n.midi);
  const glide = num(P, 'glide', 0);
  if (n.curve && n.curve.length >= 2 && z.track !== false) {
    const c = new Float32Array(n.curve.length);
    for (let i = 0; i < c.length; i++) c[i] = n.curve[i] + base;
    src.detune.setValueAtTime(c[0], t);
    src.detune.setValueCurveAtTime(c, t, Math.max(0.01, (c.length - 1) / CURVE_RATE));
  } else if (n.glideFrom != null && glide > 0.001 && z.track !== false) {
    src.detune.setValueAtTime(base + (n.glideFrom - n.midi) * 100, t);
    src.detune.linearRampToValueAtTime(base, t + glide);
  } else src.detune.value = base;
  if (z.track !== false) h.bend.connect(src.detune);

  let tail: AudioNode = src;
  if (z.mono && buf.numberOfChannels > 1) {
    const m = ctx.createGain();
    m.channelCount = 1; m.channelCountMode = 'explicit'; m.channelInterpretation = 'speakers';
    tail.connect(m); tail = m;
  }

  // filter with its own envelope, key tracking and velocity
  const type = str(P, 'filter.type', 'off');
  const nodes: BiquadFilterNode[] = [];
  let fBase = 0, fPeak = 0, fSus = 0;
  if (type !== 'off' && FILTERS.includes(type)) {
    const key = num(P, 'filter.key', 0), fv = num(P, 'filter.vel', 0), env = num(P, 'filter.env', 0);
    fBase = clampHz(num(P, 'filter.cutoff', 8000) * Math.pow(2, ((n.midi - 60) / 12) * key) * Math.pow(2, fv * 3 * (n.vel - 0.7)));
    fPeak = clampHz(fBase * Math.pow(2, env));
    fSus = clampHz(fBase * Math.pow(2, env * num(P, 'fenv.s', 0)));
    const count = type === 'lp24' ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const f = ctx.createBiquadFilter();
      f.type = type.startsWith('lp') ? 'lowpass' : type === 'hp12' ? 'highpass' : 'bandpass';
      f.Q.value = num(P, 'filter.res', 0.7);
      const fa = num(P, 'fenv.a', 0.005), fd = num(P, 'fenv.d', 0.3);
      if (env) {
        f.frequency.setValueAtTime(fBase, t);
        f.frequency.exponentialRampToValueAtTime(fPeak, t + fa);
        f.frequency.setTargetAtTime(fSus, t + fa, Math.max(0.002, fd / 3));
      } else f.frequency.value = fBase;
      tail.connect(f); tail = f;
      nodes.push(f);
    }
  }

  // amplitude envelope
  const ampVel = num(P, 'amp.vel', 0.7);
  const vel = 1 - ampVel + ampVel * velCurve(n.vel, str(P, 'velcurve', 'linear'));
  const peakGain = num(P, 'level', 1) * vel * zoneGain(z, peak);
  const a = num(P, 'amp.a', 0.002), d = num(P, 'amp.d', 0.3), s = num(P, 'amp.s', 1), r = num(P, 'amp.r', 0.25);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(peakGain, t + a);
  if (s < 0.999) amp.gain.setTargetAtTime(peakGain * s, t + a, Math.max(0.002, d / 3));
  tail.connect(amp); tail = amp;

  // pan (an equal-power panner leaves each side at -3 dB; the factor keeps panned zones as loud as centred ones)
  const pan = z.pan ?? 0;
  if (pan && typeof ctx.createStereoPanner === 'function') {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    const comp = ctx.createGain(); comp.gain.value = Math.SQRT2;
    tail.connect(p); p.connect(comp); tail = comp;
  }
  tail.connect(h.out);

  const rate = Math.pow(2, base / 1200);
  if (loop) src.start(t, span.start);
  else src.start(t, span.start, span.end - span.start);
  const natural = loop ? Infinity : t + (span.end - span.start) / rate + 0.02;
  let end = natural;
  const release = (at: number, rel: number) => {
    const g = amp.gain;
    if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(at);
    else { g.cancelScheduledValues(at); g.setValueAtTime(peakGain * s, at); }
    g.setTargetAtTime(0, at, Math.max(0.002, rel / 4));
    for (const f of nodes) {
      if (!fPeak) continue;
      const fp = f.frequency;
      if (typeof fp.cancelAndHoldAtTime === 'function') fp.cancelAndHoldAtTime(at); else fp.cancelScheduledValues(at);
      fp.setTargetAtTime(fBase, at, Math.max(0.002, num(P, 'fenv.r', 0.3) / 4));
    }
    const stopAt = at + Math.max(0.02, rel * 1.6) + 0.03;
    try { src.stop(stopAt); } catch { /* already stopped */ }
    return stopAt;
  };
  if (!oneshot) {
    const off = t + Math.max(0.005, n.dur);
    if (off < natural) end = release(off, r);
  }
  if (end === Infinity) end = t + 60; // a looping one-shot cannot happen (one-shots ignore loops); guard anyway
  return {
    start: t, end, midi: n.midi,
    stop: (at: number, fast?: boolean) => { try { release(at, fast ? 0.024 : r); } catch { /* context closed */ } },
  };
}
