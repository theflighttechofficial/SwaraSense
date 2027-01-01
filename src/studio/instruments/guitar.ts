// Guitar performance: chord voicings that fit a real fretboard, and strummed chords.
//
// This is MIDI-level processing, applied when a project is compiled for playback and when its samples are planned.
// The notes stored in the project are never changed: the piano roll and MIDI export show what was written, and the
// track plays it the way a guitarist would. It works on plucked-string patches ("pluck" engine) through these
// parameters: `voicing` (a tuning, or "off" to keep the written notes), `chord.style` (full chords or power chords),
// `strum` (off / auto / down / up, or a picking pattern: travis / arpeggio), `strum.speed` (milliseconds across the
// strings), `pick.div` (the picking pattern's note value) and `voice.lead`. With voice leading on, consecutive chords
// are voiced together so the hand moves as little as the shapes allow, instead of each chord taking its own best
// shape. It is off unless a patch turns it on, so projects made before it existed keep their exact voicings.
import type { Region, StudioNote, Track } from '../model';

export interface Tuning {
  name: string;
  /** open-string MIDI pitches in physical order, from the string a down-strum hits first */
  strings: number[];
  /** strings that are only played open (the banjo's short fifth string) */
  openOnly?: number[];
  /** "free": inversions are natural on this instrument (the banjo's open G puts D in the bass); otherwise the written bass stays lowest */
  bass?: 'free';
}

export const TUNINGS: Record<string, Tuning> = {
  standard: { name: 'Standard EADGBE', strings: [40, 45, 50, 55, 59, 64] },
  dropd: { name: 'Drop D', strings: [38, 45, 50, 55, 59, 64] },
  dadgad: { name: 'DADGAD', strings: [38, 45, 50, 55, 57, 62] },
  openg: { name: 'Open G', strings: [38, 43, 50, 55, 59, 62] },
  // five-string banjo, open G (gDGBD): the short drone string is on the thumb side, so a down-strum reaches it first
  banjo: { name: 'Banjo, open G', strings: [67, 50, 55, 59, 62], openOnly: [0], bass: 'free' },
};

export const STRUM_MODES = ['off', 'auto', 'down', 'up', 'travis', 'arpeggio'] as const;
export const VOICINGS = ['off', ...Object.keys(TUNINGS)];
export const CHORD_STYLES = ['full', 'power'];
/** Picking-pattern note values in beats: eighths or sixteenths. */
export const PICK_DIVS = [0.5, 0.25];

const MAX_POSITION = 10; // lowest fret of the hand's window
const SPAN = 3; // frets the hand covers above that (four frets in all)
const mod12 = (x: number) => ((x % 12) + 12) % 12;

/** One sounding string of a voicing. */
export interface Fretted { string: number; fret: number; midi: number }

/** A voicing and how good it is on its own (higher is better). */
export interface Voiced { notes: Fretted[]; score: number }

const cache = new Map<string, Voiced[]>();
const TOP = 6;

/**
 * A playable voicing of a chord on a fretboard: at most one note per string, the hand within four frets (open strings
 * free), at most four fingers (a barre counts as one), the written lowest note's pitch class in the bass, and every
 * pitch class of the chord if possible (the fifth is the first to go). Among the voicings that qualify, it prefers
 * more strings, open strings, low positions, strings that can be strummed without muting inner strings, and a register
 * close to the written chord. Returns null when nothing fits; the chord is then played as written.
 */
export function voiceChord(pitches: number[], tuning: Tuning): Fretted[] | null {
  return voicings(pitches, tuning)[0]?.notes ?? null;
}

