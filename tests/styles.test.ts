// Phase 7a: style profiles as data (FEATURES.md F7.1; PROMPTS.md 7a). Every profile validates, the 2.0 generator's
// styles read from the profiles are exactly the ones that were code before (tests/fixtures/styles-2.0.json, taken
// before the move), and a "profile -> composer v3" fingerprint set freezes what each profile's players write.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPOSERS } from '../src/compose/composers';
import { DEFAULT_WEIGHTS, weightsFor } from '../src/compose/eval';
import { composePart } from '../src/compose/levels';
import { COMPOSER_IDS, type TrackPart } from '../src/compose/part';
import { contextFromProfile, playersFor, PROFILE_BY_ID, PROFILES, validateProfile, type StyleProfile } from '../src/compose/styles';
import { INSTRUMENTS } from '../src/engine/voices';
import { getPreset } from '../src/studio/instruments/presets';
import { STYLE_PHRASING } from '../src/generate/phrasing';
import { KITS } from '../src/generate/rhythm';
import { STYLE_LIST, STYLES } from '../src/generate/styles';
import { hashNotes } from './util/hashParts';

const DIR = 'src/compose/styles/profiles';
const kebab = (id: string) => id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const hashPart = (p: TrackPart) => hashNotes([...p.notes.map((n) => ({ ...n, g: { g: n.g, a: n.a } })), ...p.hits.map((h) => ({ t: h.t, d: 0, p: 0, v: h.v, g: { s: h.s } }))]);

