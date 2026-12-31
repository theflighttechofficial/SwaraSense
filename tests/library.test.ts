// Phase 4: sample library, sampler zones, user presets, sound packs and the sound browser.
import { describe, expect, it, beforeEach } from 'vitest';
import { sha256Hex, sha256Sync, sampleIdOf } from '../src/studio/library/hash';
import { parseWav, writeWav, isWav } from '../src/studio/library/wav';
import { mapDrums, mapMelodic, noteLabel, PAD_NOTES, padFromName, rootFromName, roundRobinIndex, velocityRank } from '../src/studio/library/automap';
import { readZip } from '../src/platform/unzip';
import { crc32, zipFiles } from '../src/platform/zip';
import { blankProject, migrateProject, projectFile, zonesOf, type Patch, type SampleZone } from '../src/studio/model';
import { patchSamples, samplerPadFor, samplerPads, zoneDetune, zoneGain, zonesAt, zoneSpan } from '../src/studio/instruments/sampler';
import { paramProblems } from '../src/studio/instruments/params';
import { presetFile, readPresetFile, validatePreset } from '../src/studio/library/presetIO';
import { buildPack, planRemoval, readPack } from '../src/studio/library/packs';
import type { SampleMeta } from '../src/studio/library/sampleStore';
import { memoryKV } from '../src/studio/library/kv';
import {
  addFolder, deletePreset, exportPack, importPresetText, importSampleFiles, initLibrary, installPack, removeFolder, removePack, removeSample,
  renameFolder, savePreset, toggleFavourite, touchRecent, useLibrary, exportPresets,
} from '../src/studio/library/library';
import { factoryItems, searchSounds, subsOf } from '../src/studio/library/search';
import { FACTORY_META, GENRES, MOODS } from '../src/studio/library/meta';
import { PRESETS } from '../src/studio/instruments/presets';

const enc = new TextEncoder();
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const sine = (hz: number, sec = 0.25, sr = 44100, amp = 0.5) => Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / sr));
const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

