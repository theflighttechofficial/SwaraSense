// Phase 10: routing plan, mixer edits, the parameter registry, automation writing, harmony voices, quick-mix buses,
// the vocal chain, and the schema 2 fixture that uses all of it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blankProject, migrateProject, newTrack, projectFile, projectForFile, schemaFor, type Project } from '../src/studio/model';
import { audibleIds, buildPlan, ECHO, ROOM, RoutingError, routingProblem } from '../src/studio/mix/plan';
import { addBus, addInsert, makeStack, moveInsert, removeBus, removeInsert, removeSend, setInsertParam, setOutput, setSend, setVca, toggleInsert } from '../src/studio/mix/ops';
import { activeLanes, automatable } from '../src/studio/mix/registry';
import { autoParams, RACK_TYPES, slotShape, rackTail, echoTail } from '../src/studio/mix/rackspecs';
import { drawStroke, endLatch, endTouch, ramp, writePoint, type WriteState } from '../src/studio/mix/autorec';
import { harmonyEdits, harmonyTrack, ragaStepsUp, tuneAll } from '../src/studio/audio/harmony';
import { applyMixStyle, applyVocalChain, MIX_STYLES, QM_DRUMS, throwPoints, VC_PLATE, VC_THROW, withMixBuses } from '../src/studio/mixpresets';
import { staleAudio } from '../src/studio/audio/process';
import { audibleTracks } from '../src/studio/compile';
import { ragaPcs } from '../src/studio/edit';
import { fxTail } from '../src/studio/fx/specs';
import { Rng } from '../src/generate/rng';

function proj(n = 4): Project {
  const p = blankProject('mix');
  p.tracks = Array.from({ length: n }, (_, i) => newTrack(i === n - 1 ? 'drums' : 'instrument', `T${i + 1}`, i));
  return p;
}

