// Melodic phrasing profiles (generator version 2).
//
// Generator version 1 gave every style the same rhythm vocabulary and the same contour peaks, so a
// trap song and an 80s film song had statistically identical melodies: only tempo and instruments
// changed. A phrasing profile gives each style its own way of shaping a tune: which rhythm cells it
// uses (including rests and off-beat starts), how often a line starts late (pickup), how long the
// last note is held, where in the register the tune sits and how wide it moves, how often it leaps
// and how often it repeats a note (chant, rap and dance hooks repeat; ballads and heroic themes leap).
//
// These are hand-written rules, not a trained model. They only change the rhythm and the contour
// targets: every pitch still comes from the raga grammar walker, so every note stays in the raga.
import type { Rng } from './rng';
import type { Contour, LineOpts } from './melody';
import type { RhythmItem } from './rhythm';
import type { StyleId } from './styles';

export type PhrasingId =
  | 'kriti' | 'lyrical' | 'ballad' | 'sway' | 'synthPop' | 'popHook' | 'chant' | 'gaana' | 'dance' | 'riff'
  | 'trapFlow' | 'boombap' | 'smooth' | 'acoustic' | 'lofiLoop' | 'heroic' | 'massBgm' | 'folk' | 'airy' | 'calm'
  | 'stadium' | 'minimal' | 'bounce';

/** How a catchy hook is built from its short cell. */
export type HookForm = 'repeat' | 'callAnswer' | 'sequence' | 'aaba';

export interface Phrasing {
  id: PhrasingId;
  name: string;
  /** One plain-language line shown in the app. */
  feel: string;
  /** Rhythm vocabulary in beats; a negative number is a rest of that length. `w` is the base weight. */
  cells: { d: number[]; w: number }[];
  /** Possible lengths of the held note that ends a line. */
  endHold: number[];
  /** Chance of a breath (rest) after the held note. */
  breath: number;
  /** Chance a line starts late, after a half-beat rest (an anacrusis-style entry). */
  pickup: number;
  /** Register centre in semitones above madhya Sa, and how widely the contour moves around it (1 = version 1 width). */
  center: number;
  span: number;
  /** Leap tendency 0..1 and repeated-note weight (version 1 used 0.3 and 0.07). */
  leap: number;
  repeat: number;
  /** Contours the tune draws from. */
  contours: Contour[];
  /** Where lines tend to start and land (semitones from Sa, snapped to the nearest raga note). */
  starts: number[];
  targets: number[];
  /** Length in beats of the repeated cell of a catchy hook, and the hook shapes allowed. */
  hookCell: number;
  hookForms: HookForm[];
}

const T = 1 / 3; // triplet eighth

