// Phase 17 (FEATURES.md F17.5): the play surface without its sound and its screen. Which swaras are where, the pitch
// under a finger, and what is written into the track: it has to play back as it was played.
import { describe, expect, it } from 'vitest';
import { STROKE_NAMES } from '../src/engine/drums';
import { CURVE_RATE, gamakaCurve, splineAt } from '../src/generate/gamaka';
import { Rng } from '../src/generate/rng';
import { autoValue, compileEvents, projectEnd } from '../src/studio/compile';
import { KITS } from '../src/studio/instruments/kits';
import { getPreset, presetPatch } from '../src/studio/instruments/presets';
import { blankProject, migrateProject, projectForFile, type AutoPoint, type Project, type StudioNote } from '../src/studio/model';
import {
  cutTouch, drumPads, drumRows, follow, homeOctave, keyRows, lastTouches, layOut, nearestSpot, octaveFor, oneAtATime, onStrip, PAD, padAt, padRows, partsOf, pitchAt, placeTouches, slideTime, spotsBetween, steer, STROKE_SETS, strips, strokeSetOf,
  type Follow, type Pass, type Row, type Touch,
} from '../src/studio/surface';
import { LETTER_KEYS, lettersOf } from '../src/studio/ui/hands';
import { tempoOf } from '../src/studio/tempo';
import { centsOf } from '../src/studio/tuning';
import { getRaga, RAGAS, WORLD_SCALES } from '../src/theory/ragas';

const inScale = (ragaId: string, tonicMidi = 61): Project => ({ ...blankProject('Surface'), ragaId, tonicMidi });
const lead = (over: Partial<Project> = {}, preset = 'str.section'): Project => {
  const p = { ...blankProject('Surface'), ...over };
  p.tracks = [{ ...p.tracks[0], patch: presetPatch(getPreset(preset)!) }, ...p.tracks.slice(1)];
  return p;
};
/** The pitch a swara sounds at, `s` semitones above Sa. */
const at = (p: Project, s: number) => p.tonicMidi + s + centsOf(p, p.tonicMidi + s) / 100;
/** A finger that goes to each of `steps` ([seconds after it came down, semitones above Sa]) as on the pads, or `sec` long. */
const played = (p: Project, on: number, off: number, steps: [number, number][], sec?: number): Touch => {
  const path: AutoPoint[] = [{ t: on, v: at(p, steps[0][1]) }];
  for (const [t, s] of steps.slice(1)) steer(path, on + t, at(p, s), sec ?? slideTime(at(p, s) - autoValue(path, on + t, 0)));
  return { on, off, v: 0.7, path };
};
const straight: Pass[] = [{ from: 0, to: Infinity, beat: 0 }];
const notesOf = (p: Project, region: string): StudioNote[] => p.tracks.flatMap((t) => t.regions).find((r) => r.id === region)!.notes!;

/** Pitch of the notes of a region, played back: the note's own pitch and its gamaka as the engine reads it, second by second. */
function heardAt(p: Project, n: StudioNote, beat0: number): { from: number; sec: number; pitch: (s: number) => number } {
  const T = tempoOf(p), from = T.secAt(beat0 + n.t), sec = T.dur(beat0 + n.t, n.d);
  const c = gamakaCurve({ ...n, p: n.p }, sec, T.bpmAt(beat0 + n.t));
  const own = n.p + centsOf(p, n.p) / 100;
  return { from, sec, pitch: (s) => {
    if (!c) return own;
    const x = Math.max(0, Math.min(c.length - 1, (s - from) * CURVE_RATE)), i = Math.min(c.length - 2, Math.floor(x));
    return own + (c[i] + (c[i + 1] - c[i]) * (x - i)) / 100;
  } };
}

