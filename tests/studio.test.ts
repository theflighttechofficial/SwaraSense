import { describe, expect, it } from 'vitest';
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import { blankProject, migrateProject, projectFile, newTrack, uid, type Project } from '../src/studio/model';
import { compileEvents, projectEnd, autoValue, audibleTracks } from '../src/studio/compile';
import { projectFromSong, regenerateTrack, paramsForProject } from '../src/studio/fromSong';
import { interpret } from '../src/studio/assistant';
import { encodeWavPcm, measureLoudness, loudnessGain, projectToMidi, parseMidi, importMidiInto } from '../src/studio/exporter';
import { useStudio, splitRegionAt, updateTrack, snapBeat, duplicateRegion } from '../src/studio/store';
import { quantize, transpose, humanize, snapToRaga, chordNotes } from '../src/studio/edit';

function song() {
  return generateSong(paramsForStyle('tKuthu', { ragaId: 'mohanam', tonicPc: 2, seed: 7 }));
}

async function blobBytes(b: Blob): Promise<Uint8Array> {
  return new Uint8Array(await b.arrayBuffer());
}

describe('studio model', () => {
  it('round-trips a project file exactly (save then reopen)', () => {
    const p = projectFromSong(song());
    const file = JSON.parse(projectFile(p));
    const back = migrateProject(file);
    expect(back).toEqual(p);
  });

  it('rejects files that are not projects and newer schemas', () => {
    expect(() => migrateProject({ hello: 1 })).toThrow();
    expect(() => migrateProject({ ...blankProject(), schema: 99 })).toThrow(/newer/);
  });

  it('fills in missing mix fields when migrating', () => {
    const p = blankProject();
    const raw = JSON.parse(JSON.stringify(p));
    delete raw.tracks[0].mix.eq;
    delete raw.tracks[0].automation;
    const back = migrateProject(raw);
    expect(back.tracks[0].mix.eq).toEqual({ low: 0, mid: 0, high: 0 });
    expect(back.tracks[0].automation).toEqual({ volume: [], pan: [] });
  });
});

describe('song to project', () => {
  it('keeps every note and hit, at absolute pitch and absolute time', () => {
    const s = song();
    const p = projectFromSong(s);
    const lead = s.tracks.find((t) => t.id === 'lead')!;
    const tr = p.tracks.find((t) => t.role === 'lead')!;
    const notes = tr.regions.flatMap((r) => (r.notes ?? []).map((n) => ({ t: r.start + n.t, p: n.p })));
    expect(notes.length).toBe(lead.notes.length);
    const sortedA = lead.notes.map((n) => `${n.t.toFixed(4)}:${s.tonicMidi + n.p}`).sort();
    const sortedB = notes.map((n) => `${n.t.toFixed(4)}:${n.p}`).sort();
    expect(sortedB).toEqual(sortedA);
    const drums = p.tracks.find((t) => t.kind === 'drums')!;
    expect(drums.regions.reduce((a, r) => a + (r.hits?.length ?? 0), 0)).toBe(s.hits.length);
    expect(p.markers.length).toBe(s.sections.length);
    expect(p.bpm).toBe(s.bpm);
  });

  it('regenerates one track and leaves the others untouched', () => {
    const p = projectFromSong(song(), paramsForStyle('tKuthu', { ragaId: 'mohanam', tonicPc: 2, seed: 7 }));
    const lead = p.tracks.find((t) => t.role === 'lead')!;
    const q = regenerateTrack(p, lead.id, 99)!;
    expect(q).not.toBeNull();
    const newLead = q.tracks.find((t) => t.id === lead.id)!;
    expect(JSON.stringify(newLead.regions)).not.toEqual(JSON.stringify(lead.regions));
    for (const t of p.tracks) if (t.id !== lead.id) expect(q.tracks.find((x) => x.id === t.id)).toBe(t);
    expect(paramsForProject(p).style).toBe('tKuthu');
  });
});

