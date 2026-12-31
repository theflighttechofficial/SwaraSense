// Phase 6b: chord track, raga-aware harmoniser and Chord ID from notes (FEATURES.md F6.2).
import { describe, expect, it } from 'vitest';
import {
  anyaTones, blockVoicing, chordCandidates, detectChords, harmonise, HARMONY_MODES, rankChords, romanNumeral, sameSound,
  HARMONISER_VERSION, progressionIdeas, slotBeats, soundingPcs, suggestProgressions, swaraName, westernName, type ChordEvent, type HarmonyMode,
} from '../src/compose/chords';
import { contextFromSong, validateContext, type MusicalContext } from '../src/compose/context';
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import { Rng } from '../src/generate/rng';
import { STYLE_LIST } from '../src/generate/styles';
import type { NoteEv } from '../src/generate/types';
import { getRaga } from '../src/theory/ragas';
import { auditionNotes, chordsOf, melodyOf, withChords } from '../src/studio/chordtrack';
import { projectFromSong } from '../src/studio/fromSong';
import { blankProject, migrateProject, projectForFile } from '../src/studio/model';
import { hashNotes } from './util/hashParts';
import { check } from './util/check';

const RAGAS10 = ['kalyani', 'mohanam', 'mayamalavagowla', 'shankarabharanam', 'kharaharapriya', 'hamsadhwani', 'hindolam', 'todi', 'abheri', 'charukesi'];

function songFor(seed: number, ragaId = RAGAS10[seed % RAGAS10.length]): { ctx: MusicalContext; lead: NoteEv[] } {
  const p = paramsForStyle(STYLE_LIST[seed % STYLE_LIST.length].id, { ragaId, seed });
  const song = generateSong(p);
  return { ctx: contextFromSong(song, p), lead: song.tracks.find((t) => t.id === 'lead')!.notes };
}

const chordAt = (cs: readonly ChordEvent[], b: number) => cs.find((c) => b >= c.t - 1e-9 && b < c.t + c.d - 1e-9);
const hashChords = (cs: readonly ChordEvent[]) => hashNotes(cs.map((c) => ({ t: c.t, d: c.d, p: c.root, v: c.bass ?? -1, g: { q: c.quality, e: c.extensions.join(','), s: c.ragaSafe } })));
const ch = (root: number, quality: string, extensions: string[] = [], bass?: number) => ({ root, quality, extensions, ...(bass !== undefined ? { bass } : {}) });

