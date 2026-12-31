// In-browser audio checks for the sampler and the sound library (part of `npm run test:audio`). Test samples are
// generated here and stored in a temporary in-memory library, so the user's own library is never touched (except
// the IndexedDB round trip, which uses its own throwaway database).
import { renderProject } from './engine';
import { estimatePitch, rms } from './instruments/dsp';
import { blankProject, newTrack, type Patch, type Project, type SampleZone, type StudioHit, type StudioNote } from './model';
import { writeWav } from './library/wav';
import { idbKV, libraryKV, memoryKV, setLibraryKV, type KV } from './library/kv';
import { clearDecoded, deleteSampleData, importSample, loadSample, sampleBytes } from './library/sampleStore';
import { detectRoot } from './library/pitch';
import { buildPack } from './library/packs';
import { validatePreset } from './library/presetIO';
import { initLibrary, installPack, removePack, useLibrary } from './library/library';
import type { Check } from './selftest';

const SR = 44100;

/** A harmonic tone (three partials) with a short fade in, as one channel. */
function tone(hz: number, sec: number, amp = 0.5, partials = [1, 0.5, 0.25]): Float32Array {
  const n = Math.round(sec * SR);
  return Float32Array.from({ length: n }, (_, i) => {
    let v = 0;
    partials.forEach((a, k) => { v += a * Math.sin((2 * Math.PI * hz * (k + 1) * i) / SR); });
    return (amp * v * Math.min(1, i / 200)) / partials.reduce((s, a) => s + a, 0);
  });
}

function noise(sec: number, decay: number, seed = 7): Float32Array {
  let s = seed;
  return Float32Array.from({ length: Math.round(sec * SR) }, (_, i) => {
    s = (s * 16807) % 2147483647;
    return (s / 2147483647 - 0.5) * 0.8 * Math.exp(-i / (decay * SR));
  });
}

function project(kind: 'instrument' | 'drums', patch: Patch, notes: StudioNote[] = [], hits: StudioHit[] = []): Project {
  const p = blankProject('sampler selftest');
  p.bpm = 120;
  p.master.comp.on = false;
  const t = newTrack(kind, 'Sampler', 0);
  t.patch = patch;
  t.mix.reverb = 0;
  t.regions = [{ id: 'r', name: '', start: 0, length: 16, ...(notes.length ? { notes } : {}), ...(hits.length ? { hits } : {}) }];
  p.tracks = [t];
  return p;
}

const sampler = (zones: SampleZone[], params: Patch['params'] = {}): Patch => ({ id: 'test.sampler', engine: 'sampler', name: 'Sampler', params, zones });
const full = (sample: string, root: number, extra: Partial<SampleZone> = {}): SampleZone => ({ sample, name: sample, root, lo: 0, hi: 127, vlo: 1, vhi: 127, ...extra });

function channel(buf: AudioBuffer, c = 0): Float32Array {
  return buf.getChannelData(Math.min(c, buf.numberOfChannels - 1));
}

function mono(buf: AudioBuffer): Float32Array {
  const a = channel(buf, 0), b = channel(buf, 1);
  return Float32Array.from(a, (v, i) => (v + b[i]) / 2);
}

const cents = (f: number, ref: number) => 1200 * Math.log2(f / ref);

function peakOf(x: Float32Array): number {
  let m = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > m) m = a; }
  return m;
}
const hzOf = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const sec = (s: number) => Math.round(s * SR);

/** First and last sample above a threshold (seconds). */
function span(x: Float32Array, sr: number, thr: number): [number, number] {
  let a = -1, b = -1;
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > thr) { if (a < 0) a = i; b = i; }
  return [a / sr, b / sr];
}

/** High-frequency share: RMS of the first difference over RMS (a cheap brightness measure). */
function brightness(x: Float32Array, from: number, to: number): number {
  let d = 0, s = 0;
  for (let i = from + 1; i < to; i++) { d += (x[i] - x[i - 1]) ** 2; s += x[i] ** 2; }
  return Math.sqrt(d / Math.max(1e-12, s));
}

