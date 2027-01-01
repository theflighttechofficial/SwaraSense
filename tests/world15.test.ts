// Phase 15 (FEATURES.md F15.2): the maqam and gamelan packs hold to the facts written in docs/WORLD_PACKS.md: scale
// steps in cents, iqa' strokes, gong cycles, the path of a maqam, the fours of a balungan. tests/packs.test.ts has the
// checks every pack shares.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { iqaStrokes, GONGAN, IQAAT, WORLD_STYLES } from '../src/compose/composers/world';
import { runJobs } from '../src/compose/song';
import { contextFromProfile, playersFor, PROFILE_BY_ID, PROFILES, validateProfile, type StyleProfile } from '../src/compose/styles';
import { TALAS } from '../src/generate/rhythm';
import { applyAction } from '../src/studio/actions';
import { interpret } from '../src/studio/assistant';
import { parseCommand } from '../src/studio/command';
import { projectFromProfile } from '../src/studio/fromProfile';
import { getKit, KITS, padFor } from '../src/studio/instruments/kits';
import { getPreset, PRESETS } from '../src/studio/instruments/presets';
import { songFromText } from '../src/studio/makeSong';
import { centsOf, tuningOf, withTuning } from '../src/studio/tuning';
import { GLOSSARY, GLOSSARY_BY_KEY } from '../src/theory/glossary';
import { getRaga, isRagaId, RAGA_BY_ID, RAGAS, WORLD_SCALES } from '../src/theory/ragas';
import { tuningTable } from '../src/theory/tuning';
import { check } from './util/check';
import { hashParts } from './util/hashParts';

const EPS = 1e-6;
const MAQAM = PROFILES.filter((p) => p.group === 'World: Arabic maqam');
const GAMELAN = PROFILES.filter((p) => p.group === 'World: Gamelan');
/** The steps of a scale going one way, in cents from its first note. */
const steps = (id: string, way: 'aro' | 'avaro') => { const r = getRaga(id), t = tuningTable(r); return r[way].map((s) => s * 100 + t[((s % 12) + 12) % 12]); };
/** Every part of a song in a style, by player: the melody first, the others hearing it. */
const songOf = (prof: StyleProfile, seed: number, raga?: string, version?: number) => {
  const ctx = contextFromProfile(prof, { seed, ...(raga ? { raga } : {}) });
  const parts = Object.fromEntries(runJobs(ctx, playersFor(prof, seed, 'musical', version).map((settings) => ({ id: settings.composer, settings }))).map((r) => [r.id, r.part]));
  return { ctx, parts };
};
const partOf = (prof: StyleProfile, composer: string, seed: number, raga?: string) => { const s = songOf(prof, seed, raga); return { ctx: s.ctx, part: s.parts[composer] }; };