export const PHRASINGS: Record<PhrasingId, Phrasing> = {
  kriti: {
    id: 'kriti', name: 'Kriti (Carnatic song)', feel: 'Even, flowing lines with quick turns, the way a Carnatic kriti moves.',
    cells: [{ d: [1], w: 1 }, { d: [0.5, 0.5], w: 1.2 }, { d: [0.25, 0.25, 0.5], w: 0.6 }, { d: [1.5, 0.5], w: 0.6 }, { d: [0.25, 0.25, 0.25, 0.25], w: 0.5 }, { d: [2], w: 0.4 }],
    endHold: [1.5, 2], breath: 0.4, pickup: 0.1, center: 5, span: 1, leap: 0.3, repeat: 0.06,
    contours: ['arch', 'wave', 'rise'], starts: [0, 7, 4], targets: [0, 7], hookCell: 2, hookForms: ['repeat', 'sequence'],
  },
  lyrical: {
    id: 'lyrical', name: 'Lyrical film melody', feel: 'Singable long-short phrases that breathe at the end of each line, like a classic film song.',
    cells: [{ d: [1.5, 0.5], w: 1.2 }, { d: [1, 1], w: 1 }, { d: [2], w: 0.7 }, { d: [0.5, 0.5, 1], w: 0.9 }, { d: [1, 0.5, 0.5], w: 0.8 }, { d: [0.75, 0.25, 1], w: 0.5 }],
    endHold: [2, 2, 3], breath: 0.7, pickup: 0.3, center: 6, span: 1, leap: 0.35, repeat: 0.05,
    contours: ['arch', 'rise', 'wave'], starts: [0, 4, 7], targets: [0, 7, 4], hookCell: 2, hookForms: ['repeat', 'callAnswer'],
  },
  ballad: {
    id: 'ballad', name: 'Slow ballad', feel: 'Few notes held long, with expressive leaps and falling sighs. Sad or tender.',
    cells: [{ d: [2], w: 1.2 }, { d: [3], w: 0.6 }, { d: [1.5, 0.5], w: 1 }, { d: [1, 1], w: 0.8 }, { d: [-1, 1], w: 0.4 }, { d: [0.5, 0.5, 1], w: 0.4 }],
    endHold: [3, 4], breath: 0.6, pickup: 0.45, center: 5, span: 0.95, leap: 0.6, repeat: 0.04,
    contours: ['arch', 'fall', 'valley'], starts: [7, 4, 12], targets: [0, 4, 7], hookCell: 4, hookForms: ['callAnswer', 'aaba'],
  },
  sway: {
    id: 'sway', name: 'Sway (6/8)', feel: 'Rocking three-count groups, long-short, like a waltz or a 6/8 love song.',
    cells: [{ d: [1.5, 1.5], w: 1 }, { d: [1, 1, 1], w: 1 }, { d: [2, 1], w: 1 }, { d: [3], w: 0.6 }, { d: [0.5, 0.5, 0.5, 1.5], w: 0.5 }],
    endHold: [3], breath: 0.5, pickup: 0.2, center: 6, span: 0.9, leap: 0.35, repeat: 0.06,
    contours: ['arch', 'wave', 'valley'], starts: [0, 4, 7], targets: [0, 7], hookCell: 3, hookForms: ['repeat', 'callAnswer'],
  },
  synthPop: {
    id: 'synthPop', name: 'Synth pop', feel: 'Bouncy off-beat eighth notes and short repeated figures, like 90s keyboard songs.',
    cells: [{ d: [0.5, 0.5], w: 1 }, { d: [0.5, 1, 0.5], w: 1.1 }, { d: [0.75, 0.75, 0.5], w: 0.9 }, { d: [1.5, 0.5], w: 0.6 }, { d: [-0.5, 0.5, 1], w: 0.6 }, { d: [0.25, 0.25, 0.5], w: 0.4 }],
    endHold: [1, 1.5, 2], breath: 0.5, pickup: 0.35, center: 7, span: 0.8, leap: 0.25, repeat: 0.14,
    contours: ['wave', 'arch', 'hover'], starts: [4, 7, 0], targets: [7, 0, 4], hookCell: 1, hookForms: ['repeat', 'sequence'],
  },
  popHook: {
    id: 'popHook', name: 'Pop hook', feel: 'Short catchy figures that come in just after the beat and repeat, built for a big chorus.',
    cells: [{ d: [-0.5, 0.5, 0.5, 0.5], w: 1.1 }, { d: [0.5, 0.5], w: 0.8 }, { d: [0.75, 0.75, 0.5], w: 1 }, { d: [0.5, 1.5], w: 0.8 }, { d: [1, 1], w: 0.5 }],
    endHold: [1.5, 2], breath: 0.65, pickup: 0.55, center: 6, span: 0.75, leap: 0.3, repeat: 0.2,
    contours: ['arch', 'hover', 'rise'], starts: [4, 7, 0], targets: [7, 4, 0], hookCell: 2, hookForms: ['repeat', 'aaba', 'callAnswer'],
  },
  chant: {
    id: 'chant', name: 'Chant / bhajan', feel: 'Narrow, repeated-note lines that a crowd can sing back, like a bhajan.',
    cells: [{ d: [1, 1], w: 1.2 }, { d: [0.5, 0.5, 1], w: 1 }, { d: [1, 0.5, 0.5], w: 0.8 }, { d: [2], w: 0.6 }],
    endHold: [2], breath: 0.8, pickup: 0.15, center: 4, span: 0.55, leap: 0.12, repeat: 0.32,
    contours: ['hover', 'arch'], starts: [0, 4], targets: [0, 4, 7], hookCell: 2, hookForms: ['repeat', 'callAnswer'],
  },
  gaana: {
    id: 'gaana', name: 'Gaana bounce', feel: 'Cheeky bouncing dotted rhythms with lots of repeated notes, street-song style.',
    cells: [{ d: [0.75, 0.25], w: 1.1 }, { d: [0.5, 0.5], w: 1 }, { d: [1, 0.5, 0.5], w: 0.8 }, { d: [0.5, 0.25, 0.25], w: 0.7 }, { d: [-0.5, 0.5], w: 0.4 }],
    endHold: [1, 1.5], breath: 0.5, pickup: 0.3, center: 5, span: 0.6, leap: 0.2, repeat: 0.3,
    contours: ['hover', 'wave', 'arch'], starts: [0, 4, 7], targets: [0, 7], hookCell: 1, hookForms: ['repeat', 'callAnswer'],
  },
  dance: {
    id: 'dance', name: 'Dance hook', feel: 'Punchy, high, repeated short notes with gaps for the beat to hit, kuthu and mass style.',
    cells: [{ d: [0.5, 0.5], w: 1 }, { d: [0.25, 0.25, 0.5], w: 0.9 }, { d: [0.75, 0.75, 0.5], w: 1 }, { d: [0.5, -0.5], w: 0.6 }, { d: [1, 0.5, 0.5], w: 0.6 }],
    endHold: [1], breath: 0.4, pickup: 0.2, center: 8, span: 0.6, leap: 0.2, repeat: 0.28,
    contours: ['hover', 'wave', 'arch'], starts: [7, 12, 4], targets: [7, 12, 0], hookCell: 1, hookForms: ['repeat', 'sequence', 'aaba'],
  },
  riff: {
    id: 'riff', name: 'EDM riff', feel: 'Fast repeated motifs that jump around, made to loop under a four-on-the-floor kick.',
    cells: [{ d: [0.5, 0.5], w: 1 }, { d: [0.25, 0.25, 0.25, 0.25], w: 0.8 }, { d: [0.75, 0.75, 0.5], w: 1 }, { d: [0.5, 0.25, 0.25], w: 0.7 }],
    endHold: [1], breath: 0.3, pickup: 0.15, center: 9, span: 0.7, leap: 0.45, repeat: 0.18,
    contours: ['wave', 'rise'], starts: [7, 12], targets: [12, 7], hookCell: 1, hookForms: ['repeat', 'sequence'],
  },
  trapFlow: {
    id: 'trapFlow', name: 'Trap flow', feel: 'Low, close-together notes with triplets and quick sixteenths, like a rap flow.',
    cells: [{ d: [0.25, 0.25, 0.5], w: 1 }, { d: [T, T, T], w: 1 }, { d: [-0.5, 0.25, 0.25], w: 0.7 }, { d: [0.5, 0.5], w: 0.6 }, { d: [1.5, 0.5], w: 0.4 }],
    endHold: [1, 1.5], breath: 0.6, pickup: 0.6, center: 3, span: 0.5, leap: 0.15, repeat: 0.35,
    contours: ['hover', 'fall'], starts: [0, 4, 7], targets: [0, -5], hookCell: 2, hookForms: ['repeat', 'callAnswer'],
  },
  boombap: {
    id: 'boombap', name: 'Boom-bap', feel: 'Laid-back eighth notes with gaps, low and talky, leaving space for a rap verse.',
    cells: [{ d: [0.5, 0.5], w: 1 }, { d: [-0.5, 0.5], w: 0.8 }, { d: [0.5, 0.25, 0.25], w: 0.7 }, { d: [1, 1], w: 0.6 }, { d: [-1, 0.5, 0.5], w: 0.4 }],
    endHold: [1, 2], breath: 0.6, pickup: 0.5, center: 3, span: 0.45, leap: 0.2, repeat: 0.4,
    contours: ['hover', 'fall', 'wave'], starts: [0, 4], targets: [0, -5, 4], hookCell: 2, hookForms: ['repeat'],
  },
  smooth: {
    id: 'smooth', name: 'Smooth R&B', feel: 'Late, lazy entries and long anticipated notes that slide through wide intervals.',
    cells: [{ d: [-0.5, 1, 0.5], w: 1 }, { d: [1.5, 0.5], w: 0.9 }, { d: [0.5, 1.5], w: 0.9 }, { d: [T, T, T], w: 0.5 }, { d: [2], w: 0.6 }],
    endHold: [2, 3], breath: 0.6, pickup: 0.6, center: 5, span: 0.85, leap: 0.45, repeat: 0.08,
    contours: ['valley', 'wave', 'fall'], starts: [4, 7, 0], targets: [0, 4], hookCell: 2, hookForms: ['callAnswer', 'aaba'],
  },
  acoustic: {
    id: 'acoustic', name: 'Acoustic / indie', feel: 'Conversational, speech-like eighth notes that drift down at line ends.',
    cells: [{ d: [0.5, 0.5], w: 1 }, { d: [1, 0.5, 0.5], w: 0.9 }, { d: [-0.5, 0.5, 0.5, 0.5], w: 0.7 }, { d: [1.5, 0.5], w: 0.6 }, { d: [1], w: 0.5 }],
    endHold: [1.5, 2], breath: 0.6, pickup: 0.5, center: 4, span: 0.7, leap: 0.25, repeat: 0.18,
    contours: ['fall', 'hover', 'arch'], starts: [4, 7, 0], targets: [0, 4], hookCell: 2, hookForms: ['repeat', 'callAnswer'],
  },
  lofiLoop: {
    id: 'lofiLoop', name: 'Lo-fi loop', feel: 'Sparse phrases with lots of space between them, relaxed and dreamy.',
    cells: [{ d: [1, -1], w: 1 }, { d: [0.5, 0.5, -1], w: 0.8 }, { d: [1.5, 0.5], w: 0.8 }, { d: [-0.5, 0.5, 1], w: 0.7 }, { d: [2], w: 0.6 }],
    endHold: [2], breath: 0.5, pickup: 0.4, center: 4, span: 0.7, leap: 0.3, repeat: 0.12,
    contours: ['wave', 'fall', 'hover'], starts: [4, 7, 0], targets: [0, 4, 7], hookCell: 2, hookForms: ['repeat', 'aaba'],
  },
  heroic: {
    id: 'heroic', name: 'Heroic theme', feel: 'Broad long notes and big upward leaps, like a movie hero theme.',
    cells: [{ d: [2], w: 1 }, { d: [1.5, 0.5], w: 1 }, { d: [1, 1], w: 0.8 }, { d: [3, 1], w: 0.5 }, { d: [0.75, 0.25, 1], w: 0.7 }],
    endHold: [2, 3, 4], breath: 0.4, pickup: 0.15, center: 8, span: 1.2, leap: 0.75, repeat: 0.05,
    contours: ['rise', 'arch'], starts: [0, 7], targets: [12, 7], hookCell: 4, hookForms: ['sequence', 'repeat'],
  },
  massBgm: {
    id: 'massBgm', name: 'Mass BGM', feel: 'Short stabs that build into a big held note, with jumps that hit hard on the drop.',
    cells: [{ d: [0.5, 0.5, 1], w: 1 }, { d: [0.25, 0.25, 0.5], w: 0.9 }, { d: [2], w: 0.7 }, { d: [-0.5, 0.5, 1], w: 0.7 }, { d: [0.5, -0.5, 1], w: 0.6 }],
    endHold: [2, 3], breath: 0.4, pickup: 0.2, center: 7, span: 1, leap: 0.55, repeat: 0.2,
    contours: ['rise', 'arch', 'hover'], starts: [0, 7, 12], targets: [12, 7], hookCell: 2, hookForms: ['sequence', 'repeat', 'aaba'],
  },
  folk: {
    id: 'folk', name: 'Folk lilt', feel: 'Lilting dotted rhythms and call-and-answer lines, village-song style.',
    cells: [{ d: [0.75, 0.25], w: 1 }, { d: [1, 0.5, 0.5], w: 0.9 }, { d: [0.5, 0.5, 1], w: 0.9 }, { d: [1.5, 0.5], w: 0.6 }, { d: [0.5, 0.25, 0.25], w: 0.6 }],
    endHold: [1.5, 2], breath: 0.6, pickup: 0.25, center: 6, span: 0.75, leap: 0.2, repeat: 0.15,
    contours: ['arch', 'hover', 'fall'], starts: [0, 4, 7], targets: [0, 7], hookCell: 2, hookForms: ['callAnswer', 'repeat'],
  },
  airy: {
    id: 'airy', name: 'Airy 2020s melody', feel: 'Soft late entries floating high, with long notes that hang in the air.',
    cells: [{ d: [-0.5, 0.5, 1], w: 1 }, { d: [1.5, 0.5], w: 0.9 }, { d: [0.5, 0.5, 1], w: 0.8 }, { d: [2], w: 0.8 }, { d: [T, T, T], w: 0.3 }],
    endHold: [2, 3], breath: 0.7, pickup: 0.55, center: 7, span: 0.9, leap: 0.4, repeat: 0.07,
    contours: ['arch', 'wave', 'valley'], starts: [7, 4, 12], targets: [7, 4, 0], hookCell: 2, hookForms: ['callAnswer', 'aaba', 'repeat'],
  },
  calm: {
    id: 'calm', name: 'Calm', feel: 'Very slow, long notes moving by step. No hurry.',
    cells: [{ d: [2], w: 1 }, { d: [3], w: 0.8 }, { d: [4], w: 0.5 }, { d: [1, 1], w: 0.6 }],
    endHold: [3, 4], breath: 0.6, pickup: 0.2, center: 3, span: 0.7, leap: 0.2, repeat: 0.05,
    contours: ['hover', 'arch', 'valley'], starts: [0, 7], targets: [0], hookCell: 4, hookForms: ['repeat'],
  },
  stadium: {
    id: 'stadium', name: 'Stadium chant', feel: 'Big, simple, shouted lines with gaps between them, so a crowd can chant them back.',
    cells: [{ d: [1, 1], w: 1 }, { d: [0.5, 0.5, 1], w: 1 }, { d: [-1, 1], w: 0.7 }, { d: [2], w: 0.6 }, { d: [0.5, 0.5, -1], w: 0.6 }],
    endHold: [2], breath: 0.8, pickup: 0.2, center: 7, span: 0.7, leap: 0.35, repeat: 0.3,
    contours: ['hover', 'arch', 'rise'], starts: [7, 12, 0], targets: [7, 12], hookCell: 2, hookForms: ['callAnswer', 'repeat'],
  },
  minimal: {
    id: 'minimal', name: 'Minimal', feel: 'A small motif, a few notes, then space. The silence is part of the hook.',
    cells: [{ d: [1, -1], w: 1 }, { d: [0.5, 0.5, 1], w: 0.9 }, { d: [2], w: 0.7 }, { d: [-0.5, 0.5, 1], w: 0.8 }, { d: [1.5, 0.5], w: 0.6 }],
    endHold: [2, 3], breath: 0.7, pickup: 0.5, center: 5, span: 0.6, leap: 0.3, repeat: 0.15,
    contours: ['hover', 'wave', 'fall'], starts: [4, 7, 0], targets: [0, 4, 7], hookCell: 2, hookForms: ['repeat', 'aaba'],
  },
  bounce: {
    id: 'bounce', name: 'Bounce', feel: 'Swung 3-3-2 rhythms that make you nod, with short notes that land just off the beat.',
    cells: [{ d: [0.75, 0.75, 0.5], w: 1.2 }, { d: [1.5, 1.5, 1], w: 0.6 }, { d: [0.5, 0.25, 0.25], w: 0.7 }, { d: [-0.25, 0.25, 0.5], w: 0.6 }, { d: [0.5, 0.5], w: 0.6 }],
    endHold: [1, 1.5], breath: 0.5, pickup: 0.35, center: 6, span: 0.65, leap: 0.25, repeat: 0.22,
    contours: ['wave', 'hover', 'arch'], starts: [4, 7, 0], targets: [7, 0], hookCell: 2, hookForms: ['repeat', 'sequence', 'callAnswer'],
  },
};

