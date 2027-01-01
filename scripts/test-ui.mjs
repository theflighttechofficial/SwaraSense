// UI regression test: drives the real Studio UI in headless Microsoft Edge (or Chrome) through Playwright.
// Covers the sound browser, instrument editor, effects pedalboard, guitar playing controls, articulations, step
// modulation, sampler, project save with embedded samples, sound packs, reopening 2.0 projects (this build's and
// 2.0.0-preview.2's) and the 1.4.0 fixture, and (preview.4) auto-tune, vocal sounds, quick mix, Cinema 2026 sounds,
// idea mixing, restyle, the raga guide and the lyric helper; (3.0) buses, inserts, routing loops, automation of any
// parameter, track stacks and automation writing; (3.0 Phase 13) lyrics on a tune, my style, assistant and critic;
// (Phase 15) tuning and world styles; (Phase 16) the guide vocal; (Phase 17) the arranger track, templates, live loops,
// the score PDF and the play surface.
//
// The checks are in groups. Each group has a browser context of its own (its own storage, starting from a fresh app),
// so groups do not depend on each other: up to three run side by side, and those that record in real time or measure
// main-thread tasks run on their own afterwards.
//   npm run test:ui                        run every group
//   npm run test:ui -- --only=mix,master   run some groups
//   npm run test:ui -- --shots             also refresh the screenshots in docs/images (the README's main set comes from
//                                          scripts/screenshots.mjs)
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const server = await createServer({ server: { port: 5197, strictPort: false, watch: null, hmr: false }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];
let browser;
for (const channel of ['msedge', 'chrome']) {
  try {
    browser = await chromium.launch({ channel, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
    break;
  } catch { /* try the next browser */ }
}
if (!browser) { console.error('No Edge or Chrome found for the UI tests.'); await server.close(); process.exit(2); }
const shots = process.argv.includes('--shots');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const failures = [];
let checks = 0;
const SR = 44100;
function wav(hz, sec = 1.2) {
  const n = Math.round(sec * SR), data = Buffer.alloc(44 + n * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + n * 2, 4); data.write('WAVE', 8); data.write('fmt ', 12); data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(SR, 24); data.writeUInt32LE(SR * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * hz * i / SR) * Math.exp(-i / (0.8 * SR))), 44 + i * 2);
  return data;
}
/** Decaying hits at `times` seconds (Phase 9 transient checks). */
function hitsWav(times, sec) {
  const n = Math.round(sec * SR), data = Buffer.alloc(44 + n * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + n * 2, 4); data.write('WAVE', 8); data.write('fmt ', 12); data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(SR, 24); data.writeUInt32LE(SR * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(n * 2, 40);
  const x = new Float32Array(n);
  for (const t of times) for (let k = 0; k < 0.2 * SR && Math.round(t * SR) + k < n; k++) x[Math.round(t * SR) + k] += Math.exp(-k / (0.03 * SR)) * Math.sin(2 * Math.PI * 200 * k / SR);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(14000 * Math.max(-1, Math.min(1, x[i]))), 44 + i * 2);
  return data;
}
/** A voice-like tone (harmonics, slight vibrato) for the auto-tune check. */
function voiceWav(hz, sec) {
  const n = Math.round(sec * SR), data = Buffer.alloc(44 + n * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + n * 2, 4); data.write('WAVE', 8); data.write('fmt ', 12); data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(SR, 24); data.writeUInt32LE(SR * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(n * 2, 40);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    ph += (2 * Math.PI * hz * Math.pow(2, (10 / 1200) * Math.sin(2 * Math.PI * 5 * t))) / SR;
    let v = 0;
    for (let h = 1; h <= 8; h++) v += Math.sin(h * ph) / h;
    data.writeInt16LE(Math.round(7000 * v * Math.min(1, t / 0.03, (sec - t) / 0.03)), 44 + i * 2);
  }
  return data;
}

// ------------------------------------------------------------------------------------------------ groups

const groups = {};

/** A fixture cut to its first `beats` beats, so the checks that render the whole song (mastering, exports) take less time. */
function shortSong(file, beats) {
  const f = JSON.parse(readFileSync(file, 'utf8'));
  const p = f.project;
  p.lengthBeats = beats;
  p.markers = p.markers.filter((m) => m.t < beats);
  for (const t of p.tracks) {
    t.regions = t.regions.filter((r) => r.start < beats).map((r) => { const length = Math.min(r.length, beats - r.start); return { ...r, length, ...(r.notes ? { notes: r.notes.filter((n) => n.t < length) } : {}), ...(r.hits ? { hits: r.hits.filter((h) => h.t < length) } : {}) }; });
  }
  if (p.compose) delete p.compose.context;
  return { name: 'short.swarastudio.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(f)) };
}

// the sound browser to reopening old projects
groups.studio = { alone: false, run: async ({ page, check, shot, clearToasts, studioSaved }) => {
  // --- sound browser
  await page.click('.st-tabs button:has-text("Sounds")');
  await page.waitForSelector('.st-sb-row');
  const rowsTrack = await page.locator('.st-sb-row').count();
  check('browser lists the 156 instrument presets for an instrument track', rowsTrack === 156, rowsTrack);
  await page.selectOption('.st-sb-bar select >> nth=0', 'any');
  const rowsAll = await page.locator('.st-sb-row').count();
  check('browser lists all 174 factory presets', rowsAll === 174, rowsAll);
  await page.selectOption('.st-sb-bar select >> nth=0', 'drums');
  const rowsDrums = await page.locator('.st-sb-row').count();
  check('browser lists the 18 drum kits', rowsDrums === 18, rowsDrums);
  await page.selectOption('.st-sb-bar select >> nth=0', 'any');
  await page.fill('.st-sb-search input', 'flute');
  const flutes = await page.locator('.st-sb-row .st-sb-name b').allInnerTexts();
  check('search "flute" finds only flutes', flutes.length >= 3 && flutes.every((n) => /flute|bansuri|piccolo|\bney\b/i.test(n)), flutes.join(', '));
  await page.fill('.st-sb-search input', 'carnatic violin');
  const violin = await page.locator('.st-sb-row .st-sb-name b').allInnerTexts();
  check('search "carnatic violin" ranks Carnatic Violin first', violin[0] === 'Carnatic Violin', violin.slice(0, 3).join(', '));
  await page.fill('.st-sb-search input', '');
  await page.click('.st-chips button:has-text("Devotional")');
  await page.click('.st-chips button:has-text("Carnatic")');
  const both = await page.locator('.st-sb-row').count();
  check('genre chips narrow the list', both > 0 && both < 174, both);
  await page.click('button:has-text("Clear filters")');
  await page.selectOption('.st-sb-bar select >> nth=1', 'Guitar');
  const subs = await page.locator('.st-sb-bar select >> nth=2 >> option').allInnerTexts();
  check('guitar subcategories', ['Acoustic', 'Nylon', 'Electric'].every((x) => subs.includes(x)), subs.join(' | '));
  await page.selectOption('.st-sb-bar select >> nth=1', '');
  await page.selectOption('.st-sb-bar select >> nth=0', 'track');
  await page.fill('.st-sb-search input', 'veena');
  await page.locator('.st-sb-row').first().click();
  await page.locator('.st-sb-row .st-sb-star').first().click();
  await page.locator('.st-sb-row .st-sb-play').first().click();
  await page.waitForTimeout(600);
  await page.fill('.st-sb-search input', '');
  await page.locator('.st-sb-row').nth(3).click();
  await clearToasts();
  await shot(page, 'docs/images/studio-sounds.png');
  await page.fill('.st-sb-search input', 'veena');
  await page.locator('.st-sb-row button:has-text("Use")').first().click();
  const useToast = await page.locator('.toast').last().innerText();
  check('Use applies the sound to the selected track', useToast.includes('now plays Saraswati Veena'), useToast.split('\n')[0]);
  await page.fill('.st-sb-search input', '');
  await page.click('.st-sb-srcbtn:has-text("Favourites")');
  const favs = await page.locator('.st-sb-row .st-sb-name b').allInnerTexts();
  check('favourites', favs.join() === 'Saraswati Veena', favs.join(', '));
  await page.click('.st-sb-srcbtn:has-text("Recently used")');
  const recent = await page.locator('.st-sb-row .st-sb-name b').allInnerTexts();
  check('recently used', recent[0] === 'Saraswati Veena', recent.join(', '));
  const pick1 = await page.locator('.st-head .st-inst').first().inputValue();
  check('track picker shows the factory preset', pick1 === 'p:ind.veena', pick1);
  await page.click('.st-tabs button:has-text("Mixer")');
  const stripSound = await page.locator('.st-strip-sound').first().innerText();
  check('mixer strip names the track sound', stripSound === 'Saraswati Veena', stripSound);

  // --- instrument editor
  await page.click('.st-tabs button:has-text("Instrument")');
  await page.waitForSelector('.st-ie-card');
  const groups = await page.locator('.st-ie-card h4').allInnerTexts();
  check('instrument editor shows parameter groups', groups.length >= 4, groups.join(' | '));
  const dial = page.locator('.st-ie-card .st-dial').nth(3);
  const before = await dial.getAttribute('aria-valuetext');
  await dial.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowUp');
  const after = await dial.getAttribute('aria-valuetext');
  check('dial edit changes the value and shows the edited badge', after !== before && await page.locator('.st-badge').count() === 1, `${await dial.getAttribute('aria-label')} ${before} -> ${after}`);
  const pickText = await page.locator('.st-head .st-inst').first().evaluate((s) => s.options[s.selectedIndex].text);
  check('picker marks the sound as edited', pickText.endsWith('(edited)'), pickText);
  await clearToasts();
  await page.locator('.st-dock-body').evaluate((e) => { e.scrollTop = 0; });
  await shot(page, 'docs/images/studio-instrument.png');
  await page.click('button:has-text("Save as new preset")');
  await page.fill('.st-ie-save input[type=text] >> nth=0', 'Bright veena');
  await page.fill('.st-ie-save input[type=text] >> nth=1', 'Strings I like');
  await page.click('.st-ie-save button:has-text("Save preset")');
  await page.waitForSelector('.st-ie-title b:has-text("Bright veena")');
  const pick2 = await page.locator('.st-head .st-inst').first().inputValue();
  check('saved preset becomes the track sound', await page.locator('.st-badge').count() === 0 && pick2.startsWith('u:'), pick2);
  await page.click('button[title="Undo Save as preset (Ctrl+Z)"], button[title^="Undo"]');
  const undone = await page.locator('.st-ie-title b').innerText();
  check('undo restores the previous sound', undone === 'Saraswati Veena', undone);
  await page.click('button[title^="Redo"]');

  // --- pedalboard: units take their place in the fixed chain, the footswitch bypasses, remove and undo work
  check('the pedalboard starts empty for a dry preset', await page.locator('.st-pb-empty').count() === 1);
  await page.selectOption('.st-pb select[aria-label="Add an effect"]', 'delay');
  await page.selectOption('.st-pb select[aria-label="Add an effect"]', 'drive');
  const board = await page.locator('.st-pb .st-pedal').evaluateAll((els) => els.map((e) => [...e.classList].find((c) => c.startsWith('st-pedal-')).slice(9)));
  check('added effects take their place in the chain (drive before delay)', board.join() === 'drive,delay', board.join(' > '));
  const engaged = await page.locator('.st-pb .st-pedal-sw[aria-pressed="true"]').count();
  check('new effects are switched on and mark the sound as edited', engaged === 2 && await page.locator('.st-badge').count() === 1, `${engaged} engaged`);
  const fxDial = page.locator('.st-pedal-delay .st-dial').first();
  const fxBefore = await fxDial.getAttribute('aria-valuetext');
  await fxDial.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp');
  const fxAfter = await fxDial.getAttribute('aria-valuetext');
  check('pedal controls edit the effect', fxAfter !== fxBefore, `${await fxDial.getAttribute('aria-label')} ${fxBefore} -> ${fxAfter}`);
  await page.click('.st-pedal-drive .st-pedal-sw');
  const drivePressed = await page.locator('.st-pedal-drive .st-pedal-sw').getAttribute('aria-pressed');
  check('the footswitch bypasses a unit and keeps it on the board', drivePressed === 'false' && await page.locator('.st-pedal-drive.off').count() === 1, `aria-pressed ${drivePressed}`);
  await clearToasts();
  await page.locator('.st-pb').scrollIntoViewIfNeeded();
  await shot(page, 'docs/images/studio-pedalboard.png');
  await page.click('.st-pedal-drive button[title^="Remove"]');
  check('remove takes the unit off the board', await page.locator('.st-pedal-drive').count() === 0 && await page.locator('.st-pb .st-pedal').count() === 1);
  await page.click('button[title^="Undo"]');
  check('undo puts the removed unit back, still bypassed', await page.locator('.st-pedal-drive.off').count() === 1);

  // --- piano roll on the plucked-string track: playing controls and articulations
  await page.locator('.st-lane').first().dblclick({ position: { x: 60, y: 20 } });
  await page.waitForSelector('.st-pr');
  await page.selectOption('label.st-field[title="Grid / snap"] select', 'beat');
  await page.click('.st-pr-tools button:has-text("Type swaras")');
  await page.fill('.st-swara input', 'S R G P');
  await page.click('.st-swara button:has-text("Add")');
  const typed = await page.locator('.st-pr .st-note').count();
  check('typed swaras become notes', typed === 4, typed);
  await page.locator('.st-pr').focus();
  await page.keyboard.press('Control+a');
  await page.click('.st-pr-tools button:has-text("Chords")');
  const chordNotes = await page.locator('.st-pr .st-note').count();
  check('the chord tool turns them into three-note chords', chordNotes === 12, chordNotes);
  await page.selectOption('.st-pr-tools label:has-text("Strum") select', 'travis');
  check('Travis picking offers the picking note value', await page.locator('.st-pr-tools select[aria-label="Picking note value"]').count() === 1);
  await page.selectOption('.st-pr-tools select[aria-label="Picking note value"]', '0.25');
  await page.selectOption('.st-pr-tools label:has-text("Voicing") select', 'standard');
  const smooth = page.locator('.st-pr-tools label:has-text("Smooth changes") input');
  await smooth.check();
  check('a guitar tuning offers smooth chord changes', await smooth.isChecked());
  await page.selectOption('.st-pr-tools select[aria-label="Chord style"]', 'power');
  check('power chords hide the voice-leading switch', await page.locator('.st-pr-tools label:has-text("Smooth changes")').count() === 0);
  await page.selectOption('.st-pr-tools select[aria-label="Chord style"]', 'full');
  await page.locator('.st-pr').focus();
  await page.keyboard.press('Control+a');
  const artOpts = await page.locator('.st-pr-tools select[aria-label="Articulation"] option').allInnerTexts();
  check("the articulation menu offers the plucked string's own techniques", ['Normal', 'Staccato', 'Accent', 'Ghost note', 'Slide in', 'Palm mute', 'Harmonic', 'Slap'].every((x) => artOpts.includes(x)), artOpts.join(' | '));
  await page.selectOption('.st-pr-tools select[aria-label="Articulation"]', 'mute');
  const marks = await page.locator('.st-pr .st-note .st-art').allInnerTexts();
  check('articulation marks show on the selected notes', marks.length === 12 && marks.every((m) => m === 'PM'), marks.join(' '));
  await clearToasts();
  await shot(page, 'docs/images/studio-articulations.png');

  // --- 3.0 (Phase 8): pro piano roll tools on the same region
  // the region open in the piano roll: on the first track, starting near the left edge, with as many notes as it shows
  const regionOf8 = async () => {
    await page.waitForTimeout(800); // autosave is debounced
    const shown = await page.locator('.st-pr .st-note').count();
    const pj = await studioSaved();
    return (pj.tracks?.[0]?.regions ?? []).find((r) => r.start < 2 && (r.notes ?? []).length === shown) ?? null;
  };
  const keysAll = await page.locator('.st-pr .st-keys .st-key').count();
  await page.click('.st-pr-tools2 button:has-text("Fold to raga")');
  const keysFold = await page.locator('.st-pr .st-keys .st-key').count();
  check('fold to raga shows only the raga rows', keysFold > 20 && keysFold < keysAll, `${keysAll} -> ${keysFold} rows`);
  await page.selectOption('.st-pr-tools2 select[aria-label="Chord stamp"]', '3');
  const before8 = await page.locator('.st-pr .st-note').count();
  const nb = await page.locator('.st-pr .st-note').first().boundingBox();
  const gb8 = await page.locator('.st-pr-grid').boundingBox();
  const spot8 = { position: { x: 5 * 64 + 6, y: nb.y - gb8.y + 4 } };
  await page.locator('.st-pr-grid').click(spot8); // clears the selection
  await page.waitForTimeout(100);
  await page.locator('.st-pr-grid').click(spot8); // stamps a chord after the typed notes
  await page.waitForTimeout(100);
  const after8 = await page.locator('.st-pr .st-note').count();
  check('the chord stamp writes a three-note raga chord with one click', after8 === before8 + 3, `${before8} -> ${after8}`);
  await page.selectOption('.st-pr-tools2 select[aria-label="Chord stamp"]', '0');
  await page.click('.st-pr-tools2 button:has-text("Fold to raga")');
  await page.locator('.st-pr').focus();
  await page.keyboard.press('Control+a');
  await page.selectOption('.st-pr-tools2 select[aria-label="Note probability"]', '50');
  let r8 = await regionOf8();
  check('note probability is set on the selected notes', r8 && r8.notes.every((n) => n.pr === 0.5), r8 && r8.notes.map((n) => n.pr).join(','));
  await page.selectOption('.st-pr-tools2 select[aria-label="Note probability"]', '100');
  await page.selectOption('select[aria-label="Controller lane"]', 'pb');
  const lane8 = await page.locator('.st-cc [data-lane="pb"]').boundingBox();
  await page.mouse.move(lane8.x + 20, lane8.y + 50);
  await page.mouse.down();
  for (let x = 40; x <= 220; x += 30) await page.mouse.move(lane8.x + x, lane8.y + 10);
  await page.mouse.up();
  r8 = await regionOf8();
  check('drawing in the pitch-bend lane writes controller points', (r8?.cc?.pb?.length ?? 0) >= 3 && r8.cc.pb.some((x) => x.v > 0.5) && r8.cc.pb.some((x) => x.v < 0), JSON.stringify(r8?.cc?.pb?.slice(0, 4)));
  await page.selectOption('select[aria-label="Controller lane"]', 'vel');
  // step recording from a (simulated) MIDI keyboard: two keys together make a chord, the next key the next step
  await page.evaluate(() => {
    const input = new EventTarget();
    window.__midiIn8 = input;
    navigator.requestMIDIAccess = async () => ({ inputs: new Map([['kbd', input]]) });
  });
  await page.click('.st-pr-tools2 button:has-text("Fold to raga")'); // re-render so the button appears
  await page.click('.st-pr-tools2 button:has-text("Fold to raga")');
  const recBtn = page.locator('.st-pr-tools2 button:has-text("Step record")');
  check('step record appears where Web MIDI exists', await recBtn.count() === 1);
  await recBtn.click();
  await page.waitForTimeout(200);
  const key8 = (p) => page.evaluate((k) => { const e = new Event('midimessage'); Object.defineProperty(e, 'data', { value: new Uint8Array([0x90, k, 100]) }); window.__midiIn8.dispatchEvent(e); }, p);
  const n0 = await page.locator('.st-pr .st-note').count();
  await page.evaluate(() => { for (const k of [60, 64]) { const e = new Event('midimessage'); Object.defineProperty(e, 'data', { value: new Uint8Array([0x90, k, 100]) }); window.__midiIn8.dispatchEvent(e); } });
  await page.waitForTimeout(250);
  await key8(67);
  await page.waitForTimeout(300);
  await recBtn.click();
  r8 = await regionOf8();
  const rec8 = (r8?.notes ?? []).slice(-3);
  check('step recording writes keys as notes, keys pressed together as a chord', await page.locator('.st-pr .st-note').count() === n0 + 3 && rec8[0].t === rec8[1].t && rec8[2].t > rec8[0].t, JSON.stringify(rec8.map((n) => [n.t, n.p])));
  // the gamaka editor: one selected note, a library gamaka, then a point added by clicking the curve
  await page.locator('.st-pr .st-note').last().click();
  await page.waitForSelector('.st-gam-ed');
  await page.selectOption('select[aria-label="Gamaka library"]', 'jaru-up');
  await page.waitForSelector('.st-gam-svg');
  const pts8a = await page.locator('.st-gam-svg .st-gam-pt').count();
  const gs = await page.locator('.st-gam-svg').boundingBox();
  await page.mouse.click(gs.x + gs.width * 0.6, gs.y + gs.height * 0.2);
  await page.waitForTimeout(150);
  const pts8b = await page.locator('.st-gam-svg .st-gam-pt').count();
  r8 = await regionOf8();
  const g8 = (r8?.notes ?? []).find((n) => n.g?.kind === 'curve')?.g;
  check('the gamaka editor writes a library gamaka and a drawn point on the note', pts8a === 3 && pts8b === 4 && g8?.name === 'jaru-up' && g8.curve.length === 4 && g8.curve.some((q) => q.c > 50), `${pts8a} -> ${pts8b} points; ${JSON.stringify(g8)}`);
  check('the library gamaka explains itself', (await page.locator('.st-gam-help').innerText()).length > 20);
  // the swara score: the region as notation with tala lines; text edits become notes, note edits update the text
  await page.click('.st-pr-tools button:has-text("Score")');
  await page.waitForSelector('textarea[aria-label="Swara score"]');
  const sc8a = await page.inputValue('textarea[aria-label="Swara score"]');
  const nn8 = await page.locator('.st-pr .st-note').count();
  await page.fill('textarea[aria-label="Swara score"]', sc8a + '\nS R G , P');
  await page.click('.st-score button:has-text("Apply")');
  await page.waitForTimeout(150);
  const nn8b = await page.locator('.st-pr .st-note').count();
  check('the swara score shows the region with tala lines, and typed swaras become notes', sc8a.includes('|') && /[SRGMPDN]/.test(sc8a) && nn8b >= nn8 + 4, `${nn8} -> ${nn8b}; ${JSON.stringify(sc8a.slice(0, 60))}`);
  await page.click('button[title^="Undo"]');
  await page.waitForTimeout(150);
  check('the score follows the notes (undo puts the text back)', await page.inputValue('textarea[aria-label="Swara score"]') === sc8a && await page.locator('.st-pr .st-note').count() === nn8);
  await page.click('.st-pr-tools button:has-text("Score")');
  // the drum machine: a new drum track, a pattern on its region, steps, a 3-step Euclidean lane, chain and fill
  await page.click('button[title="Add a drum / percussion track"]');
  await page.locator('.st-lane[data-lane]').last().dblclick({ position: { x: 60, y: 20 } });
  await page.click('.st-drums button:has-text("Drum machine")');
  await page.click('.st-dm button:has-text("New pattern")');
  await page.waitForSelector('.st-dm-lane');
  const lanes8 = await page.locator('.st-dm-lane').count();
  await page.locator('.st-dm-lane >> nth=1').locator('.st-dm-step >> nth=4').click();
  await page.locator('.st-dm-lane >> nth=1').locator('.st-dm-step >> nth=4').click({ modifiers: ['Alt'] });
  await page.locator('.st-dm-lane >> nth=2').locator('input[aria-label="Lane length"]').fill('3');
  await page.locator('.st-dm-lane >> nth=2').locator('input[aria-label="Euclidean hits"]').fill('1');
  await page.locator('.st-dm-lane >> nth=2').locator('button:has-text("Euclid")').click();
  const echo8 = await page.locator('.st-dm-lane >> nth=2').locator('.st-dm-step.echo').count();
  await page.click('.st-dm button:has-text("Chain")');
  await page.click('.st-dm button:has-text("Fill")');
  await page.waitForTimeout(800);
  const dm8 = (await studioSaved()).tracks.at(-1);
  const pat8 = dm8.patterns?.[0];
  const ok8 = lanes8 === 3 && pat8?.lanes[1].steps[4]?.r === 2 && pat8.lanes[2].len === 3 && pat8.lanes[2].steps.filter(Boolean).length === 1 && echo8 > 0;
  check('the drum machine writes a pattern: steps, a roll, a polymetric Euclidean lane', ok8, JSON.stringify({ lanes8, echo8, lane1: pat8?.lanes[1].steps.slice(0, 6), lane2: pat8?.lanes[2] }));
  check('patterns chain on the timeline and a fill follows', dm8.regions.length === 3 && dm8.regions.every((r) => r.pattern) && dm8.patterns.length === 2 && dm8.regions[1].start === dm8.regions[0].start + dm8.regions[0].length, JSON.stringify(dm8.regions.map((r) => [r.start, r.length, r.pattern])));
  await page.selectOption('label.st-field[title="Grid / snap"] select', '1/5');
  check('the grid offers khanda and misra nadai', (await page.locator('label.st-field[title="Grid / snap"] select option').allInnerTexts()).some((x) => x.includes('misra')));
  await page.selectOption('label.st-field[title="Grid / snap"] select', '1/4');

  // --- step modulation on a synth: the editor says when the sequencer is not routed anywhere
  await page.selectOption('.st-head .st-inst >> nth=1', 'p:pad.stepmod');
  await page.locator('.st-head').nth(1).dispatchEvent('pointerdown');
  await page.click('.st-tabs button:has-text("Instrument")');
  await page.waitForSelector('.st-ie-steps');
  const steps = await page.locator('.st-ie-steps .st-ie-step').count();
  check('the step sequencer shows its eight steps', steps === 8 && await page.locator('.st-ie-note').count() === 0, `${steps} steps`);
  await page.selectOption('.st-ie-matrix tbody tr >> nth=0 >> select >> nth=0', '');
  check('unrouting the sequencer shows the "not heard yet" hint', await page.locator('.st-ie-note').count() === 1);
  await page.click('button[title^="Undo"]');
  check('undo routes it again', await page.locator('.st-ie-note').count() === 0);

  // --- sampler
  await page.click('.st-tabs button:has-text("Sounds")');
  await page.click('.st-sb-srcbtn:has-text("Sample library")');
  await page.click('button:has-text("New sampler track")');
  await page.waitForSelector('.st-se');
  await page.setInputFiles('.st-se input[type=file] >> nth=0', [
    { name: 'Keys_C3.wav', mimeType: 'audio/wav', buffer: wav(130.81) },
    { name: 'Keys_C4.wav', mimeType: 'audio/wav', buffer: wav(261.63) },
    { name: 'Keys_C5.wav', mimeType: 'audio/wav', buffer: wav(523.25) },
    { name: 'mystery tone.wav', mimeType: 'audio/wav', buffer: wav(392) },
  ]);
  await page.waitForSelector('.st-se-zone >> nth=3', { timeout: 30000 });
  const zoneText = (await page.locator('.st-se-zone').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  check('four sampler zones mapped across the keyboard', zoneText.length === 4 && zoneText[0].includes('C-1') && zoneText[3].includes('G9'), zoneText.join(' / '));
  const report = (await page.locator('.st-se-report').innerText()).replace(/\s+/g, ' ');
  check('roots from file names and from pitch detection', report.includes('C3 (from the file name)') && report.includes('G4 (detected pitch)'), report);
  await page.locator('.st-se-zone').nth(1).click();
  await page.waitForSelector('.st-se-wave polygon');
  // drag the start marker 10% in
  const box = await page.locator('.st-se-wave').boundingBox();
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const startAt = Number(await page.locator('.st-se-fields input >> nth=8').inputValue());
  const endAt = Number(await page.locator('.st-se-fields input >> nth=9').inputValue());
  check('dragging the start marker trims the sample', startAt > 0.08 && startAt < 0.16 && endAt === 1.2, `start ${startAt} s, end ${endAt} s`);
  await page.check('.st-se-fields label:has-text("Loop") input');
  check('loop switch shows the loop points', await page.locator('.st-se-fields label:has-text("Loop start")').count() === 1);
  await page.click('.st-se button:has-text("Detect root")');
  const detected = await page.locator('.toast').last().innerText();
  check('Detect root finds C4', detected.includes('Detected C4'), detected.split('\n')[0]);
  await clearToasts();
  await page.locator('.st-dock-body').evaluate((e) => { e.scrollTop = 0; });
  await shot(page, 'docs/images/studio-sampler.png');
  await page.click('button:has-text("Save as new preset")');
  await page.fill('.st-ie-save input[type=text] >> nth=0', 'Sine keys');
  await page.click('.st-ie-save button:has-text("Save preset")');
  await page.waitForSelector('.st-ie-title b:has-text("Sine keys")');

  // --- project save with samples, then reopen
  await page.click('.st-tabs button:has-text("Master & export")');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Save project + audio")')]);
  const projPath = await dl.path();
  const saved = JSON.parse(readFileSync(projPath, 'utf8'));
  const embedded = Object.keys(saved.samples ?? {}).length;
  const savedZones = saved.project.tracks.find((t) => t.patch?.engine === 'sampler')?.patch.zones.length;
  check('Save project + audio embeds the samples (schema 3)', embedded === 4 && savedZones === 4 && saved.schema === 3 && saved.project.schema === 3, `samples ${embedded}, zones ${savedZones}, schema ${saved.schema}`);

  // --- packs: make, install, remove
  await page.click('.st-tabs button:has-text("Sounds")');
  await page.click('.st-sb-srcbtn:has-text("Manage packs")');
  await page.click('button:has-text("Make a pack from my presets")');
  await page.fill('.st-pk-make input >> nth=0', 'Smoke pack');
  await page.fill('.st-pk-make input >> nth=1', 'Tester');
  await page.fill('.st-pk-make label:has-text("Licence") input', 'CC0 (generated sine tones)');
  await page.check('.st-pk-pick label:has-text("Sine keys") input');
  const [pk] = await Promise.all([page.waitForEvent('download'), page.click('.st-pk-make button:has-text("Save pack")')]);
  const packPath = await pk.path();
  check('pack file saved', pk.suggestedFilename() === 'smoke-pack.swarapack' && readFileSync(packPath).length > 1000, `${pk.suggestedFilename()}, ${readFileSync(packPath).length} bytes`);
  await page.setInputFiles('.st-pk input[type=file]', { name: 'smoke.swarapack', mimeType: 'application/zip', buffer: readFileSync(packPath) });
  await page.waitForSelector('.st-pk-list .st-card');
  const installed = (await page.locator('.st-pk-list .st-card').innerText()).replace(/\s+/g, ' ');
  check('pack installs with its licence', installed.includes('Smoke pack') && installed.includes('CC0'), installed.slice(0, 120));
  await page.click('.st-sb-srcbtn:has-text("Smoke pack")');
  const packPresets = await page.locator('.st-sb-row .st-sb-name b').allInnerTexts();
  check('pack presets appear in the browser', packPresets.join() === 'Sine keys', packPresets.join(', '));
  await page.click('.st-sb-srcbtn:has-text("Manage packs")');
  await page.click('.st-pk-list button:has-text("Remove")');
  await page.waitForFunction(() => !document.querySelector('.st-pk-list .st-card'));
  // the message comes a moment after the card has gone
  await page.waitForFunction(() => !/^Installed/.test([...document.querySelectorAll('.toast')].pop()?.textContent ?? 'Installed'), null, { timeout: 5000 }).catch(() => {});
  const removed = await page.locator('.toast').last().innerText();
  check('removing the pack keeps samples the project uses', removed.includes('4 kept'), removed.split('\n')[0]);
  await page.click('.st-sb-srcbtn:has-text("Sample library")');
  const left = await page.locator('.st-sm-table tbody tr').count();
  check('sample library still holds the 4 samples', left === 4, left);

  // --- reopen the saved 2.0 project, then the 1.4.0 fixture
  await page.setInputFiles('.st-toolbar input[type=file]', projPath);
  await page.waitForTimeout(800);
  const open2 = await page.locator('.toast').last().innerText();
  check('2.0 project with embedded samples reopens', open2.startsWith('Opened'), open2.split('\n')[0]);
  for (const [file, n] of [['tests/fixtures/project-2.0-preview.2.swarastudio.json', 6], ['tests/fixtures/project-2.0-preview.2-sampler.swarastudio.json', 7]]) {
    await page.setInputFiles('.st-toolbar input[type=file]', file);
    await page.waitForTimeout(800);
    const msg = await page.locator('.toast').last().innerText();
    const count = await page.locator('.st-head .st-tname').count();
    check(`a project written by 2.0.0-preview.2 opens with its ${n} tracks${n === 7 ? ' and embedded samples' : ''}`, msg.startsWith('Opened “') && count === n, `${msg.split('\n')[0]}; ${count} tracks`);
  }
  // 3.0 (Phase 6a): a project carrying a MusicalContext opens, and autosave keeps the context at schema 2
  await page.setInputFiles('.st-toolbar input[type=file]', 'tests/fixtures/project-3.0-context.swarastudio.json');
  await page.waitForTimeout(800);
  const open30 = await page.locator('.toast').last().innerText();
  const tracks30 = await page.locator('.st-head .st-tname').count();
  check('a 3.0 project with a musical context opens with its 5 tracks', open30.startsWith('Opened') && tracks30 === 5, `${open30.split('\n')[0]}; ${tracks30} tracks`);
  await page.waitForTimeout(1500);
  const saved30 = await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('swarasense-studio-project') || '{}'); return { schema: p.schema, sections: p.compose?.context?.sections?.length ?? 0, raga: p.compose?.context?.raga }; });
  check('its context survives autosave at schema 2', saved30.schema === 2 && saved30.sections === 6 && saved30.raga === 'mohanam', JSON.stringify(saved30));
} };

