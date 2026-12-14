// Phase 6a: the shared MusicalContext (FEATURES.md F6.1).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  beatInfo, CONTEXT_VERSION, contextFromProject, contextFromSong, defaultSection, kindFromName, NADAIS, parseContext,
  sectionAt, SECTION_KINDS, talaInfo, validateContext, type MusicalContext,
} from '../src/compose/context';
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import { TALAS } from '../src/generate/rhythm';
import { STYLE_LIST } from '../src/generate/styles';
import { projectFromSong } from '../src/studio/fromSong';
import { blankProject, migrateProject, projectForFile, schemaFor, type Project } from '../src/studio/model';

const fixture = (name: string) => JSON.parse(readFileSync(`tests/fixtures/${name}`, 'utf8')) as unknown;
const RAGAS10 = ['kalyani', 'mohanam', 'mayamalavagowla', 'shankarabharanam', 'kharaharapriya', 'hamsadhwani', 'hindolam', 'todi', 'abheri', 'charukesi'];

function songCtx(seed: number) {
  const st = STYLE_LIST[seed % STYLE_LIST.length].id;
  const params = paramsForStyle(st, { ragaId: RAGAS10[seed % RAGAS10.length], seed, tonicPc: seed % 12 });
  const song = generateSong(params);
  return { song, params, ctx: contextFromSong(song, params) };
}

describe('contextFromSong', () => {
  it('keeps the raga, Sa, tala and sections of 20 version-2 songs', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { song, params, ctx } = songCtx(seed);
      expect(params.genVersion).toBe(2);
      expect(validateContext(ctx), `seed ${seed}`).toEqual([]);
      expect(ctx.raga).toBe(song.ragaId);
      expect(ctx.sa).toBe(song.tonicMidi);
      expect(ctx.tala.id).toBe(song.tala);
      expect(ctx.tala.beats).toBe(TALAS[song.tala].beats);
      expect(ctx.tempo.bpm).toBe(song.bpm);
      expect(ctx.length).toBe(song.lengthBeats);
      expect(ctx.seed).toBe(song.seed);
      expect(ctx.generatorVersion).toBe(2);
      // the same sections in the same order; only the last may run on to the song end (the final note rings)
      expect(ctx.sections.map((s) => [s.kind, s.name, s.start])).toEqual(song.sections.map((s) => [s.kind, s.name, s.start]));
      ctx.sections.forEach((s, i) => {
        const want = i === ctx.sections.length - 1 ? song.lengthBeats : song.sections[i].end;
        expect(s.end, `seed ${seed} section ${i}`).toBe(want);
      });
    }
  });

  it('marks generator version 1 for songs whose settings have no version', () => {
    const p = paramsForStyle('film80s', { ragaId: 'kalyani', seed: 5 });
    const { genVersion: _v, ...old } = p;
    void _v;
    expect(contextFromSong(generateSong({ ...p, genVersion: 1 }), old).generatorVersion).toBe(1);
  });

  it('gives sections energy, density and register plans that follow the section kind', () => {
    const { ctx } = songCtx(3);
    for (const s of ctx.sections) {
      expect(s.energy).toBeGreaterThanOrEqual(0);
      expect(s.energy).toBeLessThanOrEqual(1);
      expect(s.density).toBeGreaterThanOrEqual(0);
      expect(s.density).toBeLessThanOrEqual(1);
      expect(s.register.lead.lo).toBeLessThan(s.register.lead.hi);
      expect(s.register.bass.hi).toBeLessThan(s.register.lead.lo);
    }
    const intro = defaultSection('intro', 'Intro', 0, 8), inter = defaultSection('interlude', 'I', 8, 16), drop = defaultSection('drop', 'D', 16, 24);
    expect(intro.energy).toBeLessThan(inter.energy);
    expect(inter.energy).toBeLessThan(drop.energy);
    expect(drop.register.lead.hi).toBeGreaterThan(intro.register.lead.hi);
  });

  it('lifts the energy of a repeated section a little', () => {
    const p = paramsForStyle('film80s', { ragaId: 'kalyani', seed: 9 });
    const ctx = contextFromSong(generateSong(p), p);
    const pallavis = ctx.sections.filter((s) => s.kind === 'pallavi');
    expect(pallavis.length).toBeGreaterThan(1);
    expect(pallavis[1].energy).toBeGreaterThan(pallavis[0].energy);
  });

  it('is a pure function of its inputs', () => {
    const a = songCtx(7), b = songCtx(7);
    expect(JSON.stringify(a.ctx)).toBe(JSON.stringify(b.ctx));
  });
});

