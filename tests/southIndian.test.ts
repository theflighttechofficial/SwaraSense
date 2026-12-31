// Phase 7b: the South Indian film style set (FEATURES.md F7.2; PROMPTS.md 7b). The new profiles, the composer
// styles they need (6/8 kuthu, panchari melam, kriti, melisma, call and response, theme motif) and per-section
// arrangement (which players play, rests before drops, tempo builds).
import { describe, expect, it } from 'vitest';
import { arrangePart, quietSpans } from '../src/compose/arrange';
import { COMPOSERS } from '../src/compose/composers';
import { exchangeBlock } from '../src/compose/composers/melody';
import { MURI, PANCHARI, pancharistages } from '../src/compose/composers/perc';
import { beatInfo, contextFromProject, parseContext, validateContext, type MusicalContext } from '../src/compose/context';
import { composePart } from '../src/compose/levels';
import { COMPOSER_VERSION, type ComposerId, type PlayerSettings, type TrackPart } from '../src/compose/part';
import { contextFromProfile, playersFor, PROFILE_BY_ID, PROFILES, validateProfile } from '../src/compose/styles';
import { buildProjectFromProfile, projectFromProfile } from '../src/studio/fromProfile';
import { getPreset } from '../src/studio/instruments/presets';
import { migrateProject, projectForFile, schemaFor, type Project } from '../src/studio/model';
import { contextFor, partOf } from '../src/studio/players';
import { getRaga } from '../src/theory/ragas';
import { check } from './util/check';

const EPS = 1e-6;
const NEW = ['folkOrchestral80s', 'layeredFusion', 'massHookAnthem', 'teluguMassDance', 'dappankuthu', 'keralaMelam',
  'malayalamMelody', 'malayalamRap', 'devotionalBhajan', 'carnaticKriti', 'heroOrchestral'];
const RAGAS = ['kalyani', 'mohanam', 'shankarabharanam', 'kharaharapriya', 'hamsadhwani', 'hindolam', 'todi', 'mayamalavagowla', 'abhogi', 'madhyamavati'];
const KNOWN_HITS = new Set(['kick', 'snare', 'clap', 'hat', 'ohat', 'sub808', 'shaker', 'parai', 'thavil_bass', 'thavil_stick', 'boom', 'taiko',
  'tom_hi', 'tom', 'rim', 'snap', 'crackle', 'crash', 'riser', 'impact', 'tha', 'ka', 'dhi', 'nam', 'thom', 'dhin', 'na', 'ke', 'dhinT', 'tin', 'ge', 'dha',
  'urumi', 'chenda', 'chenda_low', 'ilathalam', 'ilathalam_closed']);

const player = (composer: ComposerId, style: string, seed = 1, over: Partial<PlayerSettings> = {}): PlayerSettings =>
  ({ composer, style, complexity: 0.6, intensity: 0.7, follow: true, seed, version: COMPOSER_VERSION, level: 'musical', ...over });