// chord lane and players
groups.players = { alone: false, run: async ({ page, check, clearToasts, info }) => {
  // starts from the 3.0 project that carries a musical context
  await page.setInputFiles('.st-toolbar input[type=file]', 'tests/fixtures/project-3.0-context.swarastudio.json');
  await page.waitForTimeout(800);
  // --- 3.0 (Phase 6b): the chord lane: add, change, resize, delete, suggest, undo
  await clearToasts();
  const chordLane = page.locator('.st-chordlane:not(.st-arrlane)');
  check('the chord lane shows above the tracks, empty', await chordLane.count() === 1 && await page.locator('.st-chord').count() === 0);
  await chordLane.dblclick({ position: { x: 30, y: 18 } });
  await page.waitForTimeout(300);
  const chord1 = await page.locator('.st-chord').count();
  const name1 = chord1 ? (await page.locator('.st-chord b').first().innerText()) : '';
  const swara1 = chord1 ? (await page.locator('.st-chord small').first().innerText()) : '';
  check('double-clicking the lane adds a raga chord', chord1 === 1 && /^[A-G]/.test(name1) && /Sa|Ri|Ga|Pa|Da/.test(swara1), `${name1} · ${swara1}`);
  const w0 = (await page.locator('.st-chord').first().boundingBox()).width;
  const edge = await page.locator('.st-chord .st-chord-edge').first().boundingBox();
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width / 2 + 70, edge.y + edge.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const w1 = (await page.locator('.st-chord').first().boundingBox()).width;
  check('dragging a chord\'s edge makes it longer', w1 > w0 + 30, `${Math.round(w0)} px -> ${Math.round(w1)} px`);
  await page.locator('.st-chord').first().click();
  const menu = page.locator('.st-chordmenu select');
  const options = await menu.locator('option').count();
  await menu.selectOption({ index: 2 });
  await page.waitForTimeout(200);
  const name2 = await page.locator('.st-chord b').first().innerText();
  check('the chord menu offers raga chords and changes the chord', options > 5 && name2 !== name1, `${options} choices; ${name1} -> ${name2}`);
  await page.locator('.st-chord').first().click({ button: 'right' });
  await page.waitForTimeout(200);
  check('right-click deletes the chord', await page.locator('.st-chord').count() === 0);
  // the longest main-thread task while suggesting is logged (CLAUDE.md §6 budget: 50 ms), not gated
  await page.evaluate(() => { window.__longest = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__longest = Math.max(window.__longest, e.duration); }).observe({ type: 'longtask' }); });
  await page.click('button[title="Suggest chord progressions"]');
  await page.waitForSelector('.st-chordsuggest[aria-busy="false"]');
  info(`INFO  longest main-thread task while suggesting: ${Math.round(await page.evaluate(() => window.__longest))} ms (0 = none over 50 ms)`);
  const variants = await page.locator('.st-cs-row').count();
  await page.locator('.st-cs-row').first().locator('button:has-text("Use")').click();
  await page.waitForTimeout(300);
  const used = await page.locator('.st-chord').count();
  check('Suggest offers 5 progressions and Use fills the chord track', variants === 5 && used > 10, `${variants} progressions; ${used} chords`);
  await page.waitForTimeout(1500);
  const saved6b = await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('swarasense-studio-project') || '{}'); return { schema: p.schema, chords: p.compose?.context?.chordTrack?.length ?? 0 }; });
  check('the chord track autosaves in the context at schema 2', saved6b.schema === 2 && saved6b.chords === used, JSON.stringify(saved6b));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  check('undo removes the suggested chords', await page.locator('.st-chord').count() === 0, await page.locator('.st-chord').count());

  // --- 3.0 (Phase 6c): the Player panel: write a part in the worker, a new idea, the loop range, write all, context
  await clearToasts();
  await page.locator('.st-head').first().dispatchEvent('pointerdown');
  await page.click('.st-tabs button:has-text("Player")');
  await page.waitForSelector('.st-player');
  const plComposer = await page.locator('select[aria-label="Player"]').inputValue();
  check('the Player panel opens with a player for the lead track', plComposer === 'melody', plComposer);
  const xy0 = await page.locator('.st-xy').getAttribute('aria-valuetext');
  await page.locator('.st-xy').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  const xy1 = await page.locator('.st-xy').getAttribute('aria-valuetext');
  check('the complexity and intensity pad moves with the arrow keys', xy0 !== xy1, `${xy0} -> ${xy1}`);
  const leadNotes = async () => page.evaluate(() => { const p = JSON.parse(localStorage.getItem('swarasense-studio-project') || '{}'); const t = p.tracks?.[0]; return { n: (t?.regions ?? []).reduce((a, r) => a + (r.notes?.length ?? 0), 0), first: JSON.stringify(t?.regions?.[0]?.notes?.slice(0, 4) ?? []), player: t?.player?.composer ?? null }; });
  const status = async () => { await page.waitForFunction(() => document.querySelector('.st-player')?.getAttribute('aria-busy') === 'false' && /ms/.test(document.querySelector('.st-pl-status')?.textContent ?? '')); return page.locator('.st-pl-status').innerText(); };
  await page.click('button:has-text("Write part")');
  const st1 = await status();
  await page.waitForTimeout(1500);
  const pw1 = await leadNotes();
  check('Write part writes the track in the background and stores its player', /in the background/.test(st1) && pw1.n > 20 && pw1.player === 'melody', `${st1}; ${pw1.n} notes`);
  await page.click('button:has-text("New idea")');
  await status();
  await page.waitForTimeout(1500);
  const pw2 = await leadNotes();
  check('New idea writes a different part', pw2.first !== pw1.first, `${pw1.n} -> ${pw2.n} notes`);
  await page.keyboard.press('Escape');
  await page.click('button[title^="Loop (L)"]');
  await page.click('button:has-text("New idea in loop")');
  const st3 = await status();
  check('New idea in the loop range rewrites only those bars', /notes and hits/.test(st3), st3);
  await page.click('button[title^="Loop (L)"]');
  // Phase 6d: at the Expert level the scorers pick the part and the panel says why
  await page.selectOption('select[aria-label="Player level"]', 'expert');
  await page.click('button:has-text("Write part")');
  const st5 = await status();
  const why = await page.locator('.st-pl-why li').allInnerTexts();
  check('Expert picks the best of several parts and says why', /score \d+/.test(st5) && why.length > 0, `${st5.replace(/.*, score/, 'score')}; ${why[0] ?? 'no reasons'}`);
  const recentSongs = await page.evaluate(() => JSON.parse(localStorage.getItem('swarasense.recentMelodies.v1') || '[]'));
  check('the song\'s lead line is kept on this device for the freshness score', recentSongs.length === 1 && recentSongs[0].p.length > 20, `${recentSongs.length} songs`);
  await page.click('button:has-text("Write all parts")');
  const st4 = await status();
  const allMs = Number(/in (\d+) ms/.exec(st4)?.[1] ?? NaN);
  check('Write all parts writes every unlocked track', /^\d+ parts/.test(st4), st4);
  info(`INFO  write all parts (5 tracks, ${Math.round(await page.evaluate(() => JSON.parse(localStorage.getItem('swarasense-studio-project') || '{}').lengthBeats ?? 0))} beats) in the worker: ${allMs} ms (budget 300 ms)`);
  await page.locator('.st-pl-ctx summary').click();
  const ctx0 = await page.locator('.st-pl-ctx summary').innerText();
  await page.selectOption('.st-pl-ctx label.st-field select', '3');
  const ctx1 = await page.locator('.st-pl-ctx summary').innerText();
  const secRows = await page.locator('.st-pl-secs tbody tr').count();
  check('the Song context shows the sections and edits the nadai', /Chatusra/.test(ctx0) && /Tisra/.test(ctx1) && secRows === 6, `${secRows} sections; ${ctx1.replace(/\s+/g, ' ')}`);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  check('undo restores the nadai', /Chatusra/.test(await page.locator('.st-pl-ctx summary').innerText()));
  await page.setInputFiles('.st-toolbar input[type=file]', 'tests/fixtures/project-1.4.0.swarastudio.json');
  await page.waitForTimeout(800);
  const open14 = await page.locator('.toast').last().innerText();
  const tracks14 = await page.locator('.st-head .st-tname').count();
  check('1.4.0 project opens with its 7 tracks', open14.startsWith('Opened') && tracks14 === 7, `${open14.split('\n')[0]}; ${tracks14} tracks`);
  await page.click('.st-tabs button:has-text("Instrument")');
  const classic = (await page.locator('.st-dock-body').innerText()).replace(/\s+/g, ' ');
  check('1.4 tracks keep their classic voice', classic.includes('classic 1.4 voice'), classic.slice(0, 80));
} };