describe('where the swaras are', () => {
  it('gives every raga and world scale its own notes, rising in every row', () => {
    for (const r of [...RAGAS, ...WORLD_SCALES]) {
      const p = inScale(r.id, 55 + (r.mela % 12));
      const rows = padRows(p, 0, 3);
      expect(rows.length).toBe(3);
      rows.forEach((row, i) => {
        expect(row.map((s) => s.p - p.tonicMidi - 12 * (i - 1)), r.id).toEqual([...r.notes, 12]);
        for (let k = 1; k < row.length; k++) expect(row[k].m, r.id).toBeGreaterThan(row[k - 1].m);
        for (const s of row) expect(s.m).toBeCloseTo(at(p, s.p - p.tonicMidi), 9);
      });
      expect(padRows(p, 0, 3, false)[1].map((s) => s.pc)).toEqual(r.notes);
      expect(keyRows(p, 0)[0].map((s) => s.p - p.tonicMidi)).toEqual([...r.notes, ...r.notes.map((n) => n + 12), 24]);
      expect(keyRows(p, 0, true).map((row) => row.length)).toEqual([r.notes.length + 1, r.notes.length + 1]);
      for (const s of strips(p, 0, 3)) expect(s.frets.every((f, k) => r.notes.includes(f.pc) && (!k || f.m > s.frets[k - 1].m)), r.id).toBe(true);
    }
  });

  it('marks what a raga has only going up or only coming down', () => {
    const ways = (id: string) => Object.fromEntries(padRows(inScale(id), 0, 2, false)[0].filter((s) => s.way).map((s) => [s.pc, s.way]));
    const bilahari = getRaga('bilahari'); // S R2 G3 P D2 S, coming down with all seven
    expect(bilahari.aro.length).toBeLessThan(bilahari.avaro.length);
    expect(ways('bilahari')).toEqual({ 5: 'down', 11: 'down' });
    expect(ways('kalyani')).toEqual({});
  });

  it('opens where the sound is at home', () => {
    const p = inScale('kalyani', 61);
    expect(homeOctave(p, 3, [48, 84])).toBe(0);
    expect(homeOctave(p, 3, [28, 55])).toBe(-2);
    expect(homeOctave(p, 3, [74, 108])).toBe(2);
    const row = padRows(p, homeOctave(p, 3, [28, 55]), 3);
    expect(row[0][0].p).toBeGreaterThanOrEqual(24);
  });

  it('keeps a finger on its pad until it is well into the next one', () => {
    expect([0, 0.13, 0.99, 1, -0.2].map((x) => padAt(8, x))).toEqual([0, 1, 7, 7, 0]);
    expect(padAt(8, 0.126, 0)).toBe(0);
    expect(padAt(8, 0.14, 0)).toBe(1);
    expect(padAt(8, 0.12, 1)).toBe(1);
    expect(padAt(8, 0.1, 1)).toBe(0);
    expect(padAt(8, 0.9, 0)).toBe(7);
  });

  it('knows the pads of a drum track', () => {
    for (const set of Object.values(STROKE_SETS)) for (const s of set) expect(STROKE_NAMES, s).toContain(s);
    const drums = blankProject().tracks[2];
    expect(drumPads(drums).map((d) => d.id)).toEqual(STROKE_SETS['Drum kit']);
    expect(drumPads(drums, 'Tabla').map((d) => d.name)).toContain('ge bend');
    const kit = { ...drums, patch: presetPatch(getPreset('kit.studio')!) };
    expect(drumPads(kit)[0]).toEqual({ id: 'kick', name: 'Kick', family: 'kick' });
    expect(strokeSetOf({ regions: [{ id: 'r', name: '', start: 0, length: 4, hits: [{ t: 0, s: 'dha', v: 1 }, { t: 1, s: 'na', v: 1 }] }] })).toBe('Tabla');
    expect(strokeSetOf({ regions: [] })).toBe('Drum kit');
  });
});

