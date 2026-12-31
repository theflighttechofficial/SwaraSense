// Phase 13: whole-section edits (src/studio/sections.ts): moving, repeating, deleting, trimming and inserting sections
// keeps every event, tempo, chord and automation value of the stretches it moves.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contextFromProject, validateContext } from '../src/compose/context';
import { PROFILE_BY_ID } from '../src/compose/styles';
import { Rng } from '../src/generate/rng';
import { chordsOf } from '../src/studio/chordtrack';
import { autoValue, compileEvents } from '../src/studio/compile';
import { newPattern } from '../src/studio/drummachine';
import { projectFromProfile } from '../src/studio/fromProfile';
import { migrateProject, newTrack, projectForFile, type Project } from '../src/studio/model';
import { deleteSection, insertSection, moveSection, rearrange, renameSection, repeatSection, sectionsOf, trimSection } from '../src/studio/sections';
import { meterOf, tempoOf } from '../src/studio/tempo';

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
/** Events of a project between two beats, from that start, without ids. */
function events(p: Project, from = 0, to = Infinity): string[] {
  const regions = new Map(p.tracks.flatMap((t) => t.regions.map((r) => [r.id, r] as const)));
  return compileEvents(p).filter((e) => e.t >= from - 1e-6 && e.t < to - 1e-6).map((e) => {
    const t = r6(e.t - from);
    if (e.kind === 'note') return `${t} ${e.track} n${e.n.p} ${r6(Math.min(e.d, to - e.t))} ${r6(e.n.v)}`;
    if (e.kind === 'hit') return `${t} ${e.track} h${e.h.s} ${r6(e.h.v)}`;
    if (e.kind === 'audio') { const a = regions.get(e.region)?.audio; return `${t} ${e.track} a${a?.clipId} ${r6(a?.offset ?? 0)} ${r6(Math.min(e.d, to - e.t))}`; }
    return `${t} click`;
  }).sort();
}

const song = projectFromProfile(PROFILE_BY_ID.folkOrchestral80s, { raga: 'mohanam', seed: 5 });
const secs = sectionsOf(song);

