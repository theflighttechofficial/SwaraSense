// In-browser audio checks for the guide voice (part of `npm run test:audio`; `-- --only=voice` runs just these): the
// pitch it sings against the melody (YIN, within 25 cents: FEATURES.md F16.1), when its syllables start, whether the
// vowels and consonants can be told apart, and how the notes join. All of it is measured on the finished audio.
import { Yin } from '../analysis/yin';
import { CURVE_RATE, gamakaCurve } from '../generate/gamaka';
import type { NoteEv } from '../generate/types';
import { renderProject } from './engine';
import { hz } from './instruments/dsp';
import { VOWELS_SUNG, type SungVowel } from './instruments/phones';
import { getPreset, presetPatch } from './instruments/presets';
import { blankProject, newTrack, type Patch, type Project, type StudioNote } from './model';
import type { Check } from './selftest';

const SR = 44100;
type Low = 'vox.guide.low' | 'vox.guide.high';

/** One singing track at 60 bpm (a beat is a second), with nothing after it: no reverb, no compressor. */
export function voiceProject(notes: StudioNote[], voice: Low = 'vox.guide.low', params: Patch['params'] = {}): Project {
  const p = blankProject('voice selftest');
  p.bpm = 60; p.ragaId = 'shankarabharanam'; p.tonicMidi = 48;
  p.master.comp.on = false;
  const t = newTrack('instrument', 'Guide vocal', 0);
  const patch = presetPatch(getPreset(voice)!);
  t.patch = { ...patch, params: { ...patch.params, ...params } };
  t.mix.reverb = 0; t.mix.delay = 0;
  t.regions = [{ id: 'r', name: '', start: 0, length: Math.ceil(Math.max(...notes.map((n) => n.t + n.d))) + 1, notes }];
  p.tracks = [t];
  return p;
}
const sing = async (p: Project) => { const b = await renderProject(p, { tail: 0.5 }); const l = b.getChannelData(0), r = b.getChannelData(1); return Float32Array.from(l, (v, i) => (v + r[i]) / 2); };

const rms = (x: Float32Array, from: number, to: number) => { let s = 0; const a = Math.max(0, Math.round(from * SR)), b = Math.min(x.length, Math.round(to * SR)); for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
const dB = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };

/** Energy of a band over time: a pair of one-pole filters each side, squared and averaged over 4 ms. */
function band(x: Float32Array, lo: number, hi: number): Float32Array {
  const a = 1 - Math.exp((-2 * Math.PI * hi) / SR), b = 1 - Math.exp((-2 * Math.PI * lo) / SR);
  const out = new Float32Array(x.length);
  let l1 = 0, l2 = 0, h1 = 0, h2 = 0, e = 0;
  const k = 1 - Math.exp(-1 / (0.004 * SR));
  for (let i = 0; i < x.length; i++) {
    l1 += a * (x[i] - l1); l2 += a * (l1 - l2);
    h1 += b * (l2 - h1); const y1 = l2 - h1; h2 += b * (y1 - h2); const y = y1 - h2;
    e += k * (y * y - e);
    out[i] = Math.sqrt(e);
  }
  return out;
}

/** Pitch of each frame (10 ms apart), 0 where there is none. */
function track(x: Float32Array, from: number, to: number, lo: number, hi: number, size = 2048): { t: number; hz: number }[] {
  const y = new Yin(SR, size, lo, hi);
  const out: { t: number; hz: number }[] = [];
  for (let t = from; t <= to; t += 0.01) {
    const a = Math.round(t * SR) - (size >> 1);
    if (a < 0 || a + size > x.length) continue;
    const f = y.detect(x.subarray(a, a + size));
    // a frame's pitch is that of its first half and the half it is compared with: its centre
    out.push({ t, hz: f.clarity > 0.6 ? f.hz : 0 });
  }
  return out;
}

/** Level of a hiss between two frequencies, dB: the mean power of 40 evenly spaced lines, times the band's width. */
function noise(x: Float32Array, lo: number, hi: number, from: number, len: number): number {
  let s = 0;
  for (let k = 0; k < 40; k++) s += level(x, lo + ((k + 0.5) * (hi - lo)) / 40, from, len) ** 2 / 2;
  // a Hann window lets 1.5 lines' worth of noise into each
  return 10 * Math.log10(Math.max(1e-18, ((s / 40) * (hi - lo) * len) / 1.5));
}

