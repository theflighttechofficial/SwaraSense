// The arrangement critic (FEATURES.md F13.3): plain-language suggestions about a project, each measured by one of the
// composition scorers (src/compose/eval) or by a small measure of its own, and each with a one-tap fix made of the
// assistant's actions. A fix is only offered after it has been tried on a copy of the project and its measure went up,
// so "Fix" never makes the thing it names worse. Pure and deterministic: no Web Audio, no DOM, no clock.
import { chordTones, pc } from '../compose/chords/model';
import { contextFromProject, type ContextSection, type MusicalContext } from '../compose/context';
import { chordMelodyFit } from '../compose/eval/chordMelodyFit';
import { grooveFit, gridDistance } from '../compose/eval/grooveFit';
import { ngrams, overlap, phrasesOf, topLine } from '../compose/eval/util';
import { VOICE, singability } from '../compose/eval/singability';
import { grooveFor } from '../compose/groove';
import type { PartNote } from '../compose/part';
import type { Hit } from '../generate/types';
import { getRaga } from '../theory/ragas';
import { applyActions, describeAction, tunesOf, type Action, type ApplyOptions, type Span } from './actions';
import { leadTrackOf } from './chordtrack';
import { isGuide, type Project, type Track } from './model';
import { playerOf } from './players';

const EPS = 1e-6;

export type RuleId = 'raga' | 'rests' | 'breath' | 'range' | 'hook-return' | 'empty' | 'low-clash' | 'chords' | 'timing' | 'shape' | 'same';

export interface Suggestion {
  /** stable for a project: the rule and where it applies */
  id: string;
  rule: RuleId;
  /** what is wrong, in plain words */
  text: string;
  span?: Span;
  trackId?: string;
  /** the measure behind it, 0 (poor) to 1 (good), now and after the fix */
  measure: string;
  score: number;
  fixed: number;
  fix: { label: string; actions: Action[] };
}

// ------------------------------------------------------------------------------------------------ the project as parts

interface Line { track: Track; notes: PartNote[]; hits: Hit[] }

function lineOf(p: Project, t: Track): Line {
  const notes: PartNote[] = [], hits: Hit[] = [];
  for (const r of t.regions) {
    for (const n of r.notes ?? []) if (n.t >= -EPS && n.t < r.length - EPS) notes.push({ t: r.start + n.t, d: Math.min(n.d, r.length - n.t), p: n.p - p.tonicMidi, v: n.v });
    for (const h of r.hits ?? []) if (h.t >= -EPS && h.t < r.length - EPS) hits.push({ t: r.start + h.t, s: h.s, v: h.v });
  }
  return { track: t, notes: notes.sort((a, b) => a.t - b.t || a.p - b.p), hits: hits.sort((a, b) => a.t - b.t) };
}

const inside = (x: { t: number }, s: { start: number; end: number }) => x.t >= s.start - EPS && x.t < s.end - EPS;
const spanOf = (s: ContextSection): Span => ({ from: s.start, to: s.end, name: s.name });
const bars = (ctx: MusicalContext, s: { start: number; end: number }) => { const b = Math.max(1, ctx.meter.num * (4 / ctx.meter.den)); return `bars ${Math.floor(s.start / b + EPS) + 1}-${Math.max(1, Math.ceil(s.end / b - EPS))}`; };
const place = (ctx: MusicalContext, s: ContextSection) => `${s.name || 'a section'} (${bars(ctx, s)})`;
const short = (t: Track) => t.name.split('·')[0].trim() || t.name;
/** The parts of the arrangement (a guide vocal only doubles the tune). */
const playable = (p: Project) => p.tracks.filter((t) => t.kind !== 'audio' && !t.mix.mute && !isGuide(p, t));
const isDrone = (t: Track) => t.role === 'drone' || t.instrument === 'tanpura';

// ------------------------------------------------------------------------------------------------ measures (0-1)

