// Raga grammar: walking along arohanam (up) / avarohanam (down) paths across octaves,
// so every generated or edited melody keeps the raga's movement rules (including vakra turns).
import type { Raga } from '../theory/ragas';
import { DEFAULT_VARIANT, SWARA_SEMITONE } from '../theory/swaras';

export type Mode = 'up' | 'down';

export class Grammar {
  readonly raga: Raga;
  readonly aroSeq: number[];
  readonly avSeq: number[];
  readonly lo: number;
  readonly hi: number;
  readonly pitches: number[]; // all raga pitches in [lo, hi]
  private dist: Map<number, Map<number, number>> = new Map();

  constructor(raga: Raga, lo = -12, hi = 24) {
    this.raga = raga;
    this.lo = lo;
    this.hi = hi;
    const aroCore = raga.aro.slice(0, -1);
    const avCore = raga.avaro.slice(0, -1);
    const aroSeq: number[] = [];
    const avSeq: number[] = [];
    for (let k = -3; k <= 3; k++) for (const p of aroCore) aroSeq.push(p + 12 * k);
    for (let k = 3; k >= -3; k--) for (const p of avCore) avSeq.push(p + 12 * k);
    this.aroSeq = aroSeq;
    this.avSeq = avSeq;
    const set = new Set<number>();
    for (let p = lo; p <= hi; p++) if (raga.notes.includes(((p % 12) + 12) % 12)) set.add(p);
    this.pitches = [...set].sort((a, b) => a - b);
  }

  inRange(p: number): boolean {
    return p >= this.lo && p <= this.hi;
  }

  isNote(p: number): boolean {
    return this.raga.notes.includes(((p % 12) + 12) % 12);
  }

  /** Index of pitch p in the mode's sequence; prefers an occurrence that keeps moving in that direction. */
  indexOf(mode: Mode, p: number): number {
    const seq = mode === 'up' ? this.aroSeq : this.avSeq;
    let fallback = -1;
    for (let i = 0; i < seq.length - 1; i++) {
      if (seq[i] !== p) continue;
      if (fallback < 0) fallback = i;
      if (mode === 'up' ? seq[i + 1] > p : seq[i + 1] < p) return i;
    }
    if (fallback >= 0) return fallback;
    // p not on this path: position just before the first element beyond p
    if (mode === 'up') {
      const j = seq.findIndex((v) => v > p);
      return Math.max(0, j - 1);
    }
    const j = seq.findIndex((v) => v < p);
    return Math.max(0, j - 1);
  }

  /** First occurrence of p on the mode's path (keeps vakra detours such as Begada's S G R G M). */
  firstIndexOf(mode: Mode, p: number): number {
    const seq = mode === 'up' ? this.aroSeq : this.avSeq;
    const i = seq.indexOf(p);
    return i >= 0 ? i : this.indexOf(mode, p);
  }

  /** k steps along the mode's path starting from pitch p. */
  move(mode: Mode, p: number, k = 1): number {
    const seq = mode === 'up' ? this.aroSeq : this.avSeq;
    let i = this.indexOf(mode, p);
    if (seq[i] !== p) {
      // p is off-path: first step lands on the next path note
      i += 1;
      k -= 1;
    }
    return seq[Math.max(0, Math.min(seq.length - 1, i + k))];
  }

  up(p: number, k = 1): number {
    return this.move('up', p, k);
  }
  down(p: number, k = 1): number {
    return this.move('down', p, k);
  }

  /** Is prev -> next a legal stepwise move (one path step in its direction)? */
  isStep(prev: number, next: number): boolean {
    if (prev === next) return true;
    return next > prev ? this.up(prev) === next : this.down(prev) === next;
  }

  /** Is prev -> next consistent with the raga (allows leaps that skip path notes in the right direction). */
  isLegal(prev: number, next: number): boolean {
    if (prev === next) return this.isNote(next);
    const mode: Mode = next > prev ? 'up' : 'down';
    let p = prev;
    for (let i = 0; i < 8; i++) {
      p = this.move(mode, p, 1);
      if (p === next) return true;
      if (mode === 'up' ? p > next : p < next) return false;
    }
    return false;
  }

