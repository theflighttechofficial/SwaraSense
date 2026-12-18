// Tempo map and meter map. Every beat <-> second conversion in the Studio goes through here, so tempo changes,
// tempo ramps and time-signature changes are honoured by playback, recording, export and MIDI alike.
// Beats are quarter notes from the song start.

export interface TempoPoint {
  beat: number;
  bpm: number;
  /** true: tempo ramps linearly from the previous point to this one; false: it jumps here */
  ramp?: boolean;
}

export interface MeterPoint {
  /** bar index (0-based) where this meter starts */
  bar: number;
  num: number;
  den: number;
}

interface Seg { beat: number; bpm: number; endBeat: number; endBpm: number; sec: number }

const clampBpm = (b: number) => Math.max(20, Math.min(400, Number.isFinite(b) ? b : 120));

export class TempoMap {
  private segs: Seg[];

  constructor(bpm0: number, changes: TempoPoint[] = []) {
    const pts = [{ beat: 0, bpm: clampBpm(bpm0), ramp: false }, ...changes
      .filter((c) => Number.isFinite(c.beat) && c.beat > 0)
      .map((c) => ({ beat: c.beat, bpm: clampBpm(c.bpm), ramp: !!c.ramp }))]
      .sort((a, b) => a.beat - b.beat);
    const segs: Seg[] = [];
    let sec = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const endBeat = b ? b.beat : Infinity;
      const endBpm = b && b.ramp ? b.bpm : a.bpm;
      segs.push({ beat: a.beat, bpm: a.bpm, endBeat, endBpm, sec });
      if (b) sec += segDur(a.bpm, endBpm, b.beat - a.beat);
    }
    this.segs = segs;
  }

  /** true when there are no tempo changes */
  get constant(): boolean { return this.segs.length === 1; }

  get points(): { beat: number; bpm: number; ramp: boolean }[] {
    return this.segs.map((s, i) => ({ beat: s.beat, bpm: s.bpm, ramp: i > 0 && this.segs[i - 1].endBpm !== this.segs[i - 1].bpm }));
  }

  private segAtBeat(beat: number): Seg {
    const s = this.segs;
    let lo = 0, hi = s.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (s[mid].beat <= beat) lo = mid; else hi = mid - 1;
    }
    return s[lo];
  }

  bpmAt(beat: number): number {
    const s = this.segAtBeat(Math.max(0, beat));
    if (s.endBpm === s.bpm || !Number.isFinite(s.endBeat)) return s.bpm;
    return s.bpm + ((s.endBpm - s.bpm) * (beat - s.beat)) / (s.endBeat - s.beat);
  }

  /** seconds from the song start to `beat` (negative beats extrapolate at the first tempo) */
  secAt(beat: number): number {
    if (beat <= 0) return (beat * 60) / this.segs[0].bpm;
    const s = this.segAtBeat(beat);
    return s.sec + segDur(s.bpm, this.rampEnd(s, beat), beat - s.beat);
  }

  private rampEnd(s: Seg, beat: number): number {
    if (s.endBpm === s.bpm || !Number.isFinite(s.endBeat)) return s.bpm;
    return s.bpm + ((s.endBpm - s.bpm) * (beat - s.beat)) / (s.endBeat - s.beat);
  }

  /** beat reached after `sec` seconds */
  beatAt(sec: number): number {
    if (sec <= 0) return (sec * this.segs[0].bpm) / 60;
    const s = this.segs;
    let lo = 0, hi = s.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (s[mid].sec <= sec) lo = mid; else hi = mid - 1;
    }
    const g = s[lo];
    const dt = sec - g.sec;
    if (g.endBpm === g.bpm || !Number.isFinite(g.endBeat)) return g.beat + (dt * g.bpm) / 60;
    // linear ramp: bpm(b) = v0 + k (b - b0); t(b) = 60/k ln(bpm(b)/v0)
    const k = (g.endBpm - g.bpm) / (g.endBeat - g.beat);
    const bpmNow = g.bpm * Math.exp((dt * k) / 60);
    return g.beat + (bpmNow - g.bpm) / k;
  }

  /** duration in seconds of `beats` beats starting at `from` */
  dur(from: number, beats: number): number {
    return this.secAt(from + beats) - this.secAt(from);
  }
}

