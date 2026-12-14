// Performance harness: times generateSong for 20 seeds and prints min / median / max.
// Run: npm run bench   (same as: node tools/run.mjs tools/bench.ts)
// Options: --seeds=N  --style=film80s  --raga=kalyani  --structure=full  --version=2
// Node tool only (CLAUDE.md §3): never bundled into the app.
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import type { StyleId } from '../src/generate/styles';

type Opts = { seeds: number; style: string; raga: string; structure: string; version: number };

function parse(args: string[]): Opts {
  const o: Opts = { seeds: 20, style: 'film80s', raga: 'kalyani', structure: 'full', version: 2 };
  for (const a of args) {
    const m = /^--(\w+)=(.*)$/.exec(a);
    if (!m) continue;
    const [, k, v] = m;
    if (k === 'seeds' || k === 'version') o[k] = Number(v);
    else if (k === 'style' || k === 'raga' || k === 'structure') o[k] = v;
  }
  return o;
}

const ms = (x: number) => `${x.toFixed(1)} ms`;

export function main(args: string[]): void {
  const o = parse(args);
  const base = paramsForStyle(o.style as StyleId, { ragaId: o.raga });
  const params = (seed: number) => ({ ...base, seed, genVersion: o.version, structure: o.structure as typeof base.structure });

  generateSong(params(999_999)); // warm-up: JIT and lazily built tables are not part of the figure

  const times: number[] = [];
  let notes = 0, beats = 0, secs = 0;
  for (let i = 1; i <= o.seeds; i++) {
    const t0 = performance.now();
    const song = generateSong(params(i));
    times.push(performance.now() - t0);
    notes += song.tracks.reduce((a, t) => a + t.notes.length, 0) + song.hits.length;
    beats += song.lengthBeats;
    secs += (song.lengthBeats * 60) / song.bpm;
  }
  times.sort((a, b) => a - b);
  const mid = times.length >> 1;
  const median = times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
  console.log(`generateSong  style=${o.style} raga=${o.raga} structure=${o.structure} genVersion=${o.version}  seeds=${o.seeds}  node ${process.version}`);
  console.log(`  song: ${(beats / o.seeds).toFixed(0)} beats, ${(secs / o.seeds).toFixed(0)} s, ${(notes / o.seeds).toFixed(0)} notes+hits on average`);
  console.log(`  min ${ms(times[0])}   median ${ms(median)}   max ${ms(times[times.length - 1])}`);
}
