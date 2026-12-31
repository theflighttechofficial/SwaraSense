// SwaraSense Studio project model. Plain JSON, versioned, so projects can be saved, migrated and reopened.
// Times are in beats (quarter notes), pitches are absolute MIDI note numbers (written pitch).
// Schema 2 (SwaraSense 2.0) adds instrument patches, insert effects, buses and sends, automation of any parameter,
// tempo and meter maps, MIDI controller data, drum patterns, audio takes and track freezing.
// Every schema 2 field is optional or has a default, so schema 1 (1.4.0) projects load unchanged.
// Schema 3 (2.0.0-preview.2) adds sampler instruments: key and velocity zones of the user's own samples (Patch.zones).
// Files are written with the lowest schema that keeps everything in them (see schemaFor), so a project that does not
// use a sampler is still schema 2 and opens in 2.0.0-preview.1; one that does is refused there with a clear message
// instead of losing its zones.
// SwaraSense 3.0 keeps the composers' MusicalContext in the schema 2 slot compose.context, so it needs no new schema:
// older builds pass the block through untouched and still play the stored notes. Track players (Track.player)
// work the same way.
import type { AudioFlex } from './audio/warp';
import type { Gamaka } from '../generate/types';
import { parseTuning, type Tuning } from '../theory/tuning';
import { meterOf, tempoOf, type MeterPoint, type TempoPoint } from './tempo';

export const SCHEMA = 3;

export type TrackKind = 'instrument' | 'drums' | 'audio';
export type ParamValue = number | string;

export interface StudioNote {
  /** start, beats from the region start */
  t: number;
  d: number;
  /** absolute MIDI pitch (written; the instrument's octave offset is added at playback) */
  p: number;
  /** velocity 0..1 */
  v: number;
  /** gamaka; `ref` is an absolute MIDI pitch */
  g?: Gamaka;
  /** articulation: mute, stacc, accent, slide, harm, pizz, trem, ghost */
  a?: string;
  /**
   * 3.0 (Phase 8): chance 0..1 that the note plays (1 when absent). The draw is seeded by the note itself, so a
   * render or a replay always makes the same choice. Older builds ignore the field and always play the note.
   */
  pr?: number;
  /**
   * 3.0 (Phase 13): the lyric syllable sung on the note, as typed (any script); it ends with "-" when its word goes on
   * to the next syllable, and "_" holds the syllable before it (a melisma). Older builds keep the field and ignore it.
   */
  ly?: string;
}

export interface StudioHit { t: number; s: string; v: number }

export interface AudioClipRef {
  /** IndexedDB key of the audio blob */
  clipId: string;
  /** seconds into the clip where the region starts */
  offset: number;
  /** clip length in seconds (for drawing / limits) */
  duration: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
  /** downsampled peaks for the waveform */
  peaks?: number[];
  /** non-destructive processing: the untouched source clip and what was applied to make `clipId` */
  src?: { clipId: string; ratio: number; semis: number; reversed?: boolean };
  /**
   * Auto-tune settings that produced `clipId` from `src.clipId` (2.0.0-preview.4). Older versions ignore this
   * field and play the tuned clip as recorded audio; nothing is lost.
   */
  tune?: { scale: 'raga' | 'chromatic'; speed: number; amount: number; humanize: number; ragaId: string; tonicMidi: number; /** 3.0 (Phase 15): the project's tuning when it was tuned */ tuning?: Tuning };
  /**
   * 3.0 (Phase 9): tempo follow, warp markers and pitch shift (src/studio/audio/warp.ts), and Flex-Pitch note edits.
   * They are applied to `src.clipId` and baked into `clipId`, so older builds play the processed clip as it is.
   */
  flex?: AudioFlex;
  /** key of the processing `clipId` was baked with (recipeKey); a different key means it needs baking again */
  baked?: string;
  /** shape of the fades: linear (default), equal power, exponential or S-curve */
  fadeShape?: FadeShape;
}

export type FadeShape = 'linear' | 'equal' | 'exp' | 's';