describe('routing plan', () => {
  it('an old project: every track to the master with its reverb and echo sends to the two returns', () => {
    const p = proj(3);
    const plan = buildPlan(p);
    for (const t of p.tracks) {
      expect(plan.nodes[t.id].output).toBe('master');
      expect(plan.nodes[t.id].sends.map((s) => [s.to, s.key])).toEqual([[ROOM, `send:${ROOM}`], [ECHO, `send:${ECHO}`]]);
    }
    expect(plan.nodes[ROOM].output).toBe('master');
    // sources come before what they feed
    expect(plan.order.indexOf(p.tracks[0].id)).toBeLessThan(plan.order.indexOf(ROOM));
    expect(plan.order.at(-1)).toBe('master');
    expect([...plan.audible].sort()).toEqual(p.tracks.map((t) => t.id).sort());
  });

  it('group, aux and nested buses are ordered after what feeds them', () => {
    let p = proj(3);
    const a = addBus(p, 'group', 'Inner'); p = a.project;
    const b = addBus(p, 'group', 'Outer'); p = b.project;
    p = setOutput(p, p.tracks[0].id, a.id);
    p = setOutput(p, a.id, b.id);
    const aux = addBus(p, 'aux', 'Verb'); p = aux.project;
    p = setSend(p, p.tracks[1].id, aux.id, 0.4, true);
    const plan = buildPlan(p);
    const at = (id: string) => plan.order.indexOf(id);
    expect(at(p.tracks[0].id)).toBeLessThan(at(a.id));
    expect(at(a.id)).toBeLessThan(at(b.id));
    expect(at(b.id)).toBeLessThan(at('master'));
    expect(plan.nodes[p.tracks[1].id].sends.find((s) => s.to === aux.id)).toEqual({ to: aux.id, level: 0.4, pre: true, key: `send:${aux.id}` });
  });

  it('routing loops are refused with a message that names them, sidechains included', () => {
    let p = proj(2);
    const a = addBus(p, 'group', 'Stack A'); p = a.project;
    const b = addBus(p, 'group', 'Stack B'); p = b.project;
    p = setOutput(p, a.id, b.id);
    let err: unknown = null;
    try { setOutput(p, b.id, a.id); } catch (e) { err = e; }
    expect(err instanceof RoutingError && err.loop.length).toBe(3);
    expect(() => setOutput(p, b.id, a.id)).toThrow(/Routing loop: Stack B → Stack A → Stack B/);
    expect(() => setOutput(p, a.id, a.id)).toThrow(/Routing loop/);
    // a track sidechained by a bus it feeds: the bus listens to... the track feeds it, the bus feeds the track's compressor
    p = setOutput(p, p.tracks[0].id, a.id);
    const ins = addInsert(p, p.tracks[0].id, 'comp');
    expect(() => setInsertParam(ins.project, p.tracks[0].id, ins.id, 'sc', b.id)).toThrow(/Routing loop/);
    // a sidechain from another track is fine
    expect(routingProblem(setInsertParam(ins.project, p.tracks[0].id, ins.id, 'sc', p.tracks[1].id))).toBeNull();
  });

  it('a project saved with a loop still plays: the closing connection is left out', () => {
    let p = proj(1);
    const a = addBus(p, 'group', 'A'); p = a.project;
    const b = addBus(p, 'group', 'B'); p = b.project;
    p = { ...p, buses: p.buses!.map((x) => (x.id === a.id ? { ...x, output: b.id } : { ...x, output: a.id })) };
    const plan = buildPlan(p);
    expect(plan.dropped.length).toBe(1);
    expect(plan.order).toHaveLength(p.tracks.length + 2 + 3);
    expect(() => buildPlan(p, { strict: true })).toThrow(RoutingError);
  });

  it('solo and mute through buses and VCAs', () => {
    let p = proj(4);
    const g = makeStack(p, [p.tracks[0].id, p.tracks[1].id], 'Strings'); p = g.project;
    const v = addBus(p, 'vca', 'VCA'); p = v.project;
    p = setVca(p, p.tracks[2].id, v.id);
    // no solo anywhere: all four, and the same as the 2.0 rule
    expect(audibleTracks(p).size).toBe(4 + 2);
    // soloing the stack solos its tracks
    let q: Project = { ...p, buses: p.buses!.map((b) => (b.id === g.id ? { ...b, solo: true } : b)) };
    expect([p.tracks[0].id, p.tracks[1].id, p.tracks[2].id, p.tracks[3].id].map((id) => audibleIds(q).has(id))).toEqual([true, true, false, false]);
    // a muted VCA mutes its track
    q = { ...p, buses: p.buses!.map((b) => (b.id === v.id ? { ...b, mute: true, volume: 0.5 } : b)) };
    expect(audibleIds(q).has(p.tracks[2].id)).toBe(false);
    expect(buildPlan({ ...q, buses: q.buses!.map((b) => ({ ...b, mute: false })) }).vcaGain[p.tracks[2].id]).toBe(0.5);
    // the 2.0 rule is kept when there are no buses
    const plain = proj(3);
    plain.tracks[1].mix.solo = true;
    expect([...audibleTracks(plain)]).toEqual([plain.tracks[1].id]);
  });
});

