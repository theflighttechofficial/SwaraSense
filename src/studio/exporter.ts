// Studio export: WAV (16/24-bit PCM), loudness analysis, stems, Standard MIDI File (type 1) and MIDI import.
import { DRUM_MAP, PPQ, trackChunk, vlq, type MEv } from '../engine/midi';
import { getInstrument } from '../engine/voices';
import { gamakaCurve, CURVE_RATE } from '../generate/gamaka';
import type { NoteEv } from '../generate/types';
import { audibleTracks, compileEvents } from './compile';
import { resolvePatch, soundingPitch } from './instruments/host';
import { getKit, padFor, padForNote } from './instruments/kits';
import { CC_LANES, newTrack, uid, type AutoPoint, type CcLane, type Patch, type Project, type Region, type StudioHit, type StudioNote, type Track } from './model';
import { bendRange, CC_DEFAULT } from './cc';
import { readBends, tunedBends, tuningOfBends, type Bend } from './midi/bends';
import { centsOf, tuningOf } from './tuning';
import { MeterMap, meterOf, tempoOf, type MeterPoint, type TempoPoint } from './tempo';
import { encodeWav } from './master/encode';
import { truePeakDb } from './master/dsp';

// ------------------------------------------------------------------------------------------------ WAV

export interface WavOpts {
  /** 32 = IEEE float (3.0, Phase 11) */
  bits?: 16 | 24 | 32;
  /** scale so the sample peak hits this dBFS (null = no normalisation) */
  normalizeTo?: number | null;
}

/** Encode channel data as WAV (TPDF dither when reducing to 16-bit; 32-bit float keeps every value). */
export function encodeWavPcm(channels: Float32Array[], sampleRate: number, opts: WavOpts = {}): Blob {
  const ch = Math.max(1, Math.min(2, channels.length));
  let gain = 1;
  if (opts.normalizeTo != null) {
    let peak = 0;
    for (let c = 0; c < ch; c++) { const d = channels[c]; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; } }
    if (peak > 0) gain = Math.pow(10, opts.normalizeTo / 20) / peak;
  }
  return new Blob([encodeWav(channels.slice(0, ch), sampleRate, opts.bits ?? 24, gain)], { type: 'audio/wav' });
}

export function bufferChannels(buf: AudioBuffer): Float32Array[] {
  const out: Float32Array[] = [];
  for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) out.push(buf.getChannelData(c));
  return out;
}

// ------------------------------------------------------------------------------------------------ loudness

/** Biquad (RBJ / ITU-R BS.1770 K-weighting coefficients, recomputed for the sample rate). */
function biquad(x: Float32Array, b0: number, b1: number, b2: number, a1: number, a2: number): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i];
    const yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = xi; y2 = y1; y1 = yi; y[i] = yi;
  }
  return y;
}

function kWeight(x: Float32Array, sr: number): Float32Array {
  // stage 1: high shelf (+4 dB above ~1.5 kHz)
  {
    const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
    const K = Math.tan((Math.PI * f0) / sr), Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
    const a0 = 1 + K / Q + K * K;
    x = biquad(x, (Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0);
  }
  // stage 2: high pass (~38 Hz)
  {
    const f0 = 38.13547087602444, Q = 0.5003270373238773;
    const K = Math.tan((Math.PI * f0) / sr);
    const a0 = 1 + K / Q + K * K;
    x = biquad(x, 1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0);
  }
  return x;
}

export interface Loudness {
  /** integrated loudness, LUFS (BS.1770-4 gating) */
  lufs: number;
  /** sample peak, dBFS */
  peak: number;
  /** true peak (4x oversampled, polyphase FIR), dBTP */
  truePeak: number;
  /** loudness range proxy: difference between loud and quiet short-term blocks, LU */
  range: number;
}

export function measureLoudness(channels: Float32Array[], sr: number): Loudness {
  const ch = channels.length;
  const weighted = channels.map((c) => kWeight(c, sr));
  const block = Math.round(0.4 * sr), hop = Math.round(0.1 * sr);
  const len = channels[0]?.length ?? 0;
  const zs: number[] = [];
  for (let s = 0; s + block <= len; s += hop) {
    let z = 0;
    for (let c = 0; c < ch; c++) { const w = weighted[c]; let acc = 0; for (let i = s; i < s + block; i++) acc += w[i] * w[i]; z += acc / block; }
    zs.push(z);
  }
  const L = (z: number) => -0.691 + 10 * Math.log10(Math.max(z, 1e-12));
  const abs = zs.filter((z) => L(z) > -70);
  let lufs = -70;
  if (abs.length) {
    const rel = L(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
    const gated = abs.filter((z) => L(z) > rel);
    if (gated.length) lufs = L(gated.reduce((a, b) => a + b, 0) / gated.length);
  }
  const sorted = abs.map(L).sort((a, b) => a - b);
  const q = (f: number) => sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))] ?? -70;
  let peak = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > peak) peak = a; }
  // 3.0 (Phase 11): true peak from the 4x polyphase FIR interpolator (src/studio/master/dsp.ts), as BS.1770-4 describes
  const tp = Math.max(peak, Math.pow(10, truePeakDb(channels) / 20));
  const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -120);
  return { lufs, peak: db(peak), truePeak: db(tp), range: sorted.length ? q(0.95) - q(0.1) : 0 };
}

