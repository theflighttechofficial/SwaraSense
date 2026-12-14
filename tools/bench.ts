// Performance harness: times generateSong for 20 seeds and prints min / median / max.
// Also times contextFromSong (Phase 6a) on the same songs.
// Run: npm run bench   (same as: node tools/run.mjs tools/bench.ts)
// Options: --seeds=N  --style=film80s  --raga=kalyani  --structure=full  --version=2
// Node tool only (CLAUDE.md §3): never bundled into the app.
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import type { StyleId } from '../src/generate/styles';
import { contextFromSong } from '../src/compose/context';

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

const ms = (x: number) => `${x.toFixed(x < 1 ? 3 : 1)} ms`;

function spread(xs: number[]): string {
  const t = [...xs].sort((a, b) => a - b);
  const mid = t.length >> 1;
  const median = t.length % 2 ? t[mid] : (t[mid - 1] + t[mid]) / 2;
  return `min ${ms(t[0])}   median ${ms(median)}   max ${ms(t[t.length - 1])}`;
}

export function main(args: string[]): void {
  const o = parse(args);
  const base = paramsForStyle(o.style as StyleId, { ragaId: o.raga });
  const params = (seed: number) => ({ ...base, seed, genVersion: o.version, structure: o.structure as typeof base.structure });

  generateSong(params(999_999)); // warm-up: JIT and lazily built tables are not part of the figure

  const times: number[] = [];
  const ctxTimes: number[] = [];
  let notes = 0, beats = 0, secs = 0;
  for (let i = 1; i <= o.seeds; i++) {
    const t0 = performance.now();
    const song = generateSong(params(i));
    times.push(performance.now() - t0);
    const t1 = performance.now();
    contextFromSong(song, params(i));
    ctxTimes.push(performance.now() - t1);
    notes += song.tracks.reduce((a, t) => a + t.notes.length, 0) + song.hits.length;
    beats += song.lengthBeats;
    secs += (song.lengthBeats * 60) / song.bpm;
  }
  console.log(`generateSong  style=${o.style} raga=${o.raga} structure=${o.structure} genVersion=${o.version}  seeds=${o.seeds}  node ${process.version}`);
  console.log(`  song: ${(beats / o.seeds).toFixed(0)} beats, ${(secs / o.seeds).toFixed(0)} s, ${(notes / o.seeds).toFixed(0)} notes+hits on average`);
  console.log(`  generateSong     ${spread(times)}`);
  console.log(`  contextFromSong  ${spread(ctxTimes)}`);
}
