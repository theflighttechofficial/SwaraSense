// Phase 8: the drum machine. Euclidean lanes match the reference for every k <= n <= 32, polymetric lanes realign at
// each sama, steps carry probability, flams and rolls, a fill is seeded, and pattern regions play.
import { describe, expect, it } from 'vitest';
import { euclid, euclidLane, fillPattern, newPattern, patternBeats, patternHits } from '../src/studio/drummachine';
import { compileEvents } from '../src/studio/compile';
import { blankProject, migrateProject, newTrack, type DrumPattern } from '../src/studio/model';

const str = (b: boolean[]) => b.map((x) => (x ? 'x' : '.')).join('');

/** Reference: the maximally even rhythm (onset i at floor(i * n / k)), the definition Euclidean rhythms meet. */
const evenRef = (k: number, n: number) => { const o = Array(n).fill(false); for (let i = 0; i < k; i++) o[Math.floor((i * n) / k)] = true; return o; };
const rotations = (s: string) => Array.from({ length: s.length }, (_, i) => s.slice(i) + s.slice(0, i));

describe('Euclidean rhythms', () => {
  it('match the classic rhythms (exactly where the onset comes first, as rotations otherwise)', () => {
    expect(str(euclid(2, 5))).toBe('x.x..');
    expect(str(euclid(3, 8))).toBe('x..x..x.'); // tresillo
    expect(str(euclid(5, 8))).toBe('x.xx.xx.'); // cinquillo
    // Toussaint lists these as rotations of the same necklaces
    for (const [k, n, r] of [[3, 4, 'x.xx'], [3, 7, 'x.x.x..'], [4, 9, 'x.x.x.x..'], [5, 12, 'x..x.x..x.x.'], [7, 12, 'x.xx.x.xx.x.'], [5, 16, 'x..x..x..x..x...']] as const) {
      expect(rotations(str(euclid(k, n))), `E(${k},${n})`).toContain(r);
    }
  });

  it('for every k <= n <= 32: k onsets, an onset first, and the same necklace as the maximally even reference', () => {
    for (let n = 1; n <= 32; n++) for (let k = 0; k <= n; k++) {
      const e = euclid(k, n);
      expect(e.length).toBe(n);
      expect(e.filter(Boolean).length, `E(${k},${n})`).toBe(k);
      if (k > 0) expect(e[0], `E(${k},${n}) starts on an onset`).toBe(true);
      // gaps between onsets differ by at most one step (maximal evenness)
      if (k > 1) {
        const on = e.flatMap((x, i) => (x ? [i] : []));
        const gaps = on.map((x, i) => ((on[(i + 1) % k] - x + n) % n) || n);
        expect(Math.max(...gaps) - Math.min(...gaps), `E(${k},${n}) ${str(e)}`).toBeLessThanOrEqual(1);
      }
      expect(rotations(str(evenRef(k, n))), `E(${k},${n})`).toContain(str(e));
    }
    expect(str(euclid(3, 8, 1))).toBe('.x..x..x');
  });
});

function pattern(): DrumPattern {
  const pt = newPattern('Groove', ['kick', 'snare', 'hat'], 4, 4);
  pt.lanes[1] = euclidLane(pt.lanes[1], 1, 3); // a 3-step lane: polymetre against 16
  pt.lanes[2] = euclidLane(pt.lanes[2], 4, 5); // a 5-step lane
  return pt;
}

