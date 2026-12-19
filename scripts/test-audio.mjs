// Audio output tests in a real browser engine: starts the Vite dev server, opens the app with ?selftest in headless
// Edge (or Chrome), runs src/studio/selftest.ts and fails when any check fails.
// Usage: npm run test:audio            (all checks)
//        npm run test:audio -- --only=sampler   (one group: sampler, fx, play, audio, mix, master or presets)
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const fixture = JSON.parse(readFileSync(new URL('../tests/fixtures/project-1.4.0.swarastudio.json', import.meta.url), 'utf8'));
// Phase 10: the pre-Phase 10 mix reference (tools/mix-reference.mjs) and the second fixture it was rendered from
const extras = {
  mixRef: JSON.parse(readFileSync(new URL('../tests/fixtures/mix-reference.json', import.meta.url), 'utf8')),
  preview2: JSON.parse(readFileSync(new URL('../tests/fixtures/project-2.0-preview.2.swarastudio.json', import.meta.url), 'utf8')),
  // Phase 11: parallel rendering is checked against the single render on the Phase 10 mix fixture (buses, sidechain)
  mix3: JSON.parse(readFileSync(new URL('../tests/fixtures/project-3.0-mix.swarastudio.json', import.meta.url), 'utf8')),
};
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

let failed = 0;
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(`${url}?selftest`);
  await page.waitForFunction(() => !!window.__selftest, null, { timeout: 60000 });
  const results = await page.evaluate(([fx, o, ex]) => window.__selftest.run(fx, o, ex), [fixture, only, extras]);
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  -  ${r.detail}`);
    if (!r.ok) failed++;
  }
  console.log(failed ? `\n${failed} audio check(s) failed` : `\nAll ${results.length} audio checks passed`);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
