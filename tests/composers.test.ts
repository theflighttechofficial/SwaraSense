// Phase 6c: the 3.0 players (composers), grooves, tihais, levels and range regeneration (FEATURES.md F6.3, F6.4,
// F6.6; CLAUDE.md §5 property, determinism and fingerprint tests).
import { describe, expect, it } from 'vitest';
import { harmonise } from '../src/compose/chords/harmonise';
import { bassPc } from '../src/compose/chords/model';
import { COMPOSERS, classicBass, fillBar, type ClassicChord } from '../src/compose/composers';
import { beatInfo, contextFromSong, NADAIS, talaInfo, validateContext, type MusicalContext } from '../src/compose/context';
import { evalScorer } from '../src/compose/eval';
import { GROOVES, humanise, solveTihai, tihaiPlan } from '../src/compose/groove';
import { composePart, partDistance } from '../src/compose/levels';
import { childSeed, COMPOSER_IDS, COMPOSER_VERSION, parsePlayer, type ComposerId, type Level, type PlayerSettings, type TrackPart } from '../src/compose/part';
import { regenerateRange } from '../src/compose/regen';
import { runJobs } from '../src/compose/song';
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import { Grammar } from '../src/generate/grammar';
import { bassPart, chooseChords } from '../src/generate/harmony';
import { TALAS } from '../src/generate/rhythm';
import { Rng } from '../src/generate/rng';
import type { BassStyle, StyleId } from '../src/generate/styles';
import { getRaga } from '../src/theory/ragas';
import { hashNotes } from './util/hashParts';
import { check } from './util/check';

const RAGAS10 = ['kalyani', 'mohanam', 'shankarabharanam', 'kharaharapriya', 'hamsadhwani', 'hindolam', 'todi', 'mayamalavagowla', 'abhogi', 'madhyamavati'];
// The six talas the v3 fingerprints were taken with (Phase 7d added teentaal and rupak; the fixture must not move).
const TALA_IDS = ['adi', 'dadra', 'keherwa', 'khanda_chapu', 'misra_chapu', 'rupaka'];
const STYLES: StyleId[] = ['film80s', 'kuthu', 'romantic', 'modernPop', 'devotional'];

const hashPart = (p: TrackPart) => hashNotes([
  ...p.notes.map((n) => ({ ...n, g: { g: n.g, a: n.a } })),
  ...p.hits.map((h) => ({ t: h.t, d: 0, p: 0, v: h.v, g: { s: h.s } })),
]);

/** A context from a generated short song, with a film chord track; every 3rd seed gets another tala and nadai. */
const cache = new Map<number, MusicalContext>();
function ctxFor(seed: number): MusicalContext {
  let c = cache.get(seed);
  if (c) return c;
  const p = { ...paramsForStyle(STYLES[seed % STYLES.length], { ragaId: RAGAS10[seed % RAGAS10.length] }), seed, genVersion: 2, structure: 'short' as const };
  c = contextFromSong(generateSong(p), p);
  if (seed % 3 === 0) c = { ...c, tala: talaInfo(TALA_IDS[(seed / 3) % TALA_IDS.length], NADAIS[seed % NADAIS.length]) };
  c = { ...c, chordTrack: harmonise(c, { mode: 'film' }, new Rng(seed)) };
  cache.set(seed, c);
  return c;
}

const settings = (composer: ComposerId, seed: number, over: Partial<PlayerSettings> = {}): PlayerSettings =>
  ({ composer, ...COMPOSERS[composer].defaults, follow: true, seed, version: COMPOSER_VERSION, level: 'musical', ...over });

