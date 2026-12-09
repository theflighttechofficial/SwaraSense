// SwaraSense 2.0 Studio foundations: tempo and meter maps, schema 1 -> 2 migration, the drum kits and the
// instrument sample planner. Audio output of the live engine is checked separately in the browser (npm run test:audio).
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { compileEvents, projectEnd } from '../src/studio/compile';
import { importMidiInto, midiMaps, parseMidi, projectToMidi } from '../src/studio/exporter';
import { fingerprint, fingerprintDistance, rms } from '../src/studio/instruments/dsp';
import { resolvePatch, soundingPitch, trackSpecs } from '../src/studio/instruments/host';
import { getKit, KITS, LEGACY_FALLBACK, padFor } from '../src/studio/instruments/kits';
import { layerOf, pitchGroup, renderSpec, specKey, type DrumSpec } from '../src/studio/instruments/render';
import { blankProject, migrateProject, newTrack, SCHEMA, type Project, type Track } from '../src/studio/model';
import { MeterMap, TempoMap } from '../src/studio/tempo';

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('tempo map', () => {
  test('constant tempo', () => {
    const T = new TempoMap(120);
    expect(T.constant).toBe(true);
    close(T.secAt(8), 4);
    close(T.beatAt(4), 8);
    close(T.dur(3, 2), 1);
  });

  test('tempo jump', () => {
    const T = new TempoMap(120, [{ beat: 8, bpm: 60 }]);
    close(T.secAt(8), 4);
    close(T.secAt(10), 6);
    close(T.beatAt(6), 10);
    expect(T.bpmAt(7.9)).toBe(120);
    expect(T.bpmAt(8)).toBe(60);
  });

  test('tempo ramp is integrated exactly and inverts', () => {
    const T = new TempoMap(60, [{ beat: 4, bpm: 120, ramp: true }]);
    // beats 0..4 accelerate linearly 60 -> 120 bpm: t = 60/k ln(v1/v0), k = 15 bpm per beat
    close(T.secAt(4), (60 / 15) * Math.log(2), 1e-9);
    close(T.bpmAt(2), 90);
    for (const b of [0.5, 1, 2.25, 3.9, 4, 6, 11]) close(T.beatAt(T.secAt(b)), b, 1e-9);
    // after the ramp the tempo holds at 120
    close(T.dur(5, 2), 1, 1e-9);
  });
});

describe('meter map', () => {
  test('time-signature changes move bar lines and clicks', () => {
    const M = new MeterMap(4, 4, [{ bar: 2, num: 7, den: 8 }, { bar: 4, num: 3, den: 4 }]);
    expect(M.barStart(2)).toBe(8);
    expect(M.barStart(3)).toBe(11.5);
    expect(M.barStart(4)).toBe(15);
    expect(M.barStart(5)).toBe(18);
    expect(M.barAt(12).bar).toBe(3);
    const ticks = M.ticks(18);
    // 4 + 4 quarter clicks, 7 + 7 eighth clicks, 3 quarter clicks
    expect(ticks.length).toBe(4 + 4 + 7 + 7 + 3);
    expect(ticks.filter((t) => t.accent).map((t) => t.t)).toEqual([0, 4, 8, 11.5, 15]);
    expect(M.format(11.5)).toBe('4.1.1');
    expect(M.format(12)).toBe('4.2.1');
  });

  test('project end rounds up to the meter in force', () => {
    const p = blankProject();
    p.meterMap = [{ bar: 1, num: 3, den: 4 }];
    p.tracks[0].regions = [{ id: 'r', name: '', start: 0, length: 8.5, notes: [] }];
    // bars: 0..4 (4/4), then 3/4 bars at 4, 7, 10 -> 8.5 rounds to 10
    expect(projectEnd(p)).toBe(10);
    const clicks = compileEvents(p, { metronome: true, until: 10 }).filter((e) => e.kind === 'click');
    expect(clicks.length).toBe(4 + 3 + 3);
  });
});