describe('mixer edits', () => {
  it('removing a bus sends what fed it to the master and clears links to it', () => {
    let p = proj(3);
    const g = makeStack(p, [p.tracks[0].id], 'S'); p = g.project;
    const aux = addBus(p, 'aux', 'Verb'); p = aux.project;
    p = setSend(p, p.tracks[1].id, aux.id, 0.5);
    p = { ...p, tracks: p.tracks.map((t, i) => (i === 1 ? { ...t, automation: { ...t.automation, [`send:${aux.id}`]: [{ t: 0, v: 0.2 }] } } : t)) };
    const ins = addInsert(p, p.tracks[2].id, 'gate', { sc: aux.id }); p = ins.project;
    p = removeBus(removeBus(p, g.id), aux.id);
    expect(p.buses).toBeUndefined();
    expect(p.tracks[0].output).toBeUndefined();
    expect(p.tracks[1].sends).toEqual([]);
    expect(p.tracks[1].automation[`send:${aux.id}`]).toBeUndefined();
    expect(p.tracks[2].inserts![0].params.sc).toBe('');
    expect(removeSend(setSend(p, p.tracks[0].id, 'x', 0.1), p.tracks[0].id, 'x').tracks[0].sends).toBeUndefined();
  });

  it('inserts: add, move, switch off and remove (with their automation)', () => {
    let p = proj(1);
    const id = p.tracks[0].id;
    const a = addInsert(p, id, 'eq8'); p = a.project;
    const b = addInsert(p, id, 'comp'); p = b.project;
    expect(() => addInsert(p, id, 'nope')).toThrow();
    p = moveInsert(p, id, b.id, -1);
    expect(p.tracks[0].inserts!.map((s) => s.type)).toEqual(['comp', 'eq8']);
    p = toggleInsert(p, id, a.id, false);
    expect(buildPlan(p).nodes[id].inserts.map((s) => s.type)).toEqual(['comp']);
    p = { ...p, tracks: p.tracks.map((t) => ({ ...t, automation: { ...t.automation, [`fx:${a.id}:b3.gain`]: [{ t: 0, v: 3 }] } })) };
    p = removeInsert(p, id, a.id);
    expect(p.tracks[0].inserts!.map((s) => s.id)).toEqual([b.id]);
    expect(Object.keys(p.tracks[0].automation).sort()).toEqual(['pan', 'volume']);
    // master and bus inserts
    expect(addInsert(p, 'master', 'imager').project.master.inserts![0].type).toBe('imager');
  });
});

describe('effects rack specs', () => {
  it('every effect has unique parameter keys; the pedals keep their parameters', () => {
    for (const t of RACK_TYPES) expect(new Set(t.params.map((q) => q.key)).size).toBe(t.params.length);
    expect(new Set(RACK_TYPES.map((t) => t.type)).size).toBe(RACK_TYPES.length);
    expect(RACK_TYPES.find((t) => t.type === 'delay')!.params.map((q) => q.key)).toContain('feedback');
    expect(RACK_TYPES.length).toBe(10 + 11);
  });

  it('the shape of a slot leaves out what automation can change', () => {
    const s = { id: 'a', type: 'eq8', on: true, params: { 'b3.gain': 4, 'b3.type': 'notch' } };
    expect(slotShape({ ...s, params: { ...s.params, 'b3.gain': -2 } })).toBe(slotShape(s));
    expect(slotShape({ ...s, params: { ...s.params, 'b3.type': 'peak' } })).not.toBe(slotShape(s));
    expect(autoParams('comp').map((q) => q.key)).toEqual(['threshold', 'makeup']);
  });

  it('tails: the convolution reverb, the tempo delay and the delay pedal ring on', () => {
    expect(rackTail([{ id: 'a', type: 'convrev', on: true, params: { decay: 2, predelay: 0.05 } }], 120, fxTail)).toBeCloseTo(2.05);
    expect(echoTail({ type: 'echo', params: { sync: 1, feedback: 0.5 } }, 120)).toBeCloseTo((0.5 * Math.log(1e-3)) / Math.log(0.5));
    expect(rackTail([{ id: 'a', type: 'delay', on: true, params: { time: 0.5, feedback: 0 } }], 120, fxTail)).toBeCloseTo(0.5);
    expect(rackTail([{ id: 'a', type: 'convrev', on: false, params: {} }], 120, fxTail)).toBe(0);
  });
});