const KNOWN_HITS = new Set(['kick', 'snare', 'clap', 'hat', 'ohat', 'sub808', 'shaker', 'parai', 'thavil_bass', 'thavil_stick', 'boom', 'taiko',
  'tom_hi', 'tom', 'rim', 'snap', 'crackle', 'crash', 'riser', 'impact', 'tha', 'ka', 'dhi', 'nam', 'thom', 'dhin', 'na', 'ke', 'dhinT', 'tin', 'ge', 'dha',
  'urumi', 'chenda', 'chenda_low', 'ilathalam', 'ilathalam_closed', 'dum', 'tak', 'riq', 'sagat', 'dah', 'tung', 'ket', 'kecrek']);

describe('players: property tests (200 seeds per composer)', () => {
  for (const id of COMPOSER_IDS) {
    it(`${id}: raga notes only, inside its range, on the song, ${COMPOSERS[id].mono ? 'one note at a time, ' : ''}known strokes`, () => {
      const info = COMPOSERS[id];
      for (let seed = 1; seed <= 200; seed++) {
        const ctx = ctxFor(seed);
        const r = new Rng(seed * 7 + 1);
        const style = info.styles[seed % info.styles.length].id;
        const s = settings(id, seed, { style, complexity: r.next(), intensity: r.next(), level: seed % 10 === 0 ? 'simple' : 'musical' });
        const part = composePart(ctx, s);
        const raga = getRaga(ctx.raga).notes;
        const lo = info.range?.lo ?? Math.min(...ctx.sections.map((x) => (id === 'counter' ? x.register.counter.lo : x.register.lead.lo)));
        const hi = info.range?.hi ?? Math.max(...ctx.sections.map((x) => (id === 'counter' ? x.register.counter.hi : x.register.lead.hi)));
        for (const n of part.notes) {
          check(raga.includes(((n.p % 12) + 12) % 12), () => `${id} seed ${seed}: pitch ${n.p} is outside the raga`);
          check(n.p >= lo && n.p <= hi, () => `${id} seed ${seed}: ${n.p} outside ${lo}..${hi}`);
          check(n.t >= 0 && n.t < ctx.length && n.t + n.d <= ctx.length + 1e-6 && n.d > 0, () => `${id} seed ${seed}: time ${n.t}+${n.d}`);
          check(n.v > 0 && n.v <= 1, () => `${id} seed ${seed}: velocity ${n.v}`);
        }
        if (info.mono) {
          const ns = [...part.notes].sort((a, b) => a.t - b.t);
          for (let k = 1; k < ns.length; k++) check(ns[k - 1].t + ns[k - 1].d <= ns[k].t + 1e-6, () => `${id} seed ${seed}: overlap at ${ns[k].t}`);
        }
        for (const h of part.hits) {
          check(KNOWN_HITS.has(h.s), () => `${id}: stroke ${h.s}`);
          check(h.t >= 0 && h.t < ctx.length && h.v > 0 && h.v <= 1, () => `${id} seed ${seed}: hit at ${h.t}`);
        }
        // (transitions may be silent: a song with no bigger section to build into needs none)
        if (id !== 'fills') expect(info.kind === 'notes' ? part.notes.length : part.hits.length, `${id} seed ${seed} wrote nothing`).toBeGreaterThan(0);
        expect(validateContext(ctx)).toEqual([]);
      }
    });
  }
});