describe('chord names', () => {
  it('names 40 hand-checked chords', () => {
    const table: [number, ReturnType<typeof ch>, string][] = [
      [60, ch(0, 'maj'), 'C'], [60, ch(9, 'min'), 'Am'], [60, ch(2, 'min', ['7']), 'Dm7'], [60, ch(7, 'maj', ['7']), 'G7'],
      [60, ch(0, 'maj', ['maj7']), 'Cmaj7'], [60, ch(11, 'dim'), 'Bdim'], [60, ch(11, 'dim', ['7']), 'Bm7b5'], [60, ch(11, 'dim', ['6']), 'Bdim7'],
      [60, ch(0, 'aug'), 'Caug'], [60, ch(0, 'sus2'), 'Csus2'], [60, ch(7, 'sus4'), 'Gsus4'], [60, ch(7, 'sus4', ['7']), 'G7sus4'],
      [60, ch(0, '5'), 'C5'], [60, ch(0, 'maj', ['add9']), 'Cadd9'], [60, ch(9, 'min', ['add9']), 'Am(add9)'], [60, ch(0, 'maj', ['6']), 'C6'],
      [60, ch(9, 'min', ['6']), 'Am6'], [60, ch(0, 'maj', ['7', 'add9']), 'C9'], [60, ch(2, 'min', ['7', 'add9']), 'Dm9'], [60, ch(5, 'maj', ['maj7', 'add9']), 'Fmaj9'],
      [60, ch(5, 'maj', [], 9), 'F/A'], [60, ch(0, 'maj', [], 7), 'C/G'], [60, ch(7, 'maj', [], 0), 'G/C'], [60, ch(1, 'maj'), 'C#'],
      [60, ch(3, 'maj'), 'Eb'], [60, ch(8, 'maj'), 'Ab'], [60, ch(10, 'maj'), 'Bb'], [60, ch(6, 'maj'), 'F#'],
      [60, ch(3, 'min'), 'Ebm'], [60, ch(8, 'min', ['7']), 'Abm7'], [60, ch(0, 'min', ['maj7']), 'Cm(maj7)'], [60, ch(0, 'aug', ['7']), 'Caug7'],
      [60, ch(0, 'aug', ['maj7']), 'Cmaj7#5'], [60, ch(0, 'maj', ['6', 'add9']), 'C6/9'], [61, ch(0, 'maj'), 'C#'], [61, ch(9, 'min'), 'Bbm'],
      [62, ch(7, 'maj'), 'A'], [62, ch(4, 'min'), 'F#m'], [62, ch(11, 'dim'), 'C#dim'], [67, ch(9, 'min', ['7']), 'Em7'],
    ];
    expect(table).toHaveLength(40);
    for (const [sa, c, want] of table) expect(westernName(c, sa), want).toBe(want);
  });

  it('names chords in swaras, marking notes outside the raga', () => {
    expect(swaraName(ch(0, 'maj'), getRaga('kalyani'))).toBe('Sa-Ga-Pa');
    expect(swaraName(ch(9, 'min'), getRaga('mohanam'))).toBe('Da-Sa-Ga');
    expect(swaraName(ch(11, 'min'), getRaga('kalyani'))).toBe('Ni-Ri-Ma');
    expect(swaraName(ch(1, 'maj'), getRaga('mayamalavagowla'))).toBe('Ri-Ma-Da');
    expect(swaraName(ch(5, 'maj'), getRaga('mohanam'))).toBe('Ma₁*-Da-Sa');
    expect(swaraName(ch(7, 'maj', [], 0), getRaga('shankarabharanam'))).toBe('Pa-Ni-Ri/Sa');
    expect(swaraName(ch(0, 'maj'), getRaga('kalyani'), 'tamil')).toBe('ஸ-க-ப');
  });

  it('gives Roman-numeral functions relative to Sa', () => {
    expect([ch(0, 'maj'), ch(9, 'min'), ch(11, 'dim'), ch(7, 'maj', ['7']), ch(10, 'maj'), ch(3, 'min'), ch(2, 'sus4')].map(romanNumeral))
      .toEqual(['I', 'vi', 'vii°', 'V', 'bVII', 'biii', 'IIsus4']);
  });
});

describe('chord candidates', () => {
  it('builds only raga chords by default and flags borrowed ones as anya', () => {
    const notes = getRaga('mohanam').notes;
    const safe = chordCandidates(notes);
    expect(safe.length).toBeGreaterThan(5);
    for (const c of safe) { expect(c.ragaSafe).toBe(true); expect(anyaTones(c, notes)).toEqual([]); }
    const all = chordCandidates(notes, { allowAnya: true });
    const borrowed = all.filter((c) => !c.ragaSafe);
    expect(borrowed.length).toBeGreaterThan(0);
    for (const c of borrowed) expect(anyaTones(c, notes)).toHaveLength(1);
    // inversions and a Sa pedal only when asked
    expect(safe.some((c) => c.bass !== undefined)).toBe(false);
    const film = chordCandidates(getRaga('kalyani').notes, { inversions: true, pedal: true });
    expect(film.some((c) => c.bass === 0 && c.root !== 0)).toBe(true);
    expect(film.some((c) => c.bass !== undefined && c.bass !== 0)).toBe(true);
  });
});

