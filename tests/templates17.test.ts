// Phase 17 (FEATURES.md F17.4): project templates. Each one builds a valid project with players, sounds, sections and a
// mix but no notes; written, it is the project its style builds; the user's own templates keep a project without its notes
// or with them.
import { beforeEach, describe, expect, it } from 'vitest';
import { contextFromProject, validateContext } from '../src/compose/context';
import { parsePlayer } from '../src/compose/part';
import { PROFILES, validateProfile } from '../src/compose/styles';
import { getRaga, isRagaId } from '../src/theory/ragas';
import { compileEvents } from '../src/studio/compile';
import { projectFromProfile } from '../src/studio/fromProfile';
import { memoryKV, setLibraryKV } from '../src/studio/library/kv';
import { MIX_STYLES } from '../src/studio/mixpresets';
import { beatsToSeconds, migrateProject, projectForFile, type Project } from '../src/studio/model';
import { sectionsOf } from '../src/studio/sections';
import { MAX_OWN, projectFromOwn, projectFromTemplate, TEMPLATE_GROUPS, templateOf, templateProfile, TEMPLATES, useTemplates, writtenFromTemplate } from '../src/studio/templates';

/** Everything of a project but its ids and times. */
const plain = (p: Project) => {
  const ids = new Map([...p.tracks, ...(p.buses ?? [])].map((t, i) => [t.id, `#${i}`]));
  return JSON.stringify({ ...p, id: '', createdAt: 0, updatedAt: 0 }, (k, v) => (k === 'id' ? undefined : typeof v === 'string' && ids.has(v) ? ids.get(v) : v));
};

describe('project templates', () => {
  it('are complete: known style, raga, mix and group, with ids and names of their own', () => {
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
    expect(new Set(TEMPLATES.map((t) => t.name)).size).toBe(TEMPLATES.length);
    for (const g of TEMPLATE_GROUPS) expect(TEMPLATES.some((t) => t.group === g), g).toBe(true);
    for (const t of TEMPLATES) {
      expect(isRagaId(t.raga), t.id).toBe(true);
      expect(MIX_STYLES.some((m) => m.id === t.mix), t.id).toBe(true);
      expect(t.plain.length, t.id).toBeGreaterThan(20);
      if (t.record) { expect(t.profile, t.id).toBeUndefined(); continue; }
      const p = templateProfile(t)!;
      expect(PROFILES.some((x) => x.id === t.profile), t.id).toBe(true);
      expect(validateProfile(p), t.id).toEqual([]);
      if (typeof t.form === 'string') expect(p.forms.some((f) => f.id === t.form), t.id).toBe(true);
      if (p.scales) expect(p.scales, t.id).toContain(t.raga);
      else expect(getRaga(t.raga).system, t.id).toBeUndefined();
      // a section names players only when the style has them
      for (const s of p.forms[0].sections) for (const c of s.players ?? []) expect(Object.keys(p.players), `${t.id} ${s.name}`).toContain(c);
    }
  });

  it('build a project with players, sounds, sections, chords and a mix, and no notes but a drone', () => {
    for (const t of TEMPLATES) {
      const p = projectFromTemplate(t, { seed: 7 });
      expect(p.ragaId).toBe(t.raga);
      expect(p.name).toContain(t.name);
      for (const x of p.tracks) if (x.role !== 'drone') expect(x.regions, `${t.id} ${x.name}`).toEqual([]);
      expect(new Set(p.tracks.map((x) => x.id)).size).toBe(p.tracks.length);
      const back = migrateProject(JSON.parse(JSON.stringify(projectForFile(p))));
      expect(back.tracks.length).toBe(p.tracks.length);
      expect(projectForFile(p).schema).toBe(2);
      if (t.record) {
        expect(p.tracks.filter((x) => x.kind === 'audio').length).toBeGreaterThanOrEqual(2);
        expect(p.tracks[0].armed).toBe(true);
        expect(p.tracks[0].inserts?.length).toBeGreaterThan(2);
        continue;
      }
      expect(p.tracks.filter((x) => parsePlayer(x.player)).length, t.id).toBeGreaterThanOrEqual(2);
      const ctx = contextFromProject(p), secs = sectionsOf(p);
      expect(validateContext(ctx), t.id).toEqual([]);
      expect(ctx.styleProfileId).toBe(t.profile);
      expect(ctx.chordTrack.length, t.id).toBeGreaterThan(0);
      expect(secs[secs.length - 1].end).toBe(p.lengthBeats);
      expect(p.markers.map((m) => m.name)).toEqual(secs.map((s) => s.name));
      const sec = beatsToSeconds(p, p.lengthBeats);
      expect(sec, t.id).toBeGreaterThan(20);
      expect(sec, t.id).toBeLessThan(260);
    }
  });

  it('are the length they say', () => {
    const len = (id: string) => { const p = projectFromTemplate(TEMPLATES.find((t) => t.id === id)!); return beatsToSeconds(p, p.lengthBeats); };
    expect(Math.abs(len('reel-hook') - 30)).toBeLessThan(3);
    expect(Math.abs(len('title-theme') - 90)).toBeLessThan(10);
    expect(Math.abs(len('chase') - 60)).toBeLessThan(6);
  });

  it('written, have every part, follow raga, Sa, tempo and seed, and come out the same for the same seed', async () => {
    const own = TEMPLATES.filter((t) => Array.isArray(t.form)); // the song forms made for the templates
    expect(own.length).toBeGreaterThanOrEqual(6);
    for (const t of own) {
      const o = { seed: 11, raga: 'hamsadhwani', sa: 57, bpm: 96 };
      const p = await writtenFromTemplate(t, o);
      expect([p.ragaId, p.tonicMidi, p.bpm], t.id).toEqual(['hamsadhwani', 57, 96]);
      expect(plain(await writtenFromTemplate(t, o)), t.id).toBe(plain(p));
      const evs = compileEvents(p).filter((e) => e.kind === 'note' || e.kind === 'hit');
      const playing = new Set(evs.map((e) => ('track' in e ? e.track : '')));
      expect(playing.size, t.id).toBe(p.tracks.length);
      // every section is played, except where everybody rests
      for (const s of sectionsOf(p)) expect(evs.some((e) => e.t >= s.start - 1e-6 && e.t < s.end), `${t.id} ${s.name}`).toBe(true);
    }
  }, 60000);

  it('with a style\'s own song form are what the style builds, plus the mix', async () => {
    const t = TEMPLATES.find((x) => x.id === 'mass-anthem')!;
    const a = await writtenFromTemplate(t, { seed: 5 });
    const b = projectFromProfile(templateProfile(t)!, { raga: t.raga, seed: 5 });
    expect(a.tracks.map((x) => x.regions.map((r) => r.notes ?? r.hits))).toEqual(b.tracks.map((x) => x.regions.map((r) => r.notes ?? r.hits)));
    expect(a.buses?.length).toBeGreaterThan(0);
  });
});

