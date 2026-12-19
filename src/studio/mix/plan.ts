// AudioGraphPlan: the mixer's routing as plain data, built from a project. Live playback and the offline render build
// their Web Audio graphs from the same plan (engine.ts), so routing can be tested without audio.
//
// Nodes: every track, every bus (aux buses fed by sends, group buses that tracks route their output into, and VCA
// buses that only scale the faders of their member tracks), the two built-in returns fed by the old reverb and echo
// sends (Room and Echo), and the master. Edges: a node's output, its sends, and sidechain sources (a compressor or
// gate on one node listening to another). A topological sort finds routing loops, sidechains included: Web Audio
// silences a loop, so a loop is refused with a message that names it.
import type { FxSlot, Project } from '../model';

/** The built-in returns that the old per-track reverb and echo sends feed (the Room and Echo of the master strip). */
export const ROOM = 'room';
export const ECHO = 'echo';
export const RETURN_NAMES: Record<string, string> = { [ROOM]: 'Room', [ECHO]: 'Echo' };

export type NodeKind = 'track' | 'aux' | 'group' | 'vca' | 'return' | 'master';

export interface PlanSend {
  to: string;
  level: number;
  /** taken before the fader (a cue or a send that stays when the track fades) */
  pre: boolean;
  /** automation key of the send level */
  key: string;
}

export interface PlanNode {
  id: string;
  name: string;
  kind: NodeKind;
  /** where its audio goes: 'master' or a bus id; null for the master and for VCA buses */
  output: string | null;
  sends: PlanSend[];
  /** insert effects that are switched on, in order */
  inserts: FxSlot[];
  /** sidechain inputs: the insert slot and the node it listens to */
  sidechains: { slot: string; from: string }[];
  /** the VCA bus that scales this track's fader */
  vca?: string;
}

export interface AudioGraphPlan {
  nodes: Record<string, PlanNode>;
  /** every node, sources before what they feed */
  order: string[];
  /** tracks and buses that sound, after mute and solo (through buses and VCAs) */
  audible: Set<string>;
  /** linear gain a VCA adds to each track (1 when it has none) */
  vcaGain: Record<string, number>;
  /** connections left out because they would close a loop (when the plan was not built strictly) */
  dropped: string[];
}

export class RoutingError extends Error {
  readonly loop: string[];
  constructor(loop: string[], names: string[]) {
    super(`Routing loop: ${names.join(' → ')}. Web Audio would silence it, so it was not made.`);
    this.name = 'RoutingError';
    this.loop = loop;
  }
}

type Edge = { from: string; to: string; kind: 'output' | 'send' | 'sidechain'; slot?: string };

/** Tracks and buses that sound. A soloed bus or VCA solos the tracks that reach it; a muted VCA mutes its tracks. */
export function audibleIds(p: Project): Set<string> {
  const buses = new Map((p.buses ?? []).map((b) => [b.id, b]));
  const anySolo = p.tracks.some((t) => t.mix.solo) || (p.buses ?? []).some((b) => b.solo);
  const out = new Set<string>();
  for (const b of p.buses ?? []) if (!b.mute) out.add(b.id);
  for (const t of p.tracks) {
    const vca = t.vca ? buses.get(t.vca) : undefined;
    const vcaOn = vca?.kind === 'vca';
    if (t.mix.mute || (vcaOn && vca!.mute)) continue;
    if (!anySolo) { out.add(t.id); continue; }
    let solo = t.mix.solo || (vcaOn && vca!.solo);
    // along its output chain, and the aux buses it sends to
    let cur = t.output;
    for (let guard = 0; !solo && cur && cur !== 'master' && guard < 64; guard++) {
      const b = buses.get(cur);
      if (!b) break;
      solo = b.solo;
      cur = b.output;
    }
    if (!solo) solo = (t.sends ?? []).some((s) => buses.get(s.bus)?.solo);
    if (solo) out.add(t.id);
  }
  return out;
}

/**
 * The plan for a project. With `strict`, a routing loop throws a RoutingError; otherwise the connection that would
 * close it is left out (an output falls back to the master) and listed in `dropped`, so a project that was saved
 * with a loop still plays.
 */
