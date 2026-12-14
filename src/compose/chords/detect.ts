// Chord ID from notes (FEATURES.md F6.2): a pitch-class histogram per window (weighted by duration, velocity and
// beat strength) is matched against chord templates, then smoothed by dynamic programming with a penalty for
// changing chord. Works on any notes: generated parts, MIDI the user drew, or (Phase 12) notes transcribed from audio.
import type { NoteEv } from '../../generate/types';
import { beatInfo, type ChordEvent, type TalaInfo } from '../context';
import { SHAPES } from './candidates';
import { chordIntervals, pc, romanNumeral, type Extension, type Quality } from './model';

export interface DetectOptions {
  /** window length in beats (default 1) */
  windowBeats?: number;
  /** song length in beats (default: the end of the last note) */
  length?: number;
  /** tala for beat strength; without it every onset counts the same */
  tala?: TalaInfo;
  /** only templates whose tones lie in these pitch classes (a raga), plus "no chord" */
  ragaNotes?: readonly number[];
  /** cost of changing chord between windows, relative to a window's score (default 0.18) */
  changePenalty?: number;
}

interface Template { root: number; quality: Quality; extensions: Extension[]; tones: number[]; weight: number }

function templates(ragaNotes?: readonly number[]): Template[] {
  const out: Template[] = [];
  for (let root = 0; root < 12; root++) {
    for (const s of SHAPES) {
      const tones = chordIntervals(s.quality, s.extensions).map((iv) => pc(root + iv));
      if (ragaNotes && !tones.every((x) => ragaNotes.includes(x))) continue;
      out.push({ root, quality: s.quality, extensions: [...s.extensions], tones, weight: s.weight });
    }
  }
  return out;
}

interface Window { hist: number[]; total: number; bass: number | null }

function windows(notes: readonly NoteEv[], len: number, win: number, tala?: TalaInfo): Window[] {
  const n = Math.max(1, Math.ceil(len / win - 1e-9));
  const out: Window[] = Array.from({ length: n }, () => ({ hist: new Array<number>(12).fill(0), total: 0, bass: null }));
  const low: (number | null)[] = new Array(n).fill(null);
  for (const note of notes) {
    const a = Math.max(0, Math.floor(note.t / win)), b = Math.min(n - 1, Math.floor((note.t + note.d - 1e-9) / win));
    for (let i = a; i <= b; i++) {
      const t0 = i * win, ov = Math.min(note.t + note.d, t0 + win) - Math.max(note.t, t0);
      if (ov <= 1e-9) continue;
      const onset = note.t >= t0 - 1e-9 && note.t < t0 + win;
      const strength = onset ? 1 + (tala ? beatInfo({ tala }, note.t).strength : 0.5) : 1;
      const w = ov * Math.max(0.05, note.v) * strength;
      out[i].hist[pc(note.p)] += w;
      out[i].total += w;
      // the bass: the lowest pitch that sounds for at least a quarter of the window
      if (ov >= win * 0.25 && (low[i] === null || note.p < low[i]!)) low[i] = note.p;
    }
  }
  out.forEach((w, i) => { w.bass = low[i] === null ? null : pc(low[i]!); });
  return out;
}

/**
 * Match score of a template against a window, about 0-1.3 (higher is better), and whether the bass was read as a
 * pedal: a bass note outside the chord (a triad over a held Sa, say) is set aside at a small cost instead of
 * counting against the chord.
 */
function score(t: Template, w: Window): { s: number; pedal: boolean } {
  if (w.total <= 0) return { s: 0, pedal: false };
  const fit = (skip: number | null) => {
    const total = w.total - (skip === null ? 0 : w.hist[skip]);
    if (total <= 0) return -Infinity;
    let inside = 0;
    for (const x of t.tones) inside += w.hist[x];
    const outside = total - inside;
    const missing = t.tones.filter((x) => w.hist[x] < w.total * 0.04).length;
    return (inside - 1.5 * outside) / total - 0.3 * missing;
  };
  let s = fit(null), pedal = false;
  if (w.bass !== null) {
    if (w.bass === t.root) s += 0.3;
    else if (t.tones.includes(w.bass)) s += 0.08;
    else {
      const p = fit(w.bass) - 0.1;
      if (p > s) { s = p; pedal = true; }
    }
  }
  // between two templates that explain the notes equally, the simpler and more common one wins
  return { s: s - 0.04 * t.extensions.length + 0.02 * t.weight, pedal };
}

/** Chords found in the notes (pitches relative to Sa, times in beats). Windows with no notes get no chord. */
export function detectChords(notes: readonly NoteEv[], o: DetectOptions = {}): ChordEvent[] {
  const win = o.windowBeats ?? 1;
  const len = o.length ?? notes.reduce((m, n) => Math.max(m, n.t + n.d), 0);
  if (len <= 0) return [];
  const T = templates(o.ragaNotes);
  const W = windows(notes, len, win, o.tala);
  const change = o.changePenalty ?? 0.18;
  // states: one per template, plus "no chord" (index T.length) for silent windows
  const S = T.length + 1;
  const local = W.map((w) => {
    const row = new Array<number>(S);
    if (w.total <= 0) { row.fill(10); row[T.length] = 0; return row; }
    for (let i = 0; i < T.length; i++) row[i] = -score(T[i], w).s;
    row[T.length] = 10;
    return row;
  });
  let cost = local[0].slice();
  const back: Int32Array[] = [];
  for (let k = 1; k < W.length; k++) {
    // best previous state overall, to price a change in O(S)
    let bi = 0;
    for (let i = 1; i < S; i++) if (cost[i] < cost[bi]) bi = i;
    const next = new Array<number>(S), bk = new Int32Array(S);
    for (let j = 0; j < S; j++) {
      const stay = cost[j], move = cost[bi] + (j === T.length || bi === T.length ? 0 : change);
      if (stay <= move) { next[j] = stay + local[k][j]; bk[j] = j; } else { next[j] = move + local[k][j]; bk[j] = bi; }
    }
    back.push(bk);
    cost = next;
  }
  let end = 0;
  for (let j = 1; j < S; j++) if (cost[j] < cost[end]) end = j;
  const path = new Array<number>(W.length);
  path[W.length - 1] = end;
  for (let k = W.length - 1; k > 0; k--) path[k - 1] = back[k - 1][path[k]];

  const out: ChordEvent[] = [];
  path.forEach((s, k) => {
    if (s === T.length) return;
    const t = k * win, d = Math.min(win, len - t);
    const tp = T[s];
    const wb = W[k].bass;
    const bass = wb !== null && wb !== tp.root && (tp.tones.includes(wb) || score(tp, W[k]).pedal) ? wb : undefined;
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.t + prev.d - t) < 1e-9 && prev.root === tp.root && prev.quality === tp.quality && prev.extensions.join() === tp.extensions.join() && prev.bass === bass) { prev.d += d; return; }
    out.push({
      t, d, root: tp.root, quality: tp.quality, extensions: [...tp.extensions], ...(bass !== undefined ? { bass } : {}),
      // with a raga every template is inside it; without one, raga safety is unknown and reported as false
      function: romanNumeral(tp), ragaSafe: !!o.ragaNotes,
    });
  });
  return out;
}
