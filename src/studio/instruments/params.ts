// Parameter registry: every parameter each 2.0 engine actually reads, with its range and default. Presets and the
// instrument editor may only use parameters listed here (tests enforce it), so no control is ever a no-op.
import type { ParamValue } from '../model';
import { BODIES, MALLETS, PIANO_DEFAULTS, PLUCK_DEFAULTS } from './dsp';
import { KITS } from './kits';
import { SEQ_STEPS, WAVETABLES, WINDS } from './realtime';
import { PLUCK_DEFAULT_ARTS } from './artic';
import { ARP_MODES, ARP_RATES } from './arp';
import { CHORD_STYLES, PICK_DIVS, STRUM_MODES, VOICINGS } from './guitar';
import { FX_PARAMS } from '../fx/specs';
import { SUNG_LANGUAGES } from '../../theory/prosody';
import { SINGS } from './sing';

export interface ParamSpec {
  key: string;
  label: string;
  group: string;
  def: ParamValue;
  min?: number;
  max?: number;
  step?: number;
  /** choices for text parameters (and for numeric switches such as organ percussion) */
  options?: (string | number)[];
}

const n = (key: string, label: string, group: string, def: number, min: number, max: number, step = 0.01): ParamSpec => ({ key, label, group, def, min, max, step });
const e = (key: string, label: string, group: string, def: string | number, options: (string | number)[]): ParamSpec => ({ key, label, group, def, options });

const HOST: ParamSpec[] = [n('volume', 'Volume', 'Output', 1, 0, 2), n('transpose', 'Transpose', 'Output', 0, -24, 24, 1), n('bend.range', 'Pitch-bend range (semitones)', 'Output', 2, 1, 24, 1)];
const VELCURVE = e('velcurve', 'Velocity curve', 'Voices', 'linear', ['linear', 'soft', 'hard', 'fixed']);
const RENDERED_HOST: ParamSpec[] = [
  ...HOST, n('level', 'Level', 'Output', 1, 0, 2), n('poly', 'Polyphony', 'Voices', 48, 1, 64, 1),
  n('release', 'Release (-1 rings out)', 'Voices', 0.3, -1, 4), VELCURVE, n('spread', 'Stereo spread (low left, high right)', 'Output', 0, 0, 1),
];
const REALTIME_HOST: ParamSpec[] = [...HOST, n('poly', 'Polyphony', 'Voices', 16, 1, 32, 1), e('mono', 'Mono / legato', 'Voices', 0, [0, 1])];
/** Sustain pedal played for you (instruments/pedal.ts): off, re-pedalled on each new chord, at each bar line, or held. */
const PEDAL = e('pedal', 'Sustain pedal', 'Pedal', 'off', ['off', 'legato', 'bar', 'hold']);

const OSC_WAVES = ['off', 'saw', 'square', 'triangle', 'sine', 'pulse25', 'pulse12', 'hollow', 'bowed', 'pianoish', ...Object.keys(WAVETABLES).map((k) => `wt:${k}`)];
const MOD_SRC = ['', 'lfo1', 'lfo2', 'env2', 'mod', 'at', 'vel', 'key', 'rand', 'seq'];
const MOD_DST = ['', 'pitch', 'osc2', 'cutoff', 'res', 'amp', 'pan', 'wt', 'fm'];
const osc = (k: string, wave: string, level: number): ParamSpec[] => [
  e(`${k}.wave`, 'Wave', k, wave, OSC_WAVES), n(`${k}.oct`, 'Octave', k, 0, -2, 2, 1), n(`${k}.semi`, 'Semitones', k, 0, -12, 12, 1),
  n(`${k}.fine`, 'Fine (cents)', k, 0, -50, 50, 1), n(`${k}.level`, 'Level', k, level, 0, 1), n(`${k}.uni`, 'Unison voices', k, 1, 1, 7, 1),
  n(`${k}.det`, 'Unison detune (cents)', k, 12, 0, 50, 1), n(`${k}.spread`, 'Unison stereo spread', k, 0.5, 0, 1),
];
const env = (k: string, a: number, d: number, s: number, r: number): ParamSpec[] => [
  n(`${k}.a`, 'Attack', k, a, 0.001, 8, 0.001), n(`${k}.d`, 'Decay', k, d, 0.005, 8, 0.005), n(`${k}.s`, 'Sustain', k, s, 0, 1), n(`${k}.r`, 'Release', k, r, 0.005, 10, 0.005),
];
const lfo = (k: string): ParamSpec[] => [
  e(`${k}.wave`, 'Wave', k, 'sine', ['sine', 'triangle', 'square', 'saw']), n(`${k}.rate`, 'Rate (Hz)', k, 5, 0.02, 20), n(`${k}.sync`, 'Tempo sync (beats per cycle, 0 = free)', k, 0, 0, 8, 0.125),
  n(`${k}.delay`, 'Fade-in', k, 0, 0, 4), n(`${k}.modwheel`, 'Mod wheel controls depth', k, 0, 0, 1),
];
const slot = (i: number): ParamSpec[] => [e(`m${i}.src`, 'Source', `Matrix ${i}`, '', MOD_SRC), e(`m${i}.dst`, 'Destination', `Matrix ${i}`, '', MOD_DST), n(`m${i}.amt`, 'Amount', `Matrix ${i}`, 0, -8, 8)];

