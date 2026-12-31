// Whole-section edits (Phase 13; the arranger track of FEATURES.md F17.2 uses them too): move, repeat, delete, trim and
// insert sections of the song with everything in them. A section is a stretch of the musical context (the markers when
// the project has none). Every edit is the same operation: the song is rebuilt from stretches of itself in a new
// order, and each stretch takes along its notes, hits, patterns, audio, controller lanes, automation of every track,
// bus and the master, markers, chords, tempo and meter changes. Pure: a project in, a new project out.
import { contextFromProject, defaultSection, parseContext, type ChordEvent, type ContextSection } from '../compose/context';
import { SECTION_COLORS, type SectionKind } from '../generate/types';
import { shiftFlexStart } from './audio/warp';
import { autoValue } from './compile';
import { patternHits } from './drummachine';
import { contentEnd, secondsBetween, uid, type AutoPoint, type CcLane, type Marker, type Project, type Region, type Track } from './model';
import { meterOf, tempoOf, type MeterPoint, type TempoPoint } from './tempo';

const EPS = 1e-6;

/** A stretch of the old song, or an empty stretch of new time that becomes a section. */
export type Piece = { from: number; to: number } | { gap: number; name: string; kind: SectionKind };

/** The song's sections, in order, covering it from start to end. */
export const sectionsOf = (p: Project): ContextSection[] => contextFromProject(p).sections;

const isGap = (x: Piece): x is { gap: number; name: string; kind: SectionKind } => 'gap' in x;
const lenOf = (x: Piece) => (isGap(x) ? x.gap : x.to - x.from);

/** Neighbouring stretches that already followed each other become one, so nothing is cut that need not be. */
function joined(pieces: readonly Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const x of pieces) {
    if (lenOf(x) <= EPS) continue;
    const last = out[out.length - 1];
    if (last && !isGap(last) && !isGap(x) && Math.abs(last.to - x.from) < EPS) out[out.length - 1] = { from: last.from, to: x.to };
    else out.push({ ...x });
  }
  return out;
}

/** The part of a region between song beats a and b, as a region starting at a. */
export function cutRegion(p: Project, tr: Track, r: Region, a: number, b: number): Region {
  const end = r.start + r.length;
  if (a <= r.start + EPS && b >= end - EPS) return { ...r };
  const d = Math.max(0, a - r.start), length = Math.min(b, end) - (r.start + d);
  const inside = (t: number) => t >= d - EPS && t < d + length - EPS;
  const out: Region = { ...r, start: r.start + d, length };
  if (r.notes) out.notes = r.notes.filter((n) => inside(n.t)).map((n) => ({ ...n, t: Math.max(0, n.t - d), d: Math.min(n.d, d + length - n.t) }));
  if (r.hits) out.hits = r.hits.filter((h) => inside(h.t)).map((h) => ({ ...h, t: Math.max(0, h.t - d) }));
  if (r.cc) {
    const cc: Partial<Record<CcLane, AutoPoint[]>> = {};
    for (const k of Object.keys(r.cc).sort() as CcLane[]) {
      const pts = [...(r.cc[k] ?? [])].sort((x, y) => x.t - y.t);
      if (!pts.length) continue;
      cc[k] = [{ t: 0, v: autoValue(pts, d, 0) }, ...pts.filter((x) => x.t > d + EPS && x.t < d + length - EPS).map((x) => ({ ...x, t: x.t - d })), { t: length, v: autoValue(pts, d + length, 0) }];
    }
    out.cc = cc;
  }
  const pat = r.pattern ? tr.patterns?.find((x) => x.id === r.pattern) : undefined;
  if (pat) {
    // a pattern cut on one of its own repeats goes on as the pattern; anywhere else its hits are written out
    const cycle = pat.steps / pat.div;
    const off = d / cycle;
    if (Math.abs(off - Math.round(off)) > 1e-4) {
      out.hits = [...(out.hits ?? []), ...patternHits(pat, r.length, r.id).filter((h) => inside(h.t)).map((h) => ({ ...h, t: Math.max(0, h.t - d) }))].sort((x, y) => x.t - y.t);
      delete out.pattern;
    }
  }
  if (r.audio && d > EPS) {
    out.audio = { ...r.audio, offset: r.audio.offset + secondsBetween(p, r.start, r.start + d), ...(r.audio.flex ? { flex: shiftFlexStart(r.audio.flex, d) } : {}) };
    // takes are kept in seconds from the old start: a cut region plays its comp as it was baked
    delete out.takes;
    delete out.comp;
  }
  return out;
}

