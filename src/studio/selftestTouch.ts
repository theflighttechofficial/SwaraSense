// In-browser audio checks of the play surface (Phase 17, FEATURES.md F17.5): fingers on every engine, played into an
// offline render of the track's own channel strip, and recordings of them compared with the performance. The last
// checks play live, with the song standing and running.
import { unlockAudio } from '../engine/context';
import { midiToHz } from '../theory/swaras';
import { autoValue } from './compile';
import { buildGraph, renderProject, studioEngine, type StudioGraph } from './engine';
import { libraryKV, memoryKV, setLibraryKV } from './library/kv';
import { importSample } from './library/sampleStore';
import { writeWav } from './library/wav';
import { blankProject, newTrack, type Patch, type Project, type SampleZone } from './model';
import type { Check } from './selftest';
import { partialHz } from './selftestTuning';
import { onStrip, nearestSpot, padRows, placeTouches, slideTime, spotsBetween, strips, type Spot, type Touch } from './surface';
import { prepareTouch, TouchPlayer, TouchStage } from './touch';

const SR = 44100;
const patch = (engine: string, params: Patch['params'] = {}, zones?: SampleZone[]): Patch => ({ id: `test.${engine}`, engine, name: engine, params, ...(zones ? { zones } : {}) });
const SYNTH = patch('synth', { 'osc1.wave': 'triangle', 'env1.a': 0.004, 'env1.s': 1, 'env1.r': 0.08 });

const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const mono = (b: AudioBuffer): Float32Array => { const l = b.getChannelData(0), r = b.getChannelData(1); return Float32Array.from(l, (v, i) => (v + r[i]) / 2); };
const db = (x: Float32Array, from: number, to: number) => {
  let s = 0;
  const a = Math.round(from * SR), b = Math.min(x.length, Math.round(to * SR));
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return 10 * Math.log10(Math.max(1e-12, s / Math.max(1, b - a)));
};
const peakOf = (x: Float32Array) => { let p = 0; for (const v of x) { if (!Number.isFinite(v)) return NaN; p = Math.max(p, Math.abs(v)); } return p; };

/** One beat is one second, Sa is C4, and the track has nothing but its own dry strip. */
function songWith(sound: Patch | string, raga = 'mohanam'): Project {
  const p = blankProject('surface selftest');
  p.bpm = 60; p.ragaId = raga; p.tonicMidi = 60; p.master.comp.on = false;
  const t = newTrack('instrument', 'Hand', 0, typeof sound === 'string' ? sound : undefined);
  if (typeof sound !== 'string') t.patch = sound;
  t.mix.reverb = 0; t.mix.delay = 0;
  p.tracks = [t];
  return p;
}

/** Plays fingers on the track's strip. Comes back: the sound and what was played. */
async function perform(p: Project, sec: number, script: (h: TouchPlayer) => void, steps = false): Promise<{ x: Float32Array; touches: Touch[] }> {
  const t = p.tracks[0], ctx = new OfflineAudioContext(2, Math.ceil(sec * SR), SR), touches: Touch[] = [];
  const g = buildGraph(ctx, p, ctx.destination, { gate: true });
  script(new TouchPlayer(t, { ctx, noise: g.noise, dest: g.strips.get(t.id)!.input, tonicHz: midiToHz(p.tonicMidi), bpm: p.bpm }, (x) => touches.push(x), steps));
  const x = mono(await ctx.startRendering());
  g.dispose();
  return { x, touches };
}

/** The first moment a sound is louder than a twentieth of its peak. */
const onset = (x: Float32Array) => { const thr = peakOf(x) / 20; return x.findIndex((v) => Math.abs(v) > thr) / SR; };

