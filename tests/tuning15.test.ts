// Phase 15 (FEATURES.md F15.1): tuning tables, just intonation, projects off equal temperament, microtones out to MIDI
// and back, quarter tones in MusicXML, and fractional raga notes in auto-tune and harmony. The rendered pitch of every
// engine is measured in the browser (scripts/test-audio.mjs, group "tuning").
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CURVE_RATE, gamakaCurve } from '../src/generate/gamaka';
import type { NoteEv } from '../src/generate/types';
import { ragaStepsUp } from '../src/studio/audio/harmony';
import { importMidiInto, parseMidi, projectToMidi } from '../src/studio/exporter';
import { freezeKey } from '../src/studio/freeze';
import { projectToMusicXml } from '../src/studio/midi/musicxml';
import { blankProject, migrateProject, newTrack, projectFile, projectForFile, SCHEMA, schemaFor, type Project, type StudioNote, type Track } from '../src/studio/model';
import { nearestAllowed } from '../src/studio/tune';
import { centsOf, tunedNote, tunedPcs, tuningOf, withTuning } from '../src/studio/tuning';
import { getRaga, RAGAS, WORLD_SCALES } from '../src/theory/ragas';
import { centsText, isEqual, justFor, offsetOf, parseTuning, ratioCents, SHRUTIS, tuningTable } from '../src/theory/tuning';

const ratioOf = (raga: string) => justFor(getRaga(raga).notes).map((s) => s.ratio.join('/'));

/** A project in a scale with one track of notes per list. */
function song(ragaId: string, parts: StudioNote[][], tonicMidi = 60): Project {
  const p: Project = { ...blankProject('tuned'), ragaId, tonicMidi, bpm: 90 };
  p.tracks = parts.map((notes, i): Track => ({ ...newTrack('instrument', `T${i + 1}`, i), patch: { id: 'str.violin', engine: 'bowed', name: 'Violin', params: {} }, regions: [{ id: `r${i}`, name: 'r', start: 0, length: 16, notes }] }));
  return p;
}
/** A project with no tracks yet: what a file is imported into. */
const empty = (tonicMidi = 60): Project => ({ ...blankProject('in'), tracks: [], tonicMidi });
const midiOf = async (p: Project) => new Uint8Array(await projectToMidi(p, { pitchBend: true }).arrayBuffer());

/** The pitch a file's notes sound at when they start, in semitones: the key plus its channel's last bend. */
function sounding(bytes: Uint8Array): { t: number; p: number; ch: number }[][] {
  return parseMidi(bytes).tracks.filter((t) => t.notes.length).map((t) => [...t.notes].sort((a, b) => a.t - b.t || a.p - b.p).map((n) => {
    let c = 0;
    for (const b of t.bends) if (b.ch === n.ch && b.t <= n.t + 1e-6) c = b.c;
    return { t: n.t, p: n.p + c / 100, ch: n.ch };
  }));
}
const want = (p: Project, i = 0) => [...p.tracks[i].regions[0].notes!].sort((a, b) => a.t - b.t || a.p - b.p).map((n) => n.p + centsOf(p, n.p) / 100);
const near = (a: number[], b: number[], tol: number) => { expect(a).toHaveLength(b.length); a.forEach((x, i) => expect(Math.abs(x - b[i]), `note ${i}: ${x} for ${b[i]}`).toBeLessThanOrEqual(tol)); };

