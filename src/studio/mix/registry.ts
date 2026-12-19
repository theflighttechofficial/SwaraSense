// Parameter registry: a stable id for every parameter automation can drive, on every track, bus and the master.
// Ids (the keys of Track.automation, Bus.automation and MasterMix.automation, as model.ts documents them):
//   volume, pan                    fader and pan
//   send:<bus>                     a send level; send:room and send:echo are the old reverb and echo sends
//   eq.low, eq.mid, eq.high        the channel EQ (dB)
//   comp.threshold                 the channel compressor (dB)
//   width                          stereo width (0 mono, 1 as recorded, 2 wide)
//   inst:cut, inst:res, inst:wt, inst:fm   synth macros: filter cutoff (octaves), resonance, wavetable, FM depth
//   fx:<slot>:<param>              an insert effect's parameter (src/studio/mix/rackspecs.ts marks which ones)
// The ids never change once written: a renamed bus or effect keeps its id, so automation follows it.
import type { AutoPoint, Bus, FxSlot, Project, Track } from '../model';
import { ECHO, RETURN_NAMES, ROOM } from './plan';
import { autoParams, RACK_BY_TYPE, slotNum } from './rackspecs';

export interface AutoParam {
  id: string;
  label: string;
  group: string;
  min: number;
  max: number;
  /** the value without automation (the mixer setting) */
  value: number;
  unit?: string;
}

export type Owner = { kind: 'track'; t: Track } | { kind: 'bus'; b: Bus } | { kind: 'master' };

function fxParams(slots: FxSlot[] | undefined): AutoParam[] {
  return (slots ?? []).flatMap((s) => {
    const spec = RACK_BY_TYPE.get(s.type);
    return autoParams(s.type).map((q) => ({ id: `fx:${s.id}:${q.key}`, label: `${spec?.name ?? s.type}: ${q.label}`, group: 'Effects', min: q.min ?? 0, max: q.max ?? 1, value: slotNum(s, q.key), ...(q.unit ? { unit: q.unit } : {}) }));
  });
}

/** Every automatable parameter of a track, bus or the master, in a fixed order. */
export function automatable(p: Project, owner: Owner): AutoParam[] {
  if (owner.kind === 'master') {
    const M = p.master;
    return [
      { id: 'volume', label: 'Volume', group: 'Channel', min: 0, max: 1.5, value: M.volume },
      { id: 'eq.low', label: 'EQ low', group: 'Channel', min: -12, max: 12, value: M.eq.low, unit: 'dB' },
      { id: 'eq.mid', label: 'EQ mid', group: 'Channel', min: -12, max: 12, value: M.eq.mid, unit: 'dB' },
      { id: 'eq.high', label: 'EQ high', group: 'Channel', min: -12, max: 12, value: M.eq.high, unit: 'dB' },
      ...fxParams(M.inserts),
    ];
  }
  if (owner.kind === 'bus') {
    const b = owner.b;
    if (b.kind === 'vca') return [{ id: 'volume', label: 'VCA level', group: 'Channel', min: 0, max: 1.5, value: b.volume }];
    return [
      { id: 'volume', label: 'Volume', group: 'Channel', min: 0, max: 1.5, value: b.volume },
      { id: 'pan', label: 'Pan', group: 'Channel', min: -1, max: 1, value: b.pan },
      ...fxParams(b.inserts),
    ];
  }
  const t = owner.t, m = t.mix;
  const busName = (id: string) => (p.buses ?? []).find((b) => b.id === id)?.name ?? id;
  const out: AutoParam[] = [
    { id: 'volume', label: 'Volume', group: 'Channel', min: 0, max: 1.5, value: m.volume },
    { id: 'pan', label: 'Pan', group: 'Channel', min: -1, max: 1, value: m.pan },
    { id: `send:${ROOM}`, label: `Send: ${RETURN_NAMES[ROOM]} (reverb)`, group: 'Sends', min: 0, max: 1, value: m.reverb },
    { id: `send:${ECHO}`, label: `Send: ${RETURN_NAMES[ECHO]} (delay)`, group: 'Sends', min: 0, max: 1, value: m.delay },
    ...(t.sends ?? []).map((s) => ({ id: `send:${s.bus}`, label: `Send: ${busName(s.bus)}`, group: 'Sends', min: 0, max: 1, value: s.level })),
    { id: 'eq.low', label: 'EQ low', group: 'Channel', min: -15, max: 15, value: m.eq.low, unit: 'dB' },
    { id: 'eq.mid', label: 'EQ mid', group: 'Channel', min: -15, max: 15, value: m.eq.mid, unit: 'dB' },
    { id: 'eq.high', label: 'EQ high', group: 'Channel', min: -15, max: 15, value: m.eq.high, unit: 'dB' },
    { id: 'comp.threshold', label: 'Compressor threshold', group: 'Channel', min: -50, max: 0, value: m.comp.on ? m.comp.threshold : 0, unit: 'dB' },
    { id: 'width', label: 'Stereo width', group: 'Channel', min: 0, max: 2, value: t.mono ? 0 : t.width ?? 1 },
  ];
  if (t.patch?.engine === 'synth') {
    out.push(
      { id: 'inst:cut', label: 'Synth: filter cutoff', group: 'Instrument', min: -4, max: 4, value: 0, unit: 'oct' },
      { id: 'inst:res', label: 'Synth: resonance', group: 'Instrument', min: 0, max: 20, value: 0 },
      { id: 'inst:wt', label: 'Synth: wavetable position', group: 'Instrument', min: 0, max: 1, value: 0 },
      { id: 'inst:fm', label: 'Synth: FM depth', group: 'Instrument', min: 0, max: 4, value: 0 },
    );
  }
  return [...out, ...fxParams(t.inserts)];
}

/** One automatable parameter by id, or undefined. */
export function paramById(p: Project, owner: Owner, id: string): AutoParam | undefined {
  return automatable(p, owner).find((a) => a.id === id);
}

/** Automation lanes of an owner that hold points, with the parameter they drive (lanes for removed parameters are skipped). */
export function activeLanes(p: Project, owner: Owner): [AutoParam, AutoPoint[]][] {
  const auto = owner.kind === 'track' ? owner.t.automation : owner.kind === 'bus' ? owner.b.automation : p.master.automation ?? {};
  const params = automatable(p, owner);
  return params.filter((a) => (auto[a.id]?.length ?? 0) > 0).map((a) => [a, auto[a.id]]);
}