/** Continuous MIDI controller lanes stored in a region: pitch bend -1..1, mod wheel, expression, sustain pedal, aftertouch 0..1 */
export type CcLane = 'pb' | 'mod' | 'expr' | 'sus' | 'at';
export const CC_LANES: CcLane[] = ['pb', 'mod', 'expr', 'sus', 'at'];

export interface DrumStep {
  v: number;
  /** probability 0..1 (1 when absent) */
  p?: number;
  /** flam: grace hit this many beats early */
  f?: number;
  /** roll / ratchet: number of hits inside the step */
  r?: number;
}

export interface DrumLane {
  pad: string;
  steps: (DrumStep | null)[];
  /** 3.0 (Phase 8): lane length in steps (polymetric lanes; all lanes start again at each sama), default steps.length */
  len?: number;
  /** steps per beat of this lane, default the pattern's `div` */
  div?: number;
  /** swing of this lane, default the pattern's */
  swing?: number;
  mute?: boolean;
}

export interface DrumPattern {
  id: string;
  name: string;
  /** steps per pattern */
  steps: number;
  /** steps per beat (4 = 16ths, 3 = 8th triplets, 6 = 16th triplets) */
  div: number;
  /** 0..0.75 swing on every second step */
  swing: number;
  lanes: DrumLane[];
}

export interface Region {
  id: string;
  name: string;
  start: number;
  length: number;
  notes?: StudioNote[];
  hits?: StudioHit[];
  audio?: AudioClipRef;
  cc?: Partial<Record<CcLane, AutoPoint[]>>;
  /** drum-machine region: plays this pattern (id in track.patterns) repeatedly over its length */
  pattern?: string;
  /** recorded alternatives; `audio` is the active take (or, with `comp`, the comped result baked from them) */
  takes?: AudioClipRef[];
  /** 3.0 (Phase 9): which take plays where, in region seconds; baked into `audio` (src/studio/recording.ts) */
  comp?: { take: number; from: number; to: number }[];
}

export interface AutoPoint { t: number; v: number }

export interface TrackMix {
  volume: number; // linear 0..1.5
  pan: number; // -1..1
  mute: boolean;
  solo: boolean;
  eq: { low: number; mid: number; high: number }; // dB -15..15
  comp: { on: boolean; threshold: number; ratio: number };
  drive: number; // 0..1 saturation
  reverb: number; // send 0..1 to the Room return
  delay: number; // send 0..1 to the Echo return
}

/**
 * One sample of a sampler instrument, mapped onto a key range and a velocity range. Zones that cover the same key and
 * velocity take turns (round robin). Times are seconds into the sample; the original file is never modified.
 */
export interface SampleZone {
  /** sample id in the sample library (derived from the SHA-256 of the original file) */
  sample: string;
  /** file name: shown to the user, and used to find the sample again when it is missing */
  name: string;
  /** MIDI note at which the sample plays at its recorded pitch */
  root: number;
  /** key range, MIDI notes, inclusive */
  lo: number;
  hi: number;
  /** velocity range 1..127, inclusive */
  vlo: number;
  vhi: number;
  /** fine tuning, cents */
  tune?: number;
  /** gain, dB */
  gain?: number;
  pan?: number;
  /** playable part of the sample (end absent or 0: to the end of the file) */
  start?: number;
  end?: number;
  /** sustain loop between loopStart and loopEnd while the note is held */
  loop?: boolean;
  loopStart?: number;
  loopEnd?: number;
  /** false: the sample plays at its recorded pitch whatever the key (drums, effects); absent means true */
  track?: boolean;
  /** raise the sample to full scale from its measured peak */
  normalize?: boolean;
  /** sum a stereo sample to mono */
  mono?: boolean;
  /** zones in the same choke group cut each other off */
  choke?: string;
  /** the drum pad this zone answers to on drum tracks (a stroke name such as kick, snare, hat) */
  pad?: string;
}