/** The best few distinct voicings of a chord (best first), scored as in voiceChord. */
export function voicings(pitches: number[], tuning: Tuning): Voiced[] {
  if (pitches.length < 3) return [];
  const sorted = [...pitches].sort((a, b) => a - b);
  const key = `${tuning.strings.join(',')}|${sorted.join(',')}`;
  if (cache.has(key)) return cache.get(key)!;
  const pcs = [...new Set(sorted.map(mod12))];
  const bassPc = mod12(sorted[0]);
  const fifthPc = mod12(sorted[0] + 7);
  const target = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  const S = tuning.strings.length;
  const top: (Voiced & { id: string })[] = [];
  const pick: (number | null)[] = new Array(S).fill(null);

  const score = (): number => {
    const sounding: Fretted[] = [];
    for (let s = 0; s < S; s++) { const f = pick[s]; if (f != null) sounding.push({ string: s, fret: f, midi: tuning.strings[s] + f }); }
    if (sounding.length < 3) return -Infinity;
    let low = sounding[0];
    for (const x of sounding) if (x.midi < low.midi) low = x;
    if (mod12(low.midi) !== bassPc && tuning.bass !== 'free') return -Infinity;
    // Fingering. Separate fingers: at most four, and two notes on the lowest fret cannot straddle a string fretted
    // higher (the fingers would cross). A barre: the index stops every string from the first to the last note on the
    // lowest fret, so none of those may be open or muted, and three fingers remain for the higher frets.
    const fretted = sounding.filter((x) => x.fret > 0);
    const minF = fretted.length ? Math.min(...fretted.map((x) => x.fret)) : 0;
    const maxF = fretted.length ? Math.max(...fretted.map((x) => x.fret)) : 0;
    if (fretted.length) {
      const atMin = fretted.filter((x) => x.fret === minF);
      let openBetween = false, higherBetween = false;
      for (let s = atMin[0].string + 1; s < atMin[atMin.length - 1].string; s++) {
        const f = pick[s];
        if (!f) openBetween = true; else if (f > minF) higherBetween = true;
      }
      const perFret = new Map<number, number>();
      for (const x of fretted) perFret.set(x.fret, (perFret.get(x.fret) ?? 0) + 1);
      const separate = !higherBetween && fretted.length <= 4 && Math.max(...perFret.values()) <= 3;
      const barre = !openBetween && 1 + fretted.length - atMin.length <= 4;
      if (!separate && !barre) return -Infinity;
    }
    let sc = 2 * sounding.length - (mod12(low.midi) !== bassPc ? 0.5 : 0);
    const have = new Set(sounding.map((x) => mod12(x.midi)));
    for (const pc of pcs) if (!have.has(pc)) sc -= pc === fifthPc ? 4 : 10;
    // open strings ring and need no finger, but belong with a hand in the first positions, not mixed into shapes up the neck
    const opens = sounding.filter((x) => x.fret === 0).length;
    sc += minF <= 3 ? 1.5 * opens : minF >= 5 ? -opens : 0;
    sc -= 0.5 * minF; // lower positions
    sc -= 0.75 * (maxF - minF) + (maxF - minF >= SPAN ? 2.5 : 0); // stretches; the full four-fret span is hard
    // muted strings between sounding ones cannot be strummed cleanly; muted top strings are less idiomatic than bass ones
    const first = sounding[0].string, last = sounding[sounding.length - 1].string;
    sc -= 6 * (last - first + 1 - sounding.length);
    sc -= 4 * (S - 1 - last);
    // two strings on the same pitch would damp each other
    sc -= 3 * (sounding.length - new Set(sounding.map((x) => x.midi)).size);
    const mean = sounding.reduce((a, x) => a + x.midi, 0) / sounding.length;
    sc -= 0.1 * Math.abs(mean - target);
    return sc;
  };

  for (let pos = 0; pos <= MAX_POSITION; pos++) {
    const cands: (number | null)[][] = tuning.strings.map((open, s) => {
      const list: (number | null)[] = [null];
      const top = tuning.openOnly?.includes(s) ? 0 : pos + SPAN;
      for (let f = 0; f <= top; f++) if ((f === 0 || f >= Math.max(1, pos)) && pcs.includes(mod12(open + f))) list.push(f);
      return list;
    });
    const walk = (s: number) => {
      if (s === S) {
        const sc = score();
        if (sc === -Infinity || (top.length === TOP && sc <= top[TOP - 1].score)) return;
        const id = pick.join(',');
        if (top.some((v) => v.id === id)) return; // the same shape seen from another hand position
        const notes: Fretted[] = [];
        for (let k = 0; k < S; k++) { const f = pick[k]; if (f != null) notes.push({ string: k, fret: f, midi: tuning.strings[k] + f }); }
        // after equal scores, so the first shape found keeps winning ties (as before voice leading existed)
        let at = top.findIndex((v) => sc > v.score);
        if (at < 0) at = top.length;
        top.splice(at, 0, { notes, score: sc, id });
        if (top.length > TOP) top.pop();
        return;
      }
      for (const f of cands[s]) { pick[s] = f; walk(s + 1); }
      pick[s] = null;
    };
    walk(0);
  }
  const out = top.map(({ notes, score: sc }) => ({ notes, score: sc }));
  cache.set(key, out);
  return out;
}