describe('bass player', () => {
  it('plays the chord root (or the inversion\'s bass) on beat 1 of a chord in >= 95% of cases at complexity <= 0.5', () => {
    let all = 0, ok = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const ctx = ctxFor(seed);
      for (const cx of [0, 0.25, 0.5]) {
        const part = composePart(ctx, settings('bass', seed, { complexity: cx, intensity: (seed % 5) / 4 }));
        for (const c of ctx.chordTrack) {
          if (c.t >= ctx.length) continue;
          const sec = ctx.sections.find((s) => c.t >= s.start && c.t < s.end);
          if (sec?.kind === 'alapana') continue;
          all++;
          const n = part.notes.find((x) => Math.abs(x.t - c.t) < 0.05);
          if (n && ((n.p % 12) + 12) % 12 === bassPc(c)) ok++;
        }
      }
    }
    expect(ok / all).toBeGreaterThanOrEqual(0.95);
  });

  it('classic players reproduce the 2.0 generator\'s bass lines (root, walking, syncopated, pulse, kuthu)', () => {
    const styles: BassStyle[] = ['root', 'walking', 'syncopated', 'pulse', 'kuthu'];
    for (let seed = 1; seed <= 50; seed++) {
      const p = { ...paramsForStyle(STYLES[seed % STYLES.length], { ragaId: RAGAS10[seed % RAGAS10.length] }), seed, genVersion: 2 };
      const song = generateSong(p);
      const g = new Grammar(getRaga(song.ragaId), -12, 24);
      const lead = song.tracks.find((t) => t.id === 'lead')!.notes;
      const chords = chooseChords(g, lead, song.sections, song.lengthBeats, TALAS[song.tala].bar, 'chords', new Rng(seed));
      for (const style of styles) {
        const want = bassPart(g, chords, style, new Rng(seed + 1));
        const got = classicBass(g, chords as ClassicChord[], style, new Rng(seed + 1));
        expect(hashNotes(got), `${style} seed ${seed}`).toBe(hashNotes(want));
      }
    }
  });
});

describe('intensity and complexity', () => {
  // density: every note and hit; velocity: the notes and hits on the strong counts (sama and group starts), so
  // that softer notes added on weak counts at high intensity do not hide the louder playing
  it('more intensity gives more notes and higher velocity, for every player', () => {
    for (const id of COMPOSER_IDS) {
      const counts: number[] = [], vels: number[] = [];
      for (const intensity of [0, 0.25, 0.5, 0.75, 1]) {
        let n = 0, v = 0, nv = 0;
        for (let seed = 1; seed <= 20; seed++) {
          const ctx = ctxFor(seed);
          const part = composePart(ctx, settings(id, seed, { intensity }));
          const items = [...part.notes, ...part.hits];
          n += items.length;
          for (const x of items) if (beatInfo(ctx, Math.round(x.t * 12) / 12).strength >= 0.75) { v += x.v; nv++; }
        }
        counts.push(n);
        vels.push(v / Math.max(1, nv));
      }
      for (let k = 1; k < counts.length; k++) {
        expect(counts[k], `${id} count ${counts.join(',')}`).toBeGreaterThanOrEqual(counts[k - 1]);
        expect(vels[k], `${id} velocity ${vels.map((x) => x.toFixed(3)).join(',')}`).toBeGreaterThanOrEqual(vels[k - 1] - 1e-9);
      }
      expect(counts[4], id).toBeGreaterThan(counts[0] * (id === 'fills' ? 1 : 1.1));
    }
  });

  it('complexity grows the bass vocabulary: root, root and fifth, walking, syncopation', () => {
    const ctx = ctxFor(4);
    const pcsPerChord = (cx: number) => {
      const part = composePart(ctx, settings('bass', 4, { complexity: cx, intensity: 0.8 }));
      return new Set(part.notes.map((n) => n.p)).size;
    };
    const v = [0, 0.3, 0.6, 0.9].map(pcsPerChord);
    expect(v[1]).toBeGreaterThan(v[0]);
    expect(v[2]).toBeGreaterThan(v[1]);
    const off = (cx: number) => composePart(ctx, settings('bass', 4, { complexity: cx, intensity: 0.8 })).notes.filter((n) => beatInfo(ctx, n.t).strength < 0.4).length;
    expect(off(0.9)).toBeGreaterThan(off(0.1));
  });
});