// styles built by players and the production wizard (measures main-thread tasks, so it runs alone)
groups.wizard = { alone: true, run: async ({ page, check, clearToasts, info }) => {
  // starts from the 1.4.0 project (7 tracks)
  await page.setInputFiles('.st-toolbar input[type=file]', 'tests/fixtures/project-1.4.0.swarastudio.json');
  await page.waitForTimeout(800);
  // --- 3.0 (Phase 7b): build a project from a South Indian film style; every track is written by a player
  await clearToasts();
  await page.click('.st-tabs button:has-text("Generate")');
  await page.waitForSelector('.st-profiles');
  await page.selectOption('.st-profiles select >> nth=0', 'massHookAnthem');
  const forms7b = await page.locator('.st-profiles select >> nth=1').locator('option').count();
  await page.click('.st-profiles button:has-text("Build with players")');
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => /with the players/.test(t.textContent ?? '')), null, { timeout: 15000 });
  const tracks7b = await page.locator('.st-head .st-tname').count();
  await page.waitForTimeout(1500);
  const saved7b = await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('swarasense-studio-project') || '{}'); return { schema: p.schema, profile: p.compose?.context?.styleProfileId, players: (p.tracks ?? []).filter((t) => t.player).length, notes: (p.tracks ?? []).reduce((a, t) => a + t.regions.reduce((b, r) => b + (r.notes?.length ?? 0) + (r.hits?.length ?? 0), 0), 0), intro: p.compose?.context?.sections?.[0]?.players?.join(',') }; });
  check('Build with players makes the style\'s tracks and stores its context at schema 2', forms7b === 2 && tracks7b === 9 && saved7b.schema === 2 && saved7b.profile === 'massHookAnthem' && saved7b.players === 9 && saved7b.notes > 500 && saved7b.intro === 'drums,perc,fills,bass', `${tracks7b} tracks; ${JSON.stringify(saved7b)}`);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  check('undo returns to the previous project', await page.locator('.st-head .st-tname').count() === 7, `${await page.locator('.st-head .st-tname').count()} tracks`);

  // --- 3.0 (Phase 7c): the production wizard at its defaults reaches a mixed song in the Studio in 8 taps
  await clearToasts();
  let taps7c = 0;
  const tap7c = async (sel) => { await page.click(sel); taps7c++; };
  await tap7c('button[title="Make a song (N)"]');
  await tap7c('.wizard .mood-card >> nth=0');
  for (let i = 0; i < 4; i++) await tap7c('.wizard .intro-nav button:has-text("Next")');
  await page.evaluate(() => { window.__tasks = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__tasks.push([e.startTime, e.duration]); }).observe({ type: 'longtask' }); });
  await tap7c('.wizard .intro-nav button:has-text("Write ideas")');
  await page.waitForSelector('.idea-batch', { timeout: 30000 });
  const batchShown7c = await page.evaluate(() => performance.now());
  await page.waitForSelector('.idea-batch[aria-busy="false"]', { timeout: 30000 });
  await page.waitForTimeout(200);
  const tasks7c = await page.evaluate(() => window.__tasks);
  const longest7c = Math.round(Math.max(0, ...tasks7c.filter(([t]) => t >= batchShown7c - 5).map(([, d]) => d)));
  const buildLongest7c = Math.round(Math.max(0, ...tasks7c.filter(([t]) => t < batchShown7c - 5).map(([, d]) => d)));
  info(`  (wizard draft build: longest main-thread task ${buildLongest7c} ms)`);
  const cards7c = await page.locator('.idea-card').count();
  const tunes7c = await page.locator('.idea-card .idea-part:has-text("Tune")').count();
  const why7c = await page.locator(".idea-card .idea-why li").count();
  check('the batch view shows 12 ideas with their reasons, no main-thread task over 50 ms', cards7c === 12 && tunes7c === 12 && why7c >= 12 && longest7c <= 50, `${cards7c} cards, ${why7c} reasons, longest task ${longest7c} ms`);
  await page.locator('.idea-card >> nth=2').locator('input[name="idea-tune"]').check();
  await page.locator('.idea-card >> nth=1').locator('input[name="idea-groove"]').check();
  const useLabel = await page.locator('.idea-batch button:has-text("Use and mix")').innerText();
  check('ideas combine: tune from one card, groove from another', /tune C, groove B/.test(useLabel), useLabel);
  // back to the defaults (the best tune and groove) for the 8-tap count
  await page.locator('.idea-card >> nth=0').locator('input[name="idea-tune"]').check();
  await page.locator('.idea-card >> nth=0').locator('input[name="idea-groove"]').check();
  await tap7c('.idea-batch button:has-text("Use and mix")');
  await page.waitForSelector('.wizard button:has-text("Stop")', { timeout: 15000 });
  await page.waitForTimeout(1500);
  const saved7c = await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('swarasense-studio-project') || '{}'); const vols = (p.tracks ?? []).map((t) => t.mix.volume); return { tracks: p.tracks?.length ?? 0, players: (p.tracks ?? []).filter((t) => t.player).length, profile: p.compose?.context?.styleProfileId, pans: new Set((p.tracks ?? []).map((t) => t.mix.pan)).size, limiter: p.master?.limiter?.on, vols: vols.length }; });
  check('the wizard at its defaults reaches a mixed song in the Studio in 8 taps', taps7c === 8 && saved7c.tracks >= 5 && saved7c.players >= 5 && saved7c.profile === 'massHookAnthem' && saved7c.pans >= 3 && saved7c.limiter === true, `${taps7c} taps; ${JSON.stringify(saved7c)}`);
  await page.click('.wizard button:has-text("Stop")');
  await page.click('.wizard .intro-nav button:has-text("Done")');
  // the Studio's Generate tab: compare ideas and the theme engine on the wizard's song
  await page.click('.st-tabs button:has-text("Generate")');
  await page.click('button:has-text("Write 12 ideas")');
  await page.waitForSelector('.st-gen .idea-batch[aria-busy="false"]', { timeout: 30000 });
  check('Compare ideas in the Studio writes a batch for the project', await page.locator('.st-gen .idea-card').count() === 12);
  await page.click('.st-gen .idea-batch button:has-text("Use")');
  await page.waitForTimeout(300);
  const scenes7c = await page.locator('.st-scenes tbody tr').count();
  await page.selectOption('.st-scenes tbody tr >> nth=1 >> select >> nth=0', 'augment');
  await page.selectOption('.st-scenes tbody tr >> nth=1 >> select >> nth=1', 'heroic');
  const before7c = await page.locator('.st-head .st-tname').count();
  await page.click('button:has-text("Write the theme on the scenes")');
  await page.waitForTimeout(300);
  const after7c = await page.locator('.st-head .st-tname').count();
  check('the theme engine writes the theme on the scenes from the markers', scenes7c >= 5 && after7c === before7c + 2, `${scenes7c} scenes; ${before7c} -> ${after7c} tracks`);
} };

