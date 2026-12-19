// Mixer edits as pure functions on a project: buses, track stacks, outputs, sends, VCAs and insert effects. Each one
// returns a new project; a change that would close a routing loop throws a RoutingError (see plan.ts), so the store
// never holds a project that Web Audio would silence.
import { newBus, uid, type Bus, type FxSlot, type ParamValue, type Project, type Track } from '../model';
import { buildPlan } from './plan';
import { RACK_BY_TYPE } from './rackspecs';

const checked = (p: Project): Project => { buildPlan(p, { strict: true }); return p; };

const BUS_NAMES: Record<Bus['kind'], string> = { aux: 'Aux', group: 'Stack', vca: 'VCA' };

/** Add a bus; returns the project and the new bus id. */
export function addBus(p: Project, kind: Bus['kind'], name?: string): { project: Project; id: string } {
  const buses = p.buses ?? [];
  const n = buses.filter((b) => b.kind === kind).length + 1;
  const b = newBus(kind, name ?? `${BUS_NAMES[kind]} ${n}`, buses.length);
  return { project: { ...p, buses: [...buses, b] }, id: b.id };
}

/** Remove a bus. What fed it goes to the master; its sends, VCA links, sidechain links and send automation go. */
export function removeBus(p: Project, id: string): Project {
  const unSc = (slots: FxSlot[] | undefined) => slots?.map((s) => (s.params.sc === id ? { ...s, params: { ...s.params, sc: '' } } : s));
  const tracks = p.tracks.map((t) => {
    const automation = { ...t.automation };
    delete automation[`send:${id}`];
    const out: Track = { ...t, automation, ...(t.sends ? { sends: t.sends.filter((s) => s.bus !== id) } : {}), ...(t.inserts ? { inserts: unSc(t.inserts) } : {}) };
    if (out.output === id) delete out.output;
    if (out.vca === id) delete out.vca;
    return out;
  });
  const buses = (p.buses ?? []).filter((b) => b.id !== id).map((b) => ({ ...b, output: b.output === id ? 'master' : b.output, inserts: unSc(b.inserts) ?? [] }));
  const master = p.master.inserts ? { ...p.master, inserts: unSc(p.master.inserts) } : p.master;
  const out: Project = { ...p, tracks, buses, master };
  if (!buses.length) delete out.buses;
  return out;
}

export function renameBus(p: Project, id: string, name: string): Project {
  return { ...p, buses: (p.buses ?? []).map((b) => (b.id === id ? { ...b, name } : b)) };
}

export function updateBus(p: Project, id: string, fn: (b: Bus) => Bus): Project {
  return { ...p, buses: (p.buses ?? []).map((b) => (b.id === id ? fn(b) : b)) };
}

const updTrack = (p: Project, id: string, fn: (t: Track) => Track): Project => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? fn(t) : t)) });

/** Route a track or bus into `target` ('master' or a bus). Throws when that would close a loop. */
export function setOutput(p: Project, from: string, target: string): Project {
  if (p.tracks.some((t) => t.id === from)) {
    return checked(updTrack(p, from, (t) => { const o: Track = { ...t, output: target }; if (target === 'master') delete o.output; return o; }));
  }
  return checked(updateBus(p, from, (b) => ({ ...b, output: target })));
}

/** Add or change a send from a track to an aux bus. Throws when that would close a loop. */
export function setSend(p: Project, trackId: string, bus: string, level: number, pre?: boolean): Project {
  return checked(updTrack(p, trackId, (t) => {
    const sends = [...(t.sends ?? [])];
    const i = sends.findIndex((s) => s.bus === bus);
    const s = { bus, level: Math.max(0, Math.min(1, level)), ...((pre ?? (i >= 0 && sends[i].pre)) ? { pre: true } : {}) };
    if (i >= 0) sends[i] = s; else sends.push(s);
    return { ...t, sends };
  }));
}