describe('what fits on a screen', () => {
  const spotsOf = (row: Row) => ('spots' in row ? row.spots : 'strip' in row ? row.strip.frets : []);

  it('no pad is narrower than a finger, and the highest row is on top, on any screen and in any scale', () => {
    for (const r of [...RAGAS, ...WORLD_SCALES]) for (const [w, h] of [[374, 477], [374, 300], [382, 720], [828, 311], [1043, 197], [1043, 90], [1900, 1000]]) {
      const p = inScale(r.id, 60);
      for (const layout of ['pads', 'keys', 'glide'] as const) {
        const rows = layOut(p, layout, 0, w, h);
        for (const row of rows) if ('spots' in row) expect(w / row.spots.length, `${r.id} ${layout} ${w}`).toBeGreaterThanOrEqual(PAD);
        if (h >= 110) expect(h / rows.length, `${layout} ${h}`).toBeGreaterThanOrEqual(55);
        const low = rows.map((row) => spotsOf(row)[0].p);
        expect(low).toEqual([...low].sort((a, b) => b - a));
        // without the upper Sa there is a row more than the eye needs, never a swara less
        for (const row of rows) expect(new Set(spotsOf(row).map((s) => s.pc)).size).toBe(r.notes.length);
      }
    }
    expect(layOut(inScale('kalyani'), 'pads', 0, 300, 300).map((row) => spotsOf(row).length)).toEqual([7, 7, 7]);
    expect(layOut(inScale('kalyani'), 'keys', 0, 1000, 300).length).toBe(1);
    expect(layOut(inScale('kalyani'), 'keys', 0, 380, 300).length).toBe(2);
  });

  it('goes up and down by octaves as far as MIDI notes go', () => {
    for (const tonic of [55, 60, 66]) for (const layout of ['pads', 'keys', 'glide'] as const) for (let shift = -9; shift <= 9; shift++) {
      const p = inScale('kharaharapriya', tonic), at = (n: number) => octaveFor(p, layout, [48, 84], n, 400);
      const all = layOut(p, layout, at(shift), 900, 400).flatMap(spotsOf).map((s) => s.p);
      expect(Math.min(...all)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...all)).toBeLessThanOrEqual(127);
      expect(at(shift) - at(shift - 1)).toBeLessThanOrEqual(1);
    }
    expect(octaveFor(inScale('mohanam', 60), 'pads', [28, 55], 0, 400)).toBe(-2);
    expect(octaveFor(inScale('mohanam', 60), 'pads', [28, 55], 1, 400)).toBe(-1);
  });

  it('puts every pad of a kit on the field, the first at the bottom left', () => {
    for (const kit of KITS) for (const [w, h] of [[374, 477], [828, 311], [1043, 197]]) {
      const pads = drumPads({ patch: { id: 'k', engine: 'drumkit', name: 'Kit', params: { kit: kit.id } } });
      const rows = drumRows(pads, w, h).map((row) => ('pads' in row ? row.pads : []));
      expect([...rows].reverse().flat().filter(Boolean)).toEqual(pads);
      expect(rows[rows.length - 1][0]?.id).toBe(pads[0].id);
      expect(new Set(rows.map((row) => row.length)).size).toBe(1);
      expect(Math.min(w / rows[0].length, h / rows.length), `${kit.id} ${w}`).toBeGreaterThanOrEqual(60);
    }
    expect(drumRows([], 300, 300)).toEqual([]);
  });

  it('gives each letter one cell, an octave to a row of letters', () => {
    const p = inScale('mohanam', 60);
    for (const r of [...RAGAS, ...WORLD_SCALES]) for (const layout of ['pads', 'keys', 'glide'] as const) for (const w of [374, 1043]) {
      const rows = layOut(inScale(r.id), layout, 0, w, 400), L = lettersOf(rows);
      expect(new Set(L.map((x) => x.code)).size, r.id).toBe(L.length);
      expect(new Set(L.map((x) => x.cell)).size, r.id).toBe(L.length);
      for (const x of L) { const [row, c] = x.cell.split(':').map(Number); expect(spotsOf(rows[row])[c], `${r.id} ${x.cell}`).toBeDefined(); expect(LETTER_KEYS.has(x.code)).toBe(true); }
      // Q, A and Z are each a Sa
      for (const x of L.filter((y) => 'QAZ'.includes(y.letter))) { const [row, c] = x.cell.split(':').map(Number); expect(spotsOf(rows[row])[c].pc, `${r.id} ${layout}`).toBe(0); }
    }
    expect(lettersOf(layOut(p, 'keys', 0, 1043, 200)).map((x) => x.letter).join('')).toBe('QWERTYASDFG');
    const kit = drumRows(drumPads({ patch: { id: 'k', engine: 'drumkit', name: 'Kit', params: { kit: 'studio' } } }), 374, 477), L = lettersOf(kit);
    expect(L.length).toBe(14);
    expect(new Set(L.map((x) => x.cell)).size).toBe(14);
  });
});

