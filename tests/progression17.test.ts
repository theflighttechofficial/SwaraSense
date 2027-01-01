// Chords of a new song (composer version 5, Phase 17). Up to version 4 the harmoniser wrote them with no tune to fit, and
// every seed got the same two chords back and forth, or one chord for the whole song in the cinematic styles.
import { describe, expect, it } from 'vitest';
import { chordBeats, chordTones, colourNotes, freshChords, freshIdeas, harmonise, type ChordEvent, type HarmonyMode } from '../src/compose/chords';
import { bassPc, sameChord } from '../src/compose/chords/model';
import { contextFromProject, type MusicalContext } from '../src/compose/context';
import { buildPersonal, sampleOf } from '../src/compose/personal';
import { childSeed } from '../src/compose/part';
import { contextFromProfile, PROFILE_BY_ID, PROFILES } from '../src/compose/styles';
import { Rng } from '../src/generate/rng';
import { applyActions } from '../src/studio/actions';
import { chordsOf, suggestFor, suggestSteps, withChords } from '../src/studio/chordtrack';
import { emptyFromProfile, projectFromProfile } from '../src/studio/fromProfile';
import { getRaga, RAGAS } from '../src/theory/ragas';
import { check } from './util/check';
import { hashNotes } from './util/hashParts';
import { myTune, songContext } from './util/myTunes';

/** One style for each kind of harmony that is not a drone. */
const STYLES: [Exclude<HarmonyMode, 'drone'>, string][] = [['film', 'film80s'], ['pop', 'modernPop'], ['modal', 'kannadaFolk'], ['cinematic', 'cinematic']];
const songOf = (id: string, raga: string, seed: number, version?: number): MusicalContext => contextFromProfile(PROFILE_BY_ID[id], { raga, seed, version });
const pcs = (c: ChordEvent) => [...new Set([...chordTones(c), bassPc(c)])];
const roots = (cs: readonly ChordEvent[]) => new Set(cs.map((c) => c.root)).size;
/** The chords of one section, timed from its start. */
const within = (ctx: MusicalContext, s: { start: number; end: number }) => ctx.chordTrack.filter((c) => c.t >= s.start - 1e-6 && c.t < s.end - 1e-6).map((c) => ({ ...c, t: c.t - s.start }));
const spell = (cs: readonly ChordEvent[]) => cs.map((c) => `${c.t}:${c.root}${c.quality}${c.extensions.join('')}/${c.bass ?? ''}x${c.d}`).join(' ');
const ragas = RAGAS.filter((r) => !r.cents);