describe('tuning tables', () => {
  it('has 22 shrutis: Sa and Pa once, every other swara twice, a comma apart', () => {
    expect(SHRUTIS).toHaveLength(22);
    for (let pc = 0; pc < 12; pc++) {
      const s = SHRUTIS.filter((x) => x.pc === pc);
      expect(s).toHaveLength(pc === 0 || pc === 7 ? 1 : 2);
      for (const x of s) expect(Math.abs(x.cents - 100 * pc), x.ratio.join('/')).toBeLessThan(25);
      if (s.length === 2) expect(s[1].cents - s[0].cents).toBeCloseTo(ratioCents(81, 80), 6);
    }
  });

  it('just intonation gives the major scale its textbook ratios and every raga pure intervals with Sa', () => {
    expect(ratioOf('shankarabharanam')).toEqual(['1/1', '9/8', '5/4', '4/3', '3/2', '5/3', '15/8']);
    for (const r of RAGAS) {
      const js = justFor(r.notes);
      expect(js.map((s) => s.pc), r.id).toEqual(r.notes);
      expect(js[0].cents, r.id).toBe(0);
      expect(js.find((s) => s.pc === 7)?.cents ?? ratioCents(3, 2), r.id).toBeCloseTo(701.955, 3);
    }
  });

  it('every raga plays in equal temperament until told otherwise; world scales bring their cents', () => {
    for (const r of RAGAS) expect(isEqual(tuningTable(r)), r.id).toBe(true);
    for (const r of WORLD_SCALES) {
      const t = tuningTable(r);
      expect(isEqual(t), r.id).toBe(false);
      for (const n of r.notes) expect(t[n], `${r.id} ${n}`).toBe(r.cents![n] ?? 0);
      expect(isEqual(tuningTable(r, { mode: 'equal' }))).toBe(true);
    }
    const just = tuningTable(getRaga('kalyani'), { mode: 'just' });
    expect(just[4]).toBeCloseTo(-13.686, 2);
    expect(just[7]).toBeCloseTo(1.955, 2);
    expect(just[1]).toBe(0); // not a note of the raga
    expect(offsetOf(just, 64, 60)).toBe(just[4]);
    expect(offsetOf(just, 52, 60)).toBe(just[4]);
    expect(offsetOf(just, 67, 62)).toBe(just[5]);
  });

  it('reads stored tunings strictly', () => {
    expect(parseTuning({ mode: 'just' })).toEqual({ mode: 'just' });
    expect(parseTuning({ mode: 'custom', cents: { 2: -50, 4: 999, 13: 5, x: 1, 5: 'a', 7: 0 } })).toEqual({ mode: 'custom', cents: { 2: -50, 4: 50 } });
    for (const bad of [undefined, null, 'just', {}, { mode: 'pythagorean' }]) expect(parseTuning(bad)).toBeUndefined();
    expect([centsText(16.2), centsText(-13.7), centsText(0.2)]).toEqual(['+16', '−14', '0']);
  });
});

describe('a tuned project', () => {
  const line: StudioNote[] = [0, 2, 4, 5, 7, 9, 11, 12].map((s, i) => ({ t: i, d: 1, p: 60 + s, v: 0.8 }));

  it('leaves equal temperament untouched and adds cents elsewhere', () => {
    const eq = song('kalyani', [line]);
    expect(tuningOf(eq)).toBeNull();
    const t = tunedNote(eq, line[2]);
    expect(t.n).toBe(line[2]);
    expect(t.cents).toBe(0);
    expect(tunedPcs(eq)).toEqual(getRaga('kalyani').notes);
    const rast = song('maqam-rast', [line]);
    expect(centsOf(rast, 64)).toBe(-50);
    expect(centsOf(rast, 52)).toBe(-50);
    expect(tunedPcs(rast)).toContain(3.5);
    // a gamaka that touches the neighbouring swara reaches for that swara's own pitch
    const g: StudioNote = { t: 0, d: 1, p: 62, v: 0.8, g: { kind: 'jaru', ref: 64 } as StudioNote['g'] };
    expect(tunedNote(rast, g).n.g!.ref).toBeCloseTo(63.5, 9);
    expect(g.g!.ref).toBe(64);
  });

  it('saves and reopens its tuning without a new schema; a project without one has no field', () => {
    const p = withTuning(song('kalyani', [line]), { mode: 'custom', cents: { 4: -12 } });
    expect(schemaFor(p)).toBe(schemaFor(song('kalyani', [line])));
    expect(schemaFor(p)).toBeLessThanOrEqual(SCHEMA);
    const back = migrateProject(JSON.parse(projectFile(p)));
    expect(back.tuning).toEqual({ mode: 'custom', cents: { 4: -12 } });
    expect(centsOf(back, 64)).toBe(-12);
    expect(migrateProject(projectForFile(back)).tuning).toEqual(back.tuning);
    expect('tuning' in withTuning(p, undefined)).toBe(false);
    const old = migrateProject(JSON.parse(readFileSync(new URL('./fixtures/project-1.4.0.swarastudio.json', import.meta.url), 'utf8')));
    expect('tuning' in old).toBe(false);
    expect(tuningOf(old)).toBeNull();
    expect(migrateProject({ ...p, tuning: { mode: 'nonsense' } }).tuning).toBeUndefined();
  });

  it('frozen tracks go stale when the tuning changes, and only then', () => {
    const p = song('kalyani', [line]);
    const key = freezeKey(p, p.tracks[0]);
    expect(freezeKey({ ...p }, p.tracks[0])).toBe(key);
    const just = withTuning(p, { mode: 'just' });
    expect(freezeKey(just, just.tracks[0])).not.toBe(key);
    expect(freezeKey(withTuning(just, undefined), p.tracks[0])).toBe(key);
  });

  it('auto-tune and harmony voices aim at the tuned notes', () => {
    const pcs = tunedPcs(song('maqam-rast', [line]));
    expect(nearestAllowed(63.6, 60, pcs)).toBe(63.5);
    expect(nearestAllowed(51.4, 60, pcs)).toBe(51.5);
    expect(nearestAllowed(64.2, 60, pcs)).toBe(63.5);
    expect(nearestAllowed(64.4, 60, pcs)).toBe(65);
    expect(ragaStepsUp(60, 60, pcs, 2)).toBe(63.5);
    expect(ragaStepsUp(60.1, 60, pcs, -1)).toBe(58.5 + 0); // the half-flat seventh below Sa
    const eq = getRaga('kalyani').notes;
    expect([0, 1, 2, 7, -1, -7].map((k) => ragaStepsUp(60, 60, eq, k))).toEqual([60, 62, 64, 72, 59, 48]);
  });
});