describe('the pitch along a strip', () => {
  const scales = ['kalyani', 'mohanam', 'todi', 'hamsadhwani', 'maqam-rast', 'gamelan-slendro', 'bilahari'].map((id) => inScale(id));

  it('goes on without steps, never falls and meets every swara, at any magnet', () => {
    for (const p of scales) for (const s of strips(p, 0, 2)) for (const magnet of [0, 0.2, 0.5, 0.8, 1]) {
      const N = 4000, y = Array.from({ length: N + 1 }, (_, i) => pitchAt(s, i / N, magnet)), up = y.slice(1).map((m, i) => m - y[i]);
      expect(y[0]).toBe(s.frets[0].m);
      expect(Math.min(...up)).toBeGreaterThanOrEqual(-1e-12);
      expect(Math.max(...up)).toBeLessThan(0.02 * Math.max(...s.frets.slice(1).map((f, i) => f.m - s.frets[i].m))); // 4000 places on the strip: no jump anywhere
      expect(y[N]).toBe(s.frets[s.frets.length - 1].m);
      for (const f of s.frets) expect(pitchAt(s, (f.m - s.lo) / (s.hi - s.lo), magnet)).toBeCloseTo(f.m, 9);
    }
  });

  it('is held near a swara the longer the tighter the magnet', () => {
    const s = strips(scales[0], 0, 2)[0];
    const inTune = (magnet: number) => { let n = 0; for (let i = 0; i <= 2000; i++) { const m = pitchAt(s, i / 2000, magnet); if (Math.abs(nearestSpot(s.frets, m).m - m) < 0.05) n++; } return n / 2001; };
    const share = [0, 0.25, 0.5, 0.75, 1].map(inTune);
    for (let i = 1; i < share.length; i++) expect(share[i]).toBeGreaterThan(share[i - 1]);
    expect(share[0]).toBeLessThan(0.2);
    expect(share[4]).toBeGreaterThan(0.85);
  });

  it('lets a finger land in tune, wherever it lands, and follows it from there', () => {
    const rng = new Rng(17);
    for (const p of scales) for (const s of strips(p, 0, 2)) for (let k = 0; k < 40; k++) {
      const x0 = rng.next(), magnet = 0.05 + 0.95 * rng.next(), finger = onStrip(s, x0, magnet);
      const start = finger(x0);
      expect(Math.min(...s.frets.map((f) => Math.abs(f.m - start)))).toBeLessThan(1e-9);
      const y = Array.from({ length: 1001 }, (_, i) => finger(x0 + ((1 - x0) * i) / 1000)), up = y.slice(1).map((m, i) => m - y[i]);
      expect(Math.min(...up)).toBeGreaterThanOrEqual(-1e-9);
      expect(Math.max(...up)).toBeLessThan(0.3);
      expect(y[1000]).toBeCloseTo(pitchAt(s, 1, magnet), 6);
    }
    // a bare string sounds where the finger is
    const s = strips(scales[0], 0, 2)[0];
    expect(onStrip(s, 0.31, 0)(0.31)).toBe(pitchAt(s, 0.31, 0));
  });
});

