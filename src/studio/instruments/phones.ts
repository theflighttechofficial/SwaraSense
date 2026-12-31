// Sounds of the guide voice (Phase 16, FEATURES.md F16.1): the formants of each vowel, how each consonant is made, and
// a planner that turns one note's syllables into a timeline (where the formants go, how loud the voice is, where the
// noises are). guide.ts plays the timeline. Pure: no Web Audio, no DOM.
//
// The planner sings the consonants before the beat, as singers do, so the vowel starts on the note. The formant and
// noise figures are general phonetics values for a man's voice, adjusted by ear and by measuring the output; they are
// not from RESEARCH.md and not taken from any singer.
import type { VowelSound } from '../../theory/prosody';

export type F3 = readonly [number, number, number];
/** A vowel, or a hum with the mouth closed. */
export type SungVowel = VowelSound | 'mm';

/** One syllable on a note (or on part of one). */
export interface Syl {
  on: string[];
  v: SungVowel;
  co: string[];
  /** the vowel of the syllable before goes on: no consonant, no new start */
  hold?: boolean;
  /** the syllable goes on over the next note: a diphthong stays on its first vowel */
  open?: boolean;
}

/** What a note sings and how it joins its neighbours. Times are in seconds. */
export interface SingReq {
  syl: Syl[];
  /** seconds before the note that its consonants may use */
  lead: number;
  /** the note before runs into this one: its last vowel and its pitch (MIDI, the tuning included) */
  from?: { v: SungVowel; midi: number };
  /** the next note runs on from this one, and its consonants start this long before it */
  next?: number;
  /** a breath is heard before the note: the rest before it is this long */
  rest?: number;
}

/** Formants (Hz) of each vowel; a diphthong moves from the first set to the second. */
export const VOWELS_SUNG: Readonly<Record<SungVowel, readonly F3[]>> = {
  a: [[660, 1200, 2500]], aa: [[760, 1150, 2550]],
  i: [[330, 2050, 2700]], ii: [[290, 2250, 2950]],
  u: [[350, 950, 2350]], uu: [[310, 830, 2300]],
  e: [[500, 1850, 2550]], ee: [[420, 2050, 2650]],
  o: [[500, 950, 2450]], oo: [[440, 820, 2450]],
  ai: [[720, 1250, 2550], [330, 2100, 2750]], au: [[720, 1200, 2500], [350, 880, 2350]],
  R: [[430, 1350, 1850]], U: [[420, 1350, 2400]], mm: [[270, 1000, 2200]],
};

type Kind = 'stop' | 'affricate' | 'hiss' | 'breath' | 'nasal' | 'liquid' | 'tap' | 'trill';
export interface Consonant {
  kind: Kind;
  voiced: boolean;
  /** formants at its place in the mouth, and how far they have moved to the vowel when it is released (0-1) */
  F: F3;
  pull: number;
  /** length in seconds */
  d: number;
  /** its noise: centre (Hz; 0 = by the vowel, for sounds made at the back), Q, level against a vowel, seconds */
  noise?: readonly [number, number, number, number];
  /** breath after the release, seconds */
  asp?: number;
  /** level of the voice while it lasts, and of the formants above the first */
  a: number;
  top: number;
}

const stop = (F: F3, pull: number, d: number, noise: Consonant['noise']): Consonant => ({ kind: 'stop', voiced: false, F, pull, d, noise, a: 0, top: 1 });
const soft = (F: F3, pull: number, d: number, noise: Consonant['noise']): Consonant => ({ kind: 'stop', voiced: true, F, pull, d, noise, a: 0.24, top: 0.03 });
const nasal = (F: F3, pull: number): Consonant => ({ kind: 'nasal', voiced: true, F, pull, d: 0.075, a: 0.5, top: 0.4 });
const liquid = (F: F3, d: number, a: number, top: number): Consonant => ({ kind: 'liquid', voiced: true, F, pull: 0, d, a, top });
const hiss = (F: F3, d: number, noise: Consonant['noise']): Consonant => ({ kind: 'hiss', voiced: false, F, pull: 0.4, d, noise, a: 0, top: 1 });

