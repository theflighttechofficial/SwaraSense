// Phase 8: the swara score view of a Studio region, both ways.
import { describe, expect, it } from 'vitest';
import { applyScore, scoreOf } from '../src/studio/score';
import { Grammar } from '../src/generate/grammar';
import { TALAS } from '../src/generate/rhythm';
import { getRaga } from '../src/theory/ragas';
import type { StudioNote } from '../src/studio/model';

const raga = getRaga('mayamalavagowla');
const tonic = 60;
const g = new Grammar(raga, -24, 36);
const mel = (ps: number[], d = 1): StudioNote[] => ps.map((p, i) => ({ t: i * d, d, p: tonic + p, v: 0.8 }));

describe('swara score', () => {
  it('writes notes as swaras with tala lines', () => {
    const s = scoreOf(mel([0, 1, 4, 5, 7, 8, 11, 12]), raga, tonic, TALAS.adi);
    expect(s.text).toBe("S R G M | P D | N S' ||");
    expect(s.unit).toBe(1);
    expect(s.shown).toHaveLength(8);
    const s2 = scoreOf(mel([0, 4, 7, 12, 7, 4], 0.5), raga, tonic, TALAS.rupaka);
    expect(s2.unit).toBe(0.5);
    expect(s2.text.split('|').length).toBeGreaterThan(1);
  });

  it('round-trips: applying the unchanged text keeps the notes as they are', () => {
    const notes = mel([0, 1, 4, 5, 7, 8, 11, 12, 11, 8, 7, 5, 4, 1, 0, -1]);
    notes[3] = { ...notes[3], v: 0.4, a: 'accent', pr: 0.5 };
    const s = scoreOf(notes, raga, tonic, TALAS.adi);
    const r = applyScore(notes, s, s.text, g, tonic);
    expect(r.errors).toEqual([]);
    expect(r.notes).toEqual(notes);
  });

  it('an edit in the text changes the notes, and kept notes keep their details', () => {
    const notes = mel([0, 1, 4, 5]);
    notes[0] = { ...notes[0], v: 0.33 };
    const s = scoreOf(notes, raga, tonic, TALAS.adi);
    const r = applyScore(notes, s, 'S R G , P', g, tonic);
    expect(r.errors).toEqual([]);
    expect(r.notes.map((n) => [n.t, n.d, n.p - tonic])).toEqual([[0, 1, 0], [1, 1, 1], [2, 2, 4], [4, 1, 7]]);
    expect(r.notes[0].v).toBe(0.33);
    expect(r.lengthBeats).toBe(5);
  });

  it('chords: the score shows the top line and keeps the rest', () => {
    const notes: StudioNote[] = [...mel([0, 4, 7]), { t: 0, d: 1, p: tonic - 5, v: 0.6 }, { t: 1, d: 1, p: tonic - 8, v: 0.6 }];
    const s = scoreOf(notes, raga, tonic, TALAS.adi);
    expect(s.shown).toHaveLength(3);
    expect(s.text.startsWith('S G P')).toBe(true);
    const r = applyScore(notes, s, 'S G M', g, tonic);
    expect(r.notes).toHaveLength(5);
    expect(r.notes.filter((n) => n.p < tonic)).toHaveLength(2);
    expect(r.notes.some((n) => n.p === tonic + 5)).toBe(true);
  });

  it('a parse error changes nothing; off-grid notes are counted and kept', () => {
    const notes = mel([0, 1]);
    const s = scoreOf(notes, raga, tonic, TALAS.adi);
    const bad = applyScore(notes, s, 'S X@ R', g, tonic);
    expect(bad.errors.length).toBeGreaterThan(0);
    expect(bad.notes).toBe(notes);
    const off: StudioNote[] = [{ t: 0.02, d: 0.97, p: tonic, v: 0.8 }, { t: 1, d: 1, p: tonic + 4, v: 0.8 }];
    const so = scoreOf(off, raga, tonic, TALAS.adi, 1);
    expect(so.rounded).toBe(1);
    expect(applyScore(off, so, so.text, g, tonic).notes).toEqual(off);
  });
});