function segDur(v0: number, v1: number, beats: number): number {
  if (beats <= 0) return 0;
  if (Math.abs(v1 - v0) < 1e-9) return (beats * 60) / v0;
  const k = (v1 - v0) / beats;
  return (60 / k) * Math.log(v1 / v0);
}

export interface BarInfo { bar: number; beat: number; num: number; den: number; beats: number }

export class MeterMap {
  private segs: { bar: number; beat: number; num: number; den: number; beats: number }[];

  constructor(num: number, den: number, changes: MeterPoint[] = []) {
    const pts = [{ bar: 0, num, den }, ...changes.filter((c) => c.bar > 0 && c.num > 0 && c.den > 0)]
      .map((c) => ({ bar: Math.round(c.bar), num: Math.max(1, Math.min(32, Math.round(c.num))), den: [1, 2, 4, 8, 16].includes(c.den) ? c.den : 4 }))
      .sort((a, b) => a.bar - b.bar)
      .filter((c, i, a) => i === 0 || c.bar !== a[i - 1].bar);
    let beat = 0;
    this.segs = pts.map((c, i) => {
      if (i > 0) { const p = pts[i - 1]; beat += (c.bar - p.bar) * p.num * (4 / p.den); }
      return { ...c, beat, beats: c.num * (4 / c.den) };
    });
  }

  get constant(): boolean { return this.segs.length === 1; }

  /** meter in force at bar `bar` */
  private segAtBar(bar: number) {
    let s = this.segs[0];
    for (const x of this.segs) if (x.bar <= bar) s = x;
    return s;
  }

  private segAtBeat(beat: number) {
    let s = this.segs[0];
    for (const x of this.segs) if (x.beat <= beat + 1e-9) s = x;
    return s;
  }

  /** beat where bar `bar` (0-based) starts */
  barStart(bar: number): number {
    const s = this.segAtBar(bar);
    return s.beat + (bar - s.bar) * s.beats;
  }

  /** bar containing `beat` */
  barAt(beat: number): BarInfo {
    const s = this.segAtBeat(Math.max(0, beat));
    const bar = s.bar + Math.floor((Math.max(0, beat) - s.beat) / s.beats + 1e-9);
    return { bar, beat: s.beat + (bar - s.bar) * s.beats, num: s.num, den: s.den, beats: s.beats };
  }

  /** all bars that start before `until` */
  bars(until: number): BarInfo[] {
    const out: BarInfo[] = [];
    for (let bar = 0; ; bar++) {
      const beat = this.barStart(bar);
      if (beat >= until - 1e-9) break;
      const s = this.segAtBar(bar);
      out.push({ bar, beat, num: s.num, den: s.den, beats: s.beats });
      if (out.length > 20000) break;
    }
    return out;
  }

  /** metronome ticks (one per denominator unit) from 0 to `until` */
  ticks(until: number): { t: number; accent: boolean }[] {
    const out: { t: number; accent: boolean }[] = [];
    for (const b of this.bars(until)) {
      const step = 4 / b.den;
      for (let i = 0; i < b.num; i++) {
        const t = b.beat + i * step;
        if (t >= until - 1e-9) break;
        out.push({ t, accent: i === 0 });
      }
    }
    return out;
  }

  /** "bar.beat.sixteenth" display, 1-based */
  format(beat: number): string {
    const b = this.barAt(beat);
    const inBar = Math.max(0, beat - b.beat);
    const unit = 4 / b.den;
    const bt = Math.floor(inBar / unit + 1e-9);
    const tick = Math.floor(((inBar - bt * unit) / unit) * 4 + 1e-9) + 1;
    return `${b.bar + 1}.${bt + 1}.${tick}`;
  }
}

// Projects are immutable snapshots, so the maps can be cached per project object.
export interface TimedProject { bpm: number; timeSig: { num: number; den: number }; tempoMap?: TempoPoint[]; meterMap?: MeterPoint[] }
const tempoCache = new WeakMap<object, TempoMap>();
const meterCache = new WeakMap<object, MeterMap>();

export function tempoOf(p: TimedProject): TempoMap {
  let m = tempoCache.get(p);
  if (!m) { m = new TempoMap(p.bpm, p.tempoMap ?? []); tempoCache.set(p, m); }
  return m;
}

export function meterOf(p: TimedProject): MeterMap {
  let m = meterCache.get(p);
  if (!m) { m = new MeterMap(p.timeSig.num, p.timeSig.den, p.meterMap ?? []); meterCache.set(p, m); }
  return m;
}