const BASE: Record<string, Consonant> = {
  k: stop([260, 1700, 2350], 0.85, 0.068, [0, 1.6, 0.26, 0.02]), g: soft([230, 1700, 2350], 0.85, 0.055, [0, 1.6, 0.13, 0.012]),
  T: stop([270, 1550, 2050], 0.45, 0.058, [2700, 2, 0.34, 0.012]), D: soft([240, 1550, 2050], 0.45, 0.042, [2700, 2, 0.16, 0.008]),
  th: stop([270, 1450, 2700], 0.45, 0.058, [3900, 0.9, 0.26, 0.013]), dh: soft([240, 1450, 2700], 0.45, 0.046, [3900, 0.9, 0.09, 0.008]),
  p: stop([260, 880, 2250], 0.6, 0.064, [900, 0.7, 0.24, 0.009]), b: soft([230, 880, 2250], 0.6, 0.052, [900, 0.7, 0.1, 0.007]),
  ch: { kind: 'affricate', voiced: false, F: [270, 2000, 2800], pull: 0.3, d: 0.088, noise: [3300, 1.4, 0.4, 0.054], a: 0, top: 1 },
  j: { kind: 'affricate', voiced: true, F: [250, 2000, 2800], pull: 0.3, d: 0.066, noise: [3300, 1.4, 0.2, 0.032], a: 0.24, top: 0.05 },
  ng: nasal([280, 1650, 2350], 0.6), ny: nasal([270, 1950, 2750], 0.25), N: nasal([280, 1400, 2050], 0.4), n: nasal([280, 1500, 2600], 0.4), m: nasal([270, 950, 2250], 0.5),
  y: liquid([290, 2200, 2950], 0.055, 0.8, 0.9), v: liquid([310, 860, 2250], 0.052, 0.6, 0.55),
  l: liquid([350, 1300, 2700], 0.06, 0.65, 0.5), L: liquid([370, 1200, 2050], 0.062, 0.65, 0.5), zh: liquid([400, 1350, 1750], 0.07, 0.75, 0.7),
  r: { kind: 'tap', voiced: true, F: [380, 1450, 2300], pull: 0.5, d: 0.034, a: 0.22, top: 0.5 },
  R: { kind: 'trill', voiced: true, F: [400, 1400, 2200], pull: 0.4, d: 0.084, a: 0.25, top: 0.5 },
  s: hiss([290, 1600, 2650], 0.09, [6400, 1.5, 0.42, 0]), sh: hiss([290, 1900, 2650], 0.09, [3200, 1.8, 0.42, 0]), f: hiss([290, 950, 2300], 0.075, [4600, 0.5, 0.14, 0]),
  h: { kind: 'breath', voiced: false, F: [500, 1500, 2500], pull: 1, d: 0.055, a: 0.12, top: 1 },
};
/** Aspirated stops: the same place, a longer release with breath in it. */
const ASPIRATED: Readonly<Record<string, string>> = { kh: 'k', gh: 'g', chh: 'ch', jh: 'j', Th: 'T', Dh: 'D', thh: 'th', dhh: 'dh', ph: 'p', bh: 'b' };

/** Every consonant the voice can sing: all those `theory/prosody.ts` can name. */
export const CONSONANTS: Readonly<Record<string, Consonant>> = {
  ...BASE,
  ...Object.fromEntries(Object.entries(ASPIRATED).map(([k, b]) => [k, { ...BASE[b], d: BASE[b].d + 0.04, asp: 0.042 }])),
};

/** The longest run of consonants before a beat, and the shortest that can still be made out. */
const MAX_ONSET = 0.17, MIN_ONSET = 0.045;
const lengthOf = (cs: readonly string[]) => cs.reduce((s, c) => s + (CONSONANTS[c]?.d ?? 0), 0);
/** A syllable is heard to start when its vowel is half way in, so the last consonant lets go this long before the beat. */
const earlyOf = (cs: readonly string[]) => { const c = CONSONANTS[cs[cs.length - 1]]; return !c ? 0 : c.kind === 'liquid' ? 0.054 : c.kind === 'breath' ? 0.024 : 0.036; };
/** Seconds the consonants before a vowel take when there is room. */
export const onsetSeconds = (syl: Syl): number => (syl.hold ? 0 : Math.min(MAX_ONSET, lengthOf(syl.on)) + earlyOf(syl.on));

// ------------------------------------------------------------------------------------------------ the timeline

/** From `t` the voice moves to these values over `ramp` seconds and stays there until the next one. */
export interface VoiceSeg { t: number; ramp: number; F: F3; a: number; top: number }
/** A noise: its own band (`f`, `q`), or breath through the mouth when `through`. `a` is against a vowel at full level. */
export interface Noise { t: number; d: number; f: number; q: number; a: number; through: boolean }
export interface VoicePlan {
  /** seconds from the note's beat: the first sound, the moment each syllable's vowel starts, the note-off */
  start: number;
  vowelAt: number[];
  off: number;
  segs: VoiceSeg[];
  noises: Noise[];
}