/** Where the hand is: the lowest fretted fret (0 for shapes that only use open strings). */
export function handPosition(v: Fretted[]): number {
  let m = Infinity;
  for (const x of v) if (x.fret > 0 && x.fret < m) m = x.fret;
  return m === Infinity ? 0 : m;
}

/** Effort to go from one voicing to the next: hand shifts along the neck, and strings that change note. */
export function moveCost(a: Fretted[], b: Fretted[]): number {
  const held = new Map(a.map((x) => [x.string, x.midi]));
  let changed = 0;
  for (const x of b) if (held.get(x.string) !== x.midi) changed++;
  return 0.8 * Math.abs(handPosition(a) - handPosition(b)) + 0.3 * changed;
}

/**
 * Voice a chord progression together: the sequence of shapes (one per chord, from each chord's best few) with the
 * best total of shape scores minus the effort of moving between them (dynamic programming over the progression).
 * Chords with no playable shape come back null and break the chain.
 */
export function voiceProgression(chords: number[][], tuning: Tuning): (Fretted[] | null)[] {
  const out: (Fretted[] | null)[] = new Array(chords.length).fill(null);
  let i = 0;
  while (i < chords.length) {
    // a run of consecutive chords that all have shapes
    const run: Voiced[][] = [];
    let j = i;
    for (; j < chords.length; j++) { const c = voicings(chords[j], tuning); if (!c.length) break; run.push(c); }
    if (!run.length) { i = j + 1; continue; }
    const best: number[][] = run.map((c) => c.map(() => -Infinity));
    const from: number[][] = run.map((c) => c.map(() => -1));
    run[0].forEach((v, k) => { best[0][k] = v.score; });
    for (let r = 1; r < run.length; r++) {
      run[r].forEach((v, k) => {
        run[r - 1].forEach((u, q) => {
          const sc = best[r - 1][q] + v.score - moveCost(u.notes, v.notes);
          if (sc > best[r][k]) { best[r][k] = sc; from[r][k] = q; }
        });
      });
    }
    let k = best[run.length - 1].indexOf(Math.max(...best[run.length - 1]));
    for (let r = run.length - 1; r >= 0; r--) { out[i + r] = run[r][k].notes; k = from[r][k]; }
    i = j + 1;
  }
  return out;
}

/**
 * A power chord ("5" chord: root, fifth and octave) on three adjacent strings, with the root of the written lowest
 * note on one of the three lowest strings. Prefers open strings, low strings and the written register.
 */
export function powerChord(pitches: number[], tuning: Tuning): Fretted[] | null {
  if (!pitches.length) return null;
  const low = Math.min(...pitches);
  const root = mod12(low);
  const S = tuning.strings.length;
  let best: Fretted[] | null = null, bestScore = -Infinity;
  for (let s = 0; s <= Math.min(2, S - 3); s++) {
    if (tuning.openOnly?.some((x) => x >= s && x <= s + 2)) continue;
    for (let f = 0; f <= 9; f++) {
      const r = tuning.strings[s] + f;
      if (mod12(r) !== root) continue;
      const frets = [f, r + 7 - tuning.strings[s + 1], r + 12 - tuning.strings[s + 2]];
      if (frets.some((x) => x < 0 || x > 12)) continue;
      const fr = frets.filter((x) => x > 0);
      if (fr.length && Math.max(...fr) - Math.min(...fr) > 3) continue;
      const sc = -0.15 * Math.abs(r - low) - 0.25 * f - 1.0 * s + 0.6 * frets.filter((x) => x === 0).length;
      if (sc > bestScore) { bestScore = sc; best = frets.map((x, k) => ({ string: s + k, fret: x, midi: tuning.strings[s + k] + x })); }
    }
  }
  return best;
}

