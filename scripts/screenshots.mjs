// Takes the README screenshots in headless Microsoft Edge (or Chrome) through Playwright, from the real app.
//   node scripts/screenshots.mjs            every shot, written to docs/images/
//   node scripts/screenshots.mjs --only=studio-mixer,studio-daw
// Each shot is independent: a failure is reported and the others still run. Run it at the end of every phase so the
// README shows the app as it is. The audio used is generated here (tones), never a recording of anyone's song.
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const only = (process.argv.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean);
const OUT = 'docs/images';
const server = await createServer({ server: { port: 5198, strictPort: false, watch: null, hmr: false }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];
let browser;
for (const channel of ['msedge', 'chrome']) {
  try { browser = await chromium.launch({ channel, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] }); break; } catch { /* next */ }
}
if (!browser) { console.error('No Edge or Chrome found.'); await server.close(); process.exit(2); }

const SR = 44100;
/** A voice-like line (harmonics, light vibrato) moving through `hzs`, `sec` seconds each. */
function voiceWav(hzs, sec) {
  const n = Math.round(sec * SR * hzs.length), data = Buffer.alloc(44 + n * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + n * 2, 4); data.write('WAVE', 8); data.write('fmt ', 12); data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(SR, 24); data.writeUInt32LE(SR * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(n * 2, 40);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, k = Math.min(hzs.length - 1, Math.floor(t / sec)), u = t - k * sec;
    ph += (2 * Math.PI * hzs[k] * Math.pow(2, (12 / 1200) * Math.sin(2 * Math.PI * 5.5 * t))) / SR;
    const env = Math.min(1, u / 0.05, (sec - u) / 0.08);
    const v = 0.5 * Math.sin(ph) + 0.25 * Math.sin(2 * ph) + 0.12 * Math.sin(3 * ph) + 0.06 * Math.sin(4 * ph);
    data.writeInt16LE(Math.round(14000 * v * Math.max(0, env)), 44 + i * 2);
  }
  return data;
}

const done = [], failed = [];
async function freshPage(viewport = { width: 1440, height: 900 }, setup) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  page.on('dialog', (d) => d.accept());
  await page.goto(url);
  await page.waitForTimeout(700);
  for (let i = 0; i < 3 && await page.locator('.modal-back').count(); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const close = page.locator('.modal-back button:has-text("Skip"), .modal-back button[aria-label="Close"], .modal-back button:has-text("Close")');
    if (await page.locator('.modal-back').count() && await close.count()) await close.first().click();
  }
  if (setup) await page.evaluate(setup);
  return page;
}
const clearToasts = async (page) => { for (const b of await page.locator('.toasts .toast button').all()) await b.click().catch(() => {}); await page.waitForTimeout(350); };
async function shot(name, fn) {
  if (only.length && !only.includes(name)) return;
  try {
    await fn(`${OUT}/${name}.png`);
    done.push(name);
    console.log(`shot  ${name}`);
  } catch (e) {
    failed.push(name);
    console.log(`FAIL  ${name}: ${e.message.split('\n')[0]}`);
  }
}
const BIG = { width: 1600, height: 1100 };
/** The Studio, with the side menu folded to icons for room, `split` of the height for the arrange view. */
async function studioWith(fixture, split = 0.42) {
  const page = await freshPage(BIG);
  await page.evaluate((s) => localStorage.setItem('swarasense-studio-split', String(s)), split);
  if (await page.locator('.nav-item.hamburger[aria-label="Collapse menu"]').count()) await page.click('.nav-item.hamburger');
  await page.click('.nav-item:has-text("Studio")');
  await page.waitForSelector('.studio');
  if (fixture) {
    await page.setInputFiles('.st-toolbar input[type=file]', fixture);
    await page.waitForTimeout(900);
  }
  await clearToasts(page);
  return page;
}

