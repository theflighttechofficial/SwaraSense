// The guide voice (Phase 16, FEATURES.md F16.1): one sung note as Web Audio nodes. A sawtooth and a noise go through the
// five formant bands of phones.ts; the timeline from planNote() moves the bands, the loudness of the voice and the
// noises of the consonants. It is a synthetic guide for learning a tune, not a singer.
import { followCurve } from '../../engine/curve';
import { CURVE_RATE } from '../../generate/gamaka';
import { bankFor, planNote, type SingReq } from './phones';
import { killVoice, num, str, velCurve, type NoteReq, type Params, type Voice, type VoiceHost } from './realtime';
import { vowelOf } from './sing';

const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
/** Brings the voice level with the other lead sounds, and the noises to where they are heard but do not spit. */
const MAKEUP = 1.65, NOISE = 1.25, AIR = 1;

/** Does the gamaka curve still move once the note has settled? Then vibrato would only blur it. */
function moving(curve: Float32Array | null): boolean {
  if (!curve) return false;
  let lo = Infinity, hi = -Infinity;
  for (let i = Math.min(curve.length - 1, Math.round(0.3 * CURVE_RATE)); i < curve.length; i++) { lo = Math.min(lo, curve[i]); hi = Math.max(hi, curve[i]); }
  return hi - lo > 40;
}

/**
 * Params: size, vowel, words, lang (sing.ts reads the last two), breath, bright, vib, vib.rate, vib.delay, attack,
 * release, portamento, scoop, ensemble, detune, level. Articulations: stacc, accent.
 */