describe('compile', () => {
  it('produces sorted events, hides notes outside region bounds and clips long notes', () => {
    const p = blankProject();
    p.tracks[0].regions = [{ id: 'r', name: '', start: 4, length: 2, notes: [
      { t: 0, d: 1, p: 60, v: 1 }, { t: 1.5, d: 4, p: 62, v: 1 }, { t: 3, d: 1, p: 64, v: 1 },
    ] }];
    const ev = compileEvents(p);
    expect(ev.map((e) => e.t)).toEqual([4, 5.5]);
    const second = ev[1];
    expect(second.kind === 'note' && second.d).toBe(0.5);
    expect(projectEnd(p)).toBe(8);
  });

  it('adds metronome clicks with accents on the bar', () => {
    const p = blankProject();
    const ev = compileEvents(p, { metronome: true, until: 8 });
    const clicks = ev.filter((e) => e.kind === 'click');
    expect(clicks.length).toBe(8);
    expect(clicks.filter((c) => c.kind === 'click' && c.accent).length).toBe(2);
  });

  it('interpolates automation and applies solo', () => {
    expect(autoValue([{ t: 0, v: 0 }, { t: 4, v: 1 }], 2, 0.5)).toBeCloseTo(0.5);
    expect(autoValue([{ t: 0, v: 0 }, { t: 4, v: 1 }], 9, 0.5)).toBe(1);
    expect(autoValue([], 2, 0.3)).toBe(0.3);
    const p = blankProject();
    p.tracks[1].mix.solo = true;
    expect([...audibleTracks(p)]).toEqual([p.tracks[1].id]);
  });
});

describe('undo / redo', () => {
  it('undoes and redoes edits and merges drags', () => {
    const st = useStudio.getState();
    st.load(blankProject('Undo test'));
    const id = useStudio.getState().project.tracks[0].id;
    const vol = (v: number) => useStudio.getState().edit('Volume', (p) => updateTrack(p, id, (t) => ({ ...t, mix: { ...t.mix, volume: v } })), `vol-${id}`);
    vol(0.5); vol(0.4); vol(0.3); // one undo step
    useStudio.getState().edit('Rename', (p) => ({ ...p, name: 'Renamed' }));
    expect(useStudio.getState().project.name).toBe('Renamed');
    useStudio.getState().undo();
    expect(useStudio.getState().project.name).toBe('Undo test');
    expect(useStudio.getState().project.tracks[0].mix.volume).toBe(0.3);
    useStudio.getState().undo();
    expect(useStudio.getState().project.tracks[0].mix.volume).toBe(0.8);
    useStudio.getState().redo();
    useStudio.getState().redo();
    expect(useStudio.getState().project.name).toBe('Renamed');
    expect(useStudio.getState().project.tracks[0].mix.volume).toBe(0.3);
  });

  it('splits and duplicates regions', () => {
    const p = blankProject();
    const r = { id: 'r', name: 'A', start: 0, length: 8, notes: [{ t: 1, d: 1, p: 60, v: 1 }, { t: 5, d: 1, p: 62, v: 1 }] };
    const [a, b] = splitRegionAt(p, r, 4)!;
    expect(a.length).toBe(4);
    expect(b.start).toBe(4);
    expect(a.notes!.length).toBe(1);
    expect(b.notes![0].t).toBe(1);
    const d = duplicateRegion(r, 8);
    expect(d.id).not.toBe(r.id);
    expect(d.notes).toEqual(r.notes);
    expect(d.notes).not.toBe(r.notes);
    expect(snapBeat(p, 3.4, 'bar')).toBe(4);
    expect(snapBeat(p, 3.4, '1/4')).toBe(3.5);
  });
});

describe('note editing', () => {
  const notes = [{ t: 0.07, d: 0.5, p: 61, v: 0.8 }, { t: 1.02, d: 0.5, p: 63, v: 0.8 }];
  it('quantizes, transposes and humanizes', () => {
    expect(quantize(notes, 0.25, 1).map((n) => n.t)).toEqual([0, 1]);
    expect(quantize(notes, 0.25, 0.5)[0].t).toBeCloseTo(0.035);
    expect(transpose(notes, 12).map((n) => n.p)).toEqual([73, 75]);
    const h = humanize(notes, 0.02, 0.1, 3);
    expect(h).toHaveLength(2);
    for (const n of h) expect(Math.abs(n.t - notes[h.indexOf(n)].t)).toBeLessThanOrEqual(0.02 + 1e-9);
  });
  it('snaps to raga notes and builds raga chords', () => {
    // mohanam on Sa = 61 (C#): pitch classes 0 2 4 7 9 relative to Sa
    const snapped = snapToRaga([{ t: 0, d: 1, p: 61 + 5, v: 1 }], 'mohanam', 61);
    expect([61 + 4, 61 + 7]).toContain(snapped[0].p);
    const ch = chordNotes(61, 'mohanam', 61, 3);
    expect(ch.map((p) => p - 61)).toEqual([0, 4, 9]);
  });
});