/** Notes that start together (within 1/50 beat), in time order. */
export function chordGroups(notes: StudioNote[]): StudioNote[][] {
  const sorted = [...notes].sort((a, b) => a.t - b.t || a.p - b.p);
  const out: StudioNote[][] = [];
  for (const n of sorted) {
    const g = out[out.length - 1];
    if (g && Math.abs(n.t - g[0].t) <= 0.02) g.push(n); else out.push([n]);
  }
  return out;
}

/**
 * Strum direction from the rhythm, as a guitarist's hand keeps moving down on the beat and up between:
 * with sixteenths in the part, down on 1 and "&", up on "e" and "a"; with eighths (straight or swung), up on the off-beat;
 * with triplets, alternating through the triplet.
 */
export function strumDirections(starts: number[]): ('down' | 'up')[] {
  const frac = (t: number) => mod12(t * 12) / 12; // position inside the beat, 0..1
  const near = (x: number, y: number) => Math.abs(x - y) < 0.04;
  const fs = starts.map(frac);
  const sixteenths = fs.some((f) => near(f, 0.25) || near(f, 0.75));
  const triplets = !sixteenths && fs.some((f) => near(f, 1 / 3));
  return fs.map((f) => {
    if (sixteenths) return Math.round(f * 4) % 2 ? 'up' : 'down';
    if (triplets) return Math.round(f * 3) % 2 ? 'up' : 'down';
    return f > 0.3 && f < 0.85 ? 'up' : 'down';
  });
}

/** Deterministic jitter in [-0.5, 0.5) from a note position, so renders are repeatable. */
function jitter(a: number, b: number): number {
  let h = Math.imul(Math.round(a * 960) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 1, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x27d4eb2f); h ^= h >>> 13;
  return ((h >>> 0) / 4294967296) - 0.5;
}

export interface GuitarSettings { tuning: Tuning | null; strum: string; speed: number; transpose: number; power: boolean; div: number; lead: boolean }

/** Guitar settings of a track, or null when the track plays its notes as written. */
export function guitarSettings(t: Pick<Track, 'patch'>): GuitarSettings | null {
  const P = t.patch?.engine === 'pluck' ? t.patch.params : null;
  if (!P) return null;
  const voicing = typeof P.voicing === 'string' ? P.voicing : 'off';
  const strum = typeof P.strum === 'string' && (STRUM_MODES as readonly string[]).includes(P.strum) ? P.strum : 'off';
  const tuning = TUNINGS[voicing] ?? null;
  const power = P['chord.style'] === 'power';
  if (!tuning && strum === 'off' && !power) return null;
  const speed = typeof P['strum.speed'] === 'number' ? Math.max(0, Math.min(150, P['strum.speed'])) : 30;
  const transpose = typeof P.transpose === 'number' ? P.transpose : 0;
  const div = P['pick.div'] === 0.25 ? 0.25 : 0.5;
  return { tuning, strum, speed, transpose, power, div, lead: P['voice.lead'] === 1 };
}

/**
 * A picking pattern over one chord, on its strings from low to high. "arpeggio": thumb on the bass, then the fingers
 * up and down the top three strings (p i m a m i). "travis": the thumb alternates between the two lowest strings on
 * every beat while the fingers pick the top strings in between, pinching bass and melody on the first beat.
 * Notes ring until the chord ends, as on a real guitar.
 */