describe('scales in cents', () => {
  it('have the steps documented in WORLD_PACKS.md', () => {
    expect(steps('maqam-rast', 'aro')).toEqual([0, 200, 350, 500, 700, 900, 1050, 1200]);
    expect(steps('maqam-rast', 'avaro')).toEqual([1200, 1000, 900, 700, 500, 350, 200, 0]);
    expect(steps('maqam-bayati', 'aro')).toEqual([0, 150, 300, 500, 700, 800, 1000, 1200]);
    expect(steps('maqam-hijaz', 'aro')).toEqual([0, 100, 400, 500, 700, 850, 1000, 1200]);
    expect(steps('maqam-hijaz', 'avaro')).toEqual([1200, 1000, 800, 700, 500, 400, 100, 0]);
    expect(steps('gamelan-slendro', 'aro')).toEqual([0, 240, 480, 720, 960, 1200]);
    expect(steps('gamelan-pelog', 'aro')).toEqual([0, 120, 258, 539, 675, 785, 943, 1200]);
    expect(steps('gamelan-pelog-lima', 'aro')).toEqual([0, 120, 258, 675, 785, 1200]);
  });

  it('live beside the ragas, not among them', () => {
    expect(RAGAS).toHaveLength(137);
    for (const s of WORLD_SCALES) {
      expect(isRagaId(s.id)).toBe(true);
      expect(RAGA_BY_ID[s.id]).toBeUndefined();
      expect(getRaga(s.id)).toBe(s);
      expect(s.system && s.about && s.nyasa.length, s.id).toBeTruthy();
    }
    expect(getRaga('no-such-scale').id).toBe('kalyani');
    expect(RAGAS.every((r) => !r.cents && !r.system)).toBe(true);
  });

  it('can be asked for by name', () => {
    const p = projectFromProfile(PROFILE_BY_ID.maqamTarab, { seed: 1 });
    const ragaOf = (text: string) => { const c = parseCommand(text, p); const a = c.clauses.flatMap((x) => x.actions).find((x) => 'raga' in x) as { raga?: string } | undefined; return a?.raga; };
    expect(ragaOf('change the raga to maqam rast')).toBe('maqam-rast');
    expect(ragaOf('change the raga to slendro')).toBe('gamelan-slendro');
    expect(ragaOf('change the raga to mohanam')).toBe('mohanam');
    // and so can the packs' instruments
    const add = (text: string) => parseCommand(text, p).clauses.flatMap((x) => x.actions).find((x) => 'preset' in x) as { preset?: string } | undefined;
    expect(add('add a darbuka')?.preset).toBe('kit.arabic');
    expect(add('add bonang in the verse')?.preset).toBe('world.bonang');
    expect(interpret('slow melody in hijaz with flute').params.ragaId).toBe('maqam-hijaz');
    expect(interpret('happy song in mohanam').params.ragaId).toBe('mohanam');
  });
});

describe('Arabic maqam pack', () => {
  it('counts: three fours and a ten', () => {
    for (const id of ['maqsum', 'baladi', 'saidi']) expect([TALAS[id].beats, TALAS[id].groups], id).toEqual([4, [2, 2]]);
    expect([TALAS.samai.beats, TALAS.samai.groups]).toEqual([10, [3, 2, 2, 3]]);
    const text = (id: string) => IQAAT[id].map(([t, s]) => `${t}${s[0].toUpperCase()}`).join(' ');
    expect(text('maqsum')).toBe('0D 0.5T 1.5T 2D 3T');
    expect(text('baladi')).toBe('0D 0.5D 1.5T 2D 3T');
    expect(text('saidi')).toBe('0D 0.5T 1.5D 2D 3T');
    expect(text('samai')).toBe('0D 3T 5D 6D 7T');
    // any other tala still gets a dum on each group
    expect(iqaStrokes({ tala: TALAS.adi } as never).filter(([, s]) => s === 'dum').map(([t]) => t)).toEqual([0, 4, 6]);
  });

  it('every iqa’ stroke sounds in every cycle outside fills; a taqsim has no drums', () => {
    let strokes = 0;
    for (const prof of MAQAM) for (let seed = 1; seed <= 8; seed++) {
      const { ctx, part } = partOf(prof, 'perc', seed);
      const own = iqaStrokes(ctx);
      const { beats } = ctx.tala;
      for (const sec of ctx.sections) {
        if (sec.kind === 'alapana') { check(!part.hits.some((h) => h.t >= sec.start - EPS && h.t < sec.end - 0.1), () => `${prof.id} ${seed}: drums in the taqsim`); continue; }
        for (let c = Math.ceil(sec.start / beats) * beats; c + beats <= sec.end + EPS; c += beats) {
          for (const [t, s] of own) {
            const at = c + t;
            if (part.fills.some((f) => at >= f.from - 0.1 && at < f.to)) continue;
            strokes++;
            check(part.hits.some((h) => h.s === s && Math.abs(h.t - at) < 0.12), () => `${prof.id} seed ${seed}: no ${s} at ${at} (${ctx.tala.id})`);
          }
        }
      }
    }
    expect(strokes).toBeGreaterThan(3000);
  });

  it('the melody opens low, rises to the octave and comes home to the tonic, with no Carnatic shake', () => {
    for (const prof of MAQAM) for (const scale of prof.scales!) {
      let low = 0, high = 0, home = 0, songs = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const { ctx, part } = partOf(prof, 'melody', seed, scale);
        const L = ctx.length;
        const mean = (a: number, b: number) => { const ns = part.notes.filter((n) => n.t >= a * L && n.t < b * L); return ns.length ? ns.reduce((s, n) => s + n.p * n.d, 0) / ns.reduce((s, n) => s + n.d, 0) : null; };
        const first = mean(0, 0.28), top = mean(0.58, 0.86);
        if (first !== null && top !== null) { low += first; high += top; songs++; }
        const last = part.notes.at(-1)!;
        if (((last.p % 12) + 12) % 12 === 0) home++;
        check(part.notes.every((n) => n.g?.kind !== 'kampita'), () => `${prof.id} seed ${seed}: kampita`);
      }
      expect(songs, prof.id).toBeGreaterThan(8);
      expect(high / songs - low / songs, `${prof.id} ${scale}: the third quarter sits higher`).toBeGreaterThan(3);
      expect(home, `${prof.id} ${scale}: ends on the tonic`).toBeGreaterThanOrEqual(11);
    }
  });
});

