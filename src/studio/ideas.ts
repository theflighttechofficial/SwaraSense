// Idea batches in a Studio project (FEATURES.md F7.5; PROMPTS.md 7c): which tracks the ideas are for (the tune and the
// groove), the batch requests for them, and writing the chosen ideas back ("melody from A, groove from B"). The
// ideas themselves come from src/compose/batch.ts, in the composition worker.
import type { BatchJob, Idea } from '../compose/batch';
import type { MusicalContext } from '../compose/context';
import { ngrams, overlap } from '../compose/eval/util';
import { composePart, partDistance } from '../compose/levels';
import type { PlayerSettings } from '../compose/part';
import type { PersonalModel } from '../compose/personal';
import type { Project, StudioNote, StudioHit, Track } from './model';
import { applyPart, contextFor, playerOf, withPlayer } from './players';

export interface IdeaSlot { track: Track; settings: PlayerSettings }
export interface IdeaSlots { melody?: IdeaSlot; groove?: IdeaSlot }

/**
 * The tracks a batch writes ideas for: the tune (the melody player's track, else the hook's) and the groove (the
 * drum kit player's track, else Indian percussion). Locked players are left alone.
 */
export function ideaSlots(p: Project): IdeaSlots {
  const withPlayers = p.tracks.map((t) => ({ track: t, settings: playerOf(p, t) })).filter((x): x is IdeaSlot => !!x.settings && !x.settings.locked);
  const of = (...ids: string[]) => { for (const id of ids) { const x = withPlayers.find((y) => y.settings.composer === id); if (x) return x; } return undefined; };
  return { melody: of('melody', 'hook'), groove: of('drums', 'perc') };
}

/** An idea with the player settings that write it (groove ideas come from several complexities). */
export interface SlotIdea extends Idea { settings: PlayerSettings }

/** Complexity offsets of the groove's batches: drum patterns repeat across seeds, so ideas also vary how busy they are. */
const GROOVE_SPREAD = [0, -0.25, 0.25, 0.45];
/**
 * Grooves share most of their 4-hit figures (a beat is a few strokes in a cycle), so they are told apart by their
 * strokes instead: a groove idea is kept when at least this share of its strokes (time and sound) differ from every
 * groove kept before it.
 */
export const GROOVE_MIN_DISTANCE = 0.1;

/**
 * The batch requests for a project: per slot, the context its player hears and its batch jobs (one for the tune;
 * for the groove one per complexity of GROOVE_SPREAD, each with its own seed).
 */
export function batchRequests(p: Project, count = 12): { slot: keyof IdeaSlots; ctx: MusicalContext; jobs: BatchJob[] }[] {
  const slots = ideaSlots(p);
  const out: { slot: keyof IdeaSlots; ctx: MusicalContext; jobs: BatchJob[] }[] = [];
  const base = (s: IdeaSlot): PlayerSettings => ({ ...s.settings, level: 'musical' });
  if (slots.melody) out.push({ slot: 'melody', ctx: contextFor(p, slots.melody.track.id), jobs: [{ settings: base(slots.melody), count }] });
  if (slots.groove) {
    const s = base(slots.groove);
    const per = Math.ceil(count / GROOVE_SPREAD.length) + 1;
    const jobs = GROOVE_SPREAD.map((dc, i): BatchJob => ({ settings: { ...s, complexity: Math.round(Math.max(0, Math.min(1, s.complexity + dc)) * 100) / 100, seed: i ? ((s.seed + 7919 * i) >>> 0) || 1 : s.seed }, count: per, maxOverlap: 1 }));
    out.push({ slot: 'groove', ctx: contextFor(p, slots.groove.track.id), jobs });
  }
  return out;
}

/**
 * One slot's ideas from its jobs' batches, best first, at most `count`, ranked again. A tune idea is dropped when
 * more than half of its 4-note figures are in an idea kept before it; a groove idea when fewer than
 * GROOVE_MIN_DISTANCE of its strokes differ from one kept before it.
 */
export function mergeIdeas(jobs: readonly BatchJob[], batches: readonly Idea[][], count = 12): SlotIdea[] {
  const all = batches.flatMap((b, j) => b.map((idea): SlotIdea => ({ ...idea, settings: jobs[j].settings })));
  all.sort((a, b) => b.total - a.total || a.rank - b.rank || a.seed - b.seed);
  const kept: { idea: SlotIdea; grams: Set<string> }[] = [];
  for (const idea of all) {
    if (kept.length >= count) break;
    const grams = ngrams(idea.part);
    const hits = !idea.part.notes.length;
    if (kept.some((k) => (hits ? partDistance(idea.part, k.idea.part) < GROOVE_MIN_DISTANCE : overlap(grams, k.grams) > 0.5))) continue;
    kept.push({ idea, grams });
  }
  return kept.map(({ idea }, i) => ({ ...idea, rank: i + 1 }));
}

/**
 * The project with the chosen ideas written in: each slot's track gets its idea's notes or hits, and its player
 * keeps the idea's seed at the Musical level, so "write part" gives the same idea again. With `follow`, the other
 * unlocked players are rewritten afterwards so they hear the new tune.
 */
export function applyIdeas(p: Project, pick: { melody?: Idea | SlotIdea; groove?: Idea | SlotIdea }, follow = false, personal?: PersonalModel | null): Project {
  const slots = ideaSlots(p);
  let q = p;
  const done = new Set<string>();
  for (const slot of ['melody', 'groove'] as const) {
    const idea = pick[slot], s = slots[slot];
    if (!idea || !s) continue;
    const settings: PlayerSettings = { ...s.settings, ...('settings' in idea ? { complexity: idea.settings.complexity } : {}), seed: idea.seed, level: 'musical' };
    q = applyPart(withPlayer(q, s.track.id, settings), s.track.id, idea.part);
    done.add(s.track.id);
  }
  if (!follow || !pick.melody) return q;
  for (const t of q.tracks) {
    if (done.has(t.id)) continue;
    const s = playerOf(q, t);
    if (!s || s.locked || !t.player) continue;
    q = applyPart(q, t.id, composePart(contextFor(q, t.id), s, { personal }));
  }
  return q;
}

/**
 * A short excerpt of an idea to audition on its track's sound: `beats` beats from the start of the first section
 * where it plays, at 100 BPM (the audition tempo) scaled from the song's tempo.
 */
export function ideaExcerpt(p: Project, idea: Idea, beats = 16): { notes?: StudioNote[]; hits?: StudioHit[] } {
  const items = [...idea.part.notes.map((n) => n.t), ...idea.part.hits.map((h) => h.t)];
  if (!items.length) return {};
  const first = Math.min(...items);
  const from = Math.floor(first / 4) * 4;
  const k = 100 / Math.max(30, p.bpm);
  const inside = (t: number) => t >= from && t < from + beats;
  const notes = idea.part.notes.filter((n) => inside(n.t)).map((n): StudioNote => ({ t: (n.t - from) * k, d: Math.min(n.d, from + beats - n.t) * k, p: p.tonicMidi + n.p, v: n.v, ...(n.a ? { a: n.a } : {}) }));
  const hits = idea.part.hits.filter((h) => inside(h.t)).map((h): StudioHit => ({ t: (h.t - from) * k, s: h.s, v: h.v }));
  return notes.length ? { notes } : { hits };
}
