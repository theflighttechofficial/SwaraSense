// Live loops (Phase 17, FEATURES.md F17.1): the song's sections and drum patterns as cells that are started by hand, each
// on the next sama, anga, bar or beat of the tala. A performance is a list of launches per track. From it this file makes
// an ordinary project, with the functions of the arranger (sections.ts): the one the engine plays while the performance
// goes on, and the one that is written to the timeline afterwards. Both hold the same copies of the song's regions under
// the same ids, so what is written is what was heard. Pure: a project and a performance in, a new project out.
import { contextFromProject, defaultSection, parseContext, type ContextSection } from '../compose/context';
import { TALAS, type Anga, type Tala } from '../generate/rhythm';
import { SECTION_COLORS } from '../generate/types';
import { autoValue } from './compile';
import { octavesOf } from './guideVocal';
import { beatsPerBar, type AutoPoint, type Project, type Region, type Track } from './model';
import { cutRegion, moveLane, moveSpans, sectionsOf, type Piece } from './sections';

const EPS = 1e-6;

/** What a cell plays, over and over: a stretch of the song (one of its sections), or a pattern of the track. */
export type LiveCell = { from: number; to: number } | { pattern: string };
/** From beat `at` of the performance on, the track plays the cell (null: nothing). */
export interface Launch { at: number; cell: LiveCell | null }
/** A performance: the launches of each track in time order, by track id. A track without any has not played yet. */
export type LiveSet = Readonly<Record<string, readonly Launch[]>>;

export const QUANTISE = [
  { id: 'sama', label: 'Next sama', plain: 'Changes wait for beat 1 of the rhythm cycle.' },
  { id: 'anga', label: 'Next anga', plain: 'Changes wait for the next part of the rhythm cycle, for example 4 + 2 + 2 beats in Adi.' },
  { id: 'bar', label: 'Next bar', plain: 'Changes wait for the next bar.' },
  { id: 'beat', label: 'Next beat', plain: 'Changes come on the next beat.' },
  { id: 'round', label: 'Section end', plain: 'Changes wait until the section that is playing has come to its end.' },
] as const;
export type Quantise = (typeof QUANTISE)[number]['id'];

/** The cycle that launches wait for: the project's tala, or its bar where the meter does not fit the tala. */
export function cycleOf(p: Project): Pick<Tala, 'beats' | 'groups' | 'angas'> {
  const t: Tala | undefined = TALAS[p.tala];
  const bar = beatsPerBar(p);
  const fits = (a: number, b: number) => Math.abs(a / b - Math.round(a / b)) < EPS;
  if (t && (fits(t.beats, bar) || fits(bar, t.beats))) return t;
  return { beats: bar, groups: [bar], angas: Array.from({ length: Math.ceil(bar) }, (_, i): Anga => (i ? '-' : 'clap')) };
}

/** The first beat, not before `after`, on which a launch may happen. (`set` is asked for the end of a section.) */
export function boundary(p: Project, q: Quantise, after: number, set: LiveSet = {}): number {
  if (q === 'round') return roundEnd(p, set, after) ?? boundary(p, 'sama', after);
  const c = cycleOf(p);
  const step = q === 'beat' ? 1 : q === 'bar' ? beatsPerBar(p) : c.beats;
  const k = Math.ceil(after / step - EPS);
  if (q !== 'anga') return Math.max(0, k * step);
  let at = Math.max(0, k - 1) * step;
  for (;;) for (const g of c.groups) { if (at >= after - EPS) return at; at += g; }
}

export const sameCell = (a: LiveCell | null | undefined, b: LiveCell | null | undefined): boolean =>
  a === b || (!!a && !!b && ('pattern' in a ? 'pattern' in b && a.pattern === b.pattern : !('pattern' in b) && Math.abs(a.from - b.from) < EPS && Math.abs(a.to - b.to) < EPS));

const latest = (lane: readonly Launch[], beat: number): Launch | undefined => lane.filter((l) => l.at <= beat + EPS).pop();
/** The launch a track is playing at a beat. */
export const launchAt = (set: LiveSet, track: string, beat: number): Launch | undefined => latest(set[track] ?? [], beat);
/** The launch a track is waiting for at a beat. */
export const queuedAt = (set: LiveSet, track: string, beat: number): Launch | undefined => set[track]?.find((l) => l.at > beat + EPS);

