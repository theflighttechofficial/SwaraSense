// Phase 11: track freeze keys, render partitions, export jobs (WAV, MP3, report), MusicXML, and the fixtures.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blankProject, migrateProject, newTrack, projectForFile, schemaFor, type Project } from '../src/studio/model';
import { cannotFreeze, FREEZE_REGION, freezeKey, isFrozen } from '../src/studio/freeze';
import { compileEvents } from '../src/studio/compile';
import { partitionTracks } from '../src/studio/mix/partition';
import { addBus, addInsert, setOutput, setSend } from '../src/studio/mix/ops';
import { encodeMp3, encodeWav } from '../src/studio/master/encode';
import { runExport } from '../src/studio/master/exportjob';
import { defaultAssistant, parseAssistant } from '../src/studio/master/dsp';
import { DIV, projectToMusicXml, splitDuration } from '../src/studio/midi/musicxml';

function proj(n = 4): Project {
  const p = blankProject('p11');
  p.tracks = Array.from({ length: n }, (_, i) => {
    const t = newTrack(i === n - 1 ? 'drums' : 'instrument', `T${i + 1}`, i);
    t.regions = [{ id: `r${i}`, name: '', start: 0, length: 8, ...(t.kind === 'drums' ? { hits: [{ t: 0, s: 'kick', v: 0.9 }] } : { notes: [{ t: 0, d: 1, p: 60 + i, v: 0.8 }, { t: 1, d: 1, p: 62 + i, v: 0.8 }] }) }];
    return t;
  });
  return p;
}

const sine = (sec: number, sr: number, f = 440, a = 0.5) => new Float32Array(Math.round(sec * sr)).map((_, i) => a * Math.sin((2 * Math.PI * f * i) / sr));

describe('freeze', () => {
  it('the key ignores live controls and changes with what was rendered', () => {
    const p = proj();
    const t = p.tracks[0];
    const k = freezeKey(p, t);
    const live = { ...t, name: 'renamed', color: '#000', mix: { ...t.mix, volume: 0.2, pan: -0.5, mute: true, reverb: 0.9 }, automation: { ...t.automation, volume: [{ t: 0, v: 0.3 }] }, sends: [{ bus: 'x', level: 0.4 }] };
    expect(freezeKey(p, live)).toBe(k);
    expect(freezeKey(p, { ...t, mix: { ...t.mix, eq: { ...t.mix.eq, low: 3 } } })).not.toBe(k);
    expect(freezeKey(p, { ...t, regions: [{ ...t.regions[0], notes: [{ t: 0, d: 2, p: 60, v: 0.8 }] }] })).not.toBe(k);
    expect(freezeKey({ ...p, bpm: p.bpm + 1 }, t)).not.toBe(k);
    expect(freezeKey({ ...p, tonicMidi: p.tonicMidi + 1 }, t)).not.toBe(k);
    // field order does not matter
    const { regions, ...rest } = t;
    expect(freezeKey(p, { regions, ...rest } as typeof t)).toBe(k);
  });

  it('a frozen track compiles to one file event; a stale freeze plays the notes again', () => {
    const p = proj();
    const t = p.tracks[0];
    const frozen: Project = { ...p, tracks: p.tracks.map((x) => (x.id === t.id ? { ...x, freeze: { clipId: 'c', key: freezeKey(p, t), at: 0.1, dur: 5 } } : x)) };
    expect(isFrozen(frozen, frozen.tracks[0])).toBe(true);
    const ev = compileEvents(frozen).filter((e) => 'track' in e && e.track === t.id);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ kind: 'audio', region: FREEZE_REGION, t: 0 });
    const edited: Project = { ...frozen, tracks: frozen.tracks.map((x, i) => (i === 0 ? { ...x, regions: [{ ...x.regions[0], notes: [{ t: 0, d: 3, p: 64, v: 0.8 }] }] } : x)) };
    expect(isFrozen(edited, edited.tracks[0])).toBe(false);
    expect(compileEvents(edited).filter((e) => 'track' in e && e.track === t.id).every((e) => e.kind === 'note')).toBe(true);
  });

  it('freeze survives a save and load at the same schema; old builds see an unknown field', () => {
    const p = proj();
    p.tracks[0] = { ...p.tracks[0], freeze: { clipId: 'c1', key: freezeKey(p, p.tracks[0]), at: 0, dur: 4 } };
    expect(schemaFor(p)).toBe(schemaFor(proj()));
    const back = migrateProject(JSON.parse(JSON.stringify(projectForFile(p))));
    expect(back.tracks[0].freeze).toEqual(p.tracks[0].freeze);
    expect(isFrozen(back, back.tracks[0])).toBe(true);
    const broken = migrateProject({ ...JSON.parse(JSON.stringify(p)), tracks: [{ ...p.tracks[0], freeze: { clipId: 3 } }] });
    expect(broken.tracks[0].freeze).toBeUndefined();
  });

  it('cannotFreeze explains empty tracks and sidechained inserts', () => {
    const p = proj();
    expect(cannotFreeze(p.tracks[0])).toBeNull();
    expect(cannotFreeze({ ...p.tracks[0], regions: [] })).toMatch(/empty/);
    expect(cannotFreeze({ ...p.tracks[0], inserts: [{ id: 's', type: 'comp', on: true, params: { sc: p.tracks[3].id } }] })).toMatch(/sidechain/);
  });
});

