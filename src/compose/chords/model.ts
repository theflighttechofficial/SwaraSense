// Chord track model: chord shapes, the notes of a chord, and its names in Western symbols and in swaras
// (FEATURES.md F6.2). Roots and bass notes are semitones from Sa, so a chord track follows the song's Sa.
// Pure: no Web Audio, no DOM.
import type { ChordEvent } from '../context';
import type { Raga } from '../../theory/ragas';
import { DEFAULT_LABELS, swaraText, type Script } from '../../theory/swaras';

export type { ChordEvent } from '../context';

/** Triad (or dyad) shape. '5' is a power chord: root and fifth. */
export type Quality = 'maj' | 'min' | 'dim' | 'aug' | 'sus2' | 'sus4' | '5';
/** Added tones: minor 7th, major 7th, 6th (on a diminished triad this makes a diminished 7th) and 9th. */
export type Extension = '7' | 'maj7' | '6' | 'add9';

export const QUALITIES: readonly Quality[] = ['maj', 'min', 'dim', 'aug', 'sus2', 'sus4', '5'];
export const EXTENSIONS: readonly Extension[] = ['7', 'maj7', '6', 'add9'];

export const QUALITY_INTERVALS: Record<Quality, readonly number[]> = {
  maj: [0, 4, 7], min: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7], '5': [0, 7],
};
export const EXTENSION_INTERVAL: Record<Extension, number> = { '7': 10, maj7: 11, '6': 9, add9: 2 };

export const pc = (x: number): number => ((Math.round(x) % 12) + 12) % 12;

const isQuality = (q: string): q is Quality => (QUALITIES as readonly string[]).includes(q);
const isExtension = (e: string): e is Extension => (EXTENSIONS as readonly string[]).includes(e);

/** Intervals above the root, sorted and without repeats. Unknown qualities count as major, unknown extensions are ignored. */
export function chordIntervals(quality: string, extensions: readonly string[] = []): number[] {
  const base = isQuality(quality) ? QUALITY_INTERVALS[quality] : QUALITY_INTERVALS.maj;
  const set = new Set<number>(base);
  for (const e of extensions) if (isExtension(e)) set.add(EXTENSION_INTERVAL[e]);
  return [...set].sort((a, b) => a - b);
}

/** Pitch classes (relative to Sa) of the chord's own tones, root first, in rising interval order. */
export function chordTones(ch: Pick<ChordEvent, 'root' | 'quality' | 'extensions'>): number[] {
  return chordIntervals(ch.quality, ch.extensions).map((iv) => pc(ch.root + iv));
}

/** Every pitch class that sounds: the chord tones plus a bass note that is not one of them (a pedal). Sorted. */
export function soundingPcs(ch: Pick<ChordEvent, 'root' | 'quality' | 'extensions' | 'bass'>): number[] {
  const s = new Set(chordTones(ch));
  if (ch.bass !== undefined) s.add(pc(ch.bass));
  return [...s].sort((a, b) => a - b);
}

/** Bass pitch class: the slash bass when there is one, otherwise the root. */
export const bassPc = (ch: Pick<ChordEvent, 'root' | 'bass'>): number => pc(ch.bass ?? ch.root);

/** Two chords sound the same: the same pitch classes over the same bass. */
export function sameSound(a: ChordEvent, b: ChordEvent): boolean {
  return bassPc(a) === bassPc(b) && soundingPcs(a).join() === soundingPcs(b).join();
}

/** Same chord by spelling: root, quality, extensions and bass. */
export function sameChord(a: Pick<ChordEvent, 'root' | 'quality' | 'extensions' | 'bass'>, b: Pick<ChordEvent, 'root' | 'quality' | 'extensions' | 'bass'>): boolean {
  return pc(a.root) === pc(b.root) && a.quality === b.quality && [...a.extensions].sort().join() === [...b.extensions].sort().join() && bassPc(a) === bassPc(b);
}

/** Tones of the chord (bass included) that are not in the raga: anya swaras. */
export function anyaTones(ch: Pick<ChordEvent, 'root' | 'quality' | 'extensions' | 'bass'>, ragaNotes: readonly number[]): number[] {
  return soundingPcs(ch).filter((x) => !ragaNotes.includes(x));
}

// ---------------------------------------------------------------------------------------------------------------
// Names