describe('South Indian film profiles', () => {
  it('ships all eleven, valid, with Studio presets and no person names', () => {
    for (const id of NEW) {
      const p = PROFILE_BY_ID[id];
      expect(p, id).toBeDefined();
      expect(validateProfile(p), id).toEqual([]);
      expect(p.group).toBe('South Indian film');
      expect(p.legacy, id).toBeUndefined();
      for (const s of Object.values(p.players)) expect(getPreset(s!.instrument), `${id} ${s!.instrument}`).toBeDefined();
    }
    expect(PROFILES.filter((p) => p.group === 'South Indian film').map((p) => p.id)).toEqual(NEW);
    // the existing "Hero BGM theme" keeps its name; the new one is told apart
    expect(new Set(PROFILES.map((p) => p.name)).size).toBe(PROFILES.length);
  });

  // 20 seeds x 11 profiles x every player: raga notes, inside the range, inside the song, one note at a time on
  // monophonic players, known strokes, quiet where the form says so.
  it('property: every player of every profile, 20 seeds each', () => {
    for (const id of NEW) {
      const prof = PROFILE_BY_ID[id];
      for (let seed = 1; seed <= 20; seed++) {
        const ctx = contextFromProfile(prof, { seed, raga: RAGAS[seed % RAGAS.length], form: seed % 2 === 0 ? 1 : 0 });
        expect(validateContext(ctx), id).toEqual([]);
        const raga = getRaga(ctx.raga).notes;
        let wrote = 0;
        for (const s of playersFor(prof, seed, seed % 5 === 0 ? 'expert' : 'musical')) {
          const info = COMPOSERS[s.composer];
          const part = composePart(ctx, s);
          const tag = `${id} seed ${seed} ${s.composer}/${s.style}`;
          const lo = info.range?.lo ?? Math.min(...ctx.sections.map((x) => (s.composer === 'counter' ? x.register.counter.lo : x.register.lead.lo)));
          const hi = info.range?.hi ?? Math.max(...ctx.sections.map((x) => (s.composer === 'counter' ? x.register.counter.hi : x.register.lead.hi)));
          for (const n of part.notes) {
            check(raga.includes(((n.p % 12) + 12) % 12), () => `${tag}: pitch ${n.p} is outside the raga`);
            check(n.p >= lo && n.p <= hi, () => `${tag}: ${n.p} outside ${lo}..${hi}`);
            check(n.t >= 0 && n.d > 0 && n.t + n.d <= ctx.length + EPS, () => `${tag}: time ${n.t}+${n.d}`);
          }
          if (info.mono) {
            const ns = [...part.notes].sort((a, b) => a.t - b.t);
            for (let k = 1; k < ns.length; k++) check(ns[k - 1].t + ns[k - 1].d <= ns[k].t + EPS, () => `${tag}: overlap at ${ns[k].t}`);
          }
          for (const h of part.hits) {
            check(KNOWN_HITS.has(h.s), () => `${tag}: stroke ${h.s}`);
            check(h.t >= 0 && h.t < ctx.length && h.v > 0 && h.v <= 1, () => `${tag}: hit at ${h.t}`);
          }
          for (const q of quietSpans(ctx, s.composer)) {
            expect(part.notes.some((n) => n.t >= q.from - EPS && n.t < q.to - EPS), `${tag}: note in quiet ${q.from}`).toBe(false);
            expect(part.hits.some((h) => h.t >= q.from - EPS && h.t < q.to - EPS), `${tag}: hit in quiet ${q.from}`).toBe(false);
          }
          wrote += part.notes.length + part.hits.length;
        }
        expect(wrote, `${id} seed ${seed}`).toBeGreaterThan(0);
      }
    }
  });

  it('sections follow the form: drum-led intros, rests before drops, tempo builds', () => {
    const mass = contextFromProfile(PROFILE_BY_ID.massHookAnthem);
    expect(mass.sections[0].players).toEqual(['drums', 'perc', 'fills', 'bass']);
    const builds = mass.sections.filter((s) => s.rest);
    expect(builds.length).toBe(2);
    for (const b of builds) expect(mass.sections[mass.sections.indexOf(b) + 1].kind).toBe('drop');
    const melody = composePart(mass, playersFor(PROFILE_BY_ID.massHookAnthem, 1).find((s) => s.composer === 'melody')!);
    expect(melody.notes.some((n) => n.t < mass.sections[0].end)).toBe(false);
    const drums = composePart(mass, playersFor(PROFILE_BY_ID.massHookAnthem, 1).find((s) => s.composer === 'drums')!);
    for (const b of builds) expect(drums.hits.some((h) => h.t >= b.end - b.rest! - EPS && h.t < b.end - EPS)).toBe(false);
    expect(drums.hits.some((h) => h.t < mass.sections[0].end)).toBe(true);

    // devotional: an accelerando to the close (two ramps up, one after the other)
    const dev = contextFromProfile(PROFILE_BY_ID.devotionalBhajan);
    const bpm = PROFILE_BY_ID.devotionalBhajan.tempo.default;
    expect(dev.tempo.map.map((m) => m.bpm)).toEqual([bpm, bpm * 1.25, bpm * 1.5]);
    expect(dev.tempo.map.filter((m) => m.ramp).length).toBe(2);
    for (let i = 1; i < dev.tempo.map.length; i++) expect(dev.tempo.map[i].beat).toBeGreaterThan(dev.tempo.map[i - 1].beat);
    // the folk-orchestral song builds into its charanams
    const folk = contextFromProfile(PROFILE_BY_ID.folkOrchestral80s);
    const ch = folk.sections.filter((s) => s.kind === 'charanam');
    expect(folk.tempo.map.filter((m) => m.ramp).map((m) => m.beat)).toEqual(ch.map((s) => s.end));
    // profiles without tempo or arrangement fields give the same context as before
    expect(contextFromProfile(PROFILE_BY_ID.film80s).tempo.map).toEqual([]);
    expect(contextFromProfile(PROFILE_BY_ID.film80s).sections.some((s) => s.players || s.rest)).toBe(false);
  });
});

