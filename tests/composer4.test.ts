// Composer version 4 (Phase 17): the counter-melody that answers in the gaps also answers a tune that never rests, and
// the fills of a loop lead back into its start. Everything else is version 3 to the note, and version 3 itself stays as
// it was (its fingerprints are in composers.test.ts, eval.test.ts and styles.test.ts).
import { describe, expect, it } from 'vitest';
import { COMPOSERS } from '../src/compose/composers';
import { composePart } from '../src/compose/levels';
import { COMPOSER_IDS, COMPOSER_VERSION, parsePlayer, type ComposerId, type PlayerSettings, type TrackPart } from '../src/compose/part';
import { PROFILE_BY_ID, PROFILES } from '../src/compose/styles';
import { getRaga } from '../src/theory/ragas';
import { projectFromProfile } from '../src/studio/fromProfile';
import { contextFor, partOf, playerOf } from '../src/studio/players';
import { migrateProject, projectForFile, type Project } from '../src/studio/model';
import { hashNotes } from './util/hashParts';

const hashPart = (p: TrackPart) => hashNotes([...p.notes, ...p.hits.map((h) => ({ t: h.t, d: 0, p: 0, v: h.v, g: { s: h.s } }))]);
const settings = (composer: ComposerId, style: string, seed: number, version: number): PlayerSettings =>
  ({ composer, style, complexity: 0.6, intensity: 0.7, follow: true, seed, version, level: 'musical' });
/** What a player hears in a finished song: its sections and chords, and the tune of the song. */
const heard = (p: Project, composer: ComposerId) => { const t = p.tracks.find((x) => parsePlayer(x.player)?.composer === composer); return contextFor(p, t?.id); };
const partIn = (p: Project, composer: ComposerId) => { const t = p.tracks.find((x) => parsePlayer(x.player)?.composer === composer)!; return partOf(p, t, playerOf(p, t)!); };