export const ENGINE_PARAMS: Record<string, ParamSpec[]> = {
  piano: [
    ...RENDERED_HOST,
    n('bright', 'Brightness', 'Tone', PIANO_DEFAULTS.bright, 0, 1), n('hammer', 'Hammer hardness', 'Tone', PIANO_DEFAULTS.hammer, 0, 1), n('felt', 'Felt', 'Tone', 0, 0, 1),
    n('tone', 'Tilt EQ', 'Tone', 0, -1, 1), n('decay', 'Decay', 'Strings', 1, 0.3, 2), n('inharm', 'Inharmonicity', 'Strings', 1, 0, 3),
    n('detune', 'Unison detune (cents)', 'Strings', PIANO_DEFAULTS.detune, 0, 15, 0.1), n('strings', 'Strings per note', 'Strings', 2, 1, 3, 1),
    n('body', 'Soundboard', 'Body', PIANO_DEFAULTS.body, 0, 1), n('noise', 'Mechanism noise', 'Body', PIANO_DEFAULTS.noise, 0, 1),
    n('res', 'Sympathetic resonance', 'Strings', PIANO_DEFAULTS.res, 0, 1), PEDAL,
    n('prepared', 'Preparation', 'Character', 0, 0, 1), n('wobble', 'Tape wobble', 'Character', 0, 0, 1),
  ],
  epiano: [
    ...RENDERED_HOST, e('model', 'Model', 'Tone', 'rhodes', ['rhodes', 'wurli', 'fm', 'dyno']), n('bell', 'Bell', 'Tone', 0.5, 0, 1),
    n('bark', 'Bark', 'Tone', 0.4, 0, 1), n('decay', 'Decay', 'Tone', 1, 0.3, 2), n('tone', 'Tilt EQ', 'Tone', 0, -1, 1), PEDAL,
  ],
  pluck: [
    ...RENDERED_HOST, e('body', 'Body', 'Body', PLUCK_DEFAULTS.body, Object.keys(BODIES)), n('bright', 'Brightness', 'String', PLUCK_DEFAULTS.bright, 0, 1),
    n('decay', 'Decay', 'String', 1, 0.2, 3), n('pos', 'Pluck position', 'String', PLUCK_DEFAULTS.pos, 0.05, 0.5), n('pick', 'Pick hardness', 'String', PLUCK_DEFAULTS.pick, 0, 1.2),
    n('strings', 'Strings per course', 'String', 1, 1, 3, 1), n('detune', 'Course detune (cents)', 'String', 3, 0, 20, 0.5), n('octave', 'Octave course', 'String', 0, 0, 1),
    n('buzz', 'Bridge buzz (jawari)', 'Character', 0, 0, 1), n('pickup', 'Pickup position', 'Character', PLUCK_DEFAULTS.pickup, 0.03, 0.5),
    n('mute', 'Palm mute', 'Character', 0, 0, 1), n('noise', 'Finger / pick noise', 'Character', PLUCK_DEFAULTS.noise, 0, 1), n('tone', 'Tilt EQ', 'Character', 0, -1, 1),
    // performance (instruments/guitar.ts): chords re-voiced for a tuning and strummed; the stored notes are not changed
    e('voicing', 'Chord voicing', 'Playing', 'off', VOICINGS), e('chord.style', 'Chord style', 'Playing', 'full', CHORD_STYLES),
    e('strum', 'Strum / picking', 'Playing', 'off', [...STRUM_MODES]), n('strum.speed', 'Strum time (ms)', 'Playing', 30, 0, 150, 1),
    e('pick.div', 'Picking note value (beats)', 'Playing', 0.5, PICK_DIVS), e('voice.lead', 'Voice leading (smooth chord changes)', 'Playing', 0, [0, 1]),
    e('art', 'Articulation for unmarked notes', 'Playing', '', PLUCK_DEFAULT_ARTS),
  ],
  mallet: [
    ...RENDERED_HOST, e('model', 'Model', 'Tone', 'marimba', Object.keys(MALLETS)), n('hard', 'Mallet hardness', 'Tone', 0.5, 0, 1),
    n('decay', 'Decay', 'Tone', 1, 0.3, 2), n('tone', 'Tilt EQ', 'Tone', 0, -1, 1), PEDAL,
  ],
  synth: [
    ...REALTIME_HOST, VELCURVE, ...osc('osc1', 'saw', 1), ...osc('osc2', 'off', 0.6), n('wt.pos', 'Wavetable position', 'osc1', 0, 0, 1),
    n('sub.level', 'Sub level', 'Sub / noise', 0, 0, 1), e('sub.wave', 'Sub wave', 'Sub / noise', 'sine', ['sine', 'square']),
    n('noise.level', 'Noise level', 'Sub / noise', 0, 0, 1), n('noise.color', 'Noise colour (Hz)', 'Sub / noise', 8000, 200, 16000, 10),
    n('fm.ratio', 'FM ratio', 'FM', 1, 0.25, 12, 0.01), n('fm.index', 'FM index', 'FM', 0, 0, 12), n('fm.decay', 'FM decay', 'FM', 0, 0, 4),
    n('fm.sustain', 'FM sustain', 'FM', 0.15, 0, 1), e('fm.target', 'FM target', 'FM', 'osc1', ['osc1', 'both']),
    e('filter.type', 'Type', 'Filter', 'lp24', ['lp24', 'lp12', 'hp24', 'hp12', 'bp', 'notch', 'off']), n('filter.cutoff', 'Cutoff (Hz)', 'Filter', 3000, 20, 19000, 1),
    n('filter.res', 'Resonance', 'Filter', 1, 0.1, 25), n('filter.key', 'Key tracking', 'Filter', 0.3, 0, 1), n('filter.env', 'Envelope amount (octaves)', 'Filter', 0, -5, 5),
    n('filter.vel', 'Velocity to cutoff', 'Filter', 0.3, 0, 1), ...env('env1', 0.005, 0.3, 0.7, 0.25), ...env('env2', 0.005, 0.4, 0.2, 0.3),
    ...lfo('lfo1'), ...lfo('lfo2'), ...slot(1), ...slot(2), ...slot(3), ...slot(4),
    // step modulation (a matrix source, "seq") and the arpeggiator (instruments/arp.ts, at playback)
    n('seq.steps', 'Steps', 'Step mod', SEQ_STEPS, 1, SEQ_STEPS, 1), e('seq.rate', 'Step length (beats)', 'Step mod', 0.25, [1, 0.5, 0.25, 0.125]),
    n('seq.glide', 'Glide between steps', 'Step mod', 0, 0, 1), ...Array.from({ length: SEQ_STEPS }, (_, i) => n(`seq.${i + 1}`, `Step ${i + 1}`, 'Step mod', 0, -1, 1)),
    e('arp.mode', 'Mode', 'Arpeggiator', 'off', ARP_MODES), e('arp.rate', 'Rate (beats per step)', 'Arpeggiator', 0.25, ARP_RATES),
    n('arp.oct', 'Octaves', 'Arpeggiator', 1, 1, 4, 1), n('arp.gate', 'Gate', 'Arpeggiator', 0.8, 0.05, 1),
    n('glide', 'Glide time', 'Voices', 0, 0, 1), n('drive', 'Drive', 'Output', 0, 0, 1), n('level', 'Voice level', 'Output', 0.25, 0, 1), n('amp.vel', 'Velocity to level', 'Output', 0.6, 0, 1),
  ],
  organ: [
    ...REALTIME_HOST, ...Array.from({ length: 9 }, (_, i) => n(`db${i + 1}`, ['16\'', '5 1/3\'', '8\'', '4\'', '2 2/3\'', '2\'', '1 3/5\'', '1 1/3\'', '1\''][i], 'Drawbars', i < 3 ? 8 : 0, 0, 8, 1)),
    e('perc', 'Percussion harmonic', 'Percussion', 0, [0, 2, 3]), n('perc.decay', 'Percussion decay', 'Percussion', 0.2, 0.05, 1.5), n('click', 'Key click', 'Character', 0.3, 0, 1),
    n('chiff', 'Pipe chiff', 'Character', 0, 0, 1), n('vib', 'Vibrato', 'Character', 0, 0, 1), n('attack', 'Attack', 'Envelope', 0.004, 0.001, 1, 0.001), n('release', 'Release', 'Envelope', 0.04, 0.005, 3, 0.005),
    n('level', 'Voice level', 'Output', 0.12, 0, 0.5),
  ],
  bowed: [
    ...REALTIME_HOST, VELCURVE, e('model', 'Instrument', 'Body', 'violin', ['violin', 'viola', 'cello', 'bass', 'carnatic', 'section', 'sarangi']),
    n('ensemble', 'Players', 'Ensemble', 1, 1, 6, 1), n('detune', 'Player detune (cents)', 'Ensemble', 7, 0, 25, 0.5), n('attack', 'Attack', 'Bow', 0.08, 0.003, 2, 0.001),
    n('release', 'Release', 'Bow', 0.25, 0.02, 4), n('bow', 'Bow noise', 'Bow', 0.3, 0, 1), n('bright', 'Brightness', 'Bow', 0.5, 0, 1), e('pizz', 'Pizzicato', 'Bow', 0, [0, 1]),
    n('vib', 'Vibrato depth (cents)', 'Vibrato', 14, 0, 50, 0.5), n('vib.rate', 'Vibrato rate', 'Vibrato', 5.4, 2, 9), n('vib.delay', 'Vibrato delay', 'Vibrato', 0.25, 0, 2),
    e('stroke', 'Bow stroke (notes without an articulation)', 'Bow', 'normal', ['normal', 'spiccato', 'tremolo']), n('trem.rate', 'Tremolo speed (strokes/s)', 'Bow', 13, 6, 20, 0.5),
    n('swell', 'Expression swell (held notes)', 'Bow', 0, 0, 1),
    n('portamento', 'Legato slide', 'Voices', 0.05, 0, 0.5, 0.005), n('level', 'Voice level', 'Output', 0.2, 0, 1),
  ],
  wind: [
    ...REALTIME_HOST, VELCURVE, e('model', 'Instrument', 'Tone', 'flute', Object.keys(WINDS)), e('vowel', 'Vowel (choir / voice)', 'Tone', 'aa', ['aa', 'ee', 'oo', 'oh', 'mm']),
    n('breath', 'Breath noise', 'Tone', 0.3, 0, 1), n('bright', 'Brightness', 'Tone', 0.6, 0, 1), n('scoop', 'Attack scoop (cents)', 'Tone', 0, -100, 0, 1),
    n('tongue', 'Tonguing (attack consonant)', 'Envelope', 0, 0, 1),
    n('ensemble', 'Players', 'Ensemble', 1, 1, 6, 1), n('detune', 'Player detune (cents)', 'Ensemble', 8, 0, 25, 0.5),
    n('vib', 'Vibrato depth (cents)', 'Vibrato', 12, 0, 50, 0.5), n('vib.rate', 'Vibrato rate', 'Vibrato', 5.2, 2, 9), n('vib.delay', 'Vibrato delay', 'Vibrato', 0.25, 0, 2),
    n('attack', 'Attack', 'Envelope', 0.05, 0.003, 2, 0.001), n('release', 'Release', 'Envelope', 0.15, 0.01, 4), n('portamento', 'Legato slide', 'Voices', 0.04, 0, 0.5, 0.005),
    n('level', 'Voice level', 'Output', 0.22, 0, 1),
    // the guide voice only (model "guide")
    e('words', 'Sings (words on the notes, the vowel, or swara names)', 'Guide voice', 'words', [...SINGS]), e('lang', 'Words in Latin letters are', 'Guide voice', 'tamil', SUNG_LANGUAGES.map((l) => l.id)),
    n('size', 'Voice size (1 = a man, 1.16 = a woman)', 'Guide voice', 1, 0.8, 1.4),
  ],
  drumkit: [
    n('volume', 'Volume', 'Output', 1, 0, 2), e('kit', 'Kit', 'Kit', 'studio', KITS.map((k) => k.id)), n('kit.tune', 'Kit tuning (semitones)', 'Kit', 0, -12, 12, 0.5),
    n('kit.decay', 'Kit decay', 'Kit', 1, 0.3, 2), n('bus.comp', 'Bus compression', 'Bus', 0.3, 0, 1), n('bus.drive', 'Bus drive', 'Bus', 0.1, 0, 1),
  ],
  // the user's own samples (instruments/sampler.ts); the key and velocity zones live in Patch.zones
  sampler: [
    ...HOST, n('level', 'Level', 'Output', 1, 0, 2), n('poly', 'Polyphony', 'Voices', 32, 1, 64, 1), e('mono', 'Mono / legato', 'Voices', 0, [0, 1]),
    n('glide', 'Glide time', 'Voices', 0, 0, 1), e('oneshot', 'One-shot (ignore note length)', 'Voices', 0, [0, 1]), VELCURVE,
    n('amp.vel', 'Velocity to level', 'Amplitude', 0.7, 0, 1), n('amp.a', 'Attack', 'Amplitude', 0.002, 0.001, 8, 0.001),
    n('amp.d', 'Decay', 'Amplitude', 0.3, 0.005, 8, 0.005), n('amp.s', 'Sustain', 'Amplitude', 1, 0, 1), n('amp.r', 'Release', 'Amplitude', 0.25, 0.005, 10, 0.005),
    e('filter.type', 'Type', 'Filter', 'off', ['off', 'lp12', 'lp24', 'hp12', 'bp']), n('filter.cutoff', 'Cutoff (Hz)', 'Filter', 8000, 20, 19000, 1),
    n('filter.res', 'Resonance', 'Filter', 0.7, 0.1, 20), n('filter.env', 'Envelope amount (octaves)', 'Filter', 0, -5, 5),
    n('filter.key', 'Key tracking', 'Filter', 0, 0, 1), n('filter.vel', 'Velocity to cutoff', 'Filter', 0, 0, 1),
    n('fenv.a', 'Attack', 'Filter envelope', 0.005, 0.001, 8, 0.001), n('fenv.d', 'Decay', 'Filter envelope', 0.3, 0.005, 8, 0.005),
    n('fenv.s', 'Sustain', 'Filter envelope', 0, 0, 1), n('fenv.r', 'Release', 'Filter envelope', 0.3, 0.005, 10, 0.005),
  ],
  // the classic 1.4 voices have no adjustable parameters
  classic: [], 'classic-drums': [], tanpura: [],
};

