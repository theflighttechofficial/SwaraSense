import { describe, expect, it } from 'vitest';
import { compileEvents } from '../src/studio/compile';
import { arpNotes, arpSettings, ARP_RATES } from '../src/studio/instruments/arp';
import { pedalMode, pedalNotes } from '../src/studio/instruments/pedal';
import { paramProblems } from '../src/studio/instruments/params';
import { renderParams } from '../src/studio/instruments/render';
import { renderPiano, renderPluck, rms } from '../src/studio/instruments/dsp';
import { blankProject, newTrack, type Patch, type Region, type StudioNote, type Track } from '../src/studio/model';

const track = (engine: string, params: Patch['params']): Track => ({ ...newTrack('instrument', 'T', 0), patch: { id: 'x', engine, name: 'X', params } });
const region = (notes: StudioNote[], start = 0, length = 8): Region => ({ id: 'r1', name: '', start, length, notes });
const bar4 = (b: number) => (Math.floor(b / 4 + 1e-9) + 1) * 4;

describe('sustain pedal', () => {
  const notes: StudioNote[] = [
    { t: 0, d: 0.5, p: 48, v: 0.7 }, { t: 0.5, d: 0.5, p: 55, v: 0.7 }, { t: 1, d: 0.5, p: 64, v: 0.7 },
    { t: 4, d: 1, p: 53, v: 0.7 }, { t: 4, d: 1, p: 57, v: 0.7 }, { t: 6, d: 0.5, p: 60, v: 0.7 },
  ];

  it('only keyboards with a pedal setting are pedalled', () => {
    expect(pedalMode(track('piano', { pedal: 'bar' }))).toBe('bar');
    expect(pedalMode(track('epiano', { pedal: 'legato' }))).toBe('legato');
    expect(pedalMode(track('mallet', { pedal: 'hold' }))).toBe('hold');
    expect(pedalMode(track('piano', {}))).toBe('off');
    expect(pedalMode(track('pluck', { pedal: 'bar' }))).toBe('off');
    expect(pedalMode(track('piano', { pedal: 'sideways' }))).toBe('off');
    const t = track('piano', {});
    expect(pedalNotes(t, region(notes), notes, bar4)).toBe(notes);
  });

  it('bar: each note rings to the end of its bar', () => {
    const out = pedalNotes(track('piano', { pedal: 'bar' }), region(notes), notes, bar4);
    expect(out.map((n) => n.t + n.d)).toEqual([4, 4, 4, 8, 8, 8]);
    expect(out.map((n) => n.t)).toEqual(notes.map((n) => n.t)); // start times and pitches stay
    expect(out.map((n) => n.p)).toEqual(notes.map((n) => n.p));
  });

  it('bar lines follow the region position in the song', () => {
    const r = region(notes.slice(0, 1), 2);
    expect(pedalNotes(track('piano', { pedal: 'bar' }), r, r.notes!, bar4)[0].d).toBe(2); // bar line at song beat 4
  });

  it('legato: a note rings until the next note after its release', () => {
    const out = pedalNotes(track('piano', { pedal: 'legato' }), region(notes), notes, bar4);
    expect(out.map((n) => n.t + n.d)).toEqual([0.5, 1, 4, 6, 6, 8]);
  });

  it('hold: every note rings to the end of the region', () => {
    const out = pedalNotes(track('piano', { pedal: 'hold' }), region(notes), notes, bar4);
    expect(out.every((n) => n.t + n.d === 8)).toBe(true);
  });

  it('a note already longer than the pedal keeps its length', () => {
    const long: StudioNote[] = [{ t: 1, d: 6, p: 60, v: 0.7 }];
    expect(pedalNotes(track('piano', { pedal: 'bar' }), region(long), long, bar4)[0]).toBe(long[0]);
  });

  it('compiled playback is pedalled; the stored notes are not', () => {
    const t = { ...track('piano', { pedal: 'bar' }), regions: [region(notes)] };
    const p = { ...blankProject(), tracks: [t] };
    const ev = compileEvents(p).filter((e) => e.kind === 'note');
    expect(ev.map((e) => (e.kind === 'note' ? e.d : 0))).toEqual([4, 3.5, 3, 4, 4, 2]);
    expect(t.regions[0].notes![0].d).toBe(0.5);
  });

  it('is a registered parameter of the keyboard engines only', () => {
    for (const e of ['piano', 'epiano', 'mallet']) expect(paramProblems(e, { pedal: 'legato' })).toEqual([]);
    expect(paramProblems('pluck', { pedal: 'legato' }).length).toBe(1);
  });
});