export function removeSend(p: Project, trackId: string, bus: string): Project {
  return updTrack(p, trackId, (t) => {
    const automation = { ...t.automation };
    delete automation[`send:${bus}`];
    const o: Track = { ...t, automation, sends: (t.sends ?? []).filter((s) => s.bus !== bus) };
    if (!o.sends!.length) delete o.sends;
    return o;
  });
}

/** Put a track under a VCA bus (or take it out with undefined). */
export function setVca(p: Project, trackId: string, vca: string | undefined): Project {
  return updTrack(p, trackId, (t) => { const o: Track = { ...t, vca }; if (!vca) delete o.vca; return o; });
}

/** A track stack: a new group bus with the tracks routed into it. */
export function makeStack(p: Project, trackIds: string[], name?: string): { project: Project; id: string } {
  const { project, id } = addBus(p, 'group', name);
  let q = project;
  for (const t of trackIds) q = setOutput(q, t, id);
  return { project: q, id };
}

// ---------------------------------------------------------------- insert effects

/** The insert slots of a track, a bus or the master ('master'). */
export function insertsOf(p: Project, owner: string): FxSlot[] {
  if (owner === 'master') return p.master.inserts ?? [];
  return p.tracks.find((t) => t.id === owner)?.inserts ?? p.buses?.find((b) => b.id === owner)?.inserts ?? [];
}

function withInserts(p: Project, owner: string, fn: (s: FxSlot[]) => FxSlot[]): Project {
  if (owner === 'master') return { ...p, master: { ...p.master, inserts: fn(p.master.inserts ?? []) } };
  if (p.tracks.some((t) => t.id === owner)) return updTrack(p, owner, (t) => ({ ...t, inserts: fn(t.inserts ?? []) }));
  return updateBus(p, owner, (b) => ({ ...b, inserts: fn(b.inserts) }));
}

/** Add an insert effect at the end of the chain (or at `at`); returns the project and the slot id. */
export function addInsert(p: Project, owner: string, type: string, params: Record<string, ParamValue> = {}, at?: number): { project: Project; id: string } {
  if (!RACK_BY_TYPE.has(type)) throw new Error(`Unknown effect: ${type}`);
  const slot: FxSlot = { id: uid('fx'), type, on: true, params };
  return { project: withInserts(p, owner, (s) => { const out = [...s]; out.splice(at ?? out.length, 0, slot); return out; }), id: slot.id };
}

export function removeInsert(p: Project, owner: string, slot: string): Project {
  const q = withInserts(p, owner, (s) => s.filter((x) => x.id !== slot));
  // its automation goes with it
  const drop = (a: Record<string, unknown>) => Object.fromEntries(Object.entries(a).filter(([k]) => !k.startsWith(`fx:${slot}:`)));
  if (owner === 'master') return q.master.automation ? { ...q, master: { ...q.master, automation: drop(q.master.automation) as Project['master']['automation'] } } : q;
  if (q.tracks.some((t) => t.id === owner)) return updTrack(q, owner, (t) => ({ ...t, automation: drop(t.automation) as Track['automation'] }));
  return updateBus(q, owner, (b) => ({ ...b, automation: drop(b.automation) as Bus['automation'] }));
}

export function moveInsert(p: Project, owner: string, slot: string, by: number): Project {
  return withInserts(p, owner, (s) => {
    const i = s.findIndex((x) => x.id === slot), j = i + by;
    if (i < 0 || j < 0 || j >= s.length) return s;
    const out = [...s];
    [out[i], out[j]] = [out[j], out[i]];
    return out;
  });
}

export function toggleInsert(p: Project, owner: string, slot: string, on: boolean): Project {
  return withInserts(p, owner, (s) => s.map((x) => (x.id === slot ? { ...x, on } : x)));
}

/** Set one parameter of an insert. Choosing a sidechain source that would close a loop throws. */
export function setInsertParam(p: Project, owner: string, slot: string, key: string, value: ParamValue): Project {
  const q = withInserts(p, owner, (s) => s.map((x) => (x.id === slot ? { ...x, params: { ...x.params, [key]: value } } : x)));
  return key === 'sc' ? checked(q) : q;
}