/** An automation lane carried along: each stretch keeps its values, with a step where two stretches now meet. */
export function moveLane(points: readonly AutoPoint[], pieces: readonly Piece[]): AutoPoint[] {
  if (!points.length) return [];
  const pts = [...points].sort((a, b) => a.t - b.t);
  const out: AutoPoint[] = [];
  const push = (t: number, v: number) => {
    const last = out[out.length - 1];
    if (last && Math.abs(last.t - t) < EPS && Math.abs(last.v - v) < 1e-9) return;
    out.push({ t, v });
  };
  let at = 0;
  for (const x of pieces) {
    if (isGap(x)) { if (out.length) push(at + x.gap, out[out.length - 1].v); at += x.gap; continue; }
    const shift = at - x.from;
    push(at, autoValue(pts, x.from, 0));
    for (const q of pts) if (q.t > x.from + EPS && q.t < x.to - EPS) push(q.t + shift, q.v);
    push(x.to + shift, autoValue(pts, x.to, 0));
    at += x.to - x.from;
  }
  // points inside a flat run say nothing
  return out.filter((q, i) => i === 0 || i === out.length - 1 || !(Math.abs(out[i - 1].v - q.v) < 1e-9 && Math.abs(out[i + 1].v - q.v) < 1e-9));
}

/** The tempo map of the stretches in their new order; `speed` gives a stretch's tempo a factor (1 when absent). */
function moveTempo(p: Project, pieces: readonly Piece[], speed: readonly number[] = []): Pick<Project, 'bpm'> & { tempoMap?: TempoPoint[] } {
  if (!p.tempoMap?.length && speed.every((x) => x === 1)) return { bpm: p.bpm };
  const T = tempoOf(p);
  const map = [...(p.tempoMap ?? [])].filter((c) => c.beat > 0).sort((a, b) => a.beat - b.beat);
  const bpmOf = (b: number, k: number) => ((speed[k] ?? 1) === 1 ? b : Math.round(Math.max(30, Math.min(300, b * speed[k])) * 100) / 100);
  const out: TempoPoint[] = [];
  let bpm = p.bpm, now = p.bpm, at = 0;
  pieces.forEach((x, k) => {
    if (isGap(x)) { at += x.gap; return; }
    const shift = at - x.from;
    const start = bpmOf(T.bpmAt(x.from), k);
    if (k === 0 || at === 0) { bpm = start; now = start; }
    else out.push({ beat: at, bpm: start }); // also where the tempo stays: a ramp in this stretch starts from here
    now = start;
    for (const c of map) if (c.beat > x.from + EPS && c.beat < x.to - EPS) { now = bpmOf(c.bpm, k); out.push({ ...c, beat: c.beat + shift, bpm: now }); }
    // a ramp that runs past the end of the stretch stops where it had got to
    const next = map.find((c) => c.beat >= x.to - EPS);
    const end = bpmOf(T.bpmAt(x.to - 1e-7), k);
    if (next?.ramp && Math.abs(end - now) > 1e-4) { out.push({ beat: x.to + shift, bpm: Math.round(end * 1000) / 1000, ramp: true }); now = end; }
    at += x.to - x.from;
  });
  // a point that changes nothing goes, unless a ramp starts from it
  const kept = out.filter((c, i) => c.ramp || out[i + 1]?.ramp || Math.abs(c.bpm - (i ? out[i - 1].bpm : bpm)) > 1e-9);
  return { bpm, ...(kept.length ? { tempoMap: kept } : {}) };
}

function moveMeter(p: Project, pieces: readonly Piece[]): Pick<Project, 'timeSig'> & { meterMap?: MeterPoint[] } {
  if (!p.meterMap?.length) return { timeSig: p.timeSig };
  const M = meterOf(p);
  const changes = p.meterMap.map((c) => M.barStart(c.bar)).filter((b) => b > EPS).sort((a, b) => a - b);
  const segs: { num: number; den: number; beats: number }[] = [];
  const add = (num: number, den: number, beats: number) => {
    const last = segs[segs.length - 1];
    if (last && last.num === num && last.den === den) last.beats += beats;
    else segs.push({ num, den, beats });
  };
  for (const x of pieces) {
    if (isGap(x)) { const last = segs[segs.length - 1]; add(last?.num ?? p.timeSig.num, last?.den ?? p.timeSig.den, x.gap); continue; }
    const cuts = [x.from, ...changes.filter((b) => b > x.from + EPS && b < x.to - EPS), x.to];
    for (let i = 0; i + 1 < cuts.length; i++) { const b = M.barAt(cuts[i] + 1e-6); add(b.num, b.den, cuts[i + 1] - cuts[i]); }
  }
  const meterMap: MeterPoint[] = [];
  let bar = 0;
  segs.forEach((s, i) => {
    if (i > 0) meterMap.push({ bar, num: s.num, den: s.den });
    bar += Math.max(1, Math.round(s.beats / (s.num * (4 / s.den))));
  });
  return { timeSig: segs.length ? { num: segs[0].num, den: segs[0].den } : p.timeSig, ...(meterMap.length ? { meterMap } : {}) };
}