describe('parameter registry', () => {
  it('ids for a track: channel, sends, synth macros and insert parameters, in a fixed order', () => {
    let p = proj(2);
    const aux = addBus(p, 'aux', 'Verb'); p = aux.project;
    p = setSend(p, p.tracks[0].id, aux.id, 0.3);
    p = { ...p, tracks: p.tracks.map((t, i) => (i === 0 ? { ...t, patch: { id: 's', engine: 'synth', name: 'Synth', params: {} } } : t)) };
    const eq = addInsert(p, p.tracks[0].id, 'eq8'); p = eq.project;
    const ids = automatable(p, { kind: 'track', t: p.tracks[0] }).map((a) => a.id);
    expect(ids.slice(0, 5)).toEqual(['volume', 'pan', `send:${ROOM}`, `send:${ECHO}`, `send:${aux.id}`]);
    expect(ids).toContain('inst:cut');
    expect(ids).toContain(`fx:${eq.id}:b5.freq`);
    expect(ids).not.toContain(`fx:${eq.id}:b5.type`);
    expect(automatable(p, { kind: 'track', t: p.tracks[1] }).map((a) => a.id)).not.toContain('inst:cut');
    expect(automatable(p, { kind: 'master' }).map((a) => a.id)).toEqual(['volume', 'eq.low', 'eq.mid', 'eq.high']);
    expect(automatable(p, { kind: 'bus', b: p.buses![0] }).map((a) => a.id)).toEqual(['volume', 'pan']);
    // lanes with points, for parameters that still exist
    const t = { ...p.tracks[0], automation: { ...p.tracks[0].automation, 'eq.low': [{ t: 0, v: -3 }], 'fx:gone:x': [{ t: 0, v: 1 }] } };
    expect(activeLanes(p, { kind: 'track', t }).map(([a]) => a.id)).toEqual(['eq.low']);
  });
});

describe('writing automation', () => {
  it('touch writes while held and glides back on release', () => {
    let lane = [{ t: 0, v: 0.5 }, { t: 16, v: 0.5 }];
    let st: WriteState | null = null;
    for (const [b, v] of [[4, 0.8], [4.5, 0.9], [5, 0.9], [6, 0.7]] as const) ({ lane, st } = writePoint(lane, st, b, v, 0.5));
    expect(lane[0]).toEqual({ t: 0, v: 0.5 });
    expect(lane.find((p) => p.t === 3.99)?.v).toBeCloseTo(0.5);
    expect(lane.find((p) => p.t === 6)?.v).toBe(0.7);
    lane = endTouch(lane, st!, 6, 0.5);
    expect(lane.find((p) => p.t === 6.25)?.v).toBeCloseTo(0.5);
    expect(lane.at(-1)).toEqual({ t: 16, v: 0.5 });
  });

  it('latch holds the last value until playback stops; a loop wrap starts a new pass', () => {
    let lane = [{ t: 0, v: 0 }, { t: 8, v: 1 }];
    let st: WriteState | null = null;
    ({ lane, st } = writePoint(lane, st, 2, 0.3, 0));
    lane = endLatch(lane, st, 10);
    expect(lane.filter((p) => p.t > 2)).toEqual([{ t: 10, v: 0.3 }]);
    // loop wrap: writing at an earlier beat steps in again
    ({ lane, st } = writePoint(lane, st, 1, 0.9, 0));
    expect(st.from).toBe(1);
    expect(lane.find((p) => p.t === 1)?.v).toBe(0.9);
  });

  it('slow moves are thinned; drawing and ramps replace what they cover', () => {
    let lane: { t: number; v: number }[] = [];
    let st: WriteState | null = null;
    for (let i = 0; i <= 40; i++) ({ lane, st } = writePoint(lane, st, 2 + i * 0.01, 0.5, 0.5));
    expect(lane.length).toBeLessThan(8);
    const drawn = drawStroke([{ t: 0, v: 0 }, { t: 2, v: 0 }, { t: 10, v: 0 }], [{ t: 1, v: 0.5 }, { t: 1.01, v: 0.6 }, { t: 3, v: 1 }]);
    expect(drawn).toEqual([{ t: 0, v: 0 }, { t: 1.01, v: 0.6 }, { t: 3, v: 1 }, { t: 10, v: 0 }]);
    expect(ramp([{ t: 0, v: 0 }, { t: 2, v: 5 }, { t: 9, v: 0 }], 4, 1, 1, 0)).toEqual([{ t: 0, v: 0 }, { t: 1, v: 0 }, { t: 4, v: 1 }, { t: 9, v: 0 }]);
  });
});