/** Gain (linear) that brings `measured` to `targetLufs` without the true peak passing `ceilingDb`. */
export function loudnessGain(measured: Loudness, targetLufs: number, ceilingDb = -1): number {
  if (measured.lufs <= -69) return 1;
  const want = targetLufs - measured.lufs;
  const room = ceilingDb - measured.truePeak;
  return Math.pow(10, Math.min(want, room) / 20);
}

export function applyGain(channels: Float32Array[], g: number): Float32Array[] {
  if (g === 1) return channels;
  return channels.map((c) => { const o = new Float32Array(c.length); for (let i = 0; i < c.length; i++) o[i] = c[i] * g; return o; });
}

// ------------------------------------------------------------------------------------------------ MIDI export

const tick = (beats: number) => Math.round(beats * PPQ);
const vel7 = (v: number) => Math.max(1, Math.min(127, Math.round(v * 127)));

const tempoEv = (at: number, bpm: number): MEv => {
  const us = Math.round(60000000 / bpm);
  return { tick: at, data: [0xff, 0x51, 0x03, (us >> 16) & 255, (us >> 8) & 255, us & 255], order: 0 };
};
const meterEv = (at: number, num: number, den: number): MEv => ({ tick: at, data: [0xff, 0x58, 0x04, num, Math.round(Math.log2(den)), 24, 8], order: 1 });

/** General MIDI program for a 2.0 patch (MIDI has no way to carry the patch itself). */
function gmProgram(patch: Patch): number {
  const P = patch.params;
  if (typeof P.gm === 'number') return P.gm & 127;
  const model = String(P.model ?? P.body ?? '');
  const by: Record<string, Record<string, number>> = {
    pluck: { nylon: 24, steel: 25, jazz: 26, electric: 27, bass: 33, upright: 32, veena: 104, sitar: 104, sarod: 104, harp: 46, santoor: 15, harpsichord: 6, clav: 7, banjo: 105, koto: 107, synth: 84 },
    mallet: { marimba: 12, xylophone: 13, vibes: 11, glock: 9, celesta: 8, kalimba: 108, musicbox: 10, steelpan: 114, tubular: 14, bell: 14, bowl: 112, crotales: 9, jaltarang: 9 },
    bowed: { violin: 40, viola: 41, cello: 42, bass: 43, section: 48, carnatic: 40, sarangi: 110 },
    wind: { flute: 73, bansuri: 73, piccolo: 72, clarinet: 71, oboe: 68, bassoon: 70, sax: 65, trumpet: 56, trombone: 57, horn: 60, tuba: 58, nadaswaram: 111, shehnai: 111, harmonium: 20, shruti: 20, whistle: 78, choir: 52, vocal: 53, guide: 53 },
    epiano: { rhodes: 4, wurli: 4, fm: 5, dyno: 4 },
  };
  const base: Record<string, number> = { piano: 0, epiano: 4, pluck: 25, mallet: 12, synth: 81, organ: 16, bowed: 48, wind: 73 };
  return by[patch.engine]?.[model] ?? base[patch.engine] ?? 0;
}