describe('style profiles', () => {
  it('every shipped profile validates, has a unique id and is listed', () => {
    expect(PROFILES.length).toBe(64);
    for (const p of PROFILES) expect(validateProfile(p), p.id).toEqual([]);
    expect(new Set(PROFILES.map((p) => p.id)).size).toBe(PROFILES.length);
    const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
    expect(files).toEqual(PROFILES.map((p) => `${kebab(p.id)}.json`).sort());
    for (const f of files) expect(validateProfile(JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8'))), f).toEqual([]);
  });

  // Profiles from the 2.0 generator name its voices and kits; the 3.0 profiles (Phase 7b on) name Studio presets
  // (kit.* for drum tracks), which the Studio builder loads.
  it('players use real instruments and kits, and styles their composers know', () => {
    const kits = new Set(KITS.map((k) => k.id));
    for (const p of PROFILES) {
      for (const id of COMPOSER_IDS) {
        const s = p.players[id];
        if (!s) continue;
        const hits = COMPOSERS[id].kind === 'hits';
        const preset = getPreset(s.instrument);
        const ok = p.legacy
          ? hits ? kits.has(s.instrument as never) : s.instrument in INSTRUMENTS
          : !!preset && (preset.category === 'Drums') === hits;
        expect(ok, `${p.id} ${id} ${s.instrument}`).toBe(true);
      }
      expect(p.players.melody ?? p.players.perc, p.id).toBeDefined();
      for (const r of Object.values(p.legacy?.instruments ?? {})) expect(r in INSTRUMENTS, `${p.id} ${r}`).toBe(true);
    }
  });

  it('the 2.0 generator reads exactly the styles it had as code (same values, same order)', () => {
    const before = JSON.parse(readFileSync('tests/fixtures/styles-2.0.json', 'utf8')) as { styles: unknown[]; phrasing: Record<string, string> };
    expect(JSON.stringify(STYLE_LIST)).toBe(JSON.stringify(before.styles));
    expect(JSON.stringify(STYLE_PHRASING)).toBe(JSON.stringify(before.phrasing));
    expect(Object.keys(STYLES).length).toBe(32);
  });

  it('the validator explains what is wrong', () => {
    const good = structuredClone(PROFILE_BY_ID.film80s) as unknown as Record<string, unknown>;
    const bad = (patch: (p: Record<string, any>) => void) => {
      const p = structuredClone(good) as Record<string, any>;
      patch(p);
      return validateProfile(p).join(' | ');
    };
    expect(validateProfile(good)).toEqual([]);
    expect(validateProfile(null)).toEqual(['A profile must be an object.']);
    expect(bad((p) => { p.schema = 2; })).toMatch(/schema must be 1/);
    expect(bad((p) => { p.id = '9 lives'; })).toMatch(/id must be/);
    expect(bad((p) => { p.extra = 1; })).toMatch(/Unknown field "extra"/);
    expect(bad((p) => { p.tempo.default = 400; })).toMatch(/tempo must keep/);
    expect(bad((p) => { p.meter.talas = ['waltz']; })).toMatch(/known talas/);
    expect(bad((p) => { p.meter.nadai = [6]; })).toMatch(/nadai/);
    expect(bad((p) => { p.meter.groove = 'polka'; })).toMatch(/groove template/);
    expect(bad((p) => { p.forms[0].sections[0].kind = 'bridge'; })).toMatch(/not a section kind/);
    expect(bad((p) => { p.forms[0].sections[0].energy = 2; })).toMatch(/energy must be 0-1/);
    expect(bad((p) => { p.players.bass.style = 'slap'; })).toMatch(/players.bass.style/);
    expect(bad((p) => { p.players.tuba = p.players.bass; })).toMatch(/players.tuba is not a player/);
    expect(bad((p) => { p.players.bass.complexity = [0.8, 0.2]; })).toMatch(/complexity must be \[low, high\]/);
    expect(bad((p) => { p.chords.mode = 'jazz'; })).toMatch(/chords.mode/);
    expect(bad((p) => { p.melody.feel = 'polka'; })).toMatch(/melody feels/);
    expect(bad((p) => { p.melody.hook = 'riff'; })).toMatch(/melody.hook/);
    expect(bad((p) => { p.weights = { melody: { catchiness: 1 } }; })).toMatch(/not a scorer/);
    expect(bad((p) => { p.weights = { melody: { ragaFit: 0 } }; })).toMatch(/must give some weight/);
    expect(bad((p) => { p.legacy.kit = 'cowbell'; })).toMatch(/legacy: kit is not known/);
    expect(bad((p) => { delete p.legacy; })).toBe('');
  });

  it('a profile gives a context: its form, energy curve, tempo, tala, groove and chords', () => {
    for (const p of PROFILES) {
      const ctx = contextFromProfile(p, { seed: 3 });
      const form = p.forms[0];
      expect(ctx.sections.map((s) => s.kind), p.id).toEqual(form.sections.map((s) => s.kind));
      expect(ctx.sections.map((s) => s.energy), p.id).toEqual(form.sections.map((s) => s.energy));
      expect(ctx.sections[0].start).toBe(0);
      expect(ctx.sections[ctx.sections.length - 1].end).toBe(ctx.length);
      for (let i = 1; i < ctx.sections.length; i++) expect(ctx.sections[i].start).toBe(ctx.sections[i - 1].end);
      expect(ctx.tempo.bpm).toBe(p.tempo.default);
      expect(ctx.tala.id).toBe(p.meter.talas[0]);
      expect(ctx.grooveTemplate).toBe(p.meter.groove);
      expect(ctx.styleProfileId).toBe(p.id);
      expect(ctx.chordTrack.length, p.id).toBeGreaterThan(0);
      expect(JSON.stringify(contextFromProfile(p, { seed: 3 }))).toBe(JSON.stringify(ctx));
    }
  });

  it('a profile gives each role a player in the middle of its ranges', () => {
    const p = PROFILE_BY_ID.film80s;
    const ps = playersFor(p, 9);
    expect(ps.map((s) => s.composer)).toEqual(COMPOSER_IDS.filter((id) => p.players[id]));
    for (const s of ps) {
      const spec = p.players[s.composer]!;
      expect(s.style).toBe(spec.style);
      expect(s.complexity).toBeCloseTo((spec.complexity[0] + spec.complexity[1]) / 2, 6);
      expect(s.intensity).toBeCloseTo((spec.intensity[0] + spec.intensity[1]) / 2, 6);
    }
    expect(new Set(ps.map((s) => s.seed)).size).toBe(ps.length);
    expect(playersFor(p, 9)).toEqual(ps);
  });

  it('the shipped profiles keep the default scorer weights', () => {
    for (const p of PROFILES) for (const id of COMPOSER_IDS) expect(weightsFor(id, p.id)).toBe(DEFAULT_WEIGHTS[id]);
  });

  // Composer version 3 through each profile: its context and its players at the Musical level. A change here means
  // a profile, the bridge or a composer changed; shipped profiles must keep these.
  it('profile -> composer v3 fingerprints', () => {
    const out: Record<string, string> = {};
    for (const p of [...PROFILES].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const ctx = contextFromProfile(p as StyleProfile, { seed: 1, version: 3 });
      const parts = playersFor(p, 1, 'musical', 3).map((s) => `${s.composer}:${hashPart(composePart(ctx, s))}`);
      out[p.id] = hashNotes(parts.map((x, i) => ({ t: i, d: 0, p: 0, v: 0, g: { part: x } })));
    }
    expect(out).toMatchInlineSnapshot(`
      {
        "amapianoJazzy": "0e6445b82f74bc",
        "amapianoLogDrum": "03a30b4cbe959d",
        "amapianoVocal": "0024c73923926b",
        "c26Anthem": "1dbd63c3babbf0",
        "c26Bgm": "1663237c929ce9",
        "c26Bounce": "19e97dee9ed541",
        "c26Melody": "1928fbccfb2dd3",
        "c26RapHook": "0f97d2014f86e8",
        "c26Sad": "10ddcd83a247ea",
        "carnaticKriti": "13f70e963fb3fe",
        "cinematic": "18c2e73e49cf1b",
        "classical": "1ca2f276be4d8d",
        "dappankuthu": "1b91998c5ea917",
        "devotional": "055614c282d794",
        "devotionalBhajan": "0bdf9fbbb2514a",
        "edm": "0a099d078a3655",
        "film80s": "1c90e79acc970e",
        "folkOrchestral80s": "1091f4c3d83386",
        "gamelanFilm": "096249b540fda7",
        "gamelanKetawang": "048078c9d551e1",
        "gamelanLancaran": "19530aedb67081",
        "heroOrchestral": "0eebeb307ec4c6",
        "hindiDholDance": "08384e588a143b",
        "hindiGhazalLight": "05bed0efa5ce2e",
        "hindiRomantic": "139b5ab791c776",
        "hindustaniAlapJorJhala": "07fe604731f6ec",
        "hindustaniKhayal": "151d0637605ea2",
        "hindustaniLight": "0cf6acae9961bf",
        "indie": "1e66fcdcfe28cc",
        "kannadaFolk": "048dca19952da6",
        "kannadaMass": "09a0077265c0ec",
        "kannadaMelody": "09042c31d619ec",
        "keralaMelam": "073751b16a3d7a",
        "kpopBallad": "12c7839b5b596c",
        "kpopDance": "1e7087ef5f4bf4",
        "kpopHipHop": "1d756a2c9a8c3f",
        "kuthu": "0be361af15c4f3",
        "layeredFusion": "1fc18aa7d8556c",
        "lofi": "15196cf9aeb82c",
        "malayalamMelody": "08c89584215c9c",
        "malayalamRap": "0f32dc1df2f415",
        "maqamDance": "018b119385338a",
        "maqamSamai": "058d494ed5fa11",
        "maqamTarab": "1934ca940f4a4c",
        "massHookAnthem": "19bff11fdecf37",
        "meditation": "1efc28b698d303",
        "modernPop": "111a3672d94eda",
        "rnb": "0c2480af363604",
        "romantic": "0e5bef64d5920f",
        "synth90s": "0285dc9f6316c5",
        "tFolk": "157b80da0670fb",
        "tGaana": "1eea28a1551bb6",
        "tIndie": "079e0699be576e",
        "tKuthu": "0ac46249429c18",
        "tMass": "074772bb49ce09",
        "tMelody": "18dbb519eb4913",
        "tRap": "0217c1448ba656",
        "tRetro": "10b5dad25f3914",
        "tSoup": "1f2509e2c5c761",
        "teFolk": "1c4d9826a15422",
        "teMass": "060c09716b3825",
        "teMelody": "0c146d634d5427",
        "teluguMassDance": "08454d5bb0dff3",
        "trap": "03ccd91f275a58",
      }
    `);
  });
});