describe('what is written', () => {
  it('stays within 15 cents of any finger, also as the engine reads it', () => {
    const rng = new Rng(5);
    let points = 0, seconds = 0;
    for (let k = 0; k < 120; k++) {
      const p = lead({ ragaId: ['kalyani', 'mohanam', 'todi', 'maqam-bayati', 'gamelan-slendro'][k % 5], bpm: 60 + 10 * (k % 9) });
      const s = strips(p, 0, 2)[k % 2], magnet = rng.next();
      const len = 0.15 + 3 * rng.next();
      // the hand moves to somewhere else along the strip every now and then, and shakes there or rests
      let x = rng.next(), from = x, to = x, t0 = 0, t1 = 0.1, shake = 0;
      const finger = onStrip(s, x, magnet), path: AutoPoint[] = [{ t: 0, v: finger(x) }];
      for (let t = 1 / 60; t < len; t += 1 / 60) {
        if (t >= t1) { from = x; to = Math.max(0, Math.min(1, x + (rng.next() - 0.5) * 0.4)); t0 = t; t1 = t + 0.15 + 0.6 * rng.next(); shake = rng.next() < 0.5 ? 0.03 * rng.next() : 0; }
        const u = Math.min(1, (t - t0) / 0.15);
        x = from + (to - from) * u * u * (3 - 2 * u) + shake * Math.sin(2 * Math.PI * 5.5 * (t - t0));
        steer(path, t, finger(x), 1 / 60);
      }
      const touch: Touch = { on: 0, off: len, v: 0.8, path };
      const res = placeTouches(p, p.tracks[0].id, [touch], straight)!;
      const [n] = notesOf(res.project, res.region);
      expect(res.count).toBe(1);
      points += n.g?.curve?.length ?? 0; seconds += len;
      const back = heardAt(p, n, 0), own = n.p + centsOf(p, n.p) / 100;
      let off = 0, offHeard = 0;
      for (let sec = 0; sec <= len; sec += 0.002) {
        const want = autoValue(path, sec, 0), y = back.pitch(sec);
        off = Math.max(off, Math.abs(own + (n.g ? splineAt(n.g.curve!, sec / len) / 100 : 0) - want));
        // the engine reads the curve 120 times a second: a jump of many semitones can sound a sample early or late, never off
        const near = [want, autoValue(path, sec - 0.005, 0), autoValue(path, sec + 0.005, 0)];
        offHeard = Math.max(offHeard, y - Math.max(...near), Math.min(...near) - y);
      }
      expect(off, `path ${k}`).toBeLessThan(0.15);
      expect(offHeard, `path ${k}`).toBeLessThan(0.15);
    }
    expect(points / seconds).toBeLessThan(30);
  });

  it('is a plain note without a slide, and few points with one', () => {
    const p = lead();
    const [plain] = partsOf(p, played(p, 1, 2, [[0, 4]]));
    expect(plain).toEqual({ p: 65, from: 1, to: 2 });
    const [slid] = partsOf(p, played(p, 0, 2, [[0, 0], [0.4, 2]]));
    expect(slid.p).toBe(63); // Ri was held longer than Sa
    expect(slid.g).toMatchObject({ kind: 'curve', tempo: false });
    expect(slid.g!.curve!.length).toBeLessThanOrEqual(6);
    expect(slid.g!.curve![0]).toEqual({ t: 0, c: -200 });
    expect(slid.g!.curve!.at(-1)).toEqual({ t: 1, c: 0 });
  });

  it('a kampita becomes one note on the swara it is shaken from', () => {
    const p = lead();
    // from Ga up to Ma and back six times, resting on Ga
    const steps: [number, number][] = [[0, 4]];
    for (let i = 0; i < 6; i++) steps.push([0.3 + i * 0.2, 6], [0.36 + i * 0.2, 4]);
    const [n] = partsOf(p, played(p, 0, 1.8, steps));
    expect(n.p).toBe(65);
    expect(Math.max(...n.g!.curve!.map((q) => q.c))).toBeGreaterThan(150);
    expect(partsOf(p, played(p, 0, 1.8, steps), true).length).toBe(1);
  });

  it('the second way gives a note for every swara held, joined by slides', () => {
    const p = lead();
    const t = played(p, 0, 2.5, [[0, 0], [0.5, 2], [1, 4], [1.04, 6], [1.06, 7], [1.9, 4]]);
    const parts = partsOf(p, t, true);
    expect(parts.map((x) => x.p - 61)).toEqual([0, 2, 7, 4]); // Ga and Ma were only passed on the way to Pa
    expect(parts[0].g).toBeUndefined();
    expect(parts.slice(1).map((x) => x.g)).toEqual([{ kind: 'slide', ref: 61 }, { kind: 'slide', ref: 63 }, { kind: 'slide', ref: 68 }]);
    expect(parts[0].from).toBe(0);
    for (let i = 1; i < parts.length; i++) expect(parts[i].from).toBe(parts[i - 1].to);
    expect(parts.at(-1)!.to).toBe(2.5);
    // written, the notes sound on their swaras where the finger held them
    const res = placeTouches(p, p.tracks[0].id, [t], straight, { each: true })!;
    const notes = notesOf(res.project, res.region);
    expect(notes.length).toBe(4);
    for (const sec of [0.3, 0.8, 1.6, 2.3]) {
      const n = notes.find((x) => { const b = tempoOf(p).beatAt(sec); return x.t <= b && x.t + x.d > b; })!;
      expect(Math.abs(heardAt(p, n, 0).pitch(sec) - autoValue(t.path, sec, 0))).toBeLessThan(0.05);
    }
  });

  it('keeps to the tuning of a scale with its own', () => {
    const p = lead({ ragaId: 'maqam-rast' });
    const t = played(p, 0, 1.5, [[0, 2], [0.4, 4]]);
    const res = placeTouches(p, p.tracks[0].id, [t], straight)!;
    const [n] = notesOf(res.project, res.region), back = heardAt(res.project, n, 0);
    expect(centsOf(p, p.tonicMidi + 4)).toBe(-50);
    expect(back.pitch(0.1)).toBeCloseTo(at(p, 2), 2);
    expect(back.pitch(1.2)).toBeCloseTo(at(p, 4), 2);
  });

  it('an instrument that plays one note at a time gets the newest finger', () => {
    const p = lead({}, 'ind.violin');
    const a = played(p, 0, 3, [[0, 0]]), b = played(p, 1, 2, [[0, 2]]), c = played(p, 1.5, 1.8, [[0, 4]]);
    expect(oneAtATime([c, a, b]).map((t) => [autoValue(t.path, t.on, 0) - 61, t.on, t.off])).toEqual([[0, 0, 1], [2, 1, 1.5], [4, 1.5, 1.8], [2, 1.8, 2], [0, 2, 3]]);
    const mono = placeTouches(p, p.tracks[0].id, [a, b, c], straight)!;
    const notes = notesOf(mono.project, mono.region);
    expect(notes.length).toBe(5);
    // each goes on into the next by a hair, as the fingers did, so that it glides there again
    for (let i = 1; i < notes.length; i++) expect(notes[i - 1].t + notes[i - 1].d - notes[i].t).toBeCloseTo(1 / 64, 5);
    const many = lead();
    expect(placeTouches(many, many.tracks[0].id, [a, b, c], straight)!.count).toBe(3);
    // a finger that had gone before the next came, and a slide in the next note: no glide from one into the other
    const apart = placeTouches(p, p.tracks[0].id, [played(p, 0, 0.9, [[0, 0]]), played(p, 1, 2, [[0, 2], [0.5, 4]]), played(p, 1.9, 3, [[0, 7], [0.5, 9]])], straight)!;
    const [x, y, z] = notesOf(apart.project, apart.region), T = tempoOf(p);
    expect(x.d).toBeCloseTo(T.beatAt(0.9), 5);
    expect(y.t + y.d).toBeCloseTo(z.t, 5);
    // on the grid they stay joined, and two that land on one place of it do not sound together
    const on = (g: number, ...t: Touch[]) => { const r = placeTouches(p, p.tracks[0].id, t, straight, { grid: g })!; return notesOf(r.project, r.region); };
    const snapped = on(0.5, a, b, c);
    for (let i = 1; i < snapped.length; i++) expect(snapped[i - 1].t + snapped[i - 1].d - snapped[i].t).toBeCloseTo(1 / 64, 5);
    expect(snapped.every((n) => Math.abs(n.t * 2 - Math.round(n.t * 2)) < 1e-6)).toBe(true);
    const grace = on(1, played(p, 0, 0.06, [[0, 2]]), played(p, 0.06, 1, [[0, 0]]));
    expect(grace.map((n) => n.p - 61)).toEqual([2, 0]);
    expect(grace[0].t).toBe(0);
    expect(grace[1].t).toBeCloseTo(T.beatAt(0.06), 5);
  });

  it('writes vibrato into the mod lane, only when it was used', () => {
    const p = lead();
    const t = { ...played(p, 2, 4, [[0, 4]]), mod: [{ t: 2, v: 0 }, { t: 2.5, v: 0 }, { t: 3, v: 0.8 }, { t: 3.5, v: 0.8 }, { t: 4, v: 0.3 }] };
    const res = placeTouches(p, p.tracks[0].id, [t], straight)!;
    const r = res.project.tracks[0].regions[0], T = tempoOf(p), mod = r.cc!.mod!;
    for (const [sec, v] of [[1.9, 0], [2.2, 0], [2.75, 0.4], [3.2, 0.8], [3.75, 0.55], [4.2, 0]]) expect(autoValue(mod, T.beatAt(sec) - r.start, 0)).toBeCloseTo(v, 1);
    expect(mod.length).toBeLessThan(9);
    const still = placeTouches(p, p.tracks[0].id, [{ ...t, mod: [{ t: 2, v: 0 }, { t: 4, v: 0.02 }] }], straight)!;
    expect(still.project.tracks[0].regions[0].cc).toBeUndefined();
  });
});

