import { describe, expect, it } from 'vitest';
import { compileEvents } from '../src/studio/compile';
import { chordGroups, performNotes, strumDirections, TUNINGS, voiceChord, type Fretted } from '../src/studio/instruments/guitar';
import { applyPick } from '../src/studio/instruments/pick';
import { blankProject, newTrack, type Region, type StudioNote, type Track } from '../src/studio/model';

const STD = TUNINGS.standard;
/** Voicing as a chord chart, low E string first ("x" = not played). */
const chart = (v: Fretted[] | null, strings = 6) => {
  const f: string[] = new Array(strings).fill('x');
  for (const x of v ?? []) f[x.string] = String(x.fret);
  return f.join('');
};
const chord = (...p: number[]) => p;

describe('guitar voicings', () => {
  it('finds the familiar open chords', () => {
    expect(chart(voiceChord(chord(60, 64, 67), STD))).toBe('x32010'); // C
    expect(chart(voiceChord(chord(55, 59, 62), STD))).toBe('320003'); // G
    expect(chart(voiceChord(chord(57, 60, 64), STD))).toBe('x02210'); // Am
    expect(chart(voiceChord(chord(64, 68, 71), STD))).toBe('022100'); // E
    expect(chart(voiceChord(chord(62, 66, 69), STD))).toBe('xx0232'); // D
    expect(chart(voiceChord(chord(64, 67, 71), STD))).toBe('022000'); // Em
  });

  it('uses a barre where no open shape exists', () => {
    expect(chart(voiceChord(chord(65, 69, 72), STD))).toBe('133211'); // F
    expect(chart(voiceChord(chord(58, 62, 65), STD))).toBe('x13331'); // Bb
    expect(chart(voiceChord(chord(59, 63, 66), STD))).toBe('x24442'); // B
    // Bm: the barre, or the common open-D shape
    expect(['x24432', 'x20432']).toContain(chart(voiceChord(chord(59, 62, 66), STD)));
  });

  it('every voicing is playable and keeps the bass and the chord tones', () => {
    const shapes: Record<string, number[]> = { maj: [0, 4, 7], min: [0, 3, 7], dom7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], min7: [0, 3, 7, 10], sus4: [0, 5, 7], dim: [0, 3, 6] };
    for (const tuning of Object.values(TUNINGS)) {
      for (let root = 48; root < 60; root++) for (const [name, iv] of Object.entries(shapes)) {
        const written = iv.map((i) => root + i);
        const v = voiceChord(written, tuning);
        const what = `${tuning.name} ${root} ${name}`;
        expect(v, what).not.toBeNull();
        const strings = new Set(v!.map((x) => x.string));
        expect(strings.size, what).toBe(v!.length); // one note per string
        expect(v!.length, what).toBeGreaterThanOrEqual(3);
        for (const x of v!) expect(x.midi, what).toBe(tuning.strings[x.string] + x.fret);
        const fretted = v!.filter((x) => x.fret > 0).map((x) => x.fret);
        if (fretted.length) expect(Math.max(...fretted) - Math.min(...fretted), what).toBeLessThanOrEqual(3);
        const low = Math.min(...v!.map((x) => x.midi));
        // written bass stays in the bass, except where the tuning makes inversions natural (banjo)
        if (tuning.bass !== 'free') expect(((low - root) % 12 + 12) % 12, what).toBe(0);
        const pcs = new Set(v!.map((x) => x.midi % 12));
        // every chord tone except possibly the fifth
        for (const i of iv) if (i !== 7) expect(pcs.has((root + i) % 12), `${what} missing ${i}`).toBe(true);
      }
    }
  });

  it('plays the banjo in its open-G shapes', () => {
    const banjo = TUNINGS.banjo;
    expect(chart(voiceChord(chord(55, 59, 62), banjo), 5)).toBe('00000'); // G: all open, drone included
    expect(chart(voiceChord(chord(60, 64, 67), banjo), 5)).toBe('02012'); // C
    expect(chart(voiceChord(chord(62, 66, 69), banjo), 5)).toBe('x0234'); // D: no G, so the drone string is not played
  });

  it('leaves dyads and single notes alone', () => {
    expect(voiceChord([60, 67], STD)).toBeNull();
  });
});