describe('tihai and grooves', () => {
  it('solves 3p + 2g = R in whole numbers', () => {
    for (let R = 3; R <= 80; R++) {
      const s = solveTihai(R);
      if (!s) { expect(R % 3 !== 0 && R < 8).toBe(true); continue; }
      expect(3 * s.p + 2 * s.g).toBe(R);
    }
  });

  it('every tihai lands exactly on sama, for all talas x nadais, half and whole cycles', () => {
    for (const id of TALA_IDS) {
      for (const nadai of NADAIS) {
        const ctx = { tala: talaInfo(id, nadai) };
        for (const span of [ctx.tala.beats / 2, ctx.tala.beats]) {
          const sama = 3 * ctx.tala.beats;
          const plan = tihaiPlan(ctx, sama, span);
          expect(plan, `${id} nadai ${nadai} span ${span}`).not.toBeNull();
          const flat = plan!.phrases.flat();
          expect(flat[flat.length - 1]).toBe(sama);
          expect(beatInfo(ctx, flat[flat.length - 1]).isSama).toBe(true);
          expect(flat[0]).toBeGreaterThanOrEqual(sama - span - 1e-9);
          for (const t of flat) expect(beatInfo(ctx, t).onPulse, `${id}/${nadai} ${t}`).toBe(true);
          // three equal phrases, two equal gaps
          const [a, b, c] = plan!.phrases;
          expect(a.length).toBe(b.length);
          expect(b.length).toBe(c.length);
          expect(b[0] - a[0]).toBeCloseTo(c[0] - b[0], 9);
          expect(b[0] - a[a.length - 1]).toBeCloseTo((plan!.g + 1) / nadai, 9);
        }
      }
    }
  });

  it('the percussion player lands its tihai on the next section\'s sama', () => {
    let landed = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const ctx = ctxFor(seed);
      const part = composePart(ctx, settings('perc', seed, { complexity: 0.8, intensity: 0.8 }));
      for (const f of part.fills) {
        if (!beatInfo(ctx, f.to).isSama) continue;
        expect(part.hits.some((h) => h.t === f.to), `seed ${seed} at ${f.to}`).toBe(true);
        landed++;
      }
    }
    expect(landed).toBeGreaterThan(20);
  });

  it('fills occur only in the last bar before a section change', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const ctx = ctxFor(seed);
      const starts = ctx.sections.slice(1).map((s) => s.start);
      for (const id of ['drums', 'perc', 'fills'] as ComposerId[]) {
        const part = composePart(ctx, settings(id, seed, { complexity: (seed % 4) / 3, intensity: 0.9 }));
        for (const f of part.fills) {
          expect(starts.some((t) => Math.abs(f.to - t) < 1e-6 && f.from >= t - Math.max(fillBar(ctx), ctx.tala.beats) - 1e-6), `${id} seed ${seed} fill ${f.from}-${f.to}`).toBe(true);
        }
        if (id === 'drums') {
          for (const h of part.hits.filter((x) => x.s === 'tom' || x.s === 'tom_hi')) {
            if (part.style === 'epic') continue;
            check(part.fills.some((f) => h.t >= f.from - 0.05 && h.t < f.to), () => `drum fill stroke outside a fill at ${h.t}`);
          }
        }
      }
    }
  });

  it('humanising is seeded and never moves a protected sama', () => {
    const items = [{ t: 0, v: 0.8 }, { t: 0.5, v: 0.6 }, { t: 1.25, v: 0.5 }];
    const a = humanise(items, GROOVES.swing16, 1, new Rng(3), (t) => t === 0);
    expect(humanise(items, GROOVES.swing16, 1, new Rng(3), (t) => t === 0)).toEqual(a);
    expect(a[0].t).toBe(0);
    expect(a[1].t).not.toBe(0.5);
  });
});