/** An instrument: a sound engine and its parameters (flat keys such as "filter.cutoff"). */
export interface Patch {
  /** preset this patch came from (factory id or user preset id) */
  id: string;
  engine: string;
  name: string;
  params: Record<string, ParamValue>;
  /** sampler instruments: the mapped samples */
  zones?: SampleZone[];
}

export interface FxSlot { id: string; type: string; on: boolean; params: Record<string, ParamValue> }

export interface Send { bus: string; level: number; pre?: boolean }

export interface Bus {
  id: string;
  name: string;
  /**
   * aux: fed by sends; group: tracks route their output into it (a track stack); vca (3.0, Phase 10): no audio, its
   * fader scales the faders of the tracks that name it in `Track.vca` (older builds read it as an empty aux bus)
   */
  kind: 'aux' | 'group' | 'vca';
  color: string;
  volume: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  inserts: FxSlot[];
  /** 'master' or another bus id */
  output: string;
  automation: Record<string, AutoPoint[]>;
  collapsed?: boolean;
}

export type Automation = Record<string, AutoPoint[]> & { volume: AutoPoint[]; pan: AutoPoint[] };

export interface Track {
  id: string;
  name: string;
  kind: TrackKind;
  color: string;
  /** voice id from engine/voices, 'tanpura' for the drone, or a kit label for drum tracks (1.4.0 instruments) */
  instrument: string;
  regions: Region[];
  mix: TrackMix;
  /** keys: volume, pan, send:<bus>, eq.low|mid|high, drive, comp.threshold, width, pitch, mod, expr, inst:<param>, fx:<slot>:<param> */
  automation: Automation;
  armed?: boolean;
  /** original generator role (lead, bass…), used for per-track regeneration */
  role?: string;
  /** 2.0 instrument; absent = the 1.4.0 voice named by `instrument` */
  patch?: Patch;
  inserts?: FxSlot[];
  sends?: Send[];
  /** 'master' (default) or a group/aux bus id */
  output?: string;
  /** 3.0 (Phase 10): the VCA bus whose fader scales this track's fader */
  vca?: string;
  /** stereo width 0..2 (1 = unchanged) and mono switch */
  width?: number;
  mono?: boolean;
  /** drum machine pattern bank */
  patterns?: DrumPattern[];
  /** audio input for recording */
  input?: { deviceId?: string; channel?: 'stereo' | 'left' | 'right' };
  /** composer intelligence used for this track (basic | advanced | professional | experimental) */
  level?: string;
  /**
   * 3.0 player (src/compose/part.ts PlayerSettings): composer, style, complexity, intensity, follow, seed, version,
   * level, locked. Raw data, read with parsePlayer(); older builds keep it untouched (migrateProject copies unknown
   * track fields), and the notes it wrote are stored in the regions as usual, so no new schema is needed.
   */
  player?: unknown;
  /**
   * 3.0 (Phase 11): a frozen track plays a rendered file of its instrument and inserts (before the fader) instead of
   * running them live. `key` is a hash of everything that went into it (src/studio/freeze.ts): when the track changes
   * the key no longer matches and the track plays live again until it is refrozen. `at` and `dur` (seconds) place the
   * stored audio, which is trimmed of leading and trailing silence. Older builds ignore the field and play live.
   */
  freeze?: { clipId: string; key: string; at: number; dur: number };
  /**
   * 3.0 (Phase 16): this track is a guide vocal that sings the tune of the track with this id (guideVocal.ts). Its notes
   * are stored here like any others; older builds ignore the field and play them.
   */
  guideOf?: string;
}

/** Is a track a guide vocal of a tune that is still in the project? (On its own it is an ordinary track.) */
export const isGuide = (p: Pick<Project, 'tracks'>, t: Track): boolean => !!t.guideOf && t.guideOf !== t.id && p.tracks.some((x) => x.id === t.guideOf);

export interface Marker { t: number; name: string; color: string }