/** Default phrasing for each style. Styles that share a feel share a phrasing on purpose. */
export const STYLE_PHRASING: Record<StyleId, PhrasingId> = {
  classical: 'kriti', film80s: 'lyrical', synth90s: 'synthPop', kuthu: 'dance', romantic: 'sway', devotional: 'chant',
  lofi: 'lofiLoop', meditation: 'calm', modernPop: 'popHook', edm: 'riff', trap: 'trapFlow', indie: 'acoustic',
  cinematic: 'heroic', rnb: 'smooth', tKuthu: 'dance', tGaana: 'gaana', tMelody: 'airy', tMass: 'massBgm', tRap: 'boombap',
  tIndie: 'lofiLoop', tSoup: 'ballad', tFolk: 'folk', tRetro: 'lyrical', teMass: 'dance', teFolk: 'folk', teMelody: 'lyrical',
  c26Anthem: 'stadium', c26Melody: 'minimal', c26Bounce: 'bounce', c26Bgm: 'heroic', c26Sad: 'ballad', c26RapHook: 'trapFlow',
};

export function phrasingFor(style: StyleId, override?: PhrasingId): Phrasing {
  return PHRASINGS[override && override in PHRASINGS ? override : STYLE_PHRASING[style] ?? 'lyrical'];
}