export function buildPlan(p: Project, opts: { strict?: boolean } = {}): AudioGraphPlan {
  const buses = p.buses ?? [];
  const busById = new Map(buses.map((b) => [b.id, b]));
  const nodes: Record<string, PlanNode> = {};
  const audioBus = (id: string | undefined) => { const b = id ? busById.get(id) : undefined; return b && b.kind !== 'vca' ? b : undefined; };
  const exists = (id: string) => p.tracks.some((t) => t.id === id) || !!audioBus(id);
  const scOf = (owner: string, slots: FxSlot[]) => slots.filter((s) => typeof s.params.sc === 'string' && s.params.sc !== '' && s.params.sc !== owner && exists(s.params.sc as string))
    .map((s) => ({ slot: s.id, from: s.params.sc as string }));
  const on = (slots: FxSlot[] | undefined) => (slots ?? []).filter((s) => s.on);

  nodes.master = { id: 'master', name: 'Master', kind: 'master', output: null, sends: [], inserts: on(p.master.inserts), sidechains: scOf('master', on(p.master.inserts)) };
  for (const r of [ROOM, ECHO]) nodes[r] = { id: r, name: RETURN_NAMES[r], kind: 'return', output: 'master', sends: [], inserts: [], sidechains: [] };
  for (const t of p.tracks) {
    const out = audioBus(t.output);
    const sends: PlanSend[] = [
      { to: ROOM, level: t.mix.reverb, pre: false, key: `send:${ROOM}` },
      { to: ECHO, level: t.mix.delay, pre: false, key: `send:${ECHO}` },
      ...(t.sends ?? []).filter((s) => audioBus(s.bus)?.kind === 'aux').map((s) => ({ to: s.bus, level: s.level, pre: !!s.pre, key: `send:${s.bus}` })),
    ];
    const vca = t.vca && busById.get(t.vca)?.kind === 'vca' ? t.vca : undefined;
    nodes[t.id] = { id: t.id, name: t.name, kind: 'track', output: out ? out.id : 'master', sends, inserts: on(t.inserts), sidechains: scOf(t.id, on(t.inserts)), ...(vca ? { vca } : {}) };
  }
  for (const b of buses) {
    const out = b.kind === 'vca' ? null : audioBus(b.output)?.id ?? 'master';
    nodes[b.id] = { id: b.id, name: b.name, kind: b.kind, output: out, sends: [], inserts: b.kind === 'vca' ? [] : on(b.inserts), sidechains: b.kind === 'vca' ? [] : scOf(b.id, on(b.inserts)) };
  }

  // edges in a fixed order: outputs, then sends, then sidechains, node by node in project order
  const ids = [...p.tracks.map((t) => t.id), ...buses.map((b) => b.id), ROOM, ECHO, 'master'];
  const edges: Edge[] = [];
  for (const id of ids) { const n = nodes[id]; if (n.output) edges.push({ from: id, to: n.output, kind: 'output' }); }
  for (const id of ids) for (const s of nodes[id].sends) edges.push({ from: id, to: s.to, kind: 'send' });
  for (const id of ids) for (const sc of nodes[id].sidechains) edges.push({ from: sc.from, to: id, kind: 'sidechain', slot: sc.slot });

  // add the edges one by one; one that would close a loop is refused (strict) or left out
  const adj = new Map<string, string[]>(ids.map((id) => [id, []]));
  const path = (from: string, to: string): string[] | null => {
    // a path from `from` to `to` along the edges kept so far (depth first, in a fixed order)
    const seen = new Set<string>();
    const walk = (cur: string): string[] | null => {
      if (cur === to) return [cur];
      if (seen.has(cur)) return null;
      seen.add(cur);
      for (const nx of adj.get(cur) ?? []) { const r = walk(nx); if (r) return [cur, ...r]; }
      return null;
    };
    return walk(from);
  };
  const dropped: string[] = [];
  for (const e of edges) {
    const back = e.from === e.to ? [e.to] : path(e.to, e.from);
    if (back) {
      const loop = e.from === e.to ? [e.from, e.from] : [e.from, ...back];
      if (opts.strict) throw new RoutingError(loop, loop.map((id) => nodes[id]?.name ?? id));
      dropped.push(`${e.kind} ${nodes[e.from]?.name ?? e.from} to ${nodes[e.to]?.name ?? e.to}`);
      const n = e.kind === 'sidechain' ? nodes[e.to] : nodes[e.from];
      if (e.kind === 'output') n.output = 'master';
      else if (e.kind === 'send') n.sends = n.sends.filter((s) => s.to !== e.to);
      else n.sidechains = n.sidechains.filter((s) => s.slot !== e.slot);
      continue;
    }
    adj.get(e.from)!.push(e.to);
  }
  // fall-back outputs to the master become edges too
  for (const id of ids) { const o = nodes[id].output; if (o && !adj.get(id)!.includes(o)) adj.get(id)!.push(o); }

  // topological order (Kahn), ties broken by project order
  const indeg = new Map(ids.map((id) => [id, 0]));
  for (const [, tos] of adj) for (const t of tos) indeg.set(t, (indeg.get(t) ?? 0) + 1);
  const order: string[] = [];
  const ready = ids.filter((id) => indeg.get(id) === 0);
  while (ready.length) {
    const id = ready.shift()!;
    order.push(id);
    for (const t of adj.get(id) ?? []) {
      indeg.set(t, indeg.get(t)! - 1);
      if (indeg.get(t) === 0) ready.splice(ready.findIndex((r) => ids.indexOf(r) > ids.indexOf(t)) >>> 0, 0, t);
    }
  }

  const vcaGain: Record<string, number> = {};
  for (const t of p.tracks) { const v = nodes[t.id].vca; vcaGain[t.id] = v ? busById.get(v)!.volume : 1; }
  return { nodes, order, audible: audibleIds(p), vcaGain, dropped };
}

/** Why a routing change would not work, or null when it is fine (a project with the change applied). */
export function routingProblem(p: Project): string | null {
  try { buildPlan(p, { strict: true }); return null; } catch (e) { return e instanceof RoutingError ? e.message : String(e); }
}
