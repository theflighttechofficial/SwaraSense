import { describe, expect, it } from 'vitest';
import { compileEvents } from '../src/studio/compile';
import { chordGroups, handPosition, moveCost, performNotes, pickPattern, powerChord, strumDirections, TUNINGS, voiceChord, voiceProgression, voicings, type Fretted } from '../src/studio/instruments/guitar';
import { paramProblems } from '../src/studio/instruments/params';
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

describe('voice leading', () => {
  const prog = (...names: string[]) => names.map((nm) => ({
    C: [60, 64, 67], G: [55, 59, 62], Am: [57, 60, 64], F: [65, 69, 72], Em: [64, 67, 71], D: [62, 66, 69], E: [64, 68, 71],
    A: [57, 61, 64], Bm: [59, 62, 66], 'C#m': [61, 64, 68], 'F#m': [66, 69, 73], B: [59, 63, 66], Dm: [62, 65, 69],
  } as Record<string, number[]>)[nm]);

  it('offers several distinct shapes per chord, best first, the best being the one chosen on its own', () => {
    for (const c of prog('C', 'G', 'F', 'Bm', 'C#m')) {
      const vs = voicings(c, STD);
      expect(vs.length).toBeGreaterThan(1);
      expect(vs[0].notes).toEqual(voiceChord(c, STD));
      for (let i = 1; i < vs.length; i++) expect(vs[i].score).toBeLessThanOrEqual(vs[i - 1].score);
      expect(new Set(vs.map((v) => chart(v.notes))).size).toBe(vs.length);
    }
  });

  it('measures hand moves from the lowest fretted fret and the strings that change', () => {
    const C = voiceChord(prog('C')[0], STD)!, Am = voiceChord(prog('Am')[0], STD)!, F = voiceChord(prog('F')[0], STD)!;
    expect(handPosition(C)).toBe(1);
    expect(handPosition(voiceChord(prog('Em')[0], STD)!)).toBe(2);
    expect(handPosition([{ string: 0, fret: 0, midi: 40 }])).toBe(0);
    expect(moveCost(C, C)).toBe(0);
    // C to Am keeps the hand where it is and changes only two strings (x32010 to x02210)
    expect(moveCost(C, Am)).toBeLessThan(moveCost(C, F) + 1e-9);
    expect(moveCost(C, Am)).toBeCloseTo(0.8 * 0 + 0.3 * 2, 9);
  });

  it('finds the best path through the progression (checked against every combination)', () => {
    for (const names of [['C#m', 'A', 'E', 'B'], ['F#m', 'D', 'A', 'E'], ['Bm', 'G', 'D', 'A'], ['C', 'Am', 'Dm', 'G']]) {
      const chords = prog(...names);
      const lists = chords.map((c) => voicings(c, STD));
      const path = voiceProgression(chords, STD);
      const value = (pick: number[]) => pick.reduce((sum, k, r) => sum + lists[r][k].score - (r ? moveCost(lists[r - 1][pick[r - 1]].notes, lists[r][k].notes) : 0), 0);
      let best = -Infinity;
      const walk = (r: number, pick: number[]) => {
        if (r === lists.length) { best = Math.max(best, value(pick)); return; }
        for (let k = 0; k < lists[r].length; k++) walk(r + 1, [...pick, k]);
      };
      walk(0, []);
      const chosen = path.map((v, r) => lists[r].findIndex((x) => x.notes === v));
      expect(chosen.every((k) => k >= 0), names.join(' ')).toBe(true);
      expect(value(chosen), names.join(' ')).toBeCloseTo(best, 9);
      // and it never moves the hand more than taking every chord's own best shape
      const moves = (vs: Fretted[][]) => vs.slice(1).reduce((m, v, i) => m + moveCost(vs[i], v), 0);
      expect(moves(path as Fretted[][])).toBeLessThanOrEqual(moves(chords.map((c) => voiceChord(c, STD)!)) + 1e-9);
    }
  });

  it('keeps a played progression in one region of the neck', () => {
    // C#m A E B: every chord's own best shape jumps between the 4th position and open chords
    const chords = prog('C#m', 'A', 'E', 'B');
    const own = chords.map((c) => voiceChord(c, STD)!);
    const led = voiceProgression(chords, STD) as Fretted[][];
    const travel = (vs: Fretted[][]) => vs.slice(1).reduce((m, v, i) => m + Math.abs(handPosition(v) - handPosition(vs[i])), 0);
    expect(travel(led)).toBeLessThan(travel(own));
  });

  it('a chord with no shape breaks the chain without affecting its neighbours', () => {
    const out = voiceProgression([[60, 64, 67], [60, 67], [55, 59, 62]], STD);
    expect(out[1]).toBeNull();
    expect(chart(out[0])).toBe('x32010');
    expect(chart(out[2])).toBe('320003');
  });
});

