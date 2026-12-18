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