// auto-tune, Flex-Pitch, transients, loop recording (records in real time)
groups.audio = { alone: true, run: async ({ page, check, clearToasts, studioSaved }) => {
  // --- 2.0.0-preview.4: auto-tune and vocal sounds on an imported vocal-like clip (a tone 40 cents sharp of A4)
  await clearToasts();
  await page.click('button[title="New project"]');
  await page.setInputFiles('.st-toolbar ~ * input[accept^="audio"], input[accept^="audio/*"]', { name: 'sharp-vocal.wav', mimeType: 'audio/wav', buffer: voiceWav(440 * Math.pow(2, 40 / 1200), 1.6) });
  await page.waitForSelector('.st-head .st-tname');
  await page.click('.st-tabs button:has-text("Editor")');
  await page.waitForSelector('.st-tune');
  await page.click('.st-tune button:has-text("Tight pop")');
  await page.selectOption('.st-tune select', 'chromatic');
  await page.click('.st-tune button:has-text("Auto-tune this clip")');
  await page.waitForSelector('.st-tune button:has-text("Remove auto-tune")', { timeout: 20000 });
  const tuneText = (await page.locator('.st-tune').innerText()).replace(/\s+/g, ' ');
  const corr = Number((tuneText.match(/average correction (\d+) cents/) ?? [])[1]);
  check('auto-tune corrects a 40-cent sharp clip and keeps the original', corr >= 25 && corr <= 50, tuneText.slice(tuneText.indexOf('Sung parts'), tuneText.indexOf('Sung parts') + 80));
  if (shots) await page.locator('.st-audio-ed').screenshot({ path: 'docs/images/studio-autotune.png' });
  await page.click('.st-audio-ed button:has-text("Clear pop vocal")');
  await page.click('.st-tabs button:has-text("Mixer")');
  const vocalStrip = page.locator('.st-strip', { has: page.locator('.st-strip-name[title="sharp-vocal"]') });
  const compOn = await vocalStrip.locator('.st-check input[type=checkbox]').first().isChecked();
  check('vocal sound preset switches on the track compressor', compOn, compOn);
  await page.click('.st-quickmix button:has-text("Balanced")');
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => t.textContent?.includes('mix applied')), null, { timeout: 30000 });
  check('quick mix measures the tracks and applies a mix', true);
  await page.click('.st-tabs button:has-text("Editor")');
  await page.click('.st-tune button:has-text("Remove auto-tune")');
  check('auto-tune can be removed', await page.locator('.st-tune button:has-text("Auto-tune this clip")').count() === 1);
  // Phase 9: the clip follows the song tempo and is pitch-shifted; the baker makes the processed clip from the original
  const audio9 = async () => { await page.waitForTimeout(700); return (await studioSaved()).tracks.flatMap((t) => t.regions).find((r) => r.audio)?.audio; };
  const before9 = await audio9();
  await page.fill('input[aria-label="Clip tempo"]', '120');
  await page.check('input[aria-label="Follow tempo"]');
  await page.fill('input[aria-label="Pitch shift semitones"]', '-2');
  await page.waitForSelector('.st-timepitch [data-bake="ready"]', { timeout: 30000 });
  const a9 = await audio9();
  check('an audio clip follows the tempo and shifts pitch, baked from the kept original', a9.flex?.bpm === 120 && a9.flex?.semis === -2 && a9.src?.clipId === before9.clipId && a9.clipId !== before9.clipId && !!a9.baked,
    JSON.stringify({ flex: a9.flex, baked: a9.baked, dur: [before9.duration, a9.duration] }));
  await page.uncheck('input[aria-label="Follow tempo"]');
  await page.fill('input[aria-label="Pitch shift semitones"]', '0');
  await page.waitForSelector('.st-timepitch [data-bake="none"]', { timeout: 30000 });
  const b9 = await audio9();
  check('with nothing left to do the clip plays its original recording again', b9.clipId === before9.clipId && !b9.flex && !b9.src, JSON.stringify({ clip: b9.clipId, flex: b9.flex }));
  // Flex-Pitch: the clip is one A4 sung 40 cents sharp; "fix drift" moves its centre onto the nearest note of the song's
  // raga (whole semitones from Sa, so the label loses its cents), baked from the original
  await page.click('.st-flex button:has-text("Find notes")');
  await page.waitForSelector('.st-flex-svg .st-flex-note', { timeout: 20000 });
  const notes9 = await page.locator('.st-flex-svg .st-flex-note').count();
  const label9 = await page.locator('.st-flex-svg .st-flex-note text').first().textContent();
  await page.click('.st-flex button:has-text("Fix drift")');
  await page.waitForSelector('.st-timepitch [data-bake="ready"]', { timeout: 30000 });
  const f9 = await audio9();
  const shift9 = f9.flex?.notes?.[0]?.shift;
  const label9b = await page.locator('.st-flex-svg .st-flex-note text').first().textContent();
  check('Flex-Pitch finds the sung note and fixes its drift to the raga', notes9 === 1 && /\+4\dc/.test(label9 ?? '') && !/c$/.test(label9b ?? '') && Math.abs(shift9) > 0.3 && Math.abs(shift9) < 1 && f9.clipId !== before9.clipId,
    JSON.stringify({ notes9, label9, label9b, notes: f9.flex?.notes }));
  await page.click('.st-flex button:has-text("Reset notes")');
  await page.waitForSelector('.st-timepitch [data-bake="none"]', { timeout: 30000 });
  // transients: a loose groove (hits a little off the beat at 100 BPM = 0.6 s) is quantised to beats, then sliced
  await page.setInputFiles('.st-toolbar ~ * input[accept^="audio"], input[accept^="audio/*"]', { name: 'loose-groove.wav', mimeType: 'audio/wav', buffer: hitsWav([0.02, 0.63, 1.17, 1.83, 2.41], 3) });
  await page.waitForTimeout(500);
  await page.click('.st-tabs button:has-text("Editor")');
  await page.click('.st-trans button:has-text("Find transients")');
  await page.waitForSelector('.st-trans [data-transients]');
  const n9 = Number(await page.locator('.st-trans [data-transients]').getAttribute('data-transients'));
  await page.selectOption('select[aria-label="Quantise grid"]', 'beat');
  await page.click('.st-trans button:has-text("Quantise audio")');
  await page.waitForSelector('.st-timepitch [data-bake="ready"]', { timeout: 30000 });
  await page.waitForTimeout(700);
  const groove9 = (await studioSaved()).tracks.flatMap((t) => t.regions).filter((r) => r.audio).at(-1).audio;
  const beats9 = (groove9.flex?.warp ?? []).map((m) => m.b);
  check('transients are found and the audio is quantised to the beat with warp markers', n9 === 5 && beats9.length === 5 && beats9.every((b) => Math.abs(b - Math.round(b)) < 1e-6), JSON.stringify({ n9, warp: groove9.flex?.warp, bpm: groove9.flex?.bpm }));
  const tracksBefore9 = (await studioSaved()).tracks.length;
  await page.click('.st-trans button:has-text("Slice to sampler track")');
  await page.waitForFunction((n) => JSON.parse(localStorage.getItem('swarasense-studio-project') || '{}').tracks?.length === n + 1, tracksBefore9, { timeout: 20000 });
  const sl9 = (await studioSaved()).tracks.at(-1);
  check('slicing makes a sampler track with one pad per slice and a region that plays them', sl9.patch?.engine === 'sampler' && sl9.patch.zones.length >= 5 && sl9.regions[0].notes.length >= 5, JSON.stringify({ zones: sl9.patch?.zones?.length, notes: sl9.regions[0]?.notes?.length }));
  // loop recording into takes from the (fake) microphone, then swipe comping
  await page.fill('label.st-field:has-text("BPM") input', '240');
  const strip = await page.locator('.st-loopstrip').boundingBox();
  await page.mouse.move(strip.x + 2, strip.y + strip.height / 2);
  await page.mouse.down();
  await page.mouse.move(strip.x + 110, strip.y + strip.height / 2, { steps: 5 });
  await page.mouse.up();
  // the button shows the live state (the autosave behind studioSaved() can lag while clips bake)
  if (await page.locator('button[title^="Loop (L)"]').getAttribute('aria-pressed') !== 'true') await page.click('button[title^="Loop (L)"]');
  await page.selectOption('select[aria-label="Record mode"]', 'takes');
  await page.locator('button[title^="Arm for recording"]').last().click();
  await page.waitForTimeout(700);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('swarasense-studio-project') || '{}').loop?.on, null, { timeout: 5000 }).catch(() => {});
  const lp9 = (await studioSaved()).loop;
  const pass9 = ((lp9.end - lp9.start) * 60) / 240;
  await page.click('button[title^="Go to start"]');
  await page.click('button.st-rec');
  await page.waitForTimeout(Math.round((pass9 * 2.7 + 1.5) * 1000));
  await page.click('button.st-rec');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('swarasense-studio-project') || '{}').tracks?.some((t) => t.regions.some((r) => r.takes?.length >= 2)), null, { timeout: 20000 }).catch(() => {});
  const takeRegion9 = (await studioSaved()).tracks.flatMap((t) => t.regions).find((r) => r.takes?.length >= 2);
  const offs9 = takeRegion9?.takes.map((t) => t.offset) ?? [];
  const gaps9 = offs9.slice(1).map((o, i) => o - offs9[i]);
  // the first pass can start up to 50 ms before the recorder did (planTakes clamps it to the recording start)
  check('loop recording keeps each pass as a take of one recording', offs9.length >= 3 && takeRegion9.takes.every((t) => t.clipId === takeRegion9.takes[0].clipId)
    && gaps9.every((g, i) => Math.abs(g - pass9) < (i === 0 ? 0.05 : 0.01)),
    JSON.stringify({ loop: lp9, pass9, offs9, name: takeRegion9?.name }));
  if (takeRegion9) {
    await page.click('.st-tabs button:has-text("Editor")');
    await page.waitForSelector('.st-takes-ed .st-take');
    const lane = await page.locator('.st-takes-ed .st-take[data-take="0"]').boundingBox();
    await page.mouse.move(lane.x + 4, lane.y + lane.height / 2);
    await page.mouse.down();
    await page.mouse.move(lane.x + lane.width / 2, lane.y + lane.height / 2, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction((id) => JSON.parse(localStorage.getItem('swarasense-studio-project') || '{}').tracks?.some((t) => t.regions.some((r) => r.id === id && r.comp?.length)), takeRegion9.id, { timeout: 20000 }).catch(() => {});
    const comped9 = (await studioSaved()).tracks.flatMap((t) => t.regions).find((r) => r.id === takeRegion9.id);
    const first9 = comped9.comp?.find((c) => c.take === 0);
    check('swiping across a take comps it in, baked into the region clip', !!first9 && first9.to - first9.from > 0.4 * (comped9.comp.at(-1).to) && comped9.comp.some((c) => c.take === offs9.length - 1) && comped9.audio.clipId !== takeRegion9.takes[0].clipId,
      JSON.stringify({ comp: comped9.comp, clip: comped9.audio.clipId }));
  }
} };

