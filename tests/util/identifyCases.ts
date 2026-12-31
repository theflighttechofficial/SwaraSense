// Raga identification on synthetic mixes. The cases are spread over two test files so they run side by side; each file
// holds its own share to the thresholds the whole set had, which is stricter.
import { expect } from 'vitest';
import { analyzeSamples } from '../../src/analysis/analyze';
import { getRaga } from '../../src/theory/ragas';
import { synthMix } from '../synth';

const CASES = [
  'mohanam', 'hindolam', 'kalyani', 'shankarabharanam', 'kharaharapriya', 'mayamalavagowla', 'todi',
  'hamsadhwani', 'shivaranjani', 'abheri', 'sindhu-bhairavi', 'keeravani', 'charukesi', 'madhyamavati',
  'shuddha-saveri', 'shuddha-dhanyasi', 'natabhairavi', 'harikambhoji', 'simhendramadhyamam',
  'shanmukhapriya', 'amritavarshini', 'revati', 'abhogi', 'sriranjani', 'hamsanandi', 'bilahari',
];

/** Runs every `parts`-th case from `part` on, and checks the hit rates. */
export async function identifyCases(part: number, parts: number): Promise<void> {
  const n = CASES.filter((_, i) => i % parts === part).length;
  let top1 = 0, top3 = 0, tonicOk = 0;
  const rows: string[] = [];
  for (let i = part; i < CASES.length; i += parts) {
    const id = CASES[i];
    const r = getRaga(id);
    const tonic = 48 + ((i * 5) % 12) + 12; // vary Sa across octave 4
    const detune = ((i * 37) % 40) - 20;
    const x = synthMix(r, tonic, { seconds: 30, seed: 100 + i, detuneCents: detune });
    const res = await analyzeSamples(x, 16000, { quality: 'balanced' });
    const c = res.match.candidates;
    const rank = c.findIndex((k) => k.ragaId === id);
    if (rank === 0) top1++;
    if (rank >= 0 && rank < 3) top3++;
    if (res.match.tonicPc === tonic % 12) tonicOk++;
    rows.push(
      `${id.padEnd(20)} rank=${rank} top=${c[0].ragaId}(${(c[0].prob * 100).toFixed(0)}%) sa=${res.match.tonicPc}/${tonic % 12} tune=${res.features.tuning.toFixed(0)}/${detune} bpm=${res.features.bpm.toFixed(0)} notes=${res.features.notes.length}`,
    );
    if (rank !== 0) {
      const f = res.features;
      const fmt = (v: number[]) => { const m = Math.max(...v); return v.map((x) => (x / m).toFixed(2)).join(' '); };
      rows.push('   asc ' + f.asc.map((v)=>v.toFixed(0)).join(' ') + ' | desc ' + f.desc.map((v)=>v.toFixed(0)).join(' '));
      rows.push('   poly ' + fmt(f.pcdPoly) + ' | bass ' + fmt(f.pcdBass) + ' | mel ' + fmt(f.pcdMel));
      for (const k of c.slice(0, 4)) rows.push(`   ${k.ragaId} t=${k.tonicPc} p=${k.prob.toFixed(2)} s=${k.score.toFixed(3)} fit=${k.fit.toFixed(3)} dir=${k.dirFit.toFixed(3)} ton=${k.tonicFit.toFixed(3)}`);
      const right = c.find((k) => k.ragaId === id);
      if (right) rows.push(`   (right) t=${right.tonicPc} s=${right.score.toFixed(3)} fit=${right.fit.toFixed(3)} dir=${right.dirFit.toFixed(3)} ton=${right.tonicFit.toFixed(3)}`);
    }
  }
  console.log(rows.join('\n'));
  console.log(`top1 ${top1}/${n}  top3 ${top3}/${n}  tonic ${tonicOk}/${n}`);
  expect(top1 / n).toBeGreaterThanOrEqual(0.8);
  expect(top3 / n).toBeGreaterThanOrEqual(0.9);
  expect(tonicOk / n).toBeGreaterThanOrEqual(0.9);
}
