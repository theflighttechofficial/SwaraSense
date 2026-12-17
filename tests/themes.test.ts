// Phase 7c: the theme engine (FEATURES.md F7.6), idea batches in a Studio project (F7.5) and the production wizard's
// data (F7.4). Every variation keeps the theme's contour except inversion, which mirrors it.
import { describe, expect, it } from 'vitest';
import { ideaBatch, runBatches } from '../src/compose/batch';
import { composePart, partDistance } from '../src/compose/levels';
import {
  augment, contour, degreeOf, diminish, forMood, inRaga, invert, MOOD_SCORING, pitchOfDegree, relatedRagas, sceneNotes,
  scenesFromMarkers, spanOf, THEME_MOODS, themeFromNotes, validateTheme, vary, type Theme,
} from '../src/compose/themes';
import { PROFILES } from '../src/compose/styles';
import { Rng } from '../src/generate/rng';
import { WIZARD_LANGUAGES, WIZARD_SCENES, WIZARD_MOODS, sceneProfiles } from '../src/theory/feel';
import { getRaga, RAGAS } from '../src/theory/ragas';
import { projectFromProfile } from '../src/studio/fromProfile';
import { applyIdeas, batchRequests, GROOVE_MIN_DISTANCE, ideaExcerpt, ideaSlots, mergeIdeas } from '../src/studio/ideas';
import { ngrams, overlap } from '../src/compose/eval/util';
import { MIX_STYLES, roleOf } from '../src/studio/mixpresets';
import { contextFor, partOf, playerOf } from '../src/studio/players';
import { mixStyleFor } from '../src/studio/quickmix';

const pc = (p: number) => ((p % 12) + 12) % 12;
const RAGA_IDS = ['kalyani', 'mohanam', 'shankarabharanam', 'kharaharapriya', 'hamsadhwani', 'hindolam', 'todi', 'mayamalavagowla', 'abhogi', 'madhyamavati', 'shivaranjani', 'charukesi'];

/** A random theme: 3-8 raga notes, steps of up to 3 raga notes, lengths of 1/4 to 2 beats. */
function randomTheme(seed: number): Theme {
  const r = new Rng(seed);
  const raga = RAGA_IDS[seed % RAGA_IDS.length];
  const notes = getRaga(raga).notes;
  const n = 3 + Math.floor(r.next() * 6);
  let deg = degreeOf(0, notes) + Math.floor(r.next() * notes.length);
  let t = 0;
  return {
    raga,
    notes: Array.from({ length: n }, (_, i) => {
      if (i) deg += Math.floor(r.next() * 7) - 3;
      const d = [0.25, 0.5, 1, 1.5, 2][Math.floor(r.next() * 5)];
      const note = { t, d, p: pitchOfDegree(deg, notes), v: 0.5 + 0.4 * r.next() };
      t += d;
      return note;
    }),
  };
}
const inRagaNotes = (t: Theme) => t.notes.every((n) => getRaga(t.raga).notes.includes(pc(n.p)));

