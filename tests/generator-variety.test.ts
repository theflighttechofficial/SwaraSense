// Generator version 2: per-style phrasing. Version 1 output must not change (saved seeds reproduce),
// and version 2 melodies must actually differ between styles, not only in tempo and instruments.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { GEN_VERSION, generateSong, paramsForStyle, type GenParams } from '../src/generate/arrange';
import { STYLES, type StyleId } from '../src/generate/styles';
import { PHRASINGS, STYLE_PHRASING, phraseRhythm, phrasingFor } from '../src/generate/phrasing';
import { Rng } from '../src/generate/rng';
import { getRaga } from '../src/theory/ragas';
import type { NoteEv } from '../src/generate/types';
import { check } from './util/check';

const fnv = (s: string) => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; } return x.toString(16); };
const leadOf = (p: GenParams): NoteEv[] => generateSong(p).tracks.find((t) => t.id === 'lead')!.notes;

function stats(notes: NoteEv[]) {
  const ps = notes.map((n) => n.p);
  const mean = ps.reduce((a, b) => a + b, 0) / ps.length;
  let rep = 0, leap = 0;
  for (let i = 1; i < ps.length; i++) { const d = Math.abs(ps[i] - ps[i - 1]); if (d === 0) rep++; if (d >= 5) leap++; }
  const dur = notes.reduce((a, n) => a + n.d, 0) / notes.length;
  return { mean, rep: rep / ps.length, leap: leap / ps.length, dur };
}

function profile(style: StyleId) {
  const acc = { mean: 0, rep: 0, leap: 0, dur: 0 };
  const ragas = ['kalyani', 'mohanam', 'shankarabharanam', 'kharaharapriya', 'hamsadhwani', 'todi'];
  for (const ragaId of ragas) for (const seed of [3, 17, 29]) {
    const s = stats(leadOf({ ...paramsForStyle(style, { ragaId, seed }), structure: 'short' }));
    for (const k of Object.keys(acc) as (keyof typeof acc)[]) acc[k] += s[k] / (ragas.length * 3);
  }
  return acc;
}

describe('generator version 1 is frozen', () => {
  it('reproduces every saved take bit for bit', () => {
    const want = JSON.parse(readFileSync('tests/fixtures/generator-v1-fingerprints.json', 'utf8')) as Record<string, string>;
    let n = 0;
    for (const key of Object.keys(want)) {
      const [style, ragaId, seed, catchy] = key.split('/');
      const p = { ...paramsForStyle(style as StyleId, { ragaId, seed: Number(seed) }), genVersion: 1 };
      const got = fnv(JSON.stringify(generateSong(catchy ? { ...p, catchy: true, structure: 'short' } : p)));
      expect(got, key).toBe(want[key]);
      n++;
    }
    expect(n).toBe(104);
  });
  it('treats params without a version as version 1', () => {
    const p = paramsForStyle('trap', { ragaId: 'mohanam', seed: 3 });
    const { genVersion: _drop, ...old } = p;
    void _drop;
    expect(JSON.stringify(generateSong(old as GenParams))).toBe(JSON.stringify(generateSong({ ...p, genVersion: 1 })));
  });
});

describe('generator version 2 phrasing', () => {
  it('is the default for new params and every style has a phrasing', () => {
    expect(paramsForStyle('film80s').genVersion).toBe(GEN_VERSION);
    expect(GEN_VERSION).toBe(2);
    for (const id of Object.keys(STYLES) as StyleId[]) expect(PHRASINGS[STYLE_PHRASING[id]], id).toBeTruthy();
  });

  it('is deterministic for a seed', () => {
    const p = paramsForStyle('tKuthu', { ragaId: 'harikambhoji', seed: 99 });
    expect(JSON.stringify(generateSong(p))).toBe(JSON.stringify(generateSong(p)));
    expect(JSON.stringify(generateSong({ ...p, catchy: true }))).toBe(JSON.stringify(generateSong({ ...p, catchy: true })));
  });

  it('keeps every lead note inside the raga', () => {
    for (const style of Object.keys(STYLES) as StyleId[]) for (const ragaId of ['mohanam', 'todi', 'hamsadhwani']) {
      const raga = getRaga(ragaId);
      for (const catchy of [false, true]) {
        const notes = leadOf({ ...paramsForStyle(style, { ragaId, seed: 5 }), catchy });
        for (const n of notes) check(raga.notes.includes(((n.p % 12) + 12) % 12), () => `${style}/${ragaId}: pitch ${n.p} is outside the raga`);
      }
    }
  });

  it('rhythms fill the line exactly', () => {
    for (const ph of Object.values(PHRASINGS)) for (let s = 1; s <= 30; s++) for (const len of [4, 7, 8, 10, 12]) {
      const r = phraseRhythm(len, (s % 10) / 10, new Rng(s), ph);
      expect(r.reduce((a, x) => a + x.d, 0), ph.id).toBeCloseTo(len, 6);
      expect(r.every((x) => x.d > 0)).toBe(true);
    }
  });

  it('makes styles sound measurably different', () => {
    const trap = profile('trap');
    const cine = profile('cinematic');
    const devo = profile('devotional');
    const pop = profile('modernPop');
    const film = profile('film80s');
    const kuthu = profile('tKuthu');
    // trap sits low and talky, the heroic theme sits high with long notes and leaps
    expect(cine.mean - trap.mean).toBeGreaterThan(2.5);
    expect(cine.dur).toBeGreaterThan(trap.dur * 1.5);
    expect(cine.leap).toBeGreaterThan(trap.leap + 0.05);
    // chant and rap repeat notes far more than lyrical film melodies
    expect(devo.rep).toBeGreaterThan(film.rep * 1.6);
    expect(trap.rep).toBeGreaterThan(film.rep * 1.8);
    // a dance hook sits higher than a film melody; a pop hook moves in shorter notes
    expect(kuthu.mean).toBeGreaterThan(film.mean + 1.5);
    expect(pop.dur).toBeLessThan(film.dur * 0.8);
  });

  it('gives different styles different melodies for the same seed (version 1 did not)', () => {
    const same = ['modernPop', 'synth90s', 'tMass', 'tFolk', 'trap', 'indie', 'rnb', 'tRap', 'tSoup', 'film80s', 'cinematic'] as StyleId[];
    const v1 = new Set(same.map((s) => JSON.stringify(leadOf({ ...paramsForStyle(s, { ragaId: 'kalyani', seed: 7 }), genVersion: 1, bpm: 100 }).map((n) => [n.t, n.p]))));
    const v2 = new Set(same.map((s) => JSON.stringify(leadOf({ ...paramsForStyle(s, { ragaId: 'kalyani', seed: 7 }), bpm: 100 }).map((n) => [n.t, n.p]))));
    expect(v2.size).toBe(same.length);
    expect(v1.size).toBeLessThan(v2.size);
  });

  it('lets a song borrow another style\'s melody feel', () => {
    const base = paramsForStyle('film80s', { ragaId: 'kalyani', seed: 11 });
    const own = leadOf(base);
    const borrowed = leadOf({ ...base, phrasing: 'trapFlow' });
    expect(JSON.stringify(borrowed)).not.toBe(JSON.stringify(own));
    expect(phrasingFor('film80s', 'trapFlow').id).toBe('trapFlow');
    expect(phrasingFor('film80s').id).toBe('lyrical');
  });
});
