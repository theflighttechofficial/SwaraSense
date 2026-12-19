// Effects rack: the insert effects a track, bus or the master can run, as plain data (no Web Audio here, so the
// parameter registry and the tests can read it). The eleven pedalboard units of the 2.0 instruments are rack effects
// too, with the same parameters (their keys without the "fx.<unit>." prefix). Built in src/studio/mix/rack.ts.
import type { ParamSpec } from '../instruments/params';
import type { FxSlot, ParamValue } from '../model';
import { FX_HELP, FX_PARAMS, FX_TITLES, FX_UNITS, type FxUnit } from '../fx/specs';

export interface RackParam extends ParamSpec {
  /** follows automation (the value drives an AudioParam); other changes rebuild the effect */
  auto?: boolean;
  /** shown in a unit, e.g. dB, Hz, s */
  unit?: string;
}

export interface RackType {
  type: string;
  name: string;
  help: string;
  group: 'EQ and filter' | 'Dynamics' | 'Space' | 'Colour' | 'Modulation' | 'Pedals';
  params: RackParam[];
  /** takes a sidechain input (param `sc`: the track or bus it listens to) */
  sidechain?: boolean;
}

const n = (key: string, label: string, def: number, min: number, max: number, step: number, unit?: string, auto = true): RackParam => ({ key, label, group: '', def, min, max, step, ...(unit ? { unit } : {}), ...(auto ? { auto } : {}) });
const e = (key: string, label: string, def: string | number, options: (string | number)[]): RackParam => ({ key, label, group: '', def, options });

export const EQ_BAND_TYPES = ['hp', 'lowshelf', 'peak', 'highshelf', 'lp', 'notch'];
const EQ_DEFAULTS: [string, number, number][] = [['hp', 40, 0], ['lowshelf', 100, 1], ['peak', 250, 1], ['peak', 600, 1], ['peak', 1500, 1], ['peak', 4000, 1], ['highshelf', 9000, 1], ['lp', 18000, 0]];

const eqParams: RackParam[] = EQ_DEFAULTS.flatMap(([type, freq, on], i) => {
  const b = `b${i + 1}`;
  return [
    e(`${b}.on`, `Band ${i + 1} on`, on, [0, 1]), e(`${b}.type`, `Band ${i + 1} shape`, type, EQ_BAND_TYPES),
    n(`${b}.freq`, `Band ${i + 1} frequency`, freq, 20, 20000, 1, 'Hz'), n(`${b}.gain`, `Band ${i + 1} gain`, 0, -24, 24, 0.1, 'dB'),
    n(`${b}.q`, `Band ${i + 1} Q`, type === 'peak' ? 1 : 0.707, 0.1, 18, 0.01),
  ];
});

const SC = e('sc', 'Sidechain from', '', ['']);