describe('composer version 4', () => {
  it('is the newest, and changes only the answering counter-melody and the fills of a loop', () => {
    expect(COMPOSER_VERSION).toBe(4);
    const song = projectFromProfile(PROFILE_BY_ID.folkOrchestral80s, { seed: 9 });
    const loop = projectFromProfile(PROFILE_BY_ID.massHookAnthem, { seed: 9, form: 1 });
    const changed = new Set<string>();
    for (const p of [song, loop]) for (const id of COMPOSER_IDS) for (const st of COMPOSERS[id].styles) for (const seed of [1, 2]) {
      const ctx = heard(p, id);
      if (hashPart(composePart(ctx, settings(id, st.id, seed, 4))) !== hashPart(composePart(ctx, settings(id, st.id, seed, 3)))) changed.add(`${id}/${st.id}${p === loop ? ' in a loop' : ''}`);
    }
    expect([...changed].filter((x) => !/^(counter\/(answer|response)|fills\/)/.test(x))).toEqual([]);
    expect([...changed].filter((x) => x.startsWith('fills/') && !x.endsWith('in a loop'))).toEqual([]);
    expect(changed.has('counter/answer')).toBe(true);
    expect(changed.has('fills/kit in a loop')).toBe(true);
  });

  it('every player of every style plays in its song and in its loop (an alap has no tabla)', () => {
    const silent: string[] = [];
    for (const pr of PROFILES) pr.forms.forEach((f, form) => {
      const p = projectFromProfile(pr, { seed: 2, form, raga: pr.scales?.[0] ?? 'mohanam' });
      for (const t of p.tracks) if (!t.regions.some((r) => (r.notes?.length ?? 0) + (r.hits?.length ?? 0))) silent.push(`${pr.id}/${f.id}: ${parsePlayer(t.player)?.composer}`);
    });
    expect(silent).toEqual(['hindustaniAlapJorJhala/alap: perc']);
  }, 60000);

  it('200 random songs: answers are in the raga and the range, one note at a time, and wait until the tune holds or thins out', () => {
    const withAnswers = PROFILES.filter((p) => p.players.counter?.style === 'answer');
    expect(withAnswers.length).toBeGreaterThan(30);
    let lines = 0, answered = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const pr = withAnswers[seed % withAnswers.length];
      const p = projectFromProfile(pr, { seed, raga: pr.scales?.[0] ?? ['mohanam', 'kalyani', 'shivaranjani', 'kapi'][seed % 4], form: seed % 5 ? 0 : pr.forms.length - 1 });
      const ctx = heard(p, 'counter'), raga = getRaga(p.ragaId).notes, notes = partIn(p, 'counter').notes;
      const tune = [...(ctx.melodyGuide ?? [])].sort((a, b) => a.t - b.t);
      notes.forEach((n, i) => {
        expect(raga, `${pr.id} ${seed}`).toContain(((n.p % 12) + 12) % 12);
        const sec = ctx.sections.find((s) => n.t >= s.start - 1e-6 && n.t < s.end)!;
        expect(n.p).toBeGreaterThanOrEqual(sec.register.counter.lo);
        expect(n.p).toBeLessThanOrEqual(sec.register.counter.hi);
        if (i) expect(n.t).toBeGreaterThanOrEqual(notes[i - 1].t + notes[i - 1].d - 1e-6);
        // it never starts together with a note that the tune then holds
        const held = tune.find((x) => x.d >= 2 && Math.abs(x.t - n.t) < 0.99 && n.t >= x.t - 1e-6);
        expect(held, `${pr.id} seed ${seed} at ${n.t}`).toBeUndefined();
      });
      const L = ctx.tala.beats * Math.ceil(7 / ctx.tala.beats);
      for (const s of ctx.sections) for (let t = s.start; t + 2 * L <= s.end + 1e-6; t += 2 * L) if (!s.players || s.players.includes('counter')) { lines++; if (notes.some((n) => n.t >= t && n.t < t + 2 * L)) answered++; }
    }
    expect(answered / lines).toBeGreaterThan(0.9);
  }, 60000);

  it('an old project keeps its version: writing its parts again gives the same notes', () => {
    const p = projectFromProfile(PROFILE_BY_ID.tMelody, { seed: 4, version: 3 });
    const counter = p.tracks.find((t) => parsePlayer(t.player)?.composer === 'counter')!;
    expect(counter.regions).toEqual([]); // the hole version 4 fills
    const back = migrateProject(JSON.parse(JSON.stringify(projectForFile(p))));
    for (const t of back.tracks) {
      const s = playerOf(back, t);
      if (!s) continue;
      expect(s.version).toBe(3);
      expect(hashPart(composePart(contextFor(back, t.id), s))).toBe(hashPart(partOf(back, t, s)));
    }
  });

  // Version 4 is frozen from Phase 17 on (CLAUDE.md §2.3): an improvement becomes version 5
  it('fingerprints the answers and the loop fills in whole songs (2 seeds each)', () => {
    const out: Record<string, string> = {};
    for (const id of ['c26Melody', 'folkOrchestral80s', 'hindiGhazalLight', 'layeredFusion', 'malayalamMelody', 'tKuthu', 'tMelody', 'tSoup']) for (const seed of [1, 2]) {
      const p = projectFromProfile(PROFILE_BY_ID[id], { seed });
      out[`${id} counter/${seed}`] = hashPart(partIn(p, 'counter'));
    }
    for (const id of ['edm', 'dappankuthu', 'heroOrchestral', 'lofi']) for (const seed of [1, 2]) {
      const p = projectFromProfile(PROFILE_BY_ID[id], { seed, form: PROFILE_BY_ID[id].forms.length - 1 });
      out[`${id} loop fills/${seed}`] = hashPart(partIn(p, 'fills'));
    }
    expect(out).toMatchInlineSnapshot(`
      {
        "c26Melody counter/1": "0a16d9f480fed3",
        "c26Melody counter/2": "0c5d7113d19dd9",
        "dappankuthu loop fills/1": "102a0f7c4ac7d1",
        "dappankuthu loop fills/2": "0312cafcff2803",
        "edm loop fills/1": "02aaa4c08a7567",
        "edm loop fills/2": "0698b6c667b35c",
        "folkOrchestral80s counter/1": "17ef93377ad9e9",
        "folkOrchestral80s counter/2": "1f7dc57faf1fbe",
        "heroOrchestral loop fills/1": "0607402de21f84",
        "heroOrchestral loop fills/2": "1884078a65c4ff",
        "hindiGhazalLight counter/1": "0412458237e401",
        "hindiGhazalLight counter/2": "1dee6c15e391bf",
        "layeredFusion counter/1": "1303b6f5c72ad3",
        "layeredFusion counter/2": "1fe9433e733fc1",
        "lofi loop fills/1": "1c56fc4a930ce9",
        "lofi loop fills/2": "1cea358bb4d4a1",
        "malayalamMelody counter/1": "1ba32aa9ccd12a",
        "malayalamMelody counter/2": "1a38b878747474",
        "tKuthu counter/1": "0ce8dce4febb04",
        "tKuthu counter/2": "0313a926e2366b",
        "tMelody counter/1": "175c9871524390",
        "tMelody counter/2": "0dc2bdc54a823b",
        "tSoup counter/1": "1c75c91dfd02c2",
        "tSoup counter/2": "17b8b9f8428188",
      }
    `);
  });
});