describe('levels', () => {
  it('Simple is a fixed pattern: the same part for every seed', () => {
    for (const id of COMPOSER_IDS) {
      const ctx = ctxFor(5);
      const a = composePart(ctx, settings(id, 1, { level: 'simple' }));
      const b = composePart(ctx, settings(id, 999, { level: 'simple' }));
      expect(hashPart(b), id).toBe(hashPart(a));
    }
  });

  it('Expert scores at least as well as Musical on 100 seeds; Creative picks a different part some of the time', () => {
    for (const id of ['melody', 'bass', 'keys', 'drums'] as ComposerId[]) {
      let better = 0, differs = 0;
      for (let seed = 1; seed <= 100; seed++) {
        const ctx = ctxFor(seed);
        const m = composePart(ctx, settings(id, seed, { level: 'musical' }));
        const e = composePart(ctx, settings(id, seed, { level: 'expert' }));
        if (evalScorer(e, ctx) >= evalScorer(m, ctx) - 1e-12) better++;
        if (seed <= 20 && partDistance(composePart(ctx, settings(id, seed, { level: 'creative' })), m) > 0) differs++;
      }
      expect(better, id).toBeGreaterThanOrEqual(90);
      expect(differs, id).toBeGreaterThan(0);
    }
  });

  it('child seeds differ from each other and from the seed', () => {
    const seen = new Set<number>([42]);
    for (let i = 0; i < 50; i++) seen.add(childSeed(42, i));
    expect(seen.size).toBe(51);
  });
});

