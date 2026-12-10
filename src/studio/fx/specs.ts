// Instrument effects: the amp, speaker cabinet and pedals that any 2.0 instrument can run its sound through.
// Their settings are ordinary patch parameters ("fx.<unit>.<param>"), so presets, user presets, undo, the sound
// browser and the instrument editor treat them like every other parameter, and the sample renderers ignore them
// (changing an effect never re-renders a piano or guitar). The chain order is fixed, as on a typical pedalboard:
// compressor, auto-wah, drive, amp, cabinet, chorus, phaser, tremolo, rotary speaker, delay, reverb.
import type { ParamSpec } from '../instruments/params';

export const FX_UNITS = ['comp', 'wah', 'drive', 'amp', 'cab', 'chorus', 'phaser', 'trem', 'rotary', 'delay', 'reverb'] as const;
export type FxUnit = typeof FX_UNITS[number];

export const FX_TITLES: Record<FxUnit, string> = {
  comp: 'Compressor', wah: 'Auto-wah', drive: 'Drive', amp: 'Amp', cab: 'Cabinet', chorus: 'Chorus', phaser: 'Phaser',
  trem: 'Tremolo / auto-pan', rotary: 'Rotary speaker', delay: 'Delay', reverb: 'Reverb',
};

export const FX_HELP: Record<FxUnit, string> = {
  comp: 'Evens out the level and lengthens sustain (a compressor pedal)',
  wah: 'A resonant filter that opens as you play harder (envelope filter)',
  drive: 'Overdrive, distortion or fuzz pedal: a wave shaper with tone and level',
  amp: 'Preamp distortion, tone stack and power-amp saturation',
  cab: 'Speaker cabinet and microphone: the band-limited sound of a guitar or bass speaker',
  chorus: 'Two modulated delay lines, one per side, for a wide shimmering sound',
  phaser: 'Sweeping all-pass notches with feedback',
  trem: 'Volume modulation, or stereo auto-pan as on a suitcase electric piano',
  rotary: 'Rotating horn and drum: Doppler pitch, amplitude and pan movement (organ speaker)',
  delay: 'Echoes: mono, ping-pong across the stereo field, or tape with wow and saturation',
  reverb: 'Generated room, hall, plate or spring reverb (convolution)',
};

export const DRIVE_TYPES = ['overdrive', 'distortion', 'fuzz'];
export const AMP_MODELS = ['clean', 'crunch', 'lead', 'bass'];
export const CAB_TYPES = ['1x12', '2x12', '4x12', 'bass410'];
export const DELAY_MODES = ['mono', 'pingpong', 'tape'];
export const REVERB_TYPES = ['room', 'hall', 'plate', 'spring'];
/** Delay times as fractions of a beat (0 = use the time in seconds): 1/16, dotted 1/16, 1/8, dotted 1/8, 1/4, dotted 1/4, 1/2. */
export const DELAY_SYNC = [0, 0.25, 0.375, 0.5, 0.75, 1, 1.5, 2];
export const TREM_SYNC = [0, 0.25, 0.5, 1, 2];

const group = (u: FxUnit) => `fx:${u}`;
const n = (u: FxUnit, key: string, label: string, def: number, min: number, max: number, step = 0.01): ParamSpec => ({ key: `fx.${u}.${key}`, label, group: group(u), def, min, max, step });
const e = (u: FxUnit, key: string, label: string, def: string | number, options: (string | number)[]): ParamSpec => ({ key: `fx.${u}.${key}`, label, group: group(u), def, options });
const on = (u: FxUnit) => e(u, 'on', 'On', 0, [0, 1]);