/** Share of a tune's notes that are in the raga. */
const inRaga = (p: Project, id: string): number => { const t = p.tracks.find((x) => x.id === id); const ns = t ? lineOf(p, t).notes : []; const raga = getRaga(p.ragaId).notes; return ns.length ? ns.filter((n) => raga.includes(pc(n.p))).length / ns.length : 1; };

/** Share of a tune's phrases that end on one of the raga's resting notes. */
const restShare = (p: Project, id: string): number => {
  const t = p.tracks.find((x) => x.id === id), raga = getRaga(p.ragaId);
  const ph = t ? phrasesOf(topLine(lineOf(p, t).notes)) : [];
  return ph.length ? ph.filter((x) => raga.nyasa.includes(pc(x[x.length - 1].p))).length / ph.length : 1;
};
const sing = (p: Project, id: string): number => { const t = p.tracks.find((x) => x.id === id); return t ? singability(lineOf(p, t).notes, contextFromProject(p)).score : 0; };
/** Share of a tune's notes a voice can reach. */
const reach = (p: Project, id: string): number => { const t = p.tracks.find((x) => x.id === id); const ns = t ? lineOf(p, t).notes : []; return ns.length ? ns.filter((n) => n.p >= VOICE.lo && n.p <= VOICE.hi).length / ns.length : 1; };

/** Section kinds that carry the hook: a hook first heard in the refrain may come back in the drop. */
const HOOK_SECTIONS: readonly string[] = ['pallavi', 'drop', 'rap'];

/** How much of the first hook comes back after the last interlude (0 = not at all). */
const hookReturn = (p: Project): number => {
  const ctx = contextFromProject(p);
  const h = hookOf(p, ctx);
  if (!h) return 1;
  const last = ctx.sections.map((s) => s.kind).lastIndexOf('interlude');
  const first = ngrams({ notes: h.line.notes.filter((n) => inside(n, h.section)), hits: [] });
  let best = 0;
  ctx.sections.forEach((s, i) => { if (i > last && HOOK_SECTIONS.includes(s.kind)) best = Math.max(best, overlap(first, ngrams({ notes: h.line.notes.filter((n) => inside(n, s)), hits: [] }))); });
  return best;
};

/** The hook: the hook player's track (else the lead) and the first hook section it plays in. A second voice of the tune is no hook. */
function hookOf(p: Project, ctx: MusicalContext): { line: Line; section: ContextSection } | null {
  const t = p.tracks.find((x) => { const s = playerOf(p, x); return !x.mix.mute && s?.composer === 'hook' && s.style !== 'heterophony' && x.regions.length; }) ?? leadTrackOf(p);
  if (!t) return null;
  const line = lineOf(p, t);
  const section = ctx.sections.find((s) => HOOK_SECTIONS.includes(s.kind) && line.notes.filter((n) => inside(n, s)).length >= 4);
  return section ? { line, section } : null;
}

/** Share of the players that have something to play in a section. */
const filled = (p: Project, start: number, end: number): number => {
  const ts = playable(p).filter((t) => !isDrone(t));
  return ts.length ? ts.filter((t) => { const l = lineOf(p, t); return l.notes.some((n) => inside(n, { start, end })) || l.hits.some((h) => inside(h, { start, end })); }).length / ts.length : 1;
};

/** Beats two low parts rub against each other (closer than a fifth, below the octave under Sa), as a share of the section. */
const lowClash = (p: Project, a: string, b: string, start: number, end: number): number => {
  const ln = (id: string) => { const t = p.tracks.find((x) => x.id === id); return t ? lineOf(p, t).notes.filter((n) => inside(n, { start, end }) && n.p < -5) : []; };
  const A = ln(a), B = ln(b);
  let rub = 0;
  for (const n of A) for (const m of B) {
    if (m.t >= n.t + n.d) break;
    const ov = Math.min(n.t + n.d, m.t + m.d) - Math.max(n.t, m.t);
    const d = Math.abs(n.p - m.p);
    if (ov > EPS && d > 0 && d < 7) rub += ov;
  }
  return Math.max(0, 1 - rub / Math.max(1, end - start));
};