/** Per-take variation: a seed shifts the register centre and width a little, so takes do not all sit in one range. */
export function jitterPhrasing(ph: Phrasing, rng: Rng): Phrasing {
  return { ...ph, center: ph.center + rng.int(-2, 2), span: ph.span * rng.range(0.85, 1.15) };
}

const cellSum = (d: number[]) => d.reduce((a, b) => a + Math.abs(b), 0);
const cellSpeed = (d: number[]) => d.filter((x) => x > 0).length / Math.max(0.25, cellSum(d));

/**
 * Rhythm for one melodic line in a phrasing's vocabulary. Density shifts the weights toward faster
 * or slower cells; the line may start late (pickup), ends on a held note and may end with a breath.
 */
export function phraseRhythm(lengthBeats: number, density: number, rng: Rng, ph: Phrasing, opts: { endHold?: number; breath?: boolean } = {}): RhythmItem[] {
  const endHold = Math.min(opts.endHold ?? rng.pick(ph.endHold), Math.max(0.25, lengthBeats / 2));
  const breath = opts.breath ?? rng.chance(ph.breath);
  const restLen = breath ? (lengthBeats - endHold >= 3 ? rng.pick([0.5, 1]) : lengthBeats - endHold >= 1.5 ? 0.5 : 0) : 0;
  const pickup = opts.breath === false ? 0 : lengthBeats - endHold - restLen >= 3 && rng.chance(ph.pickup) ? 0.5 : 0;
  const body = Math.max(0, lengthBeats - endHold - restLen - pickup);
  const items: RhythmItem[] = [];
  if (pickup) items.push({ d: pickup, rest: true });
  const tilt = (density - 0.5) * 2; // -1 .. 1
  let used = 0;
  let notes = 0;
  while (used < body - 1e-6) {
    const remain = body - used;
    const fit = ph.cells.filter((c) => cellSum(c.d) <= remain + 1e-6);
    let cell: number[];
    if (!fit.length) cell = [remain >= 0.5 ? Math.floor(remain * 4) / 4 : remain];
    else cell = rng.weighted(fit.map((c) => [c.d, c.w * Math.exp(tilt * (cellSpeed(c.d) - 1.5) * 0.8)] as [number[], number]));
    for (const d of cell) {
      // a rest at the very start of a line would double the pickup; play it as a note instead
      if (d < 0 && notes > 0) items.push({ d: -d, rest: true });
      else { items.push({ d: Math.abs(d) }); notes++; }
    }
    used += cellSum(cell);
  }
  items.push({ d: endHold });
  if (restLen > 0) items.push({ d: restLen, rest: true });
  return items;
}