describe('theme engine: transforms', () => {
  it('degrees count raga notes across octaves and come back to the same pitch', () => {
    for (const id of RAGA_IDS) {
      const notes = getRaga(id).notes;
      for (let p = -24; p <= 24; p++) if (notes.includes(pc(p))) expect(pitchOfDegree(degreeOf(p, notes), notes)).toBe(p);
      expect(degreeOf(12, notes) - degreeOf(0, notes)).toBe(notes.length);
    }
  });

  it('property (300 random themes): every transform keeps the contour; inversion mirrors it; notes stay in the raga', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const t = randomTheme(seed);
      expect(validateTheme(t), `seed ${seed}`).toEqual([]);
      const c = contour(t.notes);
      const a = augment(t), d = diminish(t), inv = invert(t);
      expect(contour(a.notes)).toEqual(c);
      expect(contour(d.notes)).toEqual(c);
      expect(a.notes.map((n) => n.p)).toEqual(t.notes.map((n) => n.p));
      expect(spanOf(a.notes)).toBeCloseTo(2 * spanOf(t.notes), 9);
      expect(spanOf(d.notes)).toBeCloseTo(spanOf(t.notes) / 2, 9);
      expect(contour(inv.notes), `seed ${seed} inversion`).toEqual(c.map((x) => -x || 0));
      expect(inv.notes[0].p).toBe(t.notes[0].p);
      expect(inRagaNotes(inv)).toBe(true);
      // inverting twice gives the theme back
      expect(invert(inv).notes.map((n) => n.p)).toEqual(t.notes.map((n) => n.p));
      const target = RAGA_IDS[(seed * 7 + 3) % RAGA_IDS.length];
      const moved = inRaga(t, target);
      expect(contour(moved.notes), `seed ${seed} ${t.raga} -> ${target}`).toEqual(c);
      expect(moved.raga).toBe(target);
      expect(inRagaNotes(moved), `seed ${seed} in ${target}`).toBe(true);
      for (const m of THEME_MOODS) {
        const f = forMood(t, m);
        expect(contour(f.notes), `seed ${seed} ${m}`).toEqual(c);
        expect(f.notes.every((n, i) => n.p === t.notes[i].p + 12 * MOOD_SCORING[m].octave && n.v <= 1 && n.d > 0)).toBe(true);
        // one note at a time
        for (let i = 1; i < f.notes.length; i++) expect(f.notes[i - 1].t + f.notes[i - 1].d).toBeLessThanOrEqual(f.notes[i].t + 1e-9);
      }
      // combinations: a mood on top of another variation keeps that variation's contour
      expect(contour(vary(t, { kind: 'invert', mood: 'sad' }).notes)).toEqual(contour(inv.notes));
      expect(contour(vary(t, { kind: 'raga', raga: target, mood: 'heroic' }).notes)).toEqual(c);
      expect(vary(t, { kind: 'theme' })).toEqual(t);
    }
  });

  it('moods: heroic and triumphant go up an octave and louder, sad down and slower, tense shorter and quicker', () => {
    const t = randomTheme(5);
    const span = spanOf(t.notes);
    expect(spanOf(forMood(t, 'sad').notes)).toBeGreaterThan(span * 1.5);
    expect(forMood(t, 'tense').notes[1].t).toBeCloseTo(t.notes[1].t / 1.5, 9);
    expect(forMood(t, 'tense').notes[0].d).toBeLessThan(t.notes[1].t - t.notes[0].t);
    expect(forMood(t, 'heroic').notes[0].p).toBe(t.notes[0].p + 12);
    expect(Math.min(...forMood(t, 'triumphant').notes.map((n, i) => n.v - t.notes[i].v))).toBeGreaterThanOrEqual(0);
  });

  it('related ragas: graha bhedam rotations are the same notes from another Sa; similar ragas share all but one note', () => {
    const rel = relatedRagas('mohanam', 12);
    const gb = rel.filter((r) => r.kind === 'graha-bhedam');
    expect(gb.map((r) => r.raga.id)).toEqual(expect.arrayContaining(['madhyamavati', 'hindolam']));
    const mohanam = getRaga('mohanam').notes;
    for (const r of gb) expect([...r.raga.notes].sort((a, b) => a - b)).toEqual(mohanam.map((n) => pc(n - r.shift!)).sort((a, b) => a - b));
    for (const id of ['kalyani', 'shankarabharanam', 'kharaharapriya']) {
      const base = getRaga(id);
      for (const r of relatedRagas(id).filter((x) => x.kind === 'similar')) {
        expect(r.raga.notes.length).toBe(base.notes.length);
        expect(r.raga.id).not.toBe(id);
      }
    }
    expect(new Set(rel.map((r) => r.raga.id)).size).toBe(rel.length);
  });

  it('validates themes and takes one from a melody', () => {
    expect(validateTheme({ raga: 'mohanam', notes: [{ t: 0, d: 1, p: 0, v: 0.5 }, { t: 1, d: 1, p: 2, v: 0.5 }] })[0]).toMatch(/3 to 8 notes/);
    expect(validateTheme({ raga: 'mohanam', notes: [0, 5, 7].map((p, i) => ({ t: i, d: 1, p, v: 0.5 })) }).join()).toMatch(/Note 2 is not in Mohanam/);
    expect(validateTheme({ raga: 'mohanam', notes: [0, 2, 4].map((p, i) => ({ t: i * 0.5, d: 1, p, v: 0.5 })) }).join()).toMatch(/starts before/);
    const melody = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16].map((p, i) => ({ t: 4 + i, d: 0.9, p, v: 0.6 }));
    const th = themeFromNotes(melody, 'mohanam', 0, 5)!;
    expect(th.notes.map((n) => n.p)).toEqual([0, 2, 4, 7, 9]); // Ma and Ni are not in Mohanam
    expect(th.notes[0].t).toBe(0);
    expect(validateTheme(th)).toEqual([]);
    expect(themeFromNotes(melody.slice(0, 2), 'mohanam')).toBeNull();
  });
});

