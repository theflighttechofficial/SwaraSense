// Composer version 5 (Phase 17). Slow tunes move: up to version 4 a "Lyrical" phrase in a quiet style was often one held
// note, and whole songs stayed on Sa and Pa. Every tune breathes between its phrases, the bass plays the note under a
// slash chord, and the theme of a gamelan cue returns in its climax. Everything else is version 4 to the note. The chords
// that version 5 gives a new song are in tests/progression17.test.ts.
import { describe, expect, it } from 'vitest';
import { COMPOSERS } from '../src/compose/composers';
import { evaluatePart } from '../src/compose/eval';
import { phrasesOf, topLine } from '../src/compose/eval/util';
import { composePart } from '../src/compose/levels';
import { COMPOSER_IDS, COMPOSER_VERSION, LEVELS, parsePlayer, type ComposerId, type PlayerSettings, type TrackPart } from '../src/compose/part';
import { PROFILE_BY_ID, PROFILES } from '../src/compose/styles';
import { chordsOf, leadTrackOf, withChords } from '../src/studio/chordtrack';
import { projectFromProfile } from '../src/studio/fromProfile';
import { contextFor, partOf, playerOf } from '../src/studio/players';
import type { Project } from '../src/studio/model';
import { getRaga, RAGAS } from '../src/theory/ragas';
import { check } from './util/check';
import { hashNotes } from './util/hashParts';

const hashPart = (p: TrackPart) => hashNotes([...p.notes, ...p.hits.map((h) => ({ t: h.t, d: 0, p: 0, v: h.v, g: { s: h.s } }))]);
const settings = (composer: ComposerId, style: string, seed: number, version: number): PlayerSettings => ({ composer, style, complexity: 0.5, intensity: 0.5, follow: true, seed, version, level: 'musical' });
const heard = (p: Project, composer: ComposerId) => contextFor(p, p.tracks.find((x) => parsePlayer(x.player)?.composer === composer)?.id);
/** The tune of a song: its part, and what its player heard. */
const tuneOf = (p: Project) => { const t = leadTrackOf(p)!, s = playerOf(p, t)!; return { s, ctx: contextFor(p, t.id), part: partOf(p, t, s) }; };
const slowStyles = PROFILES.filter((x) => x.players.melody?.style === 'lyrical');
const pitches = (part: TrackPart) => new Set(part.notes.map((n) => ((n.p % 12) + 12) % 12)).size;