describe('parallel render partitions', () => {
  it('independent tracks split into balanced groups', () => {
    const p = proj(6);
    const g = partitionTracks(p, 3)!;
    expect(g).toHaveLength(3);
    expect(g.flat().sort()).toEqual(p.tracks.map((t) => t.id).sort());
    expect(partitionTracks(p, 1)).toBeNull();
  });

  it('tracks meeting in a bus with inserts, or linked by a sidechain, stay together', () => {
    let p = proj(5);
    const [a, b, c, d] = p.tracks.map((t) => t.id);
    let r = addBus(p, 'group', 'Stack');
    p = r.project;
    const bus = r.id;
    p = setOutput(p, a, bus);
    p = setOutput(p, b, bus);
    // a linear bus (no inserts) does not tie its tracks together
    let g = partitionTracks(p, 8)!;
    expect(g.find((x) => x.includes(a))).not.toContain(b);
    p = addInsert(p, bus, 'comp').project;
    g = partitionTracks(p, 8)!;
    expect(g.find((x) => x.includes(a))).toContain(b);
    // a send into an aux with inserts joins c to the same group
    r = addBus(p, 'aux', 'Plate');
    p = r.project;
    const aux = r.id;
    p = addInsert(p, aux, 'comp').project;
    p = setSend(p, c, aux, 0.3);
    p = setSend(p, a, aux, 0.3);
    g = partitionTracks(p, 8)!;
    expect(g.find((x) => x.includes(a))).toEqual(expect.arrayContaining([a, b, c]));
    // a sidechain from d into e's compressor
    const e = p.tracks[4].id;
    p = { ...p, tracks: p.tracks.map((t) => (t.id === e ? { ...t, inserts: [{ id: 'sc1', type: 'comp', on: true, params: { sc: d } }] } : t)) };
    g = partitionTracks(p, 8)!;
    expect(g.find((x) => x.includes(d))).toContain(e);
  });

  it('a sidechain into the master inserts keeps one render', () => {
    const p = proj(4);
    const q: Project = { ...p, master: { ...p.master, inserts: [{ id: 'm1', type: 'comp', on: true, params: { sc: p.tracks[0].id } }] } };
    expect(partitionTracks(q, 4)).toBeNull();
  });
});

describe('export: encoders and the export job', () => {
  it('32-bit float WAV keeps values above full scale exactly; 24-bit clips them', () => {
    const x = new Float32Array([0, 0.5, 1.5, -2]);
    const f = encodeWav([x, x], 48000, 32);
    const v = new DataView(f.buffer);
    expect(String.fromCharCode(...f.subarray(8, 12))).toBe('WAVE');
    expect(v.getUint16(20, true)).toBe(3); // IEEE float
    expect(String.fromCharCode(...f.subarray(38, 42))).toBe('fact');
    const data = new Float32Array(f.buffer.slice(58, 58 + 32));
    expect(Array.from(data)).toEqual([0, 0, 0.5, 0.5, 1.5, 1.5, -2, -2]);
    const p = encodeWav([x], 96000, 24);
    expect(new DataView(p.buffer).getUint32(24, true)).toBe(96000);
    expect(p.length).toBe(44 + 4 * 3);
  });

  it('MP3: frames for the whole length (LAME), and refuses 96 kHz', async () => {
    const sr = 44100;
    const x = sine(2, sr);
    const mp3 = await encodeMp3([x, x], sr, 192);
    // MPEG-1 layer III frame sync, 1152 samples per frame
    let frames = 0;
    for (let i = 0; i + 4 < mp3.length; ) {
      if (mp3[i] === 0xff && (mp3[i + 1] & 0xe0) === 0xe0) {
        const br = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][mp3[i + 2] >> 4];
        const srIdx = (mp3[i + 2] >> 2) & 3, pad = (mp3[i + 2] >> 1) & 1;
        const fr = [44100, 48000, 32000][srIdx];
        const len = Math.floor((144000 * br) / fr) + pad;
        if (!len) break;
        frames++;
        i += len;
      } else i++;
    }
    const decodedSamples = frames * 1152;
    expect(decodedSamples).toBeGreaterThanOrEqual(x.length);
    expect(decodedSamples - x.length).toBeLessThan(1152 * 3);
    await expect(encodeMp3([x], 96000, 192)).rejects.toThrow(/sample rate/);
  });

  it('the export job meets a loudness target with the assistant, and reports before and after', async () => {
    const sr = 44100;
    const L = sine(8, sr, 220, 0.1), R = sine(8, sr, 330, 0.1);
    const master = { ...defaultAssistant(), on: true, target: -12 };
    const r = await runExport({ channels: [L, R], sampleRate: sr, master, target: null, ceiling: -1, format: { kind: 'wav', bits: 24 } });
    expect(Math.abs(r.report.after.lufs + 12)).toBeLessThanOrEqual(0.5);
    expect(r.report.after.truePeak).toBeLessThanOrEqual(-1);
    expect(r.report.mastered).toBe('transparent');
    expect(r.report.seconds).toBeCloseTo(8, 3);
    expect(r.report.format).toBe('WAV 24-bit, 44.1 kHz');
    expect(r.bytes.length).toBe(44 + L.length * 6);
  });

  it('without the assistant: plain gain to the target, never past the ceiling, and a note when it falls short', async () => {
    const sr = 44100;
    const x = sine(6, sr, 440, 0.05);
    const r = await runExport({ channels: [x, x], sampleRate: sr, master: null, target: -14, ceiling: -1, format: { kind: 'wav', bits: 16 } });
    expect(r.report.after.truePeak).toBeLessThanOrEqual(-0.99);
    // a pure sine reaches -14 LUFS well under the ceiling
    expect(Math.abs(r.report.after.lufs + 14)).toBeLessThanOrEqual(0.5);
    const spiky = new Float32Array(sr * 4);
    for (let i = 0; i < spiky.length; i += sr / 2) spiky[i] = 0.9;
    const s = await runExport({ channels: [spiky, spiky], sampleRate: sr, master: null, target: -14, ceiling: -1, format: { kind: 'wav', bits: 24 } });
    expect(s.report.note).toMatch(/not reached/);
  });

  it('a cancelled export job stops without a file', async () => {
    const sr = 44100;
    const x = sine(4, sr);
    await expect(runExport({ channels: [x, x], sampleRate: sr, master: null, target: null, ceiling: -1, format: { kind: 'mp3', kbps: 128 } }, () => {}, () => true)).rejects.toThrow(/Cancelled/);
  });
});