describe('harmony voices', () => {
  it('two raga notes up lands on a raga note, whatever the raga', () => {
    // Mohanam (S R2 G3 P D2): Sa -> Ga, Pa -> Sa above
    const moh = ragaPcs('mohanam');
    expect(ragaStepsUp(60, 60, moh, 2)).toBe(64);
    expect(ragaStepsUp(67, 60, moh, 2)).toBe(72);
    expect(ragaStepsUp(60.3, 60, moh, 4)).toBe(69);
    // property: 200 random sung pitches in several ragas, 2 or 4 steps up or 2 down: always in the raga
    const rng = new Rng(1010);
    for (const raga of ['mohanam', 'kalyani', 'hamsadhwani', 'kharaharapriya', 'hindolam']) {
      const pcs = ragaPcs(raga);
      for (let i = 0; i < 200; i++) {
        const centre = 55 + rng.next() * 20;
        const steps = [2, 4, -2][Math.floor(rng.next() * 3)];
        const [e] = harmonyEdits([{ i0: 0, i1: 1, t0: 0, t1: 1, centre } as never], 62, pcs, steps);
        const target = centre + e.shift;
        expect(Math.abs(target - Math.round(target))).toBeLessThan(1e-9);
        expect(pcs).toContain((((Math.round(target) - 62) % 12) + 12) % 12);
        expect(Math.sign(target - centre) || 1).toBe(Math.sign(steps));
      }
    }
  });

  it('a harmony track copies the vocal regions with the edits, and bakes', () => {
    const p = blankProject('h');
    const v = newTrack('audio', 'Vocal', 0);
    v.regions = [{ id: 'r1', name: 'take', start: 4, length: 8, audio: { clipId: 'c1', offset: 0.1, duration: 5, gain: 1, fadeIn: 0, fadeOut: 0.05 } }];
    p.tracks = [v, newTrack('drums', 'D', 1)];
    const { project, id } = harmonyTrack(p, v.id, { r1: [{ t0: 0.5, t1: 1, shift: 4 }] }, 'Harmony');
    expect(project.tracks.map((t) => t.name)).toEqual(['Vocal', 'Harmony', 'D']);
    const h = project.tracks.find((t) => t.id === id)!;
    expect(h.regions[0].audio).toMatchObject({ clipId: 'c1', offset: 0.1, src: { clipId: 'c1' }, flex: { notes: [{ t0: 0.5, t1: 1, shift: 4 }] } });
    expect(staleAudio(project).map((x) => x.track)).toEqual([id]);
  });

  it('auto-tune on every vocal track at once goes through the baker', () => {
    const p = blankProject('t');
    p.tracks = ['A', 'B'].map((n, i) => { const t = newTrack('audio', n, i); t.regions = [{ id: `r${i}`, name: '', start: 0, length: 4, audio: { clipId: `c${i}`, offset: 0, duration: 2, gain: 1, fadeIn: 0, fadeOut: 0 } }]; return t; });
    const q = tuneAll(p, { scale: 'raga', speed: 20, amount: 1, humanize: 0.5 });
    expect(q.tracks.every((t) => t.regions[0].audio!.tune?.ragaId === p.ragaId)).toBe(true);
    expect(staleAudio(q)).toHaveLength(2);
  });
});

