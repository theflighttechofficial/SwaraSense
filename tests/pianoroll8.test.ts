// Phase 8: the pro piano roll's data side. Controller lanes (pitch bend, mod wheel, expression, sustain pedal,
// aftertouch) play and round-trip through MIDI.
import { describe, expect, it } from 'vitest';
import { bendRange, sustainNotes, trackLane } from '../src/studio/cc';
import { compileEvents } from '../src/studio/compile';
import { importMidiInto, parseMidi, projectToMidi } from '../src/studio/exporter';
import { blankProject, newTrack, type Project, type Region } from '../src/studio/model';

function ccProject(): Project {
  const p = blankProject('cc');
  p.bpm = 120;
  const t = newTrack('instrument', 'Lead', 0);
  t.patch = { id: 'lead.saw', engine: 'synth', name: 'Saw', params: { 'bend.range': 2 } };
  const r: Region = {
    id: 'r1', name: 'r', start: 4, length: 8,
    notes: [{ t: 0, d: 1, p: 60, v: 0.8 }, { t: 2, d: 0.5, p: 62, v: 0.8 }, { t: 6, d: 1, p: 64, v: 0.8 }],
    cc: {
      pb: [{ t: 0, v: 0 }, { t: 1, v: 1 }, { t: 2, v: -0.5 }, { t: 4, v: 0 }],
      mod: [{ t: 0, v: 0 }, { t: 4, v: 1 }],
      expr: [{ t: 0, v: 1 }, { t: 3, v: 0.5 }],
      sus: [{ t: 0, v: 0 }, { t: 2, v: 1 }, { t: 5, v: 0 }],
      at: [{ t: 1, v: 0.25 }, { t: 2, v: 0.75 }],
    },
  };
  t.regions = [r];
  p.tracks = [t];
  return p;
}

describe('controller lanes', () => {
  it('a lane becomes absolute track automation that rests at its default outside the region', () => {
    const p = ccProject();
    const pb = trackLane(p.tracks[0], 'pb')!;
    expect(pb[0]).toEqual({ t: 4, v: 0 });
    expect(pb.find((x) => x.t === 5)?.v).toBe(1);
    expect(pb[pb.length - 1]).toEqual({ t: 12, v: 0 });
    const expr = trackLane(p.tracks[0], 'expr')!;
    expect(expr[expr.length - 1]).toEqual({ t: 12, v: 1 });
    expect(trackLane({ ...p.tracks[0], regions: [{ id: 'x', name: '', start: 0, length: 4, notes: [] }] }, 'pb')).toBeNull();
    expect(bendRange(p.tracks[0])).toBe(2);
    expect(bendRange({ patch: undefined })).toBe(2);
  });

  it('the sustain pedal holds notes that end while it is down, until it is lifted', () => {
    const r = ccProject().tracks[0].regions[0];
    const held = sustainNotes(r, r.notes!);
    expect(held[0].d).toBe(1); // ends before the pedal goes down at beat 2
    expect(held[1].d).toBe(3); // 2..2.5 under the pedal, held to the lift at 5
    expect(held[2].d).toBe(1); // after the lift
    expect(sustainNotes({ length: 8 }, r.notes!)).toBe(r.notes);
    // the scheduler hears the held length
    const ev = compileEvents(ccProject()).filter((e) => e.kind === 'note');
    expect(ev.map((e) => (e.kind === 'note' ? e.d : 0))).toEqual([1, 3, 1]);
  });

  it('pitch bend, mod wheel, expression, sustain and aftertouch round-trip through a MIDI file', async () => {
    const p = ccProject();
    const bytes = new Uint8Array(await projectToMidi(p).arrayBuffer());
    const m = parseMidi(bytes);
    const tr = m.tracks.find((x) => x.notes.length)!;
    const at = (lane: 'pb' | 'mod' | 'expr' | 'sus' | 'at', beat: number) => {
      let v = NaN;
      for (const x of tr.cc[lane] ?? []) if (x.t <= beat + 1e-9) v = x.v;
      return v;
    };
    // values at the written points (absolute beats: the region starts at 4)
    expect(at('pb', 4)).toBeCloseTo(0, 3);
    expect(at('pb', 5)).toBeCloseTo(1, 3);
    expect(at('pb', 6)).toBeCloseTo(-0.5, 3);
    expect(at('pb', 4.5)).toBeCloseTo(0.5, 1); // the ramp is written as steps
    expect(at('mod', 8)).toBeCloseTo(1, 2);
    expect(at('mod', 6)).toBeCloseTo(0.5, 1);
    expect(at('expr', 7)).toBeCloseTo(0.5, 1);
    expect(at('sus', 6)).toBe(1);
    expect(at('sus', 9.5)).toBe(0);
    expect(at('at', 5)).toBeCloseTo(0.25, 1);
    expect(at('at', 6)).toBeCloseTo(0.75, 1);
    // every lane is back at rest after the region
    expect(at('pb', 12)).toBeCloseTo(0, 3);
    expect(at('mod', 12)).toBe(0);
    expect(at('expr', 12)).toBe(1);
    // the bend range is written by RPN 0 (CC 101/100 = 0, data entry = range)
    const s = Array.from(bytes).join(',');
    expect(s).toContain('101,0');
    expect(s).toContain('6,2');
    // and imported back as region lanes
    const back = importMidiInto(blankProject('in'), bytes);
    const r = back.tracks.find((x) => x.regions.some((g) => g.notes?.length))!.regions[0];
    expect(r.cc?.pb?.length).toBeGreaterThan(3);
    expect(r.cc?.sus?.some((x) => x.v === 1)).toBe(true);
  });

  it('the bend range is the patch setting', async () => {
    const p = ccProject();
    p.tracks[0].patch!.params['bend.range'] = 12;
    const bytes = Array.from(new Uint8Array(await projectToMidi(p).arrayBuffer())).join(',');
    expect(bytes).toContain('6,12');
  });
});