describe('MusicXML', () => {
  it('note values: every length splits into representable values that add up', () => {
    for (let len = 1; len <= 200; len++) expect(splitDuration(len).reduce((a, v) => a + v[0], 0)).toBe(len);
    expect(splitDuration(24).map((v) => v[1])).toEqual(['quarter']);
    expect(splitDuration(36).map((v) => [v[1], v[2]])).toEqual([['quarter', 1]]);
  });

  it('every measure is full, notes cross bar lines with ties, chords share a start', () => {
    const p = proj(3);
    p.tracks[0].regions[0].notes = [
      { t: 0, d: 1, p: 60, v: 0.8 }, { t: 0, d: 1, p: 64, v: 0.8 }, // chord
      { t: 3, d: 2, p: 67, v: 0.8 }, // crosses the bar line at beat 4
      { t: 5.5, d: 0.25, p: 61, v: 0.8 },
    ];
    const xml = projectToMusicXml(p);
    expect(xml.startsWith('<?xml')).toBe(true);
    expect(xml).toContain('<score-partwise version="4.0">');
    // the drums track is left out
    expect((xml.match(/<score-part /g) ?? []).length).toBe(2);
    const part = xml.slice(xml.indexOf('<part id="P1">'), xml.indexOf('</part>'));
    const measures = part.split('<measure ').slice(1);
    expect(measures.length).toBeGreaterThanOrEqual(2);
    for (const m of measures) {
      const notes = m.split('<note>').slice(1).filter((n) => !n.includes('<chord/>'));
      const sum = notes.reduce((a, n) => a + Number(/<duration>(\d+)<\/duration>/.exec(n)![1]), 0);
      expect(sum).toBe(4 * DIV);
    }
    expect((part.match(/<chord\/>/g) ?? []).length).toBe(1);
    expect(part).toContain('<tie type="start"/>');
    expect(part).toContain('<tie type="stop"/>');
    expect(part).toContain('<step>C</step><alter>1</alter>');
    expect(xml).toContain('<sound tempo=');
  });

  it('meter changes are written where they happen', () => {
    const p = proj(2);
    p.meterMap = [{ bar: 1, num: 3, den: 4 }];
    const xml = projectToMusicXml(p);
    expect(xml).toContain('<time><beats>3</beats><beat-type>4</beat-type></time>');
  });
});

describe('fixtures', () => {
  for (const f of ['project-1.4.0.swarastudio.json', 'project-3.0-mix.swarastudio.json', 'project-3.0-context.swarastudio.json']) {
    it(`${f} opens, has no assistant or freeze, and keeps its schema`, () => {
      const raw = JSON.parse(readFileSync(`tests/fixtures/${f}`, 'utf8'));
      const p = migrateProject(raw);
      expect(parseAssistant(p.master.assistant)).toBeNull();
      expect(p.tracks.every((t) => !t.freeze)).toBe(true);
      const again = migrateProject(JSON.parse(JSON.stringify(projectForFile(p))));
      expect(projectForFile(again)).toEqual(projectForFile(p));
    });
  }

  it('assistant settings ride in master without a schema change', () => {
    const p = proj(2);
    const q: Project = { ...p, master: { ...p.master, assistant: { ...defaultAssistant(), on: true, character: 'warm' } } };
    expect(schemaFor(q)).toBe(schemaFor(p));
    const back = migrateProject(JSON.parse(JSON.stringify(projectForFile(q))));
    expect(parseAssistant(back.master.assistant)?.character).toBe('warm');
  });
});
