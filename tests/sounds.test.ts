// Phase 4: user presets in the track picker, zone re-spreading, root-note detection and the pad Tone control.
import { describe, expect, it } from 'vitest';
import { applyPick, auditionOf, CLASSIC_VOICES, pickerValue, rangeOf, soundEdited, soundName, sourceOf, type UserLookup } from '../src/studio/instruments/pick';
import { mapDrums, respread } from '../src/studio/library/automap';
import { detectRoot } from '../src/studio/library/pitch';
import { DRUM_MODELS, DRUM_TONE_MODELS, renderDrum } from '../src/studio/instruments/dsp';
import { newTrack, type Patch, type SampleZone } from '../src/studio/model';

const zone = (sample: string, name: string, root: number, extra: Partial<SampleZone> = {}): SampleZone => ({ sample, name, root, lo: root, hi: root, vlo: 1, vhi: 127, ...extra });

describe('user presets in the track picker', () => {
  const keys: Patch = { id: 'user.keys', engine: 'synth', name: 'My keys', params: { 'filter.cutoff': 900 } };
  const kit: Patch = { id: 'pack.p.1', engine: 'sampler', name: 'Tape kit', params: {}, zones: [zone('k', 'kick.wav', 36, { pad: 'kick', track: false }), zone('s', 'snare.wav', 38, { pad: 'snare', track: false })] };
  const lookup: UserLookup = (id) => (id === keys.id ? { patch: keys, kind: 'instrument', range: [40, 76] } : id === kit.id ? { patch: kit, kind: 'drums' } : undefined);

  it('chooses a user preset as a copy, on the right kind of track only', () => {
    const t = applyPick(newTrack('instrument', 'Lead', 0), 'u:user.keys', lookup);
    expect(t.patch).toEqual(keys);
    expect(t.patch).not.toBe(keys);
    expect(t.patch!.params).not.toBe(keys.params);
    expect(pickerValue(t, lookup)).toBe('u:user.keys');
    expect(pickerValue(t)).toBe('x:'); // without the library it shows as a custom sound, as before
    const drums = newTrack('drums', 'Drums', 1);
    expect(applyPick(drums, 'u:user.keys', lookup)).toBe(drums);
    expect(applyPick(drums, 'u:no.such', lookup)).toBe(drums);
    const k = applyPick(drums, 'u:pack.p.1', lookup);
    expect(k.patch!.zones).toEqual(kit.zones);
    expect(k.patch!.zones![0]).not.toBe(kit.zones![0]);
  });

  it('knows when a sound was edited away from its preset', () => {
    const t = applyPick(newTrack('instrument', 'Lead', 0), 'u:user.keys', lookup);
    expect(soundEdited(t, lookup)).toBe(false);
    const changed = { ...t, patch: { ...t.patch!, params: { 'filter.cutoff': 1200 } } };
    expect(soundEdited(changed, lookup)).toBe(true);
    // parameter order does not matter
    const same = { ...t, patch: { ...t.patch!, params: { ...t.patch!.params } } };
    expect(soundEdited(same, lookup)).toBe(false);
    const f = applyPick(newTrack('instrument', 'Piano', 0), 'p:piano.ballad');
    expect(soundEdited(f)).toBe(false);
    expect(sourceOf(f)?.name).toBe('Soft Ballad Grand');
    expect(soundEdited({ ...f, patch: { ...f.patch!, params: { ...f.patch!.params, bright: 0.9 } } })).toBe(true);
    // a sound whose preset is not in this library cannot be "edited"
    expect(soundEdited({ ...t, patch: { ...t.patch!, id: 'user.gone' } }, lookup)).toBe(false);
  });

  it('auditions user sounds in range and sampled kits on their first pad', () => {
    const t = applyPick(newTrack('instrument', 'Lead', 0), 'u:user.keys', lookup);
    expect(rangeOf(t, lookup)).toEqual([40, 76]);
    const m = auditionOf(t, 79, lookup) as number;
    expect(m).toBeGreaterThanOrEqual(40);
    expect(m).toBeLessThanOrEqual(76);
    const d = applyPick(newTrack('drums', 'D', 0), 'u:pack.p.1', lookup);
    expect(auditionOf(d, 60, lookup)).toBe('kick');
    const sampled = { ...newTrack('instrument', 'S', 0), patch: { id: 'sampler.new', engine: 'sampler', name: 'S', params: {}, zones: [zone('a', 'a', 48), zone('b', 'b', 72)] } };
    expect(rangeOf(sampled)).toEqual([41, 79]);
  });

  it('names what each track plays, for the mixer strips', () => {
    const t = applyPick(newTrack('instrument', 'Lead', 0), 'u:user.keys', lookup);
    expect(soundName(t, lookup)).toBe('My keys');
    expect(soundName({ ...t, patch: { ...t.patch!, params: { 'filter.cutoff': 1200 } } }, lookup)).toBe('My keys (edited)');
    expect(soundName(applyPick(newTrack('instrument', 'P', 0), 'p:piano.ballad'))).toBe('Soft Ballad Grand');
    expect(soundName(newTrack('instrument', 'Melody', 0, 'flute'))).toBe(CLASSIC_VOICES.find((v) => v.id === 'flute')!.name);
    expect(soundName(newTrack('drums', 'Drums', 1))).toBe('Classic percussion');
    expect(soundName(newTrack('audio', 'Vocal', 2))).toBe('Audio');
  });
});