describe('patterns', () => {
  it('polymetric lanes repeat on their own length and realign at every sama', () => {
    const pt = pattern();
    expect(patternBeats(pt)).toBe(4);
    const hits = patternHits(pt, 16, 'r');
    for (const sama of [0, 4, 8, 12]) {
      for (const pad of ['kick', 'snare', 'hat']) expect(hits.some((h) => h.s === pad && Math.abs(h.t - sama) < 1e-9), `${pad} at sama ${sama}`).toBe(true);
    }
    // inside a sama the 3-step snare lane falls every 3 steps (0, 0.75, 1.5, 2.25, 3, 3.75), not on the 16-step grid
    const sn = hits.filter((h) => h.s === 'snare' && h.t < 4).map((h) => h.t);
    expect(sn).toEqual([0, 0.75, 1.5, 2.25, 3, 3.75]);
    // and every sama is the same
    const cyc = (k: number) => hits.filter((h) => h.t >= k * 4 && h.t < (k + 1) * 4).map((h) => `${h.s}@${(h.t - k * 4).toFixed(4)}`);
    expect(cyc(1)).toEqual(cyc(0));
    expect(cyc(3)).toEqual(cyc(0));
  });

  it('lanes can run at their own rate; swing, flams and rolls', () => {
    const pt = newPattern('P', ['kick', 'hat'], 2, 4);
    pt.lanes[1] = { pad: 'hat', div: 3, steps: Array(6).fill({ v: 0.6 }) }; // triplet hats against 16ths
    let hits = patternHits(pt, 2, 'r');
    expect(hits.filter((h) => h.s === 'hat').map((h) => +h.t.toFixed(4))).toEqual([0, 0.3333, 0.6667, 1, 1.3333, 1.6667]);
    pt.lanes[1] = { pad: 'hat', steps: Array(8).fill({ v: 0.6 }), swing: 0.5 };
    hits = patternHits(pt, 2, 'r');
    expect(hits.filter((h) => h.s === 'hat').map((h) => h.t).slice(0, 4)).toEqual([0, 0.25 + 0.0625, 0.5, 0.75 + 0.0625]);
    pt.lanes[1] = { pad: 'snare', steps: [{ v: 0.9, f: 0.03 }, null, null, null, { v: 0.9, r: 3 }, null, null, null] };
    hits = patternHits(pt, 2, 'r').filter((h) => h.s === 'snare');
    expect(hits.map((h) => +h.t.toFixed(4))).toEqual([0, 1, 1.0833, 1.1667]); // the flam at 0 has no room before the start
    const later = patternHits({ ...pt, lanes: [{ pad: 'snare', steps: [null, { v: 0.9, f: 0.03 }] }] }, 1, 'r');
    expect(later.map((h) => [+h.t.toFixed(4), h.v < 0.5])).toEqual([[0.22, true], [0.25, false], [0.72, true], [0.75, false]]);
  });

  it('step probability is seeded: the same region always plays the same steps', () => {
    const pt = newPattern('P', ['hat'], 4, 4);
    pt.lanes[0].steps = Array(16).fill({ v: 0.7, p: 0.5 });
    const a = patternHits(pt, 64, 'r1'), b = patternHits(pt, 64, 'r1');
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(100); // 256 steps at 50%
    expect(a.length).toBeLessThan(156);
    expect(patternHits(pt, 64, 'r2')).not.toEqual(a);
  });

  it('a fill is seeded, busier at the end, and leaves the pattern itself alone', () => {
    const pt = pattern();
    const f1 = fillPattern(pt, 7), f2 = fillPattern(pt, 7);
    expect(f1.lanes).toEqual(f2.lanes);
    const sn = f1.lanes[1];
    expect(sn.steps.slice(12).every(Boolean)).toBe(true);
    expect(sn.steps[15]!.v).toBeGreaterThan(sn.steps[12]!.v);
    expect(pt.name).toBe('Groove');
    expect(f1.id).not.toBe(pt.id);
  });

  it('pattern regions play, chained one after another on the timeline, and survive a save', () => {
    const p = blankProject('dm');
    const t = newTrack('drums', 'Machine', 0);
    const a = pattern(), b = fillPattern(pattern(), 3);
    t.patterns = [a, b];
    t.regions = [
      { id: 'ra', name: 'A', start: 0, length: 12, pattern: a.id },
      { id: 'rb', name: 'Fill', start: 12, length: 4, pattern: b.id },
    ];
    p.tracks = [t];
    const ev = compileEvents(p).filter((e) => e.kind === 'hit');
    expect(ev.length).toBe(patternHits(a, 12, 'ra').length + patternHits(b, 4, 'rb').length);
    expect(ev.every((e) => e.t < 16)).toBe(true);
    expect(ev.some((e) => e.t >= 12)).toBe(true);
    const back = migrateProject(JSON.parse(JSON.stringify(p)));
    expect(back.tracks[0].patterns![0].lanes[1].len).toBe(3);
    expect(compileEvents(back).filter((e) => e.kind === 'hit').length).toBe(ev.length);
  });
});