describe('theme engine: scenes from markers', () => {
  it('scenes cover the song in marker order; each scene states its variation and stays inside', () => {
    const markers = [{ t: 32, name: 'Chase' }, { t: 8, name: 'Hero enters' }, { t: 56, name: 'Victory' }];
    const scenes = scenesFromMarkers(markers, 72);
    expect(scenes.map((s) => [s.name, s.start, s.end])).toEqual([['Opening', 0, 8], ['Hero enters', 8, 32], ['Chase', 32, 56], ['Victory', 56, 72]]);
    const t = randomTheme(12);
    scenes[1].variation = { kind: 'augment', mood: 'heroic' };
    scenes[2].variation = { kind: 'diminish', mood: 'tense' };
    scenes[3].variation = { kind: 'theme', mood: 'triumphant' };
    const out = sceneNotes(t, scenes);
    out.forEach(({ scene, notes }) => {
      const s = scenes[scene];
      expect(notes.length, s.name).toBeGreaterThan(0);
      for (const n of notes) expect(n.t >= s.start && n.t + n.d <= s.end + 1e-9, `${s.name} ${n.t}`).toBe(true);
      const v = vary(t, s.variation).notes;
      // the first statement is the variation itself, from the scene's start
      const first = notes.slice(0, v.length);
      expect(first.map((n) => n.p)).toEqual(v.slice(0, first.length).map((n) => n.p));
      expect(contour(first)).toEqual(contour(v).slice(0, first.length - 1));
    });
    // no markers: one scene for the whole song
    expect(scenesFromMarkers([], 40).map((s) => [s.start, s.end])).toEqual([[0, 40]]);
  });
});