describe('piano roll tools', async () => {
  const { foldRows, glue, notePlays, setProbability, stampChord, velocityCurve } = await import('../src/studio/edit');
  const { StepRecorder } = await import('../src/studio/midiIn');
  const { getRaga } = await import('../src/theory/ragas');

  it('note probability is seeded per note: the same project always plays the same notes, at about the set rate', () => {
    const notes = Array.from({ length: 400 }, (_, i) => ({ t: i * 0.25, d: 0.25, p: 60 + (i % 12), v: 0.8, pr: 0.5 }));
    const a = notes.map((n, i) => notePlays('r1', n, i));
    const b = notes.map((n, i) => notePlays('r1', n, i));
    expect(a).toEqual(b);
    const rate = a.filter(Boolean).length / a.length;
    expect(rate).toBeGreaterThan(0.42);
    expect(rate).toBeLessThan(0.58);
    // another region draws again
    expect(notes.map((n, i) => notePlays('r2', n, i))).not.toEqual(a);
    expect(notePlays('r', { t: 0, d: 1, p: 60, v: 1 }, 0)).toBe(true);
    expect(notePlays('r', { t: 0, d: 1, p: 60, v: 1, pr: 0 }, 0)).toBe(false);
    // the scheduler drops the same notes on every compile
    const p = blankProject('pr');
    const t = newTrack('instrument', 'Keys', 0);
    t.regions = [{ id: 'rx', name: '', start: 0, length: 100, notes: setProbability(notes.slice(0, 200), 0.5) }];
    p.tracks = [t];
    const c1 = compileEvents(p).map((e) => e.t), c2 = compileEvents(p).map((e) => e.t);
    expect(c1).toEqual(c2);
    expect(c1.length).toBeGreaterThan(70);
    expect(c1.length).toBeLessThan(130);
    expect(setProbability(notes.slice(0, 1), 1)[0].pr).toBeUndefined();
  });

  it('velocity curves, glue, chord stamp and the raga fold', () => {
    const line = [0, 1, 2, 3, 4].map((t) => ({ t, d: 1, p: 60, v: 0.5 }));
    expect(velocityCurve(line, 'rise').map((n) => n.v)).toEqual([0.35, 0.5, 0.65, 0.8, 0.95].map((x) => expect.closeTo(x, 6)));
    expect(velocityCurve(line, 'fall')[0].v).toBeCloseTo(0.95);
    const arch = velocityCurve(line, 'arch').map((n) => n.v);
    expect(arch[2]).toBeCloseTo(0.95);
    expect(arch[0]).toBeCloseTo(0.35);
    expect(glue([{ t: 0, d: 1, p: 60, v: 1 }, { t: 1, d: 1, p: 60, v: 1 }, { t: 1, d: 1, p: 62, v: 1 }, { t: 3, d: 1, p: 60, v: 1 }]))
      .toEqual([{ t: 0, d: 2, p: 60, v: 1 }, { t: 1, d: 1, p: 62, v: 1 }, { t: 3, d: 1, p: 60, v: 1 }]);
    const chord = stampChord(2, 1, 60, 'mohanam', 60, 3);
    expect(chord.map((n) => n.t)).toEqual([2, 2, 2]);
    expect(chord[0].p).toBe(60);
    for (const n of chord) expect(getRaga('mohanam').notes).toContain(((n.p - 60) % 12 + 12) % 12);
    const rows = foldRows('mohanam', 60, 48, 72);
    expect(rows).toEqual([72, 69, 67, 64, 62, 60, 57, 55, 52, 50, 48]);
  });

  it('step recording writes one grid step per key and groups keys pressed together into a chord', () => {
    const rec = new StepRecorder(0, 0.5);
    const a = rec.press(60, 0.8, 0), b = rec.press(64, 0.8, 20), c = rec.press(67, 0.8, 40);
    const d = rec.press(62, 0.8, 500);
    expect([a.t, b.t, c.t]).toEqual([0, 0, 0]);
    expect(d.t).toBe(0.5);
    rec.rest();
    expect(rec.press(65, 0.5, 2000).t).toBe(1.5);
    expect(a.d).toBe(0.5);
  });
});