describe('schema 1 (1.4.0) projects', () => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/project-1.4.0.swarastudio.json', import.meta.url), 'utf8'));
  const original = raw.project;

  test('open unchanged apart from the schema number', () => {
    const p = migrateProject(raw);
    expect(original.schema).toBe(1);
    expect(p.schema).toBe(SCHEMA);
    expect(p.bpm).toBe(original.bpm);
    expect(p.loop).toEqual(original.loop);
    expect(p.markers).toEqual(original.markers);
    expect(p.master).toEqual(original.master);
    expect(p.tracks.length).toBe(original.tracks.length);
    p.tracks.forEach((t, i) => {
      const o = original.tracks[i];
      expect(t.id).toBe(o.id);
      expect(t.instrument).toBe(o.instrument);
      expect(t.mix).toEqual(o.mix);
      expect(t.automation).toEqual(o.automation);
      expect(t.regions).toEqual(o.regions);
      // no 2.0 instrument: the track keeps playing its 1.4.0 voice
      expect(t.patch).toBeUndefined();
      expect(t.inserts).toBeUndefined();
    });
    expect(p.tempoMap).toBeUndefined();
    expect(p.meterMap).toBeUndefined();
    expect(p.buses).toBeUndefined();
  });

  test('migration is idempotent (a saved 2.0 file reopens identically)', () => {
    const once = migrateProject(raw);
    const twice = migrateProject(JSON.parse(JSON.stringify(once)));
    expect(twice).toEqual(once);
  });

  test('legacy tracks resolve to the 1.4.0 engines', () => {
    const p = migrateProject(raw);
    const engines = p.tracks.map((t) => resolvePatch(t).engine);
    expect(engines).toEqual(['classic', 'classic', 'classic', 'classic', 'classic', 'classic-drums', 'classic']);
    expect(resolvePatch(p.tracks[0]).params.voice).toBe('nadaswaram');
    // legacy instruments need no rendered samples
    for (const t of p.tracks) expect(trackSpecs(t, 277.18)).toEqual([]);
  });

  test('the same events are scheduled as in 1.4.0 (constant tempo, 4/4)', () => {
    const p = migrateProject(raw);
    const ev = compileEvents(p, { metronome: true, until: 64 });
    const clicks = ev.filter((e) => e.kind === 'click');
    expect(clicks.length).toBe(64);
    expect(clicks.filter((c) => c.kind === 'click' && c.accent).length).toBe(16);
    expect(projectEnd(p)).toBe(projectEnd(original as Project));
  });

  test('schema 2 fields survive a round trip and junk is dropped', () => {
    const p = blankProject();
    p.tempoMap = [{ beat: 16, bpm: 90, ramp: true }];
    p.meterMap = [{ bar: 4, num: 6, den: 8 }];
    p.tracks[0].patch = { id: 'f.piano', engine: 'piano', name: 'Grand', params: { bright: 0.7, body: 'x' } };
    p.tracks[0].sends = [{ bus: 'b1', level: 0.4 }];
    const back = migrateProject(JSON.parse(JSON.stringify({ ...p, tempoMap: [...p.tempoMap, { beat: 'x', bpm: 2 }] })));
    expect(back.tempoMap).toEqual(p.tempoMap);
    expect(back.meterMap).toEqual(p.meterMap);
    expect(back.tracks[0].patch).toEqual(p.tracks[0].patch);
    expect(back.tracks[0].sends).toEqual(p.tracks[0].sends);
  });
});