// Tonal anchors a line can start or land on: Pa and Sa in each octave.
const LADDER = [-12, -5, 0, 7, 12, 19, 24];

/**
 * Map version-1 contour targets into this phrasing's register and width. High phrasings (centre 7 and
 * up) move each start and landing note up to the next Sa or Pa, low ones (centre 4 and below) move it
 * down to the previous one, so the whole tune sits higher or lower, not only its peaks.
 */
export function shapeOpts(o: LineOpts, ph: Phrasing, lo: number, hi: number): LineOpts & { repeat: number; maxRepeat: number } {
  const map = (x: number | undefined) => (x === undefined ? undefined : Math.max(lo + 1, Math.min(hi, Math.round(ph.center + (x - 5) * ph.span))));
  const lift = ph.center >= 7 ? 1 : ph.center <= 4 ? -1 : 0;
  const anchor = (x: number) => {
    if (!lift) return x;
    const y = lift > 0 ? LADDER.find((v) => v > x) : [...LADDER].reverse().find((v) => v < x);
    return y !== undefined && y >= lo && y <= hi ? y : x;
  };
  return { ...o, start: anchor(o.start), target: anchor(o.target), peak: map(o.peak), low: map(o.low), leap: ph.leap, repeat: ph.repeat, maxRepeat: ph.repeat >= 0.2 ? 3 : 1 };
}
