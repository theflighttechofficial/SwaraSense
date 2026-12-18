// Phase 8: MIDI export writes what the project plays: arpeggios, note chance and drum-machine patterns, the same
// events the audio engine schedules (compileEvents). `asWritten` keeps the stored notes for editing elsewhere.
import { describe, expect, it } from 'vitest';
import { compileEvents } from '../src/studio/compile';
import { newPattern } from '../src/studio/drummachine';
import { parseMidi, projectToMidi } from '../src/studio/exporter';
import { blankProject, newTrack, type Project } from '../src/studio/model';

async function parsed(p: Project, asWritten = false) {
  return parseMidi(new Uint8Array(await projectToMidi(p, { asWritten }).arrayBuffer()));
}

describe('MIDI export of the performance', () => {
  it('an arpeggiated chord is written as the arpeggio', async () => {
    const p = blankProject('arp');
    const t = newTrack('instrument', 'Arp', 0);
    t.patch = { id: 'x', engine: 'synth', name: 'Arp', params: { 'arp.mode': 'up', 'arp.rate': 0.25 } };
    t.regions = [{ id: 'r1', name: 'r', start: 0, length: 4, notes: [60, 64, 67].map((k) => ({ t: 0, d: 2, p: k, v: 0.8 })) }];
    p.tracks = [t];
    const played = compileEvents(p).filter((e) => e.kind === 'note');
    expect(played.length).toBeGreaterThan(3);
    const m = await parsed(p);
    const notes = m.tracks.flatMap((x) => x.notes);
    expect(notes).toHaveLength(played.length);
    expect(new Set(notes.map((n) => Math.round(n.t * 4))).size).toBeGreaterThan(3);
    const w = (await parsed(p, true)).tracks.flatMap((x) => x.notes);
    expect(w).toHaveLength(3);
    expect(w.every((n) => n.t === 0)).toBe(true);
  });

  it('note chance: the file has the notes that play, the same draw as playback', async () => {
    const p = blankProject('chance');
    const t = newTrack('instrument', 'Keys', 0);
    t.regions = [{ id: 'r1', name: 'r', start: 0, length: 16, notes: Array.from({ length: 32 }, (_, i) => ({ t: i * 0.5, d: 0.5, p: 60 + (i % 5), v: 0.8, pr: 0.5 })) }];
    p.tracks = [t];
    const played = compileEvents(p).filter((e) => e.kind === 'note').map((e) => Math.round(e.t * 2));
    expect(played.length).toBeGreaterThan(4);
    expect(played.length).toBeLessThan(28);
    const notes = (await parsed(p)).tracks.flatMap((x) => x.notes).map((n) => Math.round(n.t * 2)).sort((a, b) => a - b);
    expect(notes).toEqual(played);
  });

  it('a drum-machine region is written as its hits', async () => {
    const p = blankProject('dm');
    const t = newTrack('drums', 'Drums', 0);
    const pt = newPattern('P', ['kick', 'snare'], 4, 4);
    // a new pattern starts with the kick on every beat: 4 kicks and 2 snares a bar
    pt.lanes[1].steps[4] = { v: 0.8 };
    pt.lanes[1].steps[12] = { v: 0.8 };
    t.patterns = [pt];
    t.regions = [{ id: 'r1', name: 'r', start: 0, length: 8, pattern: pt.id }];
    p.tracks = [t];
    const hits = compileEvents(p).filter((e) => e.kind === 'hit');
    expect(hits).toHaveLength(12);
    const notes = (await parsed(p)).tracks.flatMap((x) => x.notes);
    expect(notes.length).toBeGreaterThanOrEqual(12);
    expect(new Set(notes.map((n) => n.t))).toEqual(new Set(hits.map((h) => h.t)));
    expect((await parsed(p, true)).tracks.flatMap((x) => x.notes)).toHaveLength(0);
  });
});