describe('moving sections', () => {
  it('repeats a section with everything in it', () => {
    const i = secs.findIndex((s) => s.kind === 'pallavi'), s = secs[i], len = s.end - s.start;
    const q = repeatSection(song, i);
    expect(q.lengthBeats).toBe(song.lengthBeats + len);
    expect(events(q, s.start, s.end)).toEqual(events(song, s.start, s.end));
    expect(events(q, s.end, s.end + len)).toEqual(events(song, s.start, s.end));
    expect(events(q, s.end + len)).toEqual(events(song, s.end));
    expect(sectionsOf(q).map((x) => x.name)).toEqual([...secs.slice(0, i + 1), ...secs.slice(i)].map((x) => x.name));
    expect(q.markers.length).toBe(song.markers.length + 1);
    // region ids stay unique
    const ids = q.tracks.flatMap((t) => t.regions.map((r) => r.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('moves a section there and back with nothing changed', () => {
    for (const [i, before] of [[1, 4], [5, 1], [0, 3], [3, secs.length]] as const) {
      const q = moveSection(song, i, before);
      expect(q.lengthBeats).toBe(song.lengthBeats);
      const names = sectionsOf(q).map((s) => s.name);
      const want = secs.map((s) => s.name);
      const [x] = want.splice(i, 1);
      want.splice(before > i ? before - 1 : before, 0, x);
      expect(names).toEqual(want);
      const at = before > i ? before - 1 : before;
      const back = moveSection(q, at, i < at ? i : i + 1);
      expect(events(back)).toEqual(events(song));
      expect(chordsOf(back)).toEqual(chordsOf(song));
      expect(tempoOf(back).secAt(back.lengthBeats)).toBeCloseTo(tempoOf(song).secAt(song.lengthBeats), 3);
    }
  });
  it('deletes, trims and inserts', () => {
    const d = deleteSection(song, 2);
    expect(events(d, 0, secs[2].start)).toEqual(events(song, 0, secs[2].start));
    expect(events(d, secs[2].start)).toEqual(events(song, secs[2].end));
    const t = trimSection(song, 1, 8);
    expect(sectionsOf(t)[1].end - sectionsOf(t)[1].start).toBe(8);
    expect(events(t, secs[1].start + 8)).toEqual(events(song, secs[1].end));
    const n = insertSection(song, 2, 16, 'Drop', 'drop');
    expect(sectionsOf(n)[2]).toMatchObject({ name: 'Drop', kind: 'drop', start: secs[2].start, end: secs[2].start + 16 });
    expect(events(n, secs[2].start, secs[2].start + 16)).toEqual([]);
    expect(events(n, secs[2].start + 16)).toEqual(events(song, secs[2].start));
    expect(deleteSection(rearrange(song, [{ from: 0, to: secs[0].end }]), 0).lengthBeats).toBe(secs[0].end); // the last one stays
  });
  it('leaves impossible requests alone and does not change its input', () => {
    const before = JSON.stringify(song);
    for (const q of [moveSection(song, 1, 1), moveSection(song, 1, 2), moveSection(song, 99, 0), repeatSection(song, -1), deleteSection(song, 99), trimSection(song, 0, 0), insertSection(song, 0, 0, 'x', 'drop'), rearrange(song, []), rearrange(song, [{ from: 0, to: song.lengthBeats }])]) expect(q).toBe(song);
    repeatSection(song, 1); deleteSection(song, 1);
    expect(JSON.stringify(song)).toBe(before);
  });
  it('200 random edits keep a valid context that covers the song, and a project that saves and reopens', () => {
    const rng = new Rng(7);
    let p = song;
    for (let k = 0; k < 200; k++) {
      const n = sectionsOf(p).length, i = rng.int(0, n - 1);
      const op = rng.int(0, 4);
      p = op === 0 && p.lengthBeats < 1200 ? repeatSection(p, i, rng.int(0, n)) : op === 1 ? moveSection(p, i, rng.int(0, n)) : op === 2 && n > 3 ? deleteSection(p, i)
        : op === 3 ? trimSection(p, i, 4 * rng.int(1, 6)) : p.lengthBeats < 1200 ? insertSection(p, i, 8, 'New', 'interlude') : p;
      if (k % 20 === 0) {
        const ctx = contextFromProject(p);
        expect(validateContext({ ...ctx })).toEqual([]);
        expect(ctx.sections[ctx.sections.length - 1].end).toBe(p.lengthBeats);
        const back = migrateProject(JSON.parse(JSON.stringify(projectForFile(p))));
        expect(events(back)).toEqual(events(p));
        expect(projectForFile(p).schema).toBe(2);
      }
    }
  });
});

describe('what travels with a section', () => {
  it('tempo changes and ramps: each section lasts as long as before', () => {
    const T = tempoOf(song);
    expect(song.tempoMap?.length).toBeGreaterThan(0);
    const dur = secs.map((s) => T.secAt(s.end) - T.secAt(s.start));
    const q = moveSection(song, 3, 1);
    const Q = tempoOf(q), qs = sectionsOf(q);
    const order = [0, 3, 1, 2, ...secs.map((_, i) => i).slice(4)];
    qs.forEach((s, k) => expect(Q.secAt(s.end) - Q.secAt(s.start), s.name).toBeCloseTo(dur[order[k]], 3));
  });
  it('automation keeps its value at every beat of the moved stretch', () => {
    const p: Project = { ...song, tracks: song.tracks.map((t, i) => (i ? t : { ...t, automation: { ...t.automation, volume: [{ t: 0, v: 0.2 }, { t: 40, v: 0.9 }, { t: 70, v: 0.4 }], pan: [] } })) };
    const q = moveSection(p, 2, 0), s = secs[2];
    const a = p.tracks[0].automation.volume, b = q.tracks[0].automation.volume;
    for (let t = 0.5; t < s.end - s.start; t += 1) expect(autoValue(b, t, 0)).toBeCloseTo(autoValue(a, s.start + t, 0), 6);
    for (let t = 0.5; t < s.start; t += 1) expect(autoValue(b, s.end - s.start + t, 0)).toBeCloseTo(autoValue(a, t, 0), 6);
    expect(q.tracks[0].automation.pan).toEqual([]);
  });
  it('meter changes go with their bars', () => {
    const p: Project = { ...song, meterMap: [{ bar: secs[1].start / 4, num: 3, den: 4 }, { bar: secs[1].start / 4 + 4, num: 4, den: 4 }] };
    const M = meterOf(p);
    const from = M.barStart(secs[1].start / 4), to = M.barStart(secs[1].start / 4 + 4);
    const q = rearrange(p, [{ from: 0, to: from }, { from: to, to: p.lengthBeats }, { from, to }]);
    const Q = meterOf(q);
    expect(Q.barAt(q.lengthBeats - 6).num).toBe(3);
    expect(Q.barAt(4).num).toBe(4);
  });
  it('drum patterns cut off their cycle become the same hits; controller lanes and audio offsets follow', () => {
    const drums = newTrack('drums', 'Beat', 0);
    const pat = { ...newPattern('A', ['kick', 'hat'], 4, 4), id: 'pat1' };
    pat.lanes[1].steps = pat.lanes[1].steps.map((_, k) => (k % 2 ? { v: 0.5 } : null));
    drums.patterns = [pat];
    drums.regions = [{ id: 'd1', name: '', start: 0, length: 32, pattern: 'pat1' }];
    const keys = { ...newTrack('instrument', 'Keys', 1), regions: [{ id: 'k1', name: '', start: 0, length: 32, notes: [{ t: 6, d: 8, p: 60, v: 0.5 }], cc: { mod: [{ t: 0, v: 0 }, { t: 32, v: 1 }] } }] };
    const audio = { ...newTrack('audio', 'Vox', 2), regions: [{ id: 'a1', name: '', start: 2, length: 20, audio: { clipId: 'c', offset: 1, duration: 60, gain: 1, fadeIn: 0, fadeOut: 0 } }] };
    const p: Project = { ...song, bpm: 120, tempoMap: undefined, compose: undefined, markers: [], tracks: [drums, keys, audio], lengthBeats: 32 };
    const q = rearrange(p, [{ from: 10, to: 32 }, { from: 0, to: 10 }]);
    expect(events(q, 0, 22)).toEqual([...events(p, 10, 32), '0 ' + audio.id + ' ac 5 12'].sort()); // the clip joins 8 beats (4 s) in
    expect(events(q, 22)).toEqual(events(p, 0, 10));
    const k = q.tracks[1].regions[0];
    expect(k.cc!.mod![0].v).toBeCloseTo(10 / 32, 6);
    expect(rearrange(p, [{ from: 8, to: 32 }, { from: 0, to: 8 }]).tracks[0].regions.every((r) => r.pattern === 'pat1')).toBe(true); // on the cycle: still the pattern
  });
  it('renames the marker and the section', () => {
    const q = renameSection(song, 1, 'Main tune');
    expect(sectionsOf(q)[1].name).toBe('Main tune');
    expect(q.markers.some((m) => m.name === 'Main tune')).toBe(true);
    expect(renameSection(song, 1, secs[1].name)).toBe(song);
  });
  it('works on old projects without a context (sections from markers)', () => {
    const old = migrateProject(JSON.parse(readFileSync('tests/fixtures/project-1.4.0.swarastudio.json', 'utf8')));
    const s = sectionsOf(old);
    expect(s.length).toBeGreaterThan(2);
    const q = repeatSection(old, 1);
    expect(q.lengthBeats).toBeCloseTo(old.lengthBeats + s[1].end - s[1].start, 6);
    expect(events(q, s[1].end, 2 * s[1].end - s[1].start)).toEqual(events(old, s[1].start, s[1].end));
  });
});
