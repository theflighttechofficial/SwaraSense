import { describe, expect, it } from 'vitest';
import { MIX_STYLES, VOCAL_PRESETS, applyMixStyle, balanceVolumes, roleOf } from '../src/studio/mixpresets';
import { blankProject, newTrack, type Project } from '../src/studio/model';

function proj(): Project {
  const p = blankProject('mix test');
  const mk = (kind: 'instrument' | 'drums' | 'audio', name: string, role?: string, inst?: string) => ({ ...newTrack(kind, name, 0, inst), ...(role ? { role } : {}) });
  p.tracks = [mk('instrument', 'Melody', 'lead', 'flute'), mk('instrument', 'Bass', 'bass', 'bass'), mk('drums', 'Drums'), mk('instrument', 'Pad', 'pad', 'strings'), mk('audio', 'Vocal'), mk('instrument', 'Drone', undefined, 'tanpura')];
  p.tracks.forEach((t) => (t.mix.volume = 0.8));
  return p;
}
const db = (v: number) => 20 * Math.log10(v);

describe('quick mix', () => {
  it('knows every track role', () => {
    expect(proj().tracks.map(roleOf)).toEqual(['lead', 'bass', 'drums', 'pad', 'vocal', 'drone']);
  });

  it('sets faders so measured loudness lands on the style levels', () => {
    const p = proj();
    const measured = Object.fromEntries(p.tracks.map((t, i) => [t.id, -20 - i * 2]));
    for (const style of MIX_STYLES) {
      const vols = balanceVolumes(p, measured, style);
      const lead = p.tracks[0];
      for (const t of p.tracks) {
        const after = measured[t.id] + db(vols[t.id] / t.mix.volume);
        const leadAfter = measured[lead.id] + db(vols[lead.id] / lead.mix.volume);
        const wantRel = style.roles[roleOf(t)].db - style.roles.lead.db;
        expect(after - leadAfter, `${style.id}/${t.name}`).toBeCloseTo(wantRel, 1);
      }
      expect(Math.max(...Object.values(vols))).toBeLessThanOrEqual(1.2 + 1e-9);
    }
  });

  it('leaves silent tracks alone and applies pan, sends and EQ by role in one step', () => {
    const p = proj();
    const measured = Object.fromEntries(p.tracks.map((t) => [t.id, -18]));
    measured[p.tracks[3].id] = -90; // silent pad
    const q = applyMixStyle(p, MIX_STYLES.find((m) => m.id === 'cinematic')!, measured);
    expect(q.tracks[3].mix.volume).toBe(0.8);
    expect(q.tracks[3].mix.reverb).toBe(0.5);
    expect(q.tracks[4].mix.comp.on).toBe(true);
    expect(q.master.limiter.on).toBe(true);
    expect(p.tracks[0].mix.reverb).not.toBe(q.tracks[0].mix.reverb); // input untouched, output changed
  });

  it('vocal presets stay inside the mixer ranges', () => {
    for (const v of VOCAL_PRESETS) {
      for (const k of ['low', 'mid', 'high'] as const) expect(Math.abs(v.mix.eq![k])).toBeLessThanOrEqual(15);
      expect(v.mix.comp!.threshold).toBeGreaterThanOrEqual(-50);
      expect(v.mix.comp!.ratio).toBeLessThanOrEqual(20);
    }
  });
});