export const RACK_TYPES: RackType[] = [
  { type: 'eq8', name: 'Parametric EQ', group: 'EQ and filter', help: 'Eight bands: low and high cut, shelves and bells, with frequency, gain and Q for each', params: [...eqParams, n('out', 'Output', 0, -24, 12, 0.1, 'dB')] },
  {
    type: 'comp', name: 'Compressor', group: 'Dynamics', sidechain: true,
    help: 'Evens out the level. With a sidechain it ducks under another track (bass under the kick, music under a voice)',
    params: [n('threshold', 'Threshold', -18, -60, 0, 0.5, 'dB'), n('ratio', 'Ratio', 3, 1, 20, 0.1, ':1', false), n('attack', 'Attack', 0.01, 0.001, 0.2, 0.001, 's', false),
      n('release', 'Release', 0.15, 0.02, 1.5, 0.01, 's', false), n('knee', 'Knee', 6, 0, 30, 0.5, 'dB', false), n('makeup', 'Make-up', 0, -12, 24, 0.1, 'dB'), SC,
      n('schp', 'Sidechain low cut', 0, 0, 500, 1, 'Hz', false)],
  },
  {
    type: 'mbcomp', name: 'Multiband compressor', group: 'Dynamics',
    help: 'Splits the sound into low, middle and high bands (Linkwitz-Riley crossovers) and compresses each on its own',
    params: [n('x1', 'Low / mid crossover', 200, 40, 1000, 1, 'Hz', false), n('x2', 'Mid / high crossover', 2500, 800, 12000, 1, 'Hz', false),
      ...(['lo', 'mid', 'hi'] as const).flatMap((b) => [n(`${b}.threshold`, `${b === 'lo' ? 'Low' : b === 'mid' ? 'Mid' : 'High'} threshold`, -20, -60, 0, 0.5, 'dB'),
        n(`${b}.ratio`, `${b === 'lo' ? 'Low' : b === 'mid' ? 'Mid' : 'High'} ratio`, 2, 1, 20, 0.1, ':1', false), n(`${b}.gain`, `${b === 'lo' ? 'Low' : b === 'mid' ? 'Mid' : 'High'} gain`, 0, -18, 18, 0.1, 'dB')]),
      n('attack', 'Attack', 0.01, 0.001, 0.2, 0.001, 's', false), n('release', 'Release', 0.15, 0.02, 1.5, 0.01, 's', false)],
  },
  {
    type: 'deess', name: 'De-esser', group: 'Dynamics',
    help: 'Turns down sharp "s" and "sh" sounds: only the band above the frequency is compressed',
    params: [n('freq', 'Frequency', 6500, 2000, 12000, 10, 'Hz', false), n('threshold', 'Threshold', -30, -60, 0, 0.5, 'dB'), n('ratio', 'Strength', 6, 1, 20, 0.1, ':1', false)],
  },
  {
    type: 'gate', name: 'Noise gate', group: 'Dynamics', sidechain: true,
    help: 'Closes on quiet parts (bleed, hiss, breaths). With a sidechain it opens only when another track plays',
    params: [n('threshold', 'Threshold', -45, -80, 0, 0.5, 'dB', false), n('range', 'Range', -60, -90, 0, 1, 'dB', false), n('release', 'Release', 0.08, 0.005, 1, 0.005, 's', false), SC],
  },
  {
    type: 'transient', name: 'Transient shaper', group: 'Dynamics',
    help: 'Makes attacks punchier or softer, and sustains longer or shorter, whatever the level',
    params: [n('attack', 'Attack', 0, -1, 1, 0.01), n('sustain', 'Sustain', 0, -1, 1, 0.01), n('out', 'Output', 0, -18, 12, 0.1, 'dB')],
  },
  {
    type: 'convrev', name: 'Convolution reverb', group: 'Space',
    help: 'A real convolution reverb on impulse responses generated in SwaraSense (room, hall, plate, spring)',
    params: [e('type', 'Space', 'hall', ['room', 'hall', 'plate', 'spring']), n('decay', 'Decay', 2.2, 0.2, 8, 0.05, 's', false), n('predelay', 'Pre-delay', 0.02, 0, 0.2, 0.001, 's', false),
      n('tone', 'Tone', 0.5, 0, 1, 0.01, '', false), n('mix', 'Mix', 0.3, 0, 1, 0.01), n('width', 'Width', 1, 0, 2, 0.01)],
  },
  {
    type: 'echo', name: 'Tempo delay', group: 'Space',
    help: 'Echoes in time with the song, with a wet/dry mix (set the mix to 100% on an aux bus)',
    params: [e('sync', 'Time (beats)', 0.75, [0.25, 0.5, 0.75, 1, 1.5, 2]), n('feedback', 'Feedback', 0.35, 0, 0.9, 0.01, '', false), n('tone', 'Tone', 4500, 500, 12000, 10, 'Hz', false),
      e('pingpong', 'Ping-pong', 1, [0, 1]), n('mix', 'Mix', 0.3, 0, 1, 0.01)],
  },
  {
    type: 'sat', name: 'Tape and saturation', group: 'Colour',
    help: 'Warmth and density from tape, valve or transistor saturation, level-matched so it changes the tone, not the loudness',
    params: [e('kind', 'Character', 'tape', ['tape', 'tube', 'transistor']), n('drive', 'Drive', 0.4, 0, 1, 0.01, '', false), n('tone', 'Tone', 0.5, 0, 1, 0.01, '', false), n('mix', 'Mix', 1, 0, 1, 0.01), n('out', 'Output', 0, -18, 12, 0.1, 'dB')],
  },
  {
    type: 'imager', name: 'Stereo imager', group: 'Space',
    help: 'Narrows or widens the stereo image (mid/side), and can keep the low end in mono',
    params: [n('width', 'Width', 1, 0, 2, 0.01), n('monoBelow', 'Mono below', 0, 0, 500, 1, 'Hz', false)],
  },
  ...FX_UNITS.map((u): RackType => ({
    type: u, name: FX_TITLES[u], help: FX_HELP[u], group: u === 'reverb' || u === 'delay' ? 'Space' : u === 'comp' ? 'Dynamics' : u === 'chorus' || u === 'phaser' || u === 'trem' || u === 'rotary' ? 'Modulation' : 'Pedals',
    params: FX_PARAMS.filter((s) => s.group === `fx:${u}` && !s.key.endsWith('.on')).map((s) => ({ ...s, key: s.key.slice(`fx.${u}.`.length), group: '' })),
  })).map((t) => (t.type === 'comp' ? { ...t, type: 'pedalcomp', name: 'Compressor pedal' } : t)),
];

