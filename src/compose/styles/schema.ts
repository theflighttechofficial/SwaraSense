// Style profiles as data (FEATURES.md F7.1): the StyleProfile type and a hand-written validator (no dependency).
// A profile says how a style sounds: tempo, tala and groove, song forms with energy curves, which players play and
// how (style, complexity and intensity ranges, instrument), chord mode, gamaka, melody feel, hook type and scorer
// weights. `legacy` keeps the 2.0 generator's settings (generator versions 1 and 2) exactly, so old songs and seeds
// sound the same: src/generate/styles.ts reads them from here.
import { COMPOSERS } from '../composers';
import { HARMONY_MODES, type HarmonyMode } from '../chords/harmonise';
import { NADAIS, SECTION_KINDS, type Nadai } from '../context';
import { SCORER_IDS, type ScorerId } from '../eval/index';
import { GROOVES } from '../groove';
import { COMPOSER_IDS, type ComposerId } from '../part';
import { PHRASINGS, type PhrasingId } from '../../generate/phrasing';
import { KITS, TALAS, type Kit } from '../../generate/rhythm';
import { isRagaId } from '../../theory/ragas';
import type { BassStyle, CounterStyle, GamakaStyle, Harmony, Register, Structure } from '../../generate/styles';
import type { SectionKind } from '../../generate/types';

/** Version of the profile format. */
export const PROFILE_SCHEMA = 1;

export type HookType = 'chant' | 'loop4' | 'aaa-resolve' | 'call-response';
export const HOOK_TYPES: readonly HookType[] = ['chant', 'loop4', 'aaa-resolve', 'call-response'];

/** How one player plays in this style. Complexity and intensity are ranges inside 0-1; the middle is the default. */
export interface PlayerSpec {
  style: string;
  complexity: [number, number];
  intensity: [number, number];
  /** instrument id (src/engine/voices.ts INSTRUMENTS) or, for drums and percussion, a kit id */
  instrument: string;
}

export interface FormSection {
  kind: SectionKind;
  name: string;
  /** length in lines (one line = one tala line, as the generator counts it) */
  lines: number;
  /** 0-1: how big the section is (the energy curve) */
  energy: number;
  /** the players that play here (absent = all): drum-led intros, rap slots, a theme that adds layers */
  players?: ComposerId[];
  /** beats of silence for everyone at the end of the section (a pause for cheers before a drop) */
  rest?: number;
  /** tempo at the end of the section, as a multiple of the default tempo, reached by a ramp across the section */
  tempo?: number;
}

export interface FormTemplate { id: string; name: string; sections: FormSection[] }

/** The 2.0 generator's settings for this style. Generator versions 1 and 2 read them; never change them. */
export interface LegacyStyle {
  bpm: [number, number, number];
  tala: string;
  kit: Kit;
  density: number;
  gamaka: number;
  gamakaStyle: GamakaStyle;
  harmony: Harmony;
  bass: BassStyle;
  arp: boolean;
  counter: CounterStyle;
  instruments: { lead: string; counter: string; pad: string; bass: string; arp: string };
  drone: boolean;
  structure: Structure;
  reverb: number;
  swing: number;
  register: Register;
  bells?: boolean;
}

export interface StyleProfile {
  schema: typeof PROFILE_SCHEMA;
  id: string;
  name: string;
  group: string;
  blurb: string;
  /** one plain-language line: what it sounds like */
  feel: string;
  tempo: { min: number; max: number; default: number };
  /** talas the style uses (the first is the default), nadais, swing 0-1 and the groove template */
  meter: { talas: string[]; nadai: Nadai[]; swing: number; groove: string };
  /** song forms, the first is the default */
  forms: FormTemplate[];
  players: Partial<Record<ComposerId, PlayerSpec>>;
  chords: { mode: HarmonyMode };
  gamaka: { style: GamakaStyle; depth: number };
  melody: { feel: PhrasingId; hook: HookType; register: Register };
  /** scorer weights per player, where the style wants other than the defaults (src/compose/eval) */
  weights?: Partial<Record<ComposerId, Partial<Record<ScorerId, number>>>>;
  mix: { reverb: number; drone: boolean };
  /** 3.0 (Phase 15): the scales (raga ids) the style is written for, the first by default; absent = any raga */
  scales?: string[];
  /** plain-language notes: where a trait is an assumption still to be checked against a source, or a stand-in sound */
  notes?: string[];
  legacy?: LegacyStyle;
}