/** MIDI key a track's stored pitch sounds at (instrument octave, or the patch's transpose). */
export function trackKeyOf(tr: Track): (pitch: number) => number {
  if (!tr.patch) {
    const off = tr.instrument === 'tanpura' ? 0 : getInstrument(tr.instrument).octave;
    return (pitch) => pitch + off;
  }
  const patch = resolvePatch(tr);
  return (pitch) => soundingPitch(patch.params, pitch);
}

/** One note or hit as the MIDI file writes it: absolute start and length in beats, and the region it sits in. */
interface OutNote { t: number; d: number; n: StudioNote; r: Region | undefined }
interface OutHit { t: number; h: StudioHit }

/**
 * What a track plays (3.0, Phase 8): the compiled performance, so strums, arpeggios, the pedal setting, note chance
 * and drum-machine patterns are in the file as they sound. `asWritten` gives the stored notes and hits instead.
 */
function trackOut(p: Project, tr: Track, asWritten: boolean): { notes: OutNote[]; hits: OutHit[] } {
  if (asWritten) {
    const notes: OutNote[] = [];
    const hits: OutHit[] = [];
    for (const r of tr.regions) {
      for (const n of r.notes ?? []) if (n.t >= 0 && n.t < r.length) notes.push({ t: r.start + n.t, d: Math.min(n.d, r.length - n.t), n, r });
      for (const h of r.hits ?? []) if (h.t >= 0 && h.t < r.length) hits.push({ t: r.start + h.t, h });
    }
    return { notes, hits };
  }
  const regionAt = (t: number) => tr.regions.find((r) => t >= r.start - 1e-9 && t < r.start + r.length - 1e-9);
  const notes: OutNote[] = [];
  const hits: OutHit[] = [];
  for (const e of compileEvents(p, { onlyTrack: tr.id })) {
    if (e.kind === 'note') notes.push({ t: e.t, d: e.d, n: e.n, r: regionAt(e.t) });
    else if (e.kind === 'hit') hits.push({ t: e.t, h: e.h });
  }
  return { notes, hits };
}

