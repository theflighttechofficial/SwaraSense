// MusicalContext: one shared description of a song that every 3.0 composer reads, so separately composed parts
// fit together (FEATURES.md F6.1). Pure data and pure functions: no Web Audio, no DOM, no clocks, so it runs in a
// Web Worker and under Node (CLAUDE.md invariant 6).
//
// Pitches are semitones from madhya Sa, as in the generator's Song; `sa` holds Sa's MIDI note. Times are beats
// (quarter notes) from the song start, as everywhere in the Studio.
import type { GenParams } from '../generate/arrange';
import { TALAS, type Anga } from '../generate/rhythm';
import type { NoteEv, SectionKind, Song } from '../generate/types';
import { RAGAS } from '../theory/ragas';
import type { Project } from '../studio/model';
import type { MeterPoint, TempoPoint } from '../studio/tempo';

/** Format version of the context data itself (not of any composer). */
export const CONTEXT_VERSION = 1;

/** Subdivisions of one beat: chatusra 4, tisra 3, khanda 5, misra 7, sankeerna 9. */
export type Nadai = 3 | 4 | 5 | 7 | 9;
export const NADAIS: readonly Nadai[] = [3, 4, 5, 7, 9];

export interface TalaInfo {
  /** id in TALAS (src/generate/rhythm.ts) */
  id: string;
  /** counts in one cycle (avartanam) */
  beats: number;
  /** anga groups, e.g. Adi 4+2+2 */
  groups: number[];
  /** kriya per count: clap, wave, finger counts, or '-' (no gesture) */
  angas: Anga[];
  nadai: Nadai;
}

/** A pitch range in semitones from Sa, inclusive. */
export interface Range { lo: number; hi: number }

/** Where each role sits in a section. */
export interface RegisterPlan { lead: Range; counter: Range; bass: Range }

export interface ContextSection {
  kind: SectionKind;
  name: string;
  start: number;
  end: number;
  /** how big the section feels, 0 (sparse, quiet) to 1 (everything playing) */
  energy: number;
  /** how busy the parts are, 0-1 */
  density: number;
  register: RegisterPlan;
  /**
   * Phase 7b, optional: the players (composer ids) that play in this section; absent = every player. A style's form
   * uses it for drum-led intros, rap slots and arrangements that build by adding layers.
   */
  players?: string[];
  /** Phase 7b, optional: beats of silence for every player at the end of the section (a pause for cheers) */
  rest?: number;
}

/**
 * A chord on the chord track. Defined fully in Phase 6b (src/compose/chords); the context only carries the list.
 * `root` is in semitones from Sa.
 */
export interface ChordEvent {
  t: number;
  d: number;
  root: number;
  quality: string;
  extensions: string[];
  bass?: number;
  function?: string;
  ragaSafe: boolean;
}