const GAMAKA_STYLES: readonly GamakaStyle[] = ['carnatic', 'film', 'western'];
const REGISTERS: readonly Register[] = ['low', 'mid', 'high'];
const HARMONIES: readonly Harmony[] = ['none', 'drone', 'chords'];
const BASSES: readonly BassStyle[] = ['none', 'root', 'walking', 'syncopated', 'pulse', 'kuthu'];
const COUNTERS: readonly CounterStyle[] = ['none', 'shadow', 'fills', 'response'];
const STRUCTURES: readonly Structure[] = ['short', 'full', 'loop', 'classical', 'ambient'];
const ROLES = ['lead', 'counter', 'pad', 'bass', 'arp'] as const;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isText = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;
const in01 = (x: unknown) => isNum(x) && x >= 0 && x <= 1;

/** Problems with a profile, in plain words; empty when it is valid. */
export function validateProfile(raw: unknown): string[] {
  const out: string[] = [];
  const err = (m: string) => out.push(m);
  if (!isObj(raw)) return ['A profile must be an object.'];
  const p = raw;
  const known = new Set(['schema', 'id', 'name', 'group', 'blurb', 'feel', 'tempo', 'meter', 'forms', 'players', 'chords', 'gamaka', 'melody', 'weights', 'mix', 'scales', 'notes', 'legacy']);
  for (const k of Object.keys(p).sort()) if (!known.has(k)) err(`Unknown field "${k}".`);
  if (p.schema !== PROFILE_SCHEMA) err(`schema must be ${PROFILE_SCHEMA}.`);
  if (typeof p.id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9-]{1,39}$/.test(p.id)) err('id must be 2-40 letters, digits or dashes, starting with a letter.');
  for (const k of ['name', 'group', 'blurb', 'feel']) if (!isText(p[k])) err(`${k} must be text.`);

  const t = p.tempo;
  if (!isObj(t) || !isNum(t.min) || !isNum(t.max) || !isNum(t.default)) err('tempo needs min, max and default numbers.');
  else if (!(t.min >= 30 && t.max <= 300 && t.min <= t.default && t.default <= t.max)) err('tempo must keep 30 <= min <= default <= max <= 300.');

  const m = p.meter;
  if (!isObj(m)) err('meter is missing.');
  else {
    if (!Array.isArray(m.talas) || !m.talas.length || !m.talas.every((x) => typeof x === 'string' && x in TALAS)) err('meter.talas must list known talas.');
    if (!Array.isArray(m.nadai) || !m.nadai.length || !m.nadai.every((x) => NADAIS.includes(x as Nadai))) err('meter.nadai must list nadais (3, 4, 5, 7 or 9).');
    if (!in01(m.swing)) err('meter.swing must be 0-1.');
    if (typeof m.groove !== 'string' || !(m.groove in GROOVES)) err('meter.groove must be a groove template.');
  }

  if (!Array.isArray(p.forms) || !p.forms.length) err('forms must list at least one song form.');
  else p.forms.forEach((f, i) => {
    if (!isObj(f) || !isText(f.id) || !isText(f.name) || !Array.isArray(f.sections) || !f.sections.length) { err(`forms[${i}] needs an id, a name and sections.`); return; }
    f.sections.forEach((s, j) => {
      if (!isObj(s)) { err(`forms[${i}].sections[${j}] must be an object.`); return; }
      if (!SECTION_KINDS.includes(s.kind as SectionKind)) err(`forms[${i}].sections[${j}].kind is not a section kind.`);
      if (!isText(s.name)) err(`forms[${i}].sections[${j}].name must be text.`);
      if (!isNum(s.lines) || !Number.isInteger(s.lines) || s.lines < 1 || s.lines > 32) err(`forms[${i}].sections[${j}].lines must be a whole number 1-32.`);
      if (!in01(s.energy)) err(`forms[${i}].sections[${j}].energy must be 0-1.`);
      if (s.players !== undefined && (!Array.isArray(s.players) || !s.players.length || !s.players.every((x) => COMPOSER_IDS.includes(x as ComposerId)))) err(`forms[${i}].sections[${j}].players must list players.`);
      if (s.rest !== undefined && (!isNum(s.rest) || s.rest <= 0 || s.rest > 16)) err(`forms[${i}].sections[${j}].rest must be 0-16 beats.`);
      if (s.tempo !== undefined && (!isNum(s.tempo) || s.tempo < 0.5 || s.tempo > 2)) err(`forms[${i}].sections[${j}].tempo must be 0.5-2 (a multiple of the default tempo).`);
    });
  });

  if (!isObj(p.players) || !Object.keys(p.players).length) err('players must name at least one player.');
  else for (const k of Object.keys(p.players).sort()) {
    const s = p.players[k];
    if (!COMPOSER_IDS.includes(k as ComposerId)) { err(`players.${k} is not a player.`); continue; }
    if (!isObj(s)) { err(`players.${k} must be an object.`); continue; }
    if (typeof s.style !== 'string' || !COMPOSERS[k as ComposerId].styles.some((x) => x.id === s.style)) err(`players.${k}.style is not one of the ${k} player's styles.`);
    for (const r of ['complexity', 'intensity']) {
      const v = s[r];
      if (!Array.isArray(v) || v.length !== 2 || !in01(v[0]) || !in01(v[1]) || (v[0] as number) > (v[1] as number)) err(`players.${k}.${r} must be [low, high] inside 0-1.`);
    }
    if (!isText(s.instrument)) err(`players.${k}.instrument must be text.`);
  }

  if (!isObj(p.chords) || !HARMONY_MODES.includes(p.chords.mode as HarmonyMode)) err('chords.mode must be a harmony mode.');
  if (!isObj(p.gamaka) || !GAMAKA_STYLES.includes(p.gamaka.style as GamakaStyle) || !in01(p.gamaka.depth)) err('gamaka needs a style (carnatic, film, western) and a depth 0-1.');
  const mel = p.melody;
  if (!isObj(mel)) err('melody is missing.');
  else {
    if (typeof mel.feel !== 'string' || !(mel.feel in PHRASINGS)) err('melody.feel must be one of the melody feels.');
    if (!HOOK_TYPES.includes(mel.hook as HookType)) err('melody.hook must be chant, loop4, aaa-resolve or call-response.');
    if (!REGISTERS.includes(mel.register as Register)) err('melody.register must be low, mid or high.');
  }
  if (p.weights !== undefined) {
    if (!isObj(p.weights)) err('weights must be an object.');
    else for (const c of Object.keys(p.weights).sort()) {
      const w = p.weights[c];
      if (!COMPOSER_IDS.includes(c as ComposerId) || !isObj(w)) { err(`weights.${c} is not a player.`); continue; }
      let sum = 0;
      for (const id of Object.keys(w).sort()) {
        if (!SCORER_IDS.includes(id as ScorerId)) err(`weights.${c}.${id} is not a scorer.`);
        else if (!isNum(w[id]) || (w[id] as number) < 0) err(`weights.${c}.${id} must be 0 or more.`);
        else sum += w[id] as number;
      }
      if (sum <= 0) err(`weights.${c} must give some weight.`);
    }
  }
  if (!isObj(p.mix) || !in01(p.mix.reverb) || typeof p.mix.drone !== 'boolean') err('mix needs reverb 0-1 and drone true or false.');
  if (p.scales !== undefined && (!Array.isArray(p.scales) || !p.scales.length || !p.scales.every((x) => typeof x === 'string' && isRagaId(x)))) err('scales must list known ragas or scales.');
  if (p.notes !== undefined && (!Array.isArray(p.notes) || !p.notes.every(isText))) err('notes must be a list of text.');
  if (p.legacy !== undefined) for (const e of validateLegacy(p.legacy)) err(`legacy: ${e}`);
  return out;
}