// buses, inserts, automation, vocal chain
groups.mix = { alone: false, run: async ({ page, check, clearToasts, studioSaved }) => {
  // --- 3.0 (Phase 10): buses, inserts, routing loops, automation of any parameter, track stacks, automation writing
  await clearToasts();
  await page.setInputFiles('.st-toolbar input[type=file]', 'tests/fixtures/project-3.0-mix.swarastudio.json');
  await page.waitForTimeout(900);
  const open10 = await page.locator('.toast').last().innerText();
  check('a 3.0 project with buses, inserts and automation opens', open10.startsWith('Opened') && await page.locator('.st-head .st-tname').count() === 5, open10.split('\n')[0]);
  await page.click('.st-tabs button:has-text("Mixer")');
  const busStrips = await page.locator('.st-busstrip').count();
  const insRows = await page.locator('.st-ins-row').count();
  check('the mixer shows the aux, stack and VCA strips and every insert', busStrips === 3 && insRows === 5, `${busStrips} bus strips, ${insRows} inserts`);
  await page.click('.st-mixbar button:has-text("Aux bus")');
  check('+ Aux bus adds a bus strip', await page.locator('.st-busstrip').count() === 4);
  const padStrip = page.locator('.st-strip[data-strip="trk_mxnf8fjmfo"]');
  await padStrip.locator('select[aria-label="Add insert effect"]').selectOption('deess');
  await page.waitForSelector('.st-ined');
  await page.locator('.st-ined .st-dial').first().focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(900);
  const pad10 = (await studioSaved()).tracks.find((t) => t.id === 'trk_mxnf8fjmfo');
  check('an insert is added, opened in the effect editor and its dial changes the setting', pad10.inserts?.[0]?.type === 'deess' && Object.keys(pad10.inserts[0].params).length > 0, JSON.stringify(pad10.inserts));
  await padStrip.locator('select[aria-label="Add send"]').selectOption('bus_fx_plate');
  await page.waitForTimeout(900);
  check('a send to an aux bus is added', (await studioSaved()).tracks.find((t) => t.id === 'trk_mxnf8fjmfo').sends?.some((s) => s.bus === 'bus_fx_plate'));
  // routing loop: the plate goes into the drum stack; then the drum stack into the plate is refused with a message
  await page.locator('.st-busstrip[data-bus="bus_fx_plate"] select[aria-label="Output"]').selectOption('bus_fx_drums');
  await clearToasts();
  await page.locator('.st-busstrip[data-bus="bus_fx_drums"] select[aria-label="Output"]').selectOption('bus_fx_plate');
  await page.waitForTimeout(400);
  const loopMsg = await page.locator('.toast').last().innerText().catch(() => '');
  const drums10 = (await studioSaved()).buses.find((b) => b.id === 'bus_fx_drums');
  check('a routing loop is refused with a message', /Routing loop/.test(loopMsg) && drums10.output === 'master', `${loopMsg.split('\n')[0]}; drums → ${drums10.output}`);
  await clearToasts();
  // automation write (Latch): moving a dial while playing writes points at the playhead
  await page.selectOption('select[aria-label="Automation write mode"]', 'latch');
  await page.click('button[title^="Go to start"]');
  await page.click('button.st-play');
  await page.waitForTimeout(900);
  const lowDial = page.locator('.st-strip[data-strip="trk_mxnf8fjmmvq"] .st-sec:has-text("EQ") .st-dial').first();
  await lowDial.focus();
  for (let i = 0; i < 6; i++) { await page.keyboard.press('ArrowUp'); await page.waitForTimeout(120); }
  await page.waitForTimeout(300);
  await page.click('button.st-play');
  await page.waitForTimeout(900);
  const bass10 = (await studioSaved()).tracks.find((t) => t.id === 'trk_mxnf8fjmmvq');
  const lane10 = bass10.automation['eq.low'] ?? [];
  check('Latch writes automation from a mixer dial while playing, and the setting stays put', lane10.length >= 3 && bass10.mix.eq.low === 0 && lane10.at(-1).v > 1, JSON.stringify(lane10.slice(0, 8)));
  await page.selectOption('select[aria-label="Automation write mode"]', 'read');
  // the arrange view: draw an EQ lane freehand, Shift-drag a ramp, fold the drum stack
  if (!(await page.locator('.st-chipbtn:has-text("Automation")').getAttribute('aria-pressed') === 'true')) await page.click('.st-chipbtn:has-text("Automation")');
  const padAuto = page.locator('.st-track').nth(2); // Pad / chords
  await padAuto.locator('select[aria-label="Automation parameter"]').selectOption('eq.high');
  await page.click('.st-chipbtn:has-text("Draw")');
  // bring a lane into view vertically, scrolled to the song start (lanes are wider than the view)
  const laneBox = async (loc) => {
    await loc.evaluate((el) => { el.scrollIntoView({ block: 'center' }); for (let q = el.parentElement; q; q = q.parentElement) if (q.scrollWidth > q.clientWidth) q.scrollLeft = 0; });
    await page.waitForTimeout(100);
    return loc.boundingBox();
  };
  const lane = await laneBox(padAuto.locator('.st-autolane'));
  await page.mouse.move(lane.x + 20, lane.y + lane.height * 0.8);
  await page.mouse.down();
  for (let k = 1; k <= 12; k++) await page.mouse.move(lane.x + 20 + k * 15, lane.y + lane.height * (0.8 - 0.05 * k));
  await page.mouse.up();
  await page.click('.st-chipbtn:has-text("Draw")');
  await page.waitForTimeout(900);
  const drawn = (await studioSaved()).tracks.find((t) => t.id === 'trk_mxnf8fjmfo').automation['eq.high'] ?? [];
  check('the Draw tool writes an EQ automation lane freehand', drawn.length >= 4 && drawn.at(-1).v > drawn[0].v, `${drawn.length} points`);
  const bassAuto = page.locator('.st-track').nth(3); // Bass
  await bassAuto.locator('select[aria-label="Automation parameter"]').selectOption('pan');
  const lane2 = await laneBox(bassAuto.locator('.st-autolane'));
  await page.keyboard.down('Shift');
  await page.mouse.move(lane2.x + 30, lane2.y + 6);
  await page.mouse.down();
  await page.mouse.move(lane2.x + 230, lane2.y + lane2.height - 6, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await page.waitForTimeout(900);
  const ramp10 = (await studioSaved()).tracks.find((t) => t.id === 'trk_mxnf8fjmmvq').automation.pan;
  check('Shift-drag draws a straight automation ramp', ramp10.length === 2 && ramp10[0].v > 0.8 && ramp10[1].v < -0.8, JSON.stringify(ramp10));
  await page.click('.st-stackchip');
  await page.waitForSelector('.st-stackrow');
  check('a track stack folds into one row', await page.locator('.st-stackrow').count() === 1 && await page.locator('.st-head .st-tname').count() === 4);
  await page.click('.st-stackrow button[aria-expanded="false"]');
  check('and opens again', await page.locator('.st-stackrow').count() === 0);
  // vocal tools: the full vocal chain and a harmony track in the raga, from an imported voice
  await page.setInputFiles('.st-toolbar ~ * input[accept^="audio"], input[accept^="audio/*"]', { name: 'lead-vocal.wav', mimeType: 'audio/wav', buffer: voiceWav(440, 1.6) });
  await page.waitForTimeout(800);
  await page.click('.st-tabs button:has-text("Editor")');
  await page.waitForSelector('.st-vocaltools');
  await page.click('.st-vocaltools button:has-text("Full vocal chain")');
  await page.waitForTimeout(900);
  const vc10 = await studioSaved();
  const voice10 = vc10.tracks.find((t) => t.name === 'lead-vocal');
  check('the full vocal chain adds EQ, de-esser and compressor inserts and plate and throw buses', voice10?.inserts?.map((x) => x.type).join() === 'eq8,deess,comp' && vc10.buses.some((b) => b.id === 'bus_vc_plate') && vc10.buses.some((b) => b.id === 'bus_vc_throw'),
    JSON.stringify({ ins: voice10?.inserts?.map((x) => x.type), buses: vc10.buses.map((b) => b.id) }));
  const nTracks10 = vc10.tracks.length;
  await page.selectOption('select[aria-label="Harmony interval"]', '2');
  await page.click('.st-vocaltools button:has-text("Add harmony track")');
  await page.waitForFunction((n) => JSON.parse(localStorage.getItem('swarasense-studio-project') || '{}').tracks?.length === n + 1, nTracks10, { timeout: 30000 }).catch(() => {});
  const h10 = await studioSaved();
  const hi = h10.tracks.findIndex((t) => t.id === voice10?.id) + 1;
  const harm = h10.tracks[hi];
  const shifts10 = harm?.regions?.[0]?.audio?.flex?.notes?.map((x) => x.shift) ?? [];
  check('a harmony track is added under the voice, each note moved two raga notes up', h10.tracks.length === nTracks10 + 1 && /third above/.test(harm?.name ?? '') && shifts10.length >= 1 && shifts10.every((x) => x >= 2.5 && x <= 5.3),
    JSON.stringify({ name: harm?.name, shifts10 }));
} };

// freeze, mastering, exports
groups.master = { alone: false, run: async ({ page, check, clearToasts, studioSaved }) => {
  // --- 3.0 (Phase 11): freeze, mastering assistant, export formats, cancel, report, MusicXML
  await clearToasts();
  await page.setInputFiles('.st-toolbar input[type=file]', shortSong('tests/fixtures/project-3.0-mix.swarastudio.json', 32));
  await page.waitForTimeout(900);
  await page.click('.st-tabs button:has-text("Mixer")').catch(() => {});
  const freezeBtn = page.locator('.st-head button[aria-label="Freeze track"]').first();
  await freezeBtn.click();
  await page.waitForFunction(() => document.querySelector('.st-head button[aria-label="Freeze track"]')?.getAttribute('aria-pressed') === 'true', null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(900);
  const fz11 = (await studioSaved()).tracks[0].freeze;
  check('Freeze renders a track to a file and marks it frozen', await freezeBtn.getAttribute('aria-pressed') === 'true' && !!fz11?.clipId && fz11.dur > 0, JSON.stringify(fz11));
  await freezeBtn.click();
  await page.waitForTimeout(900);
  check('Clicking a frozen track unfreezes it', await freezeBtn.getAttribute('aria-pressed') === 'false' && !(await studioSaved()).tracks[0].freeze);
  await page.click('.st-tabs button:has-text("Master & export")');
  await page.selectOption('select[aria-label="Mastering character"]', 'punchy');
  await page.click('.st-assistant button:has-text("Analyse and master")');
  await page.waitForSelector('table[aria-label="Mastering analysis"]', { timeout: 180000 }).catch(() => {});
  await page.waitForTimeout(900);
  const as11 = (await studioSaved()).master.assistant;
  const outL = as11?.analysis?.outLufs;
  check('The mastering assistant analyses the mix and proposes settings', as11?.on === true && as11.character === 'punchy' && Math.abs(outL + 14) <= 0.5 && as11.analysis.outTruePeak <= -1 && [as11.eq.low, as11.eq.mid, as11.eq.high].every((x) => Math.abs(x) <= 6),
    JSON.stringify({ eq: as11?.eq, out: [outL, as11?.analysis?.outTruePeak], glue: as11?.glue }));
  await page.click('.st-ab button:has-text("A: original")');
  const aOn = await page.locator('.st-ab button:has-text("A: original")').getAttribute('aria-pressed');
  await page.click('.st-ab button:has-text("B: mastered")');
  await page.click('.st-assistant button:has-text("Mono check")');
  const monoOn = await page.locator('.st-assistant button:has-text("Mono check")').getAttribute('aria-pressed');
  await page.click('.st-assistant button:has-text("Mono check")');
  check('A/B and mono check switch', aOn === 'true' && monoOn === 'true');
  await page.locator('input[aria-label="Mastering EQ low"]').fill('2');
  await page.waitForTimeout(900);
  check('Mastering EQ can be adjusted by hand', (await studioSaved()).master.assistant.eq.low === 2);
  await page.selectOption('select[aria-label="Export format"]', 'mp3-192');
  const [mp3dl] = await Promise.all([page.waitForEvent('download', { timeout: 240000 }), page.click('button:has-text("Export mix (MP3)")')]);
  const mp3b = readFileSync(await mp3dl.path());
  const sync = mp3b.findIndex((b, i) => b === 0xff && (mp3b[i + 1] & 0xe0) === 0xe0);
  check('Export mix as MP3', mp3dl.suggestedFilename().endsWith('.mp3') && sync >= 0 && mp3b.length > 100000, `${mp3dl.suggestedFilename()} ${mp3b.length} bytes`);
  await page.waitForSelector('[aria-label="Export report"]');
  const rep11 = await page.locator('[aria-label="Export report"]').innerText();
  check('The export report shows loudness and peak before and after', /Exported \(mastered\)/.test(rep11) && /-1[34]\.\d LUFS|−1[34]\.\d LUFS/.test(rep11.replace(/\u2212/g, '-')), rep11.split('\n').slice(0, 4).join(' | '));
  await page.selectOption('select[aria-label="Export format"]', 'wav');
  await page.selectOption('select[aria-label="WAV bit depth"]', '32');
  await page.selectOption('select[aria-label="Sample rate"]', '96000');
  await clearToasts();
  let gotFile = false;
  const onDl = () => { gotFile = true; };
  page.on('download', onDl);
  await page.click('button:has-text("Export mix (WAV)")');
  await page.waitForSelector('button[aria-label="Cancel export"]');
  await page.waitForTimeout(300);
  await page.click('button[aria-label="Cancel export"]');
  await page.waitForTimeout(3000);
  page.off('download', onDl);
  const cancelToast = await page.locator('.toast').last().innerText().catch(() => '');
  check('Cancelling an export saves nothing', !gotFile && /cancelled/i.test(cancelToast) && await page.locator('button[aria-label="Cancel export"]').count() === 0, cancelToast);
  await page.selectOption('select[aria-label="Sample rate"]', '44100');
  const [xmldl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Export score (MusicXML)")')]);
  const xml = readFileSync(await xmldl.path(), 'utf8');
  check('Export score as MusicXML', xmldl.suggestedFilename().endsWith('.musicxml') && xml.includes('<score-partwise version="4.0">') && (xml.match(/<score-part /g) ?? []).length >= 3, `${xmldl.suggestedFilename()} ${xml.length} chars`);
  await clearToasts();
} };

// Create, Ragas and Tamil 2020s
groups.pages = { alone: false, run: async ({ page, check, clearToasts }) => {
  // --- Create: Cinema 2026 sounds, brief, melody feel, ideas mix, restyle, lyrics
  await clearToasts();
  await page.click('.nav-item:has-text("Create")');
  await page.click('button:has-text("Cinema 2026")');
  const cineCards = await page.locator('.styles-row .style-card').count();
  check('Cinema 2026 group has 6 sounds', cineCards === 6, cineCards);
  check('the 2026 brief opens for the Cinema 2026 group', await page.locator('details.cinema-brief[open] .brief-point').count() >= 14);
  await page.locator('.cinema-brief .brief-recipes .chip').first().click();
  await page.waitForSelector('.hero h2');
  const feel = await page.locator('label:has-text("Melody feel") + select, .field:has-text("Melody feel") select').first().inputValue();
  check('a recipe makes a song with the style\'s own melody feel', feel === '', feel);
  if (shots) await page.locator('.cinema-brief').screenshot({ path: 'docs/images/create-cinema-brief.png' });
  await page.click('summary:has-text("Compare 3 ideas")');
  await page.waitForSelector('.ideas-row');
  const rows = await page.locator('.ideas-row:not(.head)').count();
  await page.locator('.ideas-row:not(.head)').first().locator('input[type=radio]').nth(1).check();
  await page.click('button:has-text("Use this mix")');
  await page.waitForTimeout(400);
  const title = await page.locator('.hero h2').innerText();
  check('ideas: a song can take its first part from idea B', rows >= 3 && /\(mix A\+B|\(mix B\+A/.test(title), `${rows} parts; ${title}`);
  await page.selectOption('select[aria-label="Remix this tune in another style"]', 'c26Sad');
  await page.waitForTimeout(400);
  check('restyle switches the sound and keeps the mix', await page.locator('.style-card[aria-pressed="true"]:has-text("Sad song")').count() === 1 && (await page.locator('.hero h2').innerText()).includes('(mix'));
  await page.click('summary:has-text("Lyrics for this tune")');
  await page.click('.lyric-helper button:has-text("Write lyrics for my structure")');
  const lyricLines = await page.locator('.lyric-suggest .ls-line').count();
  check('lyric helper writes lines for the Create song', lyricLines >= 8, lyricLines);

  // --- Ragas: beginner guide
  await page.click('.nav-item:has-text("Ragas")');
  await page.waitForSelector('.raga-guide');
  await page.click('.feel-tile:has-text("Sad")');
  const cards = await page.locator('.guide-card').count();
  const meters = await page.locator('.guide-card').first().locator('.meter').count();
  check('feeling finder shows ragas with colour meters', cards >= 3 && meters === 4, `${cards} ragas, ${meters} meters`);
  await page.click('.raga-guide button:has-text("Play the same tune in")');
  await page.waitForTimeout(600);
  check('same-tune comparison plays', await page.locator('.raga-guide button:has-text("Stop")').count() === 1);
  if (shots) await page.locator('.raga-guide').screenshot({ path: 'docs/images/ragas-guide.png' });
  await page.click('.raga-guide button:has-text("Stop")');

  // --- Tamil 2020s: lyric helper fills the lyrics box without overwriting
  await page.click('.nav-item:has-text("Tamil 2020s")');
  await page.waitForSelector('.lyric-helper');
  await page.fill('textarea.lyrics', '[Hook]\nmy own line');
  await page.click('.lyric-helper button:has-text("Write lyrics for my structure")');
  await page.click('.lyric-helper button:has-text("Add below my lyrics")');
  const lyr = await page.locator('textarea.lyrics').inputValue();
  check('lyric suggestions are added below the user\'s own lines', lyr.startsWith('[Hook]\nmy own line') && lyr.split('\n').length > 8, lyr.split('\n').length);
  if (shots) await page.locator('.lyric-helper').screenshot({ path: 'docs/images/tamil-lyric-helper.png' });

  // --- a narrow phone: every section in the bar at the bottom
  await page.setViewportSize({ width: 360, height: 740 });
  const bar = await page.locator('.bottomnav button').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(), s = e.querySelector('span').getBoundingClientRect(); return { name: e.textContent, ok: r.left >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight && s.width <= r.width }; }));
  await page.click('.bottomnav button:has-text("Practice")');
  const there = await page.locator('.bottomnav button[aria-current="page"]').innerText();
  check('every section is within reach on a phone', bar.length === 8 && bar.every((b) => b.ok) && there.trim() === 'Practice', JSON.stringify(bar));
  await page.setViewportSize({ width: 1360, height: 1000 });
} };

// 3.0 (Phase 13): assistant, arrangement check, lyrics on a tune, my style
groups.compose2 = { alone: false, run: async ({ page, check, clearToasts, studioSaved }) => {
  await page.click('.st-tabs button:has-text("Generate")');
  await page.waitForSelector('.st-profiles');
  await page.selectOption('.st-profiles select >> nth=0', 'folkOrchestral80s');
  await page.click('.st-profiles button:has-text("Build with players")');
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => /with the players/.test(t.textContent ?? '')), null, { timeout: 15000 });
  await clearToasts();
  const wait = () => page.waitForTimeout(900);
  const notesOf = (p, id) => p.tracks.find((t) => t.id === id)?.regions.reduce((a, r) => a + (r.notes?.length ?? 0) + (r.hits?.length ?? 0), 0) ?? 0;
  await wait();
  const p0 = await studioSaved();

  // --- the assistant: plan, preview, do, undo
  await page.click('.st-tabs button:has-text("Assistant")');
  const ask = page.locator('textarea[aria-label="Assistant request"]');
  await ask.fill('make the charanam sadder');
  const plan = await page.locator('ul[aria-label="What will happen"] li').allInnerTexts();
  check('the assistant says what it understood before it changes anything', plan.length === 1 && /Make Charanam 1, Charanam 2 sadder/.test(plan[0]), plan.join(' | '));
  await page.click('button:has-text("Preview changes")');
  const diff = await page.locator('ul[aria-label="What would change"] li').allInnerTexts();
  await wait();
  check('Preview changes lists the differences and leaves the song alone', diff.length >= 3 && diff.some((d) => /Tempo/.test(d)) && JSON.stringify((await studioSaved()).tracks) === JSON.stringify(p0.tracks), diff.slice(0, 3).join(' | '));
  await page.click('.st-assist button:has-text("Do it")');
  await wait();
  const p1 = await studioSaved();
  const energy = (p) => p.compose.context.sections.find((x) => x.name === 'Charanam 1').energy;
  check('Do it applies the request as one edit', energy(p1) < energy(p0) && p1.schema === 2 && /last edit: Assistant/.test(await page.locator('.st-name').innerText()), `energy ${energy(p0)} -> ${energy(p1)}`);
  await page.click('button:has-text("Undo this")');
  await wait();
  check('Undo this takes it back', JSON.stringify((await studioSaved()).tracks) === JSON.stringify(p0.tracks));
  await ask.fill('pallavi la violin serthu');
  await page.keyboard.press('Enter');
  await wait();
  const p2 = await studioSaved();
  check('a request in Tamil words adds a violin to the pallavi', p2.tracks.length === p0.tracks.length + 1 && p2.tracks.at(-1).patch?.id === 'ind.violin' && notesOf(p2, p2.tracks.at(-1).id) > 4, `${p2.tracks.at(-1).name}, ${notesOf(p2, p2.tracks.at(-1).id)} notes`);
  await ask.fill('make the kazoo purple');
  const off = await page.locator('.st-assist button:has-text("Do it")').isDisabled();
  check('a request it cannot read is refused in plain words', off && /did not understand/.test(await page.locator('ul[aria-label="What will happen"]').innerText()));
  await ask.fill('make the charanam sadder and add a flute answer after every hook line');
  await page.click('button:has-text("Preview changes")');

  // --- the arrangement check
  await page.click('button:has-text("Check the arrangement")');
  await page.waitForSelector('ul[aria-label="Suggestions"] li');
  const sug = await page.locator('ul[aria-label="Suggestions"] li').allInnerTexts();
  await clearToasts();
  const rule = await page.locator('ul[aria-label="Suggestions"] li').first().getAttribute('data-rule');
  await page.locator('ul[aria-label="Suggestions"] li').first().locator('button:has-text("Fix")').click();
  await wait();
  const fixToast = await page.locator('.toast').last().innerText();
  const sc = /: (\d+) to (\d+)/.exec(fixToast);
  check('the arrangement check finds something and its fix raises the score', sug.length >= 1 && !!sc && Number(sc[2]) > Number(sc[1]), `${rule}: ${sug[0].split('\n')[0]} -> ${fixToast.split('\n')[0]}`);

  // --- lyrics on the tune
  await page.click('.st-tabs button:has-text("Generate")');
  await page.locator('.st-head').first().dispatchEvent('pointerdown');
  const lyr = page.locator('textarea[aria-label="Lyrics to fit"]');
  await lyr.fill('[Pallavi]\nகாலை நேரம் பூக்கள் பாடும்\nMegam pole naanum poven');
  await page.waitForSelector('.st-lyrow');
  const rows = await page.locator('.st-lyrow').count();
  const longs = await page.locator('.st-lyrow').first().locator('.st-syl.long').count();
  const latin = (await page.locator('.st-lyrow').nth(1).locator('.st-syl.long').allInnerTexts()).join(' ');
  check('each lyric line shows its syllables with the long vowels marked', rows === 2 && longs === 4 && latin === 'Me po le naa po ven', `${rows} lines; ${longs} long; ${latin}`);
  await page.locator('.st-lyrow').first().locator('.st-syl').nth(1).click();
  check('clicking a syllable corrects its length', await page.locator('.st-lyrow').first().locator('.st-syl.long').count() === 5);
  await page.locator('.st-lyrow').first().locator('.st-syl').nth(1).click();
  await page.click('button:has-text("Fit all lines")');
  await wait();
  const p3 = await studioSaved();
  const sung = p3.tracks[0].regions.flatMap((r) => (r.notes ?? []).filter((n) => n.ly).map((n) => ({ ...n, r: r.id })));
  const held = sung.filter((n) => /^(கா|நே|பூக்|பா)-?$/.test(n.ly));
  check('Fit all lines writes the words into the tune, long vowels on a beat or more', sung.filter((n) => n.ly !== '_').length === 16 && held.length === 4 && held.every((n) => n.d >= 0.95), `${sung.length} notes sung; ${held.map((n) => `${n.ly}${n.d}`).join(' ')}`);
  await page.locator('.st-lyrow .st-linkbtn').first().click();
  await page.click('.st-tabs button:has-text("Editor")');
  await page.waitForSelector('.st-pr .st-ly');
  check('the piano roll shows the words under the notes', await page.locator('.st-pr .st-ly').count() >= 16);

  // --- my style: learn a song, then let it shape a part and the chord suggestions
  await clearToasts();
  await page.click('.st-tabs button:has-text("Generate")');
  await page.click('button:has-text("Learn from this project")');
  await page.waitForSelector('ul[aria-label="Songs learned"] li');
  const song = await page.locator('ul[aria-label="Songs learned"] li').innerText();
  await page.locator('input[aria-label="My chord moves"]').fill('70');
  await page.click('.st-tabs button:has-text("Player")');
  await page.waitForSelector('.st-player');
  await page.locator('input[aria-label="My style"]').fill('80');
  await wait();
  const before = await studioSaved();
  await page.click('button:has-text("Write part")');
  await page.waitForFunction(() => document.querySelector('.st-player')?.getAttribute('aria-busy') === 'false' && /ms/.test(document.querySelector('.st-pl-status')?.textContent ?? ''));
  await wait();
  const after = await studioSaved();
  check('my style is learned from a song and shapes the part', /notes/.test(song) && after.tracks[0].player.personal === 0.8 && JSON.stringify(after.tracks[0].regions) !== JSON.stringify(before.tracks[0].regions), song.replace(/\n/g, ' '));
  await page.click('button[title="Suggest chord progressions"]');
  await page.waitForSelector('.st-chordsuggest[aria-busy="false"]');
  check('chord suggestions say they use the user\'s chord moves', /your own chord moves/.test(await page.locator('.st-chordsuggest').innerText()));
  await page.reload();
  await page.waitForTimeout(800);
  if (!await page.locator('.studio').count()) await page.click('.nav-item:has-text("Studio")');
  await page.waitForSelector('.studio');
  await page.click('.st-tabs button:has-text("Generate")');
  await page.waitForSelector('ul[aria-label="Songs learned"] li');
  check('the learned songs are still there after a reload', await page.locator('ul[aria-label="Songs learned"] li').count() === 1);
  await page.click('button:has-text("Forget everything")');
  await page.waitForTimeout(300);
  check('and can be forgotten', await page.locator('ul[aria-label="Songs learned"] li').count() === 0);
} };

// ----------------------------------------------------------------- tuning and world packs (3.0 Phase 15)
// 3.0 (Phase 16): the guide vocal: added, kept in step with the tune and its words, changed, updated, saved as a stem
groups.guide = { alone: false, run: async ({ page, check, clearToasts, studioSaved }) => {
  const wait = () => page.waitForTimeout(900);
  await page.setInputFiles('.st-toolbar input[type=file]', shortSong('tests/fixtures/project-3.0-mix.swarastudio.json', 32));
  await wait();
  await page.click('.st-tabs button:has-text("Generate")');
  const box = page.locator('.st-guide');
  await box.scrollIntoViewIfNeeded();
  const status = () => box.locator('[role=status]').innerText();
  const tune = (await studioSaved()).tracks[0];
  await page.fill('textarea[aria-label="Lyrics to fit"]', 'காலை நேரம் பூக்கள் பாடும்');
  await page.waitForSelector('.st-lyrow');
  await page.click('button:has-text("Fit all lines")');
  await clearToasts();
  await box.locator('button:has-text("Add guide vocal")').click();
  await wait();
  const p1 = await studioSaved();
  const g1 = p1.tracks[1], t1 = p1.tracks[0];
  const words = (t) => t.regions.flatMap((r) => (r.notes ?? []).map((n) => n.ly).filter(Boolean)).join(' ');
  const pitches = (t) => t.regions.flatMap((r) => (r.notes ?? []).map((n) => n.p));
  check('Add guide vocal makes a track that sings the tune with its words', g1.guideOf === tune.id && /^vox\.guide\./.test(g1.patch?.id) && words(g1).length > 10 && words(g1) === words(t1) && (pitches(g1)[0] - pitches(t1)[0]) % 12 === 0, `${g1.name}, ${g1.patch?.name}: ${words(g1).slice(0, 40)}`);
  check('the toast and the panel say what it does', /Guide vocal added/.test(await page.locator('.toasts').innerText()) && /follows it when it changes/.test(await status()) && /a guide, not a singer/.test(await box.innerText()), await status());
  check('the project still opens in older builds (no newer schema)', p1.schema === 2, p1.schema);
  await clearToasts();

  // the words change on the tune: the guide has them in the same undo step
  await page.fill('textarea[aria-label="Lyrics to fit"]', 'மேகம் போலே நானும் போவேன்');
  await page.click('button:has-text("Fit all lines")');
  await wait();
  const p2 = await studioSaved();
  check('new words on the tune reach the guide', words(p2.tracks[1]) === words(p2.tracks[0]) && words(p2.tracks[1]) !== words(g1), words(p2.tracks[1]).slice(0, 40));
  await page.keyboard.press('Control+z');
  await wait();
  const p3 = await studioSaved();
  check('one undo takes both back', words(p3.tracks[0]) === words(t1) && words(p3.tracks[1]) === words(g1));

  await page.selectOption('select[aria-label="Guide sings"]', 'swaras');
  const other = g1.patch.id === 'vox.guide.low' ? 'high' : 'low';
  await page.selectOption('select[aria-label="Guide voice"]', other);
  await wait();
  const g4 = (await studioSaved()).tracks[1];
  const range = [Math.min(...pitches(g4)), Math.max(...pitches(g4))];
  check('the other voice sings where it is comfortable, and still the swaras', g4.patch.id === `vox.guide.${other}` && g4.patch.params.words === 'swaras' && (other === 'low' ? range[1] <= 70 : range[0] >= 53), `${g4.patch.name}, ${range.join('-')}`);

  // changed by hand it no longer follows, until it is updated
  await box.locator('button:has-text("Show the track")').click();
  await page.click('.st-tabs button:has-text("Editor")');
  await page.waitForSelector('.st-pr .st-note');
  const before = await page.locator('.st-pr .st-note').count();
  await page.locator('.st-pr .st-note').first().click();
  await page.locator('.st-pr').press('Delete');
  await wait();
  const cut = await page.locator('.st-pr .st-note').count();
  await page.click('.st-tabs button:has-text("Generate")');
  const says = await status();
  check('a guide changed by hand says that it differs from the tune', cut === before - 1 && /have different notes/.test(says), says);
  await box.locator('button:has-text("Update guide vocal")').click();
  await wait();
  const g5 = (await studioSaved()).tracks[1];
  check('Update guide vocal brings it back to the tune', /follows it/.test(await status()) && pitches(g5).length === pitches(g1).length && g5.id === g1.id && await box.locator('button:has-text("Update guide vocal")').isDisabled());

  // the stem for the singer
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), box.locator('button:has-text("Save as WAV")').click()]);
  const wavFile = readFileSync(await dl.path());
  let peak = 0;
  for (let i = 44; i + 2 < wavFile.length; i += 3) peak = Math.max(peak, Math.abs(wavFile.readIntLE(i, 3)) / 8388608);
  check('the guide vocal is saved alone as a WAV', /-guide-vocal\.wav$/.test(dl.suggestedFilename()) && wavFile.toString('latin1', 0, 4) === 'RIFF' && peak > 0.02 && peak < 1, `${dl.suggestedFilename()}, ${(wavFile.length / 1e6).toFixed(1)} MB, peak ${peak.toFixed(2)}`);

  // the assistant knows it
  await page.click('.st-tabs button:has-text("Assistant")');
  const ask = page.locator('textarea[aria-label="Assistant request"]');
  const plan = () => page.locator('ul[aria-label="What will happen"]').innerText();
  await ask.fill('sing the words in a female voice');
  const sing = await plan();
  await ask.fill('mute the guide vocal');
  const mute = await plan();
  await page.click('.st-assist button:has-text("Do it")');
  await wait();
  check('the assistant sings, and treats the guide as a track', /Let the guide vocal sing the words/.test(sing) && /Mute Guide vocal/.test(mute) && (await studioSaved()).tracks[1].mix.mute === true, `${sing} | ${mute}`);
} };