const chordFit = (p: Project, id: string, start: number, end: number): number => {
  const t = p.tracks.find((x) => x.id === id);
  const ns = t ? lineOf(p, t).notes.filter((n) => inside(n, { start, end })) : [];
  return ns.length ? chordMelodyFit(ns, contextFromProject(p)).score : 1;
};

/** The template a drum track's timing is judged on: the song's own groove, or plain 16ths when the song has none. */
const timing = (p: Project, id: string): number => {
  const t = p.tracks.find((x) => x.id === id);
  if (!t) return 1;
  const l = lineOf(p, t), ctx = contextFromProject(p);
  return l.hits.length ? grooveFit({ notes: [], hits: l.hits }, ctx, grooveFor(ctx)).score : 1;
};

/** Notes and hits per beat of the parts under the tune, in each section. */
function densities(p: Project, ctx: MusicalContext): number[] {
  const tunes = new Set(tunesOf(p).map((t) => t.id));
  const ls = playable(p).filter((t) => !isDrone(t) && !tunes.has(t.id)).map((t) => lineOf(p, t));
  return ctx.sections.map((s) => ls.reduce((a, l) => a + l.notes.filter((n) => inside(n, s)).length + l.hits.filter((h) => inside(h, s)).length, 0) / Math.max(1, s.end - s.start));
}

/** Does the arrangement get busier where the song's energy rises? 0.5 = no relation, 1 = follows it. */
const shape = (p: Project): number => {
  const ctx = contextFromProject(p);
  const d = densities(p, ctx), e = ctx.sections.map((s) => s.energy);
  const n = d.length;
  if (n < 3) return 1;
  const md = d.reduce((a, b) => a + b, 0) / n, me = e.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (d[i] - md) * (e[i] - me); sxx += (d[i] - md) ** 2; syy += (e[i] - me) ** 2; }
  return sxx < EPS || syy < EPS ? 0.75 : 0.5 + (0.5 * sxy) / Math.sqrt(sxx * syy);
};

/** How different two sections of the same kind are, over every track (0 = the same notes and hits). */
const contrast = (p: Project, a: { start: number; end: number }, b: { start: number; end: number }): number => {
  let same = 0, all = 0;
  for (const t of playable(p)) {
    if (isDrone(t)) continue;
    const l = lineOf(p, t);
    const key = (s: { start: number; end: number }) => new Set([...l.notes.filter((n) => inside(n, s)).map((n) => `${Math.round((n.t - s.start) * 48)}|${n.p}`), ...l.hits.filter((h) => inside(h, s)).map((h) => `${Math.round((h.t - s.start) * 48)}|${h.s}`)]);
    const A = key(a), B = key(b);
    for (const x of A) { all++; if (B.has(x)) same++; }
    all += [...B].filter((x) => !A.has(x)).length;
  }
  return all ? 1 - same / all : 1;
};

// ------------------------------------------------------------------------------------------------ rules

interface Finding { rule: RuleId; key: string; text: string; span?: Span; trackId?: string; measure: string; score: (p: Project) => number; /** fixes to try, best idea first */ fixes: Action[][] }

