// Phase 6d: the composition scorers, the weighted total, the Expert and Creative levels on it, and idea batches
// (FEATURES.md F6.5, F6.4, F7.5; PROMPTS.md 6d). Each scorer has hand-made good and bad examples.
import { describe, expect, it } from 'vitest';
import { ideaBatch } from '../src/compose/batch';
import { harmonise } from '../src/compose/chords/harmonise';
import { COMPOSERS } from '../src/compose/composers';
import { contextFromSong, defaultSection, talaInfo, type ChordEvent, type ContextSection, type MusicalContext } from '../src/compose/context';
import {
  arrangementBalance, chordMelodyFit, EVAL_VERSION, evaluatePart, evalScorer, grooveFit, hookStrength, novelty, ragaFit, singability, weightsFor,
} from '../src/compose/eval';
import { ngrams, overlap } from '../src/compose/eval/util';
import { composePart, composeScored } from '../src/compose/levels';
import { COMPOSER_IDS, COMPOSER_VERSION, type ComposerId, type PlayerSettings, type TrackPart } from '../src/compose/part';
import { runJobs } from '../src/compose/song';
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import { Rng } from '../src/generate/rng';
import type { Hit, NoteEv } from '../src/generate/types';
import { hashNotes } from './util/hashParts';

// ---------------------------------------------------------------------------------------------------------------
// Hand-made material

/** A 32-beat context in Adi tala (4/4 bars), 90 BPM, pallavi then charanam, with a C-major-like Sa chord. */
function hand(over: Partial<MusicalContext> = {}, sections?: ContextSection[]): MusicalContext {
  const chord: ChordEvent = { t: 0, d: 32, root: 0, quality: 'maj', extensions: [], ragaSafe: true };
  return {
    version: 1, sa: 0, raga: 'kalyani', tala: talaInfo('adi', 4), tempo: { bpm: 90, map: [] }, meter: { num: 4, den: 4, map: [] },
    length: 32,
    sections: sections ?? [defaultSection('pallavi', 'Pallavi', 0, 16), defaultSection('charanam', 'Charanam', 16, 32)],
    chordTrack: [chord], seed: 1, generatorVersion: 3, ...over,
  };
}

/** Notes from [pitch, length] pairs laid end to end from `t0`; a null pitch is a rest. */
function line(items: [number | null, number][], t0 = 0, v = 0.7): NoteEv[] {
  const out: NoteEv[] = [];
  let t = t0;
  for (const [p, d] of items) {
    if (p !== null) out.push({ t, d, p, v });
    t += d;
  }
  return out;
}
const rep = <X>(xs: X[], n: number): X[] => Array.from({ length: n }, () => xs).flat();

const K = hand();

// ---------------------------------------------------------------------------------------------------------------

