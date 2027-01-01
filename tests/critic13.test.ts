// Phase 13: the arrangement critic (FEATURES.md F13.3; PROMPTS.md: every critic fix improves its scorer).
import { describe, expect, it } from 'vitest';
import { contextFromProject } from '../src/compose/context';
import { chordMelodyFit } from '../src/compose/eval/chordMelodyFit';
import { grooveFit } from '../src/compose/eval/grooveFit';
import { ragaFit } from '../src/compose/eval/ragaFit';
import { singability } from '../src/compose/eval/singability';
import { PROFILE_BY_ID, PROFILES } from '../src/compose/styles';
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import type { StyleId } from '../src/generate/styles';
import { applyActions } from '../src/studio/actions';
import { leadTrackOf, melodyOf, withChords } from '../src/studio/chordtrack';
import { critique, MAX_SUGGESTIONS, MIN_GAIN, type RuleId, type Suggestion } from '../src/studio/critic';
import { humanize } from '../src/studio/edit';
import { projectFromProfile } from '../src/studio/fromProfile';
import { projectFromSong } from '../src/studio/fromSong';
import type { Project, Track } from '../src/studio/model';
import { playerOf } from '../src/studio/players';
import { deleteSection, sectionsOf } from '../src/studio/sections';

const base = projectFromProfile(PROFILE_BY_ID.massHookAnthem, { raga: 'mohanam', seed: 5 });
const lead = leadTrackOf(base)!;
const edit = (p: Project, id: string, fn: (t: Track) => Track): Project => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? fn(t) : t)) });
const notes = (t: Track, fn: (n: NonNullable<Track['regions'][number]['notes']>[number], i: number) => NonNullable<Track['regions'][number]['notes']>[number]): Track => ({ ...t, regions: t.regions.map((r) => ({ ...r, ...(r.notes ? { notes: r.notes.map(fn) } : {}) })) });
const by = (c: string) => base.tracks.find((t) => playerOf(base, t)?.composer === c)!;
const find = (p: Project, rule: RuleId): Suggestion => { const s = critique(p).find((x) => x.rule === rule); expect(s, `${rule} was not found`).toBeDefined(); return s!; };

/** Fixes a suggestion and checks it from the outside: its measure went up, and the critic no longer says it (or says it less). */
function fixes(p: Project, rule: RuleId, scorer?: (p: Project) => number): Project {
  const s = find(p, rule);
  expect(s.fixed, rule).toBeGreaterThanOrEqual(s.score + MIN_GAIN);
  const q = applyActions(p, s.fix.actions);
  const again = critique(q).find((x) => x.id === s.id);
  if (again) expect(again.score, `${rule} after the fix`).toBeGreaterThan(s.score);
  if (scorer) expect(scorer(q), `${rule}: the scorer`).toBeGreaterThan(scorer(p));
  expect(s.text.length).toBeGreaterThan(20);
  expect(s.fix.label.length).toBeGreaterThan(5);
  return q;
}