export interface MusicalContext {
  version: typeof CONTEXT_VERSION;
  /** MIDI note of madhya Sa */
  sa: number;
  /** raga id in src/theory/ragas.ts */
  raga: string;
  tala: TalaInfo;
  /** starting tempo and later changes (same format as the Studio tempo map) */
  tempo: { bpm: number; map: TempoPoint[] };
  /** starting meter and later changes (same format as the Studio meter map) */
  meter: { num: number; den: number; map: MeterPoint[] };
  /** song length in beats */
  length: number;
  /** cover [0, length) in order, with no gaps or overlaps */
  sections: ContextSection[];
  chordTrack: ChordEvent[];
  /** the lead line once written, for parts that follow it */
  melodyGuide?: NoteEv[];
  /** groove template id (Phase 6c) */
  grooveTemplate?: string;
  /** style profile id (Phase 7) */
  styleProfileId?: string;
  seed: number;
  /** composer version the parts were written with: 1 and 2 are the 2.0 generator, 3+ the 3.0 composers */
  generatorVersion: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Section defaults

interface KindDefaults { energy: number; density: number; shift: number }

/** Defaults per section kind. Energy follows the 2.0 generator's own plan intensities where it has one. */
const KIND: Record<SectionKind, KindDefaults> = {
  intro: { energy: 0.35, density: 0.4, shift: -2 },
  pallavi: { energy: 0.65, density: 0.7, shift: 0 },
  anupallavi: { energy: 0.7, density: 0.7, shift: 2 },
  charanam: { energy: 0.75, density: 0.75, shift: 2 },
  interlude: { energy: 0.9, density: 0.85, shift: 3 },
  outro: { energy: 0.4, density: 0.45, shift: -2 },
  alapana: { energy: 0.15, density: 0.35, shift: 0 },
  kalpanaswaram: { energy: 0.85, density: 0.9, shift: 2 },
  tihai: { energy: 0.9, density: 0.8, shift: 0 },
  composed: { energy: 0.6, density: 0.65, shift: 0 },
  drop: { energy: 1, density: 0.95, shift: 5 },
  rap: { energy: 0.8, density: 0.6, shift: -3 },
};

export const SECTION_KINDS = Object.keys(KIND).sort() as SectionKind[];

/** Lead register for the 2.0 generator's register settings (same numbers as src/generate/arrange.ts). */
const LEAD_REGISTER: Record<string, Range> = { low: { lo: -8, hi: 10 }, mid: { lo: -5, hi: 15 }, high: { lo: 0, hi: 19 } };

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** Default register plan for a section kind around a base lead range. */
export function registerFor(kind: SectionKind, base: Range = LEAD_REGISTER.mid): RegisterPlan {
  const s = KIND[kind]?.shift ?? 0;
  const lead = { lo: base.lo + s, hi: base.hi + s };
  return { lead, counter: { lo: lead.lo - 5, hi: lead.hi - 5 }, bass: { lo: -24, hi: -10 } };
}

/** A section with the default energy, density and register for its kind. */
export function defaultSection(kind: SectionKind, name: string, start: number, end: number, opts: { density?: number; base?: Range } = {}): ContextSection {
  const k = KIND[kind] ?? KIND.composed;
  return {
    kind, name, start, end,
    energy: k.energy,
    // the generator's density setting is 0.7 for most styles, so 0.7 keeps the kind's default
    density: round3(clamp01((k.density * (opts.density ?? 0.7)) / 0.7)),
    register: registerFor(kind, opts.base),
  };
}

/** Section kind from a free-text name (a Studio marker), or 'composed' when nothing matches. */
export function kindFromName(name: string): SectionKind {
  const n = name.toLowerCase();
  const order: [RegExp, SectionKind][] = [
    [/\brap\b/, 'rap'],
    [/\bdrop\b/, 'drop'],
    [/anupallavi|anu-pallavi|pre-?chorus/, 'anupallavi'],
    [/pallavi|chorus|hook|mukhda/, 'pallavi'],
    [/charanam|verse|antara/, 'charanam'],
    [/interlude|bgm|break/, 'interlude'],
    [/intro/, 'intro'],
    [/outro|ending|coda/, 'outro'],
    [/alapana|aalap|alap/, 'alapana'],
    [/kalpana|swaram/, 'kalpanaswaram'],
    [/tihai|thirmanam/, 'tihai'],
  ];
  for (const [re, k] of order) if (re.test(n)) return k;
  return 'composed';
}

// ---------------------------------------------------------------------------------------------------------------
// Tala helpers

export function talaInfo(id: string, nadai: Nadai = 4): TalaInfo {
  const t = TALAS[id] ?? TALAS.adi;
  return { id: t.id, beats: t.beats, groups: [...t.groups], angas: [...t.angas], nadai };
}

export interface BeatInfo {
  /** 0-based cycle (avartanam) number */
  cycle: number;
  /** 0-based count inside the cycle */
  count: number;
  /** 0-based pulse inside the count, in nadai units (0 on the count itself) */
  pulse: number;
  /** true when the time falls on a nadai pulse (within a small tolerance) */
  onPulse: boolean;
  /** kriya of the count (clap, wave, finger, or '-') */
  anga: Anga;
  /** true on the first count of a cycle, exactly on the beat */
  isSama: boolean;
  /** true on the first count of an anga group, exactly on the beat */
  isGroupStart: boolean;
  /**
   * Metric weight, 0-1: sama 1; other group starts 0.75; other claps and waves 0.55; finger counts and
   * plain counts 0.4; nadai pulses between counts 0.2; anything off the pulse grid 0.
   */
  strength: number;
}

const EPS = 1e-6;

/** Where a beat falls in the context's tala. Negative beats count back from the first sama. */
export function beatInfo(ctx: Pick<MusicalContext, 'tala'>, beat: number): BeatInfo {
  const { beats, groups, angas, nadai } = ctx.tala;
  const whole = Math.floor(beat + EPS);
  const frac = beat - whole;
  const onCount = Math.abs(frac) < EPS || Math.abs(frac - 1) < EPS;
  const cycle = Math.floor(whole / beats);
  const count = whole - cycle * beats;
  const raw = frac * nadai;
  const pulse = onCount ? 0 : Math.floor(raw + EPS);
  const onPulse = onCount || Math.abs(raw - Math.round(raw)) < EPS * nadai;
  const starts = new Set<number>();
  let acc = 0;
  for (const g of groups) { starts.add(acc); acc += g; }
  const anga = angas[count] ?? '-';
  const isSama = onCount && count === 0;
  const isGroupStart = onCount && starts.has(count);
  let strength: number;
  if (!onPulse) strength = 0;
  else if (!onCount) strength = 0.2;
  else if (isSama) strength = 1;
  else if (isGroupStart) strength = 0.75;
  else if (anga === 'clap' || anga === 'wave') strength = 0.55;
  else strength = 0.4;
  return { cycle, count, pulse, onPulse, anga, isSama, isGroupStart, strength };
}

// ---------------------------------------------------------------------------------------------------------------
// Builders

/**
 * Sections that cover [0, length) with no gaps. A gap before or between sections becomes a 'composed' section named
 * "". Time after the last section (the generator lets the final note ring past it) is added to the last section.
 */
function coverSections(secs: ContextSection[], length: number, base?: Range): ContextSection[] {
  const sorted = [...secs].sort((a, b) => a.start - b.start || a.end - b.end);
  const out: ContextSection[] = [];
  let at = 0;
  for (const s of sorted) {
    if (s.end <= at + EPS || s.start >= length - EPS) continue;
    if (s.start > at + EPS) out.push(defaultSection('composed', '', at, s.start, { base }));
    out.push({ ...s, start: Math.max(at, s.start), end: Math.min(length, s.end) });
    at = Math.min(length, s.end);
  }
  if (length > at + EPS) {
    if (out.length) out[out.length - 1] = { ...out[out.length - 1], end: length };
    else out.push(defaultSection('composed', '', 0, length, { base }));
  }
  return out;
}

/** Repeated sections of one kind gain a little energy each time (a second pallavi lifts), capped at 1. */
function liftRepeats(secs: ContextSection[]): ContextSection[] {
  const seen: Partial<Record<SectionKind, number>> = {};
  return secs.map((s) => {
    const n = seen[s.kind] ?? 0;
    seen[s.kind] = n + 1;
    return n ? { ...s, energy: round3(clamp01(s.energy + 0.05 * n)) } : s;
  });
}

/**
 * Context for a generated Song. `settings` are the generator parameters it came from, when known: they supply the
 * register, density and generator version. Sa, raga, tala, tempo, length and section times come from the song.
 */
export function contextFromSong(song: Song, settings?: Partial<GenParams>): MusicalContext {
  const base = LEAD_REGISTER[settings?.register ?? 'mid'] ?? LEAD_REGISTER.mid;
  const density = settings?.density ?? 0.7;
  const tala = talaInfo(song.tala);
  const secs = song.sections.map((s) => defaultSection(s.kind, s.name, s.start, s.end, { density, base }));
  const t = TALAS[song.tala] ?? TALAS.adi;
  return {
    version: CONTEXT_VERSION,
    sa: song.tonicMidi,
    raga: song.ragaId,
    tala,
    tempo: { bpm: song.bpm, map: [] },
    meter: { num: Math.max(1, Math.min(16, Math.round(t.bar))), den: 4, map: [] },
    length: song.lengthBeats,
    sections: liftRepeats(coverSections(secs, song.lengthBeats, base)),
    chordTrack: [],
    ...(settings?.style ? { styleProfileId: settings.style } : {}),
    seed: song.seed,
    generatorVersion: settings?.genVersion ?? 1,
  };
}

/**
 * Context for a Studio project. The project is the source of truth for Sa, raga, tala, tempo, meter and length,
 * because the user can change them in the Studio after the context was stored. A stored context (in
 * `project.compose.context`) supplies everything else: section kinds and plans, chords, seed and version.
 * Without one, sections come from the project's markers.
 */
export function contextFromProject(p: Project): MusicalContext {
  const stored = parseContext(p.compose?.context);
  const length = Math.max(1, p.lengthBeats);
  const tala = talaInfo(p.tala, stored?.tala.id === p.tala ? stored.tala.nadai : 4);
  let sections: ContextSection[];
  if (stored) sections = coverSections(stored.sections, length);
  else {
    // markers in time order; where several share a time, the first in the list names the section
    const marks = [...p.markers].filter((m) => Number.isFinite(m.t) && m.t >= 0 && m.t < length).sort((a, b) => a.t - b.t)
      .filter((m, i, a) => i === 0 || Math.abs(m.t - a[i - 1].t) > EPS);
    const raw = marks.map((m, i) => {
      const end = i + 1 < marks.length ? marks[i + 1].t : length;
      return defaultSection(kindFromName(m.name), m.name, m.t, end);
    }).filter((s) => s.end > s.start + EPS);
    sections = liftRepeats(coverSections(raw, length));
  }
  const params = p.source?.params as Partial<GenParams> | undefined;
  return {
    version: CONTEXT_VERSION,
    sa: p.tonicMidi,
    raga: p.ragaId,
    tala,
    tempo: { bpm: p.bpm, map: (p.tempoMap ?? []).map((c) => ({ ...c })) },
    meter: { num: p.timeSig.num, den: p.timeSig.den, map: (p.meterMap ?? []).map((c) => ({ ...c })) },
    length,
    sections,
    chordTrack: stored?.chordTrack ?? [],
    ...(stored?.melodyGuide ? { melodyGuide: stored.melodyGuide } : {}),
    ...(stored?.grooveTemplate ? { grooveTemplate: stored.grooveTemplate } : {}),
    ...(stored?.styleProfileId ? { styleProfileId: stored.styleProfileId } : p.source?.style ? { styleProfileId: p.source.style } : {}),
    seed: stored?.seed ?? p.source?.seed ?? 0,
    // projects made before generator version 2 regenerate with version 1 (as paramsForProject does)
    generatorVersion: stored?.generatorVersion ?? (p.source ? params?.genVersion ?? 1 : 1),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Validation and parsing

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const RAGA_IDS = new Set(RAGAS.map((r) => r.id));

function rangeProblems(r: unknown, where: string): string[] {
  if (!isObj(r) || !fin(r.lo) || !fin(r.hi)) return [`${where}: needs numeric lo and hi`];
  return r.lo > r.hi ? [`${where}: lo ${r.lo} is above hi ${r.hi}`] : [];
}

/** Everything wrong with a context, in plain words. An empty list means it is valid. */
export function validateContext(ctx: unknown): string[] {
  const out: string[] = [];
  if (!isObj(ctx)) return ['not an object'];
  const c = ctx as Partial<MusicalContext> & Record<string, unknown>;
  if (c.version !== CONTEXT_VERSION) out.push(`version ${String(c.version)} is not ${CONTEXT_VERSION}`);
  if (!fin(c.sa) || c.sa < 0 || c.sa > 127 || !Number.isInteger(c.sa)) out.push('sa must be a MIDI note 0-127');
  if (typeof c.raga !== 'string' || !RAGA_IDS.has(c.raga)) out.push(`unknown raga ${String(c.raga)}`);
  if (!isObj(c.tala)) out.push('tala missing');
  else {
    const t = c.tala as Partial<TalaInfo>;
    if (typeof t.id !== 'string' || !TALAS[t.id]) out.push(`unknown tala ${String(t.id)}`);
    if (!fin(t.beats) || t.beats < 1) out.push('tala beats must be at least 1');
    if (!Array.isArray(t.groups) || !t.groups.every(fin) || t.groups.reduce((a, b) => a + b, 0) !== t.beats) out.push('tala groups must add up to its beats');
    if (!Array.isArray(t.angas) || t.angas.length !== t.beats) out.push('tala needs one anga per beat');
    if (!NADAIS.includes(t.nadai as Nadai)) out.push(`nadai ${String(t.nadai)} is not one of ${NADAIS.join(', ')}`);
  }
  if (!isObj(c.tempo) || !fin(c.tempo.bpm) || c.tempo.bpm < 20 || c.tempo.bpm > 400 || !Array.isArray(c.tempo.map)) out.push('tempo needs bpm 20-400 and a map');
  else if (!c.tempo.map.every((x) => isObj(x) && fin(x.beat) && x.beat > 0 && fin(x.bpm))) out.push('tempo map points need beat > 0 and bpm');
  if (!isObj(c.meter) || !fin(c.meter.num) || !fin(c.meter.den) || !Array.isArray(c.meter.map)) out.push('meter needs num, den and a map');
  if (!fin(c.length) || c.length <= 0) out.push('length must be positive');
  if (!Array.isArray(c.sections) || !c.sections.length) out.push('needs at least one section');
  else {
    let at = 0;
    c.sections.forEach((s, i) => {
      const w = `section ${i + 1}`;
      if (!isObj(s)) { out.push(`${w}: not an object`); return; }
      if (!SECTION_KINDS.includes(s.kind)) out.push(`${w}: unknown kind ${String(s.kind)}`);
      if (typeof s.name !== 'string') out.push(`${w}: name must be text`);
      if (!fin(s.start) || !fin(s.end) || s.end <= s.start) out.push(`${w}: needs start < end`);
      else if (Math.abs(s.start - at) > EPS) out.push(`${w}: starts at ${s.start}, expected ${at} (gap or overlap)`);
      if (fin(s.end)) at = s.end;
      if (!fin(s.energy) || s.energy < 0 || s.energy > 1) out.push(`${w}: energy must be 0-1`);
      if (!fin(s.density) || s.density < 0 || s.density > 1) out.push(`${w}: density must be 0-1`);
      if (s.players !== undefined && (!Array.isArray(s.players) || !s.players.every((x) => typeof x === 'string'))) out.push(`${w}: players must be a list of names`);
      if (s.rest !== undefined && (!fin(s.rest) || s.rest < 0 || (fin(s.start) && fin(s.end) && s.rest > s.end - s.start))) out.push(`${w}: rest must be 0 to the section's length`);
      if (!isObj(s.register)) out.push(`${w}: register plan missing`);
      else for (const role of ['lead', 'counter', 'bass'] as const) out.push(...rangeProblems((s.register as unknown as Record<string, unknown>)[role], `${w} ${role} register`));
    });
    if (fin(c.length) && Math.abs(at - c.length) > EPS) out.push(`sections end at ${at}, song length is ${c.length}`);
  }
  if (!Array.isArray(c.chordTrack)) out.push('chordTrack must be a list');
  else c.chordTrack.forEach((ch, i) => {
    if (!isObj(ch) || !fin(ch.t) || !fin(ch.d) || ch.d <= 0 || !fin(ch.root) || typeof ch.quality !== 'string' || !Array.isArray(ch.extensions) || typeof ch.ragaSafe !== 'boolean') out.push(`chord ${i + 1}: needs t, d > 0, root, quality, extensions and ragaSafe`);
  });
  if (c.melodyGuide !== undefined && (!Array.isArray(c.melodyGuide) || !c.melodyGuide.every((n) => isObj(n) && fin(n.t) && fin(n.d) && fin(n.p) && fin(n.v)))) out.push('melodyGuide notes need t, d, p and v');
  if (c.grooveTemplate !== undefined && typeof c.grooveTemplate !== 'string') out.push('grooveTemplate must be text');
  if (c.styleProfileId !== undefined && typeof c.styleProfileId !== 'string') out.push('styleProfileId must be text');
  if (!fin(c.seed) || !Number.isInteger(c.seed)) out.push('seed must be a whole number');
  if (!fin(c.generatorVersion) || !Number.isInteger(c.generatorVersion) || c.generatorVersion < 1) out.push('generatorVersion must be a whole number from 1');
  return out;
}

/** A valid context from parsed JSON, or null. Unknown keys are dropped, so the result only holds known fields. */
export function parseContext(raw: unknown): MusicalContext | null {
  if (validateContext(raw).length) return null;
  const c = raw as MusicalContext;
  const range = (r: Range): Range => ({ lo: r.lo, hi: r.hi });
  return {
    version: CONTEXT_VERSION,
    sa: c.sa,
    raga: c.raga,
    tala: { id: c.tala.id, beats: c.tala.beats, groups: [...c.tala.groups], angas: [...c.tala.angas], nadai: c.tala.nadai },
    tempo: { bpm: c.tempo.bpm, map: c.tempo.map.map((x) => ({ beat: x.beat, bpm: x.bpm, ...(x.ramp ? { ramp: true } : {}) })) },
    meter: { num: c.meter.num, den: c.meter.den, map: c.meter.map.map((x) => ({ bar: x.bar, num: x.num, den: x.den })) },
    length: c.length,
    sections: c.sections.map((s) => ({
      kind: s.kind, name: s.name, start: s.start, end: s.end, energy: s.energy, density: s.density,
      register: { lead: range(s.register.lead), counter: range(s.register.counter), bass: range(s.register.bass) },
      ...(s.players ? { players: [...s.players] } : {}),
      ...(s.rest ? { rest: s.rest } : {}),
    })),
    chordTrack: c.chordTrack.map((ch) => ({
      t: ch.t, d: ch.d, root: ch.root, quality: ch.quality, extensions: [...ch.extensions],
      ...(ch.bass !== undefined ? { bass: ch.bass } : {}), ...(ch.function !== undefined ? { function: ch.function } : {}), ragaSafe: ch.ragaSafe,
    })),
    ...(c.melodyGuide ? { melodyGuide: c.melodyGuide.map((n) => ({ t: n.t, d: n.d, p: n.p, v: n.v, ...(n.g ? { g: { ...n.g } } : {}) })) } : {}),
    ...(c.grooveTemplate !== undefined ? { grooveTemplate: c.grooveTemplate } : {}),
    ...(c.styleProfileId !== undefined ? { styleProfileId: c.styleProfileId } : {}),
    seed: c.seed,
    generatorVersion: c.generatorVersion,
  };
}

/** The section that holds `beat` (the last one for beats at or past the end), or undefined for an empty list. */
export function sectionAt(ctx: Pick<MusicalContext, 'sections'>, beat: number): ContextSection | undefined {
  const s = ctx.sections;
  for (let i = 0; i < s.length; i++) if (beat < s[i].end - EPS) return s[i];
  return s[s.length - 1];
}