// every 2.0 engine can run its sound through the instrument effects (amp, cabinet, pedals, delay, reverb: fx/)
for (const [k, list] of Object.entries(ENGINE_PARAMS)) if (list.length) ENGINE_PARAMS[k] = [...list, ...FX_PARAMS];

const PAD_PARAM = /^pad\.[a-z0-9_]+\.(tune|decay|tone|level|pan)$/;
const PAD_RANGE: Record<string, [number, number]> = { tune: [-24, 24], decay: [0.1, 4], tone: [0, 1], level: [0, 2], pan: [-1, 1] };

/** Problems with a patch's parameters: unknown keys (a control that would do nothing), wrong types, out-of-range values. */
export function paramProblems(engine: string, params: Record<string, ParamValue>): string[] {
  const specs = ENGINE_PARAMS[engine];
  if (!specs) return [`unknown engine "${engine}"`];
  const byKey = new Map(specs.map((s) => [s.key, s]));
  const out: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (engine === 'drumkit' && PAD_PARAM.test(k)) {
      const [lo, hi] = PAD_RANGE[k.split('.')[2]];
      if (typeof v !== 'number' || v < lo || v > hi) out.push(`${k}=${v} outside ${lo}..${hi}`);
      continue;
    }
    if (engine === 'classic' && k === 'voice') continue;
    const s = byKey.get(k);
    if (!s) { out.push(`${engine} does not use "${k}"`); continue; }
    if (s.options) { if (!s.options.includes(v)) out.push(`${k}=${v} is not one of ${s.options.join(', ')}`); continue; }
    if (typeof v !== 'number') { out.push(`${k} must be a number`); continue; }
    if ((s.min !== undefined && v < s.min) || (s.max !== undefined && v > s.max)) out.push(`${k}=${v} outside ${s.min}..${s.max}`);
  }
  return out;
}
