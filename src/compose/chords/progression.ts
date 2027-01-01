// Chords for a song that has no tune yet (composer version 5, Phase 17).
//
// The harmoniser (harmonise.ts) fits chords to a melody. A new song has none, and with nothing to fit its cheapest path
// was the same for every seed: two chords back and forth, or one chord for the whole song in the cinematic styles. Here
// a new song gets what a songwriter starts from: a loop of four chords that the raga allows and that leads back to its
// start, one for the refrain, others for the verse and the interlude, drawn by the seed from the loops that suit best.
//
// What suits is textbook harmony, not from RESEARCH.md, so every number below is an assumption to check by ear: roots
// move by fourths and fifths, thirds and steps; the last chord of a loop leads home; a phrase ends on a chord that holds
// one of the raga's resting notes; and the loop shows the notes that give the raga its colour (Ma2 in Kalyani, Ri1 and
// Dha1 in Mayamalavagowla). Every tone is in the raga. Frozen with composer version 5 (CLAUDE.md §2.3).
import { Rng } from '../../generate/rng';
import { getRaga } from '../../theory/ragas';
import type { ChordEvent, ContextSection, MusicalContext } from '../context';
import { chordMoveCosts, type PersonalPrior } from '../personal';
import { chordCandidates, type ChordCandidate } from './candidates';
import { barBeats, harmonise, merge, PRIOR_COST, RULES, toEvent, type HarmonyMode } from './harmonise';
import { chordIntervals, pc, sameChord } from './model';

type Mode = Exclude<HarmonyMode, 'drone'>;

interface Taste {
  /** about how long a chord lasts, in seconds */
  seconds: number;
  /** cost of a root that moves up by 0-11 semitones */
  move: readonly number[];
  /** cost of a last chord on each root, counted from the home chord: how badly it leads home */
  turn: readonly number[];
  /** cost of a loop on 2 or 3 different roots instead of 4 */
  two: number;
  three: number;
}

/** What each harmony mode likes. Lower is better; about 0.1 is a matter of taste and 0.5 is a fault. */
const TASTE: Record<Mode, Taste> = {
  //                                 same  b2    2     b3    3     4     b5    5     b6    6     b7    7
  film: { seconds: 2.4, move: [0.3, 0.3, 0.08, 0.2, 0.25, 0, 0.9, 0.08, 0.12, 0.08, 0.12, 0.3], turn: [1, 0.1, 0.2, 0.35, 0.4, 0.08, 0.6, 0, 0.2, 0.35, 0.08, 0.25], two: 0.9, three: 0.2 },
  pop: { seconds: 2.4, move: [0.6, 0.25, 0.04, 0.15, 0.2, 0.05, 0.9, 0.02, 0.05, 0.05, 0.1, 0.3], turn: [1, 0.1, 0.15, 0.2, 0.3, 0, 0.6, 0, 0.08, 0.25, 0, 0.3], two: 0.9, three: 0.3 },
  // folk and devotional songs stay near home and touch a neighbour or two
  modal: { seconds: 3, move: [0.25, 0.15, 0.03, 0.2, 0.25, 0.05, 0.9, 0.05, 0.2, 0.15, 0.03, 0.3], turn: [0.1, 0.05, 0.1, 0.3, 0.3, 0.05, 0.6, 0, 0.2, 0.25, 0, 0.3], two: 0.15, three: 0 },
  // slow and wide: thirds and steps
  cinematic: { seconds: 4, move: [0.4, 0.2, 0.04, 0.05, 0.08, 0.12, 0.6, 0.08, 0, 0.05, 0.04, 0.2], turn: [1, 0.1, 0.12, 0.15, 0.2, 0.05, 0.5, 0.02, 0.04, 0.2, 0, 0.2], two: 0.8, three: 0.15 },
};

/** Cost of a chord's root, counted from the home chord. */
const RANK = [0, 0.12, 0.12, 0.1, 0.15, 0.04, 0.3, 0.04, 0.06, 0.05, 0.06, 0.25];
/** Cost of a loop that starts on each root, counted from the home chord, where it should start away from home. */
const AWAY = [0.45, 0.3, 0.08, 0.08, 0.15, 0, 0.9, 0.2, 0, 0, 0.12, 0.6];