try {
  // the wizard's 12 ideas, then the song it makes, mixed, in the Studio
  await shot('song-wizard', async (path) => {
    const page = await freshPage();
    await page.click('.nav-item:has-text("Studio")');
    await page.click('button[title="Make a song (N)"]');
    await page.click('.wizard .mood-card >> nth=0');
    for (let i = 0; i < 4; i++) await page.click('.wizard .intro-nav button:has-text("Next")');
    await page.click('.wizard .intro-nav button:has-text("Write ideas")');
    await page.waitForSelector('.idea-batch[aria-busy="false"]', { timeout: 30000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path });
    await page.close();
  });
  await shot('studio-daw', async (path) => {
    const page = await studioWith(null, 0.5);
    await page.click('button[title="Make a song (N)"]');
    await page.click('.wizard .mood-card >> nth=0');
    for (let i = 0; i < 4; i++) await page.click('.wizard .intro-nav button:has-text("Next")');
    await page.click('.wizard .intro-nav button:has-text("Write ideas")');
    await page.waitForSelector('.idea-batch[aria-busy="false"]', { timeout: 30000 });
    await page.click('.idea-batch button:has-text("Use and mix")');
    await page.waitForSelector('.wizard button:has-text("Stop")', { timeout: 15000 });
    await page.click('.wizard button:has-text("Stop")');
    await page.click('.wizard .intro-nav button:has-text("Done")');
    await page.click('.st-tabs button:has-text("Mixer")');
    await clearToasts(page);
    await page.waitForTimeout(400);
    await page.screenshot({ path });
    await page.close();
  });

  // Phase 10: buses, inserts and the effect editor; automation lanes of any parameter; track stacks
  await shot('studio-mixer', async (path) => {
    const page = await studioWith('tests/fixtures/project-3.0-mix.swarastudio.json', 0.2);
    await page.click('.st-tabs button:has-text("Mixer")');
    await page.locator('.st-strip[data-strip="trk_mxnf8fjl5qx"] .st-ins-name').first().click();
    await page.waitForSelector('.st-ined');
    await page.waitForTimeout(300);
    await page.screenshot({ path });
    await page.close();
  });
  await shot('studio-automation', async (path) => {
    const page = await studioWith('tests/fixtures/project-3.0-mix.swarastudio.json', 0.66);
    await page.click('.st-chipbtn:has-text("Automation")');
    await page.locator('.st-track').nth(0).locator('select[aria-label="Automation parameter"]').selectOption('fx:fx_fixture_eq:b6.gain');
    await page.locator('.st-track').nth(1).locator('select[aria-label="Automation parameter"]').selectOption('volume');
    await page.click('.st-tabs button:has-text("Mixer")');
    await page.waitForTimeout(400);
    await page.screenshot({ path });
    await page.close();
  });

  // Phase 11: the mastering assistant after an analysis, with a frozen track; then an MP3 export and its report
  await shot('studio-mastering', async (path) => {
    const page = await studioWith('tests/fixtures/project-3.0-mix.swarastudio.json', 0.24);
    await page.locator('.st-head button[aria-label="Freeze track"]').nth(2).click();
    await page.waitForFunction(() => document.querySelectorAll('.st-head button[aria-label="Freeze track"]')[2]?.getAttribute('aria-pressed') === 'true', null, { timeout: 60000 });
    await page.click('.st-tabs button:has-text("Master & export")');
    await page.selectOption('select[aria-label="Mastering character"]', 'warm');
    await page.click('.st-assistant button:has-text("Analyse and master")');
    await page.waitForSelector('table[aria-label="Mastering analysis"]', { timeout: 180000 });
    await page.selectOption('select[aria-label="Export format"]', 'mp3-256');
    await Promise.all([page.waitForEvent('download', { timeout: 240000 }), page.click('button:has-text("Export mix (MP3)")')]);
    await page.waitForSelector('[aria-label="Export report"]');
    await clearToasts(page);
    await page.waitForTimeout(400);
    await page.screenshot({ path });
    await page.close();
  });

  // Phase 13: the assistant with a request, what it would change and the arrangement check; lyrics on a tune
  const builtSong = async (split) => {
    const page = await studioWith(null, split);
    await page.click('.st-tabs button:has-text("Generate")');
    await page.selectOption('.st-profiles select >> nth=0', 'folkOrchestral80s');
    await page.click('.st-profiles button:has-text("Build with players")');
    await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => /with the players/.test(t.textContent ?? '')), null, { timeout: 15000 });
    await clearToasts(page);
    return page;
  };
  await shot('studio-assistant', async (path) => {
    const page = await builtSong(0.3);
    await page.click('.st-tabs button:has-text("Assistant")');
    await page.click('button:has-text("Check the arrangement")');
    await page.waitForSelector('ul[aria-label="Suggestions"] li');
    await page.fill('textarea[aria-label="Assistant request"]', 'make the charanam sadder and add a flute answer after every hook line');
    await page.click('button:has-text("Preview changes")');
    await page.waitForSelector('ul[aria-label="What would change"] li');
    await page.waitForTimeout(300);
    await page.screenshot({ path });
    await page.close();
  });
  await shot('studio-lyrics', async (path) => {
    const page = await builtSong(0.24);
    await page.locator('.st-head').first().dispatchEvent('pointerdown');
    await page.click('button:has-text("Learn from this project")');
    await page.waitForSelector('ul[aria-label="Songs learned"] li');
    await page.fill('textarea[aria-label="Lyrics to fit"]', '[Pallavi]\nகாலை நேரம் பூக்கள் பாடும்\nமேகம் போலே நானும் போவேன்\nThooram pogum rayilin osai');
    await page.waitForSelector('.st-lyrow');
    await clearToasts(page);
    await page.locator('.st-lyrows').evaluate((el) => el.closest('.st-card').scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(300);
    await page.screenshot({ path });
    await page.close();
  });

  // Phase 16: the guide vocal under a song with words
  await shot('studio-guide', async (path) => {
    const page = await builtSong(0.42);
    await page.locator('.st-head').first().dispatchEvent('pointerdown');
    await page.fill('textarea[aria-label="Lyrics to fit"]', '[Pallavi]\nகாலை நேரம் பூக்கள் பாடும்\nமேகம் போலே நானும் போவேன்');
    await page.waitForSelector('.st-lyrow');
    await page.click('button:has-text("Fit all lines")');
    await page.click('button:has-text("Add guide vocal")');
    await page.waitForSelector('.st-guide [role=status]');
    await clearToasts(page);
    await page.locator('.st-guide').evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await page.waitForTimeout(300);
    await page.screenshot({ path });
    await page.close();
  });

  // Phase 15: a maqam song and its tuning, quarter tones and all
  await shot('studio-tuning', async (path) => {
    const page = await studioWith(null, 0.34);
    await page.click('.st-tabs button:has-text("Generate")');
    await page.selectOption('select[aria-label="Style built by players"]', 'maqamTarab');
    await page.click('[aria-label="Scales this style is written for"] button:has-text("Maqam Rast")');
    await page.click('.st-profiles button:has-text("Build with players")');
    await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => /with the players/.test(t.textContent ?? '')), null, { timeout: 15000 });
    await clearToasts(page);
    await page.locator('.st-profiles').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.click('.st-raga');
    await page.waitForSelector('.st-tuning');
    await page.waitForTimeout(300);
    await page.screenshot({ path });
    await page.close();
  });

  // Phase 17: a project template, and live loops while they play (a section on, one track ahead of the others,
  // another about to change)
  await shot('studio-templates', async (path) => {
    const page = await studioWith(null, 0.4);
    await page.click('button[title="New from a template"]');
    await page.locator('.st-tpl-cards button:has-text("Hero entry")').click();
    await page.mouse.move(5, 5);
    await page.waitForTimeout(400);
    await page.screenshot({ path });
    await page.close();
  });
  await shot('studio-live', async (path) => {
    const page = await builtSong(0.2);
    await page.click('.st-tabs button:has-text("Live loops")');
    await page.click('.st-lv-scene >> nth=1');
    await page.waitForFunction(() => document.querySelectorAll('.st-lv-cell.on').length > 0, null, { timeout: 40000 });
    const row = (n) => page.locator(`.st-lv-grid tbody tr:nth-child(${n})`);
    await row(3).locator('.st-lv-cell').nth(3).click();
    await page.waitForFunction(() => document.querySelectorAll('.st-lv-grid tbody tr')[2].querySelectorAll('.st-lv-cell')[3].classList.contains('on'), null, { timeout: 20000 });
    await page.waitForTimeout(900);
    await page.click('.st-lv-scene >> nth=3');
    await page.mouse.move(5, 5);
    await page.waitForTimeout(500);
    await page.screenshot({ path });
    await page.close();
  });
  await shot('studio-surface', async (path) => {
    const page = await builtSong(0.22);
    await page.click('.st-tabs button:has-text("Play surface")');
    await page.waitForFunction(() => document.querySelector('.st-sf-pad') && !/Preparing/.test(document.querySelector('.st-sf-says').textContent), null, { timeout: 30000 });
    // a finger that goes from one swara to the next
    const at = async (row, n) => { const b = await page.locator('.st-sf-row').nth(row).locator('.st-sf-pad').nth(n).boundingBox(); return [b.x + b.width / 2, b.y + b.height * 0.6]; };
    await page.mouse.move(...await at(1, 2));
    await page.mouse.down();
    await page.waitForTimeout(250);
    await page.mouse.move(...await at(1, 4), { steps: 14 });
    await page.screenshot({ path });
    await page.mouse.up();
    await page.close();
  });
  await shot('studio-score', async (path) => {
    const page = await builtSong(0.42);
    await page.locator('.st-head').first().dispatchEvent('pointerdown');
    await page.fill('textarea[aria-label="Lyrics to fit"]', '[Pallavi]\nகாலை நேரம் பூக்கள் பாடும்\nமேகம் போலே நானும் போவேன்');
    await page.waitForSelector('.st-lyrow');
    await page.click('button:has-text("Fit all lines")');
    await page.waitForTimeout(400);
    await page.click('.st-tabs button:has-text("Master & export")');
    await page.click('button:has-text("Score (PDF)")');
    await page.click('.st-sheet-kind:has-text("Swara notation")');
    await page.waitForSelector('.st-sheet-page svg');
    await clearToasts(page);
    await page.waitForTimeout(600);
    await page.screenshot({ path });
    await page.close();
  });
  // Phase 6: the chord lane, sections and the musical context; the Generate tab
  await shot('studio-chords', async (path) => {
    const page = await studioWith('tests/fixtures/project-3.0-context.swarastudio.json', 0.5);
    await page.click('button[title="Suggest chord progressions"]');
    await page.waitForSelector('.st-chordsuggest[aria-busy="false"]', { timeout: 30000 });
    await page.locator('.st-cs-row').nth(2).locator('button:has-text("Use")').click();
    await clearToasts(page);
    await page.click('.st-tabs button:has-text("Generate")');
    await page.waitForTimeout(400);
    await page.screenshot({ path });
    await page.close();
  });

  // Phase 9 and 10: the audio editor on a sung line: Flex-Pitch notes, vocal chain and harmony
  await shot('studio-vocal', async (path) => {
    const page = await studioWith(null, 0.18);
    await page.click('button[title="New project"]');
    // a sung line of eight notes, some a little sharp or flat
    const hz = [261.6, 296.5, 327.0, 392.0, 441.5, 393.5, 330.5, 293.7].map((f, i) => f * Math.pow(2, ((i % 3) - 1) * 18 / 1200));
    await page.setInputFiles('input[accept^="audio/*"]', { name: 'sung-line.wav', mimeType: 'audio/wav', buffer: voiceWav(hz, 0.55) });
    await page.waitForTimeout(800);
    await page.click('.st-tabs button:has-text("Editor")');
    await page.click('.st-flex button:has-text("Find notes")');
    await page.waitForSelector('.st-flex-svg .st-flex-note', { timeout: 20000 });
    await clearToasts(page);
    await page.locator('.st-vocaltools').evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await page.waitForTimeout(300);
    await page.screenshot({ path });
    await page.close();
  });

  // the rest of the app
  await shot('create-studio', async (path) => {
    const page = await freshPage();
    await page.click('.nav-item:has-text("Create")');
    await page.click('button:has-text("Cinema 2026")');
    await page.locator('.cinema-brief .brief-recipes .chip').first().click();
    await page.waitForSelector('.hero h2');
    await page.waitForTimeout(400);
    await page.screenshot({ path });
    await page.close();
  });
  await shot('identify-results', async (path) => {
    const page = await freshPage();
    await page.click('.nav-item:has-text("Identify")');
    await page.click('button:has-text("Try a demo")');
    await page.waitForSelector('.panel:has-text("Demo answer")', { timeout: 180000 });
    // the ranked candidates and the swara wheel: a picture of the results panel itself
    await page.waitForTimeout(800);
    const best = page.locator('.panel:has(.raga-name)').first();
    const box = await best.boundingBox();
    await page.mouse.move(800, 500);
    await page.mouse.wheel(0, Math.max(0, box.y - 70));
    await page.waitForTimeout(900);
    await page.screenshot({ path, animations: 'disabled' });
    await page.close();
  });
  await shot('compose-studio', async (path) => {
    const page = await freshPage();
    await page.click('.nav-item:has-text("Compose")');
    await page.waitForTimeout(600);
    await page.screenshot({ path });
    await page.close();
  });
  await shot('tamil-studio-top', async (path) => {
    const page = await freshPage();
    await page.click('.nav-item:has-text("Tamil 2020s")');
    await page.waitForTimeout(600);
    await page.screenshot({ path });
    await page.close();
  });
  await shot('ragas-guide', async (path) => {
    const page = await freshPage();
    await page.click('.nav-item:has-text("Ragas")');
    await page.waitForSelector('.raga-guide');
    await page.click('.feel-tile:has-text("Sad")');
    await page.waitForTimeout(400);
    await page.screenshot({ path });
    await page.close();
  });
  await shot('practice-top', async (path) => {
    const page = await freshPage();
    await page.click('.nav-item:has-text("Practice")');
    await page.waitForTimeout(500);
    await page.screenshot({ path });
    await page.close();
  });
  await shot('mobile-tamil', async (path) => {
    const page = await freshPage({ width: 390, height: 844 });
    await page.click('.bottomnav button:has-text("Tamil")');
    await page.waitForTimeout(600);
    await page.screenshot({ path });
    await page.close();
  });
} finally {
  console.log(`\n${done.length} screenshot(s) written to ${OUT}${failed.length ? `; failed: ${failed.join(', ')}` : ''}`);
  if (failed.length) process.exitCode = 1;
  await browser.close();
  await server.close();
}