describe('ragaFit', () => {
  // Kalyani: S R2 G3 M2 P D2 N3 = 0 2 4 6 7 9 11; resting notes S G P; phrases such as "N. R G M P", "G M P D N S'"
  const good: [string, NoteEv[]][] = [
    ['a Kalyani phrase resting on Pa', line([[-1, 0.5], [2, 0.5], [4, 0.5], [6, 0.5], [7, 2], [null, 1], [4, 0.5], [6, 0.5], [7, 0.5], [9, 0.5], [11, 0.5], [12, 2]])],
    ['up the arohanam to upper Sa', line([[0, 1], [2, 1], [4, 1], [6, 1], [7, 1], [9, 1], [11, 1], [12, 2]])],
    ['down the avarohanam to Sa', line([[12, 1], [11, 1], [9, 1], [7, 1], [6, 1], [4, 1], [2, 1], [0, 2]])],
    ['two phrases, resting on Ga then Sa', line([[7, 0.5], [6, 0.5], [4, 2], [null, 1], [6, 0.5], [9, 0.5], [11, 0.5], [12, 0.5], [11, 0.5], [9, 0.5], [7, 2], [null, 1], [4, 1], [2, 1], [0, 2]])],
    ['G M P D N S\' twice', rep(line([[4, 0.5], [6, 0.5], [7, 0.5], [9, 0.5], [11, 0.5], [12, 1.5], [null, 0.5]]), 1).concat(line([[4, 0.5], [6, 0.5], [7, 0.5], [9, 0.5], [11, 0.5], [12, 1.5]], 4.5))],
  ];
  const bad: [string, NoteEv[]][] = [
    ['Shuddha Ma all over (outside Kalyani)', line([[4, 1], [5, 1], [7, 1], [5, 1], [4, 1], [5, 1], [2, 1], [5, 2]])],
    ['chromatic run', line([[0, 0.5], [1, 0.5], [2, 0.5], [3, 0.5], [4, 0.5], [5, 0.5], [6, 0.5], [7, 0.5], [8, 0.5], [10, 2]])],
    ['flat Ri, Ga and Da', line([[1, 1], [3, 1], [8, 1], [1, 1], [3, 1], [8, 1], [3, 2]])],
    ['Western minor line', line([[0, 1], [2, 1], [3, 1], [5, 1], [7, 1], [8, 1], [10, 1], [12, 2]])],
    ['half the notes outside, resting on Ri and Ma', line([[1, 1], [2, 2], [null, 1], [5, 1], [6, 2], [null, 1], [10, 1], [2, 2]])],
  ];
  it('scores good Kalyani lines high and bad ones low', () => {
    for (const [name, notes] of good) expect(ragaFit(notes, K).score, name).toBeGreaterThanOrEqual(0.8);
    for (const [name, notes] of bad) expect(ragaFit(notes, K).score, name).toBeLessThan(0.65);
    const worstGood = Math.min(...good.map(([, n]) => ragaFit(n, K).score));
    const bestBad = Math.max(...bad.map(([, n]) => ragaFit(n, K).score));
    expect(worstGood).toBeGreaterThan(bestBad);
  });
  it('explains itself in plain words', () => {
    const r = ragaFit(good[0][1], K).reasons.join(' ');
    expect(r).toMatch(/Every note is in Kalyani/);
    expect(r).toMatch(/characteristic phrases/);
    expect(r).toMatch(/Ends phrases on (Ga|Pa), which Kalyani likes/);
    expect(ragaFit(bad[0][1], K).reasons[0]).toMatch(/outside Kalyani \(Ma\)/);
  });
  it('checks the way up and down (Bilahari climbs without Ma and Ni)', () => {
    const B = hand({ raga: 'bilahari' });
    const right = line([[0, 1], [2, 1], [4, 1], [7, 1], [9, 1], [12, 1], [11, 1], [9, 1], [7, 1], [5, 1], [4, 1], [2, 1], [0, 2]]);
    const wrong = line([[0, 1], [2, 1], [4, 1], [5, 1], [7, 1], [9, 1], [11, 1], [12, 2]]);
    expect(ragaFit(right, B).score).toBeGreaterThan(ragaFit(wrong, B).score);
    expect(ragaFit(wrong, B).reasons.join(' ')).toMatch(/break Bilahari's way up or down/);
  });
  it('scores only note use and order when a raga has no stored phrases or resting notes, and says so', () => {
    const V = hand({ raga: 'vakulabharanam' });
    const r = ragaFit(line([[0, 1], [1, 1], [4, 1], [5, 1], [7, 2]]), V);
    expect(r.reasons.join(' ')).toMatch(/No stored phrases or resting notes for Vakulabharanam, so only note use and order are scored/);
  });
  it('chord parts are judged on note use only', () => {
    const chords = [...line([[0, 2], [2, 2]]), ...line([[4, 2], [5, 2]]), ...line([[7, 2], [9, 2]])];
    expect(ragaFit(chords, K, { line: false }).score).toBeCloseTo(5 / 6, 6);
  });
});

describe('hookStrength', () => {
  const cellA: [number | null, number][] = [[7, 0.75], [9, 0.75], [7, 0.5], [4, 1.5], [null, 0.5]];
  const cellA2: [number | null, number][] = [[7, 0.75], [9, 0.75], [11, 0.5], [12, 1.5], [null, 0.5]];
  const resolveA: [number | null, number][] = [[7, 0.75], [9, 0.75], [4, 0.5], [0, 1.5], [null, 0.5]];
  const good: [string, NoteEv[]][] = [
    ['A A A\' resolve', line([...cellA, ...cellA, ...cellA2, ...resolveA])],
    ['A A\' A A\' (resolving on Ga)', line([...cellA, ...cellA2, ...cellA, ...cellA2.slice(0, 2), [7, 0.5], [4, 1.5], [null, 0.5]])],
    ['a chant: short-short-long, three times, then home', line([...rep<[number | null, number]>([[7, 0.5], [7, 0.5], [9, 2], [null, 1]], 3), [7, 0.5], [4, 0.5], [0, 2], [null, 1]])],
    ['call and answer a step lower', line([[9, 0.5], [11, 0.5], [12, 1], [9, 1.5], [null, 0.5], [7, 0.5], [9, 0.5], [11, 1], [7, 1.5], [null, 0.5], [9, 0.5], [11, 0.5], [12, 1], [9, 1.5], [null, 0.5], [7, 0.5], [9, 0.5], [7, 1], [4, 1.5], [null, 0.5]])],
    ['a syncopated loop, varied at the end', line([[null, 0.5], [4, 0.5], [7, 1], [9, 1], [7, 1], [null, 0.5], [4, 0.5], [7, 1], [9, 1], [7, 1], [null, 0.5], [4, 0.5], [7, 1], [11, 1], [12, 1], [null, 0.5], [9, 0.5], [7, 1], [4, 1], [0, 1]])],
  ];
  const bad: [string, NoteEv[]][] = [
    ['no figure ever comes back', line([[0, 0.5], [9, 1], [4, 0.5], [11, 2], [2, 1], [7, 0.5], [12, 0.5], [6, 1.5], [9, 0.5], [2, 1], [16, 0.5], [4, 2], [11, 1], [-3, 1], [7, 2]])],
    ['two octaves wide, no repeats', line([[-5, 1], [7, 1], [19, 1], [2, 1], [14, 1], [-3, 1], [11, 1], [21, 1], [4, 1], [16, 1], [0, 1], [18, 1], [6, 1], [-1, 1], [12, 1], [9, 1]])],
    ['even eighth notes going nowhere, ending open', line(rep<[number | null, number]>([[2, 0.5], [4, 0.5], [6, 0.5], [9, 0.5], [11, 0.5], [9, 0.5], [6, 0.5], [2, 0.5]], 1).concat([[4, 0.5], [6, 0.5], [9, 0.5], [11, 0.5], [14, 0.5], [11, 0.5], [9, 0.5], [11, 0.5], [2, 0.5], [6, 0.5], [11, 0.5], [9, 0.5], [6, 0.5], [9, 0.5], [11, 0.5], [2, 0.5]]))],
    ['starts late and wanders', line([[2, 0.5], [6, 1], [11, 0.5], [16, 2], [9, 1], [5, 0.5], [14, 1.5], [3, 1]], 6)],
    ['one long note after another, never repeating', line([[2, 3], [11, 3], [6, 3], [16, 3], [9, 2]])],
  ];
  it('scores catchy hooks high and shapeless lines low', () => {
    for (const [name, notes] of good) expect(hookStrength(notes, K).score, name).toBeGreaterThanOrEqual(0.7);
    for (const [name, notes] of bad) expect(hookStrength(notes, K).score, name).toBeLessThan(0.6);
  });
  it('explains itself', () => {
    expect(hookStrength(good[0][1], K).reasons.join(' ')).toMatch(/Repeats its first figure and then varies it.*Stays within an octave.*Resolves on Sa.*top of the Pallavi/);
    expect(hookStrength(bad[1][1], K).reasons.join(' ')).toMatch(/wider than a 9th/);
  });
});

describe('singability', () => {
  const good: [string, NoteEv[]][] = [
    ['steps in the middle, a breath every 2 bars', rep([0], 1).length ? line(rep<[number | null, number]>([[0, 1], [2, 1], [4, 1], [7, 2], [4, 1], [2, 1], [null, 1]], 4)) : []],
    ['a lyrical line with breaths', line(rep<[number | null, number]>([[4, 1.5], [6, 0.5], [7, 2], [9, 1], [7, 1], [4, 1], [null, 1]], 4))],
    ['quarter notes up and down within an octave', line(rep<[number | null, number]>([[7, 1], [9, 1], [11, 1], [12, 1], [11, 1], [9, 1], [7, 1], [null, 1]], 4))],
    ['a folk tune in the low middle', line(rep<[number | null, number]>([[-1, 0.5], [0, 0.5], [2, 1], [4, 1], [2, 1], [0, 2], [null, 2]], 4))],
    ['eighths and quarters with rests', line(rep<[number | null, number]>([[0, 0.5], [2, 0.5], [4, 1], [6, 0.5], [7, 0.5], [9, 1], [7, 2], [null, 2]], 4))],
  ];
  const bad: [string, NoteEv[]][] = [
    ['octave-and-more leaps', line(rep<[number | null, number]>([[-5, 1], [9, 1], [-3, 1], [12, 1], [-5, 1], [11, 1]], 4))],
    ['far too high', line(rep<[number | null, number]>([[24, 1], [26, 1], [28, 1], [30, 1]], 6))],
    ['no breath for 8 bars, octave leaps', line(rep<[number | null, number]>([[0, 0.5], [12, 0.5], [2, 0.5], [14, 0.5], [4, 0.5], [16, 0.5], [7, 0.5], [19, 0.5]], 8))],
    ['32nd notes at a fast tempo, leaping', line(rep<[number | null, number]>([[0, 0.125], [12, 0.125], [2, 0.125], [14, 0.125], [4, 0.125], [16, 0.125], [7, 0.125], [-5, 0.125]], 24))],
    ['a 3-octave span with leaps', line([[-12, 1], [12, 1], [-10, 1], [14, 1], [-8, 1], [24, 1], [-5, 1], [19, 1], [-12, 1], [22, 1]])],
  ];
  it('scores singable lines high and unsingable ones low', () => {
    const fast = hand({ tempo: { bpm: 160, map: [] } });
    for (const [name, notes] of good) expect(singability(notes, K).score, name).toBeGreaterThanOrEqual(0.85);
    for (const [name, notes] of bad) expect(singability(notes, name.startsWith('32nd') ? fast : K).score, name).toBeLessThan(0.7);
  });
  it('checks syllables when lyrics are given', () => {
    const notes = good[0][1];
    const n0 = notes.filter((n) => n.t < 16).length, n1 = notes.length - n0;
    expect(singability(notes, K, { syllables: [n0, n1] }).score).toBeGreaterThan(singability(notes, K, { syllables: [n0 * 3, n1 * 3] }).score);
  });
  it('explains itself', () => {
    expect(singability(good[0][1], K).reasons.join(' ')).toMatch(/comfortable voice range.*breathe/);
    expect(singability(bad[2][1], K).reasons.join(' ')).toMatch(/without a breath/);
  });
});

describe('chordMelodyFit', () => {
  // Sa major (C E G) for 16 beats, then Pa major (G B D) for 16
  const C = hand({ chordTrack: [
    { t: 0, d: 16, root: 0, quality: 'maj', extensions: [], ragaSafe: true },
    { t: 16, d: 16, root: 7, quality: 'maj', extensions: [], ragaSafe: true },
  ] });
  const good: [string, NoteEv[]][] = [
    ['chord tones on every beat', line([...rep<[number, number]>([[0, 1], [4, 1], [7, 1], [4, 1]], 4), ...rep<[number, number]>([[7, 1], [11, 1], [14, 1], [11, 1]], 4)])],
    ['passing notes off the beat only', line([...rep<[number, number]>([[0, 0.5], [2, 0.5], [4, 0.5], [6, 0.5]], 8), ...rep<[number, number]>([[7, 0.5], [9, 0.5], [11, 0.5], [12, 0.5]], 8)])],
    ['a suspension resolving down a step', line([...rep<[number, number]>([[5, 0.5], [4, 1.5], [7, 2]], 4), ...rep<[number, number]>([[7, 2], [11, 2]], 4)])],
    ['long notes on chord tones', line([[4, 4], [7, 4], [0, 4], [4, 4], [11, 4], [14, 4], [7, 4], [11, 4]])],
    ['roots on the sama, thirds on the claps', line(rep<[number, number]>([[0, 4], [4, 4]], 2).concat(rep<[number, number]>([[7, 4], [11, 4]], 2)))],
  ];
  const bad: [string, NoteEv[]][] = [
    ['Ri and Ma on every beat', line(rep<[number, number]>([[2, 1], [5, 1], [9, 1], [2, 1]], 8))],
    ['Sa-chord tones over the Pa chord', line([...rep<[number, number]>([[2, 1], [9, 1]], 8), ...rep<[number, number]>([[0, 1], [4, 1]], 8)])],
    ['a semitone off everywhere', line(rep<[number, number]>([[1, 1], [6, 1], [8, 1], [3, 1]], 8))],
    ['non-chord tones that leap away', line(rep<[number, number]>([[9, 1], [2, 1], [9, 1], [17, 1]], 8))],
    ['long notes outside the chords', line([[2, 4], [9, 4], [5, 4], [2, 4], [0, 4], [4, 4], [5, 4], [9, 4]])],
  ];
  it('scores lines that fit the chords high and clashing lines low', () => {
    for (const [name, notes] of good) expect(chordMelodyFit(notes, C).score, name).toBeGreaterThanOrEqual(0.85);
    for (const [name, notes] of bad) expect(chordMelodyFit(notes, C).score, name).toBeLessThan(0.5);
  });
  it('counts a resolving suspension and explains a clash', () => {
    expect(chordMelodyFit(good[2][1], C).reasons[0]).toMatch(/suspensions that resolve/);
    expect(chordMelodyFit(bad[1][1], C).reasons.join(' ')).toMatch(/Clashes with the chord on \d+ strong beats \(first at bar 1\)/);
  });
});

describe('grooveFit', () => {
  const hits = (ts: number[], s: string, v: (t: number) => number = () => 0.8): Hit[] => ts.map((t) => ({ t, s, v: v(t) }));
  const every = (step: number, from = 0, to = 32) => Array.from({ length: Math.round((to - from) / step) }, (_, i) => from + i * step);
  const strong = (t: number) => (t % 4 === 0 ? 1 : 0.5);
  const good: [string, Hit[]][] = [
    ['kick on the counts, hats on 8ths, accented', [...hits(every(1), 'kick', strong), ...hits(every(0.5), 'hat', () => 0.4)]],
    ['a 16th groove, loud on the beat', hits(every(0.25), 'hat', (t) => (Number.isInteger(t) ? 0.9 : 0.4))],
    ['quarter notes with an accented sama', hits(every(1), 'tha', (t) => (t % 8 === 0 ? 1 : t % 4 === 0 ? 0.8 : 0.6))],
    ['kick and snare backbeat', [...hits(every(2), 'kick', () => 0.9), ...hits(every(2, 1), 'snare', () => 0.8), ...hits(every(0.5, 0.5).filter((t) => !Number.isInteger(t)), 'hat', () => 0.4)]],
    ['a little humanised', hits(every(0.5), 'hat', (t) => (Number.isInteger(t) ? 0.9 : 0.5)).map((h, i) => ({ ...h, t: h.t + ((i * 7) % 5 - 2) * 0.004 }))],
  ];
  const bad: [string, Hit[]][] = [
    ['random times off the grid', hits(every(1).map((t, i) => t + 0.13 + ((i * 37) % 11) / 40), 'kick')],
    ['off-beat only, louder than nothing', hits(every(1).map((t) => t + 0.37), 'hat')],
    ['misses every sama, flat', hits(every(1).filter((t) => t % 4 !== 0).map((t) => t + 0.1), 'snare')],
    ['louder off the beat than on it', hits(every(0.5).map((t) => t + 0.1), 'hat', (t) => (Number.isInteger(t - 0.1) ? 0.2 : 1))],
    ['16ths dragged half a step late', hits(every(0.25).map((t) => t + 0.12), 'hat')],
  ];
  it('scores grooves that sit in the tala high and loose ones low', () => {
    for (const [name, h] of good) expect(grooveFit({ notes: [], hits: h }, K).score, name).toBeGreaterThanOrEqual(0.85);
    for (const [name, h] of bad) expect(grooveFit({ notes: [], hits: h }, K).score, name).toBeLessThan(0.5);
  });
  it('explains itself', () => {
    expect(grooveFit({ notes: [], hits: good[0][1] }, K).reasons.join(' ')).toMatch(/Sits on the straight 16ths grid.*Lands on the sama of Adi every cycle.*Accents the strong counts/);
  });
  it('knows the nadai: a tisra grid in Adi tisra', () => {
    const T = hand({ tala: talaInfo('adi', 3) });
    const trip = hits(every(1 / 3), 'tha', (t) => (Math.abs(t - Math.round(t)) < 1e-6 ? 0.9 : 0.5));
    expect(grooveFit({ notes: [], hits: trip }, T).score).toBeGreaterThan(grooveFit({ notes: [], hits: trip }, K).score);
  });
});

describe('arrangementBalance', () => {
  const four = [defaultSection('intro', 'Intro', 0, 8), defaultSection('pallavi', 'Pallavi', 8, 16), defaultSection('interlude', 'Interlude', 16, 24), defaultSection('outro', 'Outro', 24, 32)];
  const E = hand({}, four);
  const busy = (from: number, to: number, step: number, p: number) => line(Array.from({ length: Math.round((to - from) / step) }, () => [p, step] as [number, number]), from);
  const bass = { notes: line(rep<[number, number]>([[-24, 4]], 8)), hits: [] };
  const lead = { notes: line(rep<[number, number]>([[7, 2], [9, 2]], 8)), hits: [] };
  const shaped = (p: number) => [...busy(0, 8, 2, p), ...busy(8, 16, 1, p), ...busy(16, 24, 0.5, p), ...busy(24, 32, 2, p)];
  const backwards = (p: number) => [...busy(0, 8, 0.5, p), ...busy(8, 16, 1, p), ...busy(16, 24, 4, p), ...busy(24, 32, 0.5, p)];
  const good: [string, NoteEv[]][] = [
    ['a mid part, clear of the lead and bass, busier in big sections', shaped(0)],
    ['a high counter-line an octave above the lead', shaped(19)],
    ['a mid part a 5th from the lead', shaped(14)],
    ['a part an octave under the lead', shaped(-5)],
    ['a doubling in unison', shaped(7).map((n) => ({ ...n, p: n.t % 4 < 2 ? 7 : 9 }))],
  ];
  const bad: [string, NoteEv[]][] = [
    ['a semitone under the lead, quiet where the song is big', backwards(8)],
    ['a tone above the lead, all the time', backwards(11).map((n) => ({ ...n, p: n.t % 4 < 2 ? 9 : 11 }))],
    ['low and muddy against the bass', backwards(-21)],
    ['a minor 2nd above the bass, busiest in the intro', backwards(-23)],
    ['a tone under the lead', backwards(5).map((n) => ({ ...n, p: n.t % 4 < 2 ? 5 : 7 }))],
  ];
  it('scores parts that leave room high and crowding parts low', () => {
    for (const [name, notes] of good) expect(arrangementBalance({ notes, hits: [] }, E, [bass, lead]).score, name).toBeGreaterThanOrEqual(0.8);
    for (const [name, notes] of bad) expect(arrangementBalance({ notes, hits: [] }, E, [bass, lead]).score, name).toBeLessThan(0.45);
  });
  it('explains itself', () => {
    expect(arrangementBalance({ notes: good[0][1], hits: [] }, E, [bass, lead]).reasons.join(' ')).toMatch(/Keeps clear.*busier where the song gets bigger/);
    expect(arrangementBalance({ notes: bad[0][1], hits: [] }, E, [bass, lead]).reasons.join(' ')).toMatch(/Rubs against.*busiest where the song is quietest/);
  });
});

describe('novelty', () => {
  const base = line(rep<[number, number]>([[0, 0.5], [2, 0.5], [4, 1], [7, 1], [9, 1]], 6));
  const others = [{ notes: base, hits: [] }];
  const good: [string, NoteEv[]][] = [
    ['another tune', line(rep<[number, number]>([[12, 1], [11, 0.5], [9, 0.5], [7, 2]], 6))],
    ['same notes, other rhythm', line(rep<[number, number]>([[0, 1], [2, 1], [4, 0.5], [7, 0.5], [9, 1]], 6))],
    ['the tune upside down', line(rep<[number, number]>([[9, 0.5], [7, 0.5], [4, 1], [2, 1], [0, 1]], 6))],
    ['the tune an octave up', base.map((n) => ({ ...n, p: n.p + 12 }))],
    ['a different contour', line(rep<[number, number]>([[4, 0.5], [9, 0.5], [2, 1], [7, 1], [0, 1]], 6))],
  ];
  const bad: [string, NoteEv[]][] = [
    ['the same tune', base],
    ['the same tune, later', base.map((n) => ({ ...n, t: n.t + 4 }))],
    ['the same tune with a new ending', [...base.slice(0, -3), ...line([[12, 1], [11, 1], [12, 1]], 22)]],
    ['the first half, twice', [...base.slice(0, 15), ...base.slice(0, 15).map((n) => ({ ...n, t: n.t + 12 }))]],
    ['the same tune, softer', base.map((n) => ({ ...n, v: 0.3 }))],
  ];
  it('rewards ideas that differ and penalises copies', () => {
    for (const [name, notes] of good) expect(novelty({ notes, hits: [] }, { others }).score, name).toBeGreaterThanOrEqual(0.75);
    for (const [name, notes] of bad) expect(novelty({ notes, hits: [] }, { others }).score, name).toBeLessThan(0.3);
  });
  it('compares with the user\'s recent songs (pitches only), never with anything else', () => {
    const recent = [base.map((n) => n.p)];
    const twin = { notes: line(rep<[number, number]>([[0, 1], [2, 1], [4, 0.5], [7, 0.5], [9, 1]], 6)), hits: [] };
    const r = novelty(twin, { recent });
    expect(r.score).toBeLessThan(0.2);
    expect(r.reasons.join(' ')).toMatch(/recent songs/);
    expect(novelty(twin, {}).score).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The total, the levels and batches on real parts

const STYLES = ['film80s', 'kuthu', 'romantic', 'modernPop', 'devotional'] as const;
const RAGAS = ['kalyani', 'mohanam', 'shankarabharanam', 'kharaharapriya', 'hamsadhwani', 'hindolam', 'todi', 'mayamalavagowla', 'abhogi', 'madhyamavati'];
const cache = new Map<number, MusicalContext>();
function ctxFor(seed: number): MusicalContext {
  let c = cache.get(seed);
  if (c) return c;
  const p = { ...paramsForStyle(STYLES[seed % STYLES.length], { ragaId: RAGAS[seed % RAGAS.length] }), seed, genVersion: 2, structure: 'short' as const };
  c = contextFromSong(generateSong(p), p);
  c = { ...c, chordTrack: harmonise(c, { mode: 'film' }, new Rng(seed)) };
  cache.set(seed, c);
  return c;
}
const settings = (composer: ComposerId, seed: number, over: Partial<PlayerSettings> = {}): PlayerSettings =>
  ({ composer, ...COMPOSERS[composer].defaults, follow: true, seed, version: COMPOSER_VERSION, level: 'musical', ...over });
const hashPart = (p: TrackPart) => hashNotes([...p.notes.map((n) => ({ ...n, g: { g: n.g, a: n.a } })), ...p.hits.map((h) => ({ t: h.t, d: 0, p: 0, v: h.v, g: { s: h.s } }))]);

describe('weighted total', () => {
  it('weights every player and sums to a 0-1 score with reasons', () => {
    expect(EVAL_VERSION).toBe(1);
    for (const id of COMPOSER_IDS) {
      const w = weightsFor(id);
      expect(Object.values(w).reduce((a, b) => a + (b ?? 0), 0), id).toBeCloseTo(1, 6);
      const e = evaluatePart(composePart(ctxFor(3), settings(id, 3)), { ctx: ctxFor(3) });
      expect(e.total, id).toBeGreaterThan(0);
      expect(e.total, id).toBeLessThanOrEqual(1);
      expect(e.reasons.length, id).toBeGreaterThan(0);
    }
  });
  it('is deterministic', () => {
    for (const id of COMPOSER_IDS) {
      const ctx = ctxFor(4);
      const p = composePart(ctx, settings(id, 4));
      expect(JSON.stringify(evaluatePart(p, { ctx }))).toBe(JSON.stringify(evaluatePart(structuredClone(p), { ctx })));
    }
  });
  it('ranks a part written for the song above the same part in the wrong raga and off the chords', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const ctx = ctxFor(seed);
      const p = composePart(ctx, settings('melody', seed));
      const wrong = { ...p, notes: p.notes.map((n) => ({ ...n, p: n.p + 1 })) };
      expect(evalScorer(p, ctx), String(seed)).toBeGreaterThan(evalScorer(wrong, ctx));
    }
  });
});

describe('levels on the scorers', () => {
  it('Expert scores at least as well as Musical on 90 of 100 seeds, for every player', () => {
    for (const id of COMPOSER_IDS) {
      let ok = 0;
      for (let seed = 1; seed <= 100; seed++) {
        const ctx = ctxFor(seed);
        const m = composePart(ctx, settings(id, seed));
        const e = composeScored(ctx, settings(id, seed, { level: 'expert' }));
        if (e.eval!.total >= evalScorer(m, ctx) - 1e-12) ok++;
      }
      expect(ok, id).toBeGreaterThanOrEqual(90);
    }
  });
  it('Expert and Creative say why they chose a part; Creative sometimes takes another candidate', () => {
    let differs = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const ctx = ctxFor(seed);
      const e = composeScored(ctx, settings('melody', seed, { level: 'expert' }));
      const c = composeScored(ctx, settings('melody', seed, { level: 'creative' }));
      expect(e.eval!.reasons.length).toBeGreaterThan(0);
      expect(c.eval!.reasons.length).toBeGreaterThan(0);
      expect(c.eval!.total).toBeGreaterThanOrEqual(0.85 * e.eval!.total - 1e-12);
      if (hashPart(c.part) !== hashPart(e.part)) differs++;
    }
    expect(differs).toBeGreaterThan(0);
  });
  it('runJobs returns the score and reasons at Expert, none at Musical', () => {
    const ctx = ctxFor(6);
    const res = runJobs(ctx, [{ id: 'a', settings: settings('melody', 6, { level: 'expert' }) }, { id: 'b', settings: settings('bass', 6) }]);
    expect(res[0].score!.reasons.length).toBeGreaterThan(0);
    expect(res[1].score).toBeUndefined();
  });
  // Expert and Creative pick by the scorers, so their output is frozen with EVAL_VERSION as part of composer version 3
  it('fingerprints Expert and Creative (composer version 3, scorers version 1)', () => {
    const out: Record<string, string> = {};
    for (const id of COMPOSER_IDS) for (const level of ['expert', 'creative'] as const) out[`${id}/${level}`] = hashPart(composePart(ctxFor(30), settings(id, 7, { level, version: 3 })));
    expect(out).toMatchInlineSnapshot(`
      {
        "bass/creative": "1e5bcb12baeaee",
        "bass/expert": "1e5bcb12baeaee",
        "counter/creative": "04cc9a9045a4ce",
        "counter/expert": "04cc9a9045a4ce",
        "drums/creative": "1e8f6ff0545082",
        "drums/expert": "076d53fe3c8b05",
        "fills/creative": "03b33f9a088691",
        "fills/expert": "1f7e94b0701f68",
        "guitar/creative": "18387860c697ec",
        "guitar/expert": "1d9d9c60229d3b",
        "hook/creative": "1ccafd40ca2b95",
        "hook/expert": "1ccafd40ca2b95",
        "keys/creative": "00a9a136460662",
        "keys/expert": "00a9a136460662",
        "melody/creative": "12a2f54765748c",
        "melody/expert": "05d57caa7aaf7c",
        "perc/creative": "110c191ab66e32",
        "perc/expert": "110c191ab66e32",
        "strings/creative": "1baf6da9ebfc82",
        "strings/expert": "1baf6da9ebfc82",
      }
    `);
  });
});

describe('idea batches', () => {
  for (const id of ['melody', 'hook', 'counter'] as ComposerId[]) {
    it(`a batch of 12 ${id} ideas: ranked, different, deterministic`, () => {
      for (const seed of [1, 2, 3]) {
        const ctx = ctxFor(seed + 10);
        const ideas = ideaBatch(ctx, settings(id, seed));
        expect(ideas.length, `${id} ${seed}`).toBe(12);
        for (let i = 1; i < ideas.length; i++) expect(ideas[i].total).toBeLessThanOrEqual(ideas[i - 1].total);
        expect(ideas.map((x) => x.rank)).toEqual(ideas.map((_, i) => i + 1));
        const grams = ideas.map((x) => ngrams(x.part));
        for (let a = 0; a < grams.length; a++) for (let b = a + 1; b < grams.length; b++) expect(overlap(grams[a], grams[b])).toBeLessThanOrEqual(0.5);
        for (const x of ideas) expect(x.eval.reasons.length).toBeGreaterThan(0);
        const again = ideaBatch(ctx, settings(id, seed));
        expect(again.map((x) => x.seed)).toEqual(ideas.map((x) => x.seed));
        expect(again.map((x) => hashPart(x.part))).toEqual(ideas.map((x) => hashPart(x.part)));
      }
    });
  }
  it('a batch for a bar range keeps only that range', () => {
    const ctx = ctxFor(5);
    const ideas = ideaBatch(ctx, settings('melody', 5), { count: 6, range: { from: 0, to: 16 } });
    expect(ideas.length).toBeGreaterThan(0);
    for (const x of ideas) for (const n of x.part.notes) expect(n.t).toBeLessThan(16);
  });
});