export interface MasterMix {
  volume: number;
  eq: { low: number; mid: number; high: number };
  comp: { on: boolean; threshold: number; ratio: number };
  limiter: { on: boolean; ceiling: number }; // dBFS
  inserts?: FxSlot[];
  automation?: Record<string, AutoPoint[]>;
  /**
   * 3.0 (Phase 11): mastering assistant settings (src/studio/master/dsp.ts AssistantSettings), after the master chain.
   * Raw data read with parseAssistant(); older builds pass it through and play without it.
   */
  assistant?: unknown;
}

/** What the composer used, so single parts can be regenerated in the same musical context. */
export interface ComposeMeta {
  engine: 'classic' | 'composer';
  profile: string;
  seed: number;
  level: string;
  /**
   * Composer context serialised by src/compose: a MusicalContext (src/compose/context.ts). Kept as raw data here and
   * not validated on load, so a context written by a newer build survives a save; read it with parseContext().
   */
  context?: unknown;
}

export interface Project {
  schema: number;
  id: string;
  name: string;
  bpm: number;
  timeSig: { num: number; den: number };
  /** tempo changes after beat 0 (bpm is the starting tempo) */
  tempoMap?: TempoPoint[];
  /** meter changes after bar 0 (timeSig is the starting meter) */
  meterMap?: MeterPoint[];
  /** MIDI note of Sa (the tonic) */
  tonicMidi: number;
  ragaId: string;
  /**
   * 3.0 (Phase 15): how the swaras are tuned (src/theory/tuning.ts). Absent: the scale's own cents when it has them
   * (maqamat, gamelan), else equal temperament. Older builds ignore it and play equal temperament.
   */
  tuning?: Tuning;
  tala: string;
  /** song end in beats (the timeline can extend past it) */
  lengthBeats: number;
  loop: { on: boolean; start: number; end: number };
  markers: Marker[];
  tracks: Track[];
  buses?: Bus[];
  master: MasterMix;
  reverbSize: number;
  delay: { beats: number; feedback: number };
  metronome: { on: boolean; countIn: boolean };
  createdAt: number;
  updatedAt: number;
  /** generator settings the project was made from (for per-track regeneration) */
  source?: { style: string; seed: number; params?: Record<string, unknown> };
  compose?: ComposeMeta;
}

export const TRACK_COLORS = ['#e8590c', '#d6336c', '#7048e8', '#1c7ed6', '#0ca678', '#f59f00', '#c2255c', '#3b5bdb', '#2f9e44', '#e64980', '#5f3dc4', '#1098ad'];

let counter = 0;
export function uid(prefix = 'id'): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function defaultMix(over: Partial<TrackMix> = {}): TrackMix {
  return {
    volume: 0.8, pan: 0, mute: false, solo: false,
    eq: { low: 0, mid: 0, high: 0 }, comp: { on: false, threshold: -18, ratio: 3 },
    drive: 0, reverb: 0.2, delay: 0, ...over,
  };
}

export function newTrack(kind: TrackKind, name: string, index: number, instrument?: string): Track {
  return {
    id: uid('trk'), name, kind,
    color: TRACK_COLORS[index % TRACK_COLORS.length],
    instrument: instrument ?? (kind === 'drums' ? 'drums' : kind === 'audio' ? 'audio' : 'epiano'),
    regions: [], mix: defaultMix(kind === 'drums' ? { reverb: 0.1 } : kind === 'audio' ? { reverb: 0.15 } : {}),
    automation: { volume: [], pan: [] },
  };
}

export function newBus(kind: Bus['kind'], name: string, index: number): Bus {
  return {
    id: uid('bus'), name, kind, color: TRACK_COLORS[(index + 5) % TRACK_COLORS.length],
    volume: kind === 'aux' ? 0.8 : 1, pan: 0, mute: false, solo: false, inserts: [], output: 'master', automation: {},
  };
}

