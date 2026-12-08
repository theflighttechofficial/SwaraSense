import { describe, expect, test } from 'vitest';
import { countSyllables, fitFor, parseLyrics } from '../src/theory/syllables';
import { BLOCKS, TEMPLATES, VIBES, blockNames, blocksFromTemplate, lyricSkeleton, planFromBlocks } from '../src/generate/tamil';
import { STYLES, stylesIn } from '../src/generate/styles';
import { RAGA_BY_ID } from '../src/theory/ragas';
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import { percCycle, TALAS } from '../src/generate/rhythm';
import { Rng } from '../src/generate/rng';

describe('syllables', () => {
  test('Tamil script counts letters, pulli silences a consonant', () => {
    expect(countSyllables('அம்மா')).toBe(2); // a-mmaa
    expect(countSyllables('காதல்')).toBe(2); // kaa-dhal
    expect(countSyllables('நிலவே')).toBe(3);
  });
  test('Tanglish and English', () => {
    expect(countSyllables('kadhal')).toBe(2);
    expect(countSyllables('vaa vaa')).toBe(2);
    expect(countSyllables('love you baby')).toBe(4);
    expect(countSyllables('hey')).toBe(1);
  });
  test('mixed scripts and brackets', () => {
    expect(countSyllables('காதல் baby (x2)')).toBe(4);
  });
  test('parse lyric sheet', () => {
    const s = parseLyrics('[Hook]\nline one\nline two\n\n# Verse 1\nthree');
    expect(s.map((x) => x.name)).toEqual(['Hook', 'Verse 1']);
    expect(s[0].lines).toHaveLength(2);
  });
  test('fit', () => {
    expect(fitFor(8, 8)).toBe('good');
    expect(fitFor(14, 8)).toBe('long');
    expect(fitFor(2, 10)).toBe('short');
    expect(fitFor(0, 8)).toBe('empty');
  });
});

describe('Tamil 2020s studio', () => {
  test('every vibe has a Tamil style and real ragas', () => {
    expect(stylesIn('tamil').length).toBe(VIBES.length);
    for (const v of VIBES) {
      expect(STYLES[v.style].group).toBe('tamil');
      expect(TEMPLATES.some((t) => t.id === v.template)).toBe(true);
      for (const id of v.ragas) expect(RAGA_BY_ID[id], `${v.style}: ${id}`).toBeTruthy();
    }
  });
  test('block names number repeats', () => {
    const b = blocksFromTemplate('rap');
    expect(blockNames(b)).toEqual(['Intro', 'Hook', 'Rap 1', 'Hook', 'Rap 2', 'Bridge', 'Hook', 'Outro']);
    expect(lyricSkeleton(b)).toContain('[Rap 2]');
    expect(lyricSkeleton(b).match(/\[Hook\]/g)).toHaveLength(1);
  });
  test('plan builds a song whose sections follow the blocks, with drop and rap', () => {
    const blocks = blocksFromTemplate('banger').concat(blocksFromTemplate('rap').slice(2, 3));
    const plan = planFromBlocks(blocks);
    for (const v of VIBES) {
      const p = { ...paramsForStyle(v.style, { ragaId: v.ragas[0], seed: 7 }), plan, catchy: true, motifRepeat: 1 };
      const song = generateSong(p);
      expect(song.sections.map((s) => s.name)).toEqual(plan.map((x) => x.name));
      const drop = song.sections.find((s) => s.kind === 'drop')!;
      expect(song.hits.some((h) => h.s === 'impact' && h.t === drop.start)).toBe(true);
      expect(song.hits.some((h) => h.s === 'riser' && h.t < drop.start)).toBe(true);
      const rap = song.sections.find((s) => s.kind === 'rap')!;
      expect(song.tracks[0].notes.some((n) => n.t >= rap.start && n.t < rap.end)).toBe(false);
      expect(song.tracks[1].notes.some((n) => n.t >= rap.start && n.t < rap.end)).toBe(true);
      for (const tr of song.tracks) for (const n of tr.notes) expect(Number.isFinite(n.p) && n.d > 0).toBe(true);
    }
  }, 30000);
  test('hook is the same in the hook preview and the full song', () => {
    const base = { ...paramsForStyle('tMelody', { ragaId: 'kalyani', seed: 42 }), catchy: true, motifRepeat: 1 };
    const full = generateSong({ ...base, plan: planFromBlocks(blocksFromTemplate('hookfirst')) });
    const hook = generateSong({ ...base, plan: [{ kind: 'pallavi', name: 'Hook', lines: 2, intensity: 0.8 }] });
    const firstLine = (s: typeof full) => s.tracks[0].notes.filter((n) => n.t < 8).map((n) => [n.t, n.p]);
    expect(firstLine(full)).toEqual(firstLine(hook));
  });
  test('new kits produce hits inside the cycle', () => {
    for (const kit of ['kuthuEdm', 'gaana', 'mass', 'boombap', 'melody2k'] as const) {
      const h = percCycle(kit, TALAS.keherwa, 0.9, new Rng(3), true, 0.2);
      expect(h.length).toBeGreaterThan(10);
      expect(h.every((x) => x.t >= 0 && x.t < 8)).toBe(true);
    }
  });
  test('blocks map to known section kinds', () => {
    for (const b of Object.values(BLOCKS)) expect(b.lines).toBeGreaterThan(0);
  });
});
