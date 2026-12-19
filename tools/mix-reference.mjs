// Mix reference renders: the level of every half second of a few projects rendered offline in headless Edge, so a
// change to the mixer graph can be checked against what projects sounded like before it (Phase 10: buses, sends and
// the effects rack must leave old projects within 0.1 dB).
// Usage: node tools/mix-reference.mjs            write tests/fixtures/mix-reference.json from the current engine
//        node tools/mix-reference.mjs --runs=2   render each project twice and report the run-to-run spread only
//        node tools/mix-reference.mjs --check    compare the current engine with the stored reference
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const check = process.argv.includes('--check');
const runs = Number(process.argv.find((a) => a.startsWith('--runs='))?.slice(7) ?? 1);
const fixture = (f) => JSON.parse(readFileSync(new URL(`../tests/fixtures/${f}`, import.meta.url), 'utf8'));
const inputs = { '1.4.0': fixture('project-1.4.0.swarastudio.json'), '2.0-preview.2': fixture('project-2.0-preview.2.swarastudio.json') };

const server = await createServer({ server: { port: 5198, strictPort: false, watch: null, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(`${server.resolvedUrls.local[0]}?selftest`);
  await page.waitForFunction(() => !!window.__selftest, null, { timeout: 60000 });
  const out = await page.evaluate(async ([inputs, runs]) => {
    const { mixReferenceProjects, windowLevels } = await import('/src/studio/selftestMix.ts');
    const { renderProject } = await import('/src/studio/engine.ts');
    const res = [];
    for (const [name, p] of mixReferenceProjects(inputs)) {
      const all = [];
      for (let k = 0; k < runs; k++) all.push(windowLevels(await renderProject(p)));
      res.push({ name, runs: all });
    }
    return res;
  }, [inputs, runs]);
  if (check) {
    const ref = JSON.parse(readFileSync(new URL('../tests/fixtures/mix-reference.json', import.meta.url), 'utf8'));
    for (const r of out) {
      const want = ref.projects.find((x) => x.name === r.name);
      let worst = 0;
      for (let c = 0; c < 2; c++) r.runs[0][c].forEach((v, i) => { const w = (c ? want.R : want.L)[i]; if (w > -50) worst = Math.max(worst, Math.abs(v - w)); });
      console.log(`${r.name}: worst ${worst.toFixed(3)} dB against the reference`);
    }
  } else if (runs > 1) {
    for (const r of out) {
      let worst = 0;
      for (let c = 0; c < 2; c++) r.runs[0][c].forEach((v, i) => { if (v > -50) worst = Math.max(worst, Math.abs(v - r.runs[1][c][i])); });
      console.log(`${r.name}: ${r.runs[0][0].length} windows, run-to-run worst ${worst.toFixed(3)} dB`);
    }
  } else {
    const ref = { note: 'Half-second RMS levels (dBFS, L and R) of offline renders made before Phase 10, by tools/mix-reference.mjs', win: 0.5, projects: out.map((r) => ({ name: r.name, L: r.runs[0][0], R: r.runs[0][1] })) };
    writeFileSync(new URL('../tests/fixtures/mix-reference.json', import.meta.url), JSON.stringify(ref));
    for (const r of out) console.log(`${r.name}: ${r.runs[0][0].length} windows written`);
  }
} finally {
  await browser.close();
  await server.close();
}
