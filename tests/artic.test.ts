import { describe, expect, it } from 'vitest';
import { compileEvents } from '../src/studio/compile';
import { ARTICULATIONS, articulate, articulationsFor, isNative, STACCATO_SEC, withSlides } from '../src/studio/instruments/artic';
import { trackSpecs } from '../src/studio/instruments/host';
import { applyPick } from '../src/studio/instruments/pick';
import { blankProject, newTrack, type Region, type StudioNote } from '../src/studio/model';

describe('articulations', () => {
  it('offers only what each engine can play', () => {
    expect(articulationsFor('piano')).toEqual(['stacc', 'accent', 'ghost', 'slide']);
    expect(articulationsFor('pluck')).toEqual(['stacc', 'accent', 'ghost', 'slide', 'mute', 'harm', 'slap']);
    expect(articulationsFor('bowed')).toEqual(['stacc', 'accent', 'ghost', 'slide', 'pizz', 'trem']);
    expect(articulationsFor('wind')).toEqual(['stacc', 'accent', 'ghost', 'slide', 'flutter']);
    expect(articulationsFor('drumkit')).toEqual(['accent', 'ghost']);
    expect(articulationsFor('classic-drums')).toEqual(['accent', 'ghost']);
    expect(articulationsFor('tanpura')).toEqual([]);
    for (const e of ['piano', 'epiano', 'pluck', 'mallet', 'synth', 'organ', 'bowed', 'wind', 'sampler', 'drumkit', 'classic']) {
      for (const a of articulationsFor(e)) expect(ARTICULATIONS[a], `${e} ${a}`).toBeDefined();
    }
  });

  it('applies the generic ones and leaves the native ones to the engine', () => {
    expect(articulate('synth', { v: 0.6, a: 'accent' }, 1)).toEqual({ v: 0.75, sec: 1, stacc: false });
    expect(articulate('synth', { v: 0.9, a: 'accent' }, 1).v).toBe(1);
    expect(articulate('piano', { v: 0.8, a: 'ghost' }, 1).v).toBeCloseTo(0.36, 9);
    expect(articulate('piano', { v: 0.8, a: 'stacc' }, 1)).toEqual({ v: 0.8, sec: STACCATO_SEC, stacc: true });
    expect(articulate('piano', { v: 0.8, a: 'stacc' }, 0.05).sec).toBe(0.05);
    // bowed strings play their own staccato and accents (a different bow stroke); ghost notes are generic there
    expect(isNative('bowed', 'stacc')).toBe(true);
    expect(articulate('bowed', { v: 0.8, a: 'stacc' }, 1)).toEqual({ v: 0.8, sec: 1, stacc: false });
    expect(articulate('bowed', { v: 0.8, a: 'ghost' }, 1).v).toBeCloseTo(0.36, 9);
    // a palm mute means nothing to a piano, and nothing changes
    expect(articulate('piano', { v: 0.8, a: 'mute' }, 1)).toEqual({ v: 0.8, sec: 1, stacc: false });
    expect(articulate('drumkit', { v: 0.8, a: 'stacc' }, 1)).toEqual({ v: 0.8, sec: 1, stacc: false });
    expect(articulate('piano', { v: 0.8 }, 1)).toEqual({ v: 0.8, sec: 1, stacc: false });
  });

  it('accented notes are rendered at the louder velocity layer', () => {
    const t = applyPick(newTrack('instrument', 'Keys', 0), 'p:piano.concert');
    const one = (a?: string) => trackSpecs({ ...t, regions: [{ id: 'r', name: '', start: 0, length: 4, notes: [{ t: 0, d: 1, p: 60, v: 0.7, ...(a ? { a } : {}) }] }] }, 261.6);
    const vel = (specs: ReturnType<typeof one>) => [...new Set(specs.map((s) => (s as { vel?: number }).vel))];
    expect(vel(one())).toEqual([0.62]); // velocity 0.7 plays the middle layer
    expect(vel(one('accent'))).toEqual([0.95]); // accented (0.875): the loud layer
    expect(vel(one('ghost'))).toEqual([0.3]); // ghost (0.315): the soft layer
  });
});

describe('slides', () => {
  const region = (notes: StudioNote[]): Region => ({ id: 'r', name: '', start: 0, length: 8, notes });

  it('slide-in starts from the note before', () => {
    const r = region([{ t: 0, d: 1, p: 57, v: 0.8 }, { t: 1, d: 1, p: 60, v: 0.8, a: 'slide' }]);
    const out = withSlides(r).notes!;
    expect(out[1].g).toEqual({ kind: 'slide', ref: 57 });
    expect(out[0]).toBe(r.notes![0]);
    expect(r.notes![1].g).toBeUndefined(); // the stored note is not changed
  });

  it('works in any note order, and from the top of a chord', () => {
    const r = region([{ t: 2, d: 1, p: 64, v: 0.8, a: 'slide' }, { t: 0, d: 2, p: 55, v: 0.8 }, { t: 0, d: 2, p: 62, v: 0.8 }]);
    expect(withSlides(r).notes![0].g).toEqual({ kind: 'slide', ref: 62 });
  });

  it('keeps written gamakas, and skips slides with nothing to come from', () => {
    const own = { kind: 'kampita' as const, ref: 62 };
    const r = region([{ t: 0, d: 1, p: 60, v: 0.8, a: 'slide' }, { t: 1, d: 1, p: 60, v: 0.8, a: 'slide' }, { t: 2, d: 1, p: 79, v: 0.8, a: 'slide' }, { t: 3, d: 1, p: 62, v: 0.8, a: 'slide', g: own }]);
    const out = withSlides(r).notes!;
    expect(out[0].g).toBeUndefined(); // first note
    expect(out[1].g).toBeUndefined(); // same pitch
    expect(out[2].g).toBeUndefined(); // more than an octave
    expect(out[3].g).toBe(own);
  });

  it('a region without slides is passed through untouched', () => {
    const r = region([{ t: 0, d: 1, p: 57, v: 0.8, a: 'stacc' }]);
    expect(withSlides(r)).toBe(r);
  });

  it('compiled events carry the slide', () => {
    const p = blankProject();
    const t = { ...newTrack('instrument', 'Lead', 0), regions: [region([{ t: 0, d: 1, p: 57, v: 0.8 }, { t: 1, d: 1, p: 60, v: 0.8, a: 'slide' }])] };
    const ev = compileEvents({ ...p, tracks: [t] }).filter((e) => e.kind === 'note');
    expect(ev.map((e) => (e.kind === 'note' ? e.n.g : null))).toEqual([undefined, { kind: 'slide', ref: 57 }]);
  });
});