describe('context JSON', () => {
  it('round-trips through JSON unchanged', () => {
    for (const seed of [1, 2, 3, 11]) {
      const { ctx } = songCtx(seed);
      const withExtras: MusicalContext = {
        ...ctx,
        chordTrack: [{ t: 0, d: 4, root: 0, quality: 'maj', extensions: ['add9'], ragaSafe: true }, { t: 4, d: 4, root: 7, quality: 'sus4', extensions: [], bass: 2, function: 'V', ragaSafe: false }],
        melodyGuide: [{ t: 0, d: 1, p: 4, v: 0.8, g: { kind: 'slide', ref: 2 } }, { t: 1, d: 1, p: 7, v: 0.7 }],
        grooveTemplate: 'kuthu-6-8',
        tempo: { bpm: ctx.tempo.bpm, map: [{ beat: 32, bpm: 140, ramp: true }] },
      };
      const back = parseContext(JSON.parse(JSON.stringify(withExtras)));
      expect(back).toEqual(withExtras);
      expect(parseContext(JSON.parse(JSON.stringify(back)))).toEqual(back);
    }
  });

  it('drops unknown keys and refuses broken contexts with readable reasons', () => {
    const { ctx } = songCtx(4);
    expect(parseContext({ ...ctx, junk: 1 })).toEqual(ctx);
    const cases: [unknown, RegExp][] = [
      [null, /not an object/],
      [{ ...ctx, version: CONTEXT_VERSION + 1 }, /version/],
      [{ ...ctx, raga: 'no-such-raga' }, /unknown raga/],
      [{ ...ctx, sa: 200 }, /sa must be/],
      [{ ...ctx, tala: { ...ctx.tala, nadai: 6 } }, /nadai/],
      [{ ...ctx, tala: { ...ctx.tala, groups: [1] } }, /groups/],
      [{ ...ctx, sections: [] }, /at least one section/],
      [{ ...ctx, sections: ctx.sections.slice(1) }, /starts at/],
      [{ ...ctx, sections: ctx.sections.slice(0, -1) }, /sections end at/],
      [{ ...ctx, sections: [{ ...ctx.sections[0], energy: 2 }, ...ctx.sections.slice(1)] }, /energy/],
      [{ ...ctx, sections: [{ ...ctx.sections[0], kind: 'bridge' }, ...ctx.sections.slice(1)] }, /unknown kind/],
      [{ ...ctx, sections: [{ ...ctx.sections[0], register: { ...ctx.sections[0].register, lead: { lo: 5, hi: 1 } } }, ...ctx.sections.slice(1)] }, /lead register/],
      [{ ...ctx, chordTrack: [{ t: 0, d: 0, root: 0 }] }, /chord 1/],
      [{ ...ctx, seed: 1.5 }, /seed/],
      [{ ...ctx, generatorVersion: 0 }, /generatorVersion/],
    ];
    for (const [bad, why] of cases) {
      const problems = validateContext(bad);
      expect(problems.join('; '), String(why)).toMatch(why);
      expect(parseContext(bad)).toBeNull();
    }
  });
});

