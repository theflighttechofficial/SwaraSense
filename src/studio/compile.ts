// Flatten a Studio project into a time-sorted event list for the scheduler and offline renderer.
import type { Project, StudioHit, StudioNote, Track } from './model';
import { performNotes } from './instruments/guitar';
import { withDefaultArt, withSlides } from './instruments/artic';
import { pedalNotes } from './instruments/pedal';
import { arpNotes } from './instruments/arp';
import type { SingReq } from './instruments/phones';
import { isSinger, singEvents } from './instruments/sing';
import { meterOf, tempoOf } from './tempo';
import { sustainNotes } from './cc';
import { notePlays } from './edit';
import { patternHits } from './drummachine';
import { audibleIds } from './mix/plan';
import { FREEZE_REGION, isFrozen } from './freeze';

export type StudioEv =
  | { t: number; kind: 'note'; track: string; n: StudioNote; d: number; /** 3.0 (Phase 16): what a guide voice sings on it */ sing?: SingReq }
  | { t: number; kind: 'hit'; track: string; h: StudioHit }
  | { t: number; kind: 'audio'; track: string; region: string; d: number }
  | { t: number; kind: 'click'; accent: boolean };

/**
 * Which tracks (and buses) are audible given mute and solo. 3.0 (Phase 10): a soloed bus solos the tracks that reach
 * it, and a muted VCA mutes its tracks (src/studio/mix/plan.ts); without buses this is the 2.0 rule.
 */
export function audibleTracks(p: Project): Set<string> {
  return audibleIds(p);
}

function trackEvents(tr: Track, out: StudioEv[], bpmAt: (beat: number) => number, nextBar: (beat: number) => number) {
  for (const r of tr.regions) {
    const end = r.start + r.length;
    // a plucked-string patch's default articulation marks the unmarked notes, "slide in" marks become pitch slides, guitar tracks strum and re-voice chords, synths with the arpeggiator on
    // play their chords as arpeggios, and keyboards with a sustain pedal setting hold their notes; every other track
    // gets its stored notes unchanged
    // notes with a probability are drawn first (seeded by the note), so strums, arps and the pedal see only what plays
    const played = r.notes?.some((n) => n.pr !== undefined) ? { ...r, notes: r.notes.filter((n, i) => notePlays(r.id, n, i)) } : r;
    if (played.notes) for (const n of sustainNotes(r, pedalNotes(tr, played, arpNotes(tr, played, performNotes(tr, withSlides(withDefaultArt(tr, played)), bpmAt)), nextBar))) {
      const t = r.start + n.t;
      if (n.t < 0 || t >= end - 1e-6) continue; // notes outside the region are hidden, not deleted
      out.push({ t, kind: 'note', track: tr.id, n, d: Math.min(n.d, end - t) });
    }
    if (r.hits) for (const h of r.hits) {
      const t = r.start + h.t;
      if (h.t < 0 || t >= end - 1e-6) continue;
      out.push({ t, kind: 'hit', track: tr.id, h });
    }
    // a drum-machine region plays its pattern over its whole length (3.0, Phase 8)
    const pat = r.pattern ? tr.patterns?.find((x) => x.id === r.pattern) : undefined;
    if (pat) for (const h of patternHits(pat, r.length, r.id)) out.push({ t: r.start + h.t, kind: 'hit', track: tr.id, h });
    if (r.audio) out.push({ t: r.start, kind: 'audio', track: tr.id, region: r.id, d: r.length });
  }
}

/**
 * All events, sorted. Mute/solo is applied by the mixer (gain), not here, so solo changes are instant;
 * pass `onlyTrack` to compile a single track (stems).
 */
export function compileEvents(p: Project, opts: { onlyTrack?: string; metronome?: boolean; until?: number } = {}): StudioEv[] {
  const out: StudioEv[] = [];
  const T = tempoOf(p), M = meterOf(p);
  const bpmAt = (b: number) => T.bpmAt(b);
  const nextBar = (b: number) => { const bar = M.barAt(b); return bar.beat + bar.beats; };
  for (const tr of p.tracks) {
    if (opts.onlyTrack && tr.id !== opts.onlyTrack) continue;
    // a frozen track (3.0, Phase 11) plays its rendered file from the song start instead of its notes and regions
    if (tr.freeze && isFrozen(p, tr)) out.push({ t: 0, kind: 'audio', track: tr.id, region: FREEZE_REGION, d: T.beatAt(tr.freeze.at + tr.freeze.dur) + 1 });
    else if (isSinger(tr)) {
      // the guide voice (3.0, Phase 16) reads the words over the whole track: notes in one breath join across regions
      const own: StudioEv[] = [];
      trackEvents(tr, own, bpmAt, nextBar);
      out.push(...singEvents(p, tr, own.filter((e) => e.kind === 'note'), (b) => T.secAt(b)), ...own.filter((e) => e.kind !== 'note'));
    } else trackEvents(tr, out, bpmAt, nextBar);
  }
  if (opts.metronome) {
    const end = opts.until ?? Math.max(p.lengthBeats, ...out.map((e) => e.t + 1));
    // one click per denominator unit, accented on each downbeat, following time-signature changes
    for (const c of meterOf(p).ticks(end)) out.push({ t: c.t, kind: 'click', accent: c.accent });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** Song end: last event end, rounded up to a whole bar (of whatever meter is in force there). */
export function projectEnd(p: Project): number {
  const M = meterOf(p);
  let end = 0;
  for (const tr of p.tracks) for (const r of tr.regions) end = Math.max(end, r.start + r.length);
  const b = M.barAt(end);
  const rounded = end > b.beat + 1e-9 ? b.beat + b.beats : b.beat;
  return Math.max(M.barStart(1), rounded);
}

/** Value of an automation lane at beat t (linear between points; before/after holds the end values). */
export function autoValue(points: { t: number; v: number }[], t: number, fallback: number): number {
  if (!points.length) return fallback;
  if (t <= points[0].t) return points[0].v;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (t <= b.t) return b.t === a.t ? b.v : a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
  }
  return points[points.length - 1].v;
}