/** Standard MIDI File type 1: conductor track (tempo map, meter map, markers) + one track per Studio track. */
export function projectToMidi(p: Project, opts: { pitchBend?: boolean; includeMuted?: boolean; asWritten?: boolean } = {}): Blob {
  const T = tempoOf(p);
  const conductor: MEv[] = [];
  // tempo changes; MIDI has no ramps, so a ramp is written as a tempo step every sixteenth note
  const pts = T.points;
  pts.forEach((pt, i) => {
    const next = pts[i + 1];
    if (next?.ramp) {
      for (let b = pt.beat; b < next.beat - 1e-9; b += 0.25) conductor.push(tempoEv(tick(b), T.bpmAt(b + 0.125)));
    } else conductor.push(tempoEv(tick(pt.beat), pt.bpm));
  });
  const M = meterOf(p);
  conductor.push(meterEv(0, p.timeSig.num, p.timeSig.den));
  for (const c of p.meterMap ?? []) conductor.push(meterEv(tick(M.barStart(c.bar)), c.num, c.den));
  for (const m of p.markers) {
    const b = Array.from(new TextEncoder().encode(m.name));
    conductor.push({ tick: tick(m.t), data: [0xff, 0x06, ...vlq(b.length), ...b], order: 2 });
  }
  const chunks: number[][] = [trackChunk(conductor, p.name)];
  const audible = audibleTracks(p);
  let nextCh = 0;
  const takeCh = () => { const c = nextCh; nextCh = nextCh + 1 === 9 ? 10 : (nextCh + 1) % 16; return c; }; // skips the GM drum channel
  // 3.0 (Phase 15): a song off equal temperament writes every note's own pitch as a bend (midi/bends.ts)
  const tuned = !!opts.pitchBend && tuningOf(p) !== null;
  for (const tr of p.tracks) {
    if (tr.kind === 'audio') continue;
    if (!opts.includeMuted && !audible.has(tr.id)) continue;
    const ev: MEv[] = [];
    const patch = resolvePatch(tr);
    const out = trackOut(p, tr, !!opts.asWritten);
    if (patch.engine === 'drumkit') {
      // 2.0 kits: every pad carries its own note (General MIDI where one exists)
      const kit = getKit(String(patch.params.kit ?? 'studio'));
      const put = (beat: number, k: number, v: number) => { const on = tick(beat); ev.push({ tick: on, data: [0x99, k, vel7(v)], order: 3 }, { tick: on + PPQ / 8, data: [0x89, k, 0], order: 2 }); };
      for (const { t, h } of out.hits) { const pad = padFor(kit, h.s); if (pad) put(t, pad.note, h.v); }
      for (const { t, n } of out.notes) { const pad = padForNote(kit, n.p); if (pad) put(t, pad.note, n.v); }
      chunks.push(trackChunk(ev, tr.name));
      continue;
    }
    if (tr.kind === 'drums') {
      for (const { t, h } of out.hits) {
        for (const k of DRUM_MAP[h.s] ?? []) {
          const on = tick(t);
          ev.push({ tick: on, data: [0x99, k, vel7(h.v)], order: 3 }, { tick: on + PPQ / 8, data: [0x89, k, 0], order: 2 });
        }
      }
      chunks.push(trackChunk(ev, tr.name));
      continue;
    }
    const isDrone = tr.instrument === 'tanpura' && !tr.patch;
    const legacy = !tr.patch;
    const inst = getInstrument(tr.instrument);
    const keyOf = trackKeyOf(tr);
    const program = isDrone ? 104 : legacy ? inst.gm & 127 : gmProgram(patch);
    const setup = (ch: number, range: number) => ev.push(
      { tick: 0, data: [0xc0 | ch, program], order: 0 },
      { tick: 0, data: [0xb0 | ch, 101, 0], order: 1 }, { tick: 0, data: [0xb0 | ch, 100, 0], order: 1 },
      { tick: 0, data: [0xb0 | ch, 6, range], order: 1 }, { tick: 0, data: [0xb0 | ch, 38, 0], order: 1 },
      { tick: 0, data: [0xb0 | ch, 7, Math.max(0, Math.min(127, Math.round(tr.mix.volume * 100)))], order: 1 },
      { tick: 0, data: [0xb0 | ch, 10, Math.max(0, Math.min(127, Math.round(64 + tr.mix.pan * 63)))], order: 1 },
    );
    const putNote = ({ t: start, d, n }: OutNote, ch: number): [number, number] => {
      const key = Math.max(0, Math.min(127, Math.round(keyOf(n.p))));
      const on = tick(start);
      const off = Math.max(on + 1, tick(start + d) - 1);
      ev.push({ tick: on, data: [0x90 | ch, key, vel7(n.v)], order: 3 }, { tick: off, data: [0x80 | ch, key, 0], order: 2 });
      // 3.0 (Phase 13): the syllable as a lyric event ("-" where its word goes on, a space after a finished word)
      if (n.ly && n.ly !== '_') { const b = Array.from(new TextEncoder().encode(n.ly.endsWith('-') ? n.ly : `${n.ly} `)); ev.push({ tick: on, data: [0xff, 0x05, ...vlq(b.length), ...b], order: 2 }); }
      return [on, off];
    };
    const putLanes = (ch: number, lanes: readonly CcLane[]) => { for (const r of tr.regions) for (const lane of lanes) if (r.cc?.[lane]?.length) ev.push(...ccEvents(lane, r.cc[lane]!, r.start, r.length, ch)); };
    if (tuned) {
      const B = tunedBends(tr, out.notes.map((x) => ({ t: x.t, d: x.d, cents: centsOf(p, x.n.p), n: x.n, lane: !!x.r?.cc?.pb?.length })), T);
      // chords: channel 1 is left to the MPE zone's master (RPN 6 declares the zone)
      const chs = B.offsets.map(() => { let c = takeCh(); if (B.offsets.length > 1 && c === 0) c = takeCh(); return c; });
      if (chs.length > 1) ev.push({ tick: 0, data: [0xb0, 101, 0], order: 0.5 }, { tick: 0, data: [0xb0, 100, 6], order: 0.5 }, { tick: 0, data: [0xb0, 6, 15], order: 0.5 });
      chs.forEach((ch, g) => { setup(ch, B.range); ev.push(...B.events(g, ch)); putLanes(ch, CC_LANES.filter((l) => l !== 'pb')); });
      out.notes.forEach((x, i) => putNote(x, chs[B.of[i]]));
      chunks.push(trackChunk(ev, tr.name));
      continue;
    }
    const ch = takeCh();
    // the bend range (RPN 0): the patch setting, widened when a drawn gamaka moves further than it reaches
    let drawn = 0;
    for (const r of tr.regions) for (const n of r.notes ?? []) if (n.g?.kind === 'curve') for (const q of n.g.curve ?? []) drawn = Math.max(drawn, Math.abs(q.c));
    const range = Math.min(24, Math.max(bendRange(tr), Math.ceil(drawn / 100 - 1e-9)));
    setup(ch, range);
    for (const x of out.notes) {
      const { t: start, d, n, r } = x;
      const [on, off] = putNote(x, ch);
      if (opts.pitchBend && n.g && !r?.cc?.pb?.length) {
        const curve = gamakaCurve({ t: n.t, d, p: n.p, v: n.v, g: n.g } as NoteEv, T.dur(start, d), T.bpmAt(start));
        if (curve) {
          for (let k = on; k < off; k += PPQ / 16) {
            const idx = Math.min(curve.length - 1, Math.round(T.dur(start, (k - on) / PPQ) * CURVE_RATE));
            const bend = Math.max(0, Math.min(16383, Math.round(8192 + (curve[idx] / (range * 100)) * 8191)));
            ev.push({ tick: k, data: [0xe0 | ch, bend & 127, (bend >> 7) & 127], order: 3 });
          }
          ev.push({ tick: off, data: [0xe0 | ch, 0, 64], order: 1 });
        }
      }
    }
    putLanes(ch, CC_LANES);
    chunks.push(trackChunk(ev, tr.name));
  }
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, (chunks.length >> 8) & 255, chunks.length & 255, (PPQ >> 8) & 255, PPQ & 255];
  const out = new Uint8Array(header.length + chunks.reduce((a, c) => a + c.length, 0));
  out.set(header, 0);
  let o = header.length;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return new Blob([out], { type: 'audio/midi' });
}