/** Beats a chord of a new song lasts: the half bar, bar or two bars nearest to the mode's pace at the song's tempo. */
export function chordBeats(ctx: Pick<MusicalContext, 'meter' | 'tempo'>, mode: HarmonyMode): number {
  const bar = barBeats(ctx);
  if (mode === 'drone') return bar;
  const off = (b: number) => Math.abs(Math.log((b * 60) / Math.max(20, ctx.tempo.bpm) / TASTE[mode].seconds));
  return [bar, bar / 2, bar * 2].filter((b, i) => !i || (Number.isInteger(b) && b >= 2)).reduce((a, b) => (off(b) < off(a) - 1e-9 ? b : a));
}

/** Roots whose usual triad is the minor one, for a raga that allows both there. */
const MINOR_ROOTS = [2, 4, 6, 9, 11];

/** The plain chords of a raga, by root: its triad (the usual one of two), else the fullest shape the mode allows. */
function plainChords(notes: readonly number[], third: number | undefined, mode: Mode): ChordCandidate[] {
  const all = chordCandidates(notes, { shapes: (s) => !s.extensions.length && RULES[mode].shapes(s) });
  return all.filter((c) => {
    const here = all.filter((x) => x.root === c.root), usual = (c.root === 0 ? third === 3 : MINOR_ROOTS.includes(c.root)) ? 'min' : 'maj';
    return c.weight >= Math.max(...here.map((x) => x.weight)) - 1e-9 && (c.weight < 1 || c.quality === usual || !here.some((x) => x.quality === usual));
  });
}

/**
 * The chord a song comes home to: the triad on Sa, or bare Sa and Pa in a raga without Ga (a sus chord would not sound
 * at rest). A raga without Pa has neither, so a chord that holds Sa, over Sa; at worst a diminished one (Ranjani).
 */
function homeChord(chords: readonly ChordCandidate[], notes: readonly number[]): ChordCandidate | undefined {
  const own = chords.find((c) => c.root === 0 && c.weight >= 1) ?? chordCandidates(notes, { shapes: (s) => s.quality === '5' }).find((c) => c.root === 0);
  if (own) return own;
  const sa = (cs: readonly ChordCandidate[]) => cs.filter((c) => c.pcs.includes(0)), some = sa(chords);
  const holds = (some.length ? some : sa(chordCandidates(notes, { shapes: (s) => !s.extensions.length && s.quality === 'dim' }))).map((c) => ({ c, cost: (1 - c.weight) + [5, 9, 8].indexOf(c.root) * 0.05 + ([5, 9, 8].includes(c.root) ? 0 : 0.4) }));
  const best = holds.sort((a, b) => a.cost - b.cost || a.c.root - b.c.root)[0];
  return best && { ...best.c, bass: 0 };
}

/** The notes that set a raga apart from the plain major or minor scale with the same Ga. */
export function colourNotes(notes: readonly number[], third: number | undefined): number[] {
  const plain = third === 4 ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
  return notes.filter((x) => !plain.includes(x) && x !== third);
}

interface Loop { chords: ChordCandidate[]; cost: number }

/** What the loops of one song have in common. */
interface Ground {
  mode: Mode;
  taste: Taste;
  chords: ChordCandidate[];
  home: ChordCandidate;
  colour: number[];
  nyasa: readonly number[];
  /** which of a loop's four places end a phrase of the tune */
  ends: boolean[];
  /** cost of the user's own habits (Phase 13), 0 without them */
  habit: (a: ChordCandidate, b: ChordCandidate) => number;
}

const fromHome = (g: Ground, c: ChordCandidate): number => pc(c.root - g.home.root);
const move = (g: Ground, a: ChordCandidate, b: ChordCandidate): number => g.taste.move[pc(b.root - a.root)] + g.habit(a, b);
/** What a chord costs by itself: an odd shape, a far root. */
const own = (g: Ground, c: ChordCandidate): number => (1 - c.weight) * 0.8 + RANK[fromHome(g, c)];
/** A chord without any of the raga's resting notes: a phrase cannot come to rest on it. */
const restless = (g: Ground, c: ChordCandidate): boolean => !c.pcs.some((x) => g.nyasa.includes(x));
/** How badly a chord leads home; the minor chord on Pa has no leading note. */
const turn = (g: Ground, c: ChordCandidate): number => g.taste.turn[fromHome(g, c)] + (fromHome(g, c) === 7 && c.quality === 'min' ? 0.06 : 0);