describe('templates of your own', () => {
  beforeEach(() => { setLibraryKV(memoryKV()); useTemplates.setState({ ready: false, list: [] }); });
  const song = projectFromProfile(PROFILES.find((p) => p.id === 'devotionalBhajan')!, { seed: 3 });

  it('keep tracks, sounds, players, sections and mix, and leave the notes out', () => {
    const t = templateOf(song, '  My bhajan ', false);
    const p = projectFromOwn(t);
    expect(p.name).toBe('My bhajan');
    expect(p.id).not.toBe(song.id);
    expect(sectionsOf(p)).toEqual(sectionsOf(song));
    expect(p.tracks.map((x) => [x.name, x.patch?.id, x.player, x.mix])).toEqual(song.tracks.map((x) => [x.name, x.patch?.id, x.player, x.mix]));
    expect(p.tracks.filter((x) => x.regions.length).map((x) => x.role)).toEqual(['drone']);
    expect(song.tracks[0].regions.length).toBeGreaterThan(0); // the open project is untouched
    const full = projectFromOwn(templateOf(song, 'With notes', true));
    expect(JSON.stringify(compileEvents(full))).toBe(JSON.stringify(compileEvents(song)));
  });

  it('are kept on the device, replaced by name, and deleted', async () => {
    const s = () => useTemplates.getState();
    await s().save(song, 'Bhajan', false);
    await s().save({ ...song, bpm: 91 }, 'bhajan', true);
    await s().save(song, 'Other', false);
    expect(s().list.map((t) => [t.name, t.notes])).toEqual([['Other', false], ['bhajan', true]]);
    useTemplates.setState({ ready: false, list: [] });
    await s().load();
    expect(s().list.map((t) => t.name)).toEqual(['Other', 'bhajan']);
    expect(projectFromOwn(s().list[1]).bpm).toBe(91);
    await s().remove(s().list[0].id);
    useTemplates.setState({ ready: false, list: [] });
    await s().load();
    expect(s().list.map((t) => t.name)).toEqual(['bhajan']);
    for (let i = 1; i < MAX_OWN; i++) await s().save(templateSmall, `T${i}`, false);
    await expect(s().save(song, 'One more', false)).rejects.toThrow(/Delete one first/);
    await s().save(song, 'T1', false); // replacing one still works
    expect(s().list.length).toBe(MAX_OWN);
  });
  const templateSmall: Project = { ...song, tracks: song.tracks.slice(0, 1).map((t) => ({ ...t, regions: [] })) };
});