export function guideVoice(h: VoiceHost, P: Params, n: NoteReq): Voice {
  const { ctx } = h;
  const vowel = vowelOf(P.vowel);
  const stacc = n.art === 'stacc';
  const sing: SingReq = n.sing ?? { syl: [{ on: [], v: vowel, co: [] }], lead: 0, ...(n.glideFrom != null ? { from: { v: vowel, midi: n.glideFrom } } : {}) };
  const plan = planNote(stacc ? { ...sing, next: undefined } : sing, Math.max(0.03, stacc ? Math.min(n.dur, 0.2) : n.dur));
  const now = ctx.currentTime;
  const at = (x: number) => Math.max(now, n.time + x);
  const start = at(plan.start), off = Math.max(start + 0.02, at(plan.off));
  const vel = velCurve(n.vel, str(P, 'velcurve', 'linear'));
  const voices = Math.max(1, Math.min(6, Math.round(num(P, 'ensemble', 1))));
  const level = (num(P, 'level', 0.22) / Math.sqrt(voices)) * (0.3 + 0.7 * vel) * (n.art === 'accent' ? 1.3 : 1) * MAKEUP;
  const f = hz(n.midi);
  const sources: AudioScheduledSourceNode[] = [];

  // the envelope of the whole note: notes sung in one breath cross over in a few milliseconds
  const vca = ctx.createGain();
  const attack = sing.from ? 0.014 : sing.syl[0]?.on.length ? 0.004 : num(P, 'attack', 0.05);
  const release = !stacc && sing.next !== undefined ? 0.014 : num(P, 'release', 0.12);
  // (a gain is 1 until its first event, and the noise below may start before the note does)
  vca.gain.value = 0;
  vca.gain.setValueAtTime(0, start);
  vca.gain.linearRampToValueAtTime(level, Math.min(start + attack, off));
  vca.gain.setValueAtTime(level, off);
  if (release < 0.02) vca.gain.linearRampToValueAtTime(0, off + release); else vca.gain.setTargetAtTime(0, off, release / 4);
  const end = off + Math.max(0.02, release * 1.6);

  // pitch: from the note before (or a small scoop) to this one while the consonant sounds, then the gamaka curve
  const curve = n.curve && n.curve.length >= 2 ? n.curve : null;
  const f0 = curve ? f * Math.pow(2, curve[0] / 1200) : f;
  const oscs: OscillatorNode[] = [];
  const voiced = ctx.createGain();
  for (let v = 0; v < voices; v++) {
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.detune.value = voices === 1 ? 0 : (v / (voices - 1) - 0.5) * 2 * num(P, 'detune', 8);
    const p = o.frequency;
    const late = v * 0.009, from = start + late; // in an ensemble each singer follows the line a little after the one before
    const slide = Math.max(0.01, num(P, 'portamento', 0.06));
    const arrive = (curve ? at(0) : at(plan.start < -0.02 ? 0.025 : Math.min(slide, n.dur * 0.4))) + late;
    const scoop = curve ? 0 : num(P, 'scoop', 0);
    if (sing.from && arrive - from > 0.004) {
      p.setValueAtTime(hz(sing.from.midi), from);
      p.setValueAtTime(hz(sing.from.midi), Math.max(from, arrive - slide - 0.02));
      p.exponentialRampToValueAtTime(f0, arrive);
    } else if (scoop && !sing.from) {
      p.setValueAtTime(f0 * Math.pow(2, scoop / 1200), from);
      p.exponentialRampToValueAtTime(f0, Math.max(from + 0.01, at(plan.vowelAt[0] + 0.05) + late));
    } else if (!curve || arrive > from) p.setValueAtTime(f0, from);
    if (curve) {
      const c = new Float32Array(curve.length);
      for (let i = 0; i < c.length; i++) c[i] = f * Math.pow(2, curve[i] / 1200);
      followCurve(p, c, arrive);
    }
    h.bend.connect(o.detune);
    o.connect(voiced);
    o.start(from); o.stop(end + 0.05);
    sources.push(o); oscs.push(o);
  }
  {
    const l = ctx.createOscillator(); l.frequency.value = num(P, 'vib.rate', 5.3);
    const g = ctx.createGain();
    const from = at(plan.vowelAt[0] + num(P, 'vib.delay', 0.35));
    g.gain.value = 0;
    g.gain.setValueAtTime(0, from);
    g.gain.linearRampToValueAtTime(num(P, 'vib', 18) * (moving(curve) ? 0.2 : 1), from + 0.4);
    const mw = ctx.createGain(); mw.gain.value = 25; h.mod.connect(mw); mw.connect(g.gain);
    l.connect(g);
    for (const o of oscs) g.connect(o.detune);
    l.start(start); l.stop(end + 0.05); sources.push(l);
  }

  // the mouth: five bands that follow the timeline
  const size = num(P, 'size', 1), bright = Math.max(0, Math.min(1, num(P, 'bright', 0.6) * (0.6 + 0.6 * vel)));
  const banks = plan.segs.map((s) => bankFor(s.F, f, { size, top: s.top, bright }));
  const steady = banks[Math.min(banks.length - 1, plan.segs.findIndex((s) => s.a >= 1) < 0 ? 0 : plan.segs.findIndex((s) => s.a >= 1))];
  const mouth = ctx.createGain();
  voiced.connect(mouth);
  /** Moves a parameter along one value per step of the timeline. */
  const follow = (param: AudioParam, of: (k: number) => number) => {
    let prev = of(0);
    param.value = prev;
    param.setValueAtTime(prev, start);
    for (let k = 1; k < plan.segs.length; k++) {
      const v = of(k), s = plan.segs[k];
      if (Math.abs(v - prev) <= Math.abs(prev) * 0.002) continue;
      const a = at(s.t), b = at(s.t + s.ramp);
      param.setValueAtTime(prev, a);
      if (b - a > 0.0005) param.linearRampToValueAtTime(v, b); else param.setValueAtTime(v, a);
      prev = v;
    }
  };
  follow(voiced.gain, (k) => plan.segs[k].a);
  for (let i = 0; i < 5; i++) {
    const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.Q.value = steady.Q[i];
    const g = ctx.createGain();
    follow(b.frequency, (k) => banks[k].F[i]);
    follow(g.gain, (k) => banks[k].g[i]);
    mouth.connect(b); b.connect(g); g.connect(vca);
  }

  // breath in the tone, the bursts and hisses of the consonants, and a breath before a phrase
  const breath = num(P, 'breath', 0.25);
  const noisy = plan.noises.filter((x) => (x.through && x.t < plan.start ? breath > 0.02 && n.time + x.t > now : true));
  if (breath > 0 || noisy.length) {
    const s = ctx.createBufferSource(); s.buffer = h.noise; s.loop = true;
    const from = Math.min(start, ...noisy.map((x) => at(x.t)));
    if (breath > 0) { const g = ctx.createGain(); g.gain.value = breath * 0.12 * AIR; s.connect(g); g.connect(voiced); }
    for (const x of noisy) {
      const a = at(x.t), b = Math.max(a + 0.004, at(x.t + x.d));
      const inhale = x.through && x.t < plan.start;
      const g = ctx.createGain();
      const peak = x.a * (x.through ? AIR : NOISE) * (inhale ? breath * 1.6 : 1);
      const rise = Math.min((b - a) * 0.4, inhale ? 0.12 : x.d > 0.04 ? 0.02 : 0.002);
      g.gain.value = 0;
      g.gain.setValueAtTime(0, a);
      g.gain.linearRampToValueAtTime(peak, a + rise);
      g.gain.setValueAtTime(peak, Math.max(a + rise, b - Math.max(0.004, (b - a) * 0.4)));
      g.gain.linearRampToValueAtTime(0, b);
      if (x.through) {
        s.connect(g);
        // the breath before the note sounds before the note's own envelope opens
        if (inhale) { const q = ctx.createBiquadFilter(); q.type = 'bandpass'; q.frequency.value = 1500 * size; q.Q.value = 0.8; const l = ctx.createGain(); l.gain.value = level; g.connect(q); q.connect(l); l.connect(h.out); }
        else g.connect(mouth);
      } else {
        const q = ctx.createBiquadFilter(); q.type = 'bandpass'; q.frequency.value = Math.min(ctx.sampleRate * 0.45, x.f * Math.sqrt(size)); q.Q.value = x.q;
        s.connect(q); q.connect(g); g.connect(vca);
      }
    }
    s.start(from, (n.midi * 0.131) % Math.max(0.1, h.noise.duration - 0.2)); s.stop(end + 0.05);
    sources.push(s);
  }
  vca.connect(h.out);
  return { start, end, midi: n.midi, stop: (t, fast) => killVoice({ gain: vca, sources }, t, !!fast, release) };
}