describe('chords of a new song', () => {
  it('in every raga: only its notes, no gap, home at the start and the end, and the same again for the same seed', () => {
    for (const [mode, id] of STYLES) for (const r of ragas) for (const seed of [1, 2]) {
      const ctx = songOf(id, r.id, seed), cs = ctx.chordTrack, at = `${mode} ${r.id} ${seed}`;
      let t = 0;
      for (const c of cs) {
        check(Math.abs(c.t - t) < 1e-6 && c.d >= 2 - 1e-6, () => `${at}: a chord of ${c.d} beats at ${c.t}, expected at ${t}`);
        check(c.ragaSafe && pcs(c).every((x) => r.notes.includes(x)), () => `${at}: ${c.function} (${pcs(c).join()}) is not in the raga`);
        t = c.t + c.d;
      }
      check(Math.abs(t - ctx.length) < 1e-6, () => `${at}: the chords end at ${t} of ${ctx.length}`);
      for (const c of [cs[0], cs[cs.length - 1]]) check(c.root === 0 || bassPc(c) === 0, () => `${at}: ${c.function} is not home`);
      check(spell(songOf(id, r.id, seed).chordTrack) === spell(cs), () => `${at}: not the same twice`);
    }
  }, 30000);

  it('a loop, not two chords back and forth: three or four roots where the raga has them', () => {
    for (const [mode, id] of STYLES) {
      let rich = 0, all = 0;
      for (const r of ragas) for (const seed of [1, 2, 3]) {
        const ctx = songOf(id, r.id, seed), b = chordBeats(ctx, mode), s = ctx.sections.find((x) => x.kind === 'pallavi')!;
        all++;
        if (roots(within(ctx, s).filter((c) => c.t < 4 * b - 1e-6)) >= 3) rich++;
      }
      expect(rich / all, mode).toBeGreaterThan(mode === 'modal' ? 0.6 : 0.85);
    }
    // what version 4 wrote, and why there is a new way
    const flat = ragas.filter((r) => roots(songOf('cinematic', r.id, 1, 4).chordTrack) === 1).length;
    expect(flat).toBeGreaterThan(90);
    for (const r of ['kalyani', 'mohanam', 'shivaranjani']) expect(roots(songOf('modernPop', r, 1, 4).chordTrack), r).toBe(2);
  }, 30000);

  it('another seed gives another loop, and the seed changes nothing in the sections themselves', () => {
    for (const [mode, id] of STYLES) for (const r of ['kalyani', 'shankarabharanam', 'kharaharapriya', 'natabhairavi', 'keeravani', 'mohanam', 'charukesi']) {
      const seen = new Set<string>();
      for (let seed = 1; seed <= 12; seed++) { const ctx = songOf(id, r, seed); seen.add(spell(within(ctx, ctx.sections.find((x) => x.kind === 'pallavi')!))); }
      expect(seen.size, `${mode} ${r}`).toBeGreaterThan(4);
    }
  });

  it('sections of a kind share their chords, and the verse sets out from somewhere else', () => {
    let away = 0, verses = 0;
    for (const id of ['film80s', 'tMelody', 'modernPop', 'edm', 'cinematic']) for (const r of ['kalyani', 'shankarabharanam', 'kharaharapriya', 'natabhairavi']) for (const seed of [1, 2, 3]) {
      const ctx = songOf(id, r, seed), of = (kind: string) => ctx.sections.filter((s) => s.kind === kind);
      const [v1, v2] = of('charanam');
      expect(spell(within(ctx, v2)), `${id} ${r} ${seed}`).toBe(spell(within(ctx, v1)));
      const long = of('pallavi').filter((s) => s.end - s.start === 32);
      expect(new Set(long.map((s) => spell(within(ctx, s)))).size).toBe(1);
      verses++;
      if (within(ctx, v1)[0].root !== 0) away++;
    }
    expect(away / verses).toBeGreaterThan(0.85);
  });

  it('film songs ask and answer: the refrain closes at home, the verse leads back to it', () => {
    for (const r of ['kalyani', 'shankarabharanam', 'harikambhoji', 'natabhairavi', 'keeravani']) for (const seed of [1, 2, 3, 4]) {
      const ctx = songOf('film80s', r, seed);
      for (const s of ctx.sections) {
        const last = within(ctx, s).at(-1)!;
        if (s.kind === 'pallavi' || s.kind === 'outro') expect(last.root, `${r} ${seed} ${s.name}`).toBe(0);
        if (s.kind === 'charanam' || s.kind === 'interlude') expect(last.root, `${r} ${seed} ${s.name}`).not.toBe(0);
      }
    }
  });

  it('a phrase can nearly always come to rest: its last chord holds a resting note of the raga', () => {
    let ends = 0, good = 0;
    for (const [, id] of STYLES) for (const r of ragas.filter((x) => x.nyasaKnown)) for (const seed of [1, 2]) {
      const ctx = songOf(id, r.id, seed), L = ctx.tala.beats >= 6 ? ctx.tala.beats : 2 * ctx.tala.beats;
      for (const s of ctx.sections) for (let t = s.start + L; t <= s.end; t += L) { const c = ctx.chordTrack.find((x) => x.t <= t - 1 && x.t + x.d > t - 1)!; ends++; if (chordTones(c).some((x) => r.nyasa.includes(x))) good++; }
    }
    expect(good / ends).toBeGreaterThan(0.9);
  });

  it('shows the colour of the raga', () => {
    expect(colourNotes(getRaga('kalyani').notes, 4)).toEqual([6]);
    expect(colourNotes(getRaga('mayamalavagowla').notes, 4)).toEqual([1, 8]);
    expect(colourNotes(getRaga('kharaharapriya').notes, 3)).toEqual([9]);
    expect(colourNotes(getRaga('shankarabharanam').notes, 4)).toEqual([]);
    for (const [raga, note] of [['kalyani', 6], ['harikambhoji', 10], ['kharaharapriya', 9], ['keeravani', 11], ['charukesi', 8]] as const) {
      let heard = 0;
      for (let seed = 1; seed <= 10; seed++) if (songOf('modernPop', raga, seed).chordTrack.some((c) => chordTones(c).includes(note))) heard++;
      expect(heard, raga).toBeGreaterThanOrEqual(9);
    }
  });

  it('home is bare Sa and Pa in a raga without Ga, and a chord over Sa in one without Pa', () => {
    for (const id of ['film80s', 'modernPop', 'cinematic']) {
      for (const r of ['madhyamavati', 'revati', 'shuddha-saveri']) expect(songOf(id, r, 3).chordTrack.at(-1), r).toMatchObject({ root: 0, quality: '5' });
      for (const [r, root] of [['hindolam', 5], ['sriranjani', 5], ['hamsanandi', 9]] as const) expect(songOf(id, r, 3).chordTrack.at(-1), r).toMatchObject({ root, bass: 0 });
      // Ri3 and Ga3 together: home is the major chord
      expect(songOf(id, 'nattai', 3).chordTrack.at(-1)).toMatchObject({ root: 0, quality: 'maj' });
    }
  });

  it('a chord lasts a bar at a middling tempo, half a bar in a slow song and two bars in a fast one', () => {
    const beats = (bpm: number, num: number, mode: HarmonyMode) => chordBeats({ meter: { num, den: 4, map: [] }, tempo: { bpm, map: [] } }, mode);
    expect([60, 90, 126, 155].map((bpm) => beats(bpm, 4, 'film'))).toEqual([2, 4, 4, 8]);
    expect([62, 86, 150].map((bpm) => beats(bpm, 4, 'cinematic'))).toEqual([4, 8, 8]);
    expect([5, 6, 7].map((num) => beats(100, num, 'pop'))).toEqual([5, 3, 7]); // half of five or seven beats is no whole beat
    expect(beats(100, 3, 'pop')).toBe(3);
    for (const p of PROFILES) { const c = contextFromProfile(p, {}); expect(c.chordTrack.length, p.id).toBeGreaterThan(0); }
  });

  it('drone styles and scales with their own tuning keep their drone; older versions keep their chords', () => {
    const drone = contextFromProfile(PROFILE_BY_ID.carnaticKriti, { raga: 'mohanam', seed: 4 }).chordTrack;
    expect(new Set(drone.map((c) => c.function))).toEqual(new Set(['I5']));
    expect(songOf('film80s', 'maqam-rast', 1).chordTrack.every((c) => c.quality === '5')).toBe(true);
    for (const [mode, id] of STYLES) for (const version of [3, 4]) {
      const ctx = contextFromProfile(PROFILE_BY_ID[id], { raga: 'abheri', seed: 8, version, chords: false });
      expect(spell(songOf(id, 'abheri', 8, version).chordTrack)).toBe(spell(harmonise(ctx, { mode }, new Rng(childSeed(8, 77)))));
    }
  });

  // Frozen with composer version 5 (CLAUDE.md §2.3): better chords become version 6
  it('fingerprints the chords of new songs', () => {
    const out: Record<string, string> = {};
    for (const [mode, id] of STYLES) for (const r of ['kalyani', 'shankarabharanam', 'kharaharapriya', 'mohanam', 'hindolam', 'mayamalavagowla']) out[`${mode} ${r}`] = [1, 2, 3].map((seed) => hashNotes(songOf(id, r, seed).chordTrack.map((c) => ({ t: c.t, d: c.d, p: c.root, v: c.bass ?? -1, g: { q: c.quality, e: c.extensions.join(',') } })))).join(' ');
    expect(out).toMatchInlineSnapshot(`
      {
        "cinematic hindolam": "06a17759b51b9f 0f1d7c3fdd05e4 09e83b49585a33",
        "cinematic kalyani": "03dbcd770a8cae 05bb2bfc25918b 059874d0fd213c",
        "cinematic kharaharapriya": "0455a92403a190 1b3a617a7cd6ff 183ff13962183c",
        "cinematic mayamalavagowla": "008d45cfd45ff1 143e568a02b717 19dd7db4e8286c",
        "cinematic mohanam": "16f977b99b2d3b 076cea7e1081fc 1e91a5f6bb83ad",
        "cinematic shankarabharanam": "09560d75be56e1 14998126d06e42 07b1b0510ea4d9",
        "film hindolam": "1cee05eafb0d25 052a861059f92d 032e7d5c6248f3",
        "film kalyani": "100a7ef8392286 04011dd9e2ca8a 088f8a91b7d3c7",
        "film kharaharapriya": "14c6dd6e116e7b 181204e7df1f23 1b4fb60b5ca066",
        "film mayamalavagowla": "0f3e397ba64ddd 14eedbfbbc4444 02c0c51fba8201",
        "film mohanam": "16ae70941d5412 00659bf22bd275 130b1fbf73126b",
        "film shankarabharanam": "082705b0c2dfbc 045a08dc10ed66 09b740d7eeed29",
        "modal hindolam": "040d974ba58a9a 1d479e3548f7fa 06a24dc8f534f0",
        "modal kalyani": "00b0bee3b8e396 173a583f46fb32 166621a184b05e",
        "modal kharaharapriya": "13d146ce9796ed 11d2599be69d31 1951d8e09a6086",
        "modal mayamalavagowla": "1589f2977e809b 021b1a6afb2bef 0d615099a2dddf",
        "modal mohanam": "066b29317351ef 12cbf88833a7a8 015991d6afd332",
        "modal shankarabharanam": "1dc8913e7c0bfe 189597e750d81e 1f5c7cb8b5ae18",
        "pop hindolam": "09c864ba764dd5 07478ea2dedddb 0136fc2f50fcdc",
        "pop kalyani": "03ba04ec9e861b 0c81e215e64a33 075826050053a8",
        "pop kharaharapriya": "0de58d1493f863 0414fb80b93280 1e645b5c31a8ae",
        "pop mayamalavagowla": "05dbe3e50a6de8 1ce4568ae3d2fb 1796ade4754e22",
        "pop mohanam": "08f24d865a3f34 003028b00fc2b9 148027dd5c2bf5",
        "pop shankarabharanam": "1a8d187222e014 08946ffb781822 0dc282b9765cb0",
      }
    `);
  });
});

