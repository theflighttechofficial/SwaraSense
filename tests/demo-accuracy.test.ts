import { it } from 'vitest';
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import { gamakaCurve, CURVE_RATE } from '../src/generate/gamaka';
import { analyzeSamples } from '../src/analysis/analyze';
import { RAGAS } from '../src/theory/ragas';
import { rng } from './synth';

const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function render(song: ReturnType<typeof generateSong>, sr: number, maxSec: number): Float32Array {
  const spb = 60 / song.bpm;
  const len = Math.min(maxSec, song.lengthBeats * spb) ;
  const out = new Float32Array(Math.floor(len * sr));
  const amp: Record<string, number> = { lead: 0.3, counter: 0.12, pad: 0.05, bass: 0.15, arp: 0.06 };
  const oct: Record<string, number> = { lead: 0, counter: 0, pad: 0, bass: 0, arp: 0 };
  for (const tr of song.tracks) {
    for (const n of tr.notes) {
      const t0 = n.t * spb, dur = n.d * spb;
      if (t0 >= len) continue;
      const curve = gamakaCurve(n, dur);
      const base = song.tonicMidi + n.p + oct[tr.id];
      let ph = 0;
      const s0 = Math.floor(t0 * sr), ns = Math.floor(Math.min(dur, len - t0) * sr);
      for (let i = 0; i < ns; i++) {
        const tt = i / sr;
        const c = curve ? curve[Math.min(curve.length - 1, Math.floor(tt * CURVE_RATE))] : 0;
        const f = hz(base + c / 100);
        ph += (2 * Math.PI * f) / sr;
        const env = Math.min(1, tt / 0.02) * Math.min(1, (dur - tt) / 0.04) * (tr.id === 'arp' || tr.id === 'bass' ? Math.exp(-tt * 3) : 1);
        let v = 0;
        for (let h = 1; h <= 6; h++) v += Math.sin(ph * h) / (h * h * 0.7);
        out[s0 + i] += amp[tr.id] * n.v * env * v;
      }
    }
  }
  for (const d of song.drone) {
    const t0 = d.t * spb; if (t0 >= len) continue;
    const f = hz(song.tonicMidi - 12 + d.p);
    const s0 = Math.floor(t0 * sr);
    for (let i = 0; i < sr * 3 && s0 + i < out.length; i++) {
      const tt = i / sr; let v = 0;
      for (let h = 1; h <= 8; h++) v += Math.sin(2 * Math.PI * f * h * tt) / h;
      out[s0 + i] += 0.05 * Math.exp(-tt * 1.2) * v;
    }
  }
  return out;
}

// Benchmark (no assertions). Run with: BENCH=1 STRUCT=short DRONE=1 npx vitest run tests/demo-accuracy.test.ts --silent=false
it.skipIf(!process.env.BENCH)('demo-style accuracy', async () => {
  const pool = RAGAS.filter((r) => r.common && (r.songs.length > 0 || r.phrases.length > 0));
  const R = rng(2024);
  let top1 = 0, top3 = 0, sa = 0, n = 0;
  const lines: string[] = [];
  const confus: Record<string, number> = {};
  for (let k = 0; k < 48; k++) {
    const r = pool[Math.floor(R() * pool.length)];
    const tonic = Math.floor(R() * 12);
    const style = (['film80s', 'classical', 'devotional', 'synth90s'] as const)[Math.floor(R() * 4)];
    const song = generateSong({ ...paramsForStyle(style, { ragaId: r.id, tonicPc: tonic, seed: 1 + Math.floor(R() * 1e6) }), structure: (process.env.STRUCT as any) || 'loop', ...(process.env.DRONE === '1' ? { drone: true } : {}) });
    const x = render(song, 16000, 48);
    const res = await analyzeSamples(x, 16000, { quality: 'balanced' });
    const c = res.match.candidates;
    const rank = c.findIndex((q) => q.ragaId === r.id);
    n++;
    if (rank === 0) top1++;
    if (rank >= 0 && rank < 3) top3++;
    if (res.match.tonicPc === tonic) sa++;
    if (res.match.tonicPc !== tonic) {
      const f = res.features;
      const rel = (v: number[]) => { const m = Math.max(...v, 1e-9); return Array.from({ length: 12 }, (_, i) => (v[(tonic + i) % 12] / m).toFixed(2)).join(' '); };
      lines.push(`  SA-MISS ${r.id} true=${tonic} got=${res.match.tonicPc} (rel to true Sa: idx0=Sa)`);
      lines.push(`   poly ${rel(f.pcdPoly)}\n   bass ${rel(f.pcdBass)}\n   long ${rel(f.pcdLong)}\n   mel  ${rel(f.pcdMel)}\n   end  ${rel(f.pcdEnd)}`);
    }
    if (rank !== 0) { const key = `${r.id}->${c[0].ragaId}`; confus[key] = (confus[key] ?? 0) + 1; lines.push(`${r.id.padEnd(18)} ${style.padEnd(10)} rank=${rank} top=${c[0].ragaId} sa=${res.match.tonicPc}/${tonic} dur=${x.length / 16000 | 0}s`); }
  }
  console.log(lines.join('\n'));
  console.log(`top1 ${top1}/${n} top3 ${top3}/${n} sa ${sa}/${n}`);
}, 600000);