describe('determinism and fingerprints (composer version 3)', () => {
  it('same seed, context and version give the same part; another seed gives another', () => {
    for (const id of COMPOSER_IDS) {
      const ctx = ctxFor(8);
      for (const level of ['musical', 'expert', 'creative'] as Level[]) {
        const a = composePart(ctx, settings(id, 11, { level }));
        const b = composePart(ctx, settings(id, 11, { level }));
        expect(hashPart(b), `${id}/${level}`).toBe(hashPart(a));
      }
      expect(hashPart(composePart(ctx, settings(id, 12))), id).not.toBe(hashPart(composePart(ctx, settings(id, 11))));
    }
  });

  // Composer version 3 is frozen (CLAUDE.md §2.3): these hashes must never change. Version 4 (Phase 17) has its own
  // fingerprints in tests/composer4.test.ts, and version 3 keeps its code path.
  it('fingerprints every player and style (2 seeds each)', () => {
    expect(COMPOSER_VERSION).toBeGreaterThanOrEqual(3);
    const out: Record<string, string> = {};
    for (const id of COMPOSER_IDS) {
      for (const st of COMPOSERS[id].styles) {
        for (const seed of [1, 2]) out[`${id}/${st.id}/${seed}`] = hashPart(composePart(ctxFor(seed + 20), settings(id, seed, { style: st.id, complexity: 0.6, intensity: 0.7, version: 3 })));
      }
    }
    expect(out).toMatchInlineSnapshot(`
      {
        "bass/gongan/1": "1e2fd5f0cdf23f",
        "bass/gongan/2": "11147746212b4a",
        "bass/kuthu/1": "00dfc0e9a7295a",
        "bass/kuthu/2": "14e0ff45e66668",
        "bass/player/1": "00960669b5c889",
        "bass/player/2": "0470cc3e81c505",
        "bass/pulse/1": "05ef091931821e",
        "bass/pulse/2": "0fd09f4afb81cf",
        "bass/root/1": "1f40d1579a20d3",
        "bass/root/2": "0063ecde2c0dde",
        "bass/syncopated/1": "06431562bf254b",
        "bass/syncopated/2": "1cf7d43b512721",
        "bass/walking/1": "0cdf3ed963c578",
        "bass/walking/2": "14f7aad7fe2a3d",
        "counter/answer/1": "0d5f2acf6f15e5",
        "counter/answer/2": "103f566e301ff4",
        "counter/heterophony/1": "0d5f2acf6f15e5",
        "counter/heterophony/2": "103f566e301ff4",
        "counter/line/1": "0871d6de9fe3d4",
        "counter/line/2": "16a2d0b87ba11a",
        "counter/response/1": "0af6e1115a8ce0",
        "counter/response/2": "05ae76ad8c3306",
        "drums/epic/1": "047f1e78372408",
        "drums/epic/2": "044401a8ce0c9a",
        "drums/house/1": "1593b5074a830e",
        "drums/house/2": "1a5d8f1d82f5de",
        "drums/kuthu/1": "19578c8eb5199e",
        "drums/kuthu/2": "02d6eb2574d6ed",
        "drums/lofi/1": "094c2b54ac5a1a",
        "drums/lofi/2": "136d4e36a484f3",
        "drums/pop/1": "15d1bfae1a3d11",
        "drums/pop/2": "0ec984ece249e1",
        "drums/rock/1": "174b2be3cb1fad",
        "drums/rock/2": "0cbae59bdc850b",
        "drums/soft/1": "12fd0a3eed6a38",
        "drums/soft/2": "18cd39b2d1d556",
        "drums/trap/1": "0f0286741b6fe3",
        "drums/trap/2": "068ad10a6c9742",
        "fills/electronic/1": "12a0218a4b98e3",
        "fills/electronic/2": "141a05cec14a37",
        "fills/epic/1": "072403da1a8841",
        "fills/epic/2": "03734b5a52ac78",
        "fills/folk/1": "123829706c6ef1",
        "fills/folk/2": "13f52ec766eb45",
        "fills/kit/1": "1d73b20c15fed5",
        "fills/kit/2": "06cb17f35d06fa",
        "guitar/picking/1": "0775e739e52eb0",
        "guitar/picking/2": "11ab3a8ab0081d",
        "guitar/strum/1": "1ec068e543c1c6",
        "guitar/strum/2": "1cc75e2a414e36",
        "hook/aaa-resolve/1": "01c3250644eca4",
        "hook/aaa-resolve/2": "122501b086bbd4",
        "hook/call-response/1": "174e715f6617a1",
        "hook/call-response/2": "1d291e10198f86",
        "hook/chant/1": "16eca81ffb2be4",
        "hook/chant/2": "10c46109765b8b",
        "hook/heterophony/1": "17705f6abc093f",
        "hook/heterophony/2": "0ca5fb6478eb3a",
        "hook/loop4/1": "17705f6abc093f",
        "hook/loop4/2": "0ca5fb6478eb3a",
        "hook/motif/1": "064c56ab1730f7",
        "hook/motif/2": "191b74cfa5494f",
        "keys/bonang/1": "16f7c63b876a61",
        "keys/bonang/2": "1d93ed89be5a62",
        "keys/pad/1": "0d2b99d13d6c20",
        "keys/pad/2": "196d63b313a7f1",
        "keys/player/1": "0514b1f83e1fdb",
        "keys/player/2": "04489679041572",
        "melody/balungan/1": "0f48d752812ea6",
        "melody/balungan/2": "11b7b766e8797e",
        "melody/call/1": "18ca70e668c597",
        "melody/call/2": "1fa0c7e85c2132",
        "melody/fast/1": "0ffc9f569fccd1",
        "melody/fast/2": "03a8bda6158845",
        "melody/film/1": "134f892aab390d",
        "melody/film/2": "19977eeb98794c",
        "melody/folk/1": "134f892aab390d",
        "melody/folk/2": "19977eeb98794c",
        "melody/kriti/1": "12ec3e0ee9a48a",
        "melody/kriti/2": "13c5803540099c",
        "melody/lyrical/1": "10d81dc013c55e",
        "melody/lyrical/2": "001046c4e50ff2",
        "melody/melisma/1": "0da96a99316cdc",
        "melody/melisma/2": "01851b20434697",
        "melody/sayr/1": "130947d69ca56b",
        "melody/sayr/2": "1ee4a8f8e3511c",
        "perc/folk/1": "127a117229cd1c",
        "perc/folk/2": "0f3d0ca7292305",
        "perc/iqa/1": "02812afd835d25",
        "perc/iqa/2": "1a4e41c1ca6b56",
        "perc/kendang/1": "1f56345d5e03fa",
        "perc/kendang/2": "1c2f37a53fecc9",
        "perc/kuthu68/1": "0403e428da246c",
        "perc/kuthu68/2": "15eddaca37a277",
        "perc/melam/1": "15a90ad831e961",
        "perc/melam/2": "000955babd1ead",
        "perc/mridangam/1": "0e84147b938920",
        "perc/mridangam/2": "10bdee42fa826c",
        "perc/tabla/1": "121531b1edcb15",
        "perc/tabla/2": "057247d1c8314a",
        "strings/section/1": "11f2f6e7ff012c",
        "strings/section/2": "1930e946e4a158",
        "strings/swell/1": "029d3042604c61",
        "strings/swell/2": "0096b28e911cf5",
      }
    `);
  });
});

