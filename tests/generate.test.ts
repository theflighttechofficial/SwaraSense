import { describe, expect, it } from 'vitest';
import { generateSong, paramsForStyle, arrangeMelody } from '../src/generate/arrange';
import { STYLE_LIST } from '../src/generate/styles';
import { Grammar } from '../src/generate/grammar';
import { getRaga, RAGAS } from '../src/theory/ragas';
import { parseNotation, formatNotation } from '../src/generate/notation';
import { TALAS } from '../src/generate/rhythm';
import { check } from './util/check';

describe('generator', () => {
  it('keeps every lead note inside the raga and mostly follows aro/avaro', () => {
    const ids = ['kalyani', 'mohanam', 'hindolam', 'begada', 'abheri', 'sindhu-bhairavi', 'shivaranjani', 'todi', 'reetigowla', 'kapi', 'hamsanandi'];
    let pairs = 0, legal = 0;
    for (const id of ids) {
      for (const st of STYLE_LIST) {
        const p = paramsForStyle(st.id, { ragaId: id, tonicPc: 2, seed: 42 + id.length });
        const song = generateSong(p);
        const r = getRaga(id);
        const g = new Grammar(r, -24, 36);
        const lead = song.tracks.find((t) => t.id === 'lead')!.notes;
        expect(lead.length).toBeGreaterThan(10);
        for (const n of lead) {
          check(Number.isFinite(n.t) && Number.isFinite(n.d) && Number.isFinite(n.p), () => `${id}/${st.id}: a note is not finite`);
          const pc = ((n.p % 12) + 12) % 12;
          if (!r.notes.includes(pc)) throw new Error(`${id}/${st.id}: note ${n.p} outside raga at t=${n.t}`);
          check(n.t >= 0 && n.t <= song.lengthBeats + 1e-6, () => `${id}/${st.id}: note at ${n.t} is off the song`);
        }
        for (let i = 1; i < lead.length; i++) {
          const a = lead[i - 1], b = lead[i];
          if (b.t - (a.t + a.d) > 0.6 || Math.abs(b.p - a.p) > 7) continue;
          pairs++;
          if (g.isLegal(a.p, b.p)) legal++;
        }
        for (const tr of song.tracks) for (const n of tr.notes) check(Number.isFinite(n.p) && n.d > 0, () => `${id}/${st.id}: bad note in ${tr.id}`);
        for (const h of song.hits) check(Number.isFinite(h.t), () => `${id}/${st.id}: bad hit`);
      }
    }
    const ratio = legal / pairs;
    console.log(`legal transitions ${legal}/${pairs} = ${(ratio * 100).toFixed(1)}%`);
    expect(ratio).toBeGreaterThan(0.85);
  }, 60000);

  it('is deterministic for a seed', () => {
    const p = paramsForStyle('film80s', { ragaId: 'kalyani', seed: 7 });
    expect(JSON.stringify(generateSong(p))).toBe(JSON.stringify(generateSong(p)));
  });

  it('builds every raga in every tala without errors', () => {
    for (const r of RAGAS) {
      for (const tala of Object.keys(TALAS)) {
        const p = { ...paramsForStyle('classical', { ragaId: r.id, seed: 3 }), tala, structure: 'short' as const };
        const s = generateSong(p);
        expect(s.lengthBeats).toBeGreaterThan(0);
      }
    }
  });
});

describe('notation', () => {
  it('parses and round-trips', () => {
    const g = new Grammar(getRaga('kalyani'), -24, 36);
    const res = parseNotation("# Pallavi\nS R G M | P , D N | S' ; (N D) P M ||\n.N S R G~ M,", g, 0.5);
    expect(res.errors).toEqual([]);
    expect(res.notes.map((n) => n.p)).toEqual([0, 2, 4, 6, 7, 9, 11, 12, 11, 9, 7, 6, -1, 0, 2, 4, 6]);
    expect(res.notes[5].t).toBe(3);
    expect(res.notes[7].d).toBe(1.5);
    expect(res.notes[15].g?.kind).toBe('kampita');
    const back = formatNotation(res.notes, getRaga('kalyani'), 8, 4, [{ name: 'Pallavi', kind: 'composed', start: 0, end: 8 }]);
    const again = parseNotation(back.text, g, back.unit);
    expect(again.notes.map((n) => [n.t, n.d, n.p])).toEqual(res.notes.map((n) => [n.t, n.d, n.p]));
  });

  it('reads Tamil script and flags outside notes', () => {
    const g = new Grammar(getRaga('mohanam'), -24, 36);
    const res = parseNotation('ஸ ரி க ப த ஸ\' M', g, 0.5);
    expect(res.notes.map((n) => n.p)).toEqual([0, 2, 4, 7, 9, 12, 5]);
    expect(res.outside.length).toBe(1);
  });

  it('chooses Sindhu Bhairavi R by direction', () => {
    const g = new Grammar(getRaga('sindhu-bhairavi'), -24, 36);
    const res = parseNotation('S R G R S', g, 0.5);
    expect(res.notes.map((n) => n.p)).toEqual([0, 2, 3, 1, 0]);
  });

  it('arranges a composed melody', () => {
    const g = new Grammar(getRaga('mohanam'), -24, 36);
    const res = parseNotation('S R G P D S\' ; D P G R S ;', g, 0.5);
    const song = arrangeMelody(res.notes, res.sections, paramsForStyle('film80s', { ragaId: 'mohanam' }), 2);
    expect(song.tracks[0].notes.length).toBe(res.notes.length * 2);
    expect(song.hits.length).toBeGreaterThan(0);
  });
});