describe('drum kits', () => {
  test('pad ids and MIDI notes are unique inside each kit', () => {
    for (const k of KITS) {
      expect(new Set(k.pads.map((p) => p.id)).size).toBe(k.pads.length);
      expect(new Set(k.pads.map((p) => p.note)).size).toBe(k.pads.length);
    }
  });

  test('1.4.0 stroke names find a pad on matching kits', () => {
    const studio = getKit('studio');
    for (const s of ['kick', 'snare', 'hat', 'ohat', 'clap', 'shaker', 'rim', 'tom', 'tom_hi', 'crash', 'sub808', 'snap', 'tamb']) expect(padFor(studio, s), s).not.toBeNull();
    const carnatic = getKit('carnatic');
    for (const s of ['thom', 'gumki', 'tha', 'ka', 'nam', 'dhi', 'chapu', 'dhin', 'gha', 'gha_low', 'kanjira']) expect(padFor(carnatic, s)?.id, s).toBeTruthy();
    expect(padFor(getKit('hindustani'), 'dha')?.id).toBe('dha');
    expect(padFor(getKit('tamilfolk'), 'kick')?.id).toBe('thavil_bass');
    // a riser on a kit without effects stays silent rather than playing something unrelated
    expect(padFor(studio, 'riser')).toBeNull();
    // every fallback target is a known stroke or pad
    const known = new Set([...Object.keys(LEGACY_FALLBACK), ...KITS.flatMap((k) => k.pads.map((p) => p.id))]);
    for (const list of Object.values(LEGACY_FALLBACK)) for (const id of list) expect(known.has(id), id).toBe(true);
  });

  const drumTrack = (kit: string, hits: [string, number][]): Track => {
    const t = newTrack('drums', 'Drums', 0);
    t.patch = { id: `kit.${kit}`, engine: 'drumkit', name: kit, params: { kit } };
    t.regions = [{ id: 'r', name: '', start: 0, length: 16, hits: hits.map(([s, v], i) => ({ t: i * 0.25, s, v })) }];
    return t;
  };

  test('every pad of every kit renders a sound', () => {
    for (const k of KITS) {
      const specs = trackSpecs(drumTrack(k.id, k.pads.map((p) => [p.id, 0.8] as [string, number])), 261.63);
      expect(specs.length).toBe(k.pads.length);
      for (const s of specs) {
        const buf = renderSpec(s);
        expect(buf.length, specKey(s)).toBeGreaterThan(100);
        let finite = true;
        for (let i = 0; i < buf.length; i += 7) if (!Number.isFinite(buf[i])) { finite = false; break; }
        expect(finite).toBe(true);
        // risers build up from silence, so look at the loudest of the attack and the whole sample
        expect(Math.max(rms(buf, 0, Math.min(buf.length, 4410)), rms(buf)), specKey(s)).toBeGreaterThan(0.005);
      }
    }
  });

  test('kits are not renamed copies: the same pad sounds different across kits', () => {
    const kickOf = (kit: string) => renderSpec(trackSpecs(drumTrack(kit, [['kick', 0.8]]), 261.63)[0]);
    const kicks = ['studio', 'rock', 'jazz', 'analog', 'dance', 'trap', 'lofi', 'house', 'cinematic', 'orchestral'].map((k) => fingerprint(kickOf(k)));
    for (let i = 0; i < kicks.length; i++) for (let j = i + 1; j < kicks.length; j++) expect(fingerprintDistance(kicks[i], kicks[j]), `${i}-${j}`).toBeGreaterThan(0.04);
  });

  test('round robins follow repetition and velocity layers follow dynamics', () => {
    const specs = trackSpecs(drumTrack('studio', [['snare', 0.8], ['snare', 0.82], ['snare', 0.9], ['snare', 0.85], ['snare', 0.81], ['snare', 0.2], ['kick', 0.9]]), 261.63) as DrumSpec[];
    const snareHard = specs.filter((s) => s.layers[0].model === 'snare' && s.vel > 0.9);
    const snareSoft = specs.filter((s) => s.layers[0].model === 'snare' && s.vel < 0.4);
    expect(snareHard.map((s) => s.rr).sort()).toEqual([0, 1, 2, 3]);
    expect(snareSoft.length).toBe(1);
    expect(specs.filter((s) => s.layers[0].model === 'kick').length).toBe(1);
  });

  test('tonic-tuned drums re-render when Sa changes, others do not', () => {
    const t = drumTrack('carnatic', [['nam', 0.8], ['gha', 0.8]]);
    const a = trackSpecs(t, 261.63).map(specKey);
    const b = trackSpecs(t, 293.66).map(specKey);
    expect(a[0]).not.toBe(b[0]);
    expect(a[1]).toBe(b[1]);
  });
});