describe('context and profile fields for arrangement', () => {
  it('validate and parse section players and rest', () => {
    const ctx = contextFromProfile(PROFILE_BY_ID.massHookAnthem);
    expect(validateContext(ctx)).toEqual([]);
    expect(parseContext(JSON.parse(JSON.stringify(ctx)))).toEqual(ctx);
    const bad = (patch: (c: MusicalContext) => void) => {
      const c = structuredClone(ctx);
      patch(c);
      return validateContext(c).join(' | ');
    };
    expect(bad((c) => { (c.sections[0] as { players: unknown }).players = 'drums'; })).not.toBe('');
    expect(bad((c) => { c.sections[2].rest = -1; })).not.toBe('');
    expect(bad((c) => { c.sections[2].rest = 1000; })).not.toBe('');
  });

  it('the profile validator checks players, rest and tempo', () => {
    const bad = (patch: (s: Record<string, unknown>) => void) => {
      const p = structuredClone(PROFILE_BY_ID.massHookAnthem) as unknown as { forms: { sections: Record<string, unknown>[] }[] };
      patch(p.forms[0].sections[0]);
      return validateProfile(p).join(' | ');
    };
    expect(bad((s) => { s.players = ['tuba']; })).toMatch(/players must list players/);
    expect(bad((s) => { s.players = []; })).toMatch(/players must list players/);
    expect(bad((s) => { s.rest = 0; })).toMatch(/rest must be/);
    expect(bad((s) => { s.tempo = 3; })).toMatch(/tempo must be 0.5-2/);
    expect(bad((s) => { s.tempo = 1.2; s.rest = 2; })).toBe('');
  });

  it('arrangePart silences players outside their sections and trims notes that ring into a quiet span', () => {
    const ctx = contextFromProfile(PROFILE_BY_ID.massHookAnthem);
    const intro = ctx.sections[0];
    expect(quietSpans(ctx, 'drums').some((q) => q.from <= intro.start && q.to > intro.start)).toBe(false);
    expect(quietSpans(ctx, 'melody')[0]).toEqual({ from: 0, to: intro.end });
    const part: TrackPart = { composer: 'melody', style: 'film', notes: [{ t: 1, d: 1, p: 0, v: 0.5 }, { t: intro.end - 0.5, d: 0.25, p: 2, v: 0.5 }, { t: intro.end, d: 1, p: 4, v: 0.5 }], hits: [], fills: [] };
    expect(arrangePart(part, ctx).notes.map((n) => n.p)).toEqual([4]);
    const build = ctx.sections[2];
    const long: TrackPart = { ...part, notes: [{ t: build.end - 4, d: 4, p: 0, v: 0.5 }] };
    expect(arrangePart(long, ctx).notes[0].d).toBeCloseTo(4 - build.rest!, 9);
    // nothing to arrange: the very same part comes back
    const plain = contextFromProfile(PROFILE_BY_ID.film80s);
    expect(arrangePart(part, plain)).toBe(part);
  });
});

describe('6/8 dappankuthu', () => {
  it('every stroke is on the tisra grid of the tala (no humanising at Simple; within the groove jitter otherwise)', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const ctx = contextFromProfile(PROFILE_BY_ID.dappankuthu, { seed });
      expect(ctx.tala.nadai).toBe(3);
      for (const level of ['simple', 'musical'] as const) {
        const part = composePart(ctx, player('perc', 'kuthu68', seed, { level }));
        expect(part.hits.length).toBeGreaterThan(0);
        for (const h of part.hits) {
          if (level === 'simple') expect(beatInfo(ctx, h.t).onPulse, `seed ${seed} ${h.s} at ${h.t}`).toBe(true);
          else expect(Math.abs(h.t * 3 - Math.round(h.t * 3)) / 3, `seed ${seed} ${h.s} at ${h.t}`).toBeLessThan(0.04);
        }
        const strokes = new Set(part.hits.map((h) => h.s));
        for (const s of ['thavil_bass', 'parai', 'thavil_stick', 'urumi']) expect(strokes.has(s), `seed ${seed} ${level}: ${s}`).toBe(true);
      }
    }
  });

  it('thavil bass marks every count, so the 6/8 pulse is always there', () => {
    const ctx = contextFromProfile(PROFILE_BY_ID.dappankuthu, { seed: 4 });
    const part = composePart(ctx, player('perc', 'kuthu68', 4, { level: 'simple' }));
    const fills = part.fills;
    for (const sec of ctx.sections) for (let b = sec.start; b < sec.end; b++) {
      if (fills.some((f) => b >= f.from - EPS && b < f.to - EPS)) continue;
      expect(part.hits.some((h) => Math.abs(h.t - b) < EPS && h.s === 'thavil_bass'), `count ${b}`).toBe(true);
    }
  });
});