describe('strumming', () => {
  it('reads the strum direction from the rhythm', () => {
    expect(strumDirections([0, 0.5, 1, 1.5])).toEqual(['down', 'up', 'down', 'up']);
    expect(strumDirections([0, 0.25, 0.5, 0.75])).toEqual(['down', 'up', 'down', 'up']);
    expect(strumDirections([0, 0.5, 0.75, 1])).toEqual(['down', 'down', 'up', 'down']); // sixteenth feel: "&" is a down-stroke
    expect(strumDirections([0, 2 / 3, 1, 5 / 3])).toEqual(['down', 'up', 'down', 'up']); // swung eighths
  });

  const guitar = (preset: string, notes: StudioNote[]): { t: Track; r: Region } => {
    const r: Region = { id: 'r', name: '', start: 4, length: 8, notes };
    const t = { ...applyPick(newTrack('instrument', 'Gtr', 0), preset), regions: [r] };
    return { t, r };
  };
  const C = (t: number, v = 0.8): StudioNote[] => [60, 64, 67].map((p) => ({ t, d: 1, p, v }));

  it('a down-stroke on the beat goes from the low string up, and all strings end together', () => {
    const { t, r } = guitar('p:gtr.steel', C(0));
    const out = performNotes(t, r, () => 120);
    expect(out.map((n) => n.p)).toEqual([48, 52, 55, 60, 64]); // x32010
    for (let i = 1; i < out.length; i++) expect(out[i].t).toBeGreaterThan(out[i - 1].t);
    const spreadMs = ((out[out.length - 1].t - out[0].t) * 60_000) / 120;
    const want = 28 * (1.2 - 0.4 * 0.8);
    expect(spreadMs).toBeGreaterThan(want * 0.8);
    expect(spreadMs).toBeLessThan(want * 1.2);
    for (const n of out) expect(n.t + n.d).toBeCloseTo(1, 9);
  });

  it('an up-stroke on the off-beat starts on the top string and skips the lowest', () => {
    const { t, r } = guitar('p:gtr.steel', [...C(0), ...C(0.5)]);
    const out = performNotes(t, r, () => 120).filter((n) => n.t >= 0.5 - 1e-9);
    expect(out[0].p).toBe(64);
    expect(out.map((n) => n.p)).not.toContain(48);
    expect(Math.max(...out.map((n) => n.v))).toBeLessThan(0.8);
  });

  it('the strum is measured in time, so it covers more beats at a faster tempo', () => {
    const { t, r } = guitar('p:gtr.steel', C(0));
    const span = (bpm: number) => { const o = performNotes(t, r, () => bpm); return o[o.length - 1].t - o[0].t; };
    expect(span(160) / span(80)).toBeCloseTo(2, 5);
  });

  it('jazz guitar keeps the written voicing; the harp rolls it slowly', () => {
    const written: StudioNote[] = [55, 59, 64, 69].map((p) => ({ t: 0, d: 2, p, v: 0.7 }));
    const jazz = guitar('p:gtr.jazz', written);
    expect(performNotes(jazz.t, jazz.r, () => 100).map((n) => n.p)).toEqual([55, 59, 64, 69]);
    const harp = guitar('p:str.harp', written);
    const o = performNotes(harp.t, harp.r, () => 100);
    expect(((o[3].t - o[0].t) * 60_000) / 100).toBeGreaterThan(50);
  });

  it('single notes, other instruments and old projects are untouched', () => {
    const line: StudioNote[] = [{ t: 0, d: 1, p: 60, v: 0.8 }, { t: 1, d: 1, p: 62, v: 0.8 }];
    const a = guitar('p:gtr.steel', line);
    const out = performNotes(a.t, a.r, () => 120);
    expect(out[0]).toBe(line[0]);
    expect(out[1]).toBe(line[1]);
    const piano = guitar('p:piano.concert', C(0));
    expect(performNotes(piano.t, piano.r, () => 120)).toBe(piano.r.notes);
    const classic = { ...newTrack('instrument', 'Old', 0), regions: [piano.r] };
    expect(performNotes(classic, piano.r, () => 120)).toBe(piano.r.notes);
  });

  it('is repeatable', () => {
    const { t, r } = guitar('p:gtr.12', [...C(0), ...C(0.5), ...C(1.25)]);
    expect(performNotes(t, r, () => 97)).toEqual(performNotes(t, r, () => 97));
  });

  it('compiles into staggered events on a guitar track only', () => {
    const p = blankProject();
    const g = guitar('p:gtr.steel', C(0));
    const keys = { ...newTrack('instrument', 'Keys', 1), regions: [{ ...g.r, id: 'k' }] };
    const q = { ...p, tracks: [g.t, keys] };
    const ev = compileEvents(q).filter((e) => e.kind === 'note');
    const gt = ev.filter((e) => e.track === g.t.id).map((e) => e.t);
    const kt = ev.filter((e) => e.track === keys.id).map((e) => e.t);
    expect(gt.length).toBe(5);
    expect(new Set(gt).size).toBe(5);
    expect(kt).toEqual([4, 4, 4]);
  });

  it('groups notes that start together', () => {
    const gs = chordGroups([{ t: 0, d: 1, p: 64, v: 1 }, { t: 0.01, d: 1, p: 60, v: 1 }, { t: 1, d: 1, p: 62, v: 1 }]);
    expect(gs.map((g) => g.map((n) => n.p))).toEqual([[64, 60], [62]]);
  });
});