describe('range regeneration', () => {
  it('rewriting bars 9-16 leaves every other bar unchanged and joins smoothly', () => {
    for (const id of ['melody', 'bass', 'keys', 'drums', 'perc'] as ComposerId[]) {
      for (let seed = 1; seed <= 10; seed++) {
        const ctx = ctxFor(seed + 40);
        const bar = 4;
        const from = 8 * bar, to = 16 * bar;
        if (ctx.length < to + bar) continue;
        const old = composePart(ctx, settings(id, seed));
        const next = regenerateRange(ctx, settings(id, seed + 1000), old, from, to);
        const barHash = (p: TrackPart, b: number) => hashPart({ ...p, notes: p.notes.filter((n) => n.t >= b * bar && n.t < (b + 1) * bar), hits: p.hits.filter((h) => h.t >= b * bar && h.t < (b + 1) * bar) });
        for (let b = 0; b * bar < ctx.length; b++) {
          if (b >= 8 && b < 16) continue;
          check(barHash(next, b) === barHash(old, b), () => `${id} seed ${seed} bar ${b + 1} changed outside the range`);
        }
        expect(hashPart(next), `${id} seed ${seed}`).not.toBe(hashPart(old));
        if (COMPOSERS[id].mono) {
          const g = new Grammar(getRaga(ctx.raga), -36, 36);
          const before = old.notes.filter((n) => n.t < from).sort((a, b) => a.t - b.t).pop();
          const first = next.notes.filter((n) => n.t >= from && n.t < to).sort((a, b) => a.t - b.t)[0];
          if (before && first) expect(g.steps(before.p, first.p), `${id} seed ${seed}`).toBeLessThanOrEqual(2);
          const ns = [...next.notes].sort((a, b) => a.t - b.t);
          for (let k = 1; k < ns.length; k++) expect(ns[k - 1].t + ns[k - 1].d <= ns[k].t + 1e-6).toBe(true);
        }
      }
    }
  });
});

describe('players in a project', () => {
  it('stores player settings that parse back, dropping unknown keys and bad values', () => {
    const s = settings('keys', 5, { locked: true, level: 'expert' });
    expect(parsePlayer(JSON.parse(JSON.stringify({ ...s, extra: 1 })))).toEqual(s);
    expect(parsePlayer({ ...s, composer: 'banjo' })).toBeNull();
    expect(parsePlayer({ ...s, complexity: 'high' })).toBeNull();
    expect(parsePlayer({ ...s, level: 'genius' })?.level).toBe('musical');
    expect(parsePlayer({ ...s, intensity: 7 })?.intensity).toBe(1);
  });

  it('runs jobs with melody first, so the counter-melody answers the new tune', () => {
    const ctx = { ...ctxFor(6), melodyGuide: undefined };
    const res = runJobs(ctx, [
      { id: 'c', settings: settings('counter', 3) },
      { id: 'm', settings: settings('melody', 3) },
    ]);
    expect(res.map((r) => r.id)).toEqual(['c', 'm']);
    const solo = composePart(ctx, settings('counter', 3));
    const guided = composePart({ ...ctx, melodyGuide: res[1].part.notes }, settings('counter', 3));
    expect(hashPart(res[0].part)).toBe(hashPart(guided));
    expect(hashPart(res[0].part)).not.toBe(hashPart(solo));
  });
});