describe('Kerala melam', () => {
  it('panchari stages are 96, 48, 24, 12 and 6 beats, then a 6-beat muri', () => {
    expect([...PANCHARI]).toEqual([96, 48, 24, 12, 6]);
    expect(MURI).toBe(6);
    const plan = pancharistages(0, 192);
    expect(plan.stages.map((s) => s.to - s.from)).toEqual([96, 48, 24, 12, 6]);
    expect(plan.muri).toEqual({ from: 186, to: 192 });
    for (let i = 1; i < plan.stages.length; i++) expect(plan.stages[i].from).toBe(plan.stages[i - 1].to);
    // scaled to another span, the halving holds
    const half = pancharistages(10, 106);
    expect(half.stages.map((s) => s.to - s.from)).toEqual([48, 24, 12, 6, 3]);
    expect(half.muri.to).toBe(106);
  });

  it('the melam doubles its stroke rate stage by stage and closes with a muri on the grid', () => {
    const ctx = contextFromProfile(PROFILE_BY_ID.keralaMelam, { seed: 2 });
    const sec = ctx.sections.find((s) => s.name === 'Panchari')!;
    expect(sec.end - sec.start).toBe(192);
    const part = composePart(ctx, player('perc', 'melam', 2, { level: 'simple' }));
    const plan = pancharistages(sec.start, sec.end);
    const rate = plan.stages.map((st) => part.hits.filter((h) => h.s === 'ilathalam' || h.s === 'ilathalam_closed').filter((h) => h.t >= st.from - EPS && h.t < st.to - EPS).length / (st.to - st.from));
    for (let i = 1; i < rate.length; i++) expect(rate[i] / rate[i - 1]).toBeCloseTo(2, 6);
    for (const h of part.hits) expect(beatInfo(ctx, h.t).onPulse, `${h.s} at ${h.t}`).toBe(true);
    const muri = part.hits.filter((h) => h.t >= plan.muri.from - EPS && h.t < plan.muri.to - EPS);
    expect(muri.length).toBeGreaterThanOrEqual(9);
    expect(part.fills).toContainEqual({ from: plan.muri.from, to: plan.muri.to });
    // the short form (96 beats) still keeps every stroke on the grid
    const short = contextFromProfile(PROFILE_BY_ID.keralaMelam, { seed: 2, form: 1 });
    for (const h of composePart(short, player('perc', 'melam', 2)).hits) expect(beatInfo(short, h.t).onPulse).toBe(true);
  });
});

