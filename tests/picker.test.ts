import { describe, expect, it } from 'vitest';
import { STROKE_NAMES } from '../src/engine/drums';
import { classicStroke } from '../src/studio/instruments/host';
import { KITS, padFor } from '../src/studio/instruments/kits';
import { applyPick, auditionOf, CLASSIC_VOICES, pickerValue } from '../src/studio/instruments/pick';
import { getPreset } from '../src/studio/instruments/presets';
import { newTrack } from '../src/studio/model';

describe('instrument picker', () => {
  it('a preset adds a patch and keeps the classic voice for 1.4 builds', () => {
    const t = { ...newTrack('instrument', 'Lead', 0), instrument: CLASSIC_VOICES[0].id };
    expect(pickerValue(t)).toBe(`c:${t.instrument}`);
    const next = applyPick(t, 'p:ind.veena');
    expect(next.patch?.engine).toBe('pluck');
    expect(next.patch?.id).toBe('ind.veena');
    expect(next.instrument).toBe(t.instrument);
    expect(pickerValue(next)).toBe('p:ind.veena');
    // the patch is a copy: editing it never changes the factory preset
    (next.patch!.params as Record<string, unknown>).buzz = 0;
    expect(getPreset('ind.veena')!.params.buzz).not.toBe(0);
  });

  it('a classic voice removes the patch', () => {
    const t = applyPick(newTrack('instrument', 'Keys', 0), 'p:piano.concert');
    const voice = CLASSIC_VOICES[CLASSIC_VOICES.length - 1].id;
    const back = applyPick(t, `c:${voice}`);
    expect('patch' in back).toBe(false);
    expect(back.instrument).toBe(voice);
    expect(applyPick(t, 'c:no-such-voice')).toBe(t);
  });

  it('kits only go on drum tracks, melodic presets only on instrument tracks', () => {
    const inst = newTrack('instrument', 'Keys', 0);
    const drums = newTrack('drums', 'Drums', 0);
    expect(applyPick(inst, 'p:kit.studio')).toBe(inst);
    expect(applyPick(drums, 'p:piano.concert')).toBe(drums);
    const kit = applyPick(drums, 'p:kit.carnatic');
    expect(kit.patch?.engine).toBe('drumkit');
    expect(pickerValue(kit)).toBe('p:kit.carnatic');
    const classic = applyPick(kit, 'c:');
    expect(classic.patch).toBeUndefined();
    expect(pickerValue(classic)).toBe('c:');
  });

  it('a patch that is not a factory preset shows as custom', () => {
    const t = { ...newTrack('instrument', 'X', 0), patch: { id: 'user.mine', engine: 'synth', name: 'Mine', params: {} } };
    expect(pickerValue(t)).toBe('x:');
    expect(applyPick(t, 'x:')).toBe(t);
  });

  it('auditions inside the instrument range, and the kick of a kit', () => {
    const bass = applyPick(newTrack('instrument', 'Bass', 0), 'p:bass.sub');
    const [lo, hi] = getPreset('bass.sub')!.range;
    const m = auditionOf(bass, 62) as number;
    expect(m).toBeGreaterThanOrEqual(lo);
    expect(m).toBeLessThanOrEqual(hi);
    expect(((m - 62) % 12 + 12) % 12).toBe(0);
    const kit = applyPick(newTrack('drums', 'D', 0), 'p:kit.studio');
    expect(auditionOf(kit, 60)).toBe('kick');
    expect(auditionOf(newTrack('drums', 'D', 0), 60)).toBe('kick');
  });
});

describe('drum fallbacks', () => {
  it('1.4 strokes play themselves on the classic percussion', () => {
    for (const s of STROKE_NAMES) expect(classicStroke(s)).toBe(s);
  });

  it('every kit pad has a classic stand-in, except the morsing', () => {
    const silent: string[] = [];
    for (const k of KITS) for (const p of k.pads) if (!classicStroke(p.id)) silent.push(p.id);
    expect([...new Set(silent)]).toEqual(['morsing']);
  });

  it('a pattern written on the studio kit still sounds on every other kit', () => {
    const studio = KITS.find((k) => k.id === 'studio')!;
    // effects and cymbal swells may have no stand-in on a hand-percussion kit
    const optional = ['riser', 'crash', 'ride', 'impact'];
    const gaps: string[] = [];
    for (const k of KITS) for (const p of studio.pads) if (!optional.includes(p.id) && !padFor(k, p.id)) gaps.push(`${k.id}:${p.id}`);
    expect(gaps).toEqual([]);
  });
});