describe('re-spreading sampler zones', () => {
  it('re-spreads from edited roots and keeps each zone’s own settings', () => {
    const zones = [zone('a', 'Piano_C3.wav', 48, { tune: -12, gain: -3, loop: true, loopStart: 0.5, loopEnd: 1.2 }), zone('b', 'Piano_C5.wav', 72, { pan: 0.3 })];
    const out = respread(zones).zones;
    expect(out.map((z) => [z.lo, z.hi])).toEqual([[0, 60], [61, 127]]);
    expect(out[0]).toMatchObject({ tune: -12, gain: -3, loop: true, loopStart: 0.5, loopEnd: 1.2 });
    expect(out[1].pan).toBe(0.3);
    // a root edited by hand wins over the note in the file name
    const moved = respread([zones[0], { ...zones[1], root: 84 }]).zones;
    expect(moved[1].root).toBe(84);
    expect(moved.map((z) => [z.lo, z.hi])).toEqual([[0, 66], [67, 127]]);
  });

  it('adds new files between existing zones and reports only the new ones', () => {
    const res = respread([zone('a', 'Piano_C3.wav', 48), zone('b', 'Piano_C5.wav', 72)], [{ sample: 'c', name: 'Piano_C4.wav' }]);
    expect(res.zones.map((z) => z.root)).toEqual([48, 60, 72]);
    expect(res.notes).toEqual([{ name: 'Piano_C4.wav', root: 60, how: 'name' }]);
    for (let k = 0; k < 128; k++) expect(res.zones.filter((z) => k >= z.lo && k <= z.hi)).toHaveLength(1);
  });

  it('puts unknown drum files on free notes when adding to a kit', () => {
    const { zones } = mapDrums([{ sample: 'x', name: 'Weird.wav' }, { sample: 'k', name: 'Kick 2.wav' }], [36, 37, 38]);
    expect(zones.find((z) => z.sample === 'x')!.lo).toBe(39);
    expect(zones.find((z) => z.sample === 'k')!.lo).toBe(36); // a second kick joins the first one as a round robin
  });
});

describe('root-note detection', () => {
  const tone = (hz: number, sec: number, sr: number, harmonics = [1, 0.5, 0.25]) =>
    Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => harmonics.reduce((a, h, k) => a + 0.3 * h * Math.sin((2 * Math.PI * hz * (k + 1) * i) / sr), 0) * Math.min(1, i / (0.01 * sr)));

  it('finds the note and how far off it is', () => {
    expect(detectRoot(tone(440, 1, 44100), 44100)).toMatchObject({ midi: 69, cents: 0 });
    expect(detectRoot(tone(261.63, 1, 48000), 48000)?.midi).toBe(60);
    const sharp = detectRoot(tone(440 * 2 ** (20 / 1200), 1, 44100), 44100)!;
    expect(sharp.midi).toBe(69);
    expect(sharp.cents).toBeGreaterThanOrEqual(17);
    expect(sharp.cents).toBeLessThanOrEqual(23);
    expect(detectRoot(tone(41.2, 1.5, 44100), 44100)?.midi).toBe(28); // low E on a bass
    expect(detectRoot(tone(1318.5, 1, 96000), 96000)?.midi).toBe(88);
  });

  it('gives up on noise, silence and very short files', () => {
    let seed = 1;
    const noise = Float32Array.from({ length: 44100 }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.6);
    expect(detectRoot(noise, 44100)).toBeNull();
    expect(detectRoot(new Float32Array(44100), 44100)).toBeNull();
    expect(detectRoot(tone(440, 0.05, 44100), 44100)).toBeNull();
  });
});

describe('drum pad Tone control', () => {
  it('is offered exactly for the drum models whose sound the tone parameter changes', () => {
    const changes = DRUM_MODELS.filter((m) => {
      const a = renderDrum(m, { tone: 0.1 }, 0.8, 22050), b = renderDrum(m, { tone: 0.9 }, 0.8, 22050);
      if (a.length !== b.length) return true;
      for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-5) return true;
      return false;
    });
    expect([...DRUM_TONE_MODELS].sort()).toEqual(changes.sort());
  });
});

describe('search quality and file schema', () => {
  it('related words only match whole words in names and tags', async () => {
    const { factoryItems, searchSounds } = await import('../src/studio/library/search');
    const res = searchSounds(factoryItems(), { q: 'flute' });
    expect(res.map((i) => i.id)).toEqual(expect.arrayContaining(['ww.flute', 'ind.bansuri', 'ww.panflute']));
    for (const i of res) expect(`${i.name} ${i.description} ${i.tags.join(' ')}`.toLowerCase(), i.id).toMatch(/flute|bansuri|piccolo/);
  });

  it('writes schema 3 only for projects that use a sampler, so other projects still open in 2.0.0-preview.1', async () => {
    const { blankProject, migrateProject, projectFile } = await import('../src/studio/model');
    const plain = blankProject('plain');
    expect(JSON.parse(projectFile(plain)).schema).toBe(2);
    expect(JSON.parse(projectFile(plain)).project.schema).toBe(2);
    const withSampler = blankProject('sampled');
    withSampler.tracks[0].patch = { id: 'sampler.new', engine: 'sampler', name: 'S', params: {}, zones: [zone('a', 'a', 60)] };
    const file = JSON.parse(projectFile(withSampler));
    expect(file.schema).toBe(3);
    expect(file.project.schema).toBe(3);
    expect(migrateProject(file).tracks[0].patch?.zones).toHaveLength(1);
    // what 2.0.0-preview.1 (schema 2) does with it: refuses it instead of dropping the zones
    expect(file.project.schema > 2).toBe(true);
  });
});