/** The first two formants, from a linear-prediction fit (order 10 at 7.35 kHz). */
function formants(x: Float32Array, from: number, len: number): [number, number] {
  const D = 6, sr = SR / D, n = Math.round(len * sr), a = Math.round(from * SR);
  // low-pass (a Hann-weighted average over 2 x 6 samples), decimate, lift the top 6 dB per octave
  const y = Float64Array.from({ length: n }, (_, i) => { let s = 0; for (let k = -D; k <= D; k++) s += (x[a + i * D + k] ?? 0) * (0.5 + 0.5 * Math.cos((Math.PI * k) / D)); return s; });
  for (let i = n - 1; i > 0; i--) y[i] -= 0.96 * y[i - 1];
  for (let i = 0; i < n; i++) y[i] *= 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  const P = 10, r = Array.from({ length: P + 1 }, (_, k) => { let s = 0; for (let i = k; i < n; i++) s += y[i] * y[i - k]; return s; });
  let c = [1], err = r[0] * 1.00001;
  for (let m = 1; m <= P; m++) {
    let s = 0;
    for (let i = 0; i < m; i++) s += c[i] * r[m - i];
    const k = -s / err, next = [...c, 0];
    for (let i = 1; i <= m; i++) next[i] = (c[i] ?? 0) + k * (c[m - i] ?? 0);
    c = next; err *= 1 - k * k;
  }
  const gain = (f: number) => { let re = 0, im = 0; for (let i = 0; i <= P; i++) { re += c[i] * Math.cos((2 * Math.PI * f * i) / sr); im -= c[i] * Math.sin((2 * Math.PI * f * i) / sr); } return 1 / Math.hypot(re, im); };
  // peaks that stand 3 dB or more above the dip on each side; a fit has faint ones in a wide valley
  const g = Array.from({ length: 640 }, (_, i) => 20 * Math.log10(gain(5 * i + 5)));
  const peaks: number[] = [];
  for (let i = 34; i < g.length - 1; i++) {
    if (!(g[i] > g[i - 1] && g[i] >= g[i + 1])) continue;
    let left = g[i], right = g[i];
    for (let k = i; k >= 0 && g[k] <= g[i]; k--) left = Math.min(left, g[k]);
    for (let k = i; k < g.length && g[k] <= g[i]; k++) right = Math.min(right, g[k]);
    if (g[i] - Math.max(left, right) >= 3 || !peaks.length) peaks.push(5 * i + 5);
  }
  return [peaks[0] ?? 0, peaks[1] ?? 0];
}

/** Amplitude at one frequency (Hann window). */
function level(x: Float32Array, f: number, from: number, len: number): number {
  const a = Math.round(from * SR), n = Math.round(len * SR);
  let re = 0, im = 0;
  for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)), v = (x[a + i] ?? 0) * w, ph = (2 * Math.PI * f * i) / SR; re += v * Math.cos(ph); im -= v * Math.sin(ph); }
  return (2 * Math.hypot(re, im)) / (n / 2);
}

