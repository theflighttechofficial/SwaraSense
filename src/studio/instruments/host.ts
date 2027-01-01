// Per-track instrument host. One host per track and audio graph: it turns note and hit events into sound with the
// track's instrument (its Patch), manages the voices it started (polyphony, voice stealing, mono legato, choke groups,
// same-note retrigger) and owns the track's modulation sources (pitch bend, mod wheel, aftertouch, macros).
//
// Tracks without a 2.0 patch (every 1.4.0 project) resolve to the 'classic', 'classic-drums' and 'tanpura' engines,
// which call the 1.4.0 voices directly with no extra nodes in the path, so old projects sound exactly as before.
import { playStroke, STROKE_NAMES } from '../../engine/drums';
import { tanpuraPluck } from '../../engine/tanpura';
import { getInstrument } from '../../engine/voices';
import { followCurve } from '../../engine/curve';
import { gamakaCurve } from '../../generate/gamaka';
import type { NoteEv } from '../../generate/types';
import { midiToHz } from '../../theory/swaras';
import type { Patch, StudioHit, StudioNote, Track } from '../model';
import { samples } from './cache';
import { performNotes } from './guitar';
import { fallbackFor, getKit, padFor, padForNote, type KitDef, type PadDef } from './kits';
import { bowedVoice, driveCurve, num, organVoice, str, synthVoice, velCurve, windVoice, type NoteReq, type Params, type Voice, type VoiceHost } from './realtime';
import { LAYERS, layerGain, layerOf, pitchGroup, renderParams, ROUND_ROBIN, specKey, type DrumSpec, type NoteSpec, type RenderedEngine, type RenderSpec } from './render';
import { guideVoice } from './guide';
import type { SingReq } from './phones';
import { samplerPadFor, samplerVoice, zonesAt } from './sampler';
import { loadSample, sampleBuffer, samplePeak } from '../library/sampleStore';
import { buildFxChain } from '../fx/chain';
import { articulate, defaultArt, withDefaultArt } from './artic';
import { patternHits } from '../drummachine';

export type EngineId = 'classic' | 'classic-drums' | 'tanpura' | 'drumkit' | RenderedEngine | 'synth' | 'organ' | 'bowed' | 'wind' | 'sampler';

const REALTIME: Record<string, (h: VoiceHost, P: Params, n: NoteReq) => Voice> = { synth: synthVoice, organ: organVoice, bowed: bowedVoice, wind: (h, P, n) => (P.model === 'guide' ? guideVoice : windVoice)(h, P, n) };
const RENDERED = new Set<string>(['piano', 'epiano', 'pluck', 'mallet']);
const TONIC_MODELS = new Set(['mridangam', 'tabla', 'morsing']);
const PLUCK_ARTS = new Set(['mute', 'harm', 'slap']);

/** Default note-off release (seconds) for the rendered engines; a negative value lets the sample ring out. */
const RELEASE: Record<RenderedEngine, number> = { piano: 0.32, epiano: 0.4, pluck: 0.12, mallet: -1 };
/** Output calibration per engine. Rendered notes are peak-normalised, and a tine piano's low crest factor makes it
 *  about 10 dB louder than an acoustic piano at the same peak; this brings Level 1 to the same loudness on every engine. */
const TRIM: Record<RenderedEngine, number> = { piano: 1, epiano: 0.3, pluck: 1, mallet: 1 };

/** The patch a track plays: its own 2.0 patch, or the 1.4.0 voice it names. */
export function resolvePatch(t: Pick<Track, 'patch' | 'kind' | 'instrument'>): Patch {
  if (t.patch) return t.patch;
  if (t.kind === 'drums') return { id: 'legacy.drums', engine: 'classic-drums', name: 'Classic percussion', params: {} };
  if (t.instrument === 'tanpura') return { id: 'legacy.tanpura', engine: 'tanpura', name: 'Tanpura', params: {} };
  return { id: `legacy.${t.instrument}`, engine: 'classic', name: t.instrument, params: { voice: t.instrument } };
}

const CLASSIC = new Set(STROKE_NAMES);

/** The 1.4 stroke that plays hit `s` on the classic percussion: itself, or the nearest stand-in for a kit-only pad (null: silent). */
export function classicStroke(s: string): string | null {
  return fallbackFor(s, (x) => CLASSIC.has(x));
}