describe('Carnatic kriti', () => {
  it('runs pallavi, anupallavi, charanam in order and ends on a sama holding Sa', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const ctx = contextFromProfile(PROFILE_BY_ID.carnaticKriti, { seed, raga: RAGAS[seed % RAGAS.length] });
      const kinds = ctx.sections.map((s) => s.kind);
      const order = ['pallavi', 'anupallavi', 'charanam'].map((k) => kinds.indexOf(k as never));
      expect(order.every((i) => i >= 0)).toBe(true);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      const last = ctx.sections[ctx.sections.length - 1];
      expect(last.kind).toBe('tihai');
      expect(beatInfo(ctx, last.start).isSama).toBe(true);
      const part = composePart(ctx, player('melody', 'kriti', seed));
      const end = part.notes[part.notes.length - 1];
      expect(end.t).toBe(last.start);
      expect(((end.p % 12) + 12) % 12).toBe(0);
      expect(end.t + end.d).toBeCloseTo(ctx.length, 6);
    }
  });

  it('the kalpanaswaram ends in a tihai: one phrase three times, its landing on the next sama', () => {
    const ctx = contextFromProfile(PROFILE_BY_ID.carnaticKriti, { seed: 3 });
    const kal = ctx.sections.find((s) => s.kind === 'kalpanaswaram')!;
    const part = composePart(ctx, player('melody', 'kriti', 3));
    const tail = part.notes.filter((n) => n.t >= kal.end - ctx.tala.beats - EPS && n.t < kal.end - EPS && !n.g);
    expect(tail.length).toBeGreaterThanOrEqual(5);
    // equal gaps: the last two phrase starts are as far apart as the first two
    const gaps = tail.slice(1).map((n, i) => +(n.t - tail[i].t).toFixed(6));
    const big = Math.max(...gaps);
    const starts = [tail[0].t, ...tail.slice(1).filter((n, i) => gaps[i] === big).map((n) => n.t)];
    expect(starts.length).toBe(3);
    expect(starts[1] - starts[0]).toBeCloseTo(starts[2] - starts[1], 6);
    const phrase = (t0: number) => tail.filter((n) => n.t >= t0 - EPS && n.t < t0 + (starts[1] - starts[0]) - EPS).map((n) => n.p);
    expect(phrase(starts[1])).toEqual(phrase(starts[0]));
    // the third phrase lands on the next section's sama: Sa there
    const landing = part.notes.find((n) => Math.abs(n.t - kal.end) < EPS)!;
    expect(beatInfo(ctx, kal.end).isSama).toBe(true);
    expect(((landing.p % 12) + 12) % 12).toBe(0);
  });

  it('sangatis: each repeat of a line adds an ornament', () => {
    const ctx = contextFromProfile(PROFILE_BY_ID.carnaticKriti, { seed: 5 });
    const pal = ctx.sections.find((s) => s.kind === 'pallavi')!;
    const part = composePart(ctx, player('melody', 'kriti', 5, { level: 'simple' }));
    const L = (pal.end - pal.start) / PROFILE_BY_ID.carnaticKriti.forms[0].sections[1].lines;
    const counts = [0, 1, 2].map((i) => part.notes.filter((n) => n.t >= pal.start + i * L - EPS && n.t < pal.start + (i + 1) * L - EPS).length);
    expect(counts[1]).toBeGreaterThan(counts[0]);
    expect(counts[2]).toBeGreaterThan(counts[1]);
  });
});

describe('call and response, melisma, theme motif', () => {
  it('in interludes the melody calls in the first half of each block and the counter answers in the second', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const ctx = contextFromProfile(PROFILE_BY_ID.folkOrchestral80s, { seed });
      const B = exchangeBlock(ctx);
      const mel = composePart(ctx, player('melody', 'call', seed));
      const ctr = composePart(ctx, player('counter', 'response', seed));
      let answers = 0;
      for (const sec of ctx.sections.filter((s) => s.kind === 'interlude')) {
        const pos = (t: number) => (t - sec.start) % B;
        for (const n of mel.notes.filter((x) => x.t >= sec.start && x.t < sec.end)) {
          expect(pos(n.t) < B / 2 - EPS, `seed ${seed} call at ${n.t}`).toBe(true);
          expect(pos(n.t) + n.d <= B / 2 + EPS, `seed ${seed} call rings at ${n.t}`).toBe(true);
        }
        for (const n of ctr.notes.filter((x) => x.t >= sec.start && x.t < sec.end)) {
          expect(pos(n.t) >= B / 2 - EPS, `seed ${seed} answer at ${n.t}`).toBe(true);
          answers++;
        }
      }
      expect(answers, `seed ${seed}`).toBeGreaterThan(0);
    }
  });

  it('melisma holds long notes joined by quick runs', () => {
    const ctx = contextFromProfile(PROFILE_BY_ID.layeredFusion, { seed: 7 });
    const part = composePart(ctx, player('melody', 'melisma', 7));
    const long = part.notes.filter((n) => n.d >= 1.4).length;
    const quick = part.notes.filter((n) => n.d <= 0.3).length;
    expect(long).toBeGreaterThan(10);
    expect(quick).toBeGreaterThan(2 * long);
  });

  it('the hero motif is 3-5 notes, high, restated and lifted, home on Sa at the end of each section', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const ctx = contextFromProfile(PROFILE_BY_ID.heroOrchestral, { seed });
      const s = { ...playersFor(PROFILE_BY_ID.heroOrchestral, seed).find((x) => x.composer === 'hook')! };
      const part = composePart(ctx, s);
      const secs = ctx.sections.filter((x) => x.kind === 'pallavi' || x.kind === 'drop');
      const first = part.notes.filter((n) => n.t >= secs[0].start && n.t < secs[0].start + 8);
      expect(first.length).toBeGreaterThanOrEqual(3);
      expect(first.length).toBeLessThanOrEqual(5);
      const mid = (secs[0].register.lead.lo + secs[0].register.lead.hi) / 2;
      for (const n of part.notes) expect(n.p).toBeGreaterThanOrEqual(Math.round(mid) - 1);
      for (const sec of secs) {
        const ns = part.notes.filter((n) => n.t >= sec.start && n.t < sec.end);
        if (!ns.length) continue;
        expect(((ns[ns.length - 1].p % 12) + 12) % 12, `seed ${seed} ${sec.name}`).toBe(0);
      }
    }
  });
});