describe('harmoniser', () => {
  it('modal mode uses only raga notes (50 seeds x 10 common ragas)', () => {
    let chords = 0;
    for (const ragaId of RAGAS10) {
      const notes = getRaga(ragaId).notes;
      for (let seed = 1; seed <= 50; seed++) {
        const { ctx, lead } = songFor(seed, ragaId);
        const cs = harmonise(ctx, { mode: 'modal', melody: lead }, new Rng(seed));
        for (const c of cs) {
          chords++;
          check(c.ragaSafe, () => `${ragaId}/${seed}: a chord is not marked raga-safe`);
          check(anyaTones(c, notes).length === 0, () => `${ragaId}/${seed} ${westernName(c, 60)} has a note outside the raga`);
        }
      }
    }
    expect(chords).toBeGreaterThan(5000);
  }, 120000);

  it('covers every section with chords on its slot grid, in every mode', () => {
    for (const mode of HARMONY_MODES) {
      for (const seed of [3, 8, 13]) {
        const { ctx, lead } = songFor(seed);
        const cs = harmonise(ctx, { mode, melody: lead }, new Rng(seed));
        expect(validateContext({ ...ctx, chordTrack: cs }), mode).toEqual([]);
        let at = 0;
        for (const c of cs) { expect(c.t).toBeCloseTo(at, 9); at = c.t + c.d; }
        expect(at).toBeCloseTo(ctx.length, 9);
        if (mode !== 'drone') for (const c of cs) expect((c.t - ctx.sections.find((s) => c.t >= s.start - 1e-9 && c.t < s.end)!.start) % slotBeats(ctx, mode)).toBeCloseTo(0, 9);
      }
    }
  });

  it('holds Sa and Pa in drone mode, or Sa and Ma when the raga has no Pa', () => {
    const { ctx } = songFor(4, 'kalyani');
    const d = harmonise(ctx, { mode: 'drone' }, new Rng(1));
    expect(d).toHaveLength(ctx.sections.length);
    for (const c of d) expect(soundingPcs(c)).toEqual([0, 7]);
    const noPa = harmonise({ ...ctx, raga: 'hindolam' }, { mode: 'drone' }, new Rng(1));
    for (const c of noPa) { expect(soundingPcs(c)).toEqual([0, 5]); expect(c.ragaSafe).toBe(true); }
  });

  it('pop mode repeats a loop of at most four chords inside each section', () => {
    const { ctx, lead } = songFor(6, 'mohanam');
    const cs = harmonise(ctx, { mode: 'pop', melody: lead }, new Rng(6));
    const slot = slotBeats(ctx, 'pop');
    for (const s of ctx.sections) {
      const seq: string[] = [];
      for (let t = s.start; t < s.end - 1e-6; t += slot) seq.push(westernName(chordAt(cs, t)!, 60));
      for (let i = 4; i < seq.length; i++) expect(seq[i], `${s.name} slot ${i}`).toBe(seq[i - 4]);
    }
  });

  it('fits the melody: most strong-beat melody notes are chord tones', () => {
    let fit = 0, all = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { ctx, lead } = songFor(seed);
      const cs = harmonise(ctx, { mode: 'film', melody: lead }, new Rng(seed));
      for (const n of lead) {
        if (Math.abs(n.t - Math.round(n.t)) > 1e-6) continue;
        const c = chordAt(cs, n.t);
        if (!c) continue;
        all++;
        if (soundingPcs(c).includes(((n.p % 12) + 12) % 12)) fit++;
      }
    }
    expect(fit / all).toBeGreaterThan(0.75);
  });

  it('ends most sung sections on a chord that holds Sa', () => {
    let ends = 0, home = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { ctx, lead } = songFor(seed);
      const cs = harmonise(ctx, { mode: 'modal', melody: lead }, new Rng(seed));
      for (const s of ctx.sections) {
        if (!['pallavi', 'charanam', 'anupallavi', 'outro'].includes(s.kind)) continue;
        ends++;
        if (soundingPcs(chordAt(cs, s.end - 0.5)!).includes(0)) home++;
      }
    }
    expect(home / ends).toBeGreaterThan(0.8);
  });

  it('is deterministic: same context, options and seed give the same hash; variety and seed change it', () => {
    for (const mode of HARMONY_MODES) {
      const { ctx, lead } = songFor(9);
      const a = harmonise(ctx, { mode, melody: lead }, new Rng(42));
      const b = harmonise(ctx, { mode, melody: lead }, new Rng(42));
      expect(hashChords(a), mode).toBe(hashChords(b));
    }
    const { ctx, lead } = songFor(9);
    const v1 = harmonise(ctx, { mode: 'film', melody: lead, variety: 0.8 }, new Rng(1));
    const v2 = harmonise(ctx, { mode: 'film', melody: lead, variety: 0.8 }, new Rng(2));
    expect(hashChords(v1)).not.toBe(hashChords(v2));
  });

  // Harmoniser version 1 is frozen once it ships (CLAUDE.md §2.3): these hashes must never change. An improvement
  // becomes HARMONISER_VERSION 2 with its own fingerprints, and version 1 keeps this code path.
  it('fingerprints harmoniser version 1 (5 modes x 4 seeds, plus suggestions with variety)', () => {
    expect(HARMONISER_VERSION).toBe(1);
    const out: Record<string, string> = {};
    for (const seed of [1, 2, 3, 4]) {
      const { ctx, lead } = songFor(seed);
      for (const mode of HARMONY_MODES) out[`${mode}/${seed}`] = hashChords(harmonise(ctx, { mode, melody: lead }, new Rng(seed)));
      out[`suggest/${seed}`] = suggestProgressions({ ...ctx, melodyGuide: lead }, { mode: 'film' }, seed, 3).map(hashChords).join(' ');
    }
    expect(out).toMatchInlineSnapshot(`
      {
        "cinematic/1": "1ec944bae492d1",
        "cinematic/2": "1a16a593a68e1b",
        "cinematic/3": "0008c9d892d71a",
        "cinematic/4": "111f03cf7be96b",
        "drone/1": "1335aababea72c",
        "drone/2": "1335aababea72c",
        "drone/3": "1c1e10a47d2bcc",
        "drone/4": "0f3831af470dcc",
        "film/1": "18ccc1bbcd9d78",
        "film/2": "106cb9b1a50b6c",
        "film/3": "00fb0900241e7d",
        "film/4": "0814e0d1630859",
        "modal/1": "1f9a17ec8b1d72",
        "modal/2": "00c1044e6aa5d9",
        "modal/3": "1d6804a4bdcc8d",
        "modal/4": "1c976e2f7d3cb3",
        "pop/1": "1abf0e045e5c94",
        "pop/2": "025c9009ef9815",
        "pop/3": "121e5e902dda7e",
        "pop/4": "176e06d00a9ad6",
        "suggest/1": "0614dd720b82de 0268baa82d2952 1c31948abcccf4",
        "suggest/2": "02ee1162f0301b 16aa8d0ee28359 162a01c617e6cc",
        "suggest/3": "1c77a17ac34042 19a9e2b9b63e8e 1b0ae3103f5c9e",
        "suggest/4": "0814e0d1630859 1a7b5b827c811f 0ddae7bc9e0615",
      }
    `);
  });

  it('suggests five different progressions', () => {
    const { ctx, lead } = songFor(10, 'kalyani');
    const vs = suggestProgressions({ ...ctx, melodyGuide: lead }, { mode: 'film' }, 5);
    expect(vs).toHaveLength(5);
    expect(new Set(vs.map(hashChords)).size).toBe(5);
    for (const v of vs) for (const c of v) expect(c.ragaSafe).toBe(true);
    // the step-by-step form the chord lane uses gives the same progressions in the same order
    const steps = [...progressionIdeas({ ...ctx, melodyGuide: lead }, { mode: 'film' }, 5)].filter((v) => v !== null);
    expect(steps.map(hashChords)).toEqual(vs.map(hashChords));
  });

  it('ranks raga-safe choices for one span, best fit first', () => {
    const { ctx, lead } = songFor(11, 'kalyani');
    const notes = getRaga('kalyani').notes;
    const r = rankChords({ ...ctx, melodyGuide: lead }, 16, 2, 'film');
    expect(r.length).toBeGreaterThan(5);
    for (const c of r) { expect(anyaTones(c, notes)).toEqual([]); expect([c.t, c.d]).toEqual([16, 2]); }
  });
});

