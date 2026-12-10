// Factory library checks: unique presets, only parameters the engines really use, and rendered instruments that are
// audible and distinct from each other. Real-time engines (synth, organ, bowed, wind) are rendered in the browser by
// `npm run test:audio`, which applies the same checks to them.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { estimatePitch, fingerprint, fingerprintDistance, hz, rms } from '../src/studio/instruments/dsp';
import { KITS } from '../src/studio/instruments/kits';
import { paramProblems, ENGINE_PARAMS } from '../src/studio/instruments/params';
import { PRESETS, PRESET_CATEGORIES, presetPatch, presetsFor } from '../src/studio/instruments/presets';
import { renderParams, renderSpec, type RenderedEngine } from '../src/studio/instruments/render';

const stable = (o: Record<string, unknown>) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));

describe('factory presets', () => {
  test('the 133 presets of 2.0 preview 2 are all still there, unchanged', () => {
    const before = JSON.parse(readFileSync(new URL('./fixtures/presets-2.0-preview.2.json', import.meta.url), 'utf8')) as { id: string; engine: string; params: Record<string, unknown> }[];
    expect(before).toHaveLength(133);
    const now = new Map(PRESETS.map((p) => [p.id, p]));
    for (const b of before) {
      const p = now.get(b.id);
      expect(p, b.id).toBeDefined();
      expect(p!.engine, b.id).toBe(b.engine);
      expect(p!.params, b.id).toEqual(b.params);
    }
    // and they keep their relative order
    const order = PRESETS.map((p) => p.id).filter((id) => before.some((b) => b.id === id));
    expect(order).toEqual(before.map((b) => b.id));
    expect(KITS).toHaveLength(16);
  });

  test('ids are unique and no preset duplicates another', () => {
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
    const sig = PRESETS.map((p) => `${p.engine}|${stable(p.params)}`);
    const dup = sig.filter((s, i) => sig.indexOf(s) !== i);
    expect(dup).toEqual([]);
    expect(new Set(PRESETS.map((p) => p.name)).size).toBe(PRESETS.length);
  });

  test('every parameter is one its engine reads, in range', () => {
    const problems = PRESETS.flatMap((p) => paramProblems(p.engine, p.params).map((m) => `${p.id}: ${m}`));
    expect(problems).toEqual([]);
    for (const p of PRESETS) expect(ENGINE_PARAMS[p.engine], p.engine).toBeTruthy();
  });

  test('categories, ranges and kinds', () => {
    for (const p of PRESETS) {
      expect(PRESET_CATEGORIES).toContain(p.category);
      expect(p.range[0]).toBeLessThan(p.range[1]);
      expect(p.range[0]).toBeGreaterThanOrEqual(0);
      expect(p.range[1]).toBeLessThanOrEqual(127);
      expect(p.roles.length).toBeGreaterThan(0);
      expect(p.description.length).toBeGreaterThan(10);
    }
    expect(presetsFor('drums').length).toBe(KITS.length);
    expect(presetsFor('instrument').every((p) => p.category !== 'Drums')).toBe(true);
    expect(PRESETS.length).toBeGreaterThan(110);
    // a track patch is a copy, so editing it never changes the factory preset
    const patch = presetPatch(PRESETS[0]);
    patch.params.bright = 0.123;
    expect(PRESETS[0].params.bright).toBeUndefined();
  });

  const rendered = PRESETS.filter((p) => ['piano', 'epiano', 'pluck', 'mallet'].includes(p.engine));
  const mid = (p: (typeof PRESETS)[number]) => Math.round((p.range[0] + p.range[1]) / 2 / 12) * 12; // a C near the middle of the range
  const renders = new Map(rendered.map((p) => {
    const kind = p.engine as RenderedEngine;
    const midi = Math.max(p.range[0], Math.min(p.range[1], mid(p)));
    return [p.id, { midi, buf: renderSpec({ kind, midi, vel: 0.62, params: renderParams(kind, p.params), seed: 1 }) }];
  }));

  test('rendered presets are audible and in tune', () => {
    for (const p of rendered) {
      const { midi, buf } = renders.get(p.id)!;
      expect(rms(buf, 0, Math.min(buf.length, 22050)), p.id).toBeGreaterThan(0.01);
      if (p.tags.includes('inharmonic')) continue;
      // search an octave and a bit either side, so octave errors still fail
      const f = estimatePitch(buf, 44100, hz(midi) / 2.5, hz(midi) * 2.5, 0.08, 0.2);
      const cents = 1200 * Math.log2(f / hz(midi));
      expect(Math.abs(cents), `${p.id} at ${midi}: ${f.toFixed(1)} Hz`).toBeLessThan(40);
    }
  });

  test('rendered presets of the same engine sound different', () => {
    const prints = rendered.map((p) => ({ id: p.id, engine: p.engine, fp: fingerprint(renders.get(p.id)!.buf) }));
    const close: string[] = [];
    for (let i = 0; i < prints.length; i++) for (let j = i + 1; j < prints.length; j++) {
      if (prints[i].engine !== prints[j].engine) continue;
      const d = fingerprintDistance(prints[i].fp, prints[j].fp);
      if (d < 0.06) close.push(`${prints[i].id} ~ ${prints[j].id} (${d.toFixed(3)})`);
    }
    expect(close).toEqual([]);
  });
});