export function blankProject(name = 'Untitled project'): Project {
  const now = Date.now();
  return {
    schema: SCHEMA, id: uid('prj'), name, bpm: 100, timeSig: { num: 4, den: 4 }, tonicMidi: 61, ragaId: 'kalyani', tala: 'keherwa',
    lengthBeats: 64, loop: { on: false, start: 0, end: 16 }, markers: [],
    tracks: [newTrack('instrument', 'Melody', 0, 'flute'), newTrack('instrument', 'Keys', 1, 'epiano'), newTrack('drums', 'Drums', 2)],
    master: { volume: 0.9, eq: { low: 0, mid: 0, high: 0 }, comp: { on: true, threshold: -14, ratio: 2.5 }, limiter: { on: true, ceiling: -1 } },
    reverbSize: 2, delay: { beats: 0.75, feedback: 0.3 }, metronome: { on: false, countIn: true },
    createdAt: now, updatedAt: now,
  };
}

/** Last beat that holds any content (regions), at least one bar. */
export function contentEnd(p: Project): number {
  let end = p.timeSig.num;
  for (const t of p.tracks) for (const r of t.regions) end = Math.max(end, r.start + r.length);
  return end;
}

/** Beats in a bar of the starting meter (used for snapping and default region sizes). */
export function beatsPerBar(p: Project): number {
  return p.timeSig.num * (4 / p.timeSig.den);
}

export function formatBarsBeats(p: Project, beat: number): string {
  return meterOf(p).format(beat);
}

export function beatsToSeconds(p: Project, beats: number): number {
  return tempoOf(p).secAt(beats);
}

/** Seconds between two beats (negative when `to` is earlier), following tempo changes. */
export function secondsBetween(p: Project, from: number, to: number): number {
  const T = tempoOf(p);
  return T.secAt(to) - T.secAt(from);
}

/** Beats covered by `sec` seconds starting at beat `from` (negative `sec` looks backwards). */
export function beatsFor(p: Project, from: number, sec: number): number {
  const T = tempoOf(p);
  return T.beatAt(T.secAt(from) + sec) - from;
}

// ------------------------------------------------------------------------------------------------ migration

const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

function points(x: unknown): AutoPoint[] {
  return Array.isArray(x) ? x.filter((p) => isObj(p) && Number.isFinite(p.t) && Number.isFinite(p.v)).map((p) => ({ t: p.t as number, v: p.v as number })) : [];
}

function automationMap(x: unknown): Record<string, AutoPoint[]> {
  const out: Record<string, AutoPoint[]> = {};
  if (isObj(x)) for (const [k, v] of Object.entries(x)) if (Array.isArray(v)) out[k] = points(v);
  return out;
}

function params(x: unknown): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  if (isObj(x)) for (const [k, v] of Object.entries(x)) if ((typeof v === 'number' && Number.isFinite(v)) || typeof v === 'string') out[k] = v;
  return out;
}

function slots(x: unknown): FxSlot[] | undefined {
  if (!Array.isArray(x)) return undefined;
  return x.filter((s) => isObj(s) && typeof s.type === 'string').map((s) => ({ id: String(s.id ?? uid('fx')), type: String(s.type), on: s.on !== false, params: params(s.params) }));
}

const key = (x: unknown, d: number) => Math.max(0, Math.min(127, Math.round(num(x, d))));
const vel = (x: unknown, d: number) => Math.max(1, Math.min(127, Math.round(num(x, d))));
const clampN = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : undefined);