/** Items with a start and a length, cut to each stretch and moved with it. */
export function moveSpans<X extends { t: number; d: number }>(items: readonly X[], pieces: readonly Piece[]): X[] {
  const out: X[] = [];
  let at = 0;
  for (const x of pieces) {
    if (!isGap(x)) for (const c of items) {
      const a = Math.max(c.t, x.from), b = Math.min(c.t + c.d, x.to);
      if (b - a > EPS) out.push({ ...c, t: a - x.from + at, d: b - a });
    }
    at += lenOf(x);
  }
  return out;
}

/** The song rebuilt from stretches of itself (and new empty stretches), in the order given. */
export function rearrange(p: Project, order: readonly Piece[]): Project {
  const pieces = joined(order);
  const only = pieces.length === 1 ? pieces[0] : null;
  // nothing to do for no stretches at all, or for the song as it is
  if (!pieces.length || (only && !isGap(only) && only.from <= EPS && only.to >= Math.max(p.lengthBeats, contentEnd(p)) - EPS)) return p;
  const total = pieces.reduce((a, x) => a + lenOf(x), 0);
  const used = new Set<string>();
  const place = (fn: (from: number, to: number, shift: number) => void) => {
    let at = 0;
    for (const x of pieces) { if (!isGap(x)) fn(x.from, x.to, at - x.from); at += lenOf(x); }
  };
  const tracks = p.tracks.map((t): Track => {
    const regions: Region[] = [];
    place((from, to, shift) => {
      for (const r of t.regions) {
        if (r.start >= to - EPS || r.start + r.length <= from + EPS) continue;
        const c = cutRegion(p, t, r, from, to);
        // the first copy keeps the region's id (and so its probability draws); the others are new regions
        const id = used.has(r.id) ? uid('rgn') : r.id;
        used.add(r.id);
        regions.push({ ...c, id, start: c.start + shift });
      }
    });
    const automation = Object.fromEntries(Object.keys(t.automation).map((k) => [k, moveLane(t.automation[k], pieces)])) as Track['automation'];
    const out: Track = { ...t, regions: regions.sort((a, b) => a.start - b.start), automation };
    delete out.freeze; // a frozen file is of the old order
    return out;
  });
  const markers: Marker[] = [];
  let at = 0;
  for (const x of pieces) {
    if (isGap(x)) markers.push({ t: at, name: x.name, color: SECTION_COLORS[x.kind] ?? '#888' });
    else for (const m of p.markers) if (m.t >= x.from - EPS && m.t < x.to - EPS) markers.push({ ...m, t: m.t - x.from + at });
    at += lenOf(x);
  }
  const lane = (a: Record<string, AutoPoint[]>) => Object.fromEntries(Object.keys(a).map((k) => [k, moveLane(a[k], pieces)]));
  const { bpm, tempoMap } = moveTempo(p, pieces), { timeSig, meterMap } = moveMeter(p, pieces);
  const next: Project = {
    ...p, bpm, timeSig, tracks, markers, lengthBeats: total,
    ...(p.buses ? { buses: p.buses.map((b) => ({ ...b, automation: lane(b.automation) })) } : {}),
    master: { ...p.master, ...(p.master.automation ? { automation: lane(p.master.automation) } : {}) },
  };
  if (tempoMap) next.tempoMap = tempoMap; else delete next.tempoMap;
  if (meterMap) next.meterMap = meterMap; else delete next.meterMap;

  // the stored context: sections and chords in the new order (tempo, meter and length are the project's own)
  const ctx = parseContext(p.compose?.context);
  if (ctx && p.compose) {
    const full = contextFromProject(p);
    const sections: ContextSection[] = [];
    let t = 0;
    for (const x of pieces) {
      if (isGap(x)) sections.push(defaultSection(x.kind, x.name, t, t + x.gap));
      else for (const s of full.sections) {
        const a = Math.max(s.start, x.from), b = Math.min(s.end, x.to);
        if (b - a > EPS) sections.push({ ...s, start: a - x.from + t, end: b - x.from + t, ...(s.rest ? { rest: Math.min(s.rest, b - a) } : {}) });
      }
      t += lenOf(x);
    }
    // time past the last section belongs to it
    if (sections.length) sections[sections.length - 1] = { ...sections[sections.length - 1], end: total };
    const chordTrack: ChordEvent[] = moveSpans(ctx.chordTrack, pieces);
    next.compose = { ...p.compose, context: { ...ctx, length: total, sections, chordTrack, ...(ctx.melodyGuide ? { melodyGuide: moveSpans(ctx.melodyGuide, pieces) } : {}) } };
  }
  // the loop follows the stretch it was on
  let loop = { ...p.loop, start: Math.min(p.loop.start, total), end: Math.min(p.loop.end, total) };
  let found = false;
  place((from, to, shift) => { if (!found && p.loop.start >= from - EPS && p.loop.end <= to + EPS) { loop = { ...p.loop, start: p.loop.start + shift, end: p.loop.end + shift }; found = true; } });
  if (loop.end <= loop.start + EPS) loop = { ...loop, on: false, start: 0, end: Math.min(total, 16) };
  next.loop = loop;
  return next;
}