describe('one tune, several players', () => {
  it('the refrain is the same tune every time, left open and then closed on the tonic', () => {
    let refrains = 0;
    for (const prof of MAQAM) for (let seed = 1; seed <= 12; seed++) {
      const { ctx, part } = partOf(prof, 'melody', seed);
      const L = ctx.tala.beats >= 6 ? ctx.tala.beats : ctx.tala.beats * 2;
      const tune = (from: number, to: number) => part.notes.filter((n) => n.t >= from - EPS && n.t < to - EPS).map((n) => `${(n.t - from).toFixed(3)}:${n.p}`).join(' ');
      const secs = ctx.sections.filter((s) => s.kind === 'pallavi' && s.end - s.start >= 2 * L);
      for (const s of secs) {
        check(tune(s.start, s.start + 2 * L) === tune(secs[0].start, secs[0].start + 2 * L), () => `${prof.id} seed ${seed}: ${s.name} at ${s.start} has another tune`);
        const close = part.notes.filter((n) => n.t < s.end - EPS).at(-1)!, open = part.notes.filter((n) => n.t < s.start + L - EPS).at(-1)!;
        check(((close.p % 12) + 12) % 12 === 0, () => `${prof.id} seed ${seed}: ${s.name} ends on ${close.p}`);
        check(((open.p % 12) + 12) % 12 !== 0, () => `${prof.id} seed ${seed}: the first phrase of ${s.name} is not left open`);
        refrains++;
      }
    }
    expect(refrains).toBeGreaterThan(80);
  });

  it('a second voice plays the tune its own way: the same main notes, its own ornaments, silent where the tune is', () => {
    let long = 0, met = 0, own = 0, notes = 0;
    for (const prof of [...MAQAM, ...GAMELAN]) for (const who of ['counter', 'hook'] as const) {
      if (prof.players[who]?.style !== 'heterophony') continue;
      for (let seed = 1; seed <= 8; seed++) {
        const { ctx, parts } = songOf(prof, seed);
        const tune = parts.melody.notes, voice = parts[who].notes;
        const raga = getRaga(ctx.raga).notes;
        check(voice.length > 0, () => `${prof.id} seed ${seed}: no ${who}`);
        for (const n of voice) {
          check(raga.includes(((n.p % 12) + 12) % 12), () => `${prof.id} seed ${seed}: ${who} plays ${n.p}`);
          check(n.g?.kind !== 'kampita', () => `${prof.id} seed ${seed}: ${who} has a kampita`);
          const under = tune.filter((x) => x.t <= n.t + EPS).at(-1);
          check(!!under && n.t < under.t + under.d + 1 + EPS, () => `${prof.id} seed ${seed}: ${who} plays at ${n.t} where the tune rests`);
        }
        notes += voice.length;
        own += voice.filter((n) => !tune.some((x) => Math.abs(x.t - n.t) < 0.02 && (((x.p - n.p) % 12) + 12) % 12 === 0)).length;
        for (const x of tune.filter((y) => y.d >= 1)) {
          const sec = ctx.sections.find((s) => x.t >= s.start - EPS && x.t < s.end - EPS)!;
          if (!voice.some((n) => n.t >= sec.start - EPS && n.t < sec.end - EPS)) continue;
          long++;
          if (voice.some((n) => n.t >= x.t - EPS && n.t <= x.t + 0.35 && (((x.p - n.p) % 12) + 12) % 12 === 0)) met++;
        }
      }
    }
    expect(long).toBeGreaterThan(800);
    expect(met / long, 'long notes of the tune the second voice plays too').toBeGreaterThan(0.97);
    expect(own / notes, 'notes of its own').toBeGreaterThan(0.2);
  });

  it('every player has a part in the first form, and no section is only drums unless it is written so', () => {
    for (const prof of [...MAQAM, ...GAMELAN]) for (let seed = 1; seed <= 4; seed++) {
      const { ctx, parts } = songOf(prof, seed);
      for (const s of prof.forms[0].sections.map((f, i) => ({ f, sec: ctx.sections[i] }))) {
        const playing = Object.entries(parts).filter(([, p]) => [...p.notes, ...p.hits].some((n) => n.t >= s.sec.start - 0.1 && n.t < s.sec.end - 0.1)).map(([id]) => id);
        for (const id of s.f.players ?? Object.keys(prof.players)) if (id !== 'fills') check(playing.includes(id), () => `${prof.id} seed ${seed}: ${id} is silent in ${s.f.name}`);
      }
    }
  });
});