export const isLegacyEngine = (e: string) => e === 'classic' || e === 'classic-drums' || e === 'tanpura';

/** Sounding MIDI pitch of a written note for a 2.0 patch ('transpose' in semitones; 'octave' belongs to the pluck renderer). */
export const soundingPitch = (P: Params, p: number) => p + num(P, 'transpose', 0);

function noteSpec(kind: RenderedEngine, rp: Record<string, number | string>, midi: number, layer: number, rr: number, art?: string): NoteSpec {
  return {
    kind, midi: pitchGroup(kind, midi).root, vel: LAYERS[layer], params: rp, seed: 1 + rr * 7919,
    ...(kind === 'pluck' && art && PLUCK_ARTS.has(art) ? { art } : {}),
  };
}

function drumSpec(pad: PadDef, P: Params, layer: number, rr: number, tonicHz: number): DrumSpec {
  const tune = num(P, `pad.${pad.id}.tune`, 0) + num(P, 'kit.tune', 0);
  const decay = num(P, `pad.${pad.id}.decay`, 1) * num(P, 'kit.decay', 1);
  const tone = P[`pad.${pad.id}.tone`];
  const usesTonic = pad.layers.some((l) => TONIC_MODELS.has(l.model));
  return {
    kind: 'drum',
    layers: pad.layers.map((l) => ({
      model: l.model,
      params: {
        ...l.params,
        ...(tune ? { tune: (l.params.tune ?? 0) + tune } : {}),
        ...(decay !== 1 ? { decay: (l.params.decay ?? 1) * decay } : {}),
        ...(typeof tone === 'number' ? { tone } : {}),
      },
      gain: l.gain ?? 1, delay: l.delay ?? 0,
    })),
    vel: LAYERS[layer], rr, tonic: usesTonic ? Math.round(tonicHz * 100) / 100 : 277.18,
  };
}

/** Every rendered sample a track needs, with as many round-robin variations as it has repeated notes. */
export function trackSpecs(t: Pick<Track, 'patch' | 'kind' | 'instrument' | 'regions' | 'patterns'>, tonicHz: number): RenderSpec[] {
  const patch = resolvePatch(t);
  const P = patch.params;
  const out: RenderSpec[] = [];
  const counts = new Map<string, { n: number; make: (rr: number) => RenderSpec; rr: number }>();
  const add = (k: string, rr: number, make: (rr: number) => RenderSpec) => {
    const c = counts.get(k);
    if (c) c.n++; else counts.set(k, { n: 1, make, rr });
  };
  const visible = (r: Track['regions'][number], at: number) => at >= 0 && at < r.length - 1e-6;
  if (RENDERED.has(patch.engine)) {
    const kind = patch.engine as RenderedEngine;
    const rp = renderParams(kind, P);
    // the notes as performed (guitar voicings move chord notes to other pitches); timing does not matter here
    for (const r of t.regions) for (const n of performNotes(t, withDefaultArt(t, r), () => 120)) {
      if (!visible(r, n.t)) continue;
      const midi = soundingPitch(P, n.p);
      const layer = layerOf(velCurve(articulate(kind, n, 1).v, str(P, 'velcurve', 'linear')));
      const art = kind === 'pluck' && n.a && PLUCK_ARTS.has(n.a) ? n.a : '';
      add(`${pitchGroup(kind, midi).root}|${layer}|${art}`, ROUND_ROBIN[kind], (rr) => noteSpec(kind, rp, midi, layer, rr, art));
    }
  } else if (patch.engine === 'drumkit') {
    const kit = getKit(str(P, 'kit', 'studio'));
    const hitPad = (pad: PadDef | null, v: number) => {
      if (!pad) return;
      const layer = layerOf(v);
      add(`${pad.id}|${layer}`, ROUND_ROBIN.drum, (rr) => drumSpec(pad, P, layer, rr, tonicHz));
    };
    for (const r of t.regions) {
      for (const h of r.hits ?? []) if (visible(r, h.t)) hitPad(padFor(kit, h.s), h.v);
      for (const n of r.notes ?? []) if (visible(r, n.t)) hitPad(padForNote(kit, n.p), articulate('drumkit', n, 1).v);
      // a drum-machine region (3.0, Phase 8) needs the pads and layers its pattern plays
      const pat = r.pattern ? t.patterns?.find((x) => x.id === r.pattern) : undefined;
      if (pat) for (const h of patternHits(pat, r.length, r.id)) hitPad(padFor(kit, h.s), h.v);
    }
  }
  for (const c of counts.values()) for (let rr = 0; rr < Math.min(c.rr, c.n); rr++) out.push(c.make(rr));
  return out;
}

