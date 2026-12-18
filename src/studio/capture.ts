// MIDI capture ("capture what I just played", 3.0, Phase 9, FEATURES.md F9.4): the Studio keeps the last notes played
// on a MIDI keyboard, recording or not, and turns the last phrase into a region on request. Pure apart from the
// buffer object; the listener lives in the Studio view.
import type { StudioNote } from './model';

export interface HeldEvent {
  p: number;
  v: number;
  on: boolean;
  /** milliseconds (any clock, the same for every event) */
  at: number;
  /** the transport's beat when it was playing, else absent */
  beat?: number;
}

/** The last `max` note events. */
export class CaptureBuffer {
  private ev: HeldEvent[] = [];
  readonly max: number;
  constructor(max = 2000) { this.max = max; }
  push(e: HeldEvent): void {
    this.ev.push(e);
    if (this.ev.length > this.max) this.ev.splice(0, this.ev.length - this.max);
  }
  get events(): readonly HeldEvent[] { return this.ev; }
  clear(): void { this.ev = []; }
}

/** The events of the last phrase: everything after the last silence (no key down) longer than `gapMs`. */
export function lastPhrase(ev: readonly HeldEvent[], gapMs = 2000): HeldEvent[] {
  let start = 0;
  const down = new Set<number>();
  let lastOff = -Infinity;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    if (e.on) {
      if (!down.size && e.at - lastOff > gapMs) start = i;
      down.add(e.p);
    } else if (down.delete(e.p) && !down.size) lastOff = e.at;
  }
  return ev.slice(start);
}

/**
 * Notes of a phrase. Played with the transport running, notes keep their beats (`start` = the first note's beat);
 * otherwise their timing comes from the clock at `bpm`, starting at beat 0 of the result.
 */
export function phraseNotes(ev: readonly HeldEvent[], bpm: number): { notes: StudioNote[]; start: number | null } {
  const ons = ev.filter((e) => e.on);
  if (!ons.length) return { notes: [], start: null };
  const timed = ons.every((e) => e.beat !== undefined) && ev.filter((e) => !e.on).every((e) => e.beat !== undefined);
  const beatOf = (e: HeldEvent) => (timed ? e.beat! : (e.at * bpm) / 60000);
  const t0 = beatOf(ons[0]);
  const lastAt = Math.max(...ev.map(beatOf));
  const open = new Map<number, HeldEvent>();
  const notes: StudioNote[] = [];
  const close = (on: HeldEvent, end: number) => {
    const t = beatOf(on) - t0;
    notes.push({ t: Math.round(t * 1e6) / 1e6, d: Math.max(1 / 32, Math.round((end - beatOf(on)) * 1e6) / 1e6), p: on.p, v: Math.max(0.05, Math.min(1, on.v)) });
  };
  for (const e of ev) {
    if (e.on) {
      const prev = open.get(e.p);
      if (prev) close(prev, beatOf(e));
      open.set(e.p, e);
    } else {
      const on = open.get(e.p);
      if (on) { close(on, beatOf(e)); open.delete(e.p); }
    }
  }
  // keys still down: held to the last event, at least a quarter beat
  for (const on of open.values()) close(on, Math.max(lastAt, beatOf(on) + 0.25));
  notes.sort((a, b) => a.t - b.t || a.p - b.p);
  return { notes, start: timed ? t0 : null };
}
