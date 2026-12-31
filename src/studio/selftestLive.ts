// In-browser checks of live loops (Phase 17): a performance is played by taps, captured, and compared with the offline
// render of the arrangement written from it; what plays ends where its track changes; edits made while playing are heard.
import { unlockAudio } from '../engine/context';
import { PROFILE_BY_ID } from '../compose/styles';
import { putClip } from './clips';
import { studioEngine, renderProject } from './engine';
import { encodeWavPcm } from './exporter';
import { projectFromProfile } from './fromProfile';
import { hasContent, writtenSet } from './live';
import { blankProject, newTrack, type Patch, type Project, type Track } from './model';
import { sectionsOf } from './sections';
import { useStudio } from './store';
import { wireEngine } from './ui/hooks';
import { discardLive, stopLiveTracks, tapLive, tapLiveScene, useLive } from './ui/liveStore';
import { capture, captureLive } from './selftestCapture';
import type { Check } from './selftest';

const level = (x: Float32Array, from: number, to: number) => {
  let s = 0;
  const a = Math.max(0, Math.round(from)), b = Math.min(x.length, Math.round(to));
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return 10 * Math.log10(Math.max(1e-12, s / Math.max(1, b - a)));
};
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? Infinity;

/** Starts a performance with `first`, and does each of `later` when it has come to that beat. */
async function perform(first: () => void, later: [number, () => void][]): Promise<void> {
  first();
  await new Promise<void>((done, fail) => {
    const t0 = Date.now();
    const id = setInterval(() => {
      if (useLive.getState().status === 'playing') { clearInterval(id); done(); } else if (Date.now() - t0 > 60000) { clearInterval(id); fail(new Error('the live loops did not start')); }
    }, 5);
  });
  const todo = [...later];
  const id = setInterval(() => {
    if (!studioEngine.live) { clearInterval(id); return; }
    while (todo.length && studioEngine.beat >= todo[0][0]) todo.shift()![1]();
  }, 10);
}

const sound = (engine: string, params: Patch['params'] = {}): Patch => ({ id: `test.${engine}`, engine, name: engine, params });