// 3.0 (Phase 17): the arranger track: sections dragged, copied, split, renamed, joined, deleted
groups.arranger = { alone: false, run: async ({ page, check, clearToasts, studioSaved }) => {
  const wait = () => page.waitForTimeout(850);
  await page.click('.st-tabs button:has-text("Generate")');
  await page.selectOption('.st-profiles select >> nth=0', 'folkOrchestral80s');
  await page.click('.st-profiles button:has-text("Build with players")');
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => /with the players/.test(t.textContent ?? '')), null, { timeout: 15000 });
  await clearToasts();
  await page.evaluate(() => localStorage.setItem('swarasense-studio-split', '0.6'));
  for (let i = 0; i < 6; i++) await page.click('button[title^="Zoom out"]');
  await wait();
  const blocks = () => page.locator('.st-arr').allInnerTexts();
  const notes = (p) => p.tracks.map((t) => t.regions.reduce((a, r) => a + (r.notes?.length ?? 0) + (r.hits?.length ?? 0), 0));
  const p0 = await studioSaved();
  const names = await blocks();
  check('the arranger shows every section', names.length === p0.markers.length && names[0] === p0.markers[0].name, names.join(' | '));
  const drag = async (from, x, mod) => {
    const a = await page.locator('.st-arr').nth(from).boundingBox();
    const y = a.y + a.height / 2;
    await page.mouse.move(a.x + 20, y);
    if (mod) await page.keyboard.down(mod);
    await page.mouse.down();
    await page.mouse.move(a.x + 40, y, { steps: 3 });
    await page.mouse.move(x, y, { steps: 6 });
    const line = await page.locator('.st-arr-drop').count();
    await page.mouse.up();
    if (mod) await page.keyboard.up(mod);
    await wait();
    return line;
  };
  // the third section goes before the second
  const second = await page.locator('.st-arr').nth(1).boundingBox();
  const line = await drag(2, second.x + 3);
  const p1 = await studioSaved();
  const moved = await blocks();
  check('dragging a block moves the section with every track', line === 1 && moved.join() === [names[0], names[2], names[1], ...names.slice(3)].join() && notes(p1).join() === notes(p0).join() && JSON.stringify(p1.tracks[0].regions) !== JSON.stringify(p0.tracks[0].regions) && p1.markers[1].name === names[2], moved.slice(0, 4).join(' | '));
  check('the undo label says what happened', /last edit: Move section/.test(await page.locator('.st-name').innerText()));
  await page.keyboard.press('Control+z');
  await wait();
  check('one undo puts it back', JSON.stringify((await studioSaved()).tracks) === JSON.stringify(p0.tracks));
  // Ctrl-drag plays it again there
  const end = await page.locator('.st-arr').last().boundingBox();
  await drag(1, Math.min(end.x + end.width - 2, 1580), 'Control');
  const p2 = await studioSaved();
  check('Ctrl-drag plays the section again', p2.lengthBeats > p0.lengthBeats && (await blocks()).filter((x) => x === names[1]).length === names.filter((x) => x === names[1]).length + 1, `${p0.lengthBeats} to ${p2.lengthBeats} beats`);
  await page.keyboard.press('Control+z');
  // the menu: rename, kind, split at the playhead, join, loop
  await page.locator('.st-arr').nth(1).click();
  const menu = page.locator('.st-arrmenu');
  await menu.locator('input').fill('Refrain');
  await menu.locator('input').press('Enter');
  await menu.locator('select').selectOption('drop');
  await menu.locator('button:has-text("Loop")').click();
  await wait();
  const p3 = await studioSaved();
  const sec = p3.compose.context.sections[1];
  check('a section can be renamed, given a kind and looped', sec.name === 'Refrain' && sec.kind === 'drop' && p3.markers[1].name === 'Refrain' && p3.loop.on && p3.loop.start === sec.start && p3.loop.end === sec.end, JSON.stringify({ name: sec.name, kind: sec.kind, loop: p3.loop }));
  const inside = await page.locator('.st-arr').nth(1).boundingBox();
  await page.locator('.st-bars').click({ position: { x: inside.x + inside.width / 2 - (await page.locator('.st-bars').boundingBox()).x, y: 6 } });
  await menu.locator('button:has-text("Split")').click();
  await wait();
  const p4 = await studioSaved();
  check('Split starts a new section at the playhead and moves nothing', p4.compose.context.sections.length === p3.compose.context.sections.length + 1 && JSON.stringify(p4.tracks) === JSON.stringify(p3.tracks));
  await menu.locator('button:has-text("Join")').click();
  await wait();
  check('Join takes the border away again', (await studioSaved()).compose.context.sections.length === p3.compose.context.sections.length);
  await page.locator('.st-arr').nth(1).focus();
  await page.keyboard.press('Delete');
  await wait();
  const p5 = await studioSaved();
  check('Delete takes the section out and closes the gap', p5.lengthBeats === p3.lengthBeats - (sec.end - sec.start) && !p5.markers.some((m) => m.name === 'Refrain') && /Ctrl\+Z/.test(await page.locator('.toasts').innerText()), `${p3.lengthBeats} to ${p5.lengthBeats} beats`);
  await page.click('button[aria-label="Fold the arranger"]');
  check('the lane folds away', await page.locator('.st-arr').count() === 0);
  await page.click('button[aria-label="Show the arranger"]');
} };

// 3.0 (Phase 17): starting from a template, and keeping a project as one
groups.templates = { alone: false, run: async ({ page, check, clearToasts, studioSaved, shot }) => {
  const wait = () => page.waitForTimeout(850);
  const notes = (p) => p.tracks.reduce((a, t) => a + (t.role === 'drone' ? 0 : t.regions.reduce((b, r) => b + (r.notes?.length ?? 0) + (r.hits?.length ?? 0), 0)), 0);
  const open = async () => { await clearToasts(); await page.click('button[title="New from a template"]'); await page.waitForSelector('.st-tpl'); };
  await open();
  const cards = await page.locator('.st-tpl-card').count();
  const groups = await page.locator('.st-tpl-list h3').allInnerTexts();
  check('the chooser shows the templates by situation', cards >= 28 && groups.join() === 'Film songs,Dance,Background score,Classical and devotional,World,Recording', `${cards} templates: ${groups.join(', ')}`);
  await page.click('.st-tpl-card:has-text("Hero entry")');
  const side = await page.locator('.st-tpl-side').innerText();
  check('a card shows its style, sections, length and tracks', /Hero theme/.test(side) && /Pulse, Theme/.test(side) && /1:0\d/.test(side) && await page.locator('.st-tpl-form i').count() === 6 && await page.locator('.st-tpl-tracks li').count() >= 8);
  await page.locator('.st-tpl-side select').first().selectOption('hamsadhwani');
  await page.fill('.st-tpl-side input[type=number]', '96');
  await shot(page, 'docs/images/studio-templates.png');
  await page.click('.st-tpl-side button:has-text("Start with this")');
  await page.waitForSelector('.st-tpl', { state: 'detached' });
  await wait();
  const p1 = await studioSaved();
  check('it starts a project with sections, players and a mix, and no notes', p1.name === 'Hero entry in Hamsadhwani' && p1.bpm === 96 && p1.ragaId === 'hamsadhwani' && p1.markers.length === 6 && p1.tracks.every((t) => t.player) && notes(p1) === 0 && p1.buses.length >= 1, `${p1.tracks.length} tracks, ${p1.markers.map((m) => m.name).join(', ')}`);
  check('the arranger shows its sections', (await page.locator('.st-arr').allInnerTexts()).join() === p1.markers.map((m) => m.name).join());
  await clearToasts();
  await page.click('.st-player button:has-text("Write all parts")');
  await page.waitForFunction(() => /notes and hits in/.test(document.querySelector('.st-player')?.textContent ?? ''), null, { timeout: 20000 });
  await wait();
  const p2 = await studioSaved();
  check('Write all parts fills every track', notes(p2) > 300 && p2.tracks.every((t) => t.regions.length > 0), `${notes(p2)} notes and hits`);
  // its own template
  await open();
  await page.fill('input[aria-label="Template name"]', 'My hero');
  await page.click('button:has-text("Keep as template")');
  await page.waitForSelector('.st-tpl-list h3:has-text("Your templates")');
  await page.click('.st-tpl-card:has-text("My hero")');
  check('the open project is kept as a template', /Your own template/.test(await page.locator('.st-tpl-side').innerText()));
  await page.click('.st-tpl-side button:has-text("Start with this")');
  await page.waitForSelector('.st-tpl', { state: 'detached' });
  await wait();
  const p3 = await studioSaved();
  check('it opens as a new project without the notes', p3.name === 'My hero' && p3.id !== p2.id && notes(p3) === 0 && p3.tracks.length === p2.tracks.length && p3.markers.length === 6);
  // written at once
  await open();
  await page.click('.st-tpl-card:has-text("Reel hook")');
  await page.click('.st-tpl-side label:has-text("Write every part now") input');
  await page.click('.st-tpl-side button:has-text("Start with this")');
  await page.waitForSelector('.st-tpl', { state: 'detached', timeout: 20000 });
  await wait();
  const p4 = await studioSaved();
  check('a template can come with every part written', notes(p4) > 200 && p4.tracks.every((t) => t.regions.length > 0) && p4.lengthBeats === 72, `${notes(p4)} notes and hits, ${Math.round(p4.lengthBeats * 60 / p4.bpm)} s`);
  await open();
  await page.click('.st-tpl-card:has-text("My hero")');
  await page.click('.st-tpl-side button:has-text("Delete template")');
  await page.waitForFunction(() => !/Your templates/.test(document.querySelector('.st-tpl-list')?.textContent ?? ''));
  await page.click('.st-tpl-card:has-text("Sing over a tanpura")');
  await page.click('.st-tpl-side button:has-text("Start with this")');
  await page.waitForSelector('.st-tpl', { state: 'detached' });
  await wait();
  const p5 = await studioSaved();
  check('a recording template arms the voice and lays the tanpura', p5.tracks[0].kind === 'audio' && p5.tracks[0].armed === true && p5.tracks.some((t) => t.role === 'drone' && t.regions[0].notes.length > 30));
  await open();
  await page.keyboard.press('Escape');
  check('Escape closes the chooser', await page.locator('.st-tpl').count() === 0);
} };

