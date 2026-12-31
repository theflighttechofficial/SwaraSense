// Phase 17 (FEATURES.md F17.2): the arranger track. Moving sections is tested in sections13.test.ts; here: where
// sections begin, their kind and their names, which must never move or change a note.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contextFromProject, defaultSection, validateContext } from '../src/compose/context';
import { PROFILE_BY_ID } from '../src/compose/styles';
import { Rng } from '../src/generate/rng';
import type { SectionKind } from '../src/generate/types';
import { compileEvents } from '../src/studio/compile';
import { projectFromProfile } from '../src/studio/fromProfile';
import { blankProject, migrateProject, projectForFile, type Project } from '../src/studio/model';
import { joinSection, moveBoundary, moveSection, sectionsOf, setSectionKind, splitSectionAt } from '../src/studio/sections';

const song = projectFromProfile(PROFILE_BY_ID.folkOrchestral80s, { raga: 'mohanam', seed: 5 });
const old = migrateProject(JSON.parse(readFileSync('tests/fixtures/project-1.4.0.swarastudio.json', 'utf8')));
const names = (p: Project) => sectionsOf(p).map((s) => s.name);
const starts = (p: Project) => sectionsOf(p).map((s) => s.start);
const ok = (p: Project) => {
  const secs = sectionsOf(p);
  expect(secs[0].start).toBe(0);
  expect(secs[secs.length - 1].end).toBe(p.lengthBeats);
  for (let i = 1; i < secs.length; i++) expect(secs[i].start).toBe(secs[i - 1].end);
  expect(validateContext(contextFromProject(p))).toEqual([]);
};

describe('the arranger track', () => {
  it('splits a section where asked, in the context and as a marker', () => {
    const [, b] = sectionsOf(song);
    const q = splitSectionAt(song, b.start + 8, 'Hook');
    expect(names(q)).toEqual([names(song)[0], b.name, 'Hook', ...names(song).slice(2)]);
    expect(sectionsOf(q)[2]).toMatchObject({ kind: b.kind, energy: b.energy, start: b.start + 8, end: b.end });
    expect(q.markers.find((m) => m.t === b.start + 8)?.name).toBe('Hook');
    expect(q.tracks).toBe(song.tracks);
    ok(q);
    // on a border, or outside the song, there is nothing to split
    expect(splitSectionAt(song, b.start)).toBe(song);
    expect(splitSectionAt(song, 1e5)).toBe(song);
  });

  it('gives a new song its sections: each split names both halves', () => {
    let p = blankProject('New');
    expect(names(p)).toEqual(['']);
    p = splitSectionAt(p, 16);
    p = splitSectionAt(p, 32, 'Pallavi');
    expect(names(p)).toEqual(['Section 1', 'Section 2', 'Pallavi']);
    expect(starts(p)).toEqual([0, 16, 32]);
    expect(p.compose).toBeUndefined(); // markers are enough for that
    ok(p);
    p = setSectionKind(p, 1, 'interlude');
    expect(sectionsOf(p)[1]).toEqual({ ...defaultSection('interlude', 'Section 2', 16, 32) });
    expect(sectionsOf(moveSection(p, 2, 0)).map((s) => `${s.name}:${s.kind}`)).toEqual([`Pallavi:${sectionsOf(p)[2].kind}`, 'Section 1:composed', 'Section 2:interlude']);
    ok(p);
  });

  it('moves the line between two sections, not past them', () => {
    const [a, b, c] = sectionsOf(song);
    const q = moveBoundary(song, 0, a.end + 4);
    expect(starts(q).slice(0, 3)).toEqual([0, a.end + 4, c.start]);
    expect(q.markers.find((m) => m.name === b.name)?.t).toBe(a.end + 4);
    expect(q.tracks).toBe(song.tracks);
    ok(q);
    for (const at of [a.start, b.end, -3, a.end]) expect(moveBoundary(song, 0, at)).toBe(song);
    expect(moveBoundary(song, sectionsOf(song).length - 1, 8)).toBe(song);
  });

  it('joins a section to the one before it, the first to the next', () => {
    const secs = sectionsOf(song);
    const q = joinSection(song, 2);
    expect(names(q)).toEqual(names(song).filter((_, i) => i !== 2));
    expect(sectionsOf(q)[1].end).toBe(secs[2].end);
    expect(q.markers.some((m) => m.t === secs[2].start)).toBe(false);
    ok(q);
    const first = joinSection(song, 0);
    expect(names(first)).toEqual(names(song).filter((_, i) => i !== 1));
    ok(first);
    expect(joinSection(blankProject('One'), 0).markers).toEqual([]);
  });

  it('200 random edits on new and old songs keep every note where it is', () => {
    const rng = new Rng(17);
    const kinds: SectionKind[] = ['intro', 'pallavi', 'charanam', 'interlude', 'drop', 'outro'];
    for (const start of [song, old, blankProject('Blank')]) {
      const heard = JSON.stringify(compileEvents(start));
      let p = start;
      for (let k = 0; k < 200; k++) {
        const n = sectionsOf(p).length, i = rng.int(0, n - 1), at = rng.int(1, Math.max(2, Math.floor(p.lengthBeats) - 1));
        const op = rng.int(0, 3);
        p = op === 0 && n < 24 ? splitSectionAt(p, at) : op === 1 ? moveBoundary(p, i, at) : op === 2 && n > 4 ? joinSection(p, i) : setSectionKind(p, i, kinds[rng.int(0, kinds.length - 1)]);
        if (k % 20 === 0) ok(p);
      }
      expect(JSON.stringify(compileEvents(p))).toBe(heard);
      expect(p.lengthBeats).toBe(start.lengthBeats);
      const back = migrateProject(JSON.parse(JSON.stringify(projectForFile(p))));
      expect(sectionsOf(back)).toEqual(sectionsOf(p));
      expect(projectForFile(p).schema).toBeLessThanOrEqual(2);
    }
  });
});