describe('power chords', () => {
  it('plays the familiar root-fifth-octave shapes on the low strings', () => {
    expect(chart(powerChord([52, 56, 59], STD))).toBe('022xxx'); // E5
    expect(chart(powerChord([55, 59, 62], STD))).toBe('355xxx'); // G5
    expect(chart(powerChord([60, 64, 67], STD))).toBe('x355xx'); // C5
    expect(chart(powerChord([57, 60, 64], STD))).toBe('x022xx'); // A5
    expect(chart(powerChord([62, 66, 69], STD))).toBe('xx023x'); // D5: open D, A, D
    expect(chart(powerChord([65, 69, 72], STD))).toBe('133xxx'); // F5
    expect(chart(powerChord([59, 62, 66], STD))).toBe('x244xx'); // B5
    expect(chart(powerChord([50, 57], TUNINGS.dropd))).toBe('000xxx'); // drop D: one finger, here all open
    expect(chart(powerChord([53, 57, 60], TUNINGS.dropd))).toBe('333xxx');
  });

  it('every power chord is root, fifth and octave of the written bass', () => {
    for (const tuning of [STD, TUNINGS.dropd, TUNINGS.dadgad, TUNINGS.openg]) for (let root = 40; root < 64; root++) {
      const v = powerChord([root, root + 4, root + 7], tuning)!;
      expect(v, `${tuning.name} ${root}`).not.toBeNull();
      const [a, b, c] = v.map((x) => x.midi);
      expect(((a - root) % 12 + 12) % 12).toBe(0);
      expect([b - a, c - a]).toEqual([7, 12]);
      for (const x of v) expect(x.midi).toBe(tuning.strings[x.string] + x.fret);
    }
  });
});

describe('picking patterns', () => {
  const strings = [48, 52, 55, 60, 64].map((p) => ({ p, v: 0.8 }));
  it('arpeggio: bass first, then up and down the top three strings, each note ringing to the chord end', () => {
    const out = pickPattern('arpeggio', strings, 1, 3, 0.5);
    expect(out.map((n) => n.p)).toEqual([48, 55, 60, 64, 60, 55]);
    expect(out.map((n) => n.t)).toEqual([1, 1.5, 2, 2.5, 3, 3.5]);
    for (const n of out) expect(n.t + n.d).toBeCloseTo(4, 9);
    expect(out[0].v).toBeGreaterThan(out[1].v);
  });

  it('travis: alternating thumb on the beats, fingers in between, a pinch on the first beat', () => {
    const out = pickPattern('travis', strings, 0, 4, 0.5);
    const at = (t: number) => out.filter((n) => Math.abs(n.t - t) < 1e-9).map((n) => n.p).sort((a, b) => a - b);
    expect(at(0)).toEqual([48, 64]); // pinch: bass and top string together
    expect(at(1)).toEqual([52]); // thumb alternates
    expect(at(2)).toEqual([48]);
    expect(at(3)).toEqual([52]);
    expect(at(0.5)).toEqual([64]);
    expect(at(1.5)).toEqual([60]);
    for (const n of out) expect(n.t + n.d).toBeCloseTo(4, 9);
  });

  it('sixteenths double the notes; a short chord still sounds', () => {
    expect(pickPattern('arpeggio', strings, 0, 2, 0.25).length).toBe(8);
    expect(pickPattern('travis', strings, 0, 0.2, 0.5).length).toBeGreaterThan(0);
    expect(pickPattern('arpeggio', [], 0, 1, 0.5)).toEqual([]);
  });

  const track = (params: Record<string, string | number>, notes: StudioNote[]) => {
    const r: Region = { id: 'r', name: '', start: 0, length: 8, notes };
    const t = applyPick(newTrack('instrument', 'Gtr', 0), 'p:gtr.steel');
    return { t: { ...t, patch: { ...t.patch!, params: { ...t.patch!.params, ...params } }, regions: [r] }, r };
  };
  const C = [60, 64, 67].map((p) => ({ t: 0, d: 2, p, v: 0.8 }));

  it('a guitar track picks its chords in the chosen pattern, on the voiced strings', () => {
    const { t, r } = track({ strum: 'arpeggio' }, C);
    expect(performNotes(t, r, () => 120).map((n) => n.p)).toEqual([48, 55, 60, 64]); // x32010: C, then G C E
    const fast = track({ strum: 'arpeggio', 'pick.div': 0.25 }, C);
    expect(performNotes(fast.t, fast.r, () => 120).length).toBe(8);
  });

  it('power chords replace the chord on any guitar track; voice leading is off unless asked for', () => {
    const { t, r } = track({ 'chord.style': 'power', strum: 'off' }, C);
    expect(performNotes(t, r, () => 120).map((n) => n.p)).toEqual([48, 55, 60]);
    // without the switch, each chord takes its own best shape, as before voice leading existed
    const names = [[61, 64, 68], [57, 61, 64], [64, 68, 71], [59, 63, 66]];
    const notes = names.flatMap((c, i) => c.map((p) => ({ t: i * 2, d: 2, p, v: 0.8 })));
    const plain = track({ strum: 'off' }, notes);
    const shapes = (o: StudioNote[]) => [0, 2, 4, 6].map((b) => o.filter((n) => n.t === b).map((n) => n.p));
    expect(shapes(performNotes(plain.t, plain.r, () => 120))).toEqual(names.map((c) => voiceChord(c, STD)!.map((x) => x.midi)));
    const led = track({ strum: 'off', 'voice.lead': 1 }, notes);
    expect(shapes(performNotes(led.t, led.r, () => 120))).toEqual((voiceProgression(names, STD) as Fretted[][]).map((v) => v.map((x) => x.midi)));
  });

  it('the new playing parameters are registered for plucked strings', () => {
    expect(paramProblems('pluck', { 'chord.style': 'power', strum: 'travis', 'pick.div': 0.25, 'voice.lead': 1 })).toEqual([]);
    expect(paramProblems('pluck', { 'pick.div': 0.3 }).length).toBe(1);
  });
});