export const RACK_BY_TYPE = new Map(RACK_TYPES.map((t) => [t.type, t]));

/** The pedalboard unit behind a rack type, if it is one. */
export function pedalUnit(type: string): FxUnit | null {
  if (type === 'pedalcomp') return 'comp';
  return type !== 'comp' && (FX_UNITS as readonly string[]).includes(type) ? (type as FxUnit) : null;
}

/** A slot's parameter, falling back to the default. */
export function slotValue(slot: Pick<FxSlot, 'type' | 'params'>, key: string): ParamValue {
  const v = slot.params[key];
  if (v !== undefined) return v;
  return RACK_BY_TYPE.get(slot.type)?.params.find((p) => p.key === key)?.def ?? 0;
}
export const slotNum = (slot: Pick<FxSlot, 'type' | 'params'>, key: string): number => { const v = slotValue(slot, key); return typeof v === 'number' ? v : Number(v) || 0; };
export const slotStr = (slot: Pick<FxSlot, 'type' | 'params'>, key: string): string => String(slotValue(slot, key));

/** Parameters of a slot that automation can drive. */
export function autoParams(type: string): RackParam[] {
  return RACK_BY_TYPE.get(type)?.params.filter((p) => p.auto) ?? [];
}

/**
 * What must stay the same for a built effect to be kept when a slot changes: everything but the automatable values,
 * which are set on the running nodes instead.
 */
export function slotShape(slot: FxSlot): string {
  const auto = new Set(autoParams(slot.type).map((p) => p.key));
  const keys = Object.keys(slot.params).filter((k) => !auto.has(k)).sort();
  return `${slot.id}:${slot.type}:${slot.on ? 1 : 0}:${keys.map((k) => `${k}=${slot.params[k]}`).join(',')}`;
}

/** Seconds until a tempo delay's echoes are 60 dB down. */
export function echoTail(s: Pick<FxSlot, 'type' | 'params'>, bpm: number): number {
  const t = Math.min(2.5, (slotNum(s, 'sync') * 60) / Math.max(20, bpm));
  const fb = Math.min(0.9, slotNum(s, 'feedback'));
  return fb > 0.01 ? Math.min(20, (t * Math.log(1e-3)) / Math.log(fb)) : t;
}

/** Seconds of sound an insert chain keeps making after its input stops (reverb and delay tails). */
export function rackTail(slots: FxSlot[] | undefined, bpm: number, fxTail: (P: Record<string, unknown>, bpm: number) => number): number {
  let tail = 0;
  for (const s of slots ?? []) {
    if (!s.on) continue;
    if (s.type === 'convrev') tail += slotNum(s, 'decay') + slotNum(s, 'predelay');
    if (s.type === 'echo') tail += echoTail(s, bpm);
    const u = pedalUnit(s.type);
    if (u === 'delay' || u === 'reverb') {
      const P: Record<string, unknown> = { [`fx.${u}.on`]: 1 };
      for (const [k, v] of Object.entries(s.params)) P[`fx.${u}.${k}`] = v;
      tail += fxTail(P, bpm);
    }
  }
  return tail;
}