describe('each rule finds its problem and its fix raises the scorer', () => {
  it('notes outside the raga (ragaFit)', () => {
    const p = edit(base, lead.id, (t) => notes(t, (n, i) => (i % 7 ? n : { ...n, p: n.p + 1 })));
    fixes(p, 'raga', (x) => ragaFit(melodyOf(x), contextFromProject(x)).score);
  });
  it('phrases that never come to rest (ragaFit)', () => {
    // every phrase end moved off Mohanam's resting notes (Sa, Ga, Pa) onto Ri, with a rest after it
    const p = edit(base, lead.id, (t) => ({ ...t, regions: t.regions.map((r) => ({ ...r, notes: r.notes!.map((n, i, a) => { const next = a[i + 1]; const end = !next || Math.floor(next.t / 8) > Math.floor(n.t / 8); return end ? { ...n, p: base.tonicMidi + 2, d: Math.max(0.25, Math.min(n.d, (next ? next.t : r.length) - n.t - 0.75)) } : n; }) })) }));
    fixes(p, 'rests', (x) => ragaFit(melodyOf(x), contextFromProject(x)).score);
  });
  it('no room to breathe, and a melody out of reach (singability)', () => {
    // the tune as composer version 4 left it: every phrase held until the next one begins
    const held = edit(base, lead.id, (t) => ({ ...t, regions: t.regions.map((r) => ({ ...r, notes: r.notes!.map((n, i, a) => ({ ...n, d: (a[i + 1]?.t ?? r.length) - n.t })) })) }));
    fixes(held, 'breath', (x) => singability(melodyOf(x), contextFromProject(x)).score);
    expect(critique(base).some((x) => x.rule === 'breath')).toBe(false);
    const s = sectionsOf(base)[4];
    const high = edit(base, lead.id, (t) => ({ ...t, regions: t.regions.map((r) => (r.start >= s.start && r.start < s.end ? { ...r, notes: r.notes!.map((n) => ({ ...n, p: n.p + 24 })) } : r)) }));
    const q = fixes(high, 'range', (x) => singability(melodyOf(x), contextFromProject(x)).score);
    expect(Math.max(...melodyOf(q).map((n) => n.p))).toBeLessThan(Math.max(...melodyOf(high).map((n) => n.p)));
  });
  it('a hook that does not come back', () => {
    const secs = sectionsOf(base);
    const last = secs.map((s) => s.kind).lastIndexOf('interlude');
    const hook = by('hook');
    const p = edit(base, hook.id, (t) => ({ ...t, regions: t.regions.filter((r) => r.start < secs[last].start) }));
    fixes(p, 'hook-return');
    // and when no hook section follows at all, the fix is to play the section again
    let cut = base;
    for (let i = secs.length - 1; i > last; i--) cut = deleteSection(cut, i);
    const s = find(cut, 'hook-return');
    expect(s.fix.actions[0]).toMatchObject({ do: 'section', op: 'repeat' });
    expect(s.text).toMatch(/doesn't return after/);
    expect(sectionsOf(applyActions(cut, s.fix.actions)).length).toBe(sectionsOf(cut).length + 1);
  });
  it('a section with nothing in it', () => {
    const s = sectionsOf(base)[4];
    const p: Project = { ...base, tracks: base.tracks.map((t) => ({ ...t, regions: t.regions.filter((r) => r.start !== s.start) })) };
    const q = fixes(p, 'empty');
    expect(q.tracks.filter((t) => t.regions.some((r) => r.start >= s.start && r.start < s.end)).length).toBeGreaterThan(4);
  });
  it('parts that clash down low', () => {
    const strings = by('strings');
    const p = edit(base, strings.id, (t) => notes(t, (n) => { let m = n.p; while (m > base.tonicMidi - 14) m -= 12; return { ...n, p: m }; }));
    const s = find(p, 'low-clash');
    expect(s.text).toMatch(/clash in the low register in .*\(bars \d+-\d+\)/);
    fixes(p, 'low-clash');
  });
  it('chords that fight the melody (chordMelodyFit)', () => {
    const p = withChords(base, Array.from({ length: 27 }, (_, i) => ({ t: i * 8, d: 8, root: 1, quality: 'maj', extensions: [], ragaSafe: false })));
    const s = find(p, 'chords');
    const at = s.span!;
    const fit = (x: Project) => chordMelodyFit(melodyOf(x).filter((n) => n.t >= at.from && n.t < at.to), contextFromProject(x)).score;
    expect(fit(fixes(p, 'chords'))).toBeGreaterThan(fit(p) + 0.2);
  });
  it('loose drums (grooveFit)', () => {
    const drums = by('drums');
    const p = edit(base, drums.id, (t) => ({ ...t, regions: t.regions.map((r) => ({ ...r, hits: humanize(r.hits!.map((h) => ({ t: h.t, d: 0.1, p: 60, v: h.v })), 0.12, 0, 3).map((n, i) => ({ ...r.hits![i], t: n.t })) })) }));
    const hits = (x: Project) => x.tracks.find((t) => t.id === drums.id)!.regions.flatMap((r) => r.hits!.map((h) => ({ ...h, t: r.start + h.t })));
    fixes(p, 'timing', (x) => grooveFit({ notes: [], hits: hits(x) }, contextFromProject(x)).score);
  });
  it('an arrangement that is busiest where it should be quiet', () => {
    // the quiet intro and outro get the drop's drums three times over, the rest next to none
    const drums = by('drums');
    const drop = drums.regions.find((r) => r.start === 64)!;
    const p = edit(base, drums.id, (t) => ({ ...t, regions: t.regions.map((r) => (r.start === 0 || r.start === 208 ? { ...r, hits: [0, 0.125, 0.0625].flatMap((d) => drop.hits!.filter((h) => h.t < r.length - 0.2).map((h) => ({ ...h, t: h.t + d }))) } : { ...r, hits: r.hits!.filter((_, i) => i % 6 === 0) })) }));
    fixes(p, 'shape');
  });
  it('a second verse that copies the first', () => {
    const p0 = projectFromProfile(PROFILE_BY_ID.folkOrchestral80s, { raga: 'kalyani', seed: 2 });
    const v = sectionsOf(p0).filter((s) => s.kind === 'charanam');
    expect(v.length).toBe(2);
    const p: Project = { ...p0, tracks: p0.tracks.map((t) => ({ ...t, regions: t.regions.map((r) => { const first = t.regions.find((x) => x.start === v[0].start); return r.start === v[1].start && first ? { ...r, notes: first.notes, hits: first.hits } : r; }) })) };
    fixes(p, 'same');
  });
});

describe('the critic on whole songs', () => {
  it('every fix it offers on 40 songs improves its measure, whatever the style', () => {
    const songs: Project[] = PROFILES.filter((p) => !p.legacy).map((prof, i) => projectFromProfile(prof, { raga: ['mohanam', 'kalyani', 'kharaharapriya', 'hindolam'][i % 4], seed: i + 11 }));
    for (const st of ['film80s', 'tKuthu', 'romantic', 'devotional', 'edm', 'tGaana', 'lofi', 'cinematic', 'teMass', 'classical', 'tMelody', 'trap', 'indie', 'rnb'] as StyleId[]) { const pr = { ...paramsForStyle(st, { ragaId: 'kalyani' }), seed: 7 }; songs.push(projectFromSong(generateSong(pr), pr)); }
    expect(songs.length).toBeGreaterThanOrEqual(40);
    let n = 0;
    for (const p of songs) {
      const list = critique(p);
      expect(list.length).toBeLessThanOrEqual(MAX_SUGGESTIONS);
      for (const s of list) {
        n++;
        expect(s.fixed, `${p.name}: ${s.text}`).toBeGreaterThan(s.score);
        const again = critique(applyActions(p, s.fix.actions)).find((x) => x.id === s.id);
        if (again) expect(again.score, `${p.name}: ${s.id}`).toBeGreaterThan(s.score);
      }
    }
    expect(n).toBeGreaterThan(20);
  });
  it('is deterministic and leaves the project alone', () => {
    const before = JSON.stringify(base);
    const plain = (s: Suggestion[]) => JSON.stringify(s);
    expect(plain(critique(base))).toBe(plain(critique(base)));
    expect(JSON.stringify(base)).toBe(before);
    expect(critique({ ...base, tracks: [] })).toEqual([]);
  });
});