export async function liveChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });
  const ctx = await unlockAudio(), sr = ctx.sampleRate;
  wireEngine();
  const load = (p: Project) => { discardLive(); useStudio.getState().load(p); };

  // 1. what is written to the timeline sounds like what was played
  {
    const p = projectFromProfile(PROFILE_BY_ID.folkOrchestral80s, { raga: 'mohanam', seed: 5, bpm: 120 });
    load(p);
    useLive.setState({ quantise: 'bar' });
    const secs = sectionsOf(p), cell = (k: number) => ({ from: secs[k].start, to: secs[k].end });
    const busy = (k: number) => p.tracks.filter((t) => hasContent(t, secs[k].start, secs[k].end)).length;
    const [a, b] = secs.map((_, k) => k).sort((x, y) => busy(y) - busy(x) || x - y);
    const lead = p.tracks.find((t) => t.kind === 'instrument' && hasContent(t, secs[a].start, secs[a].end) && hasContent(t, secs[b].start, secs[b].end))!;
    const cap = await capture(() => perform(() => tapLiveScene(a), [
      [2.6, () => tapLive(lead.id, cell(b))], // one track goes ahead on beat 4
      [6.9, () => tapLiveScene(b)], // the others on beat 8
      [10.8, () => tapLive(p.tracks[1].id, null)], // one stops on beat 12
      [14.7, () => tapLiveScene(a)],
    ]), 10.4, (g) => [g.master]);
    const { set, length } = useLive.getState();
    const w = writtenSet(p, set, length);
    const ref = await renderProject(w, { sampleRate: sr, tail: 0.5 });
    const x = cap.x[0], y = ref.getChannelData(0), win = Math.round(0.05 * sr), n = Math.floor((9.8 * sr) / win);
    // line up on the levels, within 20 ms of where the engine says beat 0 is
    const want = Array.from({ length: n }, (_, k) => level(y, k * win, (k + 1) * win));
    let best = { lag: 0, err: Infinity };
    for (let d = -0.02 * sr; d <= 0.02 * sr; d += 24) {
      const lag = Math.round(cap.start + d);
      if (lag < 0) continue;
      let err = 0;
      for (let k = 4; k < n; k++) err += Math.abs(level(x, lag + k * win, lag + (k + 1) * win) - want[k]);
      if (err < best.err) best = { lag, err };
    }
    const off = want.map((v, k) => Math.abs(level(x, best.lag + k * win, best.lag + (k + 1) * win) - v)).slice(4);
    const near = off.filter((d) => d <= 1).length;
    const changes = [...new Set(Object.values(set).flat().map((l) => l.at))].sort((q, r) => q - r);
    add('A performance and the arrangement written from it sound the same', changes.join() === '0,4,8,12,16' && w.lengthBeats >= 20 && near >= off.length * 0.95 && median(off) < 0.2,
      `changes on beats ${changes.join(', ')}; ${near} of ${off.length} windows of 50 ms within 1 dB (median ${median(off).toFixed(2)} dB, worst ${Math.max(...off).toFixed(2)}); ${(((best.lag - cap.start) / sr) * 1000).toFixed(1)} ms apart`);
    discardLive();
  }

  // 2. what a track plays ends where the track changes, on every kind of instrument; what rings by itself goes on
  {
    const p = blankProject('live');
    p.bpm = 120;
    const id = 'selftest-live-clip';
    const tone = Float32Array.from({ length: 10 * 44100 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / 44100));
    await putClip(id, encodeWavPcm([tone], 44100, { bits: 16 }));
    const track = (name: string, patch: Patch | null, legacy?: string): Track => {
      const t = newTrack('instrument', name, 0, legacy);
      if (patch) t.patch = patch; else delete t.patch;
      t.regions = [{ id: `r-${name}`, name: '', start: 0, length: 16, notes: [{ t: 0, d: 16, p: 57, v: 0.8 }] }];
      return t;
    };
    const audio = newTrack('audio', 'audio clip', 0);
    audio.regions = [{ id: 'r-audio', name: '', start: 0, length: 16, audio: { clipId: id, offset: 0, duration: 10, gain: 1, fadeIn: 0, fadeOut: 0 } }];
    const bell = track('bell', sound('mallet', { model: 'bell' }));
    bell.regions[0].notes = [{ t: 3.5, d: 0.25, p: 81, v: 0.8 }];
    p.tracks = [
      track('synth', sound('synth', { 'osc1.wave': 'saw', 'env.r': 0.1 })), track('organ', sound('organ', { db1: 0, db2: 0, db3: 8, db4: 6 })), track('cello', sound('bowed', { model: 'cello' })),
      track('flute', sound('wind', { model: 'flute' })), track('guide voice', sound('wind', { model: 'guide' })), track('piano', sound('piano')), track('1.4.0 strings', null, 'strings'), track('1.4.0 harmonium', null, 'harmonium'), audio, bell,
    ];
    load(p);
    useLive.setState({ quantise: 'bar' });
    const cap = await capture(() => perform(() => tapLiveScene(0), [[2.8, stopLiveTracks]]), 4, (g) => p.tracks.map((t) => g.strips.get(t.id)!.input));
    discardLive();
    const at = (beat: number) => cap.start + beat * 0.5 * sr;
    const rows = p.tracks.map((t, i) => ({ name: t.name, before: level(cap.x[i], at(3.1), at(3.95)), held: level(cap.x[i], at(3.95) - 0.03 * sr, at(3.95)), after: level(cap.x[i], at(4) + 0.8 * sr, at(4) + 1 * sr) }));
    const held = rows.slice(0, -1), ring = rows[rows.length - 1];
    add('What plays ends at a change, on every kind of instrument', held.every((r) => r.held > -60 && r.after < r.held - 40), held.map((r) => `${r.name} ${r.held.toFixed(0)} to ${r.after.toFixed(0)} dB`).join(', '));
    add('What rings by itself rings on', ring.after > -70 && ring.after > ring.held - 45, `bell ${ring.held.toFixed(0)} dB, 0.9 s after the change ${ring.after.toFixed(0)} dB`);
  }

  // 3. while they play the song's own transport stands still, and nothing else can take the engine
  {
    const p = blankProject('live');
    p.tracks[0].regions = [{ id: 'r', name: '', start: 0, length: 16, notes: [{ t: 0, d: 1, p: 60, v: 0.7 }] }];
    load(p);
    studioEngine.seek(5);
    await perform(() => tapLiveScene(0), []);
    await new Promise((r) => setTimeout(r, 300));
    studioEngine.seek(9);
    await studioEngine.play(2);
    const during = { pos: studioEngine.position, beat: studioEngine.beat, live: !!studioEngine.live, said: '' };
    await studioEngine.startRecording([{ trackId: p.tracks[0].id }], 0, false).catch((e: Error) => { during.said = e.message; });
    studioEngine.pause();
    const after = { live: !!studioEngine.live, playing: studioEngine.playing, pos: studioEngine.position, song: studioEngine.loaded === useStudio.getState().project };
    discardLive();
    add('The song waits where it was while live loops play', during.pos === 5 && during.live && during.beat > 0.3 && /Live loops are playing/.test(during.said) && !after.live && !after.playing && after.pos === 5 && after.song,
      `playhead ${during.pos}, live beat ${during.beat.toFixed(1)}; recording: "${during.said}"; afterwards at ${after.pos} with the song in the engine`);
  }

  // 4. a note that is added while the song plays is heard in the same pass, before the next one that was known
  {
    const p = blankProject('live');
    p.bpm = 120;
    const t = newTrack('instrument', 'Synth', 0);
    t.patch = sound('synth', { 'osc1.wave': 'saw', 'env.r': 0.05 });
    const note = (b: number) => ({ t: b, d: 0.5, p: 60, v: 0.8 });
    const withNotes = (at: number[]): Project => ({ ...p, tracks: [{ ...t, regions: [{ id: 'r', name: '', start: 0, length: 16, notes: at.map(note) }] }] });
    setTimeout(() => studioEngine.setProject(withNotes([0, 4, 12])), 1300);
    const cap = await captureLive(withNotes([0, 12]), 3, (g) => g.strips.get(t.id)!.input);
    const at = (beat: number) => cap.start + beat * 0.5 * sr;
    const before = level(cap.x[0], at(3), at(3.9)), there = level(cap.x[0], at(4.05), at(4.45));
    add('A note added while the song plays is heard in the same pass', there > -45 && there > before + 30, `beat 3 ${before.toFixed(0)} dB, the new note on beat 4 ${there.toFixed(0)} dB`);
  }
  useStudio.getState().load(blankProject());
  return out;
}