function findings(p: Project): Finding[] {
  const ctx = contextFromProject(p);
  const raga = getRaga(p.ragaId);
  const out: Finding[] = [];
  const tunes = tunesOf(p).filter((t) => !t.mix.mute);
  const lead = leadTrackOf(p);
  const secs = ctx.sections;

  for (const t of tunes) {
    const l = lineOf(p, t);
    if (l.notes.length < 8) continue;
    const bad = l.notes.filter((n) => !raga.notes.includes(pc(n.p)));
    if (bad.length) out.push({ rule: 'raga', key: t.id, trackId: t.id, measure: 'Raga fit', score: (q) => inRaga(q, t.id), text: `${bad.length} note${bad.length > 1 ? 's' : ''} of ${short(t)} ${bad.length > 1 ? 'are' : 'is'} outside ${raga.name} (the first at bar ${Math.floor(bad[0].t / Math.max(1, ctx.meter.num * (4 / ctx.meter.den))) + 1}).`, fixes: [[{ do: 'fit', track: t.id, how: 'raga' }]] });
  }

  // the skeleton melody of a gamelan is struck on metal bars, one even note after another: it has no phrases to breathe
  if (lead && !lead.mix.mute && playerOf(p, lead)?.style !== 'balungan') {
    const l = lineOf(p, lead);
    const line = topLine(l.notes);
    if (line.length >= 8) {
      const rs = restShare(p, lead.id);
      if (raga.nyasaKnown && rs < 0.5) out.push({ rule: 'rests', key: lead.id, trackId: lead.id, measure: 'Raga fit', score: (q) => restShare(q, lead.id), text: `Only ${Math.round(rs * 100)}% of the melody's phrases come to rest on ${raga.name}'s resting notes, so they sound unfinished.`, fixes: [[{ do: 'fit', track: lead.id, how: 'rests' }]] });
      const bar = Math.max(1, ctx.meter.num * (4 / ctx.meter.den));
      const long = phrasesOf(line, 0.5).map((ph) => ({ at: ph[0].t, len: ph[ph.length - 1].t + ph[ph.length - 1].d - ph[0].t })).filter((x) => x.len > 4 * bar + EPS);
      if (long.length) out.push({ rule: 'breath', key: lead.id, trackId: lead.id, measure: 'Easy to sing', score: (q) => sing(q, lead.id), text: `The melody runs ${Math.round(long[0].len / bar)} bars without a breath from bar ${Math.floor(long[0].at / bar) + 1}: hard to sing.`, fixes: [[{ do: 'fit', track: lead.id, how: 'breaths' }]] });
      for (const s of secs) {
        const ns = line.filter((n) => inside(n, s));
        const high = ns.filter((n) => n.p > VOICE.hi).length, low = ns.filter((n) => n.p < VOICE.lo).length;
        if (ns.length >= 4 && (high + low) / ns.length > 0.3) out.push({ rule: 'range', key: `${lead.id}@${s.start}`, trackId: lead.id, span: spanOf(s), measure: 'Easy to sing', score: (q) => reach(q, lead.id), text: `The melody sits too ${high > low ? 'high' : 'low'} for a voice in ${place(ctx, s)}.`, fixes: [1, 2].map((k) => [{ do: 'octave', tracks: [lead.id], octaves: high > low ? -k : k, spans: [spanOf(s)] }]) });
      }
    }
  }

  // the hook should come back after the last interlude
  const h = hookOf(p, ctx);
  const lastInter = secs.map((s) => s.kind).lastIndexOf('interlude');
  if (h && lastInter > secs.indexOf(h.section) && secs.length >= 3) {
    const back = hookReturn(p);
    if (back < 0.4) {
      const first = secs.indexOf(h.section);
      const after = (kinds: readonly string[]) => secs.findIndex((s, i) => i > lastInter && kinds.includes(s.kind)), same = after([h.section.kind]), later = same >= 0 ? same : after(HOOK_SECTIONS);
      const copy: Action = later >= 0 ? { do: 'copy', track: h.line.track.id, from: spanOf(h.section), to: spanOf(secs[later]) } : { do: 'section', op: 'repeat', index: first, before: lastInter + 1 };
      out.push({ rule: 'hook-return', key: 'song', measure: 'Hook strength', score: hookReturn, text: later >= 0 ? `The hook of ${h.section.name} does not come back in ${place(ctx, secs[later])}: a listener waits for it.` : `The hook doesn't return after ${secs[lastInter].name || 'the last interlude'}.`, fixes: [[copy], [{ do: 'section', op: 'repeat', index: first, before: lastInter + 1 }]] });
    }
  }

  // sections where almost nobody plays although the plan does not ask for quiet
  for (const [i, s] of secs.entries()) {
    const f = filled(p, s.start, s.end);
    if (f < 0.15 && !s.players && s.kind !== 'alapana' && playable(p).length >= 2) {
      const ids = playable(p).filter((t) => playerOf(p, t) && !isDrone(t)).map((t) => t.id);
      out.push({ rule: 'empty', key: `${i}`, span: spanOf(s), measure: 'Leaves room', score: (q) => filled(q, s.start, s.end), text: `Nothing plays in ${place(ctx, s)}.`, fixes: [[{ do: 'rewrite', tracks: ids, spans: [spanOf(s)] }]] });
    }
  }

  // low parts that rub against each other
  const low = playable(p).filter((t) => t.kind === 'instrument');
  for (let i = 0; i < low.length; i++) for (let j = i + 1; j < low.length; j++) {
    const worst = secs.map((s) => ({ s, v: lowClash(p, low[i].id, low[j].id, s.start, s.end) })).filter((x) => x.v < 0.75).sort((a, b) => a.v - b.v || a.s.start - b.s.start)[0];
    if (!worst) continue;
    const { s } = worst, a = low[i], b = low[j];
    const isBass = (t: Track) => playerOf(p, t)?.composer === 'bass' || t.role === 'bass';
    // move the part that is not the bass; failing that, either one
    const order = isBass(a) ? [b, a] : [a, b];
    out.push({
      rule: 'low-clash', key: `${a.id}+${b.id}@${s.start}`, span: spanOf(s), trackId: order[0].id, measure: 'Leaves room', score: (q) => lowClash(q, a.id, b.id, s.start, s.end),
      text: `${short(a)} and ${short(b)} clash in the low register in ${place(ctx, s)}.`,
      fixes: [[{ do: 'octave', tracks: [order[0].id], octaves: 1, spans: [spanOf(s)] }], [{ do: 'octave', tracks: [order[1].id], octaves: 1, spans: [spanOf(s)] }], [{ do: 'octave', tracks: [order[0].id], octaves: -1, spans: [spanOf(s)] }], [{ do: 'silence', tracks: [order[0].id], spans: [spanOf(s)] }]],
    });
  }

  // chords under the tune; a drone goes with every note of the raga
  if (lead && ctx.chordTrack.some((c) => c.quality !== '5')) {
    const worst = secs.map((s) => ({ s, n: lineOf(p, lead).notes.filter((n) => inside(n, s)).length, v: chordFit(p, lead.id, s.start, s.end) })).filter((x) => x.n >= 6 && x.v < 0.6).sort((a, b) => a.v - b.v)[0];
    if (worst) {
      const one = ctx.chordTrack.find((c) => c.t < worst.s.end && c.t + c.d > worst.s.start);
      out.push({ rule: 'chords', key: `${worst.s.start}`, span: spanOf(worst.s), measure: 'Fits the chords', score: (q) => chordFit(q, lead.id, worst.s.start, worst.s.end), text: `The chords work against the melody in ${place(ctx, worst.s)}: only ${Math.round(worst.v * 100)}% of its strong beats fit them${one ? ` (${chordTones(one).length} notes a chord)` : ''}.`, fixes: (['film', 'modal', 'pop'] as const).map((mode): Action[] => [{ do: 'chords', mode, spans: [spanOf(worst.s)] }]) });
    }
  }

  // drums off the grid
  for (const t of playable(p)) {
    if (t.kind !== 'drums') continue;
    const v = timing(p, t.id);
    const l = lineOf(p, t);
    const g = grooveFor(ctx);
    const off = l.hits.filter((x) => gridDistance(g, x.t) > 0.035 + g.jitter).length / Math.max(1, l.hits.length);
    if (l.hits.length >= 16 && off > 0.3 && v < 0.9) out.push({ rule: 'timing', key: t.id, trackId: t.id, measure: 'Groove', score: (q) => timing(q, t.id), text: `${short(t)} is loose: ${Math.round(off * 100)}% of its hits are off the ${g.label.toLowerCase()} grid.`, fixes: [[{ do: 'timing', tracks: [t.id], how: 'quantize' }]] });
  }

  // the arrangement against the song's energy
  if (secs.length >= 3) {
    const v = shape(p);
    if (v < 0.55) {
      const d = densities(p, ctx);
      const rank = (xs: number[]) => xs.map((x) => xs.filter((y) => y < x).length);
      const rd = rank(d), re = rank(secs.map((s) => s.energy));
      const gap = secs.map((s, i) => ({ s, i, g: rd[i] - re[i] })).sort((a, b) => Math.abs(b.g) - Math.abs(a.g) || a.i - b.i)[0];
      const tuneIds = new Set(tunes.map((t) => t.id));
      const ids = playable(p).filter((t) => !tuneIds.has(t.id) && !isDrone(t) && playerOf(p, t)).map((t) => t.id);
      const busy = gap.g > 0;
      out.push({ rule: 'shape', key: `${gap.s.start}`, span: spanOf(gap.s), measure: 'Leaves room', score: shape, text: busy ? `${place(ctx, gap.s)} should be one of the quiet parts, but the backing is as busy as in the big ones.` : `${place(ctx, gap.s)} should be one of the big parts, but little plays under the tune.`, fixes: [0.3, 0.5].map((k): Action[] => [{ do: 'rewrite', tracks: ids, spans: [spanOf(gap.s)], complexity: busy ? -k : k, intensity: busy ? -k : k }]) });
    }
  }

  // a second verse that is an exact copy of the first
  for (let i = 0; i < secs.length; i++) {
    if (secs[i].kind !== 'charanam') continue;
    const j = secs.findIndex((s, k) => k > i && s.kind === 'charanam' && Math.abs(s.end - s.start - (secs[i].end - secs[i].start)) < EPS);
    if (j < 0) continue;
    const v = contrast(p, secs[i], secs[j]);
    if (v < 0.08) {
      const backing = playable(p).filter((t) => t.kind === 'drums' || ['counter', 'bass', 'keys', 'strings', 'guitar'].includes(playerOf(p, t)?.composer ?? '')).map((t) => t.id);
      out.push({ rule: 'same', key: `${secs[j].start}`, span: spanOf(secs[j]), measure: 'Fresh', score: (q) => contrast(q, secs[i], secs[j]), text: `${place(ctx, secs[j])} is the same as ${secs[i].name}, note for note: a second verse usually adds something.`, fixes: [[{ do: 'rewrite', tracks: backing, spans: [spanOf(secs[j])], fresh: true, intensity: 0.15 }]] });
    }
    break;
  }
  return out;
}

/** The least a fix must raise its measure to be offered. */
export const MIN_GAIN = 0.02;
/** Suggestions shown at most, worst first. */
export const MAX_SUGGESTIONS = 12;

/** What could be better about a project, worst first, each with a fix that has been tried and raises its measure. */
export function critique(p: Project, o: ApplyOptions = {}): Suggestion[] {
  const out: Suggestion[] = [];
  for (const f of findings(p)) {
    const score = f.score(p);
    for (const actions of f.fixes) {
      const fixed = f.score(applyActions(p, actions, o));
      if (fixed < score + MIN_GAIN) continue;
      out.push({ id: `${f.rule}:${f.key}`, rule: f.rule, text: f.text, ...(f.span ? { span: f.span } : {}), ...(f.trackId ? { trackId: f.trackId } : {}), measure: f.measure, score, fixed, fix: { label: actions.map((a) => describeAction(p, a)).join(', then '), actions } });
      break;
    }
  }
  return out.sort((a, b) => a.score - b.score || (a.id < b.id ? -1 : 1)).slice(0, MAX_SUGGESTIONS);
}
