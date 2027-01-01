// Audio output tests in a real browser engine: starts the Vite dev server, opens the app with ?selftest in headless
// Edge (or Chrome), runs src/studio/selftest.ts and fails when any check fails.
// The checks are in groups, each in a page of its own: up to four render side by side, and the checks that play live or
// time a render (live, mix:live, master:live) run on their own afterwards, so nothing else takes their processor time.
// Usage: npm run test:audio            (all checks)
//        npm run test:audio -- --only=sampler,fx   (some groups: classic, base, styles, play, presets, sampler, fx, audio, tuning, voice, touch, live, mix, master)
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const TOGETHER = ['classic', 'styles:1/3', 'styles:2/3', 'styles:3/3', 'mix:still', 'master:still', 'play', 'base', 'presets', 'sampler', 'fx', 'audio', 'tuning', 'voice', 'touch'];
const ALONE = ['live', 'mix:live', 'master:live'];
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const wanted = (g) => !only || only.includes(g) || only.includes(g.split(':')[0]);
for (const o of only ?? []) if (![...TOGETHER, ...ALONE].some((g) => g === o || g.split(':')[0] === o)) { console.error(`No group "${o}" (there are: ${[...TOGETHER, ...ALONE].join(', ')})`); process.exit(2); }
const read = (name) => JSON.parse(readFileSync(new URL(`../tests/fixtures/${name}.json`, import.meta.url), 'utf8'));
const fixture = read('project-1.4.0.swarastudio');
// Phase 10: the pre-Phase 10 mix reference (tools/mix-reference.mjs) and the second fixture it was rendered from;
// Phase 11: parallel rendering is checked against the single render on the Phase 10 mix fixture (buses, sidechain)
const extras = { mixRef: read('mix-reference'), preview2: read('project-2.0-preview.2.swarastudio'), mix3: read('project-3.0-mix.swarastudio') };
// no file watching or HMR: an edit while the checks run must not reload the page under test
const server = await createServer({ server: { port: 5199, strictPort: false, watch: null, hmr: false }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];

let browser;
for (const channel of ['msedge', 'chrome']) {
  try {
    browser = await chromium.launch({ channel, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    break;
  } catch { /* try the next browser */ }
}
if (!browser) { console.error('No Edge or Chrome found for the audio tests.'); await server.close(); process.exit(2); }

let failed = 0, total = 0;
const t0 = Date.now();
async function runGroup(group) {
  const start = Date.now();
  const context = await browser.newContext();
  const lines = [];
  try {
    const page = await context.newPage();
    page.on('pageerror', (e) => lines.push(`page error: ${e.message}`));
    await page.goto(`${url}?selftest`);
    await page.waitForFunction(() => !!window.__selftest, null, { timeout: 60000 });
    const results = await page.evaluate(([fx, o, ex]) => window.__selftest.run(fx, o, ex), [fixture, group, extras]);
    for (const r of results) { total++; if (!r.ok) failed++; lines.push(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  -  ${r.detail}`); }
  } catch (e) {
    failed++;
    lines.push(`FAIL  the group stopped: ${e.message}`);
  }
  console.log(`\n== ${group} (${Math.round((Date.now() - start) / 1000)} s)\n${lines.join('\n')}`);
  await context.close();
}
try {
  const queue = TOGETHER.filter(wanted);
  const next = async () => { for (let g = queue.shift(); g; g = queue.shift()) await runGroup(g); };
  await Promise.all([next(), next(), next(), next()]);
  for (const g of ALONE) if (wanted(g)) await runGroup(g);
  console.log(failed ? `\n${failed} audio check(s) failed` : `\nAll ${total} audio checks passed`);
  console.log(`${Math.round((Date.now() - t0) / 1000)} s`);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
