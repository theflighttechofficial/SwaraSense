// Phase 9: where recordings land (punch, loop takes), comping, MIDI capture and per-device latency.
import { describe, expect, it } from 'vitest';
import { compAudio, latencyFor, planTakes, setLatencyFor, swipe, takeAt, takeRefs } from '../src/studio/recording';
import { CaptureBuffer, lastPhrase, phraseNotes } from '../src/studio/capture';
import { blankProject } from '../src/studio/model';

const proj = () => { const p = blankProject('rec'); p.bpm = 120; return p; };

describe('recording plans', () => {
  it('plain, punched and looped recordings', () => {
    const p = proj();
    expect(planTakes(p, { startBeat: 4, latency: 0.02, duration: 4.02 })).toEqual({ start: 4, length: 8, offsets: [0.02] });
    // punch 8..12 while recording from beat 4 for 6 s (to beat 16): keep beats 8..12, 2 s in
    expect(planTakes(p, { startBeat: 4, latency: 0, duration: 6, punch: { in: 8, out: 12 } })).toEqual({ start: 8, length: 4, offsets: [2] });
    // loop 8..16 (4 s a pass), started at beat 4 (2 s before), 15 s recorded: passes at 2, 6, 10 s; the one at 14 s is too short
    const loop = planTakes(p, { startBeat: 4, latency: 0.01, duration: 15.01, loop: { start: 8, end: 16 } })!;
    expect(loop.start).toBe(8);
    expect(loop.length).toBe(8);
    expect(loop.offsets.map((x) => Math.round(x * 1000) / 1000)).toEqual([2.01, 6.01, 10.01]);
    expect(takeRefs({ clipId: 'c', duration: 15, gain: 1, fadeIn: 0, fadeOut: 0 }, loop).map((t) => t.offset)).toEqual(loop.offsets);
    // started inside the loop: the first, partial pass is not a take
    const inside = planTakes(p, { startBeat: 10, latency: 0, duration: 8.9, loop: { start: 8, end: 16 } })!;
    expect(inside.offsets.map((x) => Math.round(x * 1000) / 1000)).toEqual([3]);
    expect(planTakes(p, { startBeat: 0, latency: 0.2, duration: 0.2 })).toBeNull();
    // the recorder starts a few milliseconds after the loop start: the first pass still counts
    expect(planTakes(p, { startBeat: 8.04, latency: 0, duration: 9, loop: { start: 8, end: 16 } })!.offsets.length).toBe(2);
  });
});

describe('comping', () => {
  it('swipes replace what they cover and join with their own take', () => {
    let s = [{ take: 2, from: 0, to: 4 }];
    s = swipe(s, 0, 1, 2);
    expect(s).toEqual([{ take: 2, from: 0, to: 1 }, { take: 0, from: 1, to: 2 }, { take: 2, from: 2, to: 4 }]);
    s = swipe(s, 0, 2, 3);
    expect(s).toEqual([{ take: 2, from: 0, to: 1 }, { take: 0, from: 1, to: 3 }, { take: 2, from: 3, to: 4 }]);
    expect(takeAt(s, 3, 1.5)).toBe(0);
    expect(takeAt([], 3, 1.5)).toBe(2);
  });

  it('the comp equals the chosen take segments (away from the short crossfades)', () => {
    const sr = 1000, n = 4000;
    const takes = [0, 1, 2].map((k) => [Float32Array.from({ length: n }, (_, i) => (k + 1) * 0.1 + i * 1e-6)]);
    const segs = [{ take: 2, from: 0, to: 1 }, { take: 0, from: 1, to: 3 }, { take: 1, from: 3, to: 4 }];
    const [y] = compAudio(takes, segs, sr, 4, 0.01);
    const half = 5;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      if ([1, 3].some((j) => Math.abs(t * sr - j * sr) < half + 1)) continue;
      const k = takeAt(segs, 3, t);
      expect(y[i]).toBe(takes[k][0][i]);
    }
    // inside a crossfade the level stays within the two takes' (equal power, no gap)
    expect(y[1000]).toBeGreaterThan(0.1);
  });
});

describe('MIDI capture', () => {
  it('keeps the last phrase after a pause and turns it into notes', () => {
    const b = new CaptureBuffer(100);
    const ev = [[60, true, 0], [60, false, 400], [62, true, 5000], [64, true, 5000], [62, false, 5500], [64, false, 5600], [65, true, 6000]] as const;
    for (const [p, on, at] of ev) b.push({ p, v: on ? 0.8 : 0, on, at });
    const ph = lastPhrase(b.events, 2000);
    expect(ph[0]).toMatchObject({ p: 62, at: 5000 });
    const { notes, start } = phraseNotes(ph, 120);
    expect(start).toBeNull();
    expect(notes).toEqual([{ t: 0, d: 1, p: 62, v: 0.8 }, { t: 0, d: 1.2, p: 64, v: 0.8 }, { t: 2, d: 0.25, p: 65, v: 0.8 }]);
  });

  it('played with the transport running, notes keep their beats', () => {
    const ev = [{ p: 60, v: 0.5, on: true, at: 0, beat: 8.5 }, { p: 60, v: 0, on: false, at: 300, beat: 9.1 }];
    const { notes, start } = phraseNotes(ev, 90);
    expect(start).toBe(8.5);
    expect(notes[0].d).toBeCloseTo(0.6, 6);
  });
});

describe('latency per device', () => {
  it('is stored for each input device', () => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
    expect(latencyFor('usb', store)).toBeNull();
    setLatencyFor('usb', 23.4, store);
    setLatencyFor(undefined, 95, store);
    expect(latencyFor('usb', store)).toBe(23);
    expect(latencyFor(undefined, store)).toBe(95);
  });
});