export async function voiceChecks(): Promise<Check[]> {
  const out: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ name, ok, detail });

  // 1. the pitch follows the melody: words, leaps, a slide, a turn and a kampita, on both voices
  const tune: [number, number, string, StudioNote['g']?][] = [
    [0, 1, 'kaa-'], [4, 1, 'lai'], [2, 1, 'nee-'], [7, 1.5, 'ram'], [12, 1, 'poo-'], [11, 1, 'thu'], [9, 2, 'vaa', { kind: 'kampita', depth: 1 }], [5, 1, '_'],
    [7, 1.5, 'maa', { kind: 'slide', ref: 4 }], [4, 1, 'sen-'], [2, 1, 'dhi'], [0, 2, 'yaa'],
  ];
  for (const [voice, sa] of [['vox.guide.low', 50], ['vox.guide.high', 62]] as [Low, number][]) {
    let t = 1;
    const notes = tune.map(([st, d, ly, g]): StudioNote => { const n = { t, d, p: sa + st, v: 0.75, ly, ...(g ? { g: g.ref !== undefined ? { ...g, ref: sa + g.ref } : g } : {}) }; t += d; return n; });
    // vibrato swings evenly about the pitch, so it is left out where every frame is compared
    const x = await sing(voiceProject(notes, voice, { vib: 0 }));
    const rows = notes.map((n) => {
      const c = gamakaCurve({ t: n.t, d: n.d, p: n.p, v: n.v, ...(n.g ? { g: n.g } : {}) } as NoteEv, n.d, 60);
      const at = (s: number) => (c ? c[Math.max(0, Math.min(c.length - 1, Math.round(s * CURVE_RATE)))] : 0);
      const fr = track(x, n.t + 0.12, n.t + n.d - 0.2, hz(sa) / 1.6, hz(sa) * 3).filter((f) => f.hz > 0);
      const err = fr.map((f) => cents(f.hz, hz(n.p)) - at(f.t - n.t));
      return { n, frames: fr.length, mid: median(err), worst: [...err].map(Math.abs).sort((a, b) => a - b)[Math.floor(err.length * 0.95)] ?? Infinity };
    });
    const bad = rows.filter((r) => !(Math.abs(r.mid) <= 25) || r.frames < (r.n.d - 0.32) * 80);
    const still = rows.filter((r) => !r.n.g);
    add(`${getPreset(voice)!.name} sings the melody within 25 cents (YIN)`, !bad.length && still.every((r) => r.worst <= 25), `median error per note ${rows.map((r) => `${r.n.ly} ${r.mid.toFixed(1)}`).join(', ')}; 95% of the frames of a held note within ${Math.max(...still.map((r) => r.worst)).toFixed(1)}, of a gamaka within ${Math.max(...rows.filter((r) => r.n.g).map((r) => r.worst)).toFixed(1)}`);
    if (voice === 'vox.guide.low') {
      const v = await sing(voiceProject([{ t: 1, d: 3, p: sa, v: 0.75, ly: 'aa' }], voice));
      const f = track(v, 2, 3.7, hz(sa) / 1.6, hz(sa) * 2).map((y) => cents(y.hz, hz(sa)));
      const lo = Math.min(...f), hi = Math.max(...f);
      let cross = 0;
      for (let i = 1; i < f.length; i++) if (f[i - 1] < 0 && f[i] >= 0) cross++;
      add('Vibrato swings evenly about the note', Math.abs((lo + hi) / 2) < 5 && hi - lo > 14 && hi - lo < 60 && cross >= 6 && cross <= 11, `from ${lo.toFixed(1)} to ${hi.toFixed(1)} cents, ${(cross / 1.7).toFixed(1)} times a second`);
    }
  }

  // 2. syllables start on the notes, whatever opens them: the vowel's own band rises at the beat
  const cs = ['ka', 'ga', 'cha', 'ja', 'ta', 'da', 'tha', 'dha', 'na', 'pa', 'ba', 'ma', 'ya', 'ra', 'la', 'va', 'sa', 'sha', 'ha', 'zha', 'pra', 'sva'];
  for (const [bpmGap, name] of [[1, 'slow'], [0.3, 'fast']] as const) {
    const notes = cs.map((c, i): StudioNote => ({ t: 1 + i * bpmGap, d: bpmGap, p: 50 + (i % 3) * 2, v: 0.75, ly: `${c}` }));
    const x = await sing(voiceProject(notes, 'vox.guide.low', { vib: 0, breath: 0 }));
    const e = band(x, 500, 1600);
    // the consonant's effect: the lowest point near the beat, then the moment the band is half way back up to the vowel
    const late = notes.map((n, i) => {
      const top = Math.max(...[0.1, 0.12, 0.14, 0.16].map((d) => e[Math.round((n.t + d) * SR)]));
      let low = Infinity, at = 0;
      for (let s = -0.15; s < 0.03; s += 0.001) { const v = e[Math.round((n.t + s) * SR)]; if (v < low) { low = v; at = s; } }
      // read backwards from the vowel, so a burst before it does not count as its start; the band's own delay is 3 ms
      let on = 0.12;
      while (on > at && e[Math.round((n.t + on) * SR)] > (low + top) / 2) on -= 0.0005;
      return { c: cs[i], on: (on - 0.003) * 1000, dip: dB(low / top) };
    });
    const worst = late.reduce((a, b) => (Math.abs(b.on) > Math.abs(a.on) ? b : a));
    add(`Syllables start on the notes (${name}: ${(bpmGap * 1000).toFixed(0)} ms apart)`, late.every((l) => Math.abs(l.on) <= 30), `vowels start ${late.map((l) => `${l.c} ${l.on.toFixed(0)}`).join(', ')} ms from the beat; worst ${worst.c} ${worst.on.toFixed(0)} ms`);
    if (name === 'slow') {
      const quiet = late.filter((l) => ['ka', 'cha', 'ta', 'tha', 'pa', 'sa', 'sha'].includes(l.c)), voicedC = late.filter((l) => ['na', 'ma', 'ya', 'la', 'va', 'zha'].includes(l.c));
      add('Stops close, nasals and liquids do not', quiet.every((l) => l.dip < -18) && voicedC.every((l) => l.dip > -26) && late.every((l) => l.dip < -2), `lowest point before the vowel, 500-1600 Hz: ${late.map((l) => `${l.c} ${l.dip.toFixed(0)}`).join(', ')} dB`);
      // the hiss of s sits high, that of sh lower, both above anything a vowel has
      const bright = (at: number) => [noise(x, 5000, 8500, at - 0.09, 0.05), noise(x, 2300, 4200, at - 0.09, 0.05)];
      const s = bright(notes[cs.indexOf('sa')].t), sh = bright(notes[cs.indexOf('sha')].t), vowel = dB(rms(x, notes[0].t + 0.2, notes[0].t + 0.7));
      add('s and sh are hisses in their own places', s[0] > s[1] + 3 && sh[1] > sh[0] + 3 && s[0] > vowel - 32 && s[0] < vowel - 8 && sh[1] > vowel - 32 && sh[1] < vowel - 8, `s: ${s[0].toFixed(1)} dB above 4.5 kHz, ${s[1].toFixed(1)} dB at 2-4 kHz; sh: ${sh[0].toFixed(1)} and ${sh[1].toFixed(1)}; the vowel ${vowel.toFixed(1)} dB`);
    }
  }

  // 3. each vowel is nearest its own formants
  const vowels: SungVowel[] = ['aa', 'ii', 'uu', 'ee', 'oo'];
  {
    const f0 = 100;
    const midi = 69 + 12 * Math.log2(f0 / 440), whole = Math.round(midi);
    const written: Record<string, string> = { aa: 'aa', ii: 'ii', uu: 'uu', ee: 'ea', oo: 'oa' };
    const x = await sing(voiceProject(vowels.map((v, i): StudioNote => ({ t: 1 + i * 2, d: 1.2, p: whole, v: 0.75, ly: written[v] })), 'vox.guide.low', { vib: 0, breath: 0 }));
    const found = vowels.map((v, i) => { const [F1, F2] = formants(x, 1 + i * 2 + 0.4, 0.5); return { v, F1, F2, want: VOWELS_SUNG[v][0] }; });
    const near = found.map((x1) => vowels.map((v) => ({ v, d: Math.hypot(Math.log(x1.F1 / VOWELS_SUNG[v][0][0]), Math.log(x1.F2 / VOWELS_SUNG[v][0][1])) })).sort((a, b) => a.d - b.d)[0].v);
    add('The vowels can be told apart', found.every((x1, i) => near[i] === x1.v), found.map((x1, i) => `${x1.v}: ${x1.F1.toFixed(0)}/${x1.F2.toFixed(0)} Hz (meant ${x1.want[0]}/${x1.want[1]}), nearest ${near[i]}`).join('; '));
    const levels = vowels.map((_, i) => dB(rms(x, 1 + i * 2 + 0.3, 1 + i * 2 + 1)));
    add('The vowels are about equally loud', Math.max(...levels) - Math.min(...levels) < 7, vowels.map((v, i) => `${v} ${levels[i].toFixed(1)}`).join(', ') + ' dB');
  }

  // 4. a held syllable runs on over its notes without a gap; a rest is a rest; a breath comes before the next phrase
  {
    const x = await sing(voiceProject([{ t: 1, d: 0.5, p: 50, v: 0.75, ly: 'maa' }, { t: 1.5, d: 0.5, p: 52, v: 0.75, ly: '_' }, { t: 2, d: 1, p: 50, v: 0.75, ly: '_' }, { t: 5, d: 1, p: 50, v: 0.75, ly: 'naa' }], 'vox.guide.low', { vib: 0 }));
    const e = band(x, 100, 3000);
    const mid = e[Math.round(1.3 * SR)];
    let dip = Infinity;
    for (let t = 1.4; t < 2.2; t += 0.002) dip = Math.min(dip, e[Math.round(t * SR)]);
    add('A held syllable goes on without a gap', dB(dip / mid) > -9, `lowest point over the note changes ${dB(dip / mid).toFixed(1)} dB below the vowel`);
    const rest = dB(rms(x, 3.4, 4.4)), breath = dB(rms(x, 4.6, 4.85)), vowel = dB(rms(x, 5.3, 5.8));
    add('A rest is silent, with a breath before the next phrase', rest < -90 && breath > vowel - 50 && breath < vowel - 18, `rest ${rest.toFixed(0)} dB, breath ${breath.toFixed(1)} dB, vowel ${vowel.toFixed(1)} dB`);
  }

  // 5. as loud as the other solo voice, never clipping, and the same every time
  {
    const line = ['maa-', 'lai', 'poo-', 'vil', 'then', 'thu-', 'li'].map((ly, i): StudioNote => ({ t: 0.5 + i * 0.6, d: 0.6, p: 62 + [0, 4, 7, 5, 4, 2, 0][i], v: 0.8, ly }));
    const p = voiceProject(line, 'vox.guide.high');
    const other = voiceProject(line, 'vox.guide.high');
    other.tracks[0].patch = presetPatch(getPreset('choir.solo')!);
    const t0 = performance.now();
    const [x, y, z] = [await sing(p), await sing(p), await sing(other)];
    const ms = performance.now() - t0;
    let diff = 0, peak = 0, finite = true;
    for (let i = 0; i < x.length; i++) { diff = Math.max(diff, Math.abs(x[i] - y[i])); peak = Math.max(peak, Math.abs(x[i])); finite &&= Number.isFinite(x[i]); }
    const by = dB(rms(x, 0.5, 4.7) / rms(z, 0.5, 4.7));
    add('The guide voice is as loud as the other solo voice, and repeats exactly', finite && peak < 0.95 && Math.abs(by) < 3 && diff < 1e-6, `${by.toFixed(1)} dB against Formant Solo Voice, peak ${dB(peak).toFixed(1)} dBFS, two renders differ by ${diff}; three renders of 5 s took ${ms.toFixed(0)} ms`);
  }

  // 6. the names of the swaras: seven different openings on the seven notes
  {
    const notes = [0, 2, 4, 5, 7, 9, 11].map((st, i): StudioNote => ({ t: 1 + i, d: 0.9, p: 48 + st, v: 0.75 }));
    const x = await sing(voiceProject(notes, 'vox.guide.low', { words: 'swaras', vib: 0 }));
    const s = notes.map((n) => noise(x, 5000, 8500, n.t - 0.12, 0.045));
    // "sa" and "pa", "ga"... : only sa opens with a hiss; ri and ni are sung on "ee" (weak at 700-1300 Hz), the rest on "aa"
    const mid = band(x, 700, 1300), low = band(x, 150, 500);
    const open = notes.map((n) => dB(mid[Math.round((n.t + 0.4) * SR)] / low[Math.round((n.t + 0.4) * SR)]));
    const isEe = open.map((o) => o < (Math.max(...open) + Math.min(...open)) / 2);
    add('It can sing the swaras by name', s.slice(1).every((v) => v < s[0] - 10) && isEe.join() === [false, true, false, false, false, false, true].join(), `hiss before the note ${s.map((v) => v.toFixed(0)).join(', ')} dB; openness of the vowel ${open.map((v) => v.toFixed(1)).join(', ')} dB (Sa Ri Ga Ma Pa Da Ni)`);
  }
  return out;
}