/**
 * 3.0 (Phase 17): a finger on the play surface. Its note follows a pitch (cents) and a vibrato (0..1) of its own, on top
 * of the track's. The 1.4.0 voices follow neither.
 */
export interface Hand {
  bend?: AudioNode;
  mod?: AudioNode;
  /** semitones it has slid since its note began: a sound that plays one note at a time glides on from there */
  moved: number;
}

/** Seconds a note under a finger is started with; it ends when the finger lifts. */
const HELD = 600;

interface Active {
  start: number;
  /** note-off time */
  off: number;
  /** time the voice is silent */
  end: number;
  midi: number;
  pad?: string;
  choke?: string;
  /** nothing damps it when its note ends: bells, drums and one-shot samples ring out */
  rings?: boolean;
  /** the finger that plays it */
  hand?: Hand;
  stop: (at: number, fast?: boolean) => void;
  taps: [AudioNode, AudioNode][];
}

export interface HostEnv {
  ctx: BaseAudioContext;
  noise: AudioBuffer;
  /** where the host's output goes (the track's channel strip input) */
  dest: AudioNode;
  tonicHz: number;
  /** tempo at the start of the song, for tempo-synced delays and tremolos (120 when not given) */
  bpm?: number;
  /**
   * 3.0 (Phase 17): notes may have to end before the length they started with (live loops, the play surface). The 1.4.0
   * voices cannot be stopped once they play, so each then gets a gain of its own to close.
   */
  gate?: boolean;
}

type ModName = 'bend' | 'mod' | 'at' | 'expr' | 'cut' | 'res' | 'wt' | 'fm';

export class TrackHost {
  readonly patch: Patch;
  readonly engine: EngineId;
  private readonly env: HostEnv;
  private readonly P: Params;
  private readonly input: AudioNode;
  private readonly owned: AudioNode[] = [];
  private readonly mods: Partial<Record<ModName, ConstantSourceNode>> = {};
  private voices: Active[] = [];
  private rrCount = new Map<string, number>();
  private readonly kit: KitDef | null;
  private readonly rp: Record<string, number | string>;
  private readonly legacyVoice: string;
  /** missing samples requested while playing (the note fell back to a neighbour or stayed silent) */
  misses = 0;
  /** processing delay of the host's own nodes, compensated by starting voices earlier */
  private lead = 0;
  /** the finger that plays the note being started (press) */
  private hand: Hand | null = null;

  constructor(track: Pick<Track, 'patch' | 'kind' | 'instrument'>, env: HostEnv) {
    this.env = env;
    this.patch = resolvePatch(track);
    this.engine = this.patch.engine as EngineId;
    this.P = this.patch.params;
    this.legacyVoice = track.instrument;
    this.kit = this.engine === 'drumkit' ? getKit(str(this.P, 'kit', 'studio')) : null;
    this.rp = RENDERED.has(this.engine) ? renderParams(this.engine as RenderedEngine, this.P) : {};
    if (isLegacyEngine(this.engine)) {
      this.input = env.dest;
      return;
    }
    const { ctx } = env;
    const sum = ctx.createGain();
    sum.gain.value = num(this.P, 'volume', 1);
    let tail: AudioNode = sum;
    this.owned.push(sum);
    if (this.engine === 'drumkit') {
      // kit bus: glue compression and drive across all pads
      const comp = num(this.P, 'bus.comp', this.kit!.bus.comp);
      const drive = num(this.P, 'bus.drive', this.kit!.bus.drive);
      if (comp > 0.01) {
        // DynamicsCompressorNode looks 6 ms ahead (Chromium and Firefox), delaying the kit by that much;
        // hits are started that much earlier so drums stay in time with the other tracks
        this.lead = 0.006;
        const c = ctx.createDynamicsCompressor();
        c.threshold.value = -6 - comp * 22; c.ratio.value = 1.5 + comp * 4.5; c.attack.value = 0.008; c.release.value = 0.12; c.knee.value = 6;
        const makeup = ctx.createGain(); makeup.gain.value = Math.pow(10, (comp * 9) / 20);
        tail.connect(c); c.connect(makeup); tail = makeup;
        this.owned.push(c, makeup);
      }
      if (drive > 0.01) {
        const sh = ctx.createWaveShaper(); sh.curve = driveCurve(drive * 0.6); sh.oversample = '2x';
        const trim = ctx.createGain(); trim.gain.value = 1 / (1 + drive * 0.8);
        tail.connect(sh); sh.connect(trim); tail = trim;
        this.owned.push(sh, trim);
      }
    }
    const tone = this.P['host.tone'];
    if (typeof tone === 'number' && tone < 19000) {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.max(80, tone); lp.Q.value = 0.707;
      tail.connect(lp); tail = lp;
      this.owned.push(lp);
    }
    // the instrument's own effects (amp, cabinet, pedals, delay, reverb: fx/chain.ts); nothing is added when all are off
    const fx = buildFxChain(ctx, this.P, { bpm: env.bpm ?? 120 });
    if (fx) {
      tail.connect(fx.input); tail = fx.output;
      this.owned.push(...fx.nodes);
      this.fxSources = fx.sources;
      this.fxTail = fx.tail;
      this.lead += fx.latency;
    }
    // expression (CC 11) as a gain stage: base 1 plus the 'expr' modulation source (0 = no change)
    const expr = ctx.createGain();
    expr.gain.value = 1;
    tail.connect(expr);
    expr.connect(env.dest);
    this.owned.push(expr);
    this.input = sum;
    this.exprGain = expr;
  }