/** Where the longest section that plays at `after` comes to its end (null when none plays). */
function roundEnd(p: Project, set: LiveSet, after: number): number | null {
  let len = 0, end: number | null = null;
  for (const t of p.tracks) {
    const l = launchAt(set, t.id, after);
    if (!l?.cell || 'pattern' in l.cell) continue;
    const n = loopBeats(p, l.cell), at = l.at + Math.max(1, Math.ceil((after - l.at) / n - EPS)) * n;
    if (n > len + EPS || (n > len - EPS && at < end!)) { len = n; end = at; }
  }
  return end;
}

/** A track plays a cell from a beat on; what it was to play from there is dropped. Null stops it. */
export function launch(set: LiveSet, track: string, at: number, cell: LiveCell | null): LiveSet {
  const before = (set[track] ?? []).filter((l) => l.at < at - EPS);
  // a track that is silent has nothing to stop
  return { ...set, [track]: !cell && !before[before.length - 1]?.cell ? before : [...before, { at, cell }] };
}

/** Takes back what a track is waiting for: it goes on with what it plays. */
export const unlaunch = (set: LiveSet, track: string, beat: number): LiveSet => ({ ...set, [track]: (set[track] ?? []).filter((l) => l.at <= beat + EPS) });

/** Does a track have anything to play in a stretch of the song? */
export function hasContent(t: Track, from: number, to: number): boolean {
  return t.regions.some((r) => {
    if (r.start >= to - EPS || r.start + r.length <= from + EPS) return false;
    const inside = (x: { t: number }) => x.t >= -EPS && x.t < r.length - EPS && r.start + x.t >= from - EPS && r.start + x.t < to - EPS;
    return !!r.audio || !!r.pattern || !!r.notes?.some(inside) || !!r.hits?.some(inside);
  });
}

/** Every track goes to a stretch of the song together; those with nothing in it fall silent. */
export function launchScene(p: Project, set: LiveSet, at: number, s: { from: number; to: number }): LiveSet {
  return p.tracks.reduce((q, t) => launch(q, t.id, at, hasContent(t, s.from, s.to) ? { from: s.from, to: s.to } : null), set);
}

export const stopAll = (p: Project, set: LiveSet, at: number): LiveSet => p.tracks.reduce((q, t) => launch(q, t.id, at, null), set);

/** Seconds from a tap to the earliest moment it can change anything: what comes sooner is on its way to the speakers. */
const LEAD = 0.3;
/** From this beat on a tap at `beat` can still change things. */
const soon = (p: Project, beat: number) => beat + (LEAD * p.bpm) / 60;
const waitingOut = (set: LiveSet, beat: number): LiveSet => Object.fromEntries(Object.keys(set).map((id) => [id, set[id].filter((l) => l.at <= beat + EPS)]));

/**
 * A tap on a cell at `beat` of the performance: the track goes to it at the next boundary, or stops there when the cell
 * is the one that plays (null: stops). While the track waits for a change, a tap on what it waits for or on what it
 * plays takes the change back.
 */
export function tapCell(p: Project, set: LiveSet, q: Quantise, beat: number, track: string, cell: LiveCell | null): LiveSet {
  const from = soon(p, beat), waits = queuedAt(set, track, from), now = launchAt(set, track, from)?.cell ?? null;
  const rest = unlaunch(set, track, from);
  if (waits && (sameCell(waits.cell, cell) || sameCell(now, cell))) return rest;
  return launch(rest, track, boundary(p, q, from, rest), sameCell(now, cell) ? null : cell);
}

/** A tap on a section at `beat`: every track goes to it (from its beginning, also when it plays already). Null: all stop. */
export function tapScene(p: Project, set: LiveSet, q: Quantise, beat: number, s: { from: number; to: number } | null): LiveSet {
  const from = soon(p, beat), rest = waitingOut(set, from), at = boundary(p, q, from, rest);
  return s ? launchScene(p, rest, at, s) : stopAll(p, rest, at);
}

/** The length a stretch of the song repeats at: its own, filled up to a whole bar so that it stays on the tala. */
export function loopBeats(p: Project, c: { from: number; to: number }): number {
  const bar = beatsPerBar(p);
  return Math.max(1, Math.ceil((c.to - c.from) / bar - 1e-4)) * bar;
}

const at3 = (x: number) => Math.round(x * 1000) / 1000;

/** A part of the performance: what is over by `from` is left out, no repeat starts at `upTo` or later, and nothing sounds past `end`. */
interface Window { from: number; upTo: number; end: number }

