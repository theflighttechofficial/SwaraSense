import { describe, expect, it } from 'vitest';
import { getRaga, RAGAS } from '../src/theory/ragas';
import { brightness, easternStep, ragaMeters, ragasForFeeling, styleForRaga, tasteTestSong, tasteTune, TASTE_BEATS } from '../src/theory/guide';
import { WIZARD_MOODS } from '../src/theory/feel';
import { STYLES } from '../src/generate/styles';

describe('raga colour meters', () => {
  it('orders familiar ragas from bright to dark', () => {
    const b = (id: string) => brightness(getRaga(id));
    expect(b('kalyani')).toBeGreaterThan(b('shankarabharanam'));
    expect(b('shankarabharanam')).toBeGreaterThan(b('kharaharapriya'));
    expect(b('kharaharapriya')).toBeGreaterThan(b('natabhairavi'));
    expect(b('natabhairavi')).toBeGreaterThan(b('todi'));
  });
  it('flags the Middle-Eastern step only where it exists', () => {
    expect(easternStep(getRaga('mayamalavagowla'))).toBe(true);
    expect(easternStep(getRaga('shankarabharanam'))).toBe(false);
    expect(easternStep(getRaga('mohanam'))).toBe(false);
  });
  it('gives every raga four meters in range with a plain sentence', () => {
    for (const r of RAGAS) {
      const m = ragaMeters(r);
      expect(m).toHaveLength(4);
      for (const x of m) { expect(x.value).toBeGreaterThanOrEqual(0); expect(x.value).toBeLessThanOrEqual(1); expect(x.say.length).toBeGreaterThan(10); }
    }
  });
});

describe('same tune, different raga', () => {
  it('uses only the raga notes and keeps the rhythm identical', () => {
    const a = tasteTune(getRaga('mohanam'));
    const b = tasteTune(getRaga('todi'));
    expect(a.map((n) => [n.t, n.d])).toEqual(b.map((n) => [n.t, n.d]));
    expect(a[a.length - 1].t + a[a.length - 1].d).toBe(TASTE_BEATS);
    for (const n of a) expect(getRaga('mohanam').notes).toContain(((n.p % 12) + 12) % 12);
    for (const n of b) expect(getRaga('todi').notes).toContain(((n.p % 12) + 12) % 12);
    expect(a.map((n) => n.p)).not.toEqual(b.map((n) => n.p));
  });
  it('builds one song with a section per raga', () => {
    const s = tasteTestSong(['kalyani', 'todi', 'mohanam'], 61, 'flute');
    expect(s.sections.map((x) => x.name)).toEqual(['Kalyani', 'Todi', 'Mohanam'].map((n) => getRaga(n.toLowerCase()).name));
    expect(s.tracks[0].notes.length).toBe(3 * tasteTune(getRaga('kalyani')).length);
    expect(s.lengthBeats).toBe(s.sections[2].end);
  });
});

describe('feeling finder', () => {
  it('returns real ragas and a real style for every feeling', () => {
    for (const m of WIZARD_MOODS) {
      const list = ragasForFeeling(m.id);
      expect(list.length).toBeGreaterThan(2);
      for (const r of list) { expect(r.id).toBe(m.picks[list.indexOf(r)]); expect(STYLES[styleForRaga(r)]).toBeTruthy(); }
    }
  });
});