/** Frequency of the partial nearest `f` in 25 ms of sound from second `t` on: how far its phase moves in the last 5 of them. */
function hzAt(x: Float32Array, f: number, t: number): number {
  const n = Math.round(0.02 * SR), hop = Math.round(0.005 * SR), a = Math.round(t * SR);
  const phase = (from: number) => {
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)), ph = (2 * Math.PI * f * (from + i)) / SR, v = (x[from + i] ?? 0) * w; re += v * Math.cos(ph); im -= v * Math.sin(ph); }
    return Math.atan2(im, re);
  };
  let d = phase(a + hop) - phase(a);
  d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
  return f + (d * SR) / (2 * Math.PI * hop);
}

/** Cents between two sounds that should follow the same path, every 10 ms, where both are loud enough to tell. */
function apart(a: Float32Array, b: Float32Array, shift: number, path: (t: number) => number, from: number, to: number): { median: number; worst: number; n: number } {
  const out: number[] = [], loud = Math.max(db(a, from, to), -90);
  for (let t = from; t < to; t += 0.01) {
    if (db(a, t, t + 0.03) < loud - 25 || db(b, t + shift, t + shift + 0.03) < loud - 30) continue;
    const f = midiToHz(path(t + 0.0125));
    out.push(Math.abs(cents(hzAt(a, f, t), hzAt(b, f, t + shift))));
  }
  out.sort((x, y) => x - y);
  return { median: out[out.length >> 1] ?? Infinity, worst: out[out.length - 1] ?? Infinity, n: out.length };
}