/** The regions a track plays: copies of what the song has in each cell. */
function laneRegions(p: Project, t: Track, lane: readonly Launch[], w: Window): Region[] {
  const out: Region[] = [];
  lane.forEach((l, i) => {
    const till = Math.min(w.end, lane[i + 1]?.at ?? Infinity), last = Math.min(till, w.upTo);
    const c = l.cell;
    if (!c || till <= w.from + EPS || l.at >= last - EPS) return;
    if ('pattern' in c) {
      const pat = t.patterns?.find((x) => x.id === c.pattern);
      if (pat) out.push({ id: `${t.id}~${pat.id}~${at3(l.at)}`, name: pat.name, start: l.at, length: last - l.at, pattern: pat.id });
      return;
    }
    const len = loopBeats(p, c);
    for (let at = l.at + Math.max(0, Math.floor((w.from - l.at) / len)) * len; at < last - EPS; at += len) {
      const to = Math.min(c.to, c.from + till - at);
      for (const r of t.regions) {
        if (r.start >= to - EPS || r.start + r.length <= c.from + EPS) continue;
        // a note's chance to play is drawn by its place in the region: in time order, cutting the end changes no draw
        const src = r.notes?.some((n) => n.pr !== undefined) ? { ...r, notes: [...r.notes].sort((a, b) => a.t - b.t || a.p - b.p) } : r;
        const x = cutRegion(p, t, src, c.from, to);
        out.push({ ...x, id: `${r.id}~${at3(at)}`, start: x.start - c.from + at });
      }
    }
  });
  return out;
}

const gap = (beats: number): Piece => ({ gap: beats, name: '', kind: 'composed' });

/** The stretches of the song a lane goes through up to `end`, for its automation and for the chords. */
function lanePieces(p: Project, lane: readonly Launch[], end: number): Piece[] {
  const out: Piece[] = lane[0] && lane[0].at > EPS ? [gap(lane[0].at)] : [];
  lane.forEach((l, i) => {
    const till = Math.min(end, lane[i + 1]?.at ?? Infinity), c = l.cell;
    if (!c || 'pattern' in c) { if (till > l.at + EPS) out.push(gap(till - l.at)); return; }
    const len = loopBeats(p, c);
    for (let at = l.at; at < till - EPS; at += len) {
      const room = Math.min(len, till - at), sound = Math.min(room, c.to - c.from);
      out.push({ from: c.from, to: c.from + sound });
      if (room > sound + EPS) out.push(gap(room - sound));
    }
  });
  return out;
}

/** The tracks as the performance plays them. */
function liveTracks(p: Project, set: LiveSet, w: Window): Track[] {
  return p.tracks.map((t) => {
    const lane = set[t.id] ?? [];
    const pieces = lanePieces(p, lane.filter((l) => l.at < w.upTo - EPS), w.upTo);
    // a lane that has not played yet keeps the value it starts with
    const carry = (pts: AutoPoint[]): AutoPoint[] => { const m = moveLane(pts, pieces); return m.length || !pts.length ? m : [{ t: 0, v: autoValue(pts, 0, 0) }]; };
    const out: Track = { ...t, regions: laneRegions(p, t, lane, w), automation: Object.fromEntries(Object.keys(t.automation).map((k) => [k, carry(t.automation[k])])) as Track['automation'] };
    delete out.freeze; // a frozen file is of the whole song
    return out;
  });
}

/** One tempo and one meter, no loop, and no automation of buses and master: they belong to the song's own order. */
function steady(p: Project): Project {
  const master = { ...p.master };
  delete master.automation;
  const out: Project = { ...p, loop: { ...p.loop, on: false }, master, ...(p.buses ? { buses: p.buses.map((b) => ({ ...b, automation: {} })) } : {}) };
  delete out.tempoMap;
  delete out.meterMap;
  return out;
}

const END = 'live~end';

/**
 * The performance as a project for the engine: what plays from beat `from` (nothing that is over by then) up to `upTo`.
 * An empty region after it keeps the transport running; the caller brings the project up to date before that comes.
 */
export function liveProject(p: Project, set: LiveSet, from: number, upTo: number): Project {
  const tracks = liveTracks(p, set, { from, upTo, end: Infinity });
  if (tracks[0]) tracks[0] = { ...tracks[0], regions: [...tracks[0].regions, { id: END, name: '', start: upTo, length: beatsPerBar(p) }] };
  return { ...steady(p), tracks, lengthBeats: upTo };
}

/** Where tracks change after `beat`: what they play before it ends there. */
export const cutsAfter = (set: LiveSet, beat: number): { track: string; beat: number }[] =>
  Object.keys(set).sort().flatMap((track) => set[track].filter((l) => l.at > beat + EPS).map((l) => ({ track, beat: l.at })));