  /** Shortest number of path steps from a to b (turning is free). */
  steps(a: number, b: number): number {
    if (a === b) return 0;
    let row = this.dist.get(a);
    if (!row) {
      row = new Map();
      this.dist.set(a, row);
      const q = [a];
      row.set(a, 0);
      while (q.length) {
        const x = q.shift()!;
        const dx = row.get(x)!;
        if (dx > 40) break;
        for (const y of [this.up(x), this.down(x)]) {
          if (y < this.lo - 12 || y > this.hi + 12 || row.has(y)) continue;
          row.set(y, dx + 1);
          q.push(y);
        }
      }
    }
    return row.get(b) ?? 99;
  }

  nearestNote(p: number): number {
    let best = this.pitches[0] ?? 0;
    for (const q of this.pitches) if (Math.abs(q - p) < Math.abs(best - p)) best = q;
    return best;
  }

  /** Raga note immediately above / below p (by pitch, ignoring path). */
  neighborAbove(p: number): number {
    for (let q = p + 1; q <= p + 6; q++) if (this.isNote(q)) return q;
    return p + 2;
  }
  neighborBelow(p: number): number {
    for (let q = p - 1; q >= p - 6; q--) if (this.isNote(q)) return q;
    return p - 2;
  }

  /**
   * Resolve a typed swara letter (S R G M P D N, optional variant digit) to a pitch class,
   * choosing between two variants of the same letter by melodic direction.
   */
  resolveLetter(letter: string, variant: string | null, prevPitch: number | null, octave: number): { pitch: number; outside: boolean } {
    const L = letter.toUpperCase();
    if (L === 'S' || L === 'P') return { pitch: SWARA_SEMITONE[L] + 12 * octave, outside: L === 'P' && !this.isNote(7) };
    if (variant) {
      const pc = SWARA_SEMITONE[L + variant];
      if (pc !== undefined) return { pitch: pc + 12 * octave, outside: !this.isNote(pc) };
    }
    const cands = Object.entries(this.raga.labels)
      .filter(([, tok]) => tok[0] === L)
      .map(([pc]) => Number(pc));
    if (cands.length === 0) {
      const pc = SWARA_SEMITONE[DEFAULT_VARIANT[L]];
      return { pitch: pc + 12 * octave, outside: true };
    }
    if (cands.length === 1 || prevPitch === null) return { pitch: cands[0] + 12 * octave, outside: false };
    // two variants (e.g. Sindhu Bhairavi R2 up / R1 down): pick by direction
    const aro = new Set(this.raga.aro.map((x) => ((x % 12) + 12) % 12));
    const av = new Set(this.raga.avaro.map((x) => ((x % 12) + 12) % 12));
    let best = cands[0];
    for (const pc of cands) {
      const pitch = pc + 12 * octave;
      if (pitch > prevPitch && aro.has(pc)) best = pc;
      if (pitch < prevPitch && av.has(pc) && !aro.has(pc)) best = pc;
    }
    return { pitch: best + 12 * octave, outside: false };
  }
}

/** Stateful walker: remembers its position on the path, so vakra detours play out in order. */
export class Walker {
  readonly g: Grammar;
  mode: Mode;
  private idx: number;

  constructor(g: Grammar, p: number, mode: Mode = 'up') {
    this.g = g;
    this.mode = mode;
    this.idx = g.firstIndexOf(mode, p);
    if (this.seq[this.idx] !== p) this.idx = Math.min(this.seq.length - 1, this.idx + 1);
  }

  private get seq(): number[] {
    return this.mode === 'up' ? this.g.aroSeq : this.g.avSeq;
  }

  get pitch(): number {
    return this.seq[this.idx];
  }

  peek(k = 1): number {
    const s = this.seq;
    return s[Math.max(0, Math.min(s.length - 1, this.idx + k))];
  }

  step(k = 1): number {
    this.idx = Math.max(0, Math.min(this.seq.length - 1, this.idx + k));
    return this.pitch;
  }

  turn(): void {
    const p = this.pitch;
    this.mode = this.mode === 'up' ? 'down' : 'up';
    this.idx = this.g.indexOf(this.mode, p);
    // if p is not on the new path, idx points just before; stepping lands on the next legal note
  }

  /** What pitch would a turn followed by k steps give? */
  peekTurn(k = 1): number {
    const p = this.pitch;
    const mode: Mode = this.mode === 'up' ? 'down' : 'up';
    return this.g.move(mode, p, k);
  }

  jumpTo(p: number, mode: Mode): void {
    this.mode = mode;
    this.idx = this.g.indexOf(mode, p);
    if (this.seq[this.idx] !== p) {
      const j = this.seq.indexOf(p);
      if (j >= 0) this.idx = j;
    }
  }
}
