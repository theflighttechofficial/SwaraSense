// Phase 8: the gamaka editor. Curve gamakas ({t, c} points, spline-interpolated), the named library, the tempo rule,
// MIDI pitch bend with a wide enough bend range. The old gamaka kinds keep their exact curves.
import { describe, expect, it } from 'vitest';
import { gamakaCurve } from '../src/generate/gamaka';
import type { Gamaka, NoteEv } from '../src/generate/types';

const hashCurve = (c: Float32Array | null): string => {
  if (!c) return 'null';
  let h = 0x811c9dc5;
  for (const v of c) { const s = v.toFixed(4); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } }
  return `${c.length}:${(h >>> 0).toString(16)}`;
};

describe('old gamaka kinds are frozen', () => {
  it('fingerprints slide, kampita, nokku and vibrato at several lengths', () => {
    const kinds: Gamaka[] = [
      { kind: 'slide', ref: 57 }, { kind: 'slide', ref: 64 }, { kind: 'kampita', ref: 62, depth: 0.8, rate: 6 }, { kind: 'kampita', ref: 61, depth: 0.5, rate: 4.5 },
      { kind: 'nokku', ref: 62 }, { kind: 'vibrato', depth: 0.5 }, { kind: 'vibrato' }, { kind: 'plain' },
    ];
    const out: Record<string, string> = {};
    for (const g of kinds) for (const sec of [0.12, 0.4, 0.9, 2.1]) out[`${g.kind}/${g.ref ?? '-'}/${g.depth ?? '-'}/${sec}`] = hashCurve(gamakaCurve({ t: 0, d: 1, p: 60, v: 0.8, g } as NoteEv, sec));
    expect(out).toMatchInlineSnapshot(`
      {
        "kampita/61/0.5/0.12": "16:968f52ac",
        "kampita/61/0.5/0.4": "49:d9e84b19",
        "kampita/61/0.5/0.9": "109:f89b78f7",
        "kampita/61/0.5/2.1": "253:958b7340",
        "kampita/62/0.8/0.12": "16:abb49132",
        "kampita/62/0.8/0.4": "49:39ba3c7",
        "kampita/62/0.8/0.9": "109:a8776a24",
        "kampita/62/0.8/2.1": "253:43ee6736",
        "nokku/62/-/0.12": "16:31e198e4",
        "nokku/62/-/0.4": "49:d78630eb",
        "nokku/62/-/0.9": "109:3191d60b",
        "nokku/62/-/2.1": "253:b9967d8b",
        "plain/-/-/0.12": "null",
        "plain/-/-/0.4": "null",
        "plain/-/-/0.9": "null",
        "plain/-/-/2.1": "null",
        "slide/57/-/0.12": "16:2ad03023",
        "slide/57/-/0.4": "49:39ab095b",
        "slide/57/-/0.9": "109:713958fb",
        "slide/57/-/2.1": "253:e3dd87b",
        "slide/64/-/0.12": "16:a5007b97",
        "slide/64/-/0.4": "49:d6559965",
        "slide/64/-/0.9": "109:fc9101c5",
        "slide/64/-/2.1": "253:ca12a245",
        "vibrato/-/-/0.12": "16:fe4ce0ee",
        "vibrato/-/-/0.4": "49:9bedb10e",
        "vibrato/-/-/0.9": "109:ab6c1725",
        "vibrato/-/-/2.1": "253:4330aade",
        "vibrato/-/0.5/0.12": "16:fe4ce0ee",
        "vibrato/-/0.5/0.4": "49:9bedb10e",
        "vibrato/-/0.5/0.9": "109:ab6c1725",
        "vibrato/-/0.5/2.1": "253:4330aade",
      }
    `);
  });
});