export async function touchChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });
  const previous = libraryKV(), kv = memoryKV();
  setLibraryKV(kv);
  const loudest = { peak: 0, name: '' }, quiet: string[] = [], bad: string[] = [];
  const hear = (name: string, x: Float32Array) => {
    const p = peakOf(x);
    if (Number.isNaN(p)) bad.push(name); else if (p < 0.005) quiet.push(name);
    if (p > loudest.peak) { loudest.peak = p; loudest.name = name; }
    return x;
  };
  try {
    const tone = Float32Array.from({ length: 3 * SR }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 220 * i) / SR));
    const { id } = await importSample(writeWav([tone], SR, {}), 'A3.wav', 'audio/wav', { kv });
    const zone: SampleZone = { sample: id, name: 'A3.wav', root: 57, lo: 0, hi: 127, vlo: 1, vhi: 127 };
    const S = padRows(songWith(SYNTH), 0, 1)[0], [sa, ri, ga, pa, dha] = S;

    // 1. a finger sounds its swara, and the next one after a slide, on every kind of engine
    const sounds: [string, Patch][] = [
      ['Synth', SYNTH], ['Organ', patch('organ', { db1: 0, db2: 0, db3: 8, db4: 6 })], ['Violin', patch('bowed', { model: 'violin' })], ['Flute', patch('wind', { model: 'flute' })],
      ['Piano', patch('piano')], ['Electric piano', patch('epiano', { model: 'rhodes' })], ['Plucked string', patch('pluck', { body: 'veena' })], ['Bell', patch('mallet', { model: 'saron' })],
      ['Sampler', patch('sampler', {}, [zone])],
    ];
    const ends: string[] = [], rings = new Set(['Bell']), slow: string[] = [];
    for (const [name, sound] of sounds) {
      const p = songWith(sound);
      await prepareTouch(p, p.tracks[0], { notes: [sa.p, ga.p], pads: [] }, [0.75]);
      const slid = await perform(p, 3.4, (h) => { h.press(1, sa, sa.m, 0.75, 0.1); h.slide(1, ga, ga.m, 0.9, slideTime(4)); h.lift(1, 1.9); });
      const from = await perform(p, 1, (h) => { h.press(1, sa, sa.m, 0.75, 0.1); h.lift(1, 0.95); });
      const to = await perform(p, 2, (h) => { h.press(1, ga, ga.m, 0.75, 0.1); h.lift(1, 1.9); });
      hear(name, slid.x);
      const before = cents(partialHz(slid.x, SR, midiToHz(60), 0.35, 0.85), partialHz(from.x, SR, midiToHz(60), 0.35, 0.85));
      const exact = cents(partialHz(from.x, SR, midiToHz(60), 0.35, 0.85), midiToHz(60));
      const after = cents(partialHz(slid.x, SR, midiToHz(64), 1.15, 1.75), partialHz(to.x, SR, midiToHz(64), 1.15, 1.75));
      const one = slid.touches.length === 1;
      add(`${name}: a finger sounds its swara, and the next one after a slide`, Math.abs(before) < 1 && Math.abs(exact) < 15 && Math.abs(after) < 5 && one,
        `Sa ${exact.toFixed(1)} cents from C4, Ga after the slide ${after.toFixed(1)} cents from Ga played, ${slid.touches.length} touch`);
      const held = db(slid.x, 1.4, 1.85), gone = db(slid.x, 2.9, 3.4);
      if (rings.has(name) ? gone < held - 60 : gone > held - 55) slow.push(name);
      ends.push(`${name} ${(gone - held).toFixed(0)} dB`);
    }

    // 2. the 1.4.0 voices cannot bend: a slide plays the next swara
    for (const voice of ['veena', 'flute']) {
      const p = songWith(voice);
      const { x, touches } = await perform(p, 3.4, (h) => { h.press(1, sa, sa.m, 0.75, 0.1); h.slide(1, ri, 61, 0.9); h.slide(1, ri, 61.6, 1); h.lift(1, 1.9); });
      const plain = (await perform(p, 2, (h) => { h.press(1, sa, sa.m, 0.75, 0.1); h.lift(1, 0.9); h.press(1, ri, ri.m, 0.75, 0.9); h.lift(1, 1.9); })).x;
      hear(`1.4 ${voice}`, x);
      const f = [midiToHz(60), midiToHz(62)], of = (y: Float32Array) => [partialHz(y, SR, f[0], 0.4, 0.8), partialHz(y, SR, f[1], 1.2, 1.7)], want = of(plain), is = of(x).map((v, i) => cents(v, want[i]));
      const held = db(x, 1.2, 1.7), gone = db(x, 2.9, 3.4);
      if (gone > held - 55) slow.push(`1.4 ${voice}`);
      ends.push(`1.4 ${voice} ${(gone - held).toFixed(0)} dB`);
      add(`1.4 ${voice}: a slide plays the next swara as a note of its own`, is.every((c) => Math.abs(c) < 1) && touches.length === 2 && touches.every((t) => t.path.every((q) => q.v === t.path[0].v)),
        `${touches.length} touches, ${is.map((c) => c.toFixed(1)).join(' and ')} cents from Sa and Ri played`);
    }
    add('The sound ends when the finger lifts, and a bell rings on', !slow.length, `a second after the lift: ${ends.join(', ')}`);

    // 3. two fingers bend independently, and lifting one leaves the other
    {
      const p = songWith(SYNTH);
      const { x } = await perform(p, 3, (h) => {
        h.press(1, sa, sa.m, 0.7, 0.1); h.press(2, pa, pa.m, 0.7, 0.2);
        h.slide(2, dha, dha.m, 0.9, 0.1); h.slide(1, ri, ri.m, 1.5, 0.1); h.lift(1, 2);
      });
      hear('Two fingers', x);
      const at = (m: number, a: number, b: number) => cents(partialHz(x, SR, midiToHz(m), a, b), midiToHz(m));
      const got = [at(60, 0.4, 0.8), at(67, 0.4, 0.8), at(60, 1.1, 1.45), at(69, 1.1, 1.45), at(62, 1.65, 1.95), at(69, 1.65, 1.95), at(69, 2.3, 2.9)];
      const left = partialDb(x, 62, 2.3, 2.9) - partialDb(x, 69, 2.3, 2.9);
      add('Two fingers slide independently', got.every((c) => Math.abs(c) < 5) && left < -40, `${got.map((c) => c.toFixed(1)).join(', ')} cents from Sa Pa, Sa Dha, Ri Dha, Dha; the lifted one ${left.toFixed(0)} dB below the other`);
    }

    // 4. an instrument that plays one note at a time: the newest finger, then the one before it again
    {
      const p = songWith(patch('bowed', { model: 'violin', mono: 1, vib: 0 }));
      const { x, touches } = await perform(p, 3, (h) => { h.press(1, sa, sa.m, 0.7, 0.1); h.slide(1, ri, ri.m, 0.5, 0.1); h.press(2, pa, pa.m, 0.7, 1); h.lift(2, 1.7); h.lift(1, 2.4); });
      hear('One at a time', x);
      const at = (m: number, a: number, b: number) => cents(partialHz(x, SR, midiToHz(m), a, b), midiToHz(m));
      const got = [at(60, 0.25, 0.48), at(62, 0.7, 0.98), at(67, 1.2, 1.65), at(62, 1.9, 2.35)];
      const rest = partialDb(x, 62, 1.2, 1.65) - partialDb(x, 67, 1.2, 1.65);
      const placed = placeTouches(p, p.tracks[0].id, touches, [{ from: 0, to: Infinity, beat: 0 }])!, notes = placed.project.tracks[0].regions[0].notes!;
      const again = mono(await renderProject(placed.project, { sampleRate: SR })), shift = onset(again) - onset(x);
      const heard = [[67, 1.2, 1.65], [62, 1.9, 2.35]].map(([m, a, b]) => cents(partialHz(again, SR, midiToHz(m), a + shift, b + shift), midiToHz(m)));
      add('A violin plays the newest finger, then the one before it again', got.every((c) => Math.abs(c) < 8) && rest < -30 && notes.length === 3 && heard.every((c) => Math.abs(c) < 8),
        `${got.map((c) => c.toFixed(1)).join(', ')} cents from Sa Ri Pa Ri; the older finger ${rest.toFixed(0)} dB below; recorded as ${notes.length} notes, ${heard.map((c) => c.toFixed(1)).join(' and ')} cents`);
    }

    // 5. a recording sounds as it was played: a slide, a shake and a long glide on the strip, on a sound of each kind
    let shift: number | null = null; // the song's render starts as the performance did; measured once, on the sharpest start
    // (first, an instrument that glides between joined notes: two fingers, the second before the first is lifted)
    {
      const p = songWith(patch('synth', { ...SYNTH.params, mono: 1, glide: 0.18 }));
      const { x, touches } = await perform(p, 2.4, (h) => { h.press(1, sa, sa.m, 0.7, 0.3); h.press(2, pa, pa.m, 0.7, 1); h.lift(1, 1.15); h.lift(2, 2); });
      const placed = placeTouches(p, p.tracks[0].id, touches, [{ from: 0, to: Infinity, beat: 0 }])!, notes = placed.project.tracks[0].regions[0].notes!;
      const again = mono(await renderProject(placed.project, { sampleRate: SR })), late = onset(again) - onset(x);
      const at = [1.03, 1.07, 1.11, 1.15, 1.3], path = (t: number) => 60 + 7 * Math.min(1, (t + 0.0125 - 1) / 0.18);
      const live = at.map((t) => hzAt(x, midiToHz(path(t)), t)), off = at.map((t, i) => cents(hzAt(again, midiToHz(path(t)), t + late), live[i]));
      add('A glide from one finger to the next is heard again', notes.length === 2 && cents(live[0], midiToHz(67)) < -300 && off.every((c) => Math.abs(c) < 20),
        `${live.map((f) => (69 + 12 * Math.log2(f / 440)).toFixed(1)).join(', ')} as played; the recording ${off.map((c) => c.toFixed(1)).join(', ')} cents from it`);
    }
    for (const [name, sound] of [['synth', SYNTH], ['violin', patch('bowed', { model: 'violin', vib: 0 })], ['plucked string', patch('pluck', { body: 'veena' })]] as [string, Patch][]) {
      const p = songWith(sound, 'kalyani'), [s] = strips(p, 0, 1), near = (m: number) => nearestSpot(s.frets, m);
      await prepareTouch(p, p.tracks[0], { notes: spotsBetween(p, 58, 74).map((q) => q.p), pads: [] }, [0.8]);
      const X = (m: number) => (m - s.lo) / (s.hi - s.lo);
      // where the finger is, 60 times a second: rests, shakes between two swaras, glides up
      const xAt = (t: number) => (t < 0.4 ? X(64) : t < 1.6 ? X(65) + (X(66) - X(64)) * 0.5 * -Math.cos((t - 0.4) * 2 * Math.PI * 4) : t < 1.9 ? X(64) + ((X(71) - X(64)) * (t - 1.6)) / 0.3 : X(71));
      const { x, touches } = await perform(p, 3.2, (h) => {
        const pitch = onStrip(s, X(64), 0.5);
        h.press(1, near(pitch(X(64))), pitch(X(64)), 0.8, 0.3);
        for (let t = 1 / 60; t < 2.2; t += 1 / 60) { const m = pitch(xAt(t)); h.slide(1, near(m), m, 0.3 + t); }
        h.lift(1, 2.6);
      });
      hear(`A glide on a ${name}`, x);
      const placed = placeTouches(p, p.tracks[0].id, touches, [{ from: 0, to: Infinity, beat: 0 }])!, n = placed.project.tracks[0].regions[0].notes![0];
      const again = hear(`The recording of a ${name}`, mono(await renderProject(placed.project, { sampleRate: SR })));
      shift ??= onset(again) - onset(x);
      const d = apart(x, again, shift, (t) => autoValue(touches[0].path, t - 0.012, 60), 0.4, 2.5);
      add(`A recorded glide on a ${name} sounds as it was played`, d.worst < 25 && d.n > 100, `${d.n} moments, median ${d.median.toFixed(1)}, worst ${d.worst.toFixed(1)} cents, ${(shift * 1000).toFixed(1)} ms; one note with a curve of ${n.g?.kind === 'curve' ? n.g.curve?.length : 0} points`);
    }

    // 6. drums, and vibrato from moving up and down
    {
      const p = songWith(SYNTH), kit = newTrack('drums', 'Kit', 0);
      kit.patch = patch('drumkit', { kit: 'studio' }); kit.mix.reverb = 0;
      p.tracks = [kit];
      await prepareTouch(p, kit, { notes: [], pads: ['kick', 'snare'] }, [0.8]);
      const { x, touches } = await perform(p, 1.5, (h) => { h.hit('kick', 0.8, 0.1); h.hit('snare', 0.8, 0.6); });
      hear('Drum pads', x);
      add('Drum pads play the kit', db(x, 0.1, 0.25) > -45 && db(x, 0.6, 0.75) > -45 && touches.map((t) => t.pad).join() === 'kick,snare', `kick ${db(x, 0.1, 0.25).toFixed(0)} dB, snare ${db(x, 0.6, 0.75).toFixed(0)} dB`);
      const v = songWith(patch('wind', { model: 'flute', vib: 0 }));
      const wide = async (sway: number) => {
        const y = (await perform(v, 2, (h) => { h.press(1, sa, sa.m, 0.7, 0.1); if (sway) h.sway(1, sway, 0.3); h.lift(1, 1.9); })).x;
        const f = Array.from({ length: 100 }, (_, i) => cents(hzAt(y, midiToHz(60), 0.6 + i * 0.01), midiToHz(60)));
        return (Math.max(...f) - Math.min(...f)) / 2;
      };
      const [still, half, full] = [await wide(0), await wide(0.5), await wide(1)];
      add('Moving up or down adds vibrato', still < 3 && half > 7 && full > half * 1.6, `${still.toFixed(1)}, ${half.toFixed(1)} and ${full.toFixed(1)} cents either way at none, half and all of it`);
    }
    add('Nothing under a finger is silent, broken or too loud', !quiet.length && !bad.length && loudest.peak <= 1, `loudest ${loudest.peak.toFixed(2)} (${loudest.name})${quiet.length ? `; silent: ${quiet.join(', ')}` : ''}${bad.length ? `; NaN: ${bad.join(', ')}` : ''}`);

    out.push(...await liveHand(sa, ga));
  } finally {
    setLibraryKV(previous);
  }
  return out;
}

