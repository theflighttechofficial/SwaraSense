// Listening pack for the style panel (PROMPTS.md 7b; FEATURES.md F7.2 "Done when"): renders N songs per style
// profile to WAV files, so listeners can rate "sounds like the style" from 1 to 5. Each song is built exactly as the
// Studio's "Build with players" does it (src/studio/fromProfile.ts), with a different seed and raga per take, and
// rendered offline by the Studio engine in headless Edge (or Chrome), the same way the audio checks run.
//
// Usage: node tools/run.mjs tools/listen-pack.ts [--out=listen-pack] [--count=10] [--seconds=60] [--profiles=a,b]
//   --seconds=0 renders whole songs (slow: about a quarter of real time). The default is the first 60 s.
//   --profiles defaults to the South Indian film set (Phase 7b); --profiles=all takes every 3.0 profile.
// The folder is in .gitignore: the WAVs are for local listening only and are never committed.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { createServer } from 'vite';
import { PROFILES } from '../src/compose/styles/profiles';

const RAGAS = ['mohanam', 'kalyani', 'shankarabharanam', 'kharaharapriya', 'hamsadhwani', 'hindolam', 'mayamalavagowla', 'abhogi', 'madhyamavati', 'todi'];
const SA = [60, 61, 62, 63, 64, 65, 62, 61, 60, 63];

/**
 * Runs in the page (as text: tools/run.mjs transforms this module, and its import() calls must reach the browser
 * untouched). Builds the project, cuts it at `seconds`, renders it and returns the WAV as base64.
 */
const PAGE = `async ([pid, seed, raga, sa, seconds]) => {
  const { projectFromProfile } = await import('/src/studio/fromProfile.ts');
  const { PROFILE_BY_ID } = await import('/src/compose/styles/index.ts');
  const { renderProject } = await import('/src/studio/engine.ts');
  const { encodeWavPcm } = await import('/src/studio/exporter.ts');
  const { tempoOf } = await import('/src/studio/tempo.ts');
  const p = projectFromProfile(PROFILE_BY_ID[pid], { seed, raga, sa });
  if (seconds) {
    const end = tempoOf(p).beatAt(seconds);
    if (end < p.lengthBeats) {
      p.lengthBeats = end;
      p.tracks = p.tracks.map((t) => ({ ...t, regions: t.regions.filter((r) => r.start < end).map((r) => ({ ...r, length: Math.min(r.length, end - r.start) })) }));
    }
  }
  const b = await renderProject(p, { tail: 2 });
  const blob = encodeWavPcm([b.getChannelData(0), b.getChannelData(1)], b.sampleRate, { bits: 16 });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { wav: btoa(s), seconds: b.duration };
}`;

const arg = (args: string[], k: string, d: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

export async function main(args: string[] = []): Promise<void> {
  const out = resolve(arg(args, 'out', 'listen-pack'));
  const count = Math.max(1, Number(arg(args, 'count', '10')) || 10);
  const seconds = Math.max(0, Number(arg(args, 'seconds', '60')) || 0);
  const pick = arg(args, 'profiles', '');
  const ids = pick === 'all' ? PROFILES.filter((p) => !p.legacy).map((p) => p.id)
    : pick ? pick.split(',').map((s) => s.trim()).filter(Boolean)
    : PROFILES.filter((p) => p.group === 'South Indian film').map((p) => p.id);
  const unknown = ids.filter((id) => !PROFILES.some((p) => p.id === id));
  if (unknown.length) throw new Error(`Unknown profile(s): ${unknown.join(', ')}`);

  const server = await createServer({ server: { port: 5198, strictPort: false, watch: null, hmr: false }, logLevel: 'error' });
  await server.listen();
  const url = server.resolvedUrls!.local[0];
  let browser: Browser | undefined;
  for (const channel of ['msedge', 'chrome']) {
    try { browser = await chromium.launch({ channel, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] }); break; } catch { /* next */ }
  }
  if (!browser) { await server.close(); throw new Error('No Edge or Chrome found to render with.'); }
  const sheet: string[] = ['file,profile,seed,raga,sa,seconds,rating_1_to_5'];
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await page.goto(url);
    for (const id of ids) {
      mkdirSync(join(out, id), { recursive: true });
      for (let k = 0; k < count; k++) {
        const seed = 1000 + k * 7919, raga = RAGAS[k % RAGAS.length], sa = SA[k % SA.length];
        const t0 = Date.now();
        const res = await page.evaluate(`(${PAGE})(${JSON.stringify([id, seed, raga, sa, seconds])})`) as { wav: string; seconds: number };
        const file = `${id}/${String(k + 1).padStart(2, '0')}-${raga}-seed${seed}.wav`;
        writeFileSync(join(out, file), Buffer.from(res.wav, 'base64'));
        sheet.push(`${file},${id},${seed},${raga},${sa},${res.seconds.toFixed(1)},`);
        console.log(`${file}  ${res.seconds.toFixed(1)} s audio in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  writeFileSync(join(out, 'ratings.csv'), `${sheet.join('\n')}\n`);
  console.log(`\n${sheet.length - 1} WAVs in ${out}; ratings sheet: ${join(out, 'ratings.csv')}`);
}