/** Validate sampler zones: zones without a sample are dropped, ranges are clamped and ordered, unknown fields are dropped. */
export function zonesOf(x: unknown): SampleZone[] | undefined {
  if (!Array.isArray(x)) return undefined;
  const out: SampleZone[] = [];
  for (const z of x) {
    if (!isObj(z) || typeof z.sample !== 'string' || !z.sample) continue;
    const root = key(z.root, 60);
    let lo = key(z.lo, root), hi = key(z.hi, root);
    if (lo > hi) [lo, hi] = [hi, lo];
    let vlo = vel(z.vlo, 1), vhi = vel(z.vhi, 127);
    if (vlo > vhi) [vlo, vhi] = [vhi, vlo];
    const zone: SampleZone = { sample: z.sample, name: String(z.name ?? 'Sample'), root, lo, hi, vlo, vhi };
    const nums: [keyof SampleZone, number, number][] = [['tune', -1200, 1200], ['gain', -60, 24], ['pan', -1, 1], ['start', 0, 3600], ['end', 0, 3600], ['loopStart', 0, 3600], ['loopEnd', 0, 3600]];
    for (const [k, a, b] of nums) { const v = clampN(z[k], a, b); if (v !== undefined && v !== 0) (zone as unknown as Record<string, number>)[k] = v; }
    if (z.loop === true) zone.loop = true;
    if (z.track === false) zone.track = false;
    if (z.normalize === true) zone.normalize = true;
    if (z.mono === true) zone.mono = true;
    if (typeof z.choke === 'string' && z.choke) zone.choke = z.choke;
    if (typeof z.pad === 'string' && z.pad) zone.pad = z.pad;
    out.push(zone);
  }
  return out;
}

function patchOf(x: unknown): Patch | undefined {
  if (!isObj(x) || typeof x.engine !== 'string') return undefined;
  const out: Patch = { id: String(x.id ?? x.engine), engine: x.engine, name: String(x.name ?? x.engine), params: params(x.params) };
  const zones = zonesOf(x.zones);
  if (zones) out.zones = zones;
  return out;
}

function patterns(x: unknown): DrumPattern[] | undefined {
  if (!Array.isArray(x)) return undefined;
  return x.filter(isObj).map((pt) => ({
    id: String(pt.id ?? uid('pat')), name: String(pt.name ?? 'Pattern'),
    steps: Math.max(1, Math.min(128, Math.round(num(pt.steps, 16)))), div: Math.max(1, Math.min(8, Math.round(num(pt.div, 4)))),
    swing: Math.max(0, Math.min(0.75, num(pt.swing, 0))),
    lanes: Array.isArray(pt.lanes) ? pt.lanes.filter(isObj).map((l) => ({
      pad: String(l.pad ?? 'kick'),
      ...(Number.isFinite(l.len) ? { len: Math.max(1, Math.min(128, Math.round(l.len as number))) } : {}),
      ...(Number.isFinite(l.div) ? { div: Math.max(1, Math.min(8, Math.round(l.div as number))) } : {}),
      ...(Number.isFinite(l.swing) ? { swing: Math.max(0, Math.min(0.75, l.swing as number)) } : {}),
      ...(l.mute === true ? { mute: true } : {}),
      steps: Array.isArray(l.steps) ? l.steps.map((s) => (isObj(s) && Number.isFinite(s.v) ? {
        v: s.v as number, ...(Number.isFinite(s.p) ? { p: s.p as number } : {}), ...(Number.isFinite(s.f) ? { f: s.f as number } : {}), ...(Number.isFinite(s.r) ? { r: s.r as number } : {}),
      } : null)) : [],
    })) : [],
  }));
}

function clipRef(x: unknown): AudioClipRef | undefined {
  if (!isObj(x) || typeof x.clipId !== 'string') return undefined;
  const r = x as unknown as AudioClipRef;
  return {
    ...r,
    offset: num(r.offset, 0), duration: num(r.duration, 0), gain: num(r.gain, 1), fadeIn: num(r.fadeIn, 0), fadeOut: num(r.fadeOut, 0),
  };
}

function busOf(x: unknown, i: number): Bus | null {
  if (!isObj(x)) return null;
  const b = newBus(x.kind === 'group' || x.kind === 'vca' ? x.kind : 'aux', String(x.name ?? `Bus ${i + 1}`), i);
  return {
    ...b, id: String(x.id ?? b.id), color: typeof x.color === 'string' ? x.color : b.color,
    volume: num(x.volume, b.volume), pan: num(x.pan, 0), mute: !!x.mute, solo: !!x.solo,
    inserts: slots(x.inserts) ?? [], output: typeof x.output === 'string' ? x.output : 'master',
    automation: automationMap(x.automation), ...(x.collapsed ? { collapsed: true } : {}),
  };
}