describe('beatInfo', () => {
  it('marks sama on the first count of every cycle, for all 6 talas and 4 nadais', () => {
    for (const id of Object.keys(TALAS)) {
      for (const nadai of [3, 4, 5, 7] as const) {
        const ctx = { tala: talaInfo(id, nadai) };
        const beats = TALAS[id].beats;
        for (let cycle = 0; cycle < 3; cycle++) {
          for (let count = 0; count < beats; count++) {
            const b = cycle * beats + count;
            const info = beatInfo(ctx, b);
            expect(info.cycle, `${id}/${nadai} beat ${b}`).toBe(cycle);
            expect(info.count).toBe(count);
            expect(info.isSama).toBe(count === 0);
            expect(info.strength === 1).toBe(count === 0);
            expect(info.anga).toBe(TALAS[id].angas[count]);
            // every nadai pulse between counts is on the grid but weaker than any count, and never sama
            for (let k = 1; k < nadai; k++) {
              const sub = beatInfo(ctx, b + k / nadai);
              expect(sub.isSama).toBe(false);
              expect(sub.onPulse, `${id}/${nadai} ${b}+${k}/${nadai}`).toBe(true);
              expect(sub.pulse).toBe(k);
              expect(sub.cycle).toBe(cycle);
              expect(sub.count).toBe(count);
              expect(sub.strength).toBeLessThan(info.strength);
            }
          }
        }
        // halfway between two pulses is off the grid
        expect(beatInfo(ctx, 0.5 / nadai).onPulse).toBe(false);
        expect(beatInfo(ctx, 0.5 / nadai).strength).toBe(0);
      }
    }
  });

  it('weights group starts above plain counts (Adi 4+2+2)', () => {
    const ctx = { tala: talaInfo('adi') };
    const s = [0, 1, 2, 3, 4, 5, 6, 7].map((b) => beatInfo(ctx, b));
    expect(s.map((x) => x.isGroupStart)).toEqual([true, false, false, false, true, false, true, false]);
    expect(s[4].strength).toBe(0.75);
    expect(s[6].strength).toBe(0.75);
    expect(s[5].strength).toBe(0.55); // wave
    expect(s[1].strength).toBe(0.4); // finger count
  });

  it('counts tiny floating-point errors as the beat they are next to', () => {
    const ctx = { tala: talaInfo('rupaka') };
    expect(beatInfo(ctx, 6 - 1e-9).isSama).toBe(true);
    expect(beatInfo(ctx, 6 - 1e-9).cycle).toBe(1);
    expect(beatInfo(ctx, 0.1 + 0.2 - 0.3).isSama).toBe(true);
  });

  it('lists the nadais it supports', () => {
    expect(NADAIS).toEqual([3, 4, 5, 7, 9]);
  });
});

describe('contextFromProject', () => {
  it('uses the stored context but takes Sa, raga, tala, tempo and length from the project', () => {
    const params = paramsForStyle('film80s', { ragaId: 'kalyani', seed: 21 });
    const p = projectFromSong(generateSong(params), params);
    const stored = parseContext(p.compose?.context)!;
    expect(stored).not.toBeNull();
    expect(contextFromProject(p)).toEqual(stored);
    const edited: Project = { ...p, tonicMidi: p.tonicMidi + 2, ragaId: 'mohanam', bpm: 120, tempoMap: [{ beat: 16, bpm: 130 }], lengthBeats: p.lengthBeats + 8 };
    const c = contextFromProject(edited);
    expect(validateContext(c)).toEqual([]);
    expect([c.sa, c.raga, c.tempo.bpm, c.tempo.map, c.length]).toEqual([p.tonicMidi + 2, 'mohanam', 120, [{ beat: 16, bpm: 130 }], p.lengthBeats + 8]);
    expect(c.sections.map((s) => s.kind)).toEqual(stored.sections.map((s) => s.kind));
    expect(c.sections[c.sections.length - 1].end).toBe(p.lengthBeats + 8);
    // a shorter project cuts the sections at its end
    const short = contextFromProject({ ...p, lengthBeats: 40 });
    expect(validateContext(short)).toEqual([]);
    expect(short.sections[short.sections.length - 1].end).toBe(40);
  });

  it('builds sections from markers when the project has no context (a 1.4.0 project)', () => {
    const p = migrateProject(fixture('project-1.4.0.swarastudio.json'));
    expect(p.compose).toBeUndefined();
    const c = contextFromProject(p);
    expect(validateContext(c)).toEqual([]);
    expect(c.raga).toBe(p.ragaId);
    expect(c.generatorVersion).toBe(1);
    const named = c.sections.filter((s) => s.name);
    // the fixture has two markers at beat 16 (Pallavi, then a user's Verse): the first one names the section
    expect(named.length).toBe(new Set(p.markers.filter((m) => m.t < p.lengthBeats).map((m) => m.t)).size);
    expect(c.sections.find((s) => s.start === 16)?.name).toBe('Pallavi');
    expect(named.some((s) => s.kind === 'pallavi')).toBe(true);
  });

  it('builds one section for a blank project and ignores a broken stored context', () => {
    const b = blankProject();
    const c = contextFromProject(b);
    expect(validateContext(c)).toEqual([]);
    expect(c.sections).toHaveLength(1);
    expect(c.sections[0]).toMatchObject({ kind: 'composed', start: 0, end: b.lengthBeats });
    const broken = { ...b, compose: { engine: 'composer' as const, profile: 'x', seed: 3, level: 'expert', context: { version: 99 } } };
    expect(validateContext(contextFromProject(broken))).toEqual([]);
  });

  it('reads section kinds from marker names', () => {
    expect(['Intro', 'Pallavi', 'Anupallavi', 'Charanam 2', 'Interlude 1', 'Hook', 'Verse', 'Outro', 'Drop', 'Rap verse', 'Tihai', 'Bridge', 'Trap groove'].map(kindFromName))
      .toEqual(['intro', 'pallavi', 'anupallavi', 'charanam', 'interlude', 'pallavi', 'charanam', 'outro', 'drop', 'rap', 'tihai', 'composed', 'composed']);
    expect(SECTION_KINDS).toContain('kalpanaswaram');
  });

  it('finds the section at a beat', () => {
    const { ctx } = songCtx(2);
    const mid = ctx.sections[1];
    expect(sectionAt(ctx, (mid.start + mid.end) / 2)).toBe(mid);
    expect(sectionAt(ctx, mid.start)).toBe(mid);
    expect(sectionAt(ctx, ctx.length + 10)).toBe(ctx.sections[ctx.sections.length - 1]);
  });
});

