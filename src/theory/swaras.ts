// Swara (note) primitives, scripts and pitch naming used across SwaraSense.

export type Script = 'latin' | 'latinLong' | 'tamil' | 'telugu' | 'kannada' | 'malayalam' | 'devanagari';

export const SCRIPTS: { id: Script; label: string; sample: string }[] = [
  { id: 'latin', label: 'English (S R G)', sample: 'S R G M P D N' },
  { id: 'latinLong', label: 'English (Sa Ri Ga)', sample: 'Sa Ri Ga Ma Pa Da Ni' },
  { id: 'tamil', label: 'தமிழ்', sample: 'ஸ ரி க ம ப த நி' },
  { id: 'telugu', label: 'తెలుగు', sample: 'స రి గ మ ప ద ని' },
  { id: 'kannada', label: 'ಕನ್ನಡ', sample: 'ಸ ರಿ ಗ ಮ ಪ ದ ನಿ' },
  { id: 'malayalam', label: 'മലയാളം', sample: 'സ രി ഗ മ പ ധ നി' },
  { id: 'devanagari', label: 'हिन्दी', sample: 'सा रे ग म प ध नि' },
];

/** Semitone above Sa for every Carnatic swarasthana token. */
export const SWARA_SEMITONE: Record<string, number> = {
  S: 0, R1: 1, R2: 2, R3: 3, G1: 2, G2: 3, G3: 4, M1: 5, M2: 6, P: 7,
  D1: 8, D2: 9, D3: 10, N1: 9, N2: 10, N3: 11,
};

/** Label used for a semitone when no raga context says otherwise. */
export const DEFAULT_LABELS = ['S', 'R1', 'R2', 'G2', 'G3', 'M1', 'M2', 'P', 'D1', 'D2', 'N2', 'N3'];

/** Default variant picked when a bare letter is typed for a note outside the raga. */
export const DEFAULT_VARIANT: Record<string, string> = { S: 'S', R: 'R2', G: 'G3', M: 'M1', P: 'P', D: 'D2', N: 'N3' };

export const SWARA_FULL_NAMES: Record<string, string> = {
  S: 'Shadjam', R1: 'Shuddha Rishabham', R2: 'Chatushruti Rishabham', R3: 'Shatshruti Rishabham',
  G1: 'Shuddha Gandharam', G2: 'Sadharana Gandharam', G3: 'Antara Gandharam',
  M1: 'Shuddha Madhyamam', M2: 'Prati Madhyamam', P: 'Panchamam',
  D1: 'Shuddha Dhaivatam', D2: 'Chatushruti Dhaivatam', D3: 'Shatshruti Dhaivatam',
  N1: 'Shuddha Nishadam', N2: 'Kaisiki Nishadam', N3: 'Kakali Nishadam',
};

const LETTERS: Record<Script, Record<string, string>> = {
  latin: { S: 'S', R: 'R', G: 'G', M: 'M', P: 'P', D: 'D', N: 'N' },
  latinLong: { S: 'Sa', R: 'Ri', G: 'Ga', M: 'Ma', P: 'Pa', D: 'Da', N: 'Ni' },
  tamil: { S: 'ஸ', R: 'ரி', G: 'க', M: 'ம', P: 'ப', D: 'த', N: 'நி' },
  telugu: { S: 'స', R: 'రి', G: 'గ', M: 'మ', P: 'ప', D: 'ద', N: 'ని' },
  kannada: { S: 'ಸ', R: 'ರಿ', G: 'ಗ', M: 'ಮ', P: 'ಪ', D: 'ದ', N: 'ನಿ' },
  malayalam: { S: 'സ', R: 'രി', G: 'ഗ', M: 'മ', P: 'പ', D: 'ധ', N: 'നി' },
  devanagari: { S: 'सा', R: 'रे', G: 'ग', M: 'म', P: 'प', D: 'ध', N: 'नि' },
};
const SUBSCRIPT = ['₀', '₁', '₂', '₃'];

/** Render a swara token such as "R2" in the chosen script. */
export function swaraText(token: string, script: Script, showVariant = true): string {
  const letter = token[0];
  const variant = token.length > 1 ? token[1] : '';
  const base = LETTERS[script][letter] ?? letter;
  if (!showVariant || !variant) return base;
  return base + SUBSCRIPT[Number(variant)];
}

/** Octave marker for a pitch (semitones from madhya Sa). */
export function octaveOf(pitch: number): number {
  return Math.floor(pitch / 12);
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const KATTAI = ['1', '1½', '2', '2½', '3', '4', '4½', '5', '5½', '6', '6½', '7'];
const KATTAI_WB = ['White 1', 'Black 1', 'White 2', 'Black 2', 'White 3', 'White 4', 'Black 3', 'White 5', 'Black 4', 'White 6', 'Black 5', 'White 7'];

export function kattai(pc: number): string {
  return KATTAI[((pc % 12) + 12) % 12];
}
export function kattaiWB(pc: number): string {
  return KATTAI_WB[((pc % 12) + 12) % 12];
}
export function noteName(pc: number): string {
  return NOTE_NAMES[((pc % 12) + 12) % 12];
}

export function midiToHz(midi: number, a4 = 440): number {
  return a4 * Math.pow(2, (midi - 69) / 12);
}
export function hzToMidi(hz: number, a4 = 440): number {
  return 69 + 12 * Math.log2(hz / a4);
}

/** Parse a raga definition token such as "S'", "R2", ".N3" into semitones from madhya Sa. */
export function parseDefToken(tok: string): { semis: number; base: string } {
  let t = tok.trim();
  let oct = 0;
  while (t.startsWith('.')) { oct -= 1; t = t.slice(1); }
  while (t.endsWith("'")) { oct += 1; t = t.slice(0, -1); }
  const base = t.toUpperCase();
  const s = SWARA_SEMITONE[base];
  if (s === undefined) throw new Error(`Unknown swara token "${tok}"`);
  return { semis: s + 12 * oct, base };
}

export function clampPc(n: number): number {
  return ((n % 12) + 12) % 12;
}