describe('at the beats where it was heard', () => {
  const p = lead({ bpm: 120, tempoMap: [{ beat: 8, bpm: 60 }, { beat: 16, bpm: 90, ramp: true }], timeSig: { num: 4, den: 4 } });
  const T = tempoOf(p);
  /** touches on the swaras of a scale, one on each of the beats, as someone plays who hears the song `late` seconds late */
  const onBeats = (beats: number[], pass: Pass, late: number) => beats.map((b, i) => played(p, pass.from + T.secAt(b) - T.secAt(pass.beat) + late, pass.from + T.secAt(b + 0.5) - T.secAt(pass.beat) + late, [[0, [0, 2, 4, 6, 7][i % 5]]]));

  it('across a change of tempo, whatever the delay of the device', () => {
    const pass: Pass = { from: 12.5, to: Infinity, beat: 4 };
    for (const late of [0, 0.035, 0.21]) {
      const beats = [4, 5, 6.5, 7.75, 8, 9, 11.25, 14, 15.5, 17];
      const res = placeTouches(p, p.tracks[0].id, onBeats(beats, pass, late), [pass], { late })!;
      const r = res.project.tracks[0].regions[0];
      expect([r.start, r.length]).toEqual([4, 16]); // whole bars around them
      notesOf(res.project, res.region).forEach((n, i) => {
        expect(r.start + n.t).toBeCloseTo(beats[i], 4);
        expect(n.d).toBeCloseTo(0.5, 4);
      });
      // and they are all there when it is played
      expect(compileEvents(res.project, { onlyTrack: p.tracks[0].id }).filter((e) => e.kind === 'note').map((e) => Math.round(e.t * 1e3) / 1e3)).toEqual(beats);
      expect(projectEnd(res.project)).toBe(20);
    }
  });

  it('follows the transport: a count-in, the start, a loop and a jump', () => {
    const q = { ...p, loop: { on: true, start: 4, end: 8 } };
    const f: Follow = { passes: [] };
    const t0 = 100.03; // beat 2 is heard here, after a count-in
    const L = tempoOf(q).dur(4, 4), toLoop = tempoOf(q).dur(2, 6);
    const beatAt = (t: number) => (t < t0 ? 2 : t < t0 + toLoop ? T.beatAt(T.secAt(2) + t - t0) : T.beatAt(T.secAt(4) + ((t - t0 - toLoop) % L)));
    for (let t = 98; t < t0 + toLoop + 2.5 * L; t += 0.0163) follow(q, f, t, beatAt(t));
    expect(f.passes.length).toBe(4);
    expect(f.passes.map((x) => x.beat)).toEqual([2, 4, 4, 4]);
    [t0, t0 + toLoop, t0 + toLoop + L, t0 + toLoop + 2 * L].forEach((t, i) => { expect(f.passes[i].from).toBeCloseTo(t, 6); if (i) expect(f.passes[i - 1].to).toBeCloseTo(t, 6); });
    follow(q, f, 120, null);
    expect(f.passes[3].to).toBeLessThan(120.001);
    // someone who joins while it plays
    const g: Follow = { passes: [] };
    for (let t = 0; t < 1; t += 0.016) follow(p, g, t, T.beatAt(3 + t));
    expect(g.passes.length).toBe(1);
    expect(T.secAt(g.passes[0].beat) - g.passes[0].from).toBeCloseTo(3, 6);
    // a jump: the new graph stands at its beat for a moment before it runs
    for (let t = 1; t < 2; t += 0.016) follow(p, g, t, t < 1.08 ? 12 : T.beatAt(T.secAt(12) + t - 1.08));
    const last = g.passes[g.passes.length - 1];
    expect(last.beat).toBe(12);
    expect(last.from).toBeCloseTo(1.08, 6);
  });

  it('cuts a note to the pass it was mostly heard in', () => {
    const passes: Pass[] = [{ from: 10, to: 12, beat: 4 }, { from: 12, to: Infinity, beat: 4 }];
    const place = (on: number, off: number) => { const r = placeTouches(p, p.tracks[0].id, [played(p, on, off, [[0, 0]])], passes); return r ? notesOf(r.project, r.region).map((n) => [r.project.tracks[0].regions[0].start + n.t, n.d]) : null; };
    expect(place(11, 12.4)).toEqual([[6, 2]]); // held over the end of the loop: it ends there
    expect(place(11.96, 12.5)).toEqual([[4, 1]]); // a little early for the next round
    expect(place(9.9, 10.5)).toEqual([[4, 1]]); // a little early for the start
    expect(place(8, 9.5)).toBeNull(); // during the count-in
  });

  it('goes into the region that covers it, else into a new one', () => {
    const q = { ...p, tracks: p.tracks.map((t, i) => (i ? t : { ...t, regions: [{ id: 'old', name: 'Tune', start: 0, length: 8, notes: [{ t: 1, d: 1, p: 61, v: 0.8 }], cc: { mod: [{ t: 0, v: 0.1 }, { t: 7, v: 0.1 }] } }] })) };
    const pass: Pass = { from: 0, to: Infinity, beat: 0 };
    const inside = placeTouches(q, q.tracks[0].id, onBeats([2, 3], pass, 0), [pass])!;
    expect(inside.region).toBe('old');
    expect(inside.project.tracks[0].regions.length).toBe(1);
    expect(notesOf(inside.project, 'old').map((n) => n.t)).toEqual([1, 2, 3]);
    expect(inside.project.tracks[0].regions[0].cc).toEqual({ mod: [{ t: 0, v: 0.1 }, { t: 7, v: 0.1 }] });
    const over = placeTouches(q, q.tracks[0].id, onBeats([7, 9], pass, 0), [pass])!;
    expect(over.project.tracks[0].regions.length).toBe(2);
    expect(over.project.tracks[0].regions[1]).toMatchObject({ start: 4, length: 8 });
    // kept at the playhead: a region of its own that starts there
    const keep = placeTouches(q, q.tracks[0].id, [played(q, 50, 50.4, [[0, 0]]), played(q, 50.5, 51, [[0, 2]])], [{ from: 50, to: Infinity, beat: 3 }], { at: 3, name: 'Kept' })!;
    expect(keep.project.tracks[0].regions[1]).toMatchObject({ name: 'Kept', start: 3, length: 4 });
    expect(notesOf(keep.project, keep.region).map((n) => n.t)).toEqual([0, 1]);
    expect(placeTouches(q, 'gone', onBeats([2], pass, 0), [pass])).toBeNull();
    expect(placeTouches(q, q.tracks[0].id, [], [pass])).toBeNull();
  });

  it('writes drum pads as hits, on the grid when asked', () => {
    const drums = p.tracks[2].id, hit = (on: number, pad: string): Touch => ({ on, off: on + 0.05, v: 0.6, path: [], pad });
    const pass: Pass = { from: 5, to: Infinity, beat: 0 };
    const touches = [hit(5.01, 'kick'), hit(5.26, 'hat'), hit(5.49, 'snare'), hit(4.97, 'crash'), hit(4.5, 'tom')];
    const free = placeTouches(p, drums, touches, [pass])!;
    expect(free.count).toBe(4);
    expect(free.project.tracks[2].regions[0].hits!.map((h) => [h.s, h.t])).toEqual([['crash', 0], ['kick', 0.02], ['hat', 0.52], ['snare', 0.98]]);
    const tight = placeTouches(p, drums, touches, [pass], { grid: 0.25 })!;
    expect(tight.project.tracks[2].regions[0].hits!.map((h) => h.t)).toEqual([0, 0, 0.5, 1]);
  });

  it('keeps the last phrase', () => {
    const line = [0, 0.5, 4, 4.4, 5].map((t) => played(p, t, t + 0.45, [[0, 0]]));
    expect(lastTouches(line).map((t) => t.on)).toEqual([4, 4.4, 5]);
    expect(lastTouches([])).toEqual([]);
    const held = [played(p, 0, 9, [[0, 0]]), played(p, 1, 1.2, [[0, 2]]), played(p, 6, 6.4, [[0, 4]])]; // a held note keeps the phrase together
    expect(lastTouches(held).length).toBe(3);
  });
});