describe('Chord ID from notes', () => {
  it('recovers the harmoniser\'s own chords on at least 90% of beats (50 seeds, every mode)', () => {
    const report: string[] = [];
    for (const mode of HARMONY_MODES) {
      let hit = 0, total = 0;
      for (let seed = 1; seed <= 50; seed++) {
        const { ctx, lead } = songFor(seed);
        const cs = harmonise(ctx, { mode: mode as HarmonyMode, melody: lead }, new Rng(seed));
        const found = detectChords(blockVoicing(cs), { length: ctx.length, tala: ctx.tala });
        for (let b = 0; b < ctx.length; b++) {
          const want = chordAt(cs, b), got = chordAt(found, b);
          if (!want) continue;
          total++;
          if (got && sameSound(want, got)) hit++;
        }
      }
      report.push(`${mode} ${(100 * hit / total).toFixed(1)}%`);
      expect(hit / total, mode).toBeGreaterThanOrEqual(0.9);
    }
    console.log(`Chord ID recovery: ${report.join(', ')}`);
  }, 120000);

  it('reads plain triads, sevenths, inversions and a pedal', () => {
    const block = (c: ReturnType<typeof ch>) => blockVoicing([{ ...c, t: 0, d: 4, ragaSafe: true }]);
    for (const c of [ch(0, 'maj'), ch(9, 'min'), ch(7, 'maj', ['7']), ch(2, 'min', ['7']), ch(0, 'maj', [], 4), ch(7, 'maj', [], 0), ch(5, 'sus2')]) {
      const got = detectChords(block(c), { length: 4 });
      expect(got, westernName(c, 60)).toHaveLength(1);
      expect(sameSound({ ...c, t: 0, d: 4, ragaSafe: true }, got[0]), `${westernName(c, 60)} read as ${westernName(got[0], 60)}`).toBe(true);
    }
  });

  it('gives no chord for silence and follows a raga filter', () => {
    const notes = [...blockVoicing([{ t: 0, d: 2, root: 0, quality: 'maj', extensions: [], ragaSafe: true }]), ...blockVoicing([{ t: 4, d: 2, root: 7, quality: 'maj', extensions: [], ragaSafe: true }])];
    const got = detectChords(notes, { length: 6 });
    expect(got.map((c) => [c.t, c.d, westernName(c, 60)])).toEqual([[0, 2, 'C'], [4, 2, 'G']]);
    const kalyani = getRaga('kalyani').notes;
    for (const c of detectChords(notes, { length: 6, ragaNotes: kalyani })) expect(anyaTones(c, kalyani)).toEqual([]);
  });
});