const mix = (a: F3, b: F3, k: number): F3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** The timeline of a note `dur` seconds long. */
export function planNote(req: SingReq, dur: number): VoicePlan {
  const segs: VoiceSeg[] = [], noises: Noise[] = [], vowelAt: number[] = [];
  const syls = req.syl.length ? req.syl : [{ on: [], v: 'aa' as const, co: [] }];
  const share = dur / syls.length;
  const lead0 = Math.max(0, Math.min(req.lead, onsetSeconds(syls[0])));
  const start = -lead0;
  let cur = start;
  const to = (over: number, F: F3, a: number, top = 1) => { const ramp = Math.max(0, over); segs.push({ t: cur, ramp, F, a, top }); cur += ramp; };
  const hold = (until: number) => { cur = Math.max(cur, until); };
  const first = VOWELS_SUNG[syls[0].v][0];
  // a note sung on from the one before starts from its vowel; any other starts silent, or straight on its own vowel
  if (req.from) to(0, VOWELS_SUNG[req.from.v][VOWELS_SUNG[req.from.v].length - 1], 1, req.from.v === 'mm' ? 0.4 : 1);
  else to(0, syls[0].on.length ? CONSONANTS[syls[0].on[0]]?.F ?? first : first, 0);
  if (req.rest && req.rest >= 0.6) noises.push({ t: start - 0.36, d: 0.3, f: 0, q: 0, a: 0.16, through: true });

  syls.forEach((syl, k) => {
    const vs = VOWELS_SUNG[syl.v] ?? VOWELS_SUNG.aa;
    const V = vs[0], top = syl.v === 'mm' ? 0.4 : 1;
    const base = k * share;
    // consonants: as long as they like when there is room, squeezed when there is not, a little late when there is none
    const want = onsetSeconds(syl);
    const room = k === 0 ? lead0 : Math.min(want, share * 0.45);
    const used = Math.min(want, Math.max(room, Math.min(MIN_ONSET, dur * 0.4)));
    const early = want > 0 ? (earlyOf(syl.on) * used) / want : 0;
    const scale = want > 0 ? (used - early) / lengthOf(syl.on) : 1;
    if (k > 0) hold(base - room);
    let release = V;
    const cons = syl.hold ? [] : syl.on.filter((c) => CONSONANTS[c]);
    cons.forEach((id) => {
      const c = CONSONANTS[id];
      const d = c.d * scale;
      const end = cur + d;
      const rel = mix(c.F, V, c.pull);
      release = rel;
      const back = Math.max(1200, Math.min(3000, V[1] * 1.15));
      const N = c.noise;
      if (c.kind === 'stop' || c.kind === 'affricate') {
        const noise = Math.min(N![3], d * 0.6), asp = Math.min(c.asp ?? 0, d * 0.4);
        // the closure: silence, or a soft low hum when it is voiced
        to(Math.min(0.012, (d - noise - asp) * 0.5), rel, c.a, c.top);
        const open = end - noise - asp;
        noises.push({ t: Math.max(cur, open), d: noise + (c.kind === 'stop' ? 0.006 : 0), f: N![0] || back, q: N![1], a: N![2], through: false });
        if (asp) noises.push({ t: end - asp, d: asp + 0.02, f: 0, q: 0, a: 0.4, through: true });
        hold(end);
      } else if (c.kind === 'hiss') {
        to(Math.min(0.018, d * 0.3), rel, 0);
        noises.push({ t: end - d + 0.004, d: d, f: N![0], q: N![1], a: N![2], through: false });
        hold(end);
      } else if (c.kind === 'breath') {
        to(Math.min(0.015, d * 0.3), V, c.a);
        noises.push({ t: end - d, d: d + 0.015, f: 0, q: 0, a: 0.42, through: true });
        hold(end);
      } else if (c.kind === 'tap') {
        // one quick touch of the tongue
        to(d * 0.35, rel, c.a, c.top); hold(end - d * 0.35); to(d * 0.35, rel, 0.75);
      } else if (c.kind === 'trill') {
        for (const x of [0.25, 0.5]) { to(d * 0.13, rel, c.a, c.top); to(d * 0.12, rel, 0.75, 0.8); hold(end - d + x * d); }
        hold(end);
      } else {
        to(Math.min(0.03, d * 0.45), c.F, c.a, c.top); hold(end);
      }
    });
    vowelAt.push(cons.length ? cur + early : Math.max(cur, base));
    // the vowel, reached from the consonant's place
    const vStart = cur;
    const nextLead = k < syls.length - 1 ? Math.min(onsetSeconds(syls[k + 1]), share * 0.45) : req.next ?? 0;
    const end = Math.max(cur + 0.02, base + share - nextLead);
    const co = syl.open ? [] : syl.co.filter((c) => CONSONANTS[c]);
    const codaWant = lengthOf(co) * 0.95, coda = Math.min(codaWant, (end - vStart) * 0.42);
    const vEnd = end - coda, vLen = vEnd - vStart;
    if (cons.length) {
      const lastKind = CONSONANTS[cons[cons.length - 1]].kind;
      to(Math.min(0.012, vLen * 0.2), release, lastKind === 'liquid' ? 0.85 : 0.8, top);
      to(Math.min(lastKind === 'liquid' ? 0.055 : 0.04, vLen * 0.3), V, 1, top);
    } else to(Math.min(req.from && k === 0 ? 0.06 : 0.02, vLen * 0.4), V, 1, top);
    if (vs[1] && !syl.open) {
      const glide = Math.min(0.2, vLen * 0.35);
      hold(Math.max(cur, vStart + vLen * 0.6 - glide * 0.3));
      to(Math.min(glide, Math.max(0.005, vEnd - cur)), vs[1], 0.95);
    }
    hold(vEnd);
    const from = vs[1] && !syl.open ? vs[1] : V;
    for (const id of co) {
      const c = CONSONANTS[id];
      const d = (c.d / lengthOf(co)) * (end - vEnd);
      const e = cur + d;
      if (c.kind === 'hiss') {
        noises.push({ t: cur, d, f: c.noise![0], q: c.noise![1], a: c.noise![2] * 0.85, through: false });
        to(Math.min(0.02, d * 0.35), mix(c.F, from, c.pull), 0);
      } else if (c.kind === 'breath') {
        noises.push({ t: cur, d, f: 0, q: 0, a: 0.25, through: true });
        to(Math.min(0.03, d * 0.4), from, 0.1);
      } else to(Math.min(0.04, d * 0.5), mix(c.F, from, c.kind === 'stop' || c.kind === 'affricate' ? c.pull : 0), c.a, c.top);
      hold(e);
    }
    hold(end);
  });
  return { start, vowelAt, off: cur, segs, noises };
}