describe('projects carry the context without a new schema', () => {
  it('stores a valid context when a song becomes a project', () => {
    const params = paramsForStyle('kuthu', { ragaId: 'mohanam', seed: 77 });
    const p = projectFromSong(generateSong(params), params);
    expect(validateContext(p.compose?.context)).toEqual([]);
    expect(p.compose).toMatchObject({ engine: 'classic', profile: 'kuthu', seed: 77 });
    expect(schemaFor(p)).toBe(2);
  });

  it('opens the 3.0 context fixture, saves it at schema 2 and reopens it unchanged', () => {
    const raw = fixture('project-3.0-context.swarastudio.json') as { schema: number; project: Project };
    expect(raw.schema).toBe(2);
    const p = migrateProject(raw);
    expect(validateContext(p.compose?.context)).toEqual([]);
    expect(p.compose?.context).toEqual(raw.project.compose?.context);
    const saved = projectForFile(p);
    expect(saved.schema).toBe(2);
    const again = migrateProject(JSON.parse(JSON.stringify(saved)));
    expect(again).toEqual(p);
    expect(migrateProject(again)).toEqual(again);
    expect(contextFromProject(again)).toEqual(parseContext(raw.project.compose?.context));
  });

  it('keeps a context it cannot read (from a newer build) untouched through open and save', () => {
    const raw = fixture('project-3.0-context.swarastudio.json') as { project: Project & { compose: { context: Record<string, unknown> } } };
    const future = { ...raw.project.compose.context, version: CONTEXT_VERSION + 1, newThing: [1, 2, 3] };
    const p = migrateProject({ ...raw.project, compose: { ...raw.project.compose, context: future } });
    expect(JSON.parse(JSON.stringify(projectForFile(p))).compose.context).toEqual(future);
  });

  it('still saves a schema 3 project without a context as schema 3, and older projects as schema 2', () => {
    const s3 = migrateProject(fixture('project-2.0-preview.2-sampler.swarastudio.json'));
    expect(s3.compose).toBeUndefined();
    expect(projectForFile(s3).schema).toBe(3);
    expect(projectForFile(migrateProject(fixture('project-2.0-preview.2.swarastudio.json'))).schema).toBe(2);
    expect(projectForFile(migrateProject(fixture('project-1.4.0.swarastudio.json'))).schema).toBe(2);
  });
});