  private exprGain: GainNode | null = null;
  private fxSources: AudioScheduledSourceNode[] = [];
  /** seconds the effects ring on after the last voice (delay echoes, reverb) */
  fxTail = 0;

  /** A host-level modulation source (pitch bend in cents, mod wheel 0..1, aftertouch 0..1, expression offset, macros). */
  modParam(name: ModName): AudioParam | null {
    if (isLegacyEngine(this.engine)) return null;
    return this.mod(name).offset;
  }

  private mod(name: ModName): ConstantSourceNode {
    let s = this.mods[name];
    if (!s) {
      s = this.env.ctx.createConstantSource();
      s.offset.value = 0;
      s.start();
      if (name === 'expr' && this.exprGain) s.connect(this.exprGain.gain);
      this.mods[name] = s;
    }
    return s;
  }

  /** Per-voice view of the host: modulation sources are tapped lazily so they can be disconnected when the voice ends. */
  private scope(taps: [AudioNode, AudioNode][]): VoiceHost {
    const { ctx } = this.env;
    const hand = this.hand;
    const tap = (name: ModName): AudioNode => {
      const g = ctx.createGain();
      for (const s of [this.mod(name), name === 'bend' ? hand?.bend : name === 'mod' ? hand?.mod : undefined]) if (s) { s.connect(g); taps.push([s, g]); }
      return g;
    };
    const cache: Partial<Record<ModName, AudioNode>> = {};
    const get = (name: ModName) => (cache[name] ??= tap(name));
    const macros = {} as Record<string, AudioNode>;
    for (const k of ['cut', 'res', 'wt', 'fm'] as const) Object.defineProperty(macros, k, { get: () => get(k), enumerable: true });
    return {
      ctx, out: this.input, noise: this.env.noise,
      get bend() { return get('bend'); },
      get mod() { return get('mod'); },
      get at() { return get('at'); },
      macros,
    };
  }

  private nextRR(key: string, n: number): number {
    const c = (this.rrCount.get(key) ?? -1) + 1;
    this.rrCount.set(key, c);
    return c % n;
  }

  private add(v: Active): void {
    if (this.hand) v.hand = this.hand;
    this.voices.push(v);
  }

  /** Forget voices that have finished and disconnect their modulation taps. */
  private prune(): void {
    const now = this.env.ctx.currentTime;
    if (this.voices.length < 24 && !this.voices.some((v) => v.end < now)) return;
    const keep: Active[] = [];
    for (const v of this.voices) {
      if (v.end >= now) { keep.push(v); continue; }
      for (const [s, d] of v.taps) { try { s.disconnect(d); } catch { /* already gone */ } }
    }
    this.voices = keep;
  }

  private limitPolyphony(time: number, max: number): void {
    const sounding = this.voices.filter((v) => v.end > time && v.start <= time + 1e-4);
    if (sounding.length < max) return;
    sounding.sort((a, b) => a.start - b.start);
    for (let i = 0; i <= sounding.length - max; i++) { sounding[i].stop(time, true); sounding[i].end = Math.min(sounding[i].end, time + 0.06); }
  }