// ------------------------------------------------------------------------------------------------ the formant bank

const NEUTRAL = [500, 1500, 2500, 3500, 4500];
const WIDTH = [85, 105, 150, 230, 320];
const SIGN = [1, -1, 1, -1, 1];
/** Level of an all-pole vocal tract with these formants at one frequency (1 at 0 Hz). */
const tract = (F: readonly number[], f: number) => F.reduce((g, Fi, i) => g * ((Fi * Fi) / Math.hypot(Fi * Fi - f * f, f * WIDTH[i])), 1);
const NEUTRAL_AT = NEUTRAL.map((f) => tract(NEUTRAL, f));

export interface Bank { F: number[]; Q: number[]; g: number[] }

/**
 * Five parallel bands for a set of formants at a sung pitch: each band's level is the one a real vocal tract with
 * those formants would have there (against a neutral vowel), the first formant never sits below the pitch, and the
 * whole is evened out so that "ee" and "oo" are nearly as loud as "aa". `size` scales the formants (1 = a man's
 * voice, 1.17 = a woman's), `top` lowers all but the first, `bright` lifts the upper three.
 */
export function bankFor(f3: F3, pitchHz: number, o: { size: number; top: number; bright: number }): Bank {
  const F1 = Math.max(f3[0] * o.size, pitchHz * 1.04);
  const F2 = Math.max(f3[1] * o.size, F1 * 1.22);
  const F3v = Math.max(f3[2] * o.size, F2 * 1.12);
  const F = [F1, F2, F3v, Math.max(3450 * o.size, F3v * 1.12), Math.max(4400 * o.size, F3v * 1.35)];
  const Q = F.map((f, i) => f / WIDTH[i]);
  const up = 0.45 + 0.95 * o.bright;
  const g = F.map((f, i) => (tract(F, f) / NEUTRAL_AT[i]) * (i ? o.top : 1) * (i > 1 ? up : 1) * SIGN[i]);
  const k = Math.pow(REF / Math.max(1e-9, power({ F, Q, g }, pitchHz)), 0.4);
  return { F, Q, g: g.map((x) => x * k) };
}

/** Power of a sawtooth at `hz` through the bank. */
function power(b: Bank, hz: number): number {
  let sum = 0;
  for (let h = 1; h <= 40 && h * hz < 9000; h++) {
    let re = 0, im = 0;
    for (let i = 0; i < 5; i++) {
      // band-pass with a peak of 1: jx / (1 - x*x/... ) written out for x = f / F
      const x = (h * hz) / b.F[i], w = x / b.Q[i], c = 1 - x * x, m = c * c + w * w;
      re += (b.g[i] * w * w) / m; im += (b.g[i] * w * c) / m;
    }
    sum += (re * re + im * im) / (h * h);
  }
  return sum;
}
/** The power the voice is evened out to: "aa" at 220 Hz. */
const REF = (() => {
  const F = [760, 1150, 2550, 3450, 4400], Q = F.map((f, i) => f / WIDTH[i]);
  return power({ F, Q, g: F.map((f, i) => (tract(F, f) / NEUTRAL_AT[i]) * SIGN[i]) }, 220);
})();
