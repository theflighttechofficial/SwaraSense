import { describe, expect, it } from 'vitest';
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import { buildSong, restyleParams, sectionGroups, spliceSongs } from '../src/generate/ideas';
import type { StyleId } from '../src/generate/styles';

const lead = (s: ReturnType<typeof generateSong>) => s.tracks.find((t) => t.id === 'lead')!.notes.map((n) => [n.t, n.p, n.d]);

describe('ideas: mixing sections from several takes', () => {
  const p = { ...paramsForStyle('tMelody', { ragaId: 'kalyani', seed: 11 }), structure: 'short' as const };
  const seeds = [11, 22, 33];
  const songs = seeds.map((seed) => generateSong({ ...p, seed }));

  it('takes have the same sections in the same places', () => {
    for (const s of songs) expect(s.sections.map((x) => [x.name, x.start, x.end])).toEqual(songs[0].sections.map((x) => [x.name, x.start, x.end]));
  });

  it('each section comes from its chosen take', () => {
    const pick = songs[0].sections.map((_, i) => i % 3);
    const mix = spliceSongs(songs, pick);
    songs[0].sections.forEach((sec, i) => {
      const win = (s: typeof mix) => lead(s).filter(([t]) => t >= sec.start - 1e-6 && t < sec.end - 1e-6);
      expect(win(mix), sec.name).toEqual(win(songs[pick[i]]));
      const hits = (s: typeof mix) => s.hits.filter((h) => h.t >= sec.start - 1e-6 && h.t < sec.end - 1e-6).length;
      expect(hits(mix)).toBe(hits(songs[pick[i]]));
    });
    expect(mix.lengthBeats).toBe(songs[0].lengthBeats);
  });

  it('a recipe rebuilds the same song', () => {
    const recipe = { seeds, pick: songs[0].sections.map((_, i) => (i * 7) % 3) };
    expect(JSON.stringify(buildSong({ ...p, ideas: recipe }))).toBe(JSON.stringify(buildSong({ ...p, ideas: recipe })));
    expect(JSON.stringify(buildSong({ ...p, ideas: undefined }))).toBe(JSON.stringify(generateSong(p)));
  });

  it('groups repeated sections by name', () => {
    const g = sectionGroups(songs[0]);
    expect(g.find((x) => x.name === 'Pallavi')!.indexes.length).toBe(2);
    expect(g.reduce((a, x) => a + x.indexes.length, 0)).toBe(songs[0].sections.length);
  });
});

describe('restyle keeps the melody', () => {
  const pairs: [StyleId, StyleId][] = [['film80s', 'trap'], ['tKuthu', 'c26Sad'], ['tMelody', 'edm'], ['romantic', 'c26Bgm'], ['classical', 'lofi']];
  it('lead notes are identical, the arrangement changes', () => {
    for (const [a, b] of pairs) {
      const p = paramsForStyle(a, { ragaId: 'mohanam', seed: 5 });
      const q = restyleParams(p, b);
      const s1 = generateSong(p), s2 = generateSong(q);
      expect(lead(s2), `${a} -> ${b}`).toEqual(lead(s1));
      expect(s2.style).toBe(b);
      expect(JSON.stringify(s2.hits) !== JSON.stringify(s1.hits) || s2.bpm !== s1.bpm).toBe(true);
    }
  });
  it('works for version-1 takes too', () => {
    const p = { ...paramsForStyle('film80s', { ragaId: 'kalyani', seed: 8 }), genVersion: 1 };
    expect(lead(generateSong(restyleParams(p, 'tKuthu')))).toEqual(lead(generateSong(p)));
  });
});