  /**
   * Play one note. `sec` is its length in seconds, `durBeats` in beats, `bpm` the tempo where it starts, `cents` how far
   * the project's tuning puts it from equal temperament (3.0, Phase 15). Samples, zones and pads are chosen by the
   * written note; only the pitch it sounds at moves. `sing` is what the guide voice sings (3.0, Phase 16): its notes
   * end and join by themselves, so the mono and polyphony rules are left out.
   */
  note(n: StudioNote, time: number, sec: number, durBeats: number, bpm: number, cents = 0, sing?: SingReq): void {
    const { ctx, noise } = this.env;
    switch (this.engine) {
      case 'tanpura':
        tanpuraPluck({ ctx, out: this.input, noise }, time, midiToHz(n.p + cents / 100), n.v);
        return;
      case 'classic':
      case 'classic-drums': {
        const inst = getInstrument(this.legacyVoice);
        const A = articulate(this.engine, n, sec);
        const curve = gamakaCurve({ t: n.t, d: durBeats, p: n.p, v: A.v, g: n.g } as NoteEv, A.sec, bpm);
        const out = this.env.gate ? this.gated(time, A.sec, n.p) : this.input;
        inst.play({ ctx, out, noise }, { t: time, dur: A.sec, freq: midiToHz(n.p + inst.octave + cents / 100), vel: A.v, curve });
        return;
      }
      case 'drumkit': {
        const pad = padForNote(this.kit!, n.p);
        if (pad) this.playPad(pad, time, articulate('drumkit', n, sec).v);
        return;
      }
    }
    this.prune();
    const P = this.P;
    const midi = soundingPitch(P, n.p);
    // a plucked-string patch's articulation for unmarked notes (compiled playback has applied it already; live keys,
    // MIDI input and previews come here directly)
    if (!n.a) { const d = defaultArt({ patch: this.patch }); if (d) n = { ...n, a: d }; }
    // generic articulations (accent, ghost, staccato); the ones an engine renders itself pass through as `art`
    const A = articulate(this.engine, n, sec);
    if (A.v !== n.v) n = { ...n, v: A.v };
    sec = A.sec;
    const curve = gamakaCurve({ t: n.t, d: durBeats, p: n.p, v: n.v, g: n.g } as NoteEv, sec, bpm);
    if (RENDERED.has(this.engine)) { this.playRendered(this.engine as RenderedEngine, n, midi, time, sec, curve, A.stacc, cents / 100); return; }
    if (this.engine === 'sampler') { this.playSampler(zonesAt(this.patch.zones ?? [], midi, Math.max(1, Math.round(n.v * 127))), midi + cents / 100, n, time, sec, curve, bpm); return; }
    const voiceFn = REALTIME[this.engine];
    if (!voiceFn) return;
    // mono instruments glide from the note still held; polyphonic ones steal the oldest voice past the limit
    const mono = num(P, 'mono', 0) > 0;
    let glideFrom: number | null = null;
    if (sing) { /* singEvents() has joined the notes already */ } else if (mono) {
      for (const v of this.voices) {
        if (v.off > time + 1e-4 && v.start < time) { glideFrom = v.midi + (v.hand?.moved ?? 0); v.stop(time, true); v.end = Math.min(v.end, time + 0.06); v.off = time; }
      }
    } else this.limitPolyphony(time, Math.max(1, num(P, 'poly', 16)));
    const taps: [AudioNode, AudioNode][] = [];
    const t0 = this.lead ? Math.max(this.env.ctx.currentTime, time - this.lead) : time;
    const tuned = midi + cents / 100;
    const voice = voiceFn(this.scope(taps), P, { time: t0, dur: sec, midi: tuned, vel: n.v, curve, art: n.a, glideFrom, bpm, ...(sing ? { sing } : {}) });
    this.add({ start: t0, off: t0 + sec, end: voice.end, midi: tuned, stop: (at, fast) => voice.stop(at, fast), taps });
  }

  /** 3.0 (Phase 17): a finger starts a note. It sounds until release(at, hand), or dies away by itself. */
  press(hand: Hand, n: StudioNote, time: number, bpm: number, cents: number): void {
    this.hand = hand;
    try { this.note(n, time, HELD, (HELD * bpm) / 60, bpm, cents); } finally { this.hand = null; }
  }

