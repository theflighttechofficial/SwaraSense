// Phase 13: learn from my songs (FEATURES.md F13.1). Weight 0 writes exactly what composer v3 writes; weight 1 uses more
// of the user's own figures than the base player does; the prior keeps every rule of the players and is frozen by
// fingerprints of its own.
import { describe, expect, it } from 'vitest';
import { harmonise, HARMONY_MODES } from '../src/compose/chords/harmonise';
import { COMPOSERS } from '../src/compose/composers';
import { ideaBatch } from '../src/compose/batch';
import { composePart, composeScored } from '../src/compose/levels';
import { COMPOSER_IDS, COMPOSER_VERSION, parsePlayer, type ComposerId, type PlayerSettings, type TrackPart } from '../src/compose/part';
import { buildPersonal, chordMoveCosts, parseSample, PERSONAL_VERSION, styleMatch } from '../src/compose/personal';
import { runJobs } from '../src/compose/song';
import { Rng } from '../src/generate/rng';
import { getRaga } from '../src/theory/ragas';
import { memoryKV, setLibraryKV } from '../src/studio/library/kv';
import { blankProject, projectFile } from '../src/studio/model';
import { buildProjectFromProfile } from '../src/studio/fromProfile';
import { PROFILE_BY_ID } from '../src/compose/styles';
import { chordPrior, MAX_SONGS, projectFromFile, sampleFromProject, tuneTracks, useMyStyle } from '../src/studio/personal';
import { check } from './util/check';
import { hashNotes } from './util/hashParts';
import { mySong, myTune, songContext } from './util/myTunes';

const model = buildPersonal([mySong('a', 'mohanam'), mySong('b', 'kalyani')])!;
const RAGAS = ['mohanam', 'kalyani', 'hamsadhwani', 'kharaharapriya', 'begada', 'madhyamavati', 'hindolam'];
const settings = (composer: ComposerId, seed: number, over: Partial<PlayerSettings> = {}): PlayerSettings =>
  ({ composer, ...COMPOSERS[composer].defaults, follow: true, seed, version: COMPOSER_VERSION, level: 'musical', ...over });
const hashPart = (p: TrackPart) => hashNotes([...p.notes.map((n) => ({ ...n, g: { g: n.g, a: n.a } })), ...p.hits.map((h) => ({ t: h.t, d: 0, p: 0, v: h.v, g: { s: h.s } }))]);