describe('rendered instrument planning', () => {
  test('pitch groups and layers', () => {
    expect(pitchGroup('piano', 60)).toEqual({ root: 60, shift: 0 });
    expect(pitchGroup('piano', 61)).toEqual({ root: 60, shift: 1 });
    expect(pitchGroup('pluck', 61)).toEqual({ root: 61, shift: 0 });
    expect([0.1, 0.45, 0.5, 0.78, 0.8, 1].map(layerOf)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  test('a piano part asks only for the samples it uses', () => {
    const t = newTrack('instrument', 'Piano', 0);
    t.patch = { id: 'f.grand', engine: 'piano', name: 'Grand', params: { bright: 0.6 } };
    t.regions = [{ id: 'r', name: '', start: 0, length: 8, notes: [
      { t: 0, d: 1, p: 60, v: 0.7 }, { t: 1, d: 1, p: 61, v: 0.7 }, { t: 2, d: 1, p: 60, v: 0.7 }, { t: 3, d: 1, p: 67, v: 0.3 },
      { t: 9, d: 1, p: 90, v: 0.7 }, // outside the region: hidden, not rendered
    ] }];
    const specs = trackSpecs(t, 261.63);
    // 60 and 61 share the 60 group (3 notes -> 2 round robins); 67 is soft (1 note)
    expect(specs.map((s) => (s.kind === 'drum' ? '' : `${s.midi}/${s.vel}`)).sort()).toEqual(['60/0.62', '60/0.62', '66/0.3']);
    expect(new Set(specs.map(specKey)).size).toBe(3);
    expect(soundingPitch({ transpose: -10 }, 60)).toBe(50);
    // 'octave' is the pluck renderer's octave course (12-string), not a transposition
    expect(soundingPitch({ octave: 1 }, 60)).toBe(60);
  });

  test('changing a sound-shaping parameter changes the sample key; unrelated ones do not', () => {
    const mk = (params: Record<string, number | string>) => {
      const t = newTrack('instrument', 'Gtr', 0);
      t.patch = { id: 'g', engine: 'pluck', name: 'Guitar', params };
      t.regions = [{ id: 'r', name: '', start: 0, length: 4, notes: [{ t: 0, d: 1, p: 52, v: 0.7 }] }];
      return specKey(trackSpecs(t, 261.63)[0]);
    };
    expect(mk({ body: 'steel' })).not.toBe(mk({ body: 'nylon' }));
    expect(mk({ body: 'steel' })).toBe(mk({ body: 'steel', poly: 8, release: 0.3 }));
  });
});

describe('MIDI tempo and meter maps', () => {
  test('tempo changes and time signatures survive export and import', async () => {
    const p = blankProject();
    p.bpm = 96;
    p.timeSig = { num: 3, den: 4 };
    p.tempoMap = [{ beat: 12, bpm: 120 }, { beat: 30, bpm: 72.5 }];
    p.meterMap = [{ bar: 4, num: 7, den: 8 }, { bar: 6, num: 4, den: 4 }];
    p.tracks[0].regions = [{ id: 'r', name: '', start: 0, length: 40, notes: [{ t: 0, d: 1, p: 60, v: 0.8 }, { t: 33, d: 1, p: 62, v: 0.8 }] }];
    const bytes = new Uint8Array(await projectToMidi(p).arrayBuffer());
    const maps = midiMaps(parseMidi(bytes));
    expect(maps.bpm).toBe(96);
    expect(maps.timeSig).toEqual({ num: 3, den: 4 });
    expect(maps.tempoMap).toEqual(p.tempoMap);
    expect(maps.meterMap).toEqual(p.meterMap);
    // importing into an empty project adopts the maps; notes keep their beats
    const empty = blankProject();
    empty.tracks = empty.tracks.map((t) => ({ ...t, regions: [] }));
    const back = importMidiInto(empty, bytes, 'test');
    expect(back.tempoMap).toEqual(p.tempoMap);
    expect(back.meterMap).toEqual(p.meterMap);
    const notes = back.tracks.flatMap((t) => t.regions.flatMap((r) => r.notes ?? []));
    expect(notes.map((n) => n.t)).toEqual([0, 33]);
  });

  test('a tempo ramp is written as sixteenth-note steps', async () => {
    const p = blankProject();
    p.bpm = 60;
    p.tempoMap = [{ beat: 4, bpm: 120, ramp: true }];
    p.tracks[0].regions = [{ id: 'r', name: '', start: 0, length: 8, notes: [{ t: 0, d: 1, p: 60, v: 0.8 }] }];
    const m = parseMidi(new Uint8Array(await projectToMidi(p).arrayBuffer()));
    expect(m.tempos.length).toBe(16 + 1);
    // each step uses the tempo in the middle of its sixteenth: 60 + 15 bpm per beat x 0.125
    expect(m.tempos[0].bpm).toBeCloseTo(61.875, 1);
    expect(m.tempos[16]).toEqual({ beat: 4, bpm: 120 });
  });
});
