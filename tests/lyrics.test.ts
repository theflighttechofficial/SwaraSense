import { describe, expect, it } from 'vitest';
import { THEMES, THEME_LIST, type Role } from '../src/lyrics/bank';
import { emptyMemory, remember, rhymeKey, writeLyrics, type LyricSectionSpec } from '../src/lyrics/write';
import { countSyllables } from '../src/theory/syllables';

const SECS: LyricSectionSpec[] = [
  { name: 'Intro', type: 'intro', lines: 2 },
  { name: 'Hook', type: 'hook', lines: 4, targets: [5, 9, 5, 9] },
  { name: 'Verse 1', type: 'verse', lines: 4, targets: [10, 10, 9, 10] },
  { name: 'Hook', type: 'hook', lines: 4 },
  { name: 'Rap', type: 'rap', lines: 4 },
  { name: 'Verse 2', type: 'verse', lines: 4 },
  { name: 'Drop', type: 'drop', lines: 4 },
];

describe('phrase banks', () => {
  it('every line has all three languages, balanced slots and no copied placeholders', () => {
    for (const th of THEME_LIST) {
      for (const k of ['a', 'n', 'p', 't'] as const) expect(th.fill[k].length, `${th.id}.${k}`).toBeGreaterThan(2);
      for (const [role, list] of Object.entries(th.lines) as [Role, [string, string, string][]][]) for (const tri of list) {
        const slots = tri.map((s) => (s.match(/\{[anpt]\}/g) ?? []).sort().join(''));
        expect(slots[1], `${th.id}.${role}: ${tri[0]}`).toBe(slots[0]);
        expect(slots[2], `${th.id}.${role}: ${tri[0]}`).toBe(slots[0]);
        expect(/[஀-௿]/.test(tri[1]), tri[1]).toBe(true);
        expect(/[஀-௿]/.test(tri[0] + tri[2])).toBe(false);
      }
      for (const r of ['chant', 'hook', 'rap'] as Role[]) expect(th.lines[r]?.length, `${th.id}.${r}`).toBeGreaterThan(2);
    }
  });
});

describe('lyric writer', () => {
  it('is reproducible for a seed and memory', () => {
    const a = writeLyrics({ sections: SECS, theme: 'love', lang: 'tanglish', seed: 5 });
    const b = writeLyrics({ sections: SECS, theme: 'love', lang: 'tanglish', seed: 5 });
    expect(a.text).toBe(b.text);
  });

  it('writes one block per unique section, skips instrumental ones, and repeats the chant in the hook', () => {
    const r = writeLyrics({ sections: SECS, theme: 'mass', lang: 'tanglish', seed: 9 });
    const heads = r.text.split('\n').filter((l) => l.startsWith('['));
    expect(heads).toEqual(['[Hook]', '[Verse 1]', '[Rap]', '[Verse 2]']);
    const hook = r.lines.filter((l) => l.section === 'Hook');
    expect(hook).toHaveLength(4);
    expect(hook[2].text).toBe(hook[0].text);
    expect(hook[1].text).not.toBe(hook[3].text);
    expect(r.text).not.toMatch(/\{[anpt]\}/);
  });

  it('writes in the chosen script', () => {
    for (const th of THEME_LIST) {
      const ta = writeLyrics({ sections: SECS, theme: th.id, lang: 'tamil', seed: 3 });
      for (const l of ta.lines) expect(/[஀-௿]/.test(l.text), l.text).toBe(true);
      const en = writeLyrics({ sections: SECS, theme: th.id, lang: 'english', seed: 3 });
      for (const l of en.lines) expect(/[஀-௿]/.test(l.text)).toBe(false);
      const mix = writeLyrics({ sections: SECS, theme: th.id, lang: 'mix', seed: 3 });
      for (const l of mix.lines) expect(/[஀-௿]/.test(l.text), l.text).toBe(l.section !== 'Rap');
    }
  });

  it('does not repeat a line within a sheet except the hook chant', () => {
    for (const th of THEME_LIST) for (const seed of [1, 2, 3]) {
      const r = writeLyrics({ sections: SECS, theme: th.id, lang: 'tanglish', seed });
      const sung = r.lines.filter((l, i) => !(l.section === 'Hook' && i === 2));
      const texts = sung.map((l) => l.text);
      expect(new Set(texts).size, `${th.id}/${seed}`).toBe(texts.length);
    }
  });

  it('steers toward the syllable target', () => {
    let near = 0, total = 0;
    for (const th of THEME_LIST) for (const seed of [1, 2, 3, 4]) {
      const r = writeLyrics({ sections: [{ name: 'Verse', type: 'verse', lines: 4, targets: [8, 8, 8, 8] }], theme: th.id, lang: 'tanglish', seed });
      for (const l of r.lines) { total++; if (Math.abs(countSyllables(l.text) - 8) <= 3) near++; }
    }
    expect(near / total).toBeGreaterThan(0.6);
  });

  it('remembers earlier sheets and avoids their lines and verse shapes', () => {
    let mem = emptyMemory();
    let repeatsWith = 0, repeatsWithout = 0;
    const first = writeLyrics({ sections: SECS, theme: 'friendship', lang: 'english', seed: 1, memory: mem });
    mem = remember(mem, first);
    for (let s = 2; s <= 6; s++) {
      const withMem = writeLyrics({ sections: SECS, theme: 'friendship', lang: 'english', seed: s, memory: mem });
      const without = writeLyrics({ sections: SECS, theme: 'friendship', lang: 'english', seed: s });
      repeatsWith += withMem.ids.filter((id) => first.ids.includes(id)).length;
      repeatsWithout += without.ids.filter((id) => first.ids.includes(id)).length;
      expect(withMem.shapes[0]).not.toBe(first.shapes[0]);
    }
    expect(repeatsWith).toBeLessThan(repeatsWithout);
    expect(mem.ids.length).toBe(first.ids.length);
  });

  it('rhyme keys match lines that end alike', () => {
    expect(rhymeKey('naan kanavu aanen')).toBe(rhymeKey('unnai paarthen'));
    expect(rhymeKey('உன்னைப் பார்த்தேன்')).toBe(rhymeKey('நான் ஆனேன்'));
    expect(rhymeKey('the beat is tight')).toBe(rhymeKey('all night'));
  });

  it('has six themes', () => {
    expect(Object.keys(THEMES)).toEqual(['love', 'heartbreak', 'mass', 'dance', 'friendship', 'motivation']);
  });
});