groups.world = { alone: false, run: async ({ page, check, clearToasts, studioSaved }) => {
  const wait = () => page.waitForTimeout(700);
  const row = (sw) => page.locator(`.st-tuning tbody tr:has(b:text-is("${sw}"))`);
  const inView = () => page.evaluate(() => { const r = document.querySelector('.st-tuning').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width > 200; });

  await page.click('.st-raga');
  await page.waitForSelector('.st-tuning');
  const chosen = () => page.locator('.st-tuning [role=radio][aria-checked=true]').innerText();
  check('a raga starts in equal temperament', await chosen() === 'Equal' && await inView());
  await page.click('.st-tuning [role=radio]:has-text("Just")');
  const ga = (await row('G3').innerText()).replace(/\s+/g, ' ');
  check('just intonation shows each swara\'s ratio and cents', /−14 cents/.test(ga) && /5\/4/.test(ga), ga);
  await page.click('.st-tuning [role=radio]:has-text("My own")');
  const cell = page.locator('input[aria-label="Cents for G3"]');
  check('my own tuning starts from the one in use', await cell.inputValue() === '-14', await cell.inputValue());
  await cell.fill('-20');
  await wait();
  const mine = await studioSaved();
  check('a swara can be moved by cents', mine.tuning?.mode === 'custom' && mine.tuning.cents['4'] === -20, JSON.stringify(mine.tuning));
  await page.click('button[aria-label="Hear G3 against Sa"]');
  await page.click('.st-tuning button:has-text("Hear the scale")');
  await page.click('.st-tuning button:has-text("Compare with equal")');
  await page.click('.st-tuning [role=radio]:has-text("Equal")');
  await wait();
  check('back to equal leaves nothing in the project', !('tuning' in await studioSaved()));
  await page.click('button[aria-label="Close tuning"]');
  check('the tuning panel closes', await page.locator('.st-tuning').count() === 0);

  // --- a maqam style: brings its scale along, offers its other scales, builds and plays
  await clearToasts();
  await page.click('.st-tabs button:has-text("Generate")');
  const style = page.locator('select[aria-label="Style built by players"]');
  const raga = page.locator('.st-gen select').filter({ has: page.locator('option[value="maqam-rast"]') }).first();
  const before = await raga.inputValue();
  await style.selectOption('maqamTarab');
  check('a maqam style picks its own scale', await raga.inputValue() === 'maqam-bayati', await raga.inputValue());
  await page.click('[aria-label="Scales this style is written for"] button:has-text("Maqam Rast")');
  await page.click('button:has-text("Build with players")');
  await page.waitForSelector('.toasts .toast:has-text("with the players")', { timeout: 20000 });
  await wait();
  const song = await studioSaved();
  const names = song.tracks.map((t) => t.name).join(', ');
  check('the maqam song has the pack\'s instruments and scale', song.ragaId === 'maqam-rast' && /Oud/.test(names) && /Ney/.test(names) && song.tracks.some((t) => t.patch?.params?.kit === 'arabic'), names);
  check('the toolbar says the song has its own tuning', /Maqam Rast\s+own tuning/.test(await page.locator('.st-raga').innerText()), await page.locator('.st-raga').innerText());
  await page.click('.st-raga');
  await page.waitForSelector('.st-tuning');
  check('and the panel shows its quarter tones', /−50 cents/.test(await row('G3').innerText()) && await chosen() === 'Scale’s own');
  await page.click('button[aria-label="Close tuning"]');
  await page.click('button[title="Play / pause (Space)"]');
  await page.waitForFunction(() => document.querySelector('.st-play')?.classList.contains('on'), null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const at = await page.locator('.st-lcd b').innerText();
  await page.click('button[title="Stop"]');
  check('a maqam song plays', at !== '1.1.1', at);

  await style.selectOption('gamelanLancaran');
  check('a gamelan style moves on to slendro', await raga.inputValue() === 'gamelan-slendro');
  await style.selectOption('massHookAnthem').catch(() => {});
  check('leaving the world styles gives the raga back', await raga.inputValue() === before, `${before}, now ${await raga.inputValue()}`);

  // --- asked for in words
  await clearToasts();
  await page.click('.st-tabs button:has-text("Assistant")');
  await page.fill('textarea[aria-label="Assistant request"]', 'make a calm gamelan piece');
  const plan = await page.locator('ul[aria-label="What will happen"]').innerText();
  await page.click('.st-assist button:has-text("Do it")');
  await page.waitForFunction(() => /Ketawang/.test(document.querySelector('.st-name input')?.value ?? ''), null, { timeout: 20000 });
  await wait();
  const gam = await studioSaved();
  check('the assistant writes a gamelan piece when asked', gam.ragaId === 'gamelan-pelog-lima' && gam.tracks.length === 5, `${plan.split('\n')[0]}; ${gam.name}`);
} };

// the score of a track as a PDF (Phase 17)
groups.score = { alone: false, run: async ({ page, check, clearToasts, studioSaved, info, shot }) => {
  const wait = () => page.waitForTimeout(850);
  await page.click('.st-tabs button:has-text("Generate")');
  await page.selectOption('.st-profiles select >> nth=0', 'folkOrchestral80s');
  await page.click('.st-profiles button:has-text("Build with players")');
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => /with the players/.test(t.textContent ?? '')), null, { timeout: 15000 });
  await page.fill('textarea[aria-label="Lyrics to fit"]', Array(4).fill('vaanam paadum neram vandhadhe\nகாற்றில் ஆடும் பூவின் வாசமே').join('\n'));
  await page.waitForSelector('.st-lyrow');
  await page.click('button:has-text("Fit all lines")');
  await clearToasts();
  await wait();
  const song = await studioSaved();
  const tab = () => page.click('.st-tabs button:has-text("Master")');
  await tab();
  const pages = page.locator('.st-sheet-page'), status = () => page.locator('.st-sheet-side [role=status]').innerText();
  const texts = (role) => page.locator(`.st-sheet-page text[data-role="${role}"]`).allTextContents();
  // the pages are made a moment after a change: wait until they stop changing
  const settled = async () => { let was = ''; for (let i = 0; i < 40; i++) { await page.waitForTimeout(150); const html = await page.evaluate(() => [...document.querySelectorAll('.st-sheet-page')].map((x) => x.innerHTML.length).join()); if (html && html === was) return; was = html; } };
  const choose = async (label, value) => { await page.locator(`.st-sheet-field:has-text("${label}") select`).selectOption(value); await settled(); };
  const open = async () => { await page.click('button:has-text("Score (PDF)")'); await page.waitForSelector('.st-sheet-page svg'); await settled(); };
  await open();
  const n = await pages.count(), ly = song.tracks.flatMap((t) => t.regions.flatMap((r) => (r.notes ?? []).map((x) => x.ly ?? ''))).filter((x) => x && x !== '_').length;
  check('the score opens with the melody on staff pages', n >= 1 && await status() === `${n} ${n === 1 ? 'page' : 'pages'}` && /Melody/.test(await page.locator('.st-sheet-field select').first().locator('option:checked').innerText()), await status());
  check('it prints the title, the sections, the chord names and the words', (await texts('title')).join() === song.name && (await texts('section')).join() === song.markers.map((m) => m.name).join() && (await texts('chord')).length > 8 && (await texts('word')).length === ly && ly > 20, `${ly} syllables, ${(await texts('chord')).length} chord names`);
  check('the words are there in both scripts', /vaa/.test((await texts('word')).join(' ')) && /வா/.test((await texts('word')).join(' ')));
  const syllables = (await texts('word')).join(' ');
  await shot(page, 'docs/images/studio-score.png');
  await page.click('.st-sheet label:has-text("Words") input[type=checkbox]');
  await settled();
  check('a tick takes the words off', (await texts('word')).length === 0);
  await page.click('.st-sheet label:has-text("Words") input[type=checkbox]');
  await page.click('.st-sheet-kind:has-text("Swara notation")');
  await settled();
  const swaras = await texts('swara');
  check('swara notation prints the raga, the swaras by tala and the same words', /Arohanam/.test(await pages.first().innerText().catch(() => '') || (await pages.first().textContent())) && swaras.length > 40 && swaras.every((s) => /^[SRGMPDN]$/.test(s)) && (await texts('word')).join(' ') === syllables, `${swaras.length} swaras`);
  await choose('Swaras in', 'tamil');
  check('the swaras change script', (await texts('swara')).includes('ஸ') && !(await texts('swara')).includes('S'));
  await choose('Music', 'large');
  const large = await pages.count();
  await choose('Music', 'small');
  const small = await pages.count();
  check('larger music takes more pages', large > small, `large ${large}, small ${small}`);
  await choose('Music', 'medium');
  await page.locator('.st-sheet-field:has-text("Title") input').fill('மாலை நேரம் (demo)');
  await page.locator('.st-sheet-field:has-text("Words and music by") input').fill('A test writer');
  await settled();
  check('the title and the credit line are printed as typed', /மாலை/.test((await texts('title')).join(' ')) && /A test writer/.test(await pages.first().textContent()));
  const count = await pages.count();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Save PDF")')]);
  const file = await dl.path(), pdf = (await import('node:fs')).readFileSync(file).toString('latin1');
  check('Save PDF writes those pages', dl.suggestedFilename() === `மாலை நேரம் (demo) - ${song.tracks[0].name}.pdf` && pdf.startsWith('%PDF-1.4') && pdf.trimEnd().endsWith('%%EOF') && pdf.includes(`/Count ${count}/`) && pdf.includes('/SMask') && pdf.length < 900e3, `${dl.suggestedFilename()}, ${Math.round(pdf.length / 1024)} kB, ${count} pages`);
  if (process.env.SCORE_OUT) await dl.saveAs(process.env.SCORE_OUT);
  await clearToasts();
  // Enter and the letters belong to the dialog while it is open
  await page.locator('.st-sheet-kind:has-text("Staff notation")').focus();
  await page.keyboard.press('Enter');
  await settled();
  check('Enter presses the button that has the focus', await page.locator('.st-sheet-kind.on').innerText().then((t) => /Staff/.test(t)));
  // on a phone
  const size = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await settled();
  const fits = await page.evaluate(() => { const m = document.querySelector('.modal'), b = [...document.querySelectorAll('.st-sheet-side :is(button, select, input)')].map((x) => x.getBoundingClientRect()); return m.scrollWidth <= m.clientWidth + 1 && b.every((r) => r.left >= 0 && r.right <= innerWidth) && document.querySelector('.st-sheet-page').getBoundingClientRect().width > 300; });
  check('the dialog fits a phone', fits);
  const covered = await page.evaluate(() => { document.querySelector('.modal').scrollTop = 0; const x = document.querySelector('.modal-head button').getBoundingClientRect(); return document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2)?.closest('button')?.getAttribute('aria-label'); });
  check('the app’s own bars do not cover the dialog on a phone', covered === 'Close', covered);
  await shot(page, 'docs/images/studio-score-phone.png');
  await page.setViewportSize(size);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.st-sheet', { state: 'detached' });
  check('Escape closes it', true);
  await open();
  check('the kind of score is remembered, the credit line is not', /Staff/.test(await page.locator('.st-sheet-kind.on').innerText()) && await page.locator('.st-sheet-field:has-text("Words and music by") input').inputValue() === '');
  await page.keyboard.press('Escape');
  // a track without notes
  await page.click('button[title="Add a software-instrument track"]');
  await wait();
  await tab();
  await page.click('button:has-text("Score (PDF)")');
  await page.waitForSelector('.st-sheet');
  await page.locator('.st-sheet-field select').first().selectOption({ index: (await page.locator('.st-sheet-field select').first().locator('option').count()) - 1 });
  await page.waitForTimeout(300);
  check('a track without notes says so', /has no notes yet, so there is nothing to print\. Pick another track\./.test(await page.locator('.st-sheet-pages').innerText()) && await page.locator('button:has-text("Save PDF")').isDisabled(), await page.locator('.st-sheet-pages').innerText());
  await page.keyboard.press('Escape');
  info?.(`score: ${n} staff pages`);
} };

// the play surface (Phase 17). Its fingers are real touches of the browser, several at a time.
groups.surface = { alone: false, run: async ({ page, check, clearToasts, studioSaved, info }) => {
  const wait = (ms = 850) => page.waitForTimeout(ms);
  const engine = (read) => page.evaluate(async (k) => (await import('/src/studio/engine.ts')).studioEngine[k], read);
  /** Opens a song of an empty violin, a 1.4.0 flute, a kit and a voice, at 120 BPM on C. */
  const open = async (ragaId) => {
    const project = { name: ragaId, bpm: 120, ragaId, tonicMidi: 60, metronome: { on: false, countIn: false }, tracks: [
      { id: 'lead', name: 'Violin', kind: 'instrument', patch: { id: 'ind.violin', engine: 'bowed', name: 'Violin', params: { model: 'violin' } } }, { id: 'old', name: 'Old flute', kind: 'instrument', instrument: 'flute' },
      { id: 'kit', name: 'Kit', kind: 'drums', patch: { id: 'kit', engine: 'drumkit', name: 'Kit', params: { kit: 'studio' } } }, { id: 'voice', name: 'Voice', kind: 'audio' }] };
    await page.setInputFiles('.st-toolbar input[type=file]', { name: 'song.swarastudio.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'SwaraSense', kind: 'studio', project })) });
    await page.waitForFunction((n) => document.querySelector('.st-name input')?.value === n, ragaId);
    await clearToasts();
  };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const down = new Map();
  const send = (type, points = down) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...points].map(([id, [x, y]]) => ({ id, x, y })) });
  /** The middle of a pad, by row from the top and place in it, `over` pads farther to the right. */
  const spot = async (cell, over = 0, low = 0.5) => { const b = await page.locator(`.st-sf-field [data-c="${cell}"]`).boundingBox(); return [b.x + b.width * (0.5 + over), b.y + b.height * low]; };
  const press = async (id, at) => { down.set(id, at); await send('touchStart'); };
  const move = async (id, at) => { down.set(id, at); await send('touchMove'); };
  const lift = async (id) => { const at = down.get(id); down.delete(id); await send('touchEnd', [[id, at]]); };
  const names = (sel) => page.locator(`.st-sf-field ${sel}`).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const lit = () => names('[data-on]');
  const regions = async (id) => (await studioSaved()).tracks.find((t) => t.id === id).regions;
  const says = () => page.locator('.st-sf-says').innerText();
  const pick = (name) => page.selectOption('.st-surf select[aria-label="Track"]', { label: name });

  await open('mohanam');
  await page.click('.st-tabs button:has-text("Play surface")');
  await page.waitForSelector('.st-sf-pad');
  const line = (await names('.st-sf-row:nth-child(2) .st-sf-pad')).join(' ').replace(/, octave/g, '');
  check('the pads are the swaras of the raga, an octave to a row, where a violin is at home', line === 'S +1 R +1 G +1 P +1 D +1 S +2' && await page.locator('.st-sf-row').count() === 3, line);
  check('only tracks that can be played by hand are offered', (await page.locator('.st-surf select[aria-label="Track"] option').allInnerTexts()).join() === 'Violin,Old flute,Kit');

  // --- two fingers, each on a pad of its own
  await press(1, await spot('1:0'));
  await press(2, await spot('0:3'));
  const both = await lit();
  await lift(1);
  const one = await lit();
  await lift(2);
  check('two fingers light two pads, and go by themselves', both.join() === 'P, octave +2,S, octave +1' && one.join() === 'P, octave +2' && !(await lit()).length, `${both.join(' and ')}, then ${one}`);
  await wait(2300); // a pause ends the phrase

  // --- a slide, kept as one note with a gamaka
  await press(1, await spot('1:0'));
  await wait(250);
  const [x0, y] = await spot('1:0'), [x1] = await spot('1:2');
  for (let i = 1; i <= 12; i++) { await move(1, [x0 + ((x1 - x0) * i) / 12, y]); await wait(16); }
  const slid = await lit();
  await wait(300);
  await lift(1);
  await page.click('button:has-text("Keep what I played")');
  await wait();
  const [kept] = await regions('lead'), note = kept?.notes?.[0], c = note?.g?.curve;
  check('a slide is kept as one note with its gamaka', slid.join() === 'G, octave +1' && kept.notes.length === 1 && note.g?.kind === 'curve' && kept.start === 0 && [72, 74, 76].includes(note.p) && Math.abs(c.at(-1).c - c[0].c - 400) < 12, `on ${note?.p}: ${c?.[0].c} to ${c?.at(-1).c} cents in ${c?.length} points`);
  await page.keyboard.press('Control+z');
  await wait();
  check('one undo takes it back', !(await regions('lead')).length);
  await clearToasts();

  // --- recording: the song starts, and the notes stand where they were played
  await page.evaluate(async () => {
    const { studioEngine } = await import('/src/studio/engine.ts');
    // the beat that was heard when the finger came down: the page learns of a touch a little late, and a sound is heard late
    const late = await studioEngine.deviceLatencyMs();
    window.__beats = [];
    for (const type of ['pointerdown', 'pointerup']) document.querySelector('.st-sf-field').addEventListener(type, (e) => window.__beats.push(studioEngine.position - (2 * (late + Math.min(100, performance.now() - e.timeStamp))) / 1000), true);
  });
  const three = [await spot('1:0'), await spot('1:1'), await spot('1:3')];
  await page.click('.st-sf-rec');
  await page.waitForSelector('.st-sf-rec.on');
  for (const place of three) { await wait(320); await press(1, place); await wait(200); await lift(1); }
  await wait(300);
  await page.click('.st-sf-rec');
  await wait();
  const all = await page.evaluate(() => window.__beats), beats = all.filter((_, i) => i % 2 === 0), ends = all.filter((_, i) => i % 2);
  const [rec] = await regions('lead'), at = (rec?.notes ?? []).map((n) => rec.start + n.t);
  check('recording writes the notes where they were played', (rec?.notes ?? []).map((n) => n.p).join() === '72,74,79' && at.every((b, i) => Math.abs(b - beats[i]) < 0.05 && Math.abs(b + rec.notes[i].d - ends[i]) < 0.25) && rec.notes.every((n) => !n.g), `beats ${at.map((b) => b.toFixed(2)).join(', ')}, heard at ${beats.map((b) => b.toFixed(2)).join(', ')}`);
  check('the song that recording started stops with it', !(await engine('playing')) && /Recorded 3 notes/.test(await page.locator('.toasts').innerText()));
  await page.keyboard.press('Control+z');
  await wait();
  check('a recording is one step to undo', !(await regions('lead')).length);
  await clearToasts();

  // --- stopping the song ends the recording too; on a grid, with a note for each swara
  await page.click('button[aria-label="Options"]');
  await page.selectOption('.st-sf-pop select[aria-label="Notes start"]', '1/2');
  await page.selectOption('.st-sf-pop select[aria-label="A slide becomes"]', 'each');
  await page.keyboard.press('Escape');
  check('Escape closes the options', await page.locator('.st-sf-pop').count() === 0);
  await page.click('.st-sf-rec');
  await page.waitForSelector('.st-sf-rec.on');
  await wait(400);
  await press(1, await spot('1:0'));
  await wait(300);
  await move(1, await spot('1:1'));
  await wait(300);
  await lift(1);
  await page.keyboard.press('Space');
  await wait();
  const grid = (await regions('lead'))[0]?.notes ?? [];
  check('on the grid, with a note for each swara that was held', grid.map((n) => n.p).join() === '72,74' && grid.every((n) => Number.isInteger(n.t * 2)) && grid[1].g?.kind === 'slide' && grid[1].g.ref === 72 && await page.locator('.st-sf-rec.on').count() === 0, JSON.stringify(grid.map((n) => [n.t, n.p, n.g?.kind])));
  check('the settings are remembered on this device', await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('swarasense-surface')); return s.grid === '1/2' && s.each === true && s.layout === 'pads'; }));
  await clearToasts();

  // --- a string: the pitch goes along with the finger; a sound that cannot bend says so
  await page.click('.st-sf-tools button:has-text("Glide")');
  await page.click('button[aria-label="Options"]');
  await page.selectOption('.st-sf-pop select[aria-label="Notes start"]', 'off');
  await page.selectOption('.st-sf-pop select[aria-label="A slide becomes"]', 'one');
  await page.keyboard.press('Escape');
  await page.locator('input[aria-label="Magnet, loose to tight"]').fill('0');
  await wait(2300);
  const row = Math.floor(await page.locator('.st-sf-strip').count() / 2), sa = await spot(`${row}:1`), ri = await spot(`${row}:2`);
  await press(1, sa);
  for (let i = 0; i <= 90; i++) { await move(1, [sa[0] + (ri[0] - sa[0]) * (0.5 - 0.5 * Math.cos((i / 90) * 6 * Math.PI)), sa[1]]); await wait(8); }
  await lift(1);
  await page.click('button:has-text("Keep what I played")');
  await wait();
  const shake = (await regions('lead')).at(-1)?.notes ?? [], turns = (shake[0]?.g?.curve ?? []).map((q) => q.c).filter((v, i, a) => i && i < a.length - 1 && (v - a[i - 1]) * (a[i + 1] - v) < 0).length;
  check('a shake on a string is kept as a gamaka', shake.length === 1 && turns >= 4 && turns <= 8, `${turns} turns in ${shake[0]?.g?.curve?.length} points`);
  await pick('Old flute');
  const fixed = await says();
  await pick('Violin');
  check('a sound that cannot bend says so', /holds one pitch/.test(fixed) && /gamaka/.test(await says()), fixed);
  await page.click('.st-sf-tools button:has-text("Keys")');
  check('keys show two octaves', await page.locator('.st-sf-row').count() === 1 && await page.locator('.st-sf-pad').count() === 11);
  await clearToasts();

  // --- letters of the computer keyboard play, and are no shortcuts meanwhile
  const on = () => page.locator('button[title^="Metronome click"][aria-pressed=true]').count();
  await page.click('button[aria-label="Options"]');
  await page.check('.st-sf-pop input[type=checkbox]');
  await page.keyboard.press('Escape');
  await page.keyboard.down('a');
  await page.keyboard.down('e');
  const keyed = await lit();
  await page.keyboard.up('a');
  await page.keyboard.up('e');
  await page.keyboard.press('c');
  const quiet = await on(), caps = await page.locator('.st-sf-pad kbd').allInnerTexts();
  await page.click('button[aria-label="Options"]');
  await page.uncheck('.st-sf-pop input[type=checkbox]');
  await page.keyboard.press('Escape');
  await page.keyboard.press('c');
  check('letters play the swaras, and are shortcuts again afterwards', keyed.join() === 'S,G, octave +1' && !(await lit()).length && !quiet && await on() === 1 && caps.slice(0, 3).join('') === 'ASD', `${keyed.join(' and ')}; ${caps.join('')}`);
  await page.keyboard.press('c');

  // --- drums
  await pick('Kit');
  await page.waitForSelector('.st-sf-field.kit');
  const kit = await names('.st-sf-pad'), low = await page.locator('.st-sf-row').count() - 1;
  await page.click('.st-sf-rec');
  await page.waitForSelector('.st-sf-rec.on');
  await wait(300);
  for (const cell of [`${low}:0`, `${low}:1`, `${low}:0`]) { await press(1, await spot(cell, 0, 0.9)); await wait(60); await lift(1); await wait(160); }
  await page.click('.st-sf-rec');
  await wait();
  const hits = (await regions('kit'))[0]?.hits ?? [];
  check('a drum track shows its kit, and its hits are written', kit.length === 14 && hits.map((h) => h.s).join() === 'kick,snare,kick' && hits.every((h) => h.v > 0.8), `${kit.length} pads: ${hits.map((h) => h.s).join(', ')}`);
  await clearToasts();

  // --- live loops have the transport: nothing is recorded into the song then
  await page.click('.st-tabs button:has-text("Live loops")');
  await page.locator('.st-lv-cell:not(.none)').first().click();
  await page.waitForFunction(() => document.querySelectorAll('.st-lv-cell.on').length > 0);
  await page.click('.st-tabs button:has-text("Play surface")');
  await page.click('.st-sf-rec');
  check('while live loops play it says why nothing is recorded', /Live loops are playing/.test(await page.locator('.toasts').innerText()) && await page.locator('.st-sf-rec.on').count() === 0);
  await page.click('button[title="Stop"]');
  await clearToasts();

  // --- other scales
  await open('bilahari');
  await page.click('.st-sf-tools button:has-text("Pads")');
  check('swaras of one direction are marked', await page.locator('.st-sf-row:nth-child(2) .st-sf-way').count() === 2 && /only on the way up/.test(await says()), (await page.locator('.st-sf-row:nth-child(2) .st-sf-way').allInnerTexts()).join(' '));
  await open('gamelan-slendro');
  check('a scale of the world has its own pads', await page.locator('.st-sf-row:nth-child(2) .st-sf-pad').count() === 6);

  // --- the whole screen, and a finger that is down when the track goes
  await page.click('button[aria-label="Fill the screen"]');
  const whole = await page.locator('.st-surf.fill').boundingBox(), top = await page.evaluate(() => document.elementFromPoint(20, 12)?.closest('.st-surf') !== null);
  await page.keyboard.press('Escape');
  check('it fills the screen, and Escape leads back', top && whole.width === 1360 && await page.locator('.st-surf.fill').count() === 0 && await page.locator('.st-tabs').isVisible());
  await press(1, await spot('1:0'));
  const held = await lit();
  await page.evaluate(async () => (await import('/src/studio/store.ts')).useStudio.getState().edit('Delete track', (p) => ({ ...p, tracks: p.tracks.filter((t) => t.id !== 'lead') })));
  await wait(150);
  const after = await lit(), now = await page.locator('.st-surf select[aria-label="Track"]').inputValue();
  check('a finger is let go when its track is deleted', held.length === 1 && !after.length && now === 'old', `${held} down, then ${after.length} on ${now}`);
  await lift(1);

  // --- phones: everything within reach, and no pad narrower than a finger
  await open('bhairavi');
  const fit = () => page.evaluate(() => {
    const f = document.querySelector('.st-sf-field').getBoundingClientRect(), cells = [...document.querySelectorAll('.st-sf-pad')].map((e) => f.width / e.parentElement.children.length), bar = [...document.querySelectorAll('.st-sf-bar :is(button, select)')].map((e) => e.getBoundingClientRect());
    return { least: Math.min(...cells), high: f.height / document.querySelectorAll('.st-sf-row').length, inside: f.left >= 0 && f.right <= innerWidth && bar.every((b) => b.left >= 0 && b.right <= innerWidth + 0.5 && b.width >= 30), fill: !!document.querySelector('.st-surf.fill'), bottom: f.bottom <= innerHeight };
  });
  const options = async () => {
    await page.click('button[aria-label="Options"]');
    const r = await page.evaluate(() => { const b = document.querySelector('.st-sf-pop').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight; });
    await page.keyboard.press('Escape');
    return r;
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await wait(400);
  const upright = await fit(), seen = [await options()];
  await page.click('button[aria-label="Fill the screen"]');
  seen.push(await options());
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 844, height: 390 });
  await wait(400);
  const sideways = await fit();
  seen.push(await options());
  check('on a phone the options are on the screen, in the tab and when the surface fills it', seen.every(Boolean), seen.join(' '));
  check('on a phone every control is there and the pads are wide enough', upright.inside && upright.least >= 40 && upright.high >= 60 && sideways.inside && sideways.least >= 40 && sideways.high >= 60 && sideways.fill && sideways.bottom, JSON.stringify([upright, sideways]));
  await page.setViewportSize({ width: 1360, height: 900 });

  // --- a finger costs next to nothing: no render, no layout
  const cost = await page.evaluate(() => {
    const f = document.querySelector('.st-sf-field'), r = f.getBoundingClientRect(), at = (type, x) => f.dispatchEvent(new PointerEvent(type, { pointerId: 77, pointerType: 'touch', clientX: r.left + r.width * x, clientY: r.top + r.height * 0.5, bubbles: true, button: type === 'pointermove' ? -1 : 0 }));
    at('pointerdown', 0.05);
    const t0 = performance.now();
    for (let i = 0; i < 400; i++) at('pointermove', 0.05 + 0.9 * (i / 400));
    const ms = (performance.now() - t0) / 400;
    at('pointerup', 0.95);
    return ms;
  });
  check('a move of a finger takes well under a millisecond', cost < 1, `${cost.toFixed(3)} ms (development build)`);
  info(`least pad on a phone: ${upright.least.toFixed(0)} by ${upright.high.toFixed(0)} px upright, ${sideways.least.toFixed(0)} by ${sideways.high.toFixed(0)} px on its side`);
} };