describe('microtones in MIDI files', () => {
  it('an equal-tempered project writes the same bytes as before', async () => {
    const old = migrateProject(JSON.parse(readFileSync(new URL('./fixtures/project-1.4.0.swarastudio.json', import.meta.url), 'utf8')));
    const bytes = await midiOf(old);
    let h = 0x811c9dc5;
    for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
    expect({ length: bytes.length, hash: h.toString(16) }).toMatchInlineSnapshot(`
      {
        "hash": "74d94258",
        "length": 24621,
      }
    `);
  });

  for (const scale of WORLD_SCALES) {
    it(`a line and chords in ${scale.name} sound within 1 cent and come back the same`, async () => {
      const up = scale.aro.map((s, i): StudioNote => ({ t: i * 0.5, d: 0.5, p: 62 + s, v: 0.8 }));
      const chords = [0, 1, 2, 3].flatMap((k) => [0, 2, 4].map((j): StudioNote => ({ t: k * 2, d: 2, p: 50 + scale.aro[(k + j) % (scale.aro.length - 1)] + (k + j >= scale.aro.length - 1 ? 12 : 0), v: 0.7 })));
      const p = song(scale.id, [up, chords], 62);
      const bytes = await midiOf(p);
      const s = sounding(bytes);
      expect(s).toHaveLength(2);
      near(s[0].map((x) => x.p), want(p, 0), 0.01);
      near(s[1].map((x) => x.p), want(p, 1), 0.01);
      expect(new Set(s[0].map((x) => x.ch)).size, 'a line stays on one channel').toBe(1);
      // into an empty project: the file's bends are read as the tuning, the notes stay plain
      const q = importMidiInto(empty(62), bytes);
      expect(q.tuning?.mode).toBe('custom');
      for (let i = 0; i < 2; i++) {
        near(want(q, i), want(p, i), 0.01);
        expect(q.tracks[i].regions[0].notes!.every((n) => !n.g), 'steady notes have no drawn gamaka').toBe(true);
        expect(q.tracks[i].regions[0].cc?.pb).toBeUndefined();
      }
    });
  }

  it('notes of a chord that need different bends never share a channel', async () => {
    const p = song('maqam-rast', [[0, 4, 7].map((s) => ({ t: 0, d: 4, p: 60 + s, v: 0.8 }))]);
    const [chord] = sounding(await midiOf(p));
    const e = chord.find((x) => Math.abs(x.p - 63.5) < 0.02)!;
    expect(e).toBeDefined();
    expect(chord.filter((x) => x.ch === e.ch)).toHaveLength(1);
    expect(chord.every((x) => x.ch !== 0 && x.ch !== 9), 'channel 1 stays free as the MPE master, 10 for drums').toBe(true);
  });

  it('gamakas ride on the tuned pitch, out and back', async () => {
    const g = { kind: 'kampita', ref: 64 } as StudioNote['g'];
    const notes: StudioNote[] = [{ t: 0, d: 1, p: 60, v: 0.8 }, { t: 1, d: 2, p: 62, v: 0.8, g }, { t: 3, d: 1, p: 64, v: 0.8 }, { t: 4, d: 1, p: 64, v: 0.8 }, { t: 5, d: 1, p: 71, v: 0.8 }];
    const p = song('maqam-rast', [notes]);
    const bytes = await midiOf(p);
    // the file steps the engine's own curve every 64th note
    const bends = parseMidi(bytes).tracks.find((t) => t.notes.length)!.bends;
    const bendAt = (beat: number) => bends.filter((b) => b.t <= beat + 1e-6).at(-1)!.c;
    const curve = gamakaCurve({ ...notes[1] } as NoteEv, (2 * 60) / 90, 90)!;
    let moved = 0;
    for (let k = 0; k < 32; k++) {
      const c = curve[Math.min(curve.length - 1, Math.round(((k / 16) * 60 * CURVE_RATE) / 90))];
      expect(Math.abs(bendAt(1 + k / 16) - c), `step ${k}`).toBeLessThan(1);
      moved = Math.max(moved, Math.abs(c));
    }
    expect(moved).toBeGreaterThan(30);
    // and the note comes back with that shape drawn on it, on top of the tuning
    const q = importMidiInto(empty(), bytes);
    expect(q.tuning).toEqual({ mode: 'custom', cents: { 4: -50, 11: -50 } });
    const back = q.tracks[0].regions[0].notes!;
    expect(back[1].g?.kind).toBe('curve');
    for (const c of back[1].g!.curve!.slice(0, -1)) {
      const at = back[1].t + c.t * back[1].d; // points are stored to 1/10000 of the note, so look just either side
      expect(Math.min(...[-0.002, 0.002].map((x) => Math.abs(bendAt(at + x) - c.c))), `drawn at ${c.t}`).toBeLessThan(3);
    }
    expect(back.filter((n) => n.g)).toHaveLength(1);
  });

  it('a file with a plain bend lane still imports as a lane, scaled to the project’s two semitones', async () => {
    const p = song('kalyani', [[{ t: 0, d: 4, p: 60, v: 0.8 }]]);
    p.tracks[0].regions[0].cc = { pb: [{ t: 0, v: 0 }, { t: 2, v: 1 }, { t: 4, v: 0 }] };
    const q = importMidiInto(empty(), await midiOf(p));
    expect(q.tuning).toBeUndefined();
    const lane = q.tracks[0].regions[0].cc!.pb!;
    expect(Math.max(...lane.map((x) => x.v))).toBeCloseTo(1, 3);
    expect(q.tracks[0].regions[0].notes![0].g).toBeUndefined();
  });

  it('a project that already has music keeps its own tuning when a tuned file joins it', async () => {
    const file = await midiOf(song('maqam-rast', [[{ t: 0, d: 1, p: 64, v: 0.8 }, { t: 1, d: 1, p: 60, v: 0.8 }]]));
    const mine = song('kalyani', [[{ t: 0, d: 1, p: 60, v: 0.8 }]]);
    const q = importMidiInto(mine, file);
    expect(q.tuning).toBeUndefined();
    // the half-flat third stays half flat: a single line keeps its bends as the region's bend lane (1 = 2 semitones)
    const lane = q.tracks[1].regions[0].cc!.pb!;
    expect(lane.find((x) => x.t === 0)!.v).toBeCloseTo(-0.25, 3);
    expect(lane.find((x) => x.t === 1)!.v).toBeCloseTo(0, 3);
    // chords arrive on several channels, so there each note carries its own bend
    const chord = importMidiInto(mine, await midiOf(song('maqam-rast', [[0, 4, 7].map((s) => ({ t: 0, d: 4, p: 60 + s, v: 0.8 }))])));
    const third = chord.tracks[1].regions[0].notes!.find((n) => n.p === 64)!;
    expect(third.g?.kind).toBe('curve');
    expect(third.g!.curve!.every((c) => Math.abs(c.c + 50) < 1)).toBe(true);
    expect(chord.tracks[1].regions[0].notes!.filter((n) => n.g)).toHaveLength(1);
  });
});

describe('quarter tones in MusicXML', () => {
  it('writes half-flat and half-sharp signs and leaves equal temperament alone', () => {
    const rast = song('maqam-rast', [[{ t: 0, d: 1, p: 60, v: 0.8 }, { t: 1, d: 1, p: 64, v: 0.8 }, { t: 2, d: 1, p: 71, v: 0.8 }]]);
    const x = projectToMusicXml(rast);
    expect(x).toContain('<step>E</step><alter>-0.5</alter>');
    expect(x).toContain('<step>B</step><alter>-0.5</alter>');
    expect(x.match(/<accidental>quarter-flat<\/accidental>/g)).toHaveLength(2);
    const eq = projectToMusicXml(withTuning(rast, { mode: 'equal' }));
    expect(eq).not.toMatch(/alter>-?0\.5|quarter-/);
    // the few cents of just intonation are not a quarter tone
    expect(projectToMusicXml(withTuning(rast, { mode: 'just' }))).toBe(eq);
  });
});
