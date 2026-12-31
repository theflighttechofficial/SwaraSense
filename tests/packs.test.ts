// Phase 7d: Kannada and Hindi film profiles and the first world packs (amapiano, K-pop structure, Hindustani basics);
// Phase 15: the maqam and gamelan packs (their scales, rhythms and tunings are checked in tests/world15.test.ts),
// FEATURES.md F7.3 and the F15.2 pack template. Each pack: its scales and rhythm cycles are right, at least three
// profiles, and the property checks every player-built profile passes.
import { describe, expect, it } from 'vitest';
import { quietSpans } from '../src/compose/arrange';
import { COMPOSERS } from '../src/compose/composers';
import { validateContext } from '../src/compose/context';
import { composePart } from '../src/compose/levels';
import { contextFromProfile, playersFor, PROFILE_BY_ID, PROFILES, validateProfile } from '../src/compose/styles';
import { PACKS } from '../src/compose/styles/packs';
import { TALAS } from '../src/generate/rhythm';
import { projectFromProfile } from '../src/studio/fromProfile';
import { getPreset } from '../src/studio/instruments/presets';
import { GLOSSARY_BY_KEY } from '../src/theory/glossary';
import { getRaga, isRagaId } from '../src/theory/ragas';
import { THAATS } from '../src/theory/thaats';
import { check } from './util/check';

const EPS = 1e-6;
const KNOWN_HITS = new Set(['kick', 'snare', 'clap', 'hat', 'ohat', 'sub808', 'shaker', 'parai', 'thavil_bass', 'thavil_stick', 'boom', 'taiko',
  'tom_hi', 'tom', 'rim', 'snap', 'crackle', 'crash', 'riser', 'impact', 'tha', 'ka', 'dhi', 'nam', 'thom', 'dhin', 'na', 'ke', 'dhinT', 'tin', 'ge', 'dha',
  'urumi', 'chenda', 'chenda_low', 'ilathalam', 'ilathalam_closed', 'dum', 'riq', 'sagat', 'tak', 'dah', 'tung', 'ket', 'kecrek']);
const profilesOf = (group: string) => PROFILES.filter((p) => p.group === group);