// live loops (Phase 17)
groups.live = { alone: true, run: async ({ page, check, clearToasts, studioSaved, info }) => {
  const wait = () => page.waitForTimeout(850);
  await page.click('.st-tabs button:has-text("Live loops")');
  check('an empty song says where sections come from', /no music yet/.test(await page.locator('.st-live').innerText()));
  await page.click('.st-tabs button:has-text("Generate")');
  await page.selectOption('.st-profiles select >> nth=0', 'folkOrchestral80s');
  await page.click('.st-profiles button:has-text("Build with players")');
  await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => /with the players/.test(t.textContent ?? '')), null, { timeout: 15000 });
  await clearToasts();
  await wait();
  await page.click('.st-tabs button:has-text("Live loops")');
  await page.waitForSelector('.st-lv-grid');
  const p0 = await studioSaved();
  const secs = p0.compose.context.sections;
  const scenes = await page.locator('.st-lv-scene b').allInnerTexts();
  check('the grid has a column for each section and a row for each track', scenes.join() === secs.map((s) => s.name).join() && await page.locator('.st-lv-grid tbody tr').count() === p0.tracks.length, `${scenes.length} sections, ${p0.tracks.length} tracks`);

  const lit = () => page.locator('.st-lv-cell.on').count();
  const says = () => page.locator('.st-lv-says').innerText();
  const cell = (track, sec) => page.locator(`.st-lv-cell[aria-label^="${track}, ${sec}"]`).first();
  const beats = async () => { const [bar, b] = (await page.locator('.st-lcd b').innerText()).split('.').map(Number); return (bar - 1) * 4 + b; };
  // a section with every track in it, and the one after it
  const full = secs.map((s) => p0.tracks.filter((t) => t.regions.some((r) => r.start < s.end && r.start + r.length > s.start)).length);
  const i = full.indexOf(Math.max(...full.slice(0, 8)));
  const j = i > 0 ? i - 1 : 1;

  // --- started by a key; nothing else of the app takes the key
  const t0 = Date.now();
  await page.keyboard.press(String(i + 1));
  await page.waitForFunction(() => document.querySelectorAll('.st-lv-cell.on').length > 0, null, { timeout: 30000 });
  info(`first sound after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  check('a number key starts that section on every track, and stays in the Studio', await page.locator('.st-live').isVisible() && await lit() === await page.locator(`.st-lv-grid tbody tr td:nth-child(${i + 2}) .st-lv-cell:not(.none)`).count(), `${await lit()} tracks in ${scenes[i]}`);
  check('the display shows that live loops play', /LIVE/.test(await page.locator('.st-lcd').innerText()) && await page.locator('.st-play.on').count() === 1);

  // --- one track goes ahead to another section, on the next sama
  await page.evaluate(() => { window.__long = []; new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => Math.round(e.duration)))).observe({ type: 'longtask' }); });
  const track = p0.tracks.find((t, k) => k > 0 && [i, j].every((n) => t.regions.some((r) => (r.notes?.length || r.hits?.length) && r.start < secs[n].end && r.start + r.length > secs[n].start)));
  await cell(track.name, scenes[j]).click();
  const waits = await cell(track.name, scenes[j]).getAttribute('class');
  const b0 = await beats();
  await page.waitForFunction((l) => document.querySelector(`.st-lv-cell[aria-label^="${l}"]`)?.classList.contains('on'), `${track.name}, ${scenes[j]}`, { timeout: 15000 });
  const b1 = await beats();
  check('a cell waits for the next sama and then takes over', /waits/.test(waits) && !/ on/.test(waits) && b1 % 8 === 1 && b1 > b0 && !/ on/.test(await cell(track.name, scenes[i]).getAttribute('class')), `tapped on beat ${b0}, changed on beat ${b1}`);
  await cell(track.name, scenes[j]).press('Enter');
  const stopping = await cell(track.name, scenes[j]).getAttribute('aria-label');
  await cell(track.name, scenes[j]).click();
  check('a second tap takes a change back', /about to stop/.test(stopping) && /, playing$/.test(await cell(track.name, scenes[j]).getAttribute('aria-label')), stopping);
  await page.waitForTimeout(3000);
  const long = await page.evaluate(() => window.__long);
  info(`main-thread tasks over 50 ms while launching and playing (development build; the built app has none): ${long.length ? `${long.length}, longest ${Math.max(...long)} ms` : 'none'}`);

  await page.click('button[title^="Go to start"]');
  check('the playhead of the song stays, and the app says why', /Live loops are playing/.test(await page.locator('.toasts').innerText()) && await page.locator('.st-play.on').count() === 1);
  await clearToasts();

  // --- the song can be mixed and edited meanwhile
  await page.selectOption('select[aria-label="Start on"]', 'bar');
  await page.click('.st-tabs button:has-text("Mixer")');
  await page.waitForSelector('.st-mixer');
  const meters = await page.evaluate(async () => { await new Promise((r) => setTimeout(r, 400)); return document.querySelector('.st-play')?.classList.contains('on'); });
  await page.click('.st-tabs button:has-text("Live loops")');
  check('it goes on while another panel is open', meters && await lit() > 0);

  // --- all tracks to another section, then stop, finish and write
  await page.click(`.st-lv-scene:has-text("${scenes[j]}") >> nth=0`);
  await page.waitForFunction((n) => document.querySelectorAll('.st-lv-scene')[n]?.classList.contains('on'), j, { timeout: 15000 });
  await page.waitForTimeout(1200);
  await page.keyboard.press('0');
  await page.waitForFunction(() => !document.querySelector('.st-lv-cell.on'), null, { timeout: 15000 });
  check('0 stops every track at the next change; the clock goes on', await page.locator('.st-play.on').count() === 1 && await page.locator('.st-lv-counts b.now').count() === 1);
  await page.click('.st-live button:has-text("Finish")');
  await page.waitForSelector('.st-live button:has-text("Write to timeline")');
  const told = await says();
  check('the performance is summed up', /You played \d+ bars? \(\d+:\d\d\)/.test(told) && told.includes(scenes[i]) && told.includes(scenes[j]), told.slice(0, 90));
  await wait();
  check('nothing in the song has changed yet', JSON.stringify((await studioSaved()).tracks.map((t) => t.regions.length)) === JSON.stringify(p0.tracks.map((t) => t.regions.length)));
  await page.click('.st-live button:has-text("Write to timeline")');
  await wait();
  const p1 = await studioSaved();
  const played = p1.compose.context.sections;
  const bars = Number(/You played (\d+)/.exec(told)[1]);
  check('it is on the timeline: the sections as played, from the first beat to the stop', played.map((s) => s.name).join() === [scenes[i], scenes[j]].join() && played[0].start === 0 && p1.lengthBeats === 4 * bars && p1.markers.length === played.length, `${played.map((s) => `${s.name} ${s.start}-${s.end}`).join(', ')}`);
  const inTrack = p1.tracks.find((t) => t.id === track.id).regions.map((r) => r.start);
  check('and the track that went ahead changes where it did', inTrack.some((x) => x === b1 - 1) && inTrack.every((x) => x < 4 * bars), `regions at ${inTrack.join(', ')}`);
  check('the arranger shows them', (await page.locator('.st-arr').allInnerTexts()).join() === played.map((s) => s.name).join());
  await page.click('button[title^="Undo"]');
  await wait();
  check('undo brings the old arrangement back', JSON.stringify((await studioSaved()).tracks) === JSON.stringify(p0.tracks));

  // --- a performance that no longer fits, and one that is let go
  await clearToasts();
  await cell(track.name, scenes[i]).click();
  await page.waitForFunction(() => document.querySelectorAll('.st-lv-cell.on').length === 1, null, { timeout: 15000 });
  await page.waitForTimeout(1000);
  await page.locator('.st-arr').first().focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForSelector('.st-live button:has-text("Write to timeline")');
  check('moving a section ends it, and it cannot be written over a song it does not fit', await page.locator('.st-live button:has-text("Write to timeline")').isDisabled() && /no longer fits/.test(await says()), await says());
  await page.click('button[title^="Undo"]');
  check('undoing the move makes it fit again', await page.locator('.st-live button:has-text("Write to timeline")').isEnabled());
  await page.click('.st-live button:has-text("Discard")');
  check('it can be let go', await page.locator('.st-live button:has-text("Discard")').count() === 0 && /tap a cell/.test(await says()));

  // --- space ends it; the song plays as before
  await page.locator('.st-lv-scene').nth(i).click();
  await page.waitForFunction(() => document.querySelectorAll('.st-lv-cell.on').length > 0, null, { timeout: 15000 });
  await page.waitForTimeout(700);
  await page.locator('.st-lv-counts').click();
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Space');
  await page.waitForSelector('.st-live button:has-text("Discard")');
  check('space ends the performance', await page.locator('.st-play.on').count() === 0);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => document.querySelector('.st-play')?.classList.contains('on'), null, { timeout: 15000 });
  await page.waitForTimeout(500);
  check('and then plays the song', !/LIVE/.test(await page.locator('.st-lcd').innerText()) && await page.locator('.st-lcd b').innerText() !== '1.1.1');
  await page.keyboard.press('Space');

  // --- a drum pattern of its own
  await page.click('button[title="New project"]');
  await wait();
  check('another project lets the performance go', await page.locator('.st-live button:has-text("Discard")').count() === 0);

  // --- on a phone
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('button[title^="Undo"]');
  await page.waitForSelector('.st-lv-grid');
  const fit = await page.evaluate(() => { const g = document.querySelector('.st-lv-scroll').getBoundingClientRect(), c = document.querySelector('.st-lv-cell').getBoundingClientRect(); return { page: document.documentElement.scrollWidth <= innerWidth, grid: g.right <= innerWidth + 1, tall: c.height, room: Math.round(g.height) }; });
  check('on a phone the grid scrolls inside the panel and has the room of the timeline', fit.page && fit.grid && fit.tall >= 38 && fit.room > 300, JSON.stringify(fit));
  await page.click('.st-tabs button:has-text("Mixer")');
  check('another tab brings the timeline back', await page.locator('.st-tl-wrap').isVisible());
} };

// ------------------------------------------------------------------------------------------------ running

/** A fresh app in its own browser context, on the Studio tab with an empty project. */
async function open(name) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 1000 }, deviceScaleFactor: 2, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [], lines = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(url);
  await page.waitForTimeout(800);
  for (let i = 0; i < 3 && await page.locator('.modal-back').count(); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const close = page.locator('.modal-back button:has-text("Skip"), .modal-back button[aria-label="Close"], .modal-back button:has-text("Close")');
    if (await page.locator('.modal-back').count() && await close.count()) await close.first().click();
  }
  await page.evaluate(() => localStorage.setItem('swarasense-studio-split', '0.22'));
  await page.click('.nav-item:has-text("Studio")');
  await page.waitForSelector('.studio');
  await page.click('button[title="New project"]');
  // select the first instrument track
  await page.locator('.st-head').first().dispatchEvent('pointerdown');
  return {
    context, errors, lines, page,
    check: (what, ok, detail = '') => { checks++; lines.push(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail === '' ? '' : `  (${detail})`}`); if (!ok) failures.push(`${name}: ${what}`); },
    info: (x) => { lines.push(x); },
    shot: async (pg, path) => { if (shots) await pg.screenshot({ path }); },
    clearToasts: async () => { for (const b of await page.locator('.toasts .toast button').all()) await b.click().catch(() => {}); await page.waitForTimeout(350); },
    studioSaved: () => page.evaluate(() => JSON.parse(localStorage.getItem('swarasense-studio-project') || '{}')),
  };
}

async function runGroup(name) {
  const t0 = Date.now();
  let t = null;
  try {
    t = await open(name);
    await groups[name].run(t);
  } catch (e) {
    failures.push(`${name}: stopped, ${e.message.split('\n')[0]}`);
    t?.lines.push(`FAIL  the group stopped: ${e.message}`);
  }
  if (t) t.check('no page errors', t.errors.length === 0, t.errors.join(' | '));
  console.log(`\n== ${name} (${Math.round((Date.now() - t0) / 1000)} s)\n${t ? t.lines.join('\n') : 'the app did not open'}`);
  await t?.context.close();
}

const names = Object.keys(groups).filter((n) => !only || only.includes(n));
for (const n of only ?? []) if (!groups[n]) { console.error(`No group "${n}" (there are: ${Object.keys(groups).join(', ')})`); failures.push(n); }
const t0 = Date.now();
try {
  const together = names.filter((n) => !groups[n].alone);
  const next = async () => { for (let n = together.shift(); n; n = together.shift()) await runGroup(n); };
  await Promise.all([next(), next(), next()]);
  for (const n of names.filter((x) => groups[x].alone)) await runGroup(n);
} finally {
  console.log(failures.length ? `\n${failures.length} of ${checks} UI check(s) failed:\n${failures.join('\n')}` : `\nAll ${checks} UI checks passed`);
  console.log(`${Math.round((Date.now() - t0) / 1000)} s`);
  if (failures.length) process.exitCode = 1;
  await browser.close();
  await server.close();
}