/** Level of one partial. */
function partialDb(x: Float32Array, midi: number, from: number, to: number): number {
  const f = midiToHz(midi), a = Math.round(from * SR), n = Math.round((to - from) * SR);
  let re = 0, im = 0;
  for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)), ph = (2 * Math.PI * f * i) / SR; re += x[a + i] * w * Math.cos(ph); im -= x[a + i] * w * Math.sin(ph); }
  return 20 * Math.log10(Math.max(1e-9, (4 * Math.hypot(re, im)) / n / 2));
}

/** The same fingers live: on the surface's own graph while the song stands, through the song's strip while it plays. */
async function liveHand(sa: Spot, ga: Spot): Promise<Check[]> {
  const ctx = await unlockAudio(), p = songWith(SYNTH), t = p.tracks[0], touches: Touch[] = [];
  const stage = new TouchStage((x) => touches.push(x));
  const wait = (sec: number) => new Promise((r) => setTimeout(r, sec * 1000));
  const meter = ctx.createAnalyser(), buf = new Float32Array(meter.fftSize);
  const level = (from: AudioNode) => { from.connect(meter); return async () => { await wait(0.25); meter.getFloatTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v)); return m; }; };
  const ready = () => stage.ready(p, t, false);
  try {
    ready();
    // the sound device fades in when it is opened
    while (ctx.currentTime < 0.5) await wait(0.05);
    const own = level((stage as unknown as { own: StudioGraph }).own.master);
    stage.press(1, sa, sa.m, 0.8);
    const alone = await own();
    stage.slide(1, ga, ga.m, 0.1); stage.lift(1); await wait(0.3);
    const lifted = await own();
    studioEngine.setProject(p);
    studioEngine.runOn(true);
    await studioEngine.play(0);
    ready();
    const inSong = level(studioEngine.playingGraph!.strips.get(t.id)!.vca);
    stage.press(2, sa, sa.m, 0.8);
    const heard = await inSong(), master = studioEngine.levels().master;
    await wait(4.2); // the song, a bar of nothing, has long ended
    const on = studioEngine.playing && studioEngine.position > 4;
    studioEngine.stop(); studioEngine.runOn(false); ready();
    stage.press(3, sa, sa.m, 0.8);
    const back = await own();
    return [
      { name: 'Live: a finger is heard, and its sound ends with it', ok: alone > 0.02 && lifted < 0.002, detail: `peak ${alone.toFixed(3)}, after the lift ${lifted.toFixed(4)}` },
      { name: 'Live: while the song plays a finger sounds through its track', ok: heard > 0.02 && master > 0.01, detail: `peak ${heard.toFixed(3)} at the track, ${master.toFixed(3)} at the master` },
      { name: 'Live: the song goes on past its end while the surface records', ok: on, detail: `beat ${studioEngine.position.toFixed(1)} after stopping` },
      { name: 'Live: when the song stops its fingers are let go, and the next one is heard', ok: back > 0.02 && touches.length === 2 && touches.every((x) => Number.isFinite(x.off) && x.off > x.on), detail: `peak ${back.toFixed(3)}, ${touches.length} touches kept` },
    ];
  } finally {
    studioEngine.stop(); studioEngine.runOn(false);
    stage.dispose();
  }
}