describe('style packs', () => {
  it('every pack has at least three valid profiles inside its tempo range, talas and sounds', () => {
    expect(PACKS.map((p) => p.id)).toEqual(['kannada', 'hindi', 'amapiano', 'kpop', 'hindustani', 'maqam', 'gamelan']);
    for (const pack of PACKS) {
      const profs = profilesOf(pack.group);
      expect(profs.length, pack.id).toBeGreaterThanOrEqual(3);
      expect(pack.notes.length, pack.id).toBeGreaterThan(0);
      for (const r of pack.ragas) expect(isRagaId(r), `${pack.id} raga ${r}`).toBe(true);
      for (const t of pack.talas) expect(TALAS[t], `${pack.id} tala ${t}`).toBeDefined();
      for (const s of pack.sounds) expect(getPreset(s), `${pack.id} sound ${s}`).toBeDefined();
      for (const p of profs) {
        expect(validateProfile(p), p.id).toEqual([]);
        expect(p.legacy, p.id).toBeUndefined();
        expect(p.notes?.length, `${p.id} lists its assumptions`).toBeGreaterThan(0);
        expect(p.tempo.min >= pack.tempo[0] && p.tempo.max <= pack.tempo[1], `${p.id} tempo ${p.tempo.min}-${p.tempo.max}`).toBe(true);
        for (const t of p.meter.talas) expect(pack.talas, `${p.id} tala ${t}`).toContain(t);
        for (const s of Object.values(p.players)) expect(getPreset(s!.instrument), `${p.id} ${s!.instrument}`).toBeDefined();
      }
    }
  });

  // 10 seeds x 15 profiles x every player, on the pack's own scales: the same checks as the South Indian set
  it('property: every player of every pack profile stays in the scale, the range, the song and its sections', () => {
    for (const pack of PACKS) {
      for (const prof of profilesOf(pack.group)) {
        for (let seed = 1; seed <= 10; seed++) {
          const ctx = contextFromProfile(prof, { seed, raga: pack.ragas[seed % pack.ragas.length], form: seed % 2 === 0 && prof.forms.length > 1 ? 1 : 0 });
          expect(validateContext(ctx), prof.id).toEqual([]);
          const raga = getRaga(ctx.raga).notes;
          let wrote = 0;
          for (const s of playersFor(prof, seed, seed % 5 === 0 ? 'expert' : 'musical')) {
            const info = COMPOSERS[s.composer];
            const part = composePart(ctx, s);
            const tag = `${prof.id} seed ${seed} ${s.composer}/${s.style}`;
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
          expect(wrote, `${prof.id} seed ${seed}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('every pack profile builds a Studio project on its presets', () => {
    for (const pack of PACKS) for (const prof of profilesOf(pack.group)) {
      const p = projectFromProfile(prof, { seed: 5, raga: pack.ragas[0] });
      expect(p.tracks.length, prof.id).toBeGreaterThanOrEqual(3);
      expect(p.tracks.some((t) => t.regions.some((r) => (r.notes?.length ?? 0) + (r.hits?.length ?? 0) > 0)), prof.id).toBe(true);
    }
  });
});

describe('Hindustani basics', () => {
  it('the ten thaats have the notes of their melakartas, all different, each with Sa and Pa', () => {
    expect(THAATS.map((t) => t.name)).toEqual(['Bilaval', 'Khamaj', 'Kafi', 'Asavari', 'Bhairavi', 'Bhairav', 'Kalyan', 'Marwa', 'Purvi', 'Todi']);
    for (const t of THAATS) {
      expect(getRaga(t.raga).notes, t.name).toEqual(t.notes);
      expect(t.notes.length).toBe(7);
      expect(t.notes).toContain(0);
      expect(t.notes).toContain(7);
    }
    expect(new Set(THAATS.map((t) => t.notes.join())).size).toBe(10);
    // Bilaval is the major scale, Kalyan raises Ma, Bhairavi flattens Ri, Ga, Dha and Ni
    expect(THAATS[0].notes).toEqual([0, 2, 4, 5, 7, 9, 11]);
    expect(THAATS[6].notes).toEqual([0, 2, 4, 6, 7, 9, 11]);
    expect(THAATS[4].notes).toEqual([0, 1, 3, 5, 7, 8, 10]);
  });

  it('teentaal is 16 counts in 4+4+4+4 with khali on 9; rupak is 7 counts in 3+2+2 starting on khali', () => {
    const tt = TALAS.teentaal;
    expect(tt.beats).toBe(16);
    expect(tt.groups).toEqual([4, 4, 4, 4]);
    expect(tt.angas.length).toBe(16);
    expect([0, 4, 8, 12].map((i) => tt.angas[i])).toEqual(['clap', 'clap', 'wave', 'clap']);
    expect(tt.angas.filter((a) => a !== '-').length).toBe(4);
    const rp = TALAS.rupak;
    expect(rp.beats).toBe(7);
    expect(rp.groups).toEqual([3, 2, 2]);
    expect([0, 3, 5].map((i) => rp.angas[i])).toEqual(['wave', 'clap', 'clap']);
    expect(TALAS.keherwa.beats).toBe(8);
    for (const k of ['thaat', 'teentaal', 'rupak', 'mukhda', 'alap', 'logdrum']) expect(GLOSSARY_BY_KEY[k], k).toBeDefined();
  });

  it('alap, jor and jhala get faster stage by stage, the tabla waits for the gat, and the tala is teentaal', () => {
    const prof = PROFILE_BY_ID.hindustaniAlapJorJhala;
    const ctx = contextFromProfile(prof, { seed: 1, raga: 'kalyani' });
    expect(ctx.tala.id).toBe('teentaal');
    expect(ctx.tala.beats).toBe(16);
    const [alap, jor, jhala, gat] = ctx.sections;
    expect([alap.name, jor.name, jhala.name, gat.name]).toEqual(['Alap', 'Jor', 'Jhala', 'Gat']);
    const bpmAt = (beat: number) => { let b = ctx.tempo.bpm; for (const m of ctx.tempo.map ?? []) if (m.beat <= beat + EPS) b = m.bpm; return b; };
    expect(bpmAt(jor.end)).toBeGreaterThan(bpmAt(alap.end));
    expect(bpmAt(jhala.end)).toBeGreaterThan(bpmAt(jor.end));
    const tabla = composePart(ctx, playersFor(prof, 1).find((s) => s.composer === 'perc')!);
    expect(tabla.hits.some((h) => h.t < gat.start - EPS)).toBe(false);
    expect(tabla.hits.some((h) => h.t >= gat.start)).toBe(true);
    // every section is whole cycles of teentaal
    for (const s of ctx.sections) expect((s.end - s.start) % 16, s.name).toBe(0);
  });
});

describe('Hindi film, Kannada film, amapiano and K-pop', () => {
  it('Hindi songs alternate mukhda and antara, on dholak or dhol, and one has the harmonium', () => {
    for (const p of profilesOf('Hindi film')) {
      const names = p.forms[0].sections.map((s) => s.name);
      expect(names.filter((n) => n === 'Mukhda').length, p.id).toBeGreaterThanOrEqual(3);
      expect(names.filter((n) => n.startsWith('Antara')).length, p.id).toBeGreaterThanOrEqual(2);
      const first = names.indexOf('Mukhda');
      expect(names.slice(first).find((n) => n.startsWith('Antara') || n === 'Mukhda'), p.id).toBe('Mukhda');
    }
    expect(profilesOf('Hindi film').filter((p) => p.players.perc?.instrument === 'kit.bollywood').length).toBeGreaterThanOrEqual(2);
    expect(profilesOf('Hindi film').some((p) => Object.values(p.players).some((s) => s?.instrument === 'ind.harmonium'))).toBe(true);
  });

  it('Kannada profiles: three styles in the South Indian film form, listed for the wizard', async () => {
    const { WIZARD_SCENES, sceneProfiles } = await import('../src/theory/feel');
    expect(profilesOf('Kannada film').map((p) => p.id)).toEqual(['kannadaMelody', 'kannadaMass', 'kannadaFolk']);
    for (const s of WIZARD_SCENES) for (const id of [...sceneProfiles(s, 'kannada'), ...sceneProfiles(s, 'hindi'), ...sceneProfiles(s, 'instrumental')]) expect(PROFILE_BY_ID[id], `${s.id} ${id}`).toBeDefined();
    expect(sceneProfiles(WIZARD_SCENES.find((s) => s.id === 'hero')!, 'kannada')[0]).toBe('kannadaMass');
    expect(sceneProfiles(WIZARD_SCENES.find((s) => s.id === 'romance')!, 'hindi')[0]).toBe('hindiRomantic');
  });

  it('amapiano: 110-115 BPM, a log-drum bass, and the timekeeper on the offbeats', () => {
    for (const p of profilesOf('World: Amapiano')) {
      expect(p.tempo.min).toBeGreaterThanOrEqual(110);
      expect(p.tempo.max).toBeLessThanOrEqual(115);
      expect(p.players.bass?.instrument, p.id).toBe('bass.logdrum');
      for (let seed = 1; seed <= 5; seed++) {
        const ctx = contextFromProfile(p, { seed, raga: 'kharaharapriya' });
        const drums = composePart(ctx, playersFor(p, seed).find((s) => s.composer === 'drums')!);
        const keep = drums.hits.filter((h) => h.s === 'hat' || h.s === 'ohat' || h.s === 'shaker');
        const off = keep.filter((h) => Math.abs(((h.t % 1) + 1) % 1 - 0.5) < 0.1);
        expect(off.length, `${p.id} seed ${seed}: ${off.length} of ${keep.length} on the offbeat`).toBeGreaterThan(0);
        expect(off.length / keep.length, `${p.id} seed ${seed}`).toBeGreaterThanOrEqual(0.4);
      }
    }
    const log = getPreset('bass.logdrum')!;
    expect(log.engine).toBe('synth');
    expect(log.roles).toContain('bass');
  });

  it('K-pop: verse, pre-chorus, chorus, a dance break and a bridge before the last chorus', () => {
    for (const p of profilesOf('World: K-pop')) {
      const names = p.forms[0].sections.map((s) => s.name.replace(/ \d$/, ''));
      const at = (n: string) => names.indexOf(n);
      expect(at('Verse') >= 0 || at('Rap verse') >= 0, p.id).toBe(true);
      expect(at('Pre-chorus'), p.id).toBeLessThan(at('Chorus'));
      expect(at('Chorus'), p.id).toBeLessThan(at('Bridge'));
      expect(at('Bridge'), p.id).toBeLessThan(at('Last chorus'));
      if (p.id !== 'kpopBallad') expect(at('Dance break'), p.id).toBeGreaterThan(at('Chorus'));
      const last = p.forms[0].sections.find((s) => s.name === 'Last chorus')!;
      expect(last.energy).toBe(Math.max(...p.forms[0].sections.map((s) => s.energy)));
    }
  });
});