describe('chord track in a project', () => {
  it('stores chords in the context, keeps them in order without overlaps, and still saves as schema 2', () => {
    const params = paramsForStyle('film80s', { ragaId: 'kalyani', seed: 31 });
    const p = projectFromSong(generateSong(params), params);
    expect(chordsOf(p)).toEqual([]);
    const cs: ChordEvent[] = [
      { t: 4, d: 8, root: 7, quality: 'maj', extensions: [], ragaSafe: true },
      { t: 0, d: 4, root: 0, quality: 'maj', extensions: [], ragaSafe: true },
      { t: 8, d: 4, root: 9, quality: 'min', extensions: ['7'], ragaSafe: true },
    ];
    const q = withChords(p, cs);
    expect(chordsOf(q).map((c) => [c.t, c.d])).toEqual([[0, 4], [4, 4], [8, 4]]);
    expect(projectForFile(q).schema).toBe(2);
    const back = migrateProject(JSON.parse(JSON.stringify(projectForFile(q))));
    expect(chordsOf(back)).toEqual(chordsOf(q));
    // the rest of the stored context is kept
    expect((back.compose!.context as MusicalContext).sections.length).toBe((p.compose!.context as MusicalContext).sections.length);
  });

  it('adds a chord track to a project that had no context', () => {
    const b = blankProject();
    const q = withChords(b, [{ t: 0, d: 4, root: 0, quality: 'maj', extensions: [], ragaSafe: true }]);
    expect(q.compose?.engine).toBe('classic');
    expect(chordsOf(q)).toHaveLength(1);
    expect(projectForFile(q).schema).toBe(2);
  });

  it('takes the melody from the lead track, relative to Sa, in song time', () => {
    const params = paramsForStyle('film80s', { ragaId: 'kalyani', seed: 32 });
    const song = generateSong(params);
    const p = projectFromSong(song, params);
    const lead = song.tracks.find((t) => t.id === 'lead')!.notes;
    const m = melodyOf(p);
    expect(m.length).toBe(lead.length);
    const sorted = [...lead].sort((a, b) => a.t - b.t || a.p - b.p);
    m.forEach((n, i) => { expect(n.t).toBeCloseTo(sorted[i].t, 9); expect(n.p).toBe(sorted[i].p); });
  });

  it('auditions block chords from a chosen beat', () => {
    const cs: ChordEvent[] = [{ t: 0, d: 4, root: 0, quality: 'maj', extensions: [], ragaSafe: true }, { t: 4, d: 4, root: 9, quality: 'min', extensions: [], ragaSafe: true }];
    const notes = auditionNotes(cs, 60, 2, 4);
    expect(notes.every((n) => n.t >= 0 && n.t + n.d <= 4 + 1e-9)).toBe(true);
    expect(new Set(notes.map((n) => n.t))).toEqual(new Set([0, 2]));
    expect(Math.min(...notes.map((n) => n.p))).toBeGreaterThanOrEqual(60 - 19);
  });
});