describe('content hashes', () => {
  it('matches the SHA-256 test vectors in both implementations', async () => {
    const vectors: [string, string][] = [
      ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
      ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
      ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
    ];
    for (const [msg, want] of vectors) {
      expect(hex(sha256Sync(enc.encode(msg)))).toBe(want);
      expect(await sha256Hex(enc.encode(msg))).toBe(want);
    }
    const million = new Uint8Array(1_000_000).fill(0x61);
    expect(hex(sha256Sync(million))).toBe('cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
  });

  it('gives a file the same sample id every time, and different files different ids', async () => {
    const a = await sampleIdOf(enc.encode('one')), b = await sampleIdOf(enc.encode('one')), c = await sampleIdOf(enc.encode('two'));
    expect(a).toMatch(/^smp_[0-9a-f]{32}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe('WAV reader', () => {
  it('round-trips 16-bit stereo and float mono, keeping the sample rate', () => {
    const l = sine(440, 0.1, 48000), r = sine(660, 0.1, 48000);
    const w = parseWav(writeWav([l, r], 48000));
    expect(w.sampleRate).toBe(48000);
    expect(w.channels.length).toBe(2);
    expect(w.frames).toBe(l.length);
    expect(Math.max(...l.map((v, i) => Math.abs(v - w.channels[0][i])))).toBeLessThan(1 / 16000);
    const f = parseWav(writeWav([l], 22050, { float: true }));
    expect(f.float).toBe(true);
    expect(f.channels[0][123]).toBeCloseTo(l[123], 6);
  });

  it('reads the root note and loop from the smpl chunk', () => {
    const w = parseWav(writeWav([sine(220, 0.5)], 44100, { root: 57, loop: { start: 1000, end: 9000 } }));
    expect(w.root).toBe(57);
    expect(w.loop).toEqual({ start: 1000, end: 9000 });
  });

  it('reads 8, 24 and 32-bit PCM and WAVE_FORMAT_EXTENSIBLE', () => {
    const make = (bits: number, ext: boolean, values: number[]) => {
      const bps = bits / 8, fmtLen = ext ? 40 : 16, dataLen = values.length * bps;
      const b = new Uint8Array(12 + 8 + fmtLen + 8 + dataLen);
      const dv = new DataView(b.buffer);
      const put = (at: number, s: string) => [...s].forEach((c, i) => dv.setUint8(at + i, c.charCodeAt(0)));
      put(0, 'RIFF'); dv.setUint32(4, b.length - 8, true); put(8, 'WAVE'); put(12, 'fmt '); dv.setUint32(16, fmtLen, true);
      dv.setUint16(20, ext ? 0xfffe : 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 8000, true); dv.setUint32(28, 8000 * bps, true);
      dv.setUint16(32, bps, true); dv.setUint16(34, bits, true);
      if (ext) { dv.setUint16(36, 22, true); dv.setUint16(38, bits, true); dv.setUint16(44, 1, true); }
      const d = 20 + fmtLen;
      put(d, 'data'); dv.setUint32(d + 4, dataLen, true);
      values.forEach((v, i) => {
        const o = d + 8 + i * bps;
        if (bits === 8) dv.setUint8(o, Math.min(255, Math.round(v * 128 + 128)));
        else if (bits === 24) { const x = Math.round(v * 8388607); dv.setUint8(o, x & 255); dv.setUint8(o + 1, (x >> 8) & 255); dv.setInt8(o + 2, x >> 16); }
        else dv.setInt32(o, Math.round(v * 2147483647), true);
      });
      return b;
    };
    for (const [bits, ext] of [[8, false], [24, false], [32, false], [24, true]] as const) {
      const w = parseWav(make(bits, ext, [0, 0.5, -0.5, 0.25]));
      expect(w.bits).toBe(bits);
      expect(w.channels[0][1]).toBeCloseTo(0.5, 2);
      expect(w.channels[0][2]).toBeCloseTo(-0.5, 2);
    }
  });

  it('refuses files it cannot read with a reason', () => {
    expect(isWav(enc.encode('OggS....'))).toBe(false);
    expect(() => parseWav(enc.encode('not a wav file at all'))).toThrow(/Not a WAV/);
    const w = writeWav([sine(100, 0.01)], 8000);
    new DataView(w.buffer).setUint16(20, 2, true); // MS ADPCM
    expect(() => parseWav(w)).toThrow(/Unsupported WAV encoding/);
  });
});

describe('mapping files to zones', () => {
  it('reads root notes from file names', () => {
    expect(rootFromName('Piano_C4_mf.wav')).toBe(60);
    expect(rootFromName('Guitar-A#2-rr1.wav')).toBe(46);
    expect(rootFromName('Bb2.wav')).toBe(46);
    expect(rootFromName('Strings Cs4.flac')).toBe(61);
    expect(rootFromName('Bass E1 f.wav')).toBe(28);
    expect(rootFromName('Violin_060_ff.wav')).toBe(60);
    expect(rootFromName('Db-1.wav')).toBe(1);
    expect(rootFromName('C3.wav', 3)).toBe(60);
    expect(rootFromName('Kick 01.wav')).toBeNull();
    expect(rootFromName('Sample_808.wav')).toBeNull();
    expect(noteLabel(60)).toBe('C4');
    expect(noteLabel(60, 3)).toBe('C3');
    expect(noteLabel(46)).toBe('A#2');
  });

  it('reads dynamics and round robins from file names', () => {
    expect(velocityRank('Piano_C4_pp.wav')).toBeLessThan(velocityRank('Piano_C4_mf.wav')!);
    expect(velocityRank('Piano_C4_mf.wav')).toBeLessThan(velocityRank('Piano_C4_ff.wav')!);
    expect(velocityRank('snare_v3.wav')).toBe(3);
    expect(velocityRank('snare soft.wav')).toBeLessThan(velocityRank('snare hard.wav')!);
    expect(velocityRank('Piano_C4.wav')).toBeNull();
    expect(roundRobinIndex('Guitar-A#2-rr2.wav')).toBe(2);
    expect(roundRobinIndex('Guitar-A#2.wav')).toBeNull();
  });

  it('spreads melodic samples over the keyboard: every key and velocity is covered exactly once per round-robin set', () => {
    const files = ['Keys_C2_pp.wav', 'Keys_C2_ff.wav', 'Keys_C3.wav', 'Keys_C4_rr1.wav', 'Keys_C4_rr2.wav'].map((name, i) => ({ sample: `s${i}`, name }));
    const { zones, notes } = mapMelodic(files);
    expect(notes.every((n) => n.how === 'name')).toBe(true);
    for (let k = 0; k < 128; k++) for (const v of [1, 40, 64, 100, 127]) {
      const hit = zonesAt(zones, k, v);
      expect(hit.length).toBeGreaterThan(0);
      const roots = new Set(hit.map((i) => zones[i].root));
      expect(roots.size).toBe(1);
      // the nearest root plays each key
      const root = [...roots][0];
      for (const r of [36, 48, 60]) expect(Math.abs(k - root)).toBeLessThanOrEqual(Math.abs(k - r));
    }
    expect(zonesAt(zones, 36, 20).map((i) => zones[i].name)).toEqual(['Keys_C2_pp.wav']);
    expect(zonesAt(zones, 36, 120).map((i) => zones[i].name)).toEqual(['Keys_C2_ff.wav']);
    expect(zonesAt(zones, 60, 90).map((i) => zones[i].name)).toEqual(['Keys_C4_rr1.wav', 'Keys_C4_rr2.wav']);
  });

  it('falls back to the file root, then to pitch detection', () => {
    const { zones, notes } = mapMelodic([{ sample: 'a', name: 'pad one.wav', fileRoot: 57 }, { sample: 'b', name: 'pad two.wav', detected: 64 }, { sample: 'c', name: 'x.wav' }]);
    expect(notes.map((n) => n.how)).toEqual(['file', 'pitch', 'guess']);
    expect(zones.map((z) => z.root).sort()).toEqual([57, 60, 64]);
  });

  it('maps drum files to their pads and General MIDI notes, with hi-hats in one choke group', () => {
    expect(padFromName('Closed Hat 2.wav')).toBe('hat');
    expect(padFromName('HH_open.wav')).toBe('ohat');
    expect(padFromName('BD_hard.wav')).toBe('kick');
    const { zones } = mapDrums(['Kick.wav', 'Snare 1.wav', 'Closed Hat.wav', 'Open Hat.wav', 'Weird thing.wav'].map((name, i) => ({ sample: `d${i}`, name })));
    const by = Object.fromEntries(zones.map((z) => [z.pad, z]));
    expect(PAD_NOTES.kick).toBe(36);
    expect(by.kick.lo).toBe(36);
    expect(by.snare.lo).toBe(38);
    expect(by.hat.choke).toBe('hh');
    expect(by.ohat.choke).toBe('hh');
    expect(by.kick.track).toBe(false);
    expect(by.x_weird_thing.lo).toBe(37); // the first free note from C1
    expect(samplerPads(zones).map((p) => p.id)).toEqual(['kick', 'x_weird_thing', 'snare', 'hat', 'ohat']);
  });
});

describe('sampler zones', () => {
  const zones: SampleZone[] = [
    { sample: 'a', name: 'a', root: 60, lo: 0, hi: 64, vlo: 1, vhi: 127 },
    { sample: 'b', name: 'b', root: 72, lo: 65, hi: 127, vlo: 1, vhi: 63 },
    { sample: 'c', name: 'c', root: 72, lo: 65, hi: 127, vlo: 64, vhi: 127 },
    { sample: 'd', name: 'd', root: 72, lo: 65, hi: 127, vlo: 64, vhi: 127 },
  ];

  it('chooses zones by key and velocity; overlapping zones take turns', () => {
    expect(zonesAt(zones, 60, 100)).toEqual([0]);
    expect(zonesAt(zones, 70, 30)).toEqual([1]);
    expect(zonesAt(zones, 70, 100)).toEqual([2, 3]);
    expect(patchSamples({ zones })).toEqual(['a', 'b', 'c', 'd']);
  });

  it('pitches, gains and trims zones', () => {
    expect(zoneDetune(zones[0], 67)).toBe(700);
    expect(zoneDetune({ ...zones[0], tune: 10 }, 67)).toBe(710);
    expect(zoneDetune({ ...zones[0], track: false, tune: -5 }, 67)).toBe(-5);
    expect(zoneGain({ ...zones[0], gain: -6 }, 1)).toBeCloseTo(0.501, 3);
    expect(zoneGain({ ...zones[0], normalize: true }, 0.25)).toBeCloseTo(4, 6);
    expect(zoneGain({ ...zones[0], normalize: true }, 0.0001)).toBeCloseTo(15.85, 2);
    expect(zoneSpan({ ...zones[0], start: 0.1, end: 0.5, loop: true, loopStart: 0.2, loopEnd: 0.4 }, 1)).toEqual({ start: 0.1, end: 0.5, loop: [0.2, 0.4] });
    expect(zoneSpan({ ...zones[0], loop: true, loopStart: 0.2, loopEnd: 2 }, 1).loop).toBeNull();
    expect(zoneSpan({ ...zones[0], end: 0 }, 1.5).end).toBe(1.5);
  });

  it('plays drum hits on the pad named, or the stand-in the kits use', () => {
    const kit: SampleZone[] = [{ sample: 'k', name: 'k', root: 36, lo: 36, hi: 36, vlo: 1, vhi: 127, pad: 'kick' }, { sample: 's', name: 's', root: 70, lo: 70, hi: 70, vlo: 1, vhi: 127, pad: 'shaker' }];
    expect(samplerPadFor(kit, 'kick')).toBe('kick');
    expect(samplerPadFor(kit, 'tamb')).toBe('shaker');
    expect(samplerPadFor(kit, 'no_such_pad')).toBeNull();
  });

  it('validates zones in projects: bad ones are dropped, ranges clamped and ordered', () => {
    const z = zonesOf([{ sample: 'a', root: 200, lo: 70, hi: 50, vlo: 0, vhi: 300, tune: 5000, loop: true, track: false, extra: 1 }, { root: 60 }, 'bad']);
    expect(z).toEqual([{ sample: 'a', name: 'Sample', root: 127, lo: 50, hi: 70, vlo: 1, vhi: 127, tune: 1200, loop: true, track: false }]);
  });

  it('keeps sampler patches through save and reopen, and migration is idempotent', () => {
    const p = blankProject('sampler');
    p.tracks[0].patch = { id: 'user.x', engine: 'sampler', name: 'Mine', params: { 'amp.r': 0.5, 'filter.type': 'lp24' }, zones: zones.slice(0, 2) };
    const once = migrateProject(JSON.parse(projectFile(p)));
    expect(once.tracks[0].patch).toEqual(p.tracks[0].patch);
    expect(migrateProject(JSON.parse(projectFile(once)))).toEqual(once);
  });

  it('declares every sampler parameter it reads', () => {
    const params = { 'amp.a': 0.01, 'amp.d': 0.2, 'amp.s': 0.5, 'amp.r': 1, 'filter.type': 'lp24', 'filter.cutoff': 1200, 'filter.res': 4, 'filter.env': 2, 'filter.key': 0.5, 'filter.vel': 0.5, 'fenv.a': 0.01, 'fenv.d': 0.2, 'fenv.s': 0.3, 'fenv.r': 0.4, oneshot: 1, glide: 0.1, mono: 1, poly: 8, level: 1, velcurve: 'soft', 'amp.vel': 0.5, volume: 1, transpose: 2 };
    expect(paramProblems('sampler', params)).toEqual([]);
  });
});

describe('preset files', () => {
  it('keeps only parameters the engine reads, and refuses unusable presets', () => {
    const v = validatePreset({ engine: 'synth', name: 'X', params: { 'filter.cutoff': 500, bogus: 1, 'osc1.wave': 'nonsense' } }, 'user.1');
    expect(v.preset?.params).toEqual({ 'filter.cutoff': 500 });
    expect(v.warnings.length).toBe(2);
    expect(validatePreset({ engine: 'classic', name: 'old' }, 'u').preset).toBeNull();
    expect(validatePreset({ engine: 'sampler', name: 'empty', zones: [] }, 'u').preset).toBeNull();
    const drums = validatePreset({ engine: 'sampler', name: 'kit', zones: [{ sample: 'a', root: 36, lo: 36, hi: 36, pad: 'kick' }] }, 'u').preset;
    expect(drums?.kind).toBe('drums');
    expect(drums?.category).toBe('Sampler');
  });

  it('round-trips presets through a preset file with fresh ids', () => {
    const a = validatePreset({ engine: 'piano', name: 'Soft grand', category: 'Piano', params: { bright: 0.3 }, genres: ['film'], moods: ['calm'] }, 'user.a').preset!;
    let n = 0;
    const back = readPresetFile(presetFile([a]), () => `user.new${++n}`);
    expect(back.presets).toHaveLength(1);
    expect(back.presets[0]).toMatchObject({ id: 'user.new1', name: 'Soft grand', engine: 'piano', params: { bright: 0.3 }, genres: ['film'], moods: ['calm'] });
    expect(() => readPresetFile('{"format":"other"}', () => 'x')).toThrow(/not a SwaraSense preset/);
  });
});

describe('ZIP reader', () => {
  it('reads stored archives written by the app and deflated archives from other tools', async () => {
    const stored = await bytesOf(await zipFiles([{ name: 'a.txt', data: new Blob([enc.encode('hello')]) }, { name: 'dir/b.bin', data: new Blob([new Uint8Array([1, 2, 3])]) }]));
    const s = await readZip(stored);
    expect(s.map((e) => e.name)).toEqual(['a.txt', 'dir/b.bin']);
    expect(new TextDecoder().decode(s[0].data)).toBe('hello');
    // a deflated entry, as zip tools write them
    const plain = enc.encode('swara '.repeat(200));
    const comp = new Uint8Array(await new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const name = enc.encode('song.txt');
    const local = new Uint8Array(30 + name.length + comp.length), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(8, 8, true); lv.setUint32(14, crc32(plain), true); lv.setUint32(18, comp.length, true); lv.setUint32(22, plain.length, true); lv.setUint16(26, name.length, true);
    local.set(name, 30); local.set(comp, 30 + name.length);
    const cd = new Uint8Array(46 + name.length), cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, 8, true); cv.setUint32(16, crc32(plain), true); cv.setUint32(20, comp.length, true); cv.setUint32(24, plain.length, true); cv.setUint16(28, name.length, true); cv.setUint32(42, 0, true);
    cd.set(name, 46);
    const end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, 1, true); ev.setUint16(10, 1, true); ev.setUint32(12, cd.length, true); ev.setUint32(16, local.length, true);
    const zip = new Uint8Array([...local, ...cd, ...end]);
    const d = await readZip(zip);
    expect(new TextDecoder().decode(d[0].data)).toBe('swara '.repeat(200));
    // a flipped byte fails the checksum
    const bad = stored.slice();
    bad[30 + 5] ^= 0xff;
    await expect(readZip(bad)).rejects.toThrow(/checksum/);
  });
});

describe('sound packs', () => {
  const info = { id: 'My Pack', name: 'My Pack', author: 'Me', version: '1.0', license: 'CC0: recorded by me', description: 'test' };

  it('round-trips presets and samples, and refuses damaged or unlicensed packs', async () => {
    const wav = writeWav([sine(440)], 44100, { root: 69 });
    const id = await sampleIdOf(wav);
    const preset = validatePreset({ engine: 'sampler', name: 'Sine keys', zones: [{ sample: id, name: 'A4.wav', root: 69, lo: 0, hi: 127 }] }, 'user.1').preset!;
    const zip = await bytesOf(await buildPack(info, [preset], [{ id, name: 'A4.wav', bytes: wav }]));
    const back = await readPack(zip);
    expect(back.info).toMatchObject({ id: 'my-pack', name: 'My Pack', version: '1.0', license: 'CC0: recorded by me' });
    expect(back.samples).toHaveLength(1);
    expect(back.samples[0].id).toBe(id);
    expect(back.presets[0]).toMatchObject({ id: 'pack.my-pack.1', name: 'Sine keys', pack: 'my-pack', engine: 'sampler' });
    expect(back.presets[0].zones?.[0].sample).toBe(id);
    expect(back.warnings).toEqual([]);
    const unlicensed = await bytesOf(await buildPack({ ...info, license: ' ' }, [preset], [{ id, name: 'A4.wav', bytes: wav }]));
    await expect(readPack(unlicensed)).rejects.toThrow(/licence/);
    const tampered = zip.slice();
    const at = tampered.length - 200; // inside the last stored entry or the directory
    tampered[at] ^= 0x55;
    await expect(readPack(tampered)).rejects.toThrow();
  });

  it('plans pack removal so nothing still in use is deleted', () => {
    const meta = (id: string, packs: string[], user = false): SampleMeta => ({ id, name: id, type: 'audio/wav', bytes: 1, sampleRate: 44100, channels: 1, frames: 1, duration: 1, peak: 1, rms: 1, addedAt: 0, packs, ...(user ? { user: true } : {}) });
    const metas = [meta('only', ['p']), meta('shared', ['p', 'q']), meta('mine', ['p'], true), meta('used', ['p']), meta('other', ['q'])];
    expect(planRemoval('p', metas, new Set(['used']))).toEqual({ remove: ['only'], keep: ['shared', 'mine', 'used'] });
  });
});

describe('library store', () => {
  beforeEach(async () => { await initLibrary(memoryKV()); });

  const samplerPatch = (sample: string): Patch => ({ id: 'sampler.new', engine: 'sampler', name: 'Sampler', params: { 'amp.r': 0.4 }, zones: [{ sample, name: 'A4.wav', root: 69, lo: 0, hi: 127, vlo: 1, vhi: 127 }] });

  it('imports samples with their metadata, once per file', async () => {
    const wav = writeWav([sine(440, 0.5)], 44100, { root: 69, loop: { start: 4410, end: 8820 } });
    const { added, failed } = await importSampleFiles([{ name: 'A4.wav', bytes: wav }, { name: 'again.wav', bytes: wav }, { name: 'broken.wav', bytes: enc.encode('RIFF....WAVEjunk') }]);
    expect(failed).toHaveLength(1);
    expect(added[0]).toMatchObject({ name: 'A4.wav', sampleRate: 44100, channels: 1, root: 69, user: true });
    expect(added[0].duration).toBeCloseTo(0.5, 3);
    expect(added[0].loop?.start).toBeCloseTo(0.1, 4);
    expect(added[0].peak).toBeCloseTo(0.5, 3);
    expect(useLibrary.getState().samples).toHaveLength(1);
  });

  it('saves presets into folders, renames and removes folders without losing presets', async () => {
    const p = await savePreset({ id: 'piano.concert', engine: 'piano', name: 'Concert Grand', params: { bright: 0.2 } }, 'instrument', { name: 'Dark grand', folder: 'Keys', basedOn: 'piano.concert' });
    expect(useLibrary.getState().folders).toEqual(['Keys']);
    await addFolder('Leads');
    await renameFolder('Keys', 'Pianos');
    expect(useLibrary.getState().presets.find((x) => x.id === p.id)?.folder).toBe('Pianos');
    await removeFolder('Pianos');
    expect(useLibrary.getState().folders).toEqual(['Leads']);
    expect(useLibrary.getState().presets.find((x) => x.id === p.id)?.folder).toBe('');
  });

  it('keeps favourites and the 24 most recent sounds', async () => {
    await toggleFavourite('piano.concert');
    await toggleFavourite('gtr.nylon');
    expect(useLibrary.getState().favs).toEqual(['gtr.nylon', 'piano.concert']);
    await toggleFavourite('piano.concert');
    expect(useLibrary.getState().favs).toEqual(['gtr.nylon']);
    for (let i = 0; i < 30; i++) await touchRecent(`s${i}`);
    await touchRecent('s5');
    const r = useLibrary.getState().recents;
    expect(r).toHaveLength(24);
    expect(r[0]).toBe('s5');
    expect(r.filter((x) => x === 's5')).toHaveLength(1);
  });

  it('survives a reload from storage', async () => {
    const kv = memoryKV();
    await initLibrary(kv);
    await savePreset({ id: 'x', engine: 'synth', name: 'Lead', params: {} }, 'instrument', { name: 'Kept lead' });
    await toggleFavourite('piano.felt');
    useLibrary.setState({ presets: [], favs: [] });
    await initLibrary(kv);
    expect(useLibrary.getState().presets.map((p) => p.name)).toEqual(['Kept lead']);
    expect(useLibrary.getState().favs).toEqual(['piano.felt']);
  });

  it('exports and imports preset files', async () => {
    const p = await savePreset({ id: 'x', engine: 'organ', name: 'Organ', params: { db1: 4 } }, 'instrument', { name: 'Soft organ' });
    const text = await exportPresets([p.id]).text();
    await deletePreset(p.id);
    const res = await importPresetText(text);
    expect(res.added).toHaveLength(1);
    expect(useLibrary.getState().presets[0]).toMatchObject({ name: 'Soft organ', engine: 'organ', params: { db1: 4 } });
    expect(useLibrary.getState().presets[0].id).not.toBe(p.id);
  });

  it('will not delete a sample a preset or the project uses', async () => {
    const { added } = await importSampleFiles([{ name: 'A4.wav', bytes: writeWav([sine(440)], 44100) }]);
    const id = added[0].id;
    const p = await savePreset(samplerPatch(id), 'instrument', { name: 'Sine keys' });
    expect(await removeSample(id, new Set())).toMatch(/Used by 1 preset/);
    await deletePreset(p.id);
    expect(await removeSample(id, new Set([id]))).toMatch(/open project/);
    expect(await removeSample(id, new Set())).toBeNull();
    expect(useLibrary.getState().samples).toHaveLength(0);
  });

  it('exports, installs, re-installs and removes packs without breaking anything still in use', async () => {
    const wav = writeWav([sine(330)], 44100);
    const { added } = await importSampleFiles([{ name: 'E4.wav', bytes: wav }]);
    const id = added[0].id;
    const mine = await savePreset(samplerPatch(id), 'instrument', { name: 'Pack keys' });
    const zip = await bytesOf(await exportPack({ id: 'keys', name: 'Keys pack', author: 'me', version: '2', license: 'CC-BY 4.0', description: '' }, [mine.id]));
    // start again on an empty device
    await initLibrary(memoryKV());
    const r1 = await installPack(zip);
    expect(r1).toMatchObject({ presets: 1, samples: 1, newSamples: 1, replaced: false });
    expect(useLibrary.getState().samples[0]).toMatchObject({ id, packs: ['keys'], license: 'CC-BY 4.0' });
    const r2 = await installPack(zip);
    expect(r2.replaced).toBe(true);
    expect(useLibrary.getState().presets.filter((p) => p.pack === 'keys')).toHaveLength(1);
    // the open project uses the sample: removing the pack keeps it
    expect(await removePack('keys', new Set([id]))).toEqual({ presets: 1, deleted: 0, kept: 1 });
    expect(useLibrary.getState().samples[0].packs).toEqual([]);
    expect(useLibrary.getState().presets).toHaveLength(0);
    // a fresh install, nothing uses it: removal deletes the sample
    await initLibrary(memoryKV());
    await installPack(zip);
    expect(await removePack('keys', new Set())).toEqual({ presets: 1, deleted: 1, kept: 0 });
    expect(useLibrary.getState().samples).toHaveLength(0);
    // the user imported the same file themselves: it stays
    await importSampleFiles([{ name: 'E4 mine.wav', bytes: wav }]);
    await installPack(zip);
    expect(await removePack('keys', new Set())).toEqual({ presets: 1, deleted: 0, kept: 1 });
    // a user preset made from a pack preset keeps its sample when the pack goes
    await installPack(zip);
    await savePreset(samplerPatch(id), 'instrument', { name: 'My copy' });
    expect((await removePack('keys', new Set())).deleted).toBe(0);
  });
});

describe('sound browser', () => {
  const items = factoryItems();

  it('lists all 174 factory presets with a subcategory, genres and moods from the shared vocabulary', () => {
    expect(items).toHaveLength(174); // the 133 of 2.0 preview 2, 29 added in Phase 5, the log drum of 3.0 Phase 7d, 9 for the world packs of Phase 15, 2 guide voices of Phase 16
    expect(items).toHaveLength(PRESETS.length);
    for (const p of PRESETS) {
      const m = FACTORY_META[p.id];
      expect(m, p.id).toBeDefined();
      expect(m.sub.length).toBeGreaterThan(0);
      expect(m.genres.length).toBeGreaterThan(0);
      expect(m.moods.length).toBeGreaterThan(0);
      for (const g of m.genres) expect(GENRES[g], `${p.id} genre ${g}`).toBeDefined();
      for (const x of m.moods) expect(MOODS[x], `${p.id} mood ${x}`).toBeDefined();
    }
    expect(Object.keys(FACTORY_META).every((id) => PRESETS.some((p) => p.id === id))).toBe(true);
  });

  it('finds sounds by name, synonym, category and tags', () => {
    const flute = searchSounds(items, { q: 'flute' }).map((i) => i.id);
    expect(flute).toEqual(expect.arrayContaining(['ww.flute', 'ind.bansuri', 'ww.panflute']));
    expect(searchSounds(items, { q: 'carnatic violin' })[0].id).toBe('ind.violin');
    expect(searchSounds(items, { q: 'zzzz' })).toEqual([]);
    const drums = searchSounds(items, { kind: 'drums' });
    expect(drums).toHaveLength(18);
    expect(drums.every((d) => d.engine === 'drumkit')).toBe(true);
  });

  it('filters by genre, mood, subcategory and a list of ids', () => {
    const r = searchSounds(items, { genres: ['carnatic'], moods: ['devotional'] });
    expect(r.map((i) => i.id)).toEqual(expect.arrayContaining(['ind.veena', 'kit.carnatic']));
    expect(r.every((i) => i.genres.includes('carnatic') && i.moods.includes('devotional'))).toBe(true);
    expect(subsOf(items, 'Guitar')).toEqual(['Acoustic', 'Nylon', 'Electric', 'Banjo']);
    expect(searchSounds(items, { category: 'Guitar', sub: 'Electric' }).map((i) => i.id)).toEqual(['gtr.clean', 'gtr.jazz', 'gtr.muted', 'gtr.crunch', 'gtr.rhythm', 'gtr.lead', 'gtr.funk', 'gtr.ambient']);
    expect(searchSounds(items, { ids: ['gtr.nylon', 'piano.concert'] }).map((i) => i.id)).toEqual(['gtr.nylon', 'piano.concert']);
  });
});