/** The song with the tempo of some spans multiplied by a factor (the rest keeps its tempo). No spans = the whole song. */
export function scaleTempo(p: Project, factor: number, spans?: readonly { from: number; to: number }[]): Project {
  const far = Math.max(p.lengthBeats, contentEnd(p));
  const cuts = [...new Set([0, far, ...(spans ?? []).flatMap((s) => [Math.max(0, s.from), Math.min(far, s.to)])])].sort((a, b) => a - b);
  const pieces: { from: number; to: number }[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) if (cuts[i + 1] - cuts[i] > EPS) pieces.push({ from: cuts[i], to: cuts[i + 1] });
  const fast = pieces.map((x) => (!spans || spans.some((s) => x.from >= s.from - EPS && x.to <= s.to + EPS) ? factor : 1));
  const { bpm, tempoMap } = moveTempo(p, pieces, fast);
  const out: Project = { ...p, bpm };
  if (tempoMap) out.tempoMap = tempoMap; else delete out.tempoMap;
  return out;
}

/** The sections as stretches, and whatever content runs past the last one. */
function stretches(p: Project): { secs: Piece[]; tail: Piece[] } {
  const secs = sectionsOf(p).map((s) => ({ from: s.start, to: s.end }));
  const end = secs.length ? secs[secs.length - 1].to : 0;
  const far = Math.max(p.lengthBeats, contentEnd(p));
  return { secs, tail: far > end + EPS ? [{ from: end, to: far }] : [] };
}

const has = (n: number, i: number) => Number.isInteger(i) && i >= 0 && i < n;

/** Moves section `i` so that it plays before the section now at `before` (the number of sections = at the end). */
export function moveSection(p: Project, i: number, before: number): Project {
  const { secs, tail } = stretches(p);
  if (!has(secs.length, i) || before < 0 || before > secs.length || before === i || before === i + 1) return p;
  const rest = secs.filter((_, k) => k !== i);
  rest.splice(before > i ? before - 1 : before, 0, secs[i]);
  return rearrange(p, [...rest, ...tail]);
}

/** Plays section `i` again: right after itself, or before the section now at `before`. */
export function repeatSection(p: Project, i: number, before = i + 1): Project {
  const { secs, tail } = stretches(p);
  if (!has(secs.length, i) || before < 0 || before > secs.length) return p;
  const out = [...secs];
  out.splice(before, 0, secs[i]);
  return rearrange(p, [...out, ...tail]);
}

/** Takes section `i` out and closes the gap. The last section left cannot be deleted. */
export function deleteSection(p: Project, i: number): Project {
  const { secs, tail } = stretches(p);
  if (!has(secs.length, i) || secs.length < 2) return p;
  return rearrange(p, [...secs.filter((_, k) => k !== i), ...tail]);
}

/** Keeps only the first `beats` beats of section `i`. */
export function trimSection(p: Project, i: number, beats: number): Project {
  const { secs, tail } = stretches(p);
  const s = secs[i] as { from: number; to: number } | undefined;
  if (!s || beats <= EPS || beats >= s.to - s.from - EPS) return p;
  return rearrange(p, [...secs.map((x, k) => (k === i ? { from: s.from, to: s.from + beats } : x)), ...tail]);
}

/** Opens an empty section of `beats` beats before the section now at `before`. */
export function insertSection(p: Project, before: number, beats: number, name: string, kind: SectionKind): Project {
  const { secs, tail } = stretches(p);
  if (before < 0 || before > secs.length || beats <= EPS) return p;
  const out: Piece[] = [...secs];
  out.splice(before, 0, { gap: beats, name, kind });
  return rearrange(p, [...out, ...tail]);
}