/** The best loops of four chords with their cost, best first. `away` = they should start on another chord than home. */
function loops(g: Ground, away: boolean, avoid: readonly (readonly ChordCandidate[])[] = []): Loop[] {
  const cs = g.chords, n = cs.length;
  const taken = new Set(avoid.map((l) => l.reduce((k, c) => k * n + cs.indexOf(c), 0)));
  const single = cs.map((c) => own(g, c)), last = cs.map((c) => turn(g, c) * (away ? 1 : 1.2)), home = cs.map((c) => (c.root === g.home.root ? 1 : 0));
  const moves = cs.map((x) => cs.map((y) => move(g, x, y)));
  const start = cs.map((c, i) => (away ? AWAY[fromHome(g, c)] : home[i] ? 0 : Infinity));
  // which of the raga's colour notes each chord holds, as bits; and which places leave a phrase without a resting note
  const colour = cs.map((c) => g.colour.reduce((bits, x, i) => (c.pcs.includes(x) ? bits | (1 << i) : bits), 0)), all = g.colour.length;
  const open = cs.map((c) => (restless(g, c) ? 1 : 0)), [e0, e1, e2, e3] = g.ends.map(Number), places = e0 + e1 + e2 + e3;
  const found: { k: number; cost: number }[] = [];
  let least = Infinity;
  for (let a = 0; a < n; a++) {
    if (start[a] === Infinity) continue;
    for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) for (let d = 0; d < n; d++) {
      const k = ((a * n + b) * n + c) * n + d, ra = cs[a].root, rb = cs[b].root, rc = cs[c].root, rd = cs[d].root;
      const roots = 1 + (rb !== ra ? 1 : 0) + (rc !== ra && rc !== rb ? 1 : 0) + (rd !== ra && rd !== rb && rd !== rc ? 1 : 0);
      if (roots < 2 || taken.has(k)) continue;
      let cost = start[a] + single[a] + single[b] + single[c] + single[d] + moves[a][b] + moves[b][c] + moves[c][d] + 0.5 * moves[d][a] + last[d];
      cost += roots === 2 ? g.taste.two : roots === 3 ? g.taste.three : 0;
      // one phrase of the loop may stay open, but not all of them
      const loose = e0 * open[a] + e1 * open[b] + e2 * open[c] + e3 * open[d];
      cost += 0.18 * loose + (loose && loose === places ? 0.5 : 0);
      if (all) { let shown = 0; for (let bits = colour[a] | colour[b] | colour[c] | colour[d]; bits; bits &= bits - 1) shown++; cost += (0.35 * (all - shown)) / all; }
      if (g.mode === 'modal') cost += 0.2 * Math.abs(home[a] + home[b] + home[c] + home[d] - 2);
      if (cost < least) least = cost;
      if (cost < least + 0.6) found.push({ k, cost });
    }
  }
  return found.filter((l) => l.cost < least + 0.6).sort((x, y) => x.cost - y.cost || x.k - y.k).slice(0, 60)
    .map(({ k, cost }) => ({ cost, chords: [Math.floor(k / (n * n * n)), Math.floor(k / (n * n)) % n, Math.floor(k / n) % n, k % n].map((i) => cs[i]) }));
}

/** One of the best loops; the better it is the more often it is drawn. Plain arithmetic, so every engine draws the same one. */
function draw(list: readonly Loop[], rng: Rng): ChordCandidate[] {
  const u = rng.next();
  if (!list.length) return [];
  const w = list.map((l) => { const x = 1 / (1 + (l.cost - list[0].cost) / 0.7), x3 = x * x * x; return x3 * x3; });
  let left = u * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) { left -= w[i]; if (left < 0) return list[i].chords; }
  return list[list.length - 1].chords;
}

/** One place of a loop: one chord, or two that share it. */
type Slot = ChordCandidate[];

/** The loop's answer: it sets out the same way, then a chord that leads home, and home. */
function closing(g: Ground, loop: readonly ChordCandidate[], split: boolean): Slot[] {
  const from = loop[1], rate = (c: ChordCandidate) => own(g, c) + move(g, from, c) + turn(g, c) * 2;
  const lead = g.chords.filter((c) => !sameChord(c, g.home) && !sameChord(c, from)).sort((a, b) => rate(a) - rate(b) || a.root - b.root)[0];
  if (!lead) return [[loop[0]], [from], [from], [g.home]];
  const between = split ? g.chords.filter((c) => ![g.home, from, lead].some((x) => sameChord(x, c)) && c.weight >= 1)
    .map((c) => ({ c, cost: own(g, c) + move(g, from, c) + move(g, c, lead) })).sort((a, b) => a.cost - b.cost || a.c.root - b.c.root)[0] : undefined;
  return [[loop[0]], [from], between && between.cost < 0.5 ? [between.c, lead] : [lead], [g.home]];
}