  /** A gain that one 1.4.0 voice plays through, so that it can be stopped. */
  private gated(time: number, sec: number, midi: number): AudioNode {
    this.prune();
    const g = this.env.ctx.createGain();
    g.connect(this.input);
    this.add({
      start: time, off: time + sec, end: time + sec + 4, midi, taps: [[g, this.input]],
      stop: (at, fast) => { g.gain.setValueAtTime(1, at); g.gain.setTargetAtTime(0, at, fast ? 0.006 : 0.05); },
    });
    return g;
  }

  /**
   * Play one of the sampler zones in `cands` (several: they take turns). A sample that is not decoded yet is loaded in
   * the background and the note stays silent, like a missing file.
   */
  private playSampler(cands: number[], midi: number, n: StudioNote, time: number, sec: number, curve: Float32Array | null, bpm: number, rings = num(this.P, 'oneshot', 0) > 0): void {
    if (!cands.length) return;
    const zones = this.patch.zones ?? [];
    const z = zones[cands.length > 1 ? cands[this.nextRR(`s|${cands.join(',')}`, cands.length)] : cands[0]];
    const buf = sampleBuffer(z.sample);
    if (!buf) { this.misses++; void loadSample(z.sample); return; }
    const P = this.P;
    if (z.choke) {
      for (const v of this.voices) if (v.choke === z.choke && v.end > time && v.start < time) { v.stop(time, true); v.end = Math.min(v.end, time + 0.06); }
    }
    const mono = num(P, 'mono', 0) > 0;
    let glideFrom: number | null = null;
    if (mono) {
      for (const v of this.voices) {
        if (v.off > time + 1e-4 && v.start < time) { glideFrom = v.midi + (v.hand?.moved ?? 0); v.stop(time, true); v.end = Math.min(v.end, time + 0.06); v.off = time; }
      }
    } else this.limitPolyphony(time, Math.max(1, num(P, 'poly', 32)));
    const taps: [AudioNode, AudioNode][] = [];
    const at = this.lead ? Math.max(this.env.ctx.currentTime, time - this.lead) : time;
    const voice = samplerVoice(this.scope(taps), P, { time: at, dur: sec, midi, vel: n.v, curve, art: n.a, glideFrom, bpm }, z, buf, samplePeak(z.sample));
    this.add({ start: at, off: at + sec, end: voice.end, midi, pad: z.pad, choke: z.choke, ...(rings ? { rings } : {}), stop: (t, fast) => voice.stop(t, fast), taps });
  }

  /** Find a rendered sample: the exact one, another round robin, a neighbouring pitch group, or another layer. */
  private findNote(kind: RenderedEngine, midi: number, layer: number, rr: number, art: string): { buf: AudioBuffer; shift: number } | null {
    const want = noteSpec(kind, this.rp, midi, layer, rr, art);
    const exact = samples.get(specKey(want));
    if (exact) return { buf: exact, shift: midi - want.midi };
    samples.request(want, true);
    this.misses++;
    const rrs = ROUND_ROBIN[kind];
    const layers = [layer, ...[0, 1, 2].filter((l) => l !== layer).sort((a, b) => Math.abs(a - layer) - Math.abs(b - layer))];
    for (const l of layers) {
      for (let k = 0; k < rrs; k++) {
        const s = noteSpec(kind, this.rp, midi, l, k, art);
        const b = samples.get(specKey(s));
        if (b) return { buf: b, shift: midi - s.midi };
      }
    }
    // a neighbouring pitch, replayed up or down (at most 4 semitones)
    for (let d = 1; d <= 4; d++) for (const m of [midi - d, midi + d]) {
      const s = noteSpec(kind, this.rp, m, layer, 0, art);
      const b = samples.get(specKey(s));
      if (b) return { buf: b, shift: midi - s.midi };
    }
    return null;
  }