/** Renames a section: its marker (one is added when there is none) and its place in the context. */
export function renameSection(p: Project, i: number, name: string): Project {
  const secs = sectionsOf(p);
  const s = secs[i];
  if (!s || s.name === name) return p;
  const k = p.markers.findIndex((m) => Math.abs(m.t - s.start) < EPS);
  const markers = k >= 0 ? p.markers.map((m, j) => (j === k ? { ...m, name } : m)) : [...p.markers, { t: s.start, name, color: SECTION_COLORS[s.kind] ?? '#888' }].sort((a, b) => a.t - b.t);
  const ctx = parseContext(p.compose?.context);
  return {
    ...p, markers,
    ...(ctx && p.compose ? { compose: { ...p.compose, context: { ...ctx, length: p.lengthBeats, sections: secs.map((x, j) => (j === i ? { ...x, name } : x)) } } } : {}),
  };
}

// ------------------------------------------------------------------------------------------------ the sections themselves
// These change where sections begin and what they are called. Nothing in the song moves.

/** The song with other sections: in the stored context (made when `store` asks for it) and as markers. */
function withSections(p: Project, secs: readonly ContextSection[], markers: Marker[], store = false): Project {
  const ctx = parseContext(p.compose?.context);
  const next: Project = { ...p, markers: markers.sort((a, b) => a.t - b.t) };
  if (!ctx && !store) return next;
  const compose = p.compose ?? { engine: 'classic' as const, profile: p.source?.style ?? '', seed: p.source?.seed ?? 0, level: 'classic' };
  next.compose = { ...compose, context: { ...(ctx ?? contextFromProject(p)), length: p.lengthBeats, sections: secs.map((s) => ({ ...s })) } };
  return next;
}

/** Starts a new section at a beat inside a section. It has the same kind until it is given another. */
export function splitSectionAt(p: Project, at: number, name?: string): Project {
  const secs = sectionsOf(p);
  const i = secs.findIndex((s) => at > s.start + EPS && at < s.end - EPS);
  if (i < 0) return p;
  const s = secs[i], label = name ?? `Section ${secs.length + 1}`;
  const marks = [...p.markers.filter((m) => Math.abs(m.t - at) > EPS), { t: at, name: label, color: SECTION_COLORS[s.kind] ?? '#888' }];
  // the first section of a song without markers has no name yet: it needs a marker to stay one
  if (!p.markers.some((m) => Math.abs(m.t - s.start) < EPS)) marks.push({ t: s.start, name: s.name || `Section ${i + 1}`, color: SECTION_COLORS[s.kind] ?? '#888' });
  return withSections(p, secs.flatMap((x, k) => (k === i ? [{ ...x, name: x.name || `Section ${i + 1}`, end: at }, { ...x, name: label, start: at }] : [x])), marks);
}

/** Moves the line between section `i` and the next one. */
export function moveBoundary(p: Project, i: number, at: number): Project {
  const secs = sectionsOf(p);
  const a = secs[i], b = secs[i + 1];
  if (!a || !b || at < a.start + 1 - EPS || at > b.end - 1 + EPS || Math.abs(at - a.end) < EPS) return p;
  return withSections(p, secs.map((x, k) => (k === i ? { ...x, end: at } : k === i + 1 ? { ...x, start: at } : x)), p.markers.map((m) => (Math.abs(m.t - b.start) < EPS ? { ...m, t: at } : m)));
}

/** Joins section `i` to the one before it (the first one to the next). */
export function joinSection(p: Project, i: number): Project {
  const secs = sectionsOf(p);
  const k = i > 0 ? i : 1; // the section whose start goes
  if (!secs[i] || secs.length < 2) return p;
  const gone = secs[k].start;
  return withSections(p, secs.flatMap((x, j) => (j === k - 1 ? [{ ...x, end: secs[k].end }] : j === k ? [] : [x])), p.markers.filter((m) => Math.abs(m.t - gone) > EPS));
}

/** Gives a section another kind (what players make of it), with that kind's usual energy, density and register. */
export function setSectionKind(p: Project, i: number, kind: SectionKind): Project {
  const secs = sectionsOf(p);
  const s = secs[i];
  if (!s || s.kind === kind) return p;
  return withSections(p, secs.map((x, k) => (k === i ? defaultSection(kind, x.name, x.start, x.end) : x)), p.markers.map((m) => (Math.abs(m.t - s.start) < EPS ? { ...m, color: SECTION_COLORS[kind] ?? m.color } : m)), true);
}