describe('the model', () => {
  it('counts steps, rhythm cells and chord moves from the songs only', () => {
    expect(model.version).toBe(PERSONAL_VERSION);
    expect(model.songs).toBe(2);
    expect(model.notes).toBe(2 * myTune('mohanam').length);
    // the habit: after a repeated note comes a skip of one raga note, up or down
    const after0 = model.steps['1|0'];
    expect(Object.keys(after0).sort()).toEqual(['-1', '-2', '1', '2']);
    expect(after0['2']).toBeGreaterThan(after0['1']);
    expect(Object.keys(model.cells['0'])).toContain('0.945'); // an onset on the beat and one three 16ths in
    const cost = chordMoveCosts(model, { root: 5, quality: 'maj' });
    expect(cost({ root: 7, quality: '5' })).toBe(0);
    expect(cost({ root: 2, quality: 'min' })).toBe(4);
    expect(buildPersonal([])).toBeNull();
  });
  it('reads back a stored sample and refuses anything else', () => {
    const s = mySong('a', 'mohanam');
    expect(parseSample(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(parseSample({ ...s, nadai: 6 })).toBeNull();
    expect(parseSample({ ...s, lines: [['x']] })).toBeNull();
    expect(parseSample(null)).toBeNull();
  });
});

describe('weight 0 is composer version 3', () => {
  it('every player, 30 seeds: the same hash with a model at weight 0, with a weight and no model, and without either', () => {
    for (const id of COMPOSER_IDS) for (let seed = 1; seed <= 30; seed++) {
      const ctx = songContext(RAGAS[seed % RAGAS.length], seed);
      const style = COMPOSERS[id].styles[seed % COMPOSERS[id].styles.length].id;
      const base = hashPart(composePart(ctx, settings(id, seed, { style })));
      check(hashPart(composePart(ctx, settings(id, seed, { style, personal: 0 }), { personal: model })) === base, () => `${id} ${style} seed ${seed}: weight 0 changed the part`);
      check(hashPart(composePart(ctx, settings(id, seed, { style, personal: 1 }))) === base, () => `${id} ${style} seed ${seed}: a weight without a model changed the part`);
      // only the tune-writing players listen to the prior
      if (!['melody', 'hook', 'counter'].includes(id)) check(hashPart(composePart(ctx, settings(id, seed, { style, personal: 1 }), { personal: model })) === base, () => `${id}: the prior reached a player it is not for`);
    }
  });
  it('the harmoniser too', () => {
    for (const mode of HARMONY_MODES) for (let seed = 1; seed <= 5; seed++) {
      const ctx = songContext(RAGAS[seed % RAGAS.length], seed);
      const base = JSON.stringify(harmonise(ctx, { mode, melody: myTune(ctx.raga) }, new Rng(seed)));
      expect(JSON.stringify(harmonise(ctx, { mode, melody: myTune(ctx.raga), prior: { model, weight: 0 } }, new Rng(seed))), mode).toBe(base);
    }
  });
});

describe('weight 1 sounds like the user', () => {
  it('uses the user\'s own figures more than the base player does, more with more weight', () => {
    const rows: string[] = [];
    for (const [id, style] of [['melody', 'film'], ['melody', 'folk'], ['hook', 'loop4'], ['counter', 'answer']] as const) {
      const mean = [0, 0.5, 1].map((w) => {
        let sum = 0, n = 0;
        for (let seed = 1; seed <= 40; seed++) {
          const ctx = songContext(RAGAS[seed % RAGAS.length], seed);
          const m = styleMatch(model, composePart(ctx, settings(id, seed, { style, personal: w, ...(id === 'counter' ? { complexity: 0.8, intensity: 0.9 } : {}) }), { personal: model }).notes, ctx.raga);
          if (m !== null) { sum += m; n++; }
        }
        return sum / n;
      });
      rows.push(`${id} ${style}: ${mean.map((x) => `${Math.round(100 * x)}%`).join(' -> ')}`);
      expect(mean[2], `${id} ${style}`).toBeGreaterThan(mean[0] + 0.1);
      expect(mean[1], `${id} ${style}`).toBeGreaterThan(mean[0]);
    }
    console.log(`figures shared with the user's songs at weight 0, 0.5, 1: ${rows.join('; ')}`);
  });
  it('chord suggestions follow the user\'s chord moves', () => {
    const moves = (weight: number) => {
      let mine = 0, all = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const ctx = songContext(['kalyani', 'shankarabharanam', 'kharaharapriya', 'mohanam'][seed % 4], seed);
        const cs = harmonise(ctx, { mode: 'film', melody: myTune(ctx.raga), prior: { model, weight } }, new Rng(seed));
        for (let i = 1; i < cs.length; i++) { all++; if (chordMoveCosts(model, cs[i - 1])(cs[i]) < 1) mine++; }
      }
      return mine / all;
    };
    expect(moves(1)).toBeGreaterThan(moves(0) + 0.05);
  });
  it('Expert says how much of the part is the user\'s', () => {
    const ctx = songContext('mohanam', 4);
    const r = composeScored(ctx, settings('melody', 4, { level: 'expert', personal: 0.8 }), { personal: model });
    expect(r.eval!.reasons[0]).toMatch(/your own songs/);
  });
});

describe('the prior keeps the players\' rules', () => {
  it('200 seeds: raga notes only, in range, in the song, one note at a time', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const id = (['melody', 'hook', 'counter'] as const)[seed % 3];
      const ctx = songContext(RAGAS[seed % RAGAS.length], seed, seed % 4 ? 'folkOrchestral80s' : 'dappankuthu');
      const style = COMPOSERS[id].styles[seed % COMPOSERS[id].styles.length].id;
      const r = new Rng(seed);
      const part = composePart(ctx, settings(id, seed, { style, personal: r.next(), complexity: r.next(), intensity: r.next() }), { personal: model });
      const raga = getRaga(ctx.raga).notes;
      const reg = ctx.sections.map((s) => (id === 'counter' ? s.register.counter : s.register.lead));
      const lo = Math.min(...reg.map((x) => x.lo)), hi = Math.max(...reg.map((x) => x.hi));
      const tag = `${id} ${style} seed ${seed}`;
      expect(part.notes.length, tag).toBeGreaterThan(0);
      part.notes.forEach((n, i) => {
        check(raga.includes(((n.p % 12) + 12) % 12), () => `${tag}: pitch ${n.p} is outside the raga`);
        check(n.p >= lo && n.p <= hi, () => `${tag}: ${n.p} outside ${lo}..${hi}`);
        check(n.t >= 0 && n.d > 0 && n.t + n.d <= ctx.length + 1e-6, () => `${tag}: time ${n.t}+${n.d}`);
        if (i) check(part.notes[i - 1].t + part.notes[i - 1].d <= n.t + 1e-6, () => `${tag}: overlap at ${n.t}`);
      });
    }
  });
  it('is deterministic, in jobs and batches alike', () => {
    const ctx = songContext('kalyani', 9);
    const s = settings('melody', 9, { personal: 0.7 });
    const a = composePart(ctx, s, { personal: model });
    expect(hashPart(composePart(structuredClone(ctx), s, { personal: structuredClone(model) }))).toBe(hashPart(a));
    expect(hashPart(runJobs(ctx, [{ id: 'm', settings: s }], { personal: model })[0].part)).toBe(hashPart(a));
    const b1 = ideaBatch(ctx, s, { count: 4, personal: model }), b2 = ideaBatch(ctx, s, { count: 4 });
    expect(b1.map((x) => hashPart(x.part))).toEqual(ideaBatch(ctx, s, { count: 4, personal: model }).map((x) => hashPart(x.part)));
    expect(b1.map((x) => hashPart(x.part))).not.toEqual(b2.map((x) => hashPart(x.part)));
  });
  it('fingerprints the prior (personal style version 1)', () => {
    const out: Record<string, string> = {};
    for (const [id, style] of [['melody', 'film'], ['melody', 'kriti'], ['hook', 'loop4'], ['counter', 'answer']] as const) for (const w of [0.5, 1]) {
      out[`${id} ${style} ${w}`] = [1, 2, 3].map((seed) => hashPart(composePart(songContext(RAGAS[seed], seed, undefined, 3), settings(id, seed, { style, personal: w, version: 3 }), { personal: model }))).join(' ');
    }
    expect(out).toMatchInlineSnapshot(`
      {
        "counter answer 0.5": "0a55ff076da75b 0dcd16141dba96 0537dcf9a04cfb",
        "counter answer 1": "05d9a413b1bd76 1ae04af1698fa6 0841dc1e261f68",
        "hook loop4 0.5": "0d313d51333697 1b713f2ad3bafb 10895eab3157a4",
        "hook loop4 1": "01571155d48099 015321a8d70203 17d8e8881aed78",
        "melody film 0.5": "04f281c32b617b 131ac79513bcc2 05611df801190f",
        "melody film 1": "09ebd60e365705 1535591b66c061 188f7c6a36757a",
        "melody kriti 0.5": "05145d99403bae 0a6cea93a5005f 107f8b89872e36",
        "melody kriti 1": "0fdceccadea2b8 10cfdae918210e 0c6e0ff3f8f54e",
      }
    `);
  });
});

