// Performance harness: times generateSong for 20 seeds and prints min / median / max.
// Also times contextFromSong (Phase 6a), per harmony mode harmonise and Chord ID (Phase 6b), and the 3.0 players
// (Phase 6c: all ten tracks of a song at the Musical and Expert levels, and one track) and the scorers (Phase 6d:
// scoring all ten parts, an Expert melody, a batch of 12 melody ideas and of 12 hook ideas) on the same songs.
// Run: npm run bench   (same as: node tools/run.mjs tools/bench.ts)
// Options: --seeds=N  --style=film80s  --raga=kalyani  --structure=full  --version=2
// Node tool only (CLAUDE.md §3): never bundled into the app.
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import type { StyleId } from '../src/generate/styles';
import { contextFromSong } from '../src/compose/context';
import { HARMONY_MODES, harmonise, suggestProgressions, type HarmonyMode } from '../src/compose/chords/harmonise';
import { detectChords } from '../src/compose/chords/detect';
import { blockVoicing } from '../src/compose/chords/voicing';
import { Rng } from '../src/generate/rng';
import type { ChordEvent } from '../src/compose/context';
import { COMPOSERS } from '../src/compose/composers';
import { composePart } from '../src/compose/levels';
import { COMPOSER_IDS, COMPOSER_VERSION, type Level } from '../src/compose/part';
import { runJobs } from '../src/compose/song';
import { ideaBatch } from '../src/compose/batch';
import { evaluatePart } from '../src/compose/eval';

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
  const harm = Object.fromEntries(HARMONY_MODES.map((m) => [m, [] as number[]])) as Record<HarmonyMode, number[]>;
  const suggestTimes: number[] = [];
  const detectTimes: number[] = [];
  const songMusical: number[] = [], songExpert: number[] = [], oneTrack: number[] = [];
  const scoreAll: number[] = [], expertOne: number[] = [], batchMelody: number[] = [], batchHook: number[] = [], batchCount: number[] = [];
  const jobs = (seed: number, level: Level) => COMPOSER_IDS.map((id) => ({ id, settings: { composer: id, ...COMPOSERS[id].defaults, follow: true, seed, version: COMPOSER_VERSION, level } }));
  let notes = 0, beats = 0, secs = 0;
  for (let i = 1; i <= o.seeds; i++) {
    const t0 = performance.now();
    const song = generateSong(params(i));
    times.push(performance.now() - t0);
    const t1 = performance.now();
    const ctx = contextFromSong(song, params(i));
    ctxTimes.push(performance.now() - t1);
    const melody = song.tracks.find((t) => t.id === 'lead')?.notes ?? [];
    let film: ChordEvent[] = [];
    for (const m of HARMONY_MODES) {
      const t2 = performance.now();
      const cs = harmonise(ctx, { mode: m, melody }, new Rng(i));
      harm[m].push(performance.now() - t2);
      if (m === 'film') film = cs;
    }
    const t3 = performance.now();
    suggestProgressions(ctx, { mode: 'film', melody }, i, 5);
    suggestTimes.push(performance.now() - t3);
    const voiced = blockVoicing(film);
    const t4 = performance.now();
    detectChords(voiced, { length: ctx.length, tala: ctx.tala });
    detectTimes.push(performance.now() - t4);
    const withChords = { ...ctx, chordTrack: film };
    const t5 = performance.now();
    runJobs(withChords, jobs(i, 'musical'));
    songMusical.push(performance.now() - t5);
    const t6 = performance.now();
    runJobs(withChords, jobs(i, 'expert'));
    songExpert.push(performance.now() - t6);
    const t7 = performance.now();
    composePart(withChords, jobs(i, 'musical')[0].settings);
    oneTrack.push(performance.now() - t7);
    const parts = runJobs(withChords, jobs(i, 'musical')).map((r) => r.part);
    const t8 = performance.now();
    for (const part of parts) evaluatePart(part, { ctx: withChords, others: parts.filter((x) => x !== part) });
    scoreAll.push(performance.now() - t8);
    const mel = jobs(i, 'musical').find((j) => j.settings.composer === 'melody')!.settings;
    const t9 = performance.now();
    composePart(withChords, { ...mel, level: 'expert' });
    expertOne.push(performance.now() - t9);
    const t10 = performance.now();
    const ideas = ideaBatch(withChords, mel);
    batchMelody.push(performance.now() - t10);
    batchCount.push(ideas.length);
    const t11 = performance.now();
    const hooks = ideaBatch(withChords, { ...mel, composer: 'hook', ...COMPOSERS.hook.defaults });
    batchHook.push(performance.now() - t11);
    batchCount.push(hooks.length);
    notes += song.tracks.reduce((a, t) => a + t.notes.length, 0) + song.hits.length;
    beats += song.lengthBeats;
    secs += (song.lengthBeats * 60) / song.bpm;
  }
  console.log(`generateSong  style=${o.style} raga=${o.raga} structure=${o.structure} genVersion=${o.version}  seeds=${o.seeds}  node ${process.version}`);
  console.log(`  song: ${(beats / o.seeds).toFixed(0)} beats, ${(secs / o.seeds).toFixed(0)} s, ${(notes / o.seeds).toFixed(0)} notes+hits on average`);
  console.log(`  generateSong     ${spread(times)}`);
  console.log(`  contextFromSong  ${spread(ctxTimes)}`);
  for (const m of HARMONY_MODES) console.log(`  harmonise ${m.padEnd(9)} ${spread(harm[m])}`);
  console.log(`  suggest 5 (film)    ${spread(suggestTimes)}`);
  console.log(`  detectChords        ${spread(detectTimes)}`);
  console.log(`  players: 10 tracks, Musical  ${spread(songMusical)}`);
  console.log(`  players: 10 tracks, Expert   ${spread(songExpert)}`);
  console.log(`  players: one track (melody)  ${spread(oneTrack)}`);
  console.log(`  scorers: all 10 parts        ${spread(scoreAll)}`);
  console.log(`  one track (melody), Expert   ${spread(expertOne)}`);
  console.log(`  batch of 12 melody ideas     ${spread(batchMelody)}`);
  console.log(`  batch of 12 hook ideas       ${spread(batchHook)}   (ideas returned: min ${Math.min(...batchCount)})`);
}