describe('composer version 5', () => {
  /** Player styles that write something else in version 5 than in version 4, over the same songs and chords. */
  const changedOver = (songs: Project[]): string[] => {
    const changed = new Set<string>();
    for (const p of songs) for (const id of COMPOSER_IDS) for (const st of COMPOSERS[id].styles) for (const seed of [1, 2]) {
      const ctx = heard(p, id);
      if (hashPart(composePart(ctx, settings(id, st.id, seed, 5))) !== hashPart(composePart(ctx, settings(id, st.id, seed, 4)))) changed.add(`${id}/${st.id}`);
    }
    return [...changed].sort();
  };

  it('is the newest, and changes only the tunes, the bass under slash chords and the returning gamelan theme', () => {
    expect(COMPOSER_VERSION).toBe(5);
    const old = (id: string): Project => projectFromProfile(PROFILE_BY_ID[id], { seed: 9, version: 4 });
    const tunes = ['melody/call', 'melody/fast', 'melody/film', 'melody/folk', 'melody/kriti', 'melody/lyrical', 'melody/sayr'];
    expect(changedOver([old('carnaticKriti'), old('maqamSamai')])).toEqual(tunes);
    const film = old('tKuthu'), plain = withChords(film, chordsOf(film).map((c) => { const x = { ...c }; delete x.bass; return x; }));
    const slash = withChords(film, chordsOf(film).map((c) => (c.root === 7 ? { ...c, bass: 11 } : { ...c, bass: 0 })));
    expect(changedOver([plain])).toEqual(tunes);
    expect(changedOver([slash])).toEqual(['bass/kuthu', 'bass/pulse', 'bass/root', 'bass/syncopated', 'bass/walking', ...tunes]);
    expect(changedOver([old('gamelanFilm')])).toEqual(['melody/balungan', ...tunes]);
  }, 20000);

  it('leaves every tune room to breathe, and most phrases end on a resting note', () => {
    let songs = 0, breathless4 = 0, ends = 0, rested = 0;
    for (const pr of PROFILES) {
      if (pr.players.melody?.style === 'balungan') continue; // struck bars: one even note after another
      for (const seed of [1, 2]) for (const version of [4, 5]) {
        const { ctx, part } = tuneOf(projectFromProfile(pr, { seed, version })), bar = ctx.meter.num * (4 / ctx.meter.den);
        const phrases = phrasesOf(topLine(part.notes), 0.5), longest = Math.max(...phrases.map((ph) => ph[ph.length - 1].t + ph[ph.length - 1].d - ph[0].t));
        if (version === 4) { songs++; if (longest > 4 * bar + 1e-6) breathless4++; continue; }
        check(longest <= 4 * bar + 1e-6, () => `${pr.id} ${seed}: ${longest} beats without a breath`);
        const raga = getRaga(ctx.raga);
        if (raga.nyasaKnown) { ends += phrases.length; rested += phrases.filter((ph) => raga.nyasa.includes(((ph[ph.length - 1].p % 12) + 12) % 12)).length; }
      }
    }
    expect(breathless4 / songs).toBeGreaterThan(0.9); // why there is a version 5
    expect(rested / ends).toBeGreaterThan(0.75);
  }, 40000);

  it('the bass plays the note under the slash, and holds a pedal', () => {
    const p = projectFromProfile(PROFILE_BY_ID.tKuthu, { seed: 3, version: 4 }), at = (root: number, bass?: number) => withChords(p, [{ t: 0, d: p.lengthBeats, root, quality: 'maj', extensions: [], ...(bass === undefined ? {} : { bass }), ragaSafe: true }]);
    const low = (q: Project, style: string, version: number) => new Set(composePart(heard(q, 'bass'), settings('bass', style, 1, version)).notes.filter((n) => n.t % 4 === 0).map((n) => ((n.p % 12) + 12) % 12));
    for (const style of ['root', 'walking', 'syncopated', 'pulse', 'kuthu']) {
      expect([...low(at(7, 11), style, 5)], style).toEqual([11]); // G/B
      expect([...low(at(7, 11), style, 4)], style).toEqual([7]);
      expect([...low(at(7), style, 5)], style).toEqual([7]);
      // G over a held Sa: nothing but Sa, whatever the count (a walking bass still walks)
      if (style !== 'walking') expect(new Set(composePart(heard(at(7, 0), 'bass'), settings('bass', style, 1, 5)).notes.map((n) => ((n.p % 12) + 12) % 12)), style).toEqual(new Set([0]));
    }
  });

  it('the theme of a gamelan cue returns in its climax', () => {
    for (const seed of [1, 2, 3]) {
      const themes = (version: number) => {
        const { ctx, part } = tuneOf(projectFromProfile(PROFILE_BY_ID.gamelanFilm, { seed, version }));
        return ['pallavi', 'drop'].map((kind) => { const s = ctx.sections.find((x) => x.kind === kind)!; return part.notes.filter((n) => n.t > s.start && n.t < s.start + 16).map((n) => `${n.t - s.start}:${((n.p % 12) + 12) % 12}`).join(' '); });
      };
      const [a, b] = themes(5), [c, d] = themes(4);
      expect(b, `${seed}`).toBe(a);
      expect(d, `${seed}`).not.toBe(c);
    }
  });

  it('a slow tune has pitches to remember it by, in every style that uses one', () => {
    expect(slowStyles.length).toBeGreaterThan(20);
    const stuck = { 4: 0, 5: 0 };
    for (const version of [4, 5] as const) for (const pr of slowStyles) for (const seed of [1, 2, 3]) {
      const { part } = tuneOf(projectFromProfile(pr, { seed, version }));
      if (pitches(part) < 4) stuck[version]++;
      if (version < 5) continue;
      const again = part.notes.filter((n, i) => i && n.p === part.notes[i - 1].p).length / (part.notes.length - 1);
      check(again < 0.5, () => `${pr.id} ${seed}: ${Math.round(100 * again)} % of the notes repeat the one before`);
    }
    expect(stuck[4]).toBeGreaterThan(15); // why there is a version 5
    expect(stuck[5]).toBe(0);
  }, 30000);

  it('200 random songs: in the raga and the range, one note at a time, steps its path allows, a breath after each phrase', () => {
    let steps = 0, wide = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const pr = slowStyles[seed % slowStyles.length], raga = RAGAS[(seed * 7) % RAGAS.length];
      const { ctx, part: { notes } } = tuneOf(projectFromProfile(pr, { seed, raga: raga.id, form: seed % 5 ? 0 : pr.forms.length - 1 }));
      check(notes.length > 2, () => `${pr.id} ${seed} has ${notes.length} notes`);
      notes.forEach((n, i) => {
        check(raga.notes.includes(((n.p % 12) + 12) % 12), () => `${pr.id} ${seed}: ${n.p} is not in ${raga.id}`);
        const sec = ctx.sections.find((s) => n.t >= s.start - 1e-6 && n.t < s.end)!;
        check(n.p >= sec.register.lead.lo && n.p <= sec.register.lead.hi, () => `${pr.id} ${seed}: ${n.p} is outside ${sec.register.lead.lo} to ${sec.register.lead.hi}`);
        check(n.d > 0 && n.t + n.d <= ctx.length + 1e-6, () => `${pr.id} ${seed}: a note of ${n.d} at ${n.t}`);
        if (!i) return;
        check(n.t >= notes[i - 1].t + notes[i - 1].d - 1e-6, () => `${pr.id} ${seed}: two notes at ${n.t}`);
        steps++;
        if (Math.abs(n.p - notes[i - 1].p) > 9) wide++;
      });
    }
    expect(wide / steps).toBeLessThan(0.02);
  }, 60000);

  it('sings better than version 4, and keeps to its chords', () => {
    let before = 0, after = 0, n = 0;
    for (const pr of slowStyles) for (const seed of [5, 6]) {
      const total = (version: number): number => { const { ctx, part } = tuneOf(projectFromProfile(pr, { seed, raga: pr.scales?.[0] ?? 'kalyani', version })); return evaluatePart(part, { ctx }).total; };
      before += total(4); after += total(5); n++;
    }
    expect(after / n).toBeGreaterThan(before / n + 0.05);
    expect(after / n).toBeGreaterThan(0.88);
  }, 30000);

  it('the same seed writes the same tune and another seed another, on every level', () => {
    const ctx = heard(projectFromProfile(PROFILE_BY_ID.hindiGhazalLight, { seed: 3 }), 'melody'), one = (seed: number, level: (typeof LEVELS)[number]) => hashPart(composePart(ctx, { ...settings('melody', 'lyrical', seed, 5), level }));
    for (const level of LEVELS) { expect(one(4, level), level).toBe(one(4, level)); if (level !== 'simple') expect(one(4, level), level).not.toBe(one(5, level)); }
    expect(one(4, 'simple')).toBe(one(5, 'simple')); // Simple plays a fixed pattern
  });

  // Version 5 is frozen from Phase 17 on (CLAUDE.md §2.3): an improvement becomes version 6
  it('fingerprints whole songs of every style', () => {
    const out: Record<string, string> = {};
    for (const pr of [...PROFILES].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const p = projectFromProfile(pr, { seed: 1, version: 5 });
      out[pr.id] = hashNotes(p.tracks.flatMap((t, i) => [{ t: i, d: 0, p: 0, v: 0, g: { part: hashNotes(t.regions.flatMap((r) => [...(r.notes ?? []), ...(r.hits ?? []).map((h) => ({ t: h.t, d: 0, p: 0, v: h.v, g: { s: h.s } }))])) } }]));
    }
    expect(out).toMatchInlineSnapshot(`
      {
        "amapianoJazzy": "084a574d030532",
        "amapianoLogDrum": "194704f7e2d6d2",
        "amapianoVocal": "08eff1d514ba04",
        "c26Anthem": "00f14f4b092d67",
        "c26Bgm": "02a117593457ca",
        "c26Bounce": "0ed33b0932f8b2",
        "c26Melody": "1db4a82c53e819",
        "c26RapHook": "05d55ecbd5d1b7",
        "c26Sad": "1c2d5165122954",
        "carnaticKriti": "01250391a66356",
        "cinematic": "165315b3848582",
        "classical": "0adfefef82fef8",
        "dappankuthu": "02c1406c410987",
        "devotional": "0773ce4c1f2d43",
        "devotionalBhajan": "18e7e9670d2cc7",
        "edm": "0d9f03ff087f86",
        "film80s": "1b5bac47eeeef5",
        "folkOrchestral80s": "15e560a4cb13bc",
        "gamelanFilm": "0b05a47ef4e697",
        "gamelanKetawang": "1639439c36ea09",
        "gamelanLancaran": "11b43980336e42",
        "heroOrchestral": "1ce4c48a14b6f6",
        "hindiDholDance": "0d43d3953afc35",
        "hindiGhazalLight": "0cdb41a9894964",
        "hindiRomantic": "0d0186f4c5cfdb",
        "hindustaniAlapJorJhala": "107123f1b4f04c",
        "hindustaniKhayal": "1d6a345596e70d",
        "hindustaniLight": "09e8ac71423b8b",
        "indie": "15e0e0590df73a",
        "kannadaFolk": "09123c27bf69dd",
        "kannadaMass": "15291144aee597",
        "kannadaMelody": "1619e29e068446",
        "keralaMelam": "1f7a16e8b30c56",
        "kpopBallad": "00d77686fcd418",
        "kpopDance": "055a16772d55de",
        "kpopHipHop": "0567e721085f2a",
        "kuthu": "04df48a81cdcc6",
        "layeredFusion": "132d8e75bce71f",
        "lofi": "14bbaa82c7a7e4",
        "malayalamMelody": "05ae0be2b89380",
        "malayalamRap": "17653d14ea2f24",
        "maqamDance": "1f9861735a3c86",
        "maqamSamai": "1a50e92961de9a",
        "maqamTarab": "0da0ba1d3e0457",
        "massHookAnthem": "13fa26553016a8",
        "meditation": "08890f331d5582",
        "modernPop": "13c467d9de4cd4",
        "rnb": "10e94505cad953",
        "romantic": "018c625ea795ff",
        "synth90s": "038c3f06e67fbc",
        "tFolk": "0c2968b5dc84a3",
        "tGaana": "175ab7338ad513",
        "tIndie": "0c8a468707761a",
        "tKuthu": "094570c9d8d0e7",
        "tMass": "18ba3623fca27c",
        "tMelody": "174d4a3555a903",
        "tRap": "07a98ec8ef3905",
        "tRetro": "13d9129f88b43b",
        "tSoup": "0fdf999411b95f",
        "teFolk": "14d14a966a8998",
        "teMass": "1061a7f5304f3f",
        "teMelody": "0a097cc0d27cf4",
        "teluguMassDance": "0b16e8ae102455",
        "trap": "174149fc16f71c",
      }
    `);
  }, 20000);

  it('fingerprints the slow tunes (2 seeds each)', () => {
    const out: Record<string, string> = {};
    for (const id of ['c26Sad', 'devotionalBhajan', 'hindiGhazalLight', 'hindustaniKhayal', 'kpopBallad', 'lofi', 'malayalamMelody', 'meditation', 'tMelody', 'carnaticKriti', 'maqamSamai', 'maqamTarab']) for (const seed of [1, 2]) out[`${id}/${seed}`] = hashPart(tuneOf(projectFromProfile(PROFILE_BY_ID[id], { seed, version: 5 })).part);
    expect(out).toMatchInlineSnapshot(`
      {
        "c26Sad/1": "1694f2da7c8606",
        "c26Sad/2": "0d3c889ee64d1d",
        "carnaticKriti/1": "0585cb04e70160",
        "carnaticKriti/2": "0e6c26ad21c400",
        "devotionalBhajan/1": "1fc072ae6ac060",
        "devotionalBhajan/2": "1d901efda55830",
        "hindiGhazalLight/1": "143bb6523eb098",
        "hindiGhazalLight/2": "0517e935f2a5bc",
        "hindustaniKhayal/1": "17088930f4e822",
        "hindustaniKhayal/2": "1154728f3593c3",
        "kpopBallad/1": "1a1e4280e5302c",
        "kpopBallad/2": "1c40476a10e291",
        "lofi/1": "1a862894128a73",
        "lofi/2": "194da886b14c55",
        "malayalamMelody/1": "0021e91f0eb461",
        "malayalamMelody/2": "18abcee3adfaa2",
        "maqamSamai/1": "0f9c7d77560dd0",
        "maqamSamai/2": "050c9af579359f",
        "maqamTarab/1": "01a24f8dc19434",
        "maqamTarab/2": "09411dbb04d9e4",
        "meditation/1": "15651cecbb8805",
        "meditation/2": "1c67f6233dd5e4",
        "tMelody/1": "0e036389c8d21b",
        "tMelody/2": "1d89ee537a7962",
      }
    `);
  });

  it('ends its phrases on resting notes, and asks before it answers', () => {
    const { ctx, part } = tuneOf(projectFromProfile(PROFILE_BY_ID.c26Melody, { seed: 2, raga: 'mohanam' })), nyasa = getRaga('mohanam').nyasa, sec = ctx.sections.find((s) => s.kind === 'pallavi')!;
    const L = 8, ends = Array.from({ length: Math.floor((sec.end - sec.start) / L) }, (_, k) => part.notes.filter((n) => n.t >= sec.start + k * L - 1e-6 && n.t < sec.start + (k + 1) * L - 1e-6).at(-1)!);
    expect(ends.length).toBeGreaterThan(3);
    for (const n of ends) expect(nyasa).toContain(((n.p % 12) + 12) % 12);
    for (const n of ends) expect(n.d).toBeGreaterThanOrEqual(1);
  });
});