/** Note names with the spellings most chord charts use (sharps for C#, F#; flats for Eb, Ab, Bb). */
export const CHORD_NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Chord symbol suffix for a quality and its extensions, e.g. min + 7 -> "m7", dim + 7 -> "m7b5". */
export function chordSuffix(quality: string, extensions: readonly string[] = []): string {
  const q = isQuality(quality) ? quality : 'maj';
  const e = new Set(extensions.filter(isExtension));
  const has = (x: Extension) => e.has(x);
  const nine = has('add9');
  const seventh = has('7') ? '7' : has('maj7') ? 'maj7' : '';
  const sixth = has('6');
  let s: string;
  switch (q) {
    case 'maj':
      if (seventh === '7') s = nine ? '9' : '7';
      else if (seventh === 'maj7') s = nine ? 'maj9' : 'maj7';
      else if (sixth) s = nine ? '6/9' : '6';
      else s = nine ? 'add9' : '';
      if (seventh && sixth) s += '(13)';
      return s;
    case 'min':
      if (seventh === '7') s = nine ? 'm9' : 'm7';
      else if (seventh === 'maj7') s = nine ? 'm(maj9)' : 'm(maj7)';
      else if (sixth) s = nine ? 'm6/9' : 'm6';
      else s = nine ? 'm(add9)' : 'm';
      if (seventh && sixth) s += '(13)';
      return s;
    case 'dim':
      if (seventh === '7') s = 'm7b5';
      else if (sixth) s = 'dim7';
      else if (seventh === 'maj7') s = 'dim(maj7)';
      else s = 'dim';
      return nine ? `${s}(add9)` : s;
    case 'aug':
      s = seventh === '7' ? 'aug7' : seventh === 'maj7' ? 'maj7#5' : 'aug';
      return nine ? `${s}(add9)` : s;
    case 'sus2':
    case 'sus4': {
      const head = seventh === '7' ? `7${q}` : seventh === 'maj7' ? `maj7${q}` : sixth ? `6${q}` : q;
      return nine && q === 'sus4' ? `${head}(add9)` : head;
    }
    case '5':
      return seventh || sixth || nine ? `5(${[...e].join(',')})` : '5';
  }
}

/** Western chord symbol for a chord in a song whose Sa is MIDI note `sa`, e.g. "Am7", "F/C", "Dsus4". */
export function westernName(ch: Pick<ChordEvent, 'root' | 'quality' | 'extensions' | 'bass'>, sa: number): string {
  const name = (x: number) => CHORD_NOTE_NAMES[pc(sa + x)];
  const slash = ch.bass !== undefined && pc(ch.bass) !== pc(ch.root) ? `/${name(ch.bass)}` : '';
  return `${name(ch.root)}${chordSuffix(ch.quality, ch.extensions)}${slash}`;
}

/** Swara token for a pitch class: the raga's own name for it, or the default name (an anya swara). */
export function swaraToken(x: number, raga?: Pick<Raga, 'labels'>): string {
  return raga?.labels[pc(x)] ?? DEFAULT_LABELS[pc(x)];
}

/**
 * Swara name of a chord: its tones from the root upward, e.g. "Sa-Ga-Pa", then "/" and the bass when the bass is not
 * the root (an inversion or a pedal, e.g. "Ma-Da-Sa/Pa"). Tones outside the raga show their variant number and a
 * star, so an anya swara is visible.
 */
export function swaraName(ch: Pick<ChordEvent, 'root' | 'quality' | 'extensions' | 'bass'>, raga?: Pick<Raga, 'labels' | 'notes'>, script: Script = 'latinLong'): string {
  const text = (x: number) => {
    const out = !!raga && !raga.notes.includes(pc(x));
    const t = swaraText(swaraToken(x, raga), script, out);
    return out ? `${t}*` : t;
  };
  const tones = chordTones(ch).map(text).join('-');
  return ch.bass !== undefined && pc(ch.bass) !== pc(ch.root) ? `${tones}/${text(ch.bass)}` : tones;
}

const NUMERALS = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];

/** Roman-numeral function relative to Sa: upper case for major-type chords, lower case for minor and diminished. */
export function romanNumeral(ch: Pick<ChordEvent, 'root' | 'quality' | 'extensions'>): string {
  const n = NUMERALS[pc(ch.root)];
  const minor = ch.quality === 'min' || ch.quality === 'dim';
  const head = minor ? n.replace(/[IV]+/, (m) => m.toLowerCase()) : n;
  const tail = ch.quality === 'dim' ? '°' : ch.quality === 'aug' ? '+' : ch.quality === 'sus2' || ch.quality === 'sus4' ? ch.quality : ch.quality === '5' ? '5' : '';
  return head + tail;
}