describe('assistant', () => {
  it('understands style, raga, tempo, key and instruments', () => {
    const r = interpret('fast kuthu in mohanam with nadaswaram and whistle, 132 bpm, key of D');
    expect(r.params.style).toBe('tKuthu');
    expect(r.params.ragaId).toBe('mohanam');
    expect(r.params.bpm).toBe(132);
    expect(r.params.tonicPc).toBe(2);
    expect(r.params.instruments.lead).toBe('nadaswaram');
    expect(r.params.instruments.counter).toBe('whistle');
    expect(r.understood.length).toBeGreaterThanOrEqual(5);
  });
  it('maps moods and negations and does not read "in a" or "sad" as a key', () => {
    const r = interpret('a sad slow song in a minor mood without drums');
    expect(r.params.ragaId).toBe('sindhu-bhairavi');
    expect(r.params.kit).toBe('none');
    expect(r.understood.find((u) => u.label.startsWith('Sa'))).toBeUndefined();
  });
  it('understands Telugu styles and the dappu', () => {
    const a = interpret('telugu mass song with dappu and brass, 140 bpm');
    expect(a.params.style).toBe('teMass');
    expect(a.params.kit).toBe('kuthu');
    expect(a.params.instruments.lead).toBe('brass');
    expect(interpret('janapadam in mohanam').params.style).toBe('teFolk');
    expect(interpret('a telugu love song').params.style).toBe('teMelody');
  });
  it('makes a full multi-track project from a Telugu style', () => {
    const p = projectFromSong(generateSong(paramsForStyle('teFolk', { ragaId: 'mohanam', tonicPc: 2, seed: 3 })));
    expect(p.tracks.filter((t) => t.kind === 'instrument').length).toBeGreaterThanOrEqual(3);
    expect(p.tracks.some((t) => t.kind === 'drums' && t.regions.length > 0)).toBe(true);
  });
  it('reports when it understood nothing', () => {
    expect(interpret('qwerty zxcv').unknown.length).toBe(1);
  });
});

describe('export', () => {
  it('writes valid 16- and 24-bit WAV headers and sample data', async () => {
    const sr = 48000;
    const l = new Float32Array(480).fill(0.5), r = new Float32Array(480).fill(-0.5);
    for (const bits of [16, 24] as const) {
      const b = await blobBytes(encodeWavPcm([l, r], sr, { bits }));
      const v = new DataView(b.buffer);
      expect(String.fromCharCode(...b.subarray(0, 4))).toBe('RIFF');
      expect(v.getUint16(22, true)).toBe(2);
      expect(v.getUint32(24, true)).toBe(sr);
      expect(v.getUint16(34, true)).toBe(bits);
      expect(v.getUint32(40, true)).toBe(480 * 2 * (bits / 8));
      expect(b.length).toBe(44 + 480 * 2 * (bits / 8));
      if (bits === 24) {
        const s = b[44] | (b[45] << 8) | (b[46] << 16);
        expect(s).toBe(Math.round(0.5 * 8388607));
      }
    }
  });

  it('measures loudness of a 1 kHz sine close to the BS.1770 reference', () => {
    const sr = 48000, n = sr * 3;
    const x = new Float32Array(n);
    // BS.1770: a 0 dBFS 1 kHz sine in one channel reads -3.01 LUFS, so -20 dBFS in both channels reads -20 LUFS
    for (let i = 0; i < n; i++) x[i] = 0.1 * Math.sin((2 * Math.PI * 1000 * i) / sr);
    const m = measureLoudness([x, x], sr);
    expect(m.peak).toBeCloseTo(-20, 1);
    expect(m.lufs).toBeGreaterThan(-20.5);
    expect(m.lufs).toBeLessThan(-19.5);
    expect(m.truePeak).toBeGreaterThanOrEqual(m.peak - 1e-6);
    const g = loudnessGain(m, -14, -1);
    expect(20 * Math.log10(g)).toBeLessThanOrEqual(-1 - m.truePeak + 1e-6);
  });

  it('exports MIDI type 1 with a conductor track and reimports the same notes', async () => {
    const p = projectFromSong(song());
    const bytes = await blobBytes(projectToMidi(p));
    const parsed = parseMidi(bytes);
    expect(parsed.bpm).toBeCloseTo(p.bpm, 1);
    expect(parsed.num).toBe(p.timeSig.num);
    const lead = p.tracks.find((t) => t.role === 'lead')!;
    const pt = parsed.tracks.find((t) => t.name === lead.name)!;
    const want = lead.regions.flatMap((r) => (r.notes ?? []).filter((n) => n.t < r.length)).length;
    expect(pt.notes.length).toBe(want);
    const drumTrack = parsed.tracks.find((t) => t.notes.some((n) => n.ch === 9));
    expect(drumTrack).toBeTruthy();
    const q = importMidiInto(blankProject(), bytes, 'song');
    expect(q.tracks.length).toBeGreaterThan(3);
  });
});

describe('ids', () => {
  it('are unique', () => {
    const s = new Set(Array.from({ length: 2000 }, () => uid('x')));
    expect(s.size).toBe(2000);
    expect(newTrack('drums', 'D', 0).instrument).toBe('drums');
  });
});

export type { Project };