describe('idea batches in a Studio project', () => {
  const prof = PROFILES.find((p) => p.id === 'massHookAnthem')!;
  const p = projectFromProfile(prof, { seed: 3, raga: 'mohanam' });

  it('writes ideas for the tune and the groove and uses "tune from A, groove from B"', () => {
    const slots = ideaSlots(p);
    expect(slots.melody?.settings.composer).toBe('melody');
    expect(slots.groove?.settings.composer).toBe('drums');
    const reqs = batchRequests(p, 6);
    expect(reqs.map((r) => r.slot)).toEqual(['melody', 'groove']);
    const ideas = reqs.map((r) => mergeIdeas(r.jobs, runBatches(r.ctx, r.jobs), 6));
    expect(ideas[0].length).toBe(6);
    expect(ideas[1].length, 'groove ideas').toBeGreaterThanOrEqual(4);
    expect(runBatches(reqs[0].ctx, reqs[0].jobs)[0]).toEqual(ideaBatch(reqs[0].ctx, reqs[0].jobs[0].settings, { count: 6 }));
    // kept ideas differ: tunes share at most half of their 4-note figures; grooves differ in at least 10% of strokes
    for (let i = 0; i < ideas[0].length; i++) for (let j = 0; j < i; j++) expect(overlap(ngrams(ideas[0][i].part), ngrams(ideas[0][j].part))).toBeLessThanOrEqual(0.5);
    for (let i = 0; i < ideas[1].length; i++) for (let j = 0; j < i; j++) expect(partDistance(ideas[1][i].part, ideas[1][j].part)).toBeGreaterThanOrEqual(GROOVE_MIN_DISTANCE);
    const A = ideas[0][2], B = ideas[1][1];
    const q = applyIdeas(p, { melody: A, groove: B }, true);
    const mt = q.tracks.find((t) => t.id === slots.melody!.track.id)!;
    const gt = q.tracks.find((t) => t.id === slots.groove!.track.id)!;
    expect(partOf(q, mt, playerOf(q, mt)!).notes.length).toBe(A.part.notes.length);
    expect(partOf(q, gt, playerOf(q, gt)!).hits.length).toBe(B.part.hits.length);
    // the stored players write the same ideas again
    for (const [t, idea] of [[mt, A], [gt, B]] as const) {
      const s = playerOf(q, t)!;
      expect(s.seed).toBe(idea.seed);
      const again = composePart(contextFor(q, t.id), s);
      expect(again.notes.length + again.hits.length).toBe(idea.part.notes.length + idea.part.hits.length);
    }
    // with "follow", the other players were rewritten against the new tune; without it, they are untouched
    const still = applyIdeas(p, { melody: A, groove: B }, false);
    const other = p.tracks.find((t) => playerOf(p, t)?.composer === 'counter')!;
    expect(still.tracks.find((t) => t.id === other.id)!.regions).toBe(other.regions);
    const ex = ideaExcerpt(p, A);
    expect(ex.notes!.length).toBeGreaterThan(0);
    expect(Math.max(...ex.notes!.map((n) => n.t))).toBeLessThan(16 * 100 / p.bpm);
  });

  it('player tracks mix by the role they play', () => {
    const roles = Object.fromEntries(p.tracks.map((t) => [playerOf(p, t)?.composer, roleOf(t)]));
    expect(roles).toMatchObject({ melody: 'lead', hook: 'counter', counter: 'counter', bass: 'bass', guitar: 'arp', strings: 'pad', drums: 'drums', perc: 'drums' });
  });
});

describe('production wizard data', () => {
  it('every situation suggests real styles for every language, and maps to a raga mood', () => {
    const ids = new Set(PROFILES.map((p) => p.id));
    for (const s of WIZARD_SCENES) {
      expect(WIZARD_MOODS.some((m) => m.id === s.mood), s.id).toBe(true);
      for (const l of WIZARD_LANGUAGES) {
        const list = sceneProfiles(s, l.id);
        expect(list.length, `${s.id} ${l.id}`).toBeGreaterThan(0);
        for (const id of list) expect(ids.has(id), `${s.id} ${l.id} ${id}`).toBe(true);
      }
    }
    expect(WIZARD_SCENES.map((s) => s.id)).toEqual(expect.arrayContaining(['hero', 'romance', 'sad', 'folk', 'devotional', 'bgm']));
  });

  it('each style gets a Quick mix style that suits it', () => {
    const by = (id: string) => mixStyleFor(PROFILES.find((p) => p.id === id)!).id;
    expect(by('massHookAnthem')).toBe('club');
    expect(by('dappankuthu')).toBe('club');
    expect(by('heroOrchestral')).toBe('cinematic');
    expect(by('malayalamMelody')).toBe('vocal');
    expect(by('lofi')).toBe('lofi');
    for (const p of PROFILES) expect(MIX_STYLES.map((m) => m.id)).toContain(mixStyleFor(p).id);
  });

  it('ragas in the theme tests exist', () => {
    for (const id of RAGA_IDS) expect(RAGAS.some((r) => r.id === id), id).toBe(true);
  });
});