/** Colour for the film styles: sevenths, and the third in the bass where it makes the bass line walk. */
function dress(g: Ground, slots: readonly Slot[], notes: readonly number[], rng: Rng): Slot[] {
  const flat = slots.flat(), out: ChordCandidate[] = [];
  flat.forEach((c, i) => {
    const seventh = rng.next(), walk = rng.next(), at = fromHome(g, c);
    const add = (e: '7' | 'maj7', up: number): ChordCandidate | null => (notes.includes(pc(c.root + up)) ? { ...c, extensions: [e], pcs: [...new Set([...c.pcs, pc(c.root + up)])].sort((a, b) => a - b) } : null);
    let x: ChordCandidate | null = null;
    if (!at || c.extensions.length) x = null;
    else if (c.quality === 'min' && seventh < 0.4) x = add('7', 10);
    else if (c.quality === 'maj' && at === 7 && seventh < 0.4) x = add('7', 10);
    else if (c.quality === 'maj' && at !== 7 && seventh < 0.3) x = add('maj7', 11);
    const before = out[i - 1], after = flat[(i + 1) % flat.length], third = c.quality === 'maj' || c.quality === 'min' ? pc(c.root + chordIntervals(c.quality)[1]) : undefined;
    const d = (a: number, b: number) => { const k = pc(b - a); return k > 6 ? k - 12 : k; };
    const own = x ?? c;
    if (before && third !== undefined && at && walk < 0.5) {
      const a = d(before.bass ?? before.root, third), b = d(third, after.root);
      if (a && b && Math.abs(a) <= 2 && Math.abs(b) <= 2 && Math.sign(a) === Math.sign(b)) { out.push({ ...own, bass: third }); return; }
    }
    out.push(own);
  });
  let k = 0;
  return slots.map((s) => s.map(() => out[k++]));
}

/** Where a section's chords come from. */
type Part = 'refrain' | 'verse' | 'lift' | 'interlude' | 'home';
const PART: Record<ContextSection['kind'], Part> = {
  pallavi: 'refrain', drop: 'refrain', rap: 'refrain', composed: 'refrain', outro: 'refrain', intro: 'refrain',
  charanam: 'verse', anupallavi: 'lift', interlude: 'interlude', kalpanaswaram: 'refrain', alapana: 'home', tihai: 'home',
};

/**
 * The chord track of a song without a tune: deterministic for (context, mode, seed). Scales with their own tuning and
 * ragas with chords on a single root go the way they always did.
 */