describe('arpeggiator', () => {
  const C: StudioNote[] = [60, 64, 67].map((p) => ({ t: 0, d: 1, p, v: 0.8 }));
  const arp = (params: Patch['params'], notes = C, r = region(notes)) => arpNotes(track('synth', params), r, notes);

  it('is off unless a synth asks for it', () => {
    expect(arpSettings(track('synth', {}))).toBeNull();
    expect(arpSettings(track('piano', { 'arp.mode': 'up' }))).toBeNull();
    expect(arp({})).toBe(C);
  });

  it('plays the held chord one note per step, in the chosen order', () => {
    const ps = (params: Patch['params']) => arp(params).map((n) => n.p);
    expect(ps({ 'arp.mode': 'up' })).toEqual([60, 64, 67, 60]);
    expect(ps({ 'arp.mode': 'down' })).toEqual([67, 64, 60, 67]);
    expect(ps({ 'arp.mode': 'updown', 'arp.rate': 0.125 })).toEqual([60, 64, 67, 64, 60, 64, 67, 64]);
    expect(ps({ 'arp.mode': 'up', 'arp.oct': 2, 'arp.rate': 1 / 6 })).toEqual([60, 64, 67, 72, 76, 79]);
    const order: StudioNote[] = [{ t: 0, d: 1, p: 67, v: 0.8 }, { t: 0.05, d: 0.95, p: 60, v: 0.8 }, { t: 0.1, d: 0.9, p: 64, v: 0.8 }];
    expect(arp({ 'arp.mode': 'order', 'arp.rate': 0.5 }, order).map((n) => n.p)).toEqual([67, 60]);
  });

  it('steps on the grid, with the gate setting the note length', () => {
    const out = arp({ 'arp.mode': 'up', 'arp.gate': 0.5 });
    expect(out.map((n) => n.t)).toEqual([0, 0.25, 0.5, 0.75]);
    for (const n of out) expect(n.d).toBeCloseTo(0.125, 9);
    expect(out.every((n) => n.v === 0.8)).toBe(true);
  });

  it('follows the song grid when a region starts off the beat', () => {
    const out = arp({ 'arp.mode': 'up', 'arp.rate': 0.5 }, C, region(C, 0.25));
    expect(out.map((n) => n.t)).toEqual([0.25, 0.75]); // song beats 0.5 and 1.0
  });

  it('restarts the pattern when the chord changes, and rests when nothing is held', () => {
    const notes: StudioNote[] = [...C, ...[62, 65, 69].map((p) => ({ t: 1, d: 0.5, p, v: 0.6 })), { t: 2, d: 0.5, p: 72, v: 0.9 }];
    const out = arp({ 'arp.mode': 'up' }, notes);
    expect(out.map((n) => [n.t, n.p])).toEqual([[0, 60], [0.25, 64], [0.5, 67], [0.75, 60], [1, 62], [1.25, 65], [2, 72], [2.25, 72]]);
    expect(out[4].v).toBe(0.6);
  });

  it('random order is repeatable and stays on the held notes', () => {
    const notes: StudioNote[] = [60, 64, 67, 71].map((p) => ({ t: 0, d: 4, p, v: 0.8 }));
    const a = arp({ 'arp.mode': 'random' }, notes), b = arp({ 'arp.mode': 'random' }, notes);
    expect(a).toEqual(b);
    expect(a.length).toBe(16);
    expect(new Set(a.map((n) => n.p)).size).toBeGreaterThan(2);
    for (const n of a) expect([60, 64, 67, 71]).toContain(n.p);
  });

  it('compiles into arpeggiated events', () => {
    const t = { ...track('synth', { 'arp.mode': 'up' }), regions: [region(C, 4)] };
    const ev = compileEvents({ ...blankProject(), tracks: [t] }).filter((e) => e.kind === 'note');
    expect(ev.map((e) => e.t)).toEqual([4, 4.25, 4.5, 4.75]);
  });

  it('parameters are registered for the synth', () => {
    expect(paramProblems('synth', { 'arp.mode': 'updown', 'arp.rate': ARP_RATES[2], 'arp.oct': 3, 'arp.gate': 0.5 })).toEqual([]);
    expect(paramProblems('synth', { 'm1.src': 'seq', 'seq.steps': 4, 'seq.rate': 0.5, 'seq.glide': 0.3, 'seq.1': -1, 'seq.8': 1 })).toEqual([]);
    expect(paramProblems('synth', { 'seq.9': 0.5 }).length).toBe(1);
  });
});

describe('instrument realism parameters', () => {
  it('playing settings do not invalidate rendered samples', () => {
    expect(renderParams('piano', { spread: 0.8, velcurve: 'soft', pedal: 'bar', res: 0.5 })).toEqual({ res: 0.5 });
    expect(renderParams('pluck', { 'chord.style': 'power', 'voice.lead': 1, strum: 'travis', body: 'fretless' })).toEqual({ body: 'fretless' });
  });

  it('sympathetic resonance adds a slowly building halo and leaves res = 0 unchanged', () => {
    const dry = renderPiano(60, 0.7, {}, 22050, 1);
    expect(renderPiano(60, 0.7, { res: 0 }, 22050, 1)).toEqual(dry);
    const wet = renderPiano(60, 0.7, { res: 1 }, 22050, 1);
    const at = (s: number) => Math.round(s * 22050);
    // the attack is nearly the same; later the resonating strings add energy
    const early = rms(wet, 0, at(0.01)) / rms(dry, 0, at(0.01));
    const late = rms(wet, at(1), at(2)) / rms(dry, at(1), at(2));
    expect(early).toBeLessThan(1.1);
    expect(late).toBeGreaterThan(early * 1.1);
  });

  it('the fretless body renders and differs from the fretted bass', () => {
    const a = renderPluck(40, 0.8, { body: 'bass' }, 22050, 1), b = renderPluck(40, 0.8, { body: 'fretless' }, 22050, 1);
    expect(b.every(Number.isFinite)).toBe(true);
    expect(b.length).toBeGreaterThan(a.length); // longer sustain
    expect(rms(b)).toBeGreaterThan(0);
  });

  it('bowed and wind expression parameters are registered', () => {
    expect(paramProblems('bowed', { stroke: 'spiccato', 'trem.rate': 8, swell: 0.6 })).toEqual([]);
    expect(paramProblems('wind', { tongue: 0.7 })).toEqual([]);
    expect(paramProblems('piano', { res: 0.4, spread: 0.6, velcurve: 'hard' })).toEqual([]);
  });
});