function validateLegacy(l: unknown): string[] {
  const out: string[] = [];
  if (!isObj(l)) return ['must be an object.'];
  const b = l.bpm;
  if (!Array.isArray(b) || b.length !== 3 || !b.every(isNum) || !(b[0] <= b[2] && b[2] <= b[1])) out.push('bpm must be [min, max, default].');
  if (typeof l.tala !== 'string' || !(l.tala in TALAS)) out.push('tala is not known.');
  if (!KITS.some((k) => k.id === l.kit) && l.kit !== 'none') out.push('kit is not known.');
  for (const k of ['density', 'gamaka', 'reverb', 'swing']) if (!in01(l[k])) out.push(`${k} must be 0-1.`);
  if (!GAMAKA_STYLES.includes(l.gamakaStyle as GamakaStyle)) out.push('gamakaStyle is not known.');
  if (!HARMONIES.includes(l.harmony as Harmony)) out.push('harmony is not known.');
  if (!BASSES.includes(l.bass as BassStyle)) out.push('bass is not known.');
  if (!COUNTERS.includes(l.counter as CounterStyle)) out.push('counter is not known.');
  if (!STRUCTURES.includes(l.structure as Structure)) out.push('structure is not known.');
  if (!REGISTERS.includes(l.register as Register)) out.push('register is not known.');
  for (const k of ['arp', 'drone']) if (typeof l[k] !== 'boolean') out.push(`${k} must be true or false.`);
  if (l.bells !== undefined && typeof l.bells !== 'boolean') out.push('bells must be true or false.');
  if (!isObj(l.instruments) || !ROLES.every((r) => isText((l.instruments as Obj)[r]))) out.push('instruments needs lead, counter, pad, bass and arp.');
  return out;
}
