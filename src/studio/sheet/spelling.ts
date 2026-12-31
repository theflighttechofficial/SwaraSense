// How the notes of a raga are spelled on a staff (Phase 17, FEATURES.md F17.3). Every swara letter keeps its own staff
// letter, counted from the tonic: R is always a second above Sa, G a third, M a fourth and so on, so a raga looks the
// same shape in every key. Sa takes the name, the raga the key signature, that need the fewest signs. Pure.
import { labelFor, type Raga } from '../../theory/ragas';

/** A place on the staff: C4 is 28, each step up one more. `alter` is in semitones: 1 a sharp, -0.5 a quarter tone flat. */
export interface Spelled { step: number; alter: number }

export interface Spelling {
  /** key signature: sharps above 0, flats below */
  fifths: number;
  /** the note names of Sa: 0 C to 6 B, and its sign */
  tonic: { letter: number; alter: number };
  /** what the key signature does to each letter, C to B */
  key: number[];
  /** place and sign of a sounding key (.49 above or below a whole key is a quarter tone) */
  spell: (key: number) => Spelled;
  /** letter and sign of a pitch class above Sa */
  name: (pc: number) => { letter: number; alter: number };
}

export const LETTERS = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const SWARAS = 'SRGMPDN';
/** Order in which sharps enter a key signature; flats come in the opposite order. */
const SHARPS = [3, 0, 4, 1, 5, 2, 6];

const mod = (x: number, n: number): number => ((x % n) + n) % n;

/** What a key signature of `fifths` does to each letter. */
export function keyAlters(fifths: number): number[] {
  const on = new Set(fifths > 0 ? SHARPS.slice(0, fifths) : SHARPS.slice(7 + fifths));
  return NATURAL.map((_, letter) => (on.has(letter) ? Math.sign(fifths) : 0));
}

/** The letters a key signature marks, in the order they are printed. */
export const keyLetters = (fifths: number): number[] => (fifths > 0 ? SHARPS.slice(0, fifths) : SHARPS.slice(7 + fifths).reverse());

const nameIn = (tonic: Spelling['tonic'], raga: Raga | null, sa: number, pc: number): { letter: number; alter: number } => {
  const letter = mod(tonic.letter + Math.max(0, SWARAS.indexOf(labelFor(raga, pc)[0])), 7);
  return { letter, alter: mod(sa + pc - NATURAL[letter] + 6, 12) - 6 };
};

export function spellingFor(sa: number, raga: Raga | null): Spelling {
  const notes = raga?.notes ?? [0, 2, 4, 5, 7, 9, 11];
  let best: { tonic: Spelling['tonic']; fifths: number; cost: number } | null = null;
  NATURAL.forEach((natural, letter) => {
    const alter = mod(sa - natural + 6, 12) - 6;
    if (Math.abs(alter) > 1) return;
    const tonic = { letter, alter }, names = notes.map((n) => nameIn(tonic, raga, sa, n));
    const doubles = names.filter((n) => Math.abs(n.alter) > 1).length;
    // Sa on E sharp, B sharp, C flat or F flat only where that leaves no double sign
    if (alter && doubles && [0, 4, 5, 11].includes(mod(sa, 12))) return;
    const odd = alter && [0, 4, 5, 11].includes(mod(sa, 12)) ? 0.5 : 0;
    for (let f = -7; f <= 7; f++) {
      const key = keyAlters(f), signs = names.filter((n) => n.alter !== key[n.letter]).length;
      const cost = (doubles + odd) * 1e4 + signs * 100 + Math.abs(f) + (f < 0 ? 0.1 : 0);
      if (!best || cost < best.cost) best = { tonic, fifths: f, cost };
    }
  });
  const { tonic, fifths } = best!;
  const names = Array.from({ length: 12 }, (_, n) => nameIn(tonic, raga, sa, n)), name = (pc: number): { letter: number; alter: number } => names[mod(pc, 12)];
  return {
    fifths, tonic, key: keyAlters(fifths), name,
    spell: (k) => {
      const whole = Math.round(k), { letter, alter } = name(whole - sa);
      return { step: Math.round((whole - alter - NATURAL[letter]) / 12 - 1) * 7 + letter, alter: alter + Math.round((k - whole) * 2) / 2 };
    },
  };
}

export type ClefId = 'treble' | 'treble8vb' | 'treble8va' | 'bass' | 'bass8vb';
/** The step on the middle line, where the first sharp and the first flat of a key signature stand (as steps above the middle line), and what the 8 says. */
export const CLEFS: Record<ClefId, { middle: number; eight: -1 | 0 | 1; sign: 'gclef' | 'fclef' }> = {
  treble: { middle: 34, eight: 0, sign: 'gclef' },
  treble8vb: { middle: 27, eight: -1, sign: 'gclef' },
  treble8va: { middle: 41, eight: 1, sign: 'gclef' },
  bass: { middle: 22, eight: 0, sign: 'fclef' },
  bass8vb: { middle: 15, eight: -1, sign: 'fclef' },
};

/** Lines above or below the staff that a note at `step` needs. */
export const ledgers = (step: number, middle: number): number => Math.max(0, Math.floor((Math.abs(step - middle) - 4) / 2));

/** The clef that needs the fewest ledger lines; one with an 8 has to save some to be worth it. */
export function clefFor(steps: readonly number[]): ClefId {
  let best: ClefId = 'treble', least = Infinity;
  for (const [id, c] of Object.entries(CLEFS) as [ClefId, (typeof CLEFS)[ClefId]][]) {
    const lines = steps.reduce((a, s) => a + ledgers(s, c.middle), 0) / Math.max(1, steps.length) + (c.eight ? 0.3 : 0);
    if (lines < least - 1e-9) { least = lines; best = id; }
  }
  return best;
}