describe('settings and storage', () => {
  it('a track keeps its weight; 0 is not stored', () => {
    const s = settings('melody', 5, { personal: 0.4 });
    expect(parsePlayer(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(parsePlayer({ ...s, personal: 0 })).not.toHaveProperty('personal');
    expect(parsePlayer({ ...s, personal: 7 })!.personal).toBe(1);
  });
  it('learns a project, survives a reload, and forgets', async () => {
    const kv = memoryKV();
    setLibraryKV(kv);
    const p = await buildProjectFromProfile(PROFILE_BY_ID.folkOrchestral80s, { raga: 'mohanam', seed: 3 });
    expect(tuneTracks(p).length).toBeGreaterThanOrEqual(2);
    const st = useMyStyle.getState();
    await st.load();
    expect(useMyStyle.getState().model).toBeNull();
    const n = await st.learn(p);
    expect(n).toBeGreaterThan(16);
    expect(useMyStyle.getState().songs.map((s) => s.id)).toEqual([p.id]);
    await st.learn(p); // again: replaced, not added twice
    expect(useMyStyle.getState().songs.length).toBe(1);
    expect(sampleFromProject(projectFromFile(projectFile(p))).lines).toEqual(sampleFromProject(p).lines);
    expect(chordPrior()).toBeUndefined();
    await st.setChordWeight(0.6);
    expect(chordPrior()?.weight).toBe(0.6);
    // a new session reads the same songs
    useMyStyle.setState({ ready: false, songs: [], model: null, chordWeight: 0 });
    await useMyStyle.getState().load();
    expect(useMyStyle.getState().model?.notes).toBe(n);
    expect(useMyStyle.getState().chordWeight).toBe(0.6);
    await expect(st.learn(blankProject())).rejects.toThrow(/too few/);
    await st.forget(p.id);
    expect(useMyStyle.getState().model).toBeNull();
    await st.clear();
    expect(await kv.get('kv', 'myStyle.v1')).toBeUndefined();
    expect(MAX_SONGS).toBe(60);
  });
});