/** The project with every sound the performance may need, for making them before it starts: the song, and each pattern once. */
export function liveSounds(p: Project): Project {
  return {
    ...p, tracks: p.tracks.map((t) => {
      const out: Track = { ...t, regions: [...t.regions, ...(t.patterns ?? []).map((x) => ({ id: `${t.id}~${x.id}`, name: '', start: 0, length: Math.max(16, x.steps / x.div), pattern: x.id }))] };
      delete out.freeze;
      return out;
    }),
  };
}

/** How long a performance was that ended at `end`: the silence after its last track had stopped is left out. */
export function heardUntil(set: LiveSet, end: number): number {
  const last = Object.values(set).map((lane) => latest(lane, end));
  return last.some((l) => l?.cell) ? end : Math.max(0, ...last.map((l) => l?.at ?? 0));
}

/** A stretch of the performance: the section of the song that most tracks play in it (null: none does). */
export interface Played { start: number; end: number; section: ContextSection | null }

/** The performance as sections: at each change, the section that most tracks play. One that was on wins a tie. */
export function playedSections(p: Project, set: LiveSet, end: number): Played[] {
  const secs = sectionsOf(p);
  const lanes = p.tracks.map((t) => set[t.id] ?? []);
  const changes = [...new Set([0, ...lanes.flat().map((l) => l.at)])].filter((t) => t < end - EPS).sort((a, b) => a - b);
  const out: Played[] = [];
  changes.forEach((at, i) => {
    const votes = secs.map((s) => lanes.filter((lane) => sameCell(latest(lane, at)?.cell, { from: s.start, to: s.end })).length);
    const most = Math.max(0, ...votes);
    const last = out[out.length - 1];
    const k = most ? (last?.section && votes[secs.indexOf(last.section)] === most ? secs.indexOf(last.section) : votes.indexOf(most)) : -1;
    const section = secs[k] ?? null;
    const till = changes[i + 1] ?? end;
    if (last && last.section === section) last.end = till; else out.push({ start: at, end: till, section });
  });
  return out;
}

/** Beats after a bar line in which stopping still means that bar line. */
const LATE = 0.25;

/**
 * The performance written to the timeline, from its first beat to `end` (filled up to a whole bar): the regions that were
 * heard, a marker and a section where the music went to another section, and that section's chords.
 */
export function writtenSet(p: Project, set: LiveSet, end: number): Project {
  const bar = beatsPerBar(p);
  const total = Math.max(1, Math.ceil((end - LATE) / bar)) * bar;
  const tracks = liveTracks(p, set, { from: 0, upTo: total, end: total });
  const written = { ...p, tracks };
  p.tracks.forEach((g, i) => {
    // a guide vocal that did not sing its tune's own notes in the performance is a track of its own now
    if (!g.guideOf || octavesOf(p, g) === null || octavesOf(written, tracks[i]) !== null) return;
    tracks[i] = { ...tracks[i] };
    delete tracks[i].guideOf;
  });
  const played = playedSections(p, set, total);
  const name = (s: Played) => s.section?.name || (s.section ? 'Section' : 'Pause');
  const next: Project = {
    ...steady(p), tracks, lengthBeats: total, loop: { on: false, start: 0, end: Math.min(total, 16) },
    markers: played.map((s) => ({ t: s.start, name: name(s), color: SECTION_COLORS[s.section?.kind ?? 'composed'] })),
  };
  const ctx = parseContext(p.compose?.context);
  if (!ctx || !p.compose) return next;
  const sections = played.map((s): ContextSection => {
    if (!s.section) return defaultSection('composed', name(s), s.start, s.end);
    const rest = Math.min(s.section.rest ?? 0, s.end - s.start);
    return { ...s.section, name: name(s), start: s.start, end: s.end, ...(rest ? { rest } : {}) };
  });
  const pieces = lanePieces(p, played.map((s) => ({ at: s.start, cell: s.section ? { from: s.section.start, to: s.section.end } : null })), total);
  const { tempo, meter } = contextFromProject(next);
  next.compose = {
    ...p.compose, context: {
      ...ctx, length: total, sections, tempo, meter, chordTrack: moveSpans(ctx.chordTrack, pieces),
      ...(ctx.melodyGuide ? { melodyGuide: moveSpans(ctx.melodyGuide, pieces) } : {}),
    },
  };
  return next;
}
