// Phase 6c: track players in a Studio project (src/studio/players.ts): defaults by role, storage at schema 2,
// writing a part into regions, and rewriting only a range.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { composePart } from '../src/compose/levels';
import { COMPOSER_VERSION, parsePlayer } from '../src/compose/part';
import { runJobs } from '../src/compose/song';
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import { projectFromSong } from '../src/studio/fromSong';
import { migrateProject, projectForFile, type Project } from '../src/studio/model';
import { applyPart, composersFor, contextFor, defaultPlayer, partOf, playerOf, withPlayer } from '../src/studio/players';

function project(seed = 5): Project {
  const p = { ...paramsForStyle('film80s', { ragaId: 'kalyani' }), seed, genVersion: 2, structure: 'short' as const };
  return projectFromSong(generateSong(p), p);
}

const notesIn = (p: Project, id: string) => p.tracks.find((t) => t.id === id)!.regions.flatMap((r) => (r.notes ?? []).map((n) => ({ ...n, t: n.t + r.start })));

describe('track players', () => {
  it('gives each generated track a player that fits its role, and none to the drone', () => {
    const p = project();
    const byRole = Object.fromEntries(p.tracks.map((t) => [t.role, playerOf(p, t)?.composer ?? null]));
    expect(byRole).toMatchObject({ lead: 'melody', counter: 'counter', pad: 'keys', bass: 'bass' });
    // this style plays a mridangam kit, so its percussion track gets the Indian percussion player
    expect(byRole.perc).toBe('perc');
    const drone = p.tracks.find((t) => t.role === 'drone');
    if (drone) expect(playerOf(p, drone)).toBeNull();
    expect(playerOf(p, { ...p.tracks[0], role: 'drone' })).toBeNull();
    for (const t of p.tracks) {
      const s = playerOf(p, t);
      if (s) expect(composersFor(t)).toContain(s.composer);
    }
    expect(defaultPlayer(p, p.tracks[0])?.version).toBe(COMPOSER_VERSION);
  });

  it('stores the player on the track; it survives save, migrate and reopen at schema 2', () => {
    const p = project();
    const lead = p.tracks[0];
    const s = { ...playerOf(p, lead)!, complexity: 0.8, level: 'expert' as const, locked: true };
    const q = withPlayer(p, lead.id, s);
    const file = projectForFile(q);
    expect(file.schema).toBe(2);
    const back = migrateProject(JSON.parse(JSON.stringify(file)));
    expect(parsePlayer(back.tracks[0].player)).toEqual(s);
    expect(playerOf(back, back.tracks[0])).toEqual(s);
  });

  it('writes a part into one region per section, and reads it back unchanged', () => {
    const p = project();
    const bass = p.tracks.find((t) => t.role === 'bass')!;
    const s = playerOf(p, bass)!;
    const part = composePart(contextFor(p, bass.id), s);
    const q = applyPart(p, bass.id, part);
    const t = q.tracks.find((x) => x.id === bass.id)!;
    expect(t.regions.length).toBeGreaterThan(1);
    const back = partOf(q, t, s);
    expect(back.notes.length).toBe(part.notes.length);
    for (const [i, n] of back.notes.entries()) {
      expect(n.t).toBeCloseTo(part.notes[i].t, 9);
      expect(n.p).toBe(part.notes[i].p);
    }
    // other tracks are untouched
    expect(q.tracks.filter((x) => x.id !== bass.id)).toEqual(p.tracks.filter((x) => x.id !== bass.id));
  });

  it('rewrites only a range and keeps every note outside it', () => {
    const p = project();
    const lead = p.tracks[0];
    const s = playerOf(p, lead)!;
    const from = 16, to = 32;
    const res = runJobs(contextFor(p, lead.id), [{ id: lead.id, settings: { ...s, seed: s.seed + 1 }, range: { from, to }, old: partOf(p, lead, s) }]);
    const q = applyPart(p, lead.id, res[0].part, { from, to });
    const outside = (ns: ReturnType<typeof notesIn>) => ns.filter((n) => n.t < from || n.t >= to).map((n) => `${n.t}|${n.p}|${n.d}`).sort();
    expect(outside(notesIn(q, lead.id))).toEqual(outside(notesIn(p, lead.id)));
    const inside = (ns: ReturnType<typeof notesIn>) => ns.filter((n) => n.t >= from && n.t < to).map((n) => `${n.t}|${n.p}`).join();
    expect(inside(notesIn(q, lead.id))).not.toBe(inside(notesIn(p, lead.id)));
  });

  it('writes drum parts as hits', () => {
    const p = project();
    const drums = p.tracks.find((t) => t.kind === 'drums')!;
    const part = composePart(contextFor(p, drums.id), playerOf(p, drums)!);
    const q = applyPart(p, drums.id, part);
    const hits = q.tracks.find((t) => t.id === drums.id)!.regions.reduce((a, r) => a + (r.hits?.length ?? 0), 0);
    expect(hits).toBe(part.hits.length);
  });

  it('gives the counter-melody the lead track as its melody guide, and the lead none', () => {
    const p = project();
    const lead = p.tracks.find((t) => t.role === 'lead')!;
    const counter = p.tracks.find((t) => t.role === 'counter')!;
    expect(contextFor(p, counter.id).melodyGuide?.length).toBeGreaterThan(10);
    expect(contextFor(p, lead.id).melodyGuide ?? []).toEqual([]);
  });

  it('opens the 1.4.0 fixture and gives its tracks players', () => {
    const p = migrateProject(JSON.parse(readFileSync('tests/fixtures/project-1.4.0.swarastudio.json', 'utf8')));
    const withPlayers = p.tracks.filter((t) => playerOf(p, t));
    expect(withPlayers.length).toBeGreaterThan(3);
    for (const t of withPlayers) {
      const part = composePart(contextFor(p, t.id), playerOf(p, t)!);
      expect(part.notes.length + part.hits.length, t.name).toBeGreaterThan(0);
    }
  });
});