  private playRendered(kind: RenderedEngine, n: StudioNote, midi: number, time: number, sec: number, curve: Float32Array | null, stacc = false, detune = 0): void {
    const P = this.P;
    const v = velCurve(n.v, str(P, 'velcurve', 'linear'));
    const layer = layerOf(v);
    const art = kind === 'pluck' && n.a && PLUCK_ARTS.has(n.a) ? n.a : '';
    const rr = this.nextRR(`${Math.round(midi)}|${layer}`, ROUND_ROBIN[kind]);
    const found = this.findNote(kind, midi, layer, rr, art);
    if (!found) return;
    // one string or hammer per key: re-striking a sounding note damps the previous one
    for (const v of this.voices) {
      if (v.midi === midi && v.end > time && v.start < time) { v.stop(time, kind === 'pluck'); v.end = Math.min(v.end, time + (kind === 'pluck' ? 0.06 : 0.25)); }
    }
    this.limitPolyphony(time, Math.max(1, num(P, 'poly', 48)));
    const set = num(P, 'release', RELEASE[kind]);
    // staccato: the damper (or the fretting hand) stops the note quickly, even on instruments that ring out
    const release = stacc ? Math.min(set < 0 ? 0.08 : set, 0.08) : set;
    const gain = layerGain(v, layer) * num(P, 'level', 1) * TRIM[kind];
    const at = this.lead ? Math.max(this.env.ctx.currentTime, time - this.lead) : time;
    // stereo spread by pitch, as heard from the player's seat: low notes left, high notes right
    const pan = num(P, 'spread', 0) * Math.max(-1, Math.min(1, (midi - 64) / 30));
    this.startSample(found.buf, at, { shift: found.shift + detune, curve, sec, gain, release, pan, midi });
  }