/** Validate and upgrade a parsed project file. Throws on files that are not Studio projects. */
export function migrateProject(raw: unknown): Project {
  if (!raw || typeof raw !== 'object') throw new Error('Not a SwaraSense Studio project.');
  const r = raw as Partial<Project> & { app?: string; project?: unknown };
  // file wrapper { app, kind: 'studio', project }
  if (r.app === 'SwaraSense' && r.project) return migrateProject(r.project);
  if (!Array.isArray(r.tracks)) throw new Error('Not a SwaraSense Studio project (no tracks).');
  const schema = num(r.schema, 1);
  if (schema > SCHEMA) throw new Error(`This project was saved by a newer SwaraSense (schema ${schema}).`);
  const base = blankProject(String(r.name ?? 'Untitled project'));
  const tracks: Track[] = r.tracks.map((t: Partial<Track>, i: number) => {
    const kind: TrackKind = t.kind === 'drums' || t.kind === 'audio' ? t.kind : 'instrument';
    const nt = newTrack(kind, String(t.name ?? `Track ${i + 1}`), i, t.instrument);
    const auto = automationMap(t.automation);
    const out: Track = {
      ...nt, ...t, kind,
      id: String(t.id ?? nt.id),
      mix: { ...nt.mix, ...(t.mix ?? {}), eq: { ...nt.mix.eq, ...(t.mix?.eq ?? {}) }, comp: { ...nt.mix.comp, ...(t.mix?.comp ?? {}) } },
      automation: { ...auto, volume: auto.volume ?? [], pan: auto.pan ?? [] },
      regions: (t.regions ?? []).map((g: Partial<Region>) => {
        const audio = clipRef(g.audio);
        const takes = Array.isArray(g.takes) ? g.takes.map(clipRef).filter((x): x is AudioClipRef => !!x) : undefined;
        const cc: Partial<Record<CcLane, AutoPoint[]>> = {};
        if (isObj(g.cc)) for (const k of CC_LANES) if (Array.isArray((g.cc as Record<string, unknown>)[k])) cc[k] = points((g.cc as Record<string, unknown>)[k]);
        return {
          id: String(g.id ?? uid('rgn')), name: String(g.name ?? ''), start: num(g.start, 0), length: Math.max(0.0625, num(g.length, 4)),
          ...(g.notes ? { notes: g.notes.filter((n) => Number.isFinite(n.t) && Number.isFinite(n.p) && n.d > 0) } : {}),
          ...(g.hits ? { hits: g.hits.filter((h) => Number.isFinite(h.t) && typeof h.s === 'string') } : {}),
          ...(audio ? { audio } : {}),
          ...(Object.keys(cc).length ? { cc } : {}),
          ...(typeof g.pattern === 'string' ? { pattern: g.pattern } : {}),
          ...(takes && takes.length ? { takes } : {}),
          ...(Array.isArray(g.comp) && takes && takes.length ? { comp: g.comp.filter((c) => isObj(c) && Number.isInteger(c.take) && c.take >= 0 && c.take < takes.length && Number.isFinite(c.from) && Number.isFinite(c.to) && c.to > c.from).map((c) => ({ take: c.take, from: c.from, to: c.to })) } : {}),
        };
      }),
    };
    const patch = patchOf(t.patch);
    if (patch) out.patch = patch; else delete out.patch;
    const ins = slots(t.inserts);
    if (ins) out.inserts = ins; else delete out.inserts;
    if (Array.isArray(t.sends)) out.sends = t.sends.filter((s) => isObj(s) && typeof s.bus === 'string').map((s) => ({ bus: s.bus, level: num(s.level, 0), ...(s.pre ? { pre: true } : {}) }));
    const pats = patterns(t.patterns);
    if (pats) out.patterns = pats; else delete out.patterns;
    if (typeof t.vca !== 'string') delete out.vca;
    if (typeof t.output !== 'string') delete out.output;
    const fz = t.freeze as Track['freeze'] | undefined;
    if (isObj(fz) && typeof fz.clipId === 'string' && typeof fz.key === 'string') out.freeze = { clipId: fz.clipId, key: fz.key, at: num(fz.at, 0), dur: Math.max(0, num(fz.dur, 0)) };
    else delete out.freeze;
    return out;
  });
  const buses = Array.isArray(r.buses) ? r.buses.map(busOf).filter((b): b is Bus => !!b) : undefined;
  const tempoMap = Array.isArray(r.tempoMap) ? r.tempoMap.filter((c) => isObj(c) && Number.isFinite(c.beat) && Number.isFinite(c.bpm)).map((c) => ({ beat: c.beat, bpm: c.bpm, ...(c.ramp ? { ramp: true } : {}) })) : undefined;
  const meterMap = Array.isArray(r.meterMap) ? r.meterMap.filter((c) => isObj(c) && Number.isFinite(c.bar) && Number.isFinite(c.num) && Number.isFinite(c.den)).map((c) => ({ bar: c.bar, num: c.num, den: c.den })) : undefined;
  const master = { ...base.master, ...(r.master ?? {}), eq: { ...base.master.eq, ...(r.master?.eq ?? {}) }, comp: { ...base.master.comp, ...(r.master?.comp ?? {}) }, limiter: { ...base.master.limiter, ...(r.master?.limiter ?? {}) } };
  const mins = slots(r.master?.inserts);
  if (mins) master.inserts = mins; else delete master.inserts;
  if (r.master?.automation) master.automation = automationMap(r.master.automation);
  const out: Project = {
    ...base, ...r, schema: SCHEMA, tracks,
    id: String(r.id ?? base.id),
    bpm: Math.max(30, Math.min(300, num(r.bpm, base.bpm))),
    timeSig: { num: num(r.timeSig?.num, 4), den: num(r.timeSig?.den, 4) },
    loop: { ...base.loop, ...(r.loop ?? {}) },
    master,
    delay: { ...base.delay, ...(r.delay ?? {}) },
    metronome: { ...base.metronome, ...(r.metronome ?? {}) },
    markers: Array.isArray(r.markers) ? r.markers : [],
  };
  const tuning = parseTuning(r.tuning);
  if (tuning) out.tuning = tuning; else delete out.tuning;
  if (buses) out.buses = buses; else delete out.buses;
  if (tempoMap) out.tempoMap = tempoMap; else delete out.tempoMap;
  if (meterMap) out.meterMap = meterMap; else delete out.meterMap;
  return out;
}