describe('the project', () => {
  it('opens again unchanged with what was recorded', () => {
    let p = lead({ ragaId: 'maqam-rast', bpm: 97 });
    const t = { ...played(p, 0.3, 2.2, [[0, 0], [0.5, 2], [1.1, 4], [1.5, 2]]), mod: [{ t: 0.3, v: 0 }, { t: 1, v: 0.9 }, { t: 2.2, v: 0.4 }] };
    p = placeTouches(p, p.tracks[0].id, [t], straight)!.project;
    p = placeTouches(p, p.tracks[0].id, [t], straight, { each: true, at: 16 })!.project;
    p = placeTouches(p, p.tracks[2].id, [{ on: 1, off: 1.1, v: 0.5, path: [], pad: 'snare' }], straight)!.project;
    const q = migrateProject(JSON.parse(JSON.stringify(p)));
    expect(q).toEqual(JSON.parse(JSON.stringify(p)));
    expect(migrateProject(JSON.parse(JSON.stringify(projectForFile(p))))).toEqual({ ...q, schema: p.schema });
    expect(q.schema).toBe(p.schema);
  });

  it('cuts a touch without moving its pitch', () => {
    const p = lead(), t = played(p, 1, 3, [[0, 0], [0.5, 7], [1.2, 4]]);
    const c = cutTouch(t, 1.52, 2.4)!;
    for (let s = 1.52; s <= 2.4; s += 0.01) expect(autoValue(c.path, s, 0)).toBeCloseTo(autoValue(t.path, s, 0), 9);
    expect([c.on, c.off]).toEqual([1.52, 2.4]);
    expect(cutTouch(t, 4, 5)).toBeNull();
    expect(spotsBetween(p, 61, 73).length).toBe(8);
  });
});