describe('drawn gamakas', async () => {
  const { splineAt, tempoDepth, CURVE_RATE } = await import('../src/generate/gamaka');
  const { GAMAKA_LIBRARY, libraryGamaka, curveFromKind } = await import('../src/theory/gamakas');
  const { GLOSSARY_BY_KEY } = await import('../src/theory/glossary');
  const { parseMidi, projectToMidi } = await import('../src/studio/exporter');
  const { blankProject, newTrack } = await import('../src/studio/model');

  it('the spline passes through every point and never swings past its neighbours', () => {
    const pts = [{ t: 0, c: 0 }, { t: 0.2, c: 200 }, { t: 0.4, c: 0 }, { t: 0.7, c: -150 }, { t: 1, c: 0 }];
    for (const p of pts) expect(splineAt(pts, p.t)).toBeCloseTo(p.c, 6);
    for (let i = 0; i < pts.length - 1; i++) {
      const lo = Math.min(pts[i].c, pts[i + 1].c), hi = Math.max(pts[i].c, pts[i + 1].c);
      for (let k = 1; k < 20; k++) {
        const v = splineAt(pts, pts[i].t + ((pts[i + 1].t - pts[i].t) * k) / 20);
        expect(v).toBeGreaterThanOrEqual(lo - 1e-6);
        expect(v).toBeLessThanOrEqual(hi + 1e-6);
      }
    }
    expect(splineAt([{ t: 0.2, c: 50 }], 0.9)).toBe(50);
  });

  it('a drawn curve plays at the note length, scaled by the tempo rule unless it is off', () => {
    const g = { kind: 'curve' as const, curve: [{ t: 0, c: -200 }, { t: 0.5, c: 0 }, { t: 1, c: 0 }] };
    const c = gamakaCurve({ t: 0, d: 1, p: 60, v: 1, g } as NoteEv, 1)!;
    expect(c.length).toBe(CURVE_RATE + 1);
    expect(c[0]).toBeCloseTo(-200, 3);
    expect(c[CURVE_RATE]).toBeCloseTo(0, 3);
    expect(tempoDepth(40)).toBe(1);
    expect(tempoDepth(100)).toBeCloseTo(0.7);
    expect(tempoDepth(400)).toBe(0.25);
    const fast = gamakaCurve({ t: 0, d: 1, p: 60, v: 1, g } as NoteEv, 1, 140)!;
    expect(fast[0]).toBeCloseTo(-200 * 0.5, 3);
    const off = gamakaCurve({ t: 0, d: 1, p: 60, v: 1, g: { ...g, tempo: false } } as NoteEv, 1, 140)!;
    expect(off[0]).toBeCloseTo(-200, 3);
    expect(gamakaCurve({ t: 0, d: 1, p: 60, v: 1, g: { kind: 'curve', curve: [{ t: 0, c: 0 }] } } as NoteEv, 1)).toBeNull();
  });

  it('every library gamaka has a glossary tooltip and scales to its width', () => {
    expect(GAMAKA_LIBRARY.map((g) => g.id)).toEqual(['kampita', 'jaru-up', 'jaru-down', 'nokku', 'odukkal', 'orikkai', 'sphuritam', 'pratyahatam', 'khandippu']);
    for (const g of GAMAKA_LIBRARY) {
      expect(GLOSSARY_BY_KEY[g.glossary], g.id).toBeDefined();
      expect(g.shape[0].t).toBe(0);
      expect(g.shape[g.shape.length - 1].t).toBe(1);
    }
    expect(libraryGamaka('jaru-up', 300).curve![0].c).toBe(-300);
    expect(Math.max(...libraryGamaka('kampita', 100).curve!.map((p) => p.c))).toBe(100);
  });

  it('an old kind opens in the editor as a curve close to its own sound', () => {
    for (const g of [{ kind: 'kampita' as const, ref: 62, depth: 0.8, rate: 6 }, { kind: 'slide' as const, ref: 57 }, { kind: 'nokku' as const, ref: 62 }]) {
      const orig = gamakaCurve({ t: 0, d: 1, p: 60, v: 1, g } as NoteEv, 1)!;
      const edited = curveFromKind(g, 60, 1);
      const back = gamakaCurve({ t: 0, d: 1, p: 60, v: 1, g: edited } as NoteEv, 1)!;
      let worst = 0;
      for (let i = 0; i < orig.length; i++) worst = Math.max(worst, Math.abs(orig[i] - back[i]));
      expect(worst, g.kind).toBeLessThan(25);
    }
  });

  it('a drawn curve round-trips through MIDI pitch bend, with the bend range widened to reach it', async () => {
    const p = blankProject('g');
    p.bpm = 60;
    const t = newTrack('instrument', 'Veena', 0);
    t.patch = { id: 'x', engine: 'synth', name: 'x', params: {} };
    const curve = [{ t: 0, c: 0 }, { t: 0.5, c: 500 }, { t: 1, c: 0 }];
    t.regions = [{ id: 'r', name: '', start: 0, length: 4, notes: [{ t: 0, d: 2, p: 60, v: 0.8, g: { kind: 'curve', curve, tempo: false } }] }];
    p.tracks = [t];
    const bytes = new Uint8Array(await projectToMidi(p, { pitchBend: true }).arrayBuffer());
    expect(Array.from(bytes).join(',')).toContain('6,5'); // RPN data entry: 5 semitones
    const m = parseMidi(bytes);
    const pb = m.tracks.find((x) => x.notes.length)!.cc.pb!;
    let worst = 0;
    for (const x of pb.filter((q) => q.t < 2 - 1e-6)) worst = Math.max(worst, Math.abs(x.v * 500 - splineAt(curve, x.t / 2)));
    expect(pb.length).toBeGreaterThan(20);
    expect(worst).toBeLessThan(25); // a step every 64th note of a 2-beat note
  });
});