/** The lowest schema that keeps everything in a project: 3 when it uses sampler zones, otherwise 2. */
export function schemaFor(p: Project): number {
  return p.tracks.some((t) => t.patch?.zones) ? 3 : 2;
}

/** A project as written to disk or local storage, stamped with the lowest schema that keeps it intact. */
export function projectForFile(p: Project): Project {
  return { ...p, schema: schemaFor(p) };
}

/** Wrapper written to .swarastudio.json files. */
export function projectFile(p: Project, extra: Record<string, unknown> = {}): string {
  const q = projectForFile(p);
  return JSON.stringify({ app: 'SwaraSense', kind: 'studio', schema: q.schema, savedAt: new Date().toISOString(), project: q, ...extra });
}

/** Track output target, defaulting to the master bus; unknown bus ids fall back to master. */
export function outputOf(p: Project, t: { output?: string }): string {
  const o = t.output;
  return o && o !== 'master' && (p.buses ?? []).some((b) => b.id === o) ? o : 'master';
}

/** True if routing `from` into bus `to` would create a loop. */
export function wouldLoop(p: Project, from: string, to: string): boolean {
  const buses = new Map((p.buses ?? []).map((b) => [b.id, b]));
  let cur: string | undefined = to;
  for (let guard = 0; cur && cur !== 'master' && guard < 64; guard++) {
    if (cur === from) return true;
    cur = buses.get(cur)?.output;
  }
  return false;
}