describe('Studio project from a profile', () => {
  const strip = (p: Project) => p.tracks.map((t) => ({ name: t.name, kind: t.kind, patch: t.patch?.id, regions: t.regions.map((r) => ({ start: r.start, length: r.length, notes: r.notes, hits: r.hits })) }));

  it('builds one track per player (plus a drone), with presets, stored context and the players\' notes', () => {
    for (const id of NEW) {
      const prof = PROFILE_BY_ID[id];
      const p = projectFromProfile(prof, { seed: 9, raga: 'mohanam', sa: 62 });
      const players = playersFor(prof, 9);
      expect(p.tracks.length, id).toBe(players.length + (prof.mix.drone ? 1 : 0));
      expect(schemaFor(p)).toBe(2);
      const ctx = contextFromProject(p);
      expect(ctx.sections.map((s) => [s.kind, s.start, s.end, s.players, s.rest]), id).toEqual(contextFromProfile(prof, { seed: 9, raga: 'mohanam', sa: 62 }).sections.map((s) => [s.kind, s.start, s.end, s.players, s.rest]));
      expect(p.markers.length).toBe(ctx.sections.length);
      players.forEach((s, i) => {
        const t = p.tracks[i];
        expect(t.patch?.id, `${id} ${s.composer}`).toBe(prof.players[s.composer]!.instrument);
        expect(t.kind).toBe(COMPOSERS[s.composer].kind === 'hits' ? 'drums' : 'instrument');
        const stored = partOf(p, t, s);
        const fresh = composePart(contextFor(p, t.id), s);
        expect(stored.notes.length + stored.hits.length, `${id} ${s.composer}`).toBe(fresh.notes.length + fresh.hits.length);
      });
      if (prof.mix.drone) expect(p.tracks[p.tracks.length - 1].role).toBe('drone');
      // the same profile, options and seed give the same project (apart from ids and times)
      expect(strip(projectFromProfile(prof, { seed: 9, raga: 'mohanam', sa: 62 }))).toEqual(strip(p));
    }
  });

  it('survives a save and reload: players, tempo map and context', () => {
    const p = projectFromProfile(PROFILE_BY_ID.devotionalBhajan, { seed: 4 });
    expect(p.tempoMap?.length).toBe(3);
    const q = migrateProject(JSON.parse(JSON.stringify(projectForFile(p))));
    expect(q.tempoMap).toEqual(p.tempoMap);
    expect(q.tracks.map((t) => t.player)).toEqual(p.tracks.map((t) => t.player));
    expect(parseContext(q.compose?.context)).toEqual(parseContext(p.compose?.context));
    expect(strip(q)).toEqual(strip(JSON.parse(JSON.stringify(p)) as Project)); // (JSON writes -0 as 0)
  });
});

describe('building in steps', () => {
  it('the step-by-step build (for the UI) gives the same project', async () => {
    const strip = (p: Project) => p.tracks.map((t) => t.regions.map((r) => [r.start, r.length, r.notes, r.hits]));
    for (const id of ['folkOrchestral80s', 'carnaticKriti']) {
      const a = projectFromProfile(PROFILE_BY_ID[id], { seed: 6 });
      const b = await buildProjectFromProfile(PROFILE_BY_ID[id], { seed: 6 });
      expect(strip(b)).toEqual(strip(a));
    }
  });
});