describe('Javanese gamelan pack', () => {
  it('the gong sounds on the first count of every cycle, on the low tonic, with kenong and kempul in their places', () => {
    expect(GONGAN.lancaran).toEqual({ kenong: [4, 8, 12], kempul: [6, 10, 14] });
    expect(GONGAN.ketawang).toEqual({ kenong: [8], kempul: [12] });
    let gongs = 0;
    for (const prof of GAMELAN) for (let seed = 1; seed <= 8; seed++) {
      const { ctx, part } = partOf(prof, 'bass', seed);
      if (!GONGAN[ctx.tala.id]) continue;
      const G = GONGAN[ctx.tala.id];
      for (const n of part.notes) {
        const count = Math.round(((n.t % 16) + 16) % 16) % 16;
        if (count === 0) check(n.p === -24, () => `${prof.id} seed ${seed}: gong ${n.p} at ${n.t}`);
        else check(G.kenong.includes(count) || G.kempul.includes(count), () => `${prof.id} seed ${seed}: a gong on count ${count}`);
      }
      const bass = playersFor(prof, seed).find((s) => s.composer === 'bass');
      check(!!bass, () => `${prof.id} has no gongs`);
      for (const sec of ctx.sections) {
        const playing = part.notes.some((n) => n.t >= sec.start - EPS && n.t < sec.end - EPS);
        if (!playing) continue;
        for (let c = Math.ceil(sec.start / 16) * 16; c < sec.end - EPS; c += 16, gongs++) check(part.notes.some((n) => Math.abs(n.t - c) < 0.05), () => `${prof.id} seed ${seed}: no gong at ${c}`);
      }
    }
    expect(gongs).toBeGreaterThan(100);
  });

  it('the balungan moves in even counts, meets the gong on the tonic and repeats its cycles', () => {
    for (const prof of GAMELAN) for (let seed = 1; seed <= 8; seed++) {
      const { ctx, part } = partOf(prof, 'melody', seed);
      if (ctx.tala.beats !== 16) continue;
      const on = new Map(part.notes.map((n) => [Math.round(n.t * 1000) / 1000, n]));
      for (const n of part.notes) check(Math.abs(n.t - Math.round(n.t)) < EPS && !n.g, () => `${prof.id} seed ${seed}: note at ${n.t}`);
      for (const sec of ctx.sections) for (let c = sec.start; c < sec.end - EPS; c += 16) {
        const n = on.get(c);
        check(!n || ((n.p % 12) + 12) % 12 === 0, () => `${prof.id} seed ${seed}: ${n?.p} on the gong at ${c}`);
      }
      const long = ctx.sections.find((s) => s.end - s.start >= 32 && part.notes.some((n) => n.t >= s.start && n.t < s.end));
      if (long) for (let k = 1; k < 16; k++) check(on.get(long.start + k)?.p === on.get(long.start + 16 + k)?.p, () => `${prof.id} seed ${seed}: the second cycle differs at count ${k}`);
    }
  });

  it('the bonang’s pairs land on the notes of the tune', () => {
    let pairs = 0, met = 0;
    for (const prof of GAMELAN) for (let seed = 1; seed <= 8; seed++) {
      const { parts } = songOf(prof, seed);
      const tune = parts.melody.notes;
      for (const n of parts.keys.notes) {
        if (Math.abs(n.t - Math.round(n.t / 2) * 2) > EPS) continue;
        const under = tune.filter((x) => x.t <= n.t + EPS).at(-1);
        if (!under || n.t - under.t >= 4) continue;
        pairs++;
        if ((((n.p - under.p) % 12) + 12) % 12 === 0) met++;
      }
    }
    expect(pairs).toBeGreaterThan(200);
    expect(met / pairs).toBeGreaterThan(0.95);
  });
});