/** MIDI value of a controller lane value: 14-bit pitch bend, the sustain pedal on or off, 7-bit for the rest. */
function ccValue(lane: CcLane, v: number): number {
  if (lane === 'pb') return Math.max(0, Math.min(16383, Math.round(8192 + Math.max(-1, Math.min(1, v)) * 8191)));
  if (lane === 'sus') return v >= 0.5 ? 127 : 0;
  return Math.max(0, Math.min(127, Math.round(v * 127)));
}

function ccBytes(lane: CcLane, k: number, ch: number): number[] {
  switch (lane) {
    case 'pb': return [0xe0 | ch, k & 127, (k >> 7) & 127];
    case 'at': return [0xd0 | ch, k];
    default: return [0xb0 | ch, lane === 'mod' ? 1 : lane === 'expr' ? 11 : 64, k];
  }
}

/**
 * A region's controller lane as MIDI events: its points, the ramps between them as a step every 32nd note (only
 * where the MIDI value changes), and the lane's resting value at the region end.
 */
function ccEvents(lane: CcLane, points: AutoPoint[], start: number, length: number, ch: number): MEv[] {
  const pts = [...points].filter((p) => p.t >= 0 && p.t <= length).sort((a, b) => a.t - b.t);
  const out: MEv[] = [];
  let last = -1;
  const emit = (beat: number, v: number) => {
    const k = ccValue(lane, v);
    if (k === last) return;
    last = k;
    out.push({ tick: tick(start + beat), data: ccBytes(lane, k, ch), order: 1 });
  };
  if (!pts.length) return out;
  emit(0, pts[0].v);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (lane !== 'sus' && b.t > a.t) for (let x = a.t + 0.125; x < b.t - 1e-9; x += 0.125) emit(x, a.v + ((b.v - a.v) * (x - a.t)) / (b.t - a.t));
    emit(b.t, b.v);
  }
  if (length - pts[pts.length - 1].t > 1e-9 || pts[pts.length - 1].v !== CC_DEFAULT[lane]) emit(length, CC_DEFAULT[lane]);
  return out;
}

