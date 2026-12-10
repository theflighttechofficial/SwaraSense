// Makes project fixtures written by an older SwaraSense build, so the tests can prove that newer builds still open
// and play them. The old build's web assets are served locally and driven in headless Microsoft Edge (or Chrome):
//   1. a generated arrangement (short form, fixed seed) moved onto 2.0 factory presets, one of them edited, is saved
//      with plain Save (schema 2);
//   2. a sampler track built from two generated sine tones is added and the project is saved with
//      "Save project + audio" (schema 3, samples embedded).
// Usage:
//   node scripts/make-compat-fixtures.mjs <app.asar of the old build> <version label>
//   e.g. node scripts/make-compat-fixtures.mjs release/win-unpacked/resources/app.asar 2.0-preview.2
// The files are written to tests/fixtures/project-<label>.swarastudio.json and project-<label>-sampler.swarastudio.json.
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const [asar, label] = process.argv.slice(2);
if (!asar || !label || !existsSync(asar)) {
  console.error('Usage: node scripts/make-compat-fixtures.mjs <app.asar of the old build> <version label>');
  process.exit(2);
}
const work = mkdtempSync(join(tmpdir(), 'swara-compat-'));
execFileSync(process.execPath, [resolve('node_modules/@electron/asar/bin/asar.js'), 'extract', resolve(asar), work]);
const dist = join(work, 'dist');
const version = JSON.parse(readFileSync(join(work, 'package.json'), 'utf8')).version;

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = join(dist, path);
  if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;

const SR = 44100;
function wav(hz, sec = 0.4) {
  const n = Math.round(sec * SR), data = Buffer.alloc(44 + n * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + n * 2, 4); data.write('WAVE', 8); data.write('fmt ', 12); data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(SR, 24); data.writeUInt32LE(SR * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * hz * i / SR) * Math.exp(-i / (0.25 * SR))), 44 + i * 2);
  return data;
}

let browser;
for (const channel of ['msedge', 'chrome']) {
  try { browser = await chromium.launch({ channel, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] }); break; } catch { /* next */ }
}
if (!browser) { console.error('No Edge or Chrome found.'); server.close(); process.exit(2); }
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 1000 }, acceptDownloads: true });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(url);
  await page.waitForTimeout(1000);
  for (let i = 0; i < 3 && await page.locator('.modal-back').count(); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const close = page.locator('.modal-back button:has-text("Skip"), .modal-back button[aria-label="Close"], .modal-back button:has-text("Close")');
    if (await page.locator('.modal-back').count() && await close.count()) await close.first().click();
  }
  await page.click('.nav-item:has-text("Studio")');
  await page.waitForSelector('.studio');
  await page.click('button[title="New project"]');

  // 1. a generated arrangement on 2.0 presets
  await page.click('.st-tabs button:has-text("Generate")');
  const form = page.locator('.st-card:has-text("Style generator")');
  await form.locator('label:has-text("Length") select').selectOption('short');
  await form.locator('label:has-text("Seed") input').fill('4242');
  await form.locator('button:has-text("Generate arrangement")').click();
  await page.waitForTimeout(1500);
  // a sound per role, so every 2.0 engine is covered: bowed, wind, plucked (strummed chords), synth, piano, drum kit
  const ROLES = [[/lead/i, 'p:ind.violin'], [/counter/i, 'p:ww.flute'], [/pad|chord/i, 'p:gtr.steel'], [/bass/i, 'p:bass.analog'], [/arp/i, 'p:piano.concert']];
  const heads = page.locator('.st-head');
  for (let i = 0; i < await heads.count(); i++) {
    const sel = heads.nth(i).locator('select.st-inst');
    if (!await sel.count()) continue;
    const name = await heads.nth(i).locator('.st-tname').inputValue();
    const options = await sel.locator('option').evaluateAll((os) => os.map((o) => o.value));
    if ((await sel.getAttribute('aria-label')) === 'Drum kit') { if (options.includes('p:kit.carnatic')) await sel.selectOption('p:kit.carnatic'); continue; }
    const pick = ROLES.find(([re, v]) => re.test(name) && options.includes(v))?.[1];
    if (pick) await sel.selectOption(pick);
  }
  // one sound edited away from its preset
  await page.locator('.st-head').first().dispatchEvent('pointerdown');
  await page.click('.st-tabs button:has-text("Instrument")');
  const dial = page.locator('.st-ie-card .st-dial').nth(0);
  if (await dial.count()) { await dial.focus(); for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp'); }
  const [plain] = await Promise.all([page.waitForEvent('download'), page.click('button[title^="Save project"]')]);
  const plainText = readFileSync(await plain.path(), 'utf8');

  // 2. plus a sampler track, saved with its samples
  await page.click('.st-tabs button:has-text("Sounds")');
  await page.click('.st-sb-srcbtn:has-text("Sample library")');
  await page.click('button:has-text("New sampler track")');
  await page.waitForSelector('.st-se');
  await page.setInputFiles('.st-se input[type=file] >> nth=0', [
    { name: 'Tone_C4.wav', mimeType: 'audio/wav', buffer: wav(261.63) },
    { name: 'Tone_G4.wav', mimeType: 'audio/wav', buffer: wav(392) },
  ]);
  await page.waitForSelector('.st-se-zone >> nth=1', { timeout: 30000 });
  await page.click('.st-tabs button:has-text("Master & export")');
  const [full] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Save project + audio")')]);
  const fullText = readFileSync(await full.path(), 'utf8');

  const note = `Written by SwaraSense ${version} (scripts/make-compat-fixtures.mjs)`;
  const out = [[`tests/fixtures/project-${label}.swarastudio.json`, plainText], [`tests/fixtures/project-${label}-sampler.swarastudio.json`, fullText]];
  for (const [path, text] of out) {
    const j = JSON.parse(text);
    const p = j.project ?? j;
    const tracks = p.tracks.map((t) => `${t.name}: ${t.patch ? `${t.patch.engine}/${t.patch.id}` : t.instrument ?? t.kind}`);
    const notes = p.tracks.reduce((a, t) => a + t.regions.reduce((b, r) => b + (r.notes?.length ?? 0) + (r.hits?.length ?? 0), 0), 0);
    writeFileSync(path, text);
    console.log(`${path}: schema ${j.schema ?? p.schema}, ${p.tracks.length} tracks, ${notes} notes and hits, ${Object.keys(j.samples ?? {}).length} samples, ${text.length} bytes`);
    console.log(`  ${tracks.join(' | ')}`);
  }
  console.log(note);
} finally {
  if (errors.length) console.log('Page errors:', errors.join(' | '));
  await browser.close();
  server.close();
  rmSync(work, { recursive: true, force: true });
}