describe('quick mix buses and the vocal chain', () => {
  it('drums go into a stack; dance mixes duck the bass; mixing again changes nothing more', () => {
    const p = blankProject('q');
    const bass = newTrack('instrument', 'Bass', 0); bass.role = 'bass';
    p.tracks = [newTrack('instrument', 'Lead', 1), bass, newTrack('drums', 'Drums', 2)];
    const club = MIX_STYLES.find((m) => m.id === 'club')!;
    const once = applyMixStyle(p, club);
    expect(once.buses!.map((b) => b.id)).toEqual([QM_DRUMS]);
    expect(once.tracks[2].output).toBe(QM_DRUMS);
    expect(once.tracks[1].inserts!.map((s) => s.params.sc)).toEqual([QM_DRUMS]);
    expect(routingProblem(once)).toBeNull();
    const twice = applyMixStyle(once, club);
    expect({ ...twice, updatedAt: 0 }).toEqual({ ...once, updatedAt: 0 });
    const calm = withMixBuses(twice, MIX_STYLES.find((m) => m.id === 'balanced')!);
    expect(calm.tracks[1].inserts).toBeUndefined();
    expect(calm.tracks[2].output).toBe(QM_DRUMS);
  });

  it('the vocal chain: inserts, a plate and a throw bus shared by vocals, throws on phrase ends', () => {
    const p = blankProject('v');
    const v = newTrack('audio', 'Vocal', 0);
    v.regions = [{ id: 'a', name: '', start: 0, length: 8 }, { id: 'b', name: '', start: 12, length: 4 }];
    p.tracks = [v, { ...v, id: 'v2', name: 'Vocal 2' }];
    let q = applyVocalChain(p, v.id);
    q = applyVocalChain(applyVocalChain(q, 'v2'), v.id);
    expect(q.buses!.map((b) => b.id)).toEqual([VC_PLATE, VC_THROW]);
    expect(q.tracks[0].inserts!.map((s) => s.type)).toEqual(['eq8', 'deess', 'comp']);
    expect(q.tracks[0].sends).toEqual([{ bus: VC_PLATE, level: 0.25 }, { bus: VC_THROW, level: 0 }]);
    expect(q.tracks[0].automation[`send:${VC_THROW}`]).toEqual(throwPoints(v));
    expect(throwPoints(v).filter((x) => x.v > 0).map((x) => x.t)).toEqual([7.25, 8, 15.25, 16]);
    expect(routingProblem(q)).toBeNull();
  });
});

describe('the Phase 10 fixture', () => {
  const raw = JSON.parse(readFileSync('tests/fixtures/project-3.0-mix.swarastudio.json', 'utf8'));

  it('opens, keeps every mix field, saves at schema 2 and opens again unchanged', () => {
    expect(raw.schema).toBe(2);
    const p = migrateProject(raw);
    expect(schemaFor(p)).toBe(2);
    expect(p.buses!.map((b) => [b.id, b.kind])).toEqual([['bus_fx_drums', 'group'], ['bus_fx_plate', 'aux'], ['bus_fx_vca', 'vca']]);
    expect(p.tracks.filter((t) => t.vca === 'bus_fx_vca')).toHaveLength(2);
    expect(p.tracks.flatMap((t) => t.inserts ?? []).map((s) => s.id).sort()).toEqual(['fx_fixture_duck', 'fx_fixture_eq']);
    expect(p.master.inserts![0].type).toBe('sat');
    const again = migrateProject(JSON.parse(projectFile(p)));
    expect(projectForFile(again)).toEqual(projectForFile(p));
    expect(routingProblem(p)).toBeNull();
    const plan = buildPlan(p);
    expect(plan.nodes[p.tracks[3].id].sidechains).toEqual([{ slot: 'fx_fixture_duck', from: 'bus_fx_drums' }]);
    expect(plan.vcaGain[p.tracks[0].id]).toBe(0.9);
  });

  it('an older build reads a VCA as an empty aux bus and the 1.4 fixture still opens', () => {
    const old = JSON.parse(JSON.stringify(raw));
    old.project.buses = old.project.buses.map((b: { kind: string }) => ({ ...b, kind: b.kind === 'vca' ? 'unknown' : b.kind }));
    expect(migrateProject(old).buses!.find((b) => b.id === 'bus_fx_vca')!.kind).toBe('aux');
    const v14 = migrateProject(JSON.parse(readFileSync('tests/fixtures/project-1.4.0.swarastudio.json', 'utf8')));
    expect(buildPlan(v14).order).toHaveLength(v14.tracks.length + 3);
  });
});