// ------------------------------------------------------------------------------------------------ MIDI import

interface ParsedTrack {
  name: string; notes: { t: number; d: number; p: number; v: number; ch: number }[]; program: number;
  /** controller lanes in beats: pitch bend -1..1, mod wheel (CC 1), expression (CC 11), sustain (CC 64), channel pressure */
  cc: Partial<Record<CcLane, AutoPoint[]>>;
  /** 3.0 (Phase 15): every pitch bend with its channel, in cents (the channel's bend range from RPN 0, 2 semitones when the file has none) */
  bends: Bend[];
}

/** Parse a Standard MIDI File (type 0 or 1). Times are returned in beats. */
export function parseMidi(bytes: Uint8Array): {
  bpm: number; num: number; den: number; tracks: ParsedTrack[]; markers: { t: number; name: string }[];
  /** every tempo and time-signature event, in beats */
  tempos: { beat: number; bpm: number }[]; meters: { beat: number; num: number; den: number }[];
} {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (tag(0) !== 'MThd') throw new Error('Not a MIDI file.');
  const ntr = dv.getUint16(10);
  const div = dv.getUint16(12);
  if (div & 0x8000) throw new Error('SMPTE-timed MIDI files are not supported.');
  let o = 8 + dv.getUint32(4);
  let bpm = 120, num = 4, den = 4;
  const tempos: { beat: number; bpm: number }[] = [];
  const meters: { beat: number; num: number; den: number }[] = [];
  const tracks: ParsedTrack[] = [];
  const markers: { t: number; name: string }[] = [];
  const dec = new TextDecoder();
  for (let ti = 0; ti < ntr && o + 8 <= bytes.length; ti++) {
    if (tag(o) !== 'MTrk') break;
    const end = o + 8 + dv.getUint32(o + 4);
    let i = o + 8, t = 0, status = 0;
    const tr: ParsedTrack = { name: '', notes: [], program: -1, cc: {}, bends: [] };
    // per channel: the registered parameter being set, and the bend range in cents (an MPE zone's members start at 48 semitones)
    const rpn = Array.from({ length: 16 }, () => [127, 127]);
    const reach: number[] = Array(16).fill(200);
    const put = (lane: CcLane, v: number) => (tr.cc[lane] ??= []).push({ t: t / div, v: Math.round(v * 1e4) / 1e4 });
    const open = new Map<number, { t: number; v: number }>();
    const readVlq = () => { let v = 0, b = 0; do { b = bytes[i++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80 && i < end); return v; };
    while (i < end) {
      t += readVlq();
      let st = bytes[i];
      if (st & 0x80) i++; else st = status;
      if (st === 0xff) {
        const type = bytes[i++]; const len = readVlq(); const data = bytes.subarray(i, i + len); i += len;
        if (type === 0x03 && !tr.name) tr.name = dec.decode(data);
        else if (type === 0x51 && len === 3) tempos.push({ beat: t / div, bpm: 60000000 / ((data[0] << 16) | (data[1] << 8) | data[2]) });
        else if (type === 0x58 && len >= 2) meters.push({ beat: t / div, num: data[0], den: 2 ** data[1] });
        else if (type === 0x06) markers.push({ t: t / div, name: dec.decode(data) });
        else if (type === 0x2f) break;
        continue;
      }
      if (st === 0xf0 || st === 0xf7) { const len = readVlq(); i += len; continue; }
      status = st;
      const kind = st & 0xf0, ch = st & 0x0f;
      const a = bytes[i++];
      const b = kind === 0xc0 || kind === 0xd0 ? 0 : bytes[i++];
      const key = ch * 128 + a;
      if (kind === 0x90 && b > 0) open.set(key, { t, v: b });
      else if (kind === 0x80 || (kind === 0x90 && b === 0)) {
        const s = open.get(key);
        if (s) { tr.notes.push({ t: s.t / div, d: Math.max(1 / 64, (t - s.t) / div), p: a, v: s.v / 127, ch }); open.delete(key); }
      } else if (kind === 0xc0 && tr.program < 0) tr.program = a;
      else if (kind === 0xe0) { const v = Math.max(-1, Math.min(1, (((b << 7) | a) - 8192) / 8191)); put('pb', v); tr.bends.push({ ch, t: t / div, c: v * reach[ch] }); }
      else if (kind === 0xd0) put('at', a / 127);
      else if (kind === 0xb0 && (a === 101 || a === 100)) rpn[ch][a === 101 ? 0 : 1] = b;
      else if (kind === 0xb0 && (a === 99 || a === 98)) rpn[ch] = [127, 127];
      else if (kind === 0xb0 && (a === 6 || a === 38) && rpn[ch][0] === 0) {
        if (rpn[ch][1] === 0) reach[ch] = a === 6 ? b * 100 : Math.floor(reach[ch] / 100) * 100 + b;
        else if (rpn[ch][1] === 6 && a === 6 && ch === 0) for (let k = 1; k <= Math.min(15, b); k++) reach[k] = 4800;
      }
      else if (kind === 0xb0 && (a === 1 || a === 11 || a === 64)) put(a === 1 ? 'mod' : a === 11 ? 'expr' : 'sus', b / 127);
    }
    tracks.push(tr);
    o = end;
  }
  tempos.sort((a, b) => a.beat - b.beat);
  meters.sort((a, b) => a.beat - b.beat);
  if (tempos.length) bpm = tempos[0].bpm;
  if (meters.length && meters[0].beat < 1e-9) { num = meters[0].num; den = meters[0].den; }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return { bpm: r2(bpm), num, den, tracks, markers, tempos: tempos.map((x) => ({ beat: x.beat, bpm: r2(x.bpm) })), meters };
}

/** Tempo and meter maps of a parsed MIDI file (meter changes that do not fall on a bar line are dropped). */
export function midiMaps(m: ReturnType<typeof parseMidi>): { bpm: number; timeSig: { num: number; den: number }; tempoMap: TempoPoint[]; meterMap: MeterPoint[] } {
  const tempoMap: TempoPoint[] = [];
  for (const x of m.tempos) if (x.beat > 1e-6 && Math.abs(x.bpm - (tempoMap[tempoMap.length - 1]?.bpm ?? m.bpm)) > 0.005) tempoMap.push({ beat: Math.round(x.beat * 1e4) / 1e4, bpm: x.bpm });
  const meterMap: MeterPoint[] = [];
  for (const x of m.meters) {
    if (x.beat < 1e-6) continue;
    const M = new MeterMap(m.num, m.den, meterMap);
    const b = M.barAt(x.beat);
    if (Math.abs(b.beat - x.beat) > 1e-6) continue;
    const prev = meterMap[meterMap.length - 1] ?? { num: m.num, den: m.den };
    if (prev.num !== x.num || prev.den !== x.den) meterMap.push({ bar: b.bar, num: x.num, den: x.den });
  }
  return { bpm: m.bpm, timeSig: { num: m.num, den: m.den }, tempoMap, meterMap };
}

const GM_DRUM_TO_STROKE: Record<number, string> = {};
for (const [s, keys] of Object.entries(DRUM_MAP)) if (keys.length === 1 && !(keys[0] in GM_DRUM_TO_STROKE)) GM_DRUM_TO_STROKE[keys[0]] = s;
Object.assign(GM_DRUM_TO_STROKE, { 35: 'kick', 36: 'kick', 38: 'snare', 40: 'snare', 39: 'clap', 42: 'hat', 44: 'hat', 46: 'ohat', 49: 'crash', 57: 'crash', 37: 'rim', 45: 'tom', 47: 'tom', 48: 'tom_hi', 50: 'tom_hi', 41: 'tom', 54: 'tamb', 82: 'shaker' });

/** Add the tracks of a MIDI file to a project (one region per track). */
export function importMidiInto(p: Project, bytes: Uint8Array, fileName = 'MIDI'): Project {
  const m = parseMidi(bytes);
  const tracks: Track[] = [...p.tracks];
  // 3.0 (Phase 15): an empty project takes the tuning the file's bends describe; a project with music keeps its own
  const empty = !p.tracks.some((t) => t.regions.length);
  const bent = empty ? tuningOfBends(m.tracks) : null;
  const base = (key: number) => (bent ? bent[((key % 12) + 12) % 12] : centsOf(p, key));
  for (const pt of m.tracks) {
    if (!pt.notes.length) continue;
    const drums = pt.notes.filter((n) => n.ch === 9);
    const tonal = pt.notes.filter((n) => n.ch !== 9);
    const end = Math.max(...pt.notes.map((n) => n.t + n.d));
    const length = Math.ceil(end / 4) * 4 || 4;
    if (tonal.length) {
      const t = newTrack('instrument', pt.name || `${fileName} ${tracks.length + 1}`, tracks.length, instrumentForProgram(pt.program));
      const bends = readBends(tonal, pt.bends, base);
      const notes: StudioNote[] = tonal.map((n, i) => ({ t: n.t, d: n.d, p: n.p, v: Math.max(0.05, n.v), ...(bends.curves[i] ? { g: { kind: 'curve' as const, curve: bends.curves[i]!, tempo: false } } : {}) }));
      const cc: Partial<Record<CcLane, AutoPoint[]>> = {};
      for (const lane of CC_LANES) {
        const pts = (lane === 'pb' ? bends.lane : pt.cc[lane])?.filter((x) => x.t <= length);
        // a lane that only says "rest" (bend centred, pedal up at the start) carries nothing
        if (pts?.length && pts.some((x) => x.v !== CC_DEFAULT[lane])) cc[lane] = pts;
      }
      t.regions = [{ id: uid('rgn'), name: pt.name || fileName, start: 0, length, notes, ...(Object.keys(cc).length ? { cc } : {}) } as Region];
      tracks.push(t);
    }
    if (drums.length) {
      const t = newTrack('drums', `${pt.name || fileName} drums`, tracks.length);
      const hits: StudioHit[] = drums.map((n) => ({ t: n.t, s: GM_DRUM_TO_STROKE[n.p] ?? 'snare', v: Math.max(0.05, n.v) }));
      t.regions = [{ id: uid('rgn'), name: pt.name || fileName, start: 0, length, hits }];
      tracks.push(t);
    }
  }
  // an empty project takes the file's tempo map and meter map; otherwise the project's timing is kept
  if (!empty) return { ...p, tracks, updatedAt: Date.now() };
  const maps = midiMaps(m);
  const out: Project = { ...p, bpm: Math.max(30, Math.min(300, maps.bpm)), timeSig: maps.timeSig, tracks, updatedAt: Date.now() };
  if (maps.tempoMap.length) out.tempoMap = maps.tempoMap; else delete out.tempoMap;
  if (maps.meterMap.length) out.meterMap = maps.meterMap; else delete out.meterMap;
  if (bent) out.tuning = { mode: 'custom', cents: Object.fromEntries(bent.map((c, k) => [(((k - p.tonicMidi) % 12) + 12) % 12, c]).filter(([, c]) => c !== 0)) };
  return out;
}

function instrumentForProgram(gm: number): string {
  if (gm < 0) return 'epiano';
  if (gm < 16) return 'epiano';
  if (gm >= 24 && gm < 32) return 'guitar';
  if (gm >= 32 && gm < 40) return gm >= 38 ? 'synthBass' : 'bass';
  if (gm >= 40 && gm < 48) return 'violin';
  if (gm >= 48 && gm < 56) return 'strings';
  if (gm >= 56 && gm < 64) return 'brass';
  if (gm >= 72 && gm < 80) return gm === 78 ? 'whistle' : 'flute';
  if (gm >= 80 && gm < 88) return 'synthLead';
  if (gm >= 88 && gm < 96) return 'warmPad';
  return 'epiano';
}