describe('the packs in a project', () => {
  it('a style brings its own scale and tuning; drums and pads have their sounds', () => {
    for (const prof of [...MAQAM, ...GAMELAN]) {
      const p = projectFromProfile(prof, { seed: 3 });
      expect(p.ragaId, prof.id).toBe(prof.scales![0]);
      expect(tuningOf(p), prof.id).not.toBeNull();
      expect(p.tuning, `${prof.id} needs no field of its own`).toBeUndefined();
      const off = getRaga(p.ragaId).notes.find((n) => getRaga(p.ragaId).cents![n])!;
      expect(centsOf(p, p.tonicMidi + off)).toBe(getRaga(p.ragaId).cents![off]);
      for (const t of p.tracks) for (const r of t.regions) for (const h of r.hits ?? []) check(!!padFor(getKit(String(t.patch?.params.kit)), h.s), () => `${prof.id}: ${t.patch?.params.kit} has no ${h.s}`);
    }
    for (const id of ['arabic', 'gamelan']) expect(KITS.some((k) => k.id === id), id).toBe(true);
    for (const id of ['world.oud', 'world.ney', 'world.qanun', 'world.saron', 'world.gender', 'world.bonang', 'world.gong']) expect(getPreset(id)?.category, id).toBe('World');
    expect(PRESETS.filter((x) => x.category !== 'Drums')).toHaveLength(156);
  });

  it('a typed request for a maqam or gamelan piece is written by that pack', () => {
    const now = { ragaId: 'kalyani', tonicMidi: 61 };
    const made = (text: string) => { const s = songFromText(text, now, 7)!; return [s.project.name, s.project.ragaId, s.project.tonicMidi]; };
    expect(made('make an arabic dance song')).toEqual(["Dance (sa'idi) in Maqam Hijaz", 'maqam-hijaz', 61]);
    expect(made('make a slow song in maqam rast')).toEqual(['Tarab song (maqsum) in Maqam Rast', 'maqam-rast', 61]);
    expect(made('write a calm gamelan piece')[1]).toBe('gamelan-pelog-lima');
    expect(made('make a gamelan bgm in slendro')).toEqual(['Gamelan film score in Slendro', 'gamelan-slendro', 61]);
    expect(songFromText('make a kuthu song in mohanam at 130 bpm', now, 7)!.project.ragaId).toBe('mohanam');
    // "a piece" is a new song too, not a change to this one
    const here = projectFromProfile(PROFILE_BY_ID.maqamTarab, { seed: 1 });
    for (const text of ['make a calm gamelan piece', 'write an arabic instrumental', 'make a short score in slendro']) expect(parseCommand(text, here).create, text).toBe(text);
  });

  it('changing the raga of a song to a maqam and back retunes it, and drops cents set by hand', () => {
    const p = withTuning(projectFromProfile(PROFILE_BY_ID.massHookAnthem ?? PROFILES.find((x) => !x.legacy)!, { seed: 2, raga: 'shankarabharanam' }), { mode: 'custom', cents: { 4: 20 } });
    const q = applyAction(p, { do: 'raga', raga: 'maqam-rast' });
    expect(q.tuning).toBeUndefined();
    expect(centsOf(q, q.tonicMidi + 4)).toBe(-50);
    const notes = getRaga('maqam-rast').notes;
    for (const t of q.tracks) if (t.kind === 'instrument' && t.player) for (const r of t.regions) for (const n of r.notes ?? []) check(notes.includes((((n.p - q.tonicMidi) % 12) + 12) % 12), () => `${t.name}: ${n.p}`);
    expect(tuningOf(applyAction(q, { do: 'raga', raga: 'shankarabharanam' }))).toBeNull();
  });

  // tests/composers.test.ts and tests/styles.test.ts freeze the players on their own; here every player hears the tune,
  // as in a real song (the gongs, the bonang and the second voices follow it). Shipped styles must keep these; what
  // version 5 writes instead is in tests/composer5.test.ts.
  it('whole songs of composer version 4 keep their fingerprints (2 seeds each)', () => {
    const out: Record<string, string> = {};
    for (const prof of [...MAQAM, ...GAMELAN]) for (const seed of [1, 2]) {
      const { parts } = songOf(prof, seed, undefined, 4);
      out[`${prof.id}/${seed}`] = hashParts(Object.fromEntries(Object.entries(parts).map(([id, p]) => [id, [...p.notes, ...p.hits.map((h) => ({ t: h.t, d: 0, p: 0, v: h.v, g: { s: h.s } }))]])));
    }
    expect(out).toMatchInlineSnapshot(`
      {
        "gamelanFilm/1": "0638698bfe8593",
        "gamelanFilm/2": "1b4e6f69c10906",
        "gamelanKetawang/1": "1df77308f02e36",
        "gamelanKetawang/2": "069bd1ade9436d",
        "gamelanLancaran/1": "15d45cafb0dd24",
        "gamelanLancaran/2": "1839d247a7d985",
        "maqamDance/1": "070528c4d1f8e8",
        "maqamDance/2": "12d7c4143d8e71",
        "maqamSamai/1": "04a7efd3aa0a27",
        "maqamSamai/2": "16b9fd67e8c5de",
        "maqamTarab/1": "1a8a3188a903f5",
        "maqamTarab/2": "119017aca65887",
      }
    `);
  });

  it('a profile may only name scales that exist', () => {
    const p = structuredClone(PROFILE_BY_ID.maqamTarab);
    expect(validateProfile(p)).toEqual([]);
    expect(validateProfile({ ...p, scales: ['maqam-nonsense'] })).not.toEqual([]);
    expect(validateProfile({ ...p, scales: [] })).not.toEqual([]);
  });

  it('every word the packs use is in the glossary, and every gloss is unique', () => {
    for (const k of ['maqam', 'iqa', 'taqsim', 'quarter-tone', 'gamelan', 'slendro', 'balungan', 'gong-cycle', 'tuning', 'cents', 'just-intonation', 'equal-temperament', 'shruti']) expect(GLOSSARY_BY_KEY[k], k).toBeDefined();
    expect(new Set(GLOSSARY.map((g) => g.key)).size).toBe(GLOSSARY.length);
  });

  it('the recipe page lists every scale, rhythm and tuning the code has', () => {
    const doc = readFileSync(new URL('../docs/WORLD_PACKS.md', import.meta.url), 'utf8');
    for (const s of ['Rast', 'Bayati', 'Hijaz', 'Slendro', 'Pelog', 'Maqsum', 'Baladi', "Sa'idi", "Sama'i", 'Lancaran', 'Ketawang']) expect(doc, s).toContain(s);
    expect(Object.keys(WORLD_STYLES).sort()).toEqual(['bass/gongan', 'counter/heterophony', 'hook/heterophony', 'keys/bonang', 'melody/balungan', 'melody/sayr', 'perc/iqa', 'perc/kendang']);
  });
});
