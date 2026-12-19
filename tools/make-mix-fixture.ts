// Writes tests/fixtures/project-3.0-mix.swarastudio.json: the 3.0 context fixture with a Phase 10 mix on it (a drum
// stack with glue compression, a plate aux bus fed by sends, a VCA over the melody tracks, insert effects including a
// sidechain compressor, and automation of a send, an EQ band and an insert parameter). Still schema 2: these fields
// were reserved in schema 2. Run once: node tools/run.mjs tools/make-mix-fixture.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { migrateProject, projectFile, type Project } from '../src/studio/model';
import { addBus, addInsert, makeStack, setSend, setVca } from '../src/studio/mix/ops';


export function main(): void {
  const raw = JSON.parse(readFileSync('tests/fixtures/project-3.0-context.swarastudio.json', 'utf8'));
  let p: Project = migrateProject(raw);
  p.name = '3.0 mix fixture (buses, sends, inserts, VCA, automation)';
  const [lead, counter, , bass, drums] = p.tracks;
  // fixed ids so the file stays the same when rebuilt
  const stack = makeStack(p, [drums.id], 'Drum stack');
  p = { ...stack.project, buses: stack.project.buses!.map((b) => (b.id === stack.id ? { ...b, id: 'bus_fx_drums' } : b)), tracks: stack.project.tracks.map((t) => (t.output === stack.id ? { ...t, output: 'bus_fx_drums' } : t)) };
  const plate = addBus(p, 'aux', 'Plate');
  p = { ...plate.project, buses: plate.project.buses!.map((b) => (b.id === plate.id ? { ...b, id: 'bus_fx_plate' } : b)) };
  const vca = addBus(p, 'vca', 'Melodies');
  p = { ...vca.project, buses: vca.project.buses!.map((b) => (b.id === vca.id ? { ...b, id: 'bus_fx_vca', volume: 0.9 } : b)) };
  p = setSend(p, lead.id, 'bus_fx_plate', 0.3);
  p = setSend(p, counter.id, 'bus_fx_plate', 0.2, true);
  p = setVca(setVca(p, lead.id, 'bus_fx_vca'), counter.id, 'bus_fx_vca');
  const fix = (q: { project: Project; id: string }, id: string): Project => JSON.parse(JSON.stringify(q.project).split(q.id).join(id));
  p = fix(addInsert(p, 'bus_fx_plate', 'convrev', { type: 'plate', mix: 1 }), 'fx_fixture_plate');
  p = fix(addInsert(p, 'bus_fx_drums', 'comp', { threshold: -12, ratio: 2 }), 'fx_fixture_glue');
  p = fix(addInsert(p, bass.id, 'comp', { threshold: -30, ratio: 4, sc: 'bus_fx_drums' }), 'fx_fixture_duck');
  p = fix(addInsert(p, lead.id, 'eq8', { 'b6.gain': 3 }), 'fx_fixture_eq');
  p = fix(addInsert(p, 'master', 'sat', { drive: 0.2 }), 'fx_fixture_sat');
  p = {
    ...p,
    tracks: p.tracks.map((t) => (t.id === lead.id ? { ...t, automation: { ...t.automation, 'send:bus_fx_plate': [{ t: 0, v: 0.1 }, { t: 16, v: 0.5 }], 'eq.high': [{ t: 0, v: 0 }, { t: 32, v: 4 }], 'fx:fx_fixture_eq:b6.gain': [{ t: 8, v: 0 }, { t: 24, v: 6 }] } } : t)),
    master: { ...p.master, automation: { volume: [{ t: 0, v: 0.9 }, { t: 120, v: 0.9 }, { t: 128, v: 0 }] } },
  };

  p.createdAt = p.updatedAt = 1765670400000;
  const text = projectFile(p).replace(/"savedAt":"[^"]*"/, '"savedAt":"2026-12-19T00:00:00.000Z"');
  writeFileSync('tests/fixtures/project-3.0-mix.swarastudio.json', `${JSON.stringify(JSON.parse(text), null, 1)}\n`);
  console.log(`wrote tests/fixtures/project-3.0-mix.swarastudio.json (${p.tracks.length} tracks, ${p.buses?.length ?? 0} buses)`);
}