export function pickPattern(mode: 'travis' | 'arpeggio', strings: { p: number; v: number }[], t0: number, d: number, div: number, a?: string): StudioNote[] {
  const n = strings.length;
  const out: StudioNote[] = [];
  if (!n) return out;
  const steps = Math.max(1, Math.round(d / div));
  const v = Math.max(...strings.map((s) => s.v));
  const play = (i: number, t: number, vel: number) => {
    const s = strings[Math.max(0, Math.min(n - 1, i))];
    out.push({ t, d: Math.max(0.05, t0 + d - t), p: s.p, v: Math.max(0.05, Math.min(1, vel)), ...(a ? { a } : {}) });
  };
  const topIdx = [Math.max(0, n - 3), Math.max(0, n - 2), n - 1];
  const perBeat = Math.max(1, Math.round(1 / div));
  for (let k = 0; k < steps; k++) {
    const t = t0 + k * div;
    const onBeat = k % perBeat === 0;
    if (mode === 'arpeggio') {
      const seq = [0, topIdx[0], topIdx[1], topIdx[2], topIdx[1], topIdx[0]];
      play(seq[k % seq.length], t, v * (k % seq.length === 0 ? 0.9 : 0.72));
    } else {
      const beat = Math.floor(k / perBeat);
      if (onBeat) {
        play(beat % 2 === 0 ? 0 : Math.min(1, n - 1), t, v * 0.85); // thumb: root, then the alternate bass
        if (beat % 4 === 0 && n > 2) play(n - 1, t, v * 0.75); // pinch on the first beat
      } else play(k % (2 * perBeat) < perBeat ? n - 1 : n - 2, t, v * 0.7);
    }
  }
  return out;
}

/**
 * The notes of a region as the track performs them (times relative to the region). Tracks without guitar settings get
 * the stored notes back unchanged. `bpmAt` converts the strum time from milliseconds at the local tempo.
 */
export function performNotes(t: Pick<Track, 'patch'>, r: Region, bpmAt: (beat: number) => number): StudioNote[] {
  const notes = r.notes ?? [];
  const G = guitarSettings(t);
  if (!G || notes.length < 2) return notes;
  const groups = chordGroups(notes);
  const chords = groups.filter((g) => g.length >= 2);
  const dirs = strumDirections(chords.map((g) => g[0].t));
  // chord shapes: power chords, full voicings chosen together for the whole progression (voice leading), or each
  // chord's own best shape
  const pitches = chords.map((g) => g.map((n) => n.p + G.transpose));
  const shapes = G.power
    ? pitches.map((c) => powerChord(c, G.tuning ?? TUNINGS.standard))
    : !G.tuning ? chords.map(() => null)
    : G.lead ? voiceProgression(pitches, G.tuning) : pitches.map((c) => voiceChord(c, G.tuning!));
  const out: StudioNote[] = [];
  let ci = 0;
  for (const g of groups) {
    if (g.length < 2) { out.push(g[0]); continue; }
    const dir = G.strum === 'auto' ? dirs[ci] : G.strum === 'up' ? 'up' : 'down';
    const voiced = shapes[ci];
    ci++;
    const t0 = g[0].t;
    const d = Math.max(...g.map((n) => n.d));
    const v = Math.max(...g.map((n) => n.v));
    const a = g.every((n) => n.a === g[0].a) ? g[0].a : undefined;
    // strings in physical order: a real voicing, or the written notes from low to high
    let strings: { p: number; v: number }[] = voiced
      ? voiced.map((x) => ({ p: x.midi - G.transpose, v }))
      : [...g].sort((x, y) => x.p - y.p).map((n) => ({ p: n.p, v: n.v }));
    if (G.strum === 'off') {
      for (const s of strings) out.push({ t: t0, d, p: s.p, v: s.v, ...(a ? { a } : {}) });
      continue;
    }
    if (G.strum === 'travis' || G.strum === 'arpeggio') {
      out.push(...pickPattern(G.strum, strings, t0, d, G.div, a));
      continue;
    }
    // an up-stroke mostly catches the higher strings, and lands softer
    if (dir === 'up' && strings.length >= 5) strings = strings.slice(strings.length - Math.max(3, strings.length - 2));
    const order = dir === 'up' ? [...strings].reverse() : strings;
    const spreadSec = (G.speed / 1000) * (1.2 - 0.4 * v);
    const spread = (spreadSec * bpmAt(r.start + t0)) / 60;
    const n = order.length;
    order.forEach((s, i) => {
      const off = n > 1 ? Math.max(0, (i / (n - 1)) * spread * (1 + 0.15 * jitter(r.start + t0, i))) : 0;
      const vel = Math.max(0.05, Math.min(1, s.v * (1 - (0.15 * i) / Math.max(1, n - 1)) * (dir === 'up' ? 0.85 : 1)));
      out.push({ t: t0 + off, d: Math.max(0.05, d - off), p: s.p, v: vel, ...(a ? { a } : {}) });
    });
  }
  return out;
}