export const FX_PARAMS: ParamSpec[] = [
  on('comp'), n('comp', 'sustain', 'Sustain', 0.5, 0, 1), n('comp', 'attack', 'Attack (s)', 0.01, 0.001, 0.1, 0.001), n('comp', 'level', 'Level (dB)', 0, -12, 12, 0.5),
  on('wah'), n('wah', 'sens', 'Sensitivity', 0.5, 0, 1), n('wah', 'freq', 'Base frequency (Hz)', 350, 150, 2000, 1), n('wah', 'q', 'Resonance', 5, 0.7, 15, 0.1),
  n('wah', 'mix', 'Mix', 1, 0, 1),
  on('drive'), e('drive', 'type', 'Type', 'overdrive', DRIVE_TYPES), n('drive', 'gain', 'Drive', 0.5, 0, 1), n('drive', 'tone', 'Tone', 0.5, 0, 1),
  n('drive', 'level', 'Level (dB)', 0, -18, 12, 0.5),
  on('amp'), e('amp', 'model', 'Model', 'clean', AMP_MODELS), n('amp', 'gain', 'Gain', 0.3, 0, 1), n('amp', 'bass', 'Bass', 0.5, 0, 1),
  n('amp', 'mid', 'Middle', 0.5, 0, 1), n('amp', 'treble', 'Treble', 0.5, 0, 1), n('amp', 'presence', 'Presence', 0.5, 0, 1), n('amp', 'master', 'Master', 0.5, 0, 1),
  on('cab'), e('cab', 'type', 'Speakers', '2x12', CAB_TYPES), n('cab', 'mic', 'Mic position (edge to centre)', 0.5, 0, 1),
  on('chorus'), n('chorus', 'rate', 'Rate (Hz)', 0.8, 0.05, 5), n('chorus', 'depth', 'Depth', 0.5, 0, 1), n('chorus', 'mix', 'Mix', 0.5, 0, 1),
  on('phaser'), n('phaser', 'rate', 'Rate (Hz)', 0.4, 0.05, 5), n('phaser', 'depth', 'Depth', 0.6, 0, 1), n('phaser', 'feedback', 'Feedback', 0.4, 0, 0.9),
  n('phaser', 'mix', 'Mix', 0.5, 0, 1),
  on('trem'), n('trem', 'rate', 'Rate (Hz)', 5, 0.3, 15), e('trem', 'sync', 'Tempo sync (beats per cycle, 0 = free)', 0, TREM_SYNC), n('trem', 'depth', 'Depth', 0.5, 0, 1),
  e('trem', 'shape', 'Shape', 'sine', ['sine', 'triangle', 'square']), e('trem', 'stereo', 'Auto-pan (stereo)', 0, [0, 1]),
  on('rotary'), e('rotary', 'speed', 'Speed', 'slow', ['slow', 'fast']), n('rotary', 'depth', 'Depth', 0.6, 0, 1), n('rotary', 'horn', 'Horn / drum balance', 0.5, 0, 1),
  on('delay'), e('delay', 'mode', 'Mode', 'mono', DELAY_MODES), n('delay', 'time', 'Time (s)', 0.35, 0.02, 2, 0.005),
  e('delay', 'sync', 'Tempo sync (beats, 0 = use the time)', 0, DELAY_SYNC), n('delay', 'feedback', 'Feedback', 0.35, 0, 0.95), n('delay', 'tone', 'Tone', 0.5, 0, 1),
  n('delay', 'mix', 'Mix', 0.3, 0, 1),
  on('reverb'), e('reverb', 'type', 'Type', 'room', REVERB_TYPES), n('reverb', 'decay', 'Decay (s)', 1.5, 0.2, 8, 0.05), n('reverb', 'tone', 'Tone', 0.5, 0, 1),
  n('reverb', 'predelay', 'Pre-delay (s)', 0.01, 0, 0.2, 0.001), n('reverb', 'mix', 'Mix', 0.25, 0, 1),
];

const DEFAULTS = new Map(FX_PARAMS.map((s) => [s.key, s.def]));

/** An effect setting, falling back to its default. */
export function fxNum(P: Record<string, unknown>, key: string): number {
  const v = P[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : (DEFAULTS.get(key) as number);
}
export function fxStr(P: Record<string, unknown>, key: string): string {
  const v = P[key];
  return typeof v === 'string' ? v : String(DEFAULTS.get(key));
}

/** The units switched on in a patch, in chain order. */
export function fxActive(P: Record<string, unknown>): FxUnit[] {
  return FX_UNITS.filter((u) => P[`fx.${u}.on`] === 1);
}

/** Delay time in seconds: the synced fraction of a beat at `bpm`, or the free time. */
export function delayTime(P: Record<string, unknown>, bpm: number): number {
  const sync = fxNum(P, 'fx.delay.sync');
  const t = sync > 0 ? (sync * 60) / Math.max(20, bpm) : fxNum(P, 'fx.delay.time');
  return Math.max(0.02, Math.min(2.5, t));
}

/** Tremolo rate in Hz: one cycle per `sync` beats at `bpm`, or the free rate. */
export function tremRate(P: Record<string, unknown>, bpm: number): number {
  const sync = fxNum(P, 'fx.trem.sync');
  return sync > 0 ? Math.max(20, bpm) / 60 / sync : fxNum(P, 'fx.trem.rate');
}

/** Seconds the effects keep sounding after the instrument stops (delay echoes down to -60 dB plus the reverb). */
export function fxTail(P: Record<string, unknown>, bpm = 120): number {
  let tail = 0;
  if (P['fx.delay.on'] === 1) {
    const t = delayTime(P, bpm);
    const fb = fxNum(P, 'fx.delay.feedback') * (fxStr(P, 'fx.delay.mode') === 'tape' ? 0.92 : 1);
    tail += fb > 0.01 ? Math.min(20, (t * Math.log(1e-3)) / Math.log(fb)) : t;
  }
  if (P['fx.reverb.on'] === 1) tail += fxNum(P, 'fx.reverb.decay') + fxNum(P, 'fx.reverb.predelay');
  return tail;
}