async function recordCompressed(): Promise<{ bytes: Uint8Array; type: string } | null> {
  if (typeof MediaRecorder === 'undefined') return null;
  const type = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
  if (!type) return null;
  const ctx = new AudioContext({ sampleRate: 48000 });
  await ctx.resume();
  const osc = ctx.createOscillator();
  osc.frequency.value = 440;
  const g = ctx.createGain();
  g.gain.value = 0.3;
  const dest = ctx.createMediaStreamDestination();
  osc.connect(g).connect(dest);
  osc.start();
  const rec = new MediaRecorder(dest.stream, { mimeType: type });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise<void>((r) => { rec.onstop = () => r(); });
  rec.start();
  // timed on the audio clock, not the wall clock: on a busy machine the stream starts late
  for (const t0 = ctx.currentTime; ctx.currentTime < t0 + 2;) await new Promise((r) => setTimeout(r, 50));
  rec.stop();
  await stopped;
  osc.stop();
  await ctx.close();
  return { bytes: new Uint8Array(await new Blob(chunks, { type }).arrayBuffer()), type };
}

export async function samplerChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });
  const previous = libraryKV();
  const kv: KV = memoryKV();
  setLibraryKV(kv);
  try {
    const put = async (name: string, channels: Float32Array[], opts: Parameters<typeof writeWav>[2] = {}) =>
      (await importSample(writeWav(channels, SR, opts), name, 'audio/wav', { kv })).id;
    const a3 = await put('A3.wav', [tone(220, 1.5)]);

    // 1. pitch across the keyboard from one sample (A3), through the full Studio graph in an OfflineAudioContext
    {
      const errs: string[] = [];
      for (const midi of [45, 57, 64, 69, 76]) {
        const b = await renderProject(project('instrument', sampler([full(a3, 57)]), [{ t: 0, d: 1.5, p: midi, v: 0.8 }]), { tail: 0.2 });
        const f = estimatePitch(mono(b), b.sampleRate, 40, 2000, 0.1, 0.2);
        const dev = cents(f, hzOf(midi));
        if (!(Math.abs(dev) < 15)) errs.push(`${midi}: ${f.toFixed(1)} Hz (${dev.toFixed(1)} c)`);
      }
      add('Sampler plays in tune across the keyboard', !errs.length, errs.length ? errs.join('; ') : 'one A3 sample played at 5 keys, all within 15 cents');
    }

    // 2. trimmed playback length follows buffer time: 0.5 s of sample an octave up lasts 0.25 s
    {
      const b = await renderProject(project('instrument', sampler([full(a3, 57, { start: 0.2, end: 0.7 })], { oneshot: 1, 'amp.a': 0.001 }), [{ t: 0, d: 4, p: 69, v: 0.9 }]), { tail: 0.5 });
      const [s0, s1] = span(mono(b), b.sampleRate, 0.01);
      const len = s1 - s0;
      add('Sample start and end markers trim playback', Math.abs(len - 0.25) < 0.015, `audible for ${(len * 1000).toFixed(1)} ms (0.5 s of sample one octave up: want 250 ms)`);
    }

    // 3. a sustain loop keeps a held note going past the end of the sample
    {
      const short = await put('loopme.wav', [tone(220, 0.5)]);
      const z = full(short, 57, { loop: true, loopStart: 0.1, loopEnd: 0.4 });
      const held = await renderProject(project('instrument', sampler([z]), [{ t: 0, d: 4, p: 57, v: 0.8 }]), { tail: 0.3 });
      const plain = await renderProject(project('instrument', sampler([{ ...z, loop: undefined }]), [{ t: 0, d: 4, p: 57, v: 0.8 }]), { tail: 0.3 });
      const early = rms(mono(held), sec(0.15), sec(0.35)), late = rms(mono(held), sec(1.4), sec(1.6)), none = rms(mono(plain), sec(1.4), sec(1.6));
      add('Loop points sustain a held note', late > early * 0.7 && none < early * 0.01, `1.5 s into a 0.5 s sample: ${(late / early * 100).toFixed(0)}% level with the loop, ${(none / early * 100).toFixed(1)}% without`);
    }

    // 4. velocity zones: soft and hard notes on the same key play different samples
    {
      const e4 = await put('E4.wav', [tone(330, 1.5)]);
      const zones = [full(a3, 57, { vhi: 63 }), full(e4, 57, { vlo: 64 })];
      const soft = await renderProject(project('instrument', sampler(zones), [{ t: 0, d: 1, p: 57, v: 0.3 }]), { tail: 0.2 });
      const hard = await renderProject(project('instrument', sampler(zones), [{ t: 0, d: 1, p: 57, v: 0.9 }]), { tail: 0.2 });
      const fs = estimatePitch(mono(soft), SR, 40, 2000, 0.1, 0.2), fh = estimatePitch(mono(hard), SR, 40, 2000, 0.1, 0.2);
      add('Velocity zones pick the layer', Math.abs(cents(fs, 220)) < 15 && Math.abs(cents(fh, 330)) < 15, `soft ${fs.toFixed(1)} Hz (want 220), hard ${fh.toFixed(1)} Hz (want 330)`);
    }

    // 5. round robin: overlapping zones take turns
    {
      const cs4 = await put('rr2.wav', [tone(277.18, 1.5)]);
      const zones = [full(a3, 57), full(cs4, 57)];
      const b = await renderProject(project('instrument', sampler(zones), [{ t: 0, d: 1, p: 57, v: 0.8 }, { t: 2, d: 1, p: 57, v: 0.8 }]), { tail: 0.2 });
      const x = mono(b);
      const f1 = estimatePitch(x, SR, 40, 2000, 0.1, 0.2), f2 = estimatePitch(x, SR, 40, 2000, 1.1, 0.2);
      const got = [f1, f2].map((f) => (Math.abs(cents(f, 220)) < 15 ? 'A' : Math.abs(cents(f, 277.18)) < 15 ? 'B' : '?')).join('');
      add('Round robins alternate', got === 'AB' || got === 'BA', `first note ${f1.toFixed(1)} Hz, second ${f2.toFixed(1)} Hz`);
    }

    // 6. pitch tracking off: every key plays the recorded pitch
    {
      const b = await renderProject(project('instrument', sampler([full(a3, 57, { track: false })]), [{ t: 0, d: 1, p: 69, v: 0.8 }]), { tail: 0.2 });
      const f = estimatePitch(mono(b), SR, 40, 2000, 0.1, 0.2);
      add('Fixed-pitch zones ignore the key', Math.abs(cents(f, 220)) < 15, `key A4 played ${f.toFixed(1)} Hz (recorded 220 Hz)`);
    }

    // 7. gain and normalisation
    {
      const q = tone(220, 1, 0.125);
      const qPeak = peakOf(q);
      const quiet = await put('quiet.wav', [q]);
      const lvl = async (z: SampleZone) => rms(mono(await renderProject(project('instrument', sampler([z]), [{ t: 0, d: 1, p: 57, v: 0.8 }]), { tail: 0.2 })), sec(0.1), sec(0.4));
      const base = await lvl(full(quiet, 57, { gain: -6 })), down = await lvl(full(quiet, 57, { gain: -12 })), norm = await lvl(full(quiet, 57, { gain: -12, normalize: true }));
      const dg = 20 * Math.log10(down / base), dn = 20 * Math.log10(norm / down);
      const want = 20 * Math.log10(1 / qPeak);
      add('Zone gain and normalise change the level', Math.abs(dg + 6) < 0.5 && Math.abs(dn - want) < 0.5, `-6 dB step measured ${dg.toFixed(2)} dB; normalise (sample peak ${qPeak.toFixed(3)}) added ${dn.toFixed(2)} dB (want ${want.toFixed(2)})`);
    }

    // 8. pan and mono downmix
    {
      const st = await put('left-only.wav', [tone(220, 1), new Float32Array(SR)]);
      const lr = async (z: SampleZone) => {
        const b = await renderProject(project('instrument', sampler([z]), [{ t: 0, d: 1, p: 57, v: 0.8 }]), { tail: 0.2 });
        return [rms(channel(b, 0), sec(0.1), sec(0.4)), rms(channel(b, 1), sec(0.1), sec(0.4))];
      };
      const [l1, r1] = await lr(full(st, 57));
      const [l2, r2] = await lr(full(st, 57, { mono: true }));
      const [l3, r3] = await lr(full(a3, 57, { pan: -1 }));
      add('Stereo samples stay stereo; mono downmixes', r1 < l1 * 0.05 && Math.abs(l2 - r2) < l2 * 0.05, `stereo L ${l1.toFixed(3)} R ${r1.toFixed(3)}; mono L ${l2.toFixed(3)} R ${r2.toFixed(3)}`);
      add('Zone pan moves the sound', r3 < l3 * 0.05, `pan hard left: L ${l3.toFixed(3)}, R ${r3.toFixed(3)}`);
    }

    // 9. filter with envelope: a low-pass darkens the sound
    {
      const saw = await put('saw.wav', [tone(220, 1, 0.5, Array.from({ length: 40 }, (_, k) => 1 / (k + 1)))]);
      const bright = async (params: Patch['params']) => {
        const b = await renderProject(project('instrument', sampler([full(saw, 57)], params), [{ t: 0, d: 1, p: 57, v: 0.8 }]), { tail: 0.2 });
        return brightness(mono(b), sec(0.1), sec(0.4));
      };
      const open = await bright({}), lp = await bright({ 'filter.type': 'lp24', 'filter.cutoff': 400 });
      add('Sampler filter darkens the sound', lp < open * 0.5, `brightness ${open.toFixed(3)} open, ${lp.toFixed(3)} with a 400 Hz low-pass`);
    }

    // 10. choke groups: a closed hat cuts the open hat off on a sampled kit
    {
      const oh = await put('open hat.wav', [noise(1, 0.4)]);
      const ch = await put('closed hat.wav', [noise(0.1, 0.03, 11)]);
      const kit = sampler([
        { sample: ch, name: 'closed hat', root: 42, lo: 42, hi: 42, vlo: 1, vhi: 127, track: false, pad: 'hat', choke: 'hh' },
        { sample: oh, name: 'open hat', root: 46, lo: 46, hi: 46, vlo: 1, vhi: 127, track: false, pad: 'ohat', choke: 'hh' },
      ]);
      const open = await renderProject(project('drums', kit, [], [{ t: 0, s: 'ohat', v: 0.9 }]), { tail: 1 });
      const choked = await renderProject(project('drums', kit, [], [{ t: 0, s: 'ohat', v: 0.9 }, { t: 0.5, s: 'hat', v: 0.5 }]), { tail: 1 });
      const a = rms(mono(open), sec(0.6), sec(0.9)), b = rms(mono(choked), sec(0.6), sec(0.9));
      add('Sampled hi-hats choke each other', b < a * 0.1, `open tail ${a.toFixed(4)}, choked ${b.toFixed(4)}`);
      // a hit the kit has no pad for plays the stand-in the factory kits use (tambourine -> shaker), or nothing
      const shaker = sampler([{ sample: ch, name: 'shaker', root: 70, lo: 70, hi: 70, vlo: 1, vhi: 127, track: false, pad: 'shaker' }]);
      const sub = await renderProject(project('drums', shaker, [], [{ t: 0, s: 'tamb', v: 0.9 }]), { tail: 0.3 });
      const none = await renderProject(project('drums', shaker, [], [{ t: 0, s: 'kick', v: 0.9 }]), { tail: 0.3 });
      const ps = peakOf(mono(sub)), pn = peakOf(mono(none));
      add('Sampled kits use stand-in pads like the factory kits', ps > 0.01 && pn < 1e-4, `tambourine hit on a shaker-only kit: peak ${ps.toFixed(3)}; kick (no stand-in): peak ${pn.toExponential(1)}`);
    }

    // 11. a missing sample is silent and does not break the render
    {
      const b = await renderProject(project('instrument', sampler([full('smp_00000000000000000000000000000000', 57)]), [{ t: 0, d: 1, p: 57, v: 0.8 }]), { tail: 0.2 });
      const x = mono(b);
      const finite = x.every(Number.isFinite), peak = peakOf(x);
      add('Missing samples are silent, not an error', finite && peak < 1e-4, `peak ${peak.toExponential(1)}, ${b.duration.toFixed(2)} s rendered`);
    }

    // 12. compressed files (Opus) go through the browser decoder
    {
      const rec = await recordCompressed().catch(() => null);
      if (!rec) add('Compressed audio imports (Opus)', true, 'not tested: this browser cannot encode a test file');
      else {
        // a recording the decoder refuses is this check failing, not a reason to abort every later check
        try {
          const meta = await importSample(rec.bytes, rec.type.includes('ogg') ? 'tone.ogg' : 'tone.webm', rec.type, { kv });
          const buf = await loadSample(meta.id, kv);
          const g = buf ? detectRoot(buf.getChannelData(0), buf.sampleRate) : null;
          add('Compressed audio imports (Opus)', !!buf && meta.duration > 0.8 && g?.midi === 69, `${rec.type}: ${(rec.bytes.length / 1024).toFixed(0)} kB, ${meta.duration.toFixed(2)} s at ${meta.sampleRate} Hz, root ${g ? g.midi : 'none'} (want 69)`);
        } catch (e) {
          add('Compressed audio imports (Opus)', false, `${rec.type}: ${(rec.bytes.length / 1024).toFixed(0)} kB recorded, import failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }

    // 13. IndexedDB: a stored sample survives losing the decoded copy, and deleting it removes it
    {
      const db = idbKV('swarasense-selftest');
      const wav = writeWav([tone(440, 0.3)], SR, { root: 69, loop: { start: 1000, end: 9000 } });
      const meta = await importSample(wav, 'stored.wav', 'audio/wav', { kv: db });
      clearDecoded();
      const buf = await loadSample(meta.id, db);
      const bytes = await sampleBytes(meta.id, db);
      await deleteSampleData(meta.id, db);
      const gone = await sampleBytes(meta.id, db);
      const ok = !!buf && buf.length === Math.round(0.3 * SR) && bytes?.length === wav.length && gone === null && meta.root === 69 && Math.abs((meta.loop?.start ?? 0) - 1000 / SR) < 1e-6;
      add('Samples are stored in IndexedDB', ok, `${bytes?.length ?? 0} bytes stored, ${buf?.length ?? 0} frames decoded after a cache clear, root ${meta.root}, ${gone === null ? 'deleted' : 'NOT deleted'}`);
      indexedDB.deleteDatabase('swarasense-selftest');
    }

    // 14. sound packs in the browser: build, install, remove (hashes checked with Web Crypto)
    {
      const wav = writeWav([tone(330, 0.4)], SR);
      const id = (await importSample(wav, 'E4.wav', 'audio/wav', { kv })).id;
      const preset = validatePreset({ engine: 'sampler', name: 'Test keys', zones: [{ sample: id, name: 'E4.wav', root: 64, lo: 0, hi: 127 }] }, 'user.t').preset!;
      const blob = await buildPack({ id: 'selftest', name: 'Selftest pack', author: 'SwaraSense', version: '1', license: 'CC0 (generated test tone)', description: '' }, [preset], [{ id, name: 'E4.wav', bytes: wav }]);
      setLibraryKV(memoryKV());
      await initLibrary();
      const r = await installPack(new Uint8Array(await blob.arrayBuffer()));
      const installed = useLibrary.getState().presets.length === 1 && useLibrary.getState().samples.length === 1;
      const rm = await removePack('selftest', new Set());
      const empty = !useLibrary.getState().presets.length && !useLibrary.getState().samples.length;
      add('Sound packs install and remove', installed && empty && r.newSamples === 1 && rm.deleted === 1, `${(blob.size / 1024).toFixed(0)} kB pack: ${r.presets} preset, ${r.samples} sample installed; removal deleted ${rm.deleted}`);
    }
  } finally {
    setLibraryKV(previous);
    await initLibrary();
  }
  return out;
}