describe('chord ideas for a song without a tune', () => {
  const empty = emptyFromProfile(PROFILE_BY_ID.modernPop, { raga: 'kalyani', seed: 2 });

  it('"Suggest progression" offers five different ones, each a whole song long and in the raga', () => {
    for (const mode of ['film', 'pop', 'modal', 'cinematic'] as const) {
      const ideas = suggestFor(empty, mode, 3);
      expect(ideas.length, mode).toBe(5);
      expect(new Set(ideas.map(spell)).size, mode).toBe(5);
      for (const cs of ideas) { expect(cs.at(-1)!.t + cs.at(-1)!.d).toBe(empty.lengthBeats); expect(roots(cs)).toBeGreaterThan(2); for (const c of cs) for (const x of pcs(c)) expect(getRaga('kalyani').notes).toContain(x); }
    }
    expect(suggestFor(empty, 'drone', 3).length).toBe(1);
  });

  it('fits the tune as before once there is one', () => {
    const song = projectFromProfile(PROFILE_BY_ID.modernPop, { raga: 'kalyani', seed: 2 }), ctx = contextFromProject(song);
    const notes = [...suggestSteps(song, 'film', 3)].filter((c) => c !== null);
    expect(notes.length).toBe(5);
    expect(notes.map(spell)).not.toEqual([...freshIdeas(ctx, 'film', 3)].filter((c) => c !== null).map(spell));
  });

  it('leans on the chord moves the user makes', () => {
    const triads = Array.from({ length: 16 }, (_, i): ChordEvent => ({ t: i * 8, d: 8, root: [0, 5, 7, 0][i % 4], quality: 'maj', extensions: [], ragaSafe: true }));
    const model = buildPersonal(['a', 'b'].map((id) => sampleOf({ ...songContext('shankarabharanam'), chordTrack: triads }, [myTune('shankarabharanam')], { id, name: id })))!;
    const ctx = contextFromProfile(PROFILE_BY_ID.modernPop, { raga: 'shankarabharanam', seed: 1, chords: false });
    // the user's songs always go Sa, Ma, Pa, Sa
    const moves = (weight: number) => { let mine = 0, all = 0; for (let s = 1; s <= 20; s++) { const cs = freshChords(ctx, 'pop', new Rng(s), weight ? { model, weight } : undefined); cs.forEach((c, i) => { const n = cs[i + 1]; if (n && !sameChord(c, n)) { all++; if ([[0, 5], [5, 7], [7, 0]].some(([a, b]) => c.root === a && n.root === b)) mine++; } }); } return mine / all; };
    expect(moves(1)).toBeGreaterThan(moves(0) + 0.15);
  });

  it('changing the raga of an empty song gives it chords of its style, and a song over a drone keeps the drone', () => {
    const q = applyActions(empty, [{ do: 'raga', raga: 'mohanam' }]);
    expect(roots(chordsOf(q))).toBeGreaterThan(2);
    const kriti = applyActions(projectFromProfile(PROFILE_BY_ID.carnaticKriti, { raga: 'kalyani', seed: 2 }), [{ do: 'raga', raga: 'mohanam' }]);
    expect(new Set(chordsOf(kriti).map((c) => c.quality))).toEqual(new Set(['5']));
    const bare = withChords(empty, []);
    expect(chordsOf(applyActions(bare, [{ do: 'raga', raga: 'mohanam' }]))).toEqual([]);
  });
});