  private startSample(buf: AudioBuffer, time: number, o: { shift: number; curve: Float32Array | null; sec: number | null; gain: number; release: number; pan: number; midi: number; pad?: string; choke?: string }): void {
    const { ctx } = this.env;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // an equal-power panner leaves each side at -3 dB; the factor keeps panned pads as loud as centred ones
    const panned = !!o.pan && typeof ctx.createStereoPanner === 'function';
    const gain = o.gain * (panned ? Math.SQRT2 : 1);
    const g = ctx.createGain();
    g.gain.value = gain;
    if (o.curve && o.curve.length >= 2) {
      const c = new Float32Array(o.curve.length);
      for (let i = 0; i < c.length; i++) c[i] = o.curve[i] + o.shift * 100;
      followCurve(src.detune, c, time);
    } else if (o.shift) src.detune.value = o.shift * 100;
    const taps: [AudioNode, AudioNode][] = [];
    if (this.mods.bend || this.hand?.bend) { const s = this.scope(taps); s.bend.connect(src.detune); }
    src.connect(g);
    let out: AudioNode = g;
    if (panned) {
      const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan));
      g.connect(p); out = p;
    }
    out.connect(this.input);
    src.start(time);
    const natural = time + buf.duration / Math.pow(2, o.shift / 12) + 0.01;
    let end = natural;
    let off = natural;
    if (o.sec != null && o.release >= 0) {
      off = time + Math.max(0.01, o.sec);
      if (off < natural) {
        g.gain.setValueAtTime(gain, off);
        g.gain.setTargetAtTime(0, off, Math.max(0.005, o.release / 4));
        end = Math.min(natural, off + Math.max(0.02, o.release * 1.6) + 0.03);
        src.stop(end);
      }
    }
    const voice: Active = {
      start: time, off, end, midi: o.midi, pad: o.pad, choke: o.choke, taps, ...(o.sec == null || o.release < 0 ? { rings: true } : {}),
      stop: (at, fast) => {
        const rel = fast ? 0.006 : Math.max(0.006, (o.release > 0 ? o.release : 0.15) / 4);
        try {
          const gp = g.gain;
          if (typeof gp.cancelAndHoldAtTime === 'function') gp.cancelAndHoldAtTime(at);
          else { gp.cancelScheduledValues(at); gp.setValueAtTime(gain, at); }
          gp.setTargetAtTime(0, at, rel);
          src.stop(at + rel * 8 + 0.01);
        } catch { /* context closed */ }
      },
    };
    this.add(voice);
  }

  /** Play one drum hit. */
  hit(h: StudioHit, time: number): void {
    if (isLegacyEngine(this.engine)) {
      // 1.4.0 played hits with the classic strokes on any track; pads written on a 2.0 kit fall back to the nearest stroke
      const s = classicStroke(h.s);
      if (s) playStroke({ ctx: this.env.ctx, out: this.input, noise: this.env.noise, tonicHz: this.env.tonicHz }, s, time, h.v);
      return;
    }
    if (this.engine === 'sampler') {
      // a sampler kit: the zones mapped to the hit's pad (or the nearest stand-in), at their recorded pitch
      const zones = this.patch.zones ?? [];
      const pad = samplerPadFor(zones, h.s);
      if (!pad) return;
      const v127 = Math.max(1, Math.round(h.v * 127));
      const cands = zones.map((z, i) => (z.pad === pad && v127 >= z.vlo && v127 <= z.vhi ? i : -1)).filter((i) => i >= 0);
      const root = cands.length ? zones[cands[0]].root : 60;
      // a hit has no length: the sample plays to its end (or to its release when it loops)
      this.playSampler(cands, root, { t: 0, d: 4, p: root, v: h.v }, time, 30, null, 120, true);
      return;
    }
    if (!this.kit) return; // 2.0 melodic instruments have no drum pads
    const pad = padFor(this.kit, h.s);
    if (pad) this.playPad(pad, time, h.v);
  }

  private playPad(pad: PadDef, time: number, vel: number): void {
    this.prune();
    const P = this.P;
    const layer = layerOf(vel);
    const rr = this.nextRR(`${pad.id}|${layer}`, ROUND_ROBIN.drum);
    let buf: AudioBuffer | null = null;
    const exact = drumSpec(pad, P, layer, rr, this.env.tonicHz);
    buf = samples.get(specKey(exact));
    if (!buf) {
      samples.request(exact, true);
      this.misses++;
      outer: for (const l of [layer, 1, 2, 0]) for (let k = 0; k < ROUND_ROBIN.drum; k++) {
        buf = samples.get(specKey(drumSpec(pad, P, l, k, this.env.tonicHz)));
        if (buf) break outer;
      }
    }
    if (!buf) return;
    // choke groups (open/closed hi-hat): a new hit cuts the others off
    if (pad.choke) {
      for (const v of this.voices) if (v.choke === pad.choke && v.end > time && v.start < time) { v.stop(time, true); v.end = Math.min(v.end, time + 0.06); }
    }
    // at most 6 overlapping hits per pad (rolls)
    const same = this.voices.filter((v) => v.pad === pad.id && v.end > time);
    if (same.length >= 6) { same.sort((a, b) => a.start - b.start); same[0].stop(time, true); same[0].end = time + 0.06; }
    const gain = layerGain(vel, layer) * (pad.level ?? 1) * num(P, `pad.${pad.id}.level`, 1);
    const pan = num(P, `pad.${pad.id}.pan`, pad.pan ?? 0);
    const at = this.lead ? Math.max(this.env.ctx.currentTime, time - this.lead) : time;
    this.startSample(buf, at, { shift: 0, curve: null, sec: null, gain, release: -1, pan, midi: pad.note, pad: pad.id, choke: pad.choke });
  }

  /**
   * 3.0 (Phase 17): every note that began before `at` (seconds) and is still held ends there with its own release, as at
   * its note-off. What rings out by itself (bells, drums, one-shot samples) goes on. With `hand` only the notes of that
   * finger. Comes back: when they are silent.
   */
  release(at: number, hand?: Hand): number {
    const t = at - this.lead;
    let silent = at;
    for (const v of this.voices) {
      if (hand && v.hand !== hand) continue;
      if (!v.rings && v.start < t - 1e-4 && v.off > t) {
        const tail = Math.max(0.1, v.end - v.off);
        v.stop(t, false);
        v.off = t;
        v.end = Math.min(v.end, t + tail);
      }
      silent = Math.max(silent, v.end);
    }
    return silent;
  }

  /** Stop everything (transport stop, panic). */
  stopAll(at: number): void {
    for (const v of this.voices) v.stop(at, true);
  }

  /** Replaced by a new host (patch edited while playing): sounding notes ring out, then the nodes are released. */
  retire(): void {
    if (isLegacyEngine(this.engine)) return;
    const tail = Math.max(0, ...this.voices.map((v) => v.end)) - this.env.ctx.currentTime + this.fxTail;
    setTimeout(() => this.dispose(), Math.min(25, Math.max(0.2, tail + 0.2)) * 1000);
  }

  dispose(): void {
    const now = this.env.ctx.currentTime;
    this.stopAll(now);
    for (const s of [...Object.values(this.mods), ...this.fxSources]) { try { s.stop(now + 0.1); } catch { /* stopped */ } }
    for (const n of this.owned) { try { n.disconnect(); } catch { /* gone */ } }
    this.voices = [];
  }
}