export function freshChords(ctx: MusicalContext, mode: HarmonyMode, rng: Rng, prior?: PersonalPrior): ChordEvent[] {
  const raga = getRaga(ctx.raga), notes = raga.notes;
  if (mode === 'drone' || raga.cents) return harmonise(ctx, { mode: 'drone' }, rng);
  // with both, the major one: 3 is then Ri3 (Nattai), or the Ga of the way down only (Jog)
  const third = [4, 3].find((x) => notes.includes(x));
  const chords = plainChords(notes, third, mode), home = homeChord(chords, notes);
  if (!home || !chords.some((c) => c.root !== home.root)) return harmonise(ctx, { mode, ...(prior ? { prior } : {}) }, rng);

  const len = chordBeats(ctx, mode), phrase = ctx.tala.beats >= 6 ? ctx.tala.beats : ctx.tala.beats * 2;
  const costs = new Map<ChordCandidate, (to: ChordCandidate) => number>();
  const habit = (a: ChordCandidate, b: ChordCandidate): number => {
    if (!prior || !(prior.weight > 0) || sameChord(a, b)) return 0;
    let f = costs.get(a);
    if (!f) costs.set(a, (f = chordMoveCosts(prior.model, a)));
    return PRIOR_COST * Math.min(1, prior.weight) * f(b);
  };
  const g: Ground = {
    mode, taste: TASTE[mode], home, colour: colourNotes(notes, third), nyasa: raga.nyasa, habit,
    chords: [home, ...chords.filter((c) => c.root !== home.root)],
    ends: [0, 1, 2, 3].map((i) => len >= phrase || Math.abs(((i + 1) * len) % phrase) < 1e-6),
  };

  // every draw is made whatever the sections are, so that two forms of one song share their loops
  const draws = [1, 2, 3, 4, 5, 6].map((k) => rng.fork(k));
  const refrain = draw(loops(g, false), draws[0]);
  const u = draws[1].next(), away = draw(loops(g, true, [refrain]), draws[1]);
  // in pop the verse is often the refrain's own loop, started halfway (I V vi IV becomes vi IV I V)
  const turned = [...refrain.slice(2), ...refrain.slice(0, 2)], starts = !sameChord(turned[0], home) && turned[0].weight >= 1;
  const verse = mode === 'pop' && starts && u < 0.45 ? turned : away;
  const lift = draw(loops(g, true, [refrain, verse]), draws[2]);
  const other = draw(loops(g, draws[3].next() < 0.5, [refrain, verse]), draws[3]);
  const source: Record<Exclude<Part, 'home'>, ChordCandidate[]> = { refrain, verse, lift, interlude: other };
  const half = Number.isInteger(len / 2) && len / 2 >= 2, pedal = draws[4].next() < 0.5;
  const made = (Object.keys(source) as Exclude<Part, 'home'>[]).sort().map((part, i) => {
    const loop = source[part], r = draws[5].fork(i), split = r.next() < 0.5 && half && mode === 'film';
    const open: Slot[] = loop.map((c) => [c]), closed = closing(g, loop, split);
    return [part, mode === 'film' ? { open: dress(g, open, notes, r.fork(1)), closed: dress(g, closed, notes, r.fork(2)) } : { open, closed }] as const;
  });
  const bank = Object.fromEntries(made) as Record<Exclude<Part, 'home'>, { open: Slot[]; closed: Slot[] }>;

  const events: ChordEvent[] = [];
  ctx.sections.forEach((sec, si) => {
    const part = PART[sec.kind] ?? 'refrain', last = si === ctx.sections.length - 1;
    const n = part === 'home' ? 1 : Math.max(1, Math.round((sec.end - sec.start) / len));
    // a song ends at home; in the film and folk styles every refrain does, and the other sections lead into the next one
    const closes = last || (mode === 'film' || mode === 'modal' ? sec.kind === 'pallavi' || sec.kind === 'composed' || sec.kind === 'outro' : false);
    const slots: Slot[] = [];
    if (part === 'home' || (n === 1 && closes)) slots.push([home]);
    else {
      const { open, closed } = bank[part], blocks = Math.ceil(n / 4);
      for (let b = 0; b < blocks; b++) {
        // film songs ask and answer: an open loop, then the closed one; the last block is the one the section ends with
        const shut = b === blocks - 1 ? closes : mode === 'film' && (blocks - 1 - b) % 2 === (closes ? 0 : 1);
        const loop = shut ? closed : open, r = Math.min(4, n - 4 * b);
        slots.push(...(r === 4 ? loop : shut ? loop.slice(4 - r) : [...loop.slice(0, r - 1), loop[3]]));
      }
    }
    slots.forEach((slot, i) => {
      const t = sec.start + i * len, end = i === slots.length - 1 ? sec.end : Math.min(sec.end, t + len);
      if (t >= sec.end - 1e-6) return;
      const d = (end - t) / slot.length;
      slot.forEach((c, k) => {
        // an intro may hold Sa in the bass while the chords move over it
        const held = pedal && sec.kind === 'intro' && !last && (mode === 'film' || mode === 'cinematic') && c.root !== 0;
        events.push(toEvent(held ? { ...c, bass: 0, pcs: [...new Set([...c.pcs, 0])].sort((a, b) => a - b) } : c, t + k * d, d));
      });
    });
  });
  return merge(events, ctx);
}

/** Chords for a song: fitted to its tune, or a progression of its own while it has none. */
export function chordsFor(ctx: MusicalContext, mode: HarmonyMode, rng: Rng): ChordEvent[] {
  return ctx.melodyGuide?.length ? harmonise(ctx, { mode }, rng) : freshChords(ctx, mode, rng);
}

/** Different whole-song progressions for a song without a tune, one per step; null where a step repeats an earlier one. */
export function* freshIdeas(ctx: MusicalContext, mode: HarmonyMode, seed: number, count = 5, prior?: PersonalPrior): Generator<ChordEvent[] | null, void, void> {
  const seen = new Set<string>();
  for (let i = 0; seen.size < count && i < count * 4; i++) {
    const cs = freshChords(ctx, mode, new Rng((seed + Math.imul(i + 1, 0x9e3779b1)) >>> 0), prior);
    const key = cs.map((c) => `${c.t}:${c.root}${c.quality}${c.extensions.join('')}/${c.bass ?? ''}`).join(' ');
    if (seen.has(key)) { yield null; continue; }
    seen.add(key);
    yield cs;
  }
}
