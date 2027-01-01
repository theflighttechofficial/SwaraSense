// The type a score is set in (Phase 17, FEATURES.md F17.3). Every PDF reader has the standard fonts Helvetica and Times,
// so text in Latin letters needs no font in the file and can be searched and copied. This file has what their use
// takes: the widths of their characters (Adobe's published metrics) and the WinAnsi code of each one. A word with any
// other letter is drawn by the browser (words.ts) and placed as an image.

export type Face = 'serif' | 'serifB' | 'serifI' | 'sans' | 'sansB';
export const FACES: Record<Face, string> = { serif: 'Times-Roman', serifB: 'Times-Bold', serifI: 'Times-Italic', sans: 'Helvetica', sansB: 'Helvetica-Bold' };

/**
 * The browser's font for a text: one with the widths of the PDF's for Latin letters, and for an Indian script the app's
 * Tamil font or the one the system has.
 */
export function cssFont(s: string, face: Face): { family: string; weight: number; italic: boolean } {
  const indian = /[\u0900-\u0DFF]/.test(s), bold = face.endsWith('B');
  const family = indian ? "'Hind Madurai', 'Nirmala UI', sans-serif" : face.startsWith('serif') ? "'Times New Roman', 'Liberation Serif', Times, serif" : "Arial, 'Liberation Sans', Helvetica, sans-serif";
  return { family, weight: bold ? (indian ? 600 : 700) : 400, italic: !indian && face === 'serifI' };
}

/** Widths of the characters 32 to 126, in thousandths of the size. */
const ASCII: Record<Face, number[]> = Object.fromEntries(Object.entries({
  serif: '250 333 408 500 500 833 778 180 333 333 500 564 250 333 250 278 500 500 500 500 500 500 500 500 500 500 278 278 564 564 564 444 921 722 667 667 722 611 556 722 722 333 389 722 611 889 722 722 556 722 667 556 611 722 722 944 722 722 611 333 278 333 469 500 333 444 500 444 500 444 333 500 500 278 278 500 278 778 500 500 500 500 333 389 278 500 500 722 500 500 444 480 200 480 541',
  serifB: '250 333 555 500 500 1000 833 278 333 333 500 570 250 333 250 278 500 500 500 500 500 500 500 500 500 500 333 333 570 570 570 500 930 722 667 722 722 667 611 778 778 389 500 778 667 944 722 778 611 778 722 556 667 722 722 1000 722 722 667 333 278 333 581 500 333 500 556 444 556 444 333 500 556 278 333 556 278 833 556 500 556 556 444 389 333 556 500 722 500 500 444 394 220 394 520',
  serifI: '250 333 420 500 500 833 778 214 333 333 500 675 250 333 250 278 500 500 500 500 500 500 500 500 500 500 333 333 675 675 675 500 920 611 611 667 722 611 611 722 722 333 444 667 556 833 667 722 611 722 611 500 556 722 611 833 611 556 556 389 278 389 422 500 333 500 500 444 500 444 278 500 500 278 278 444 278 722 500 500 500 500 389 389 278 500 444 667 444 444 389 400 275 400 541',
  sans: '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584',
  sansB: '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584',
}).map(([k, v]) => [k, v.split(' ').map(Number)])) as Record<Face, number[]>;

/** The characters above 126 that are not a letter with an accent (those are as wide as the letter), in the order of FACES. */
const OTHER: Record<string, number[]> = Object.fromEntries((
  '€ 500 500 500 556 556|‚ 333 333 333 222 278|ƒ 500 500 500 556 556|„ 444 500 556 333 500|… 1000 1000 889 1000 1000|† 500 500 500 556 556|‡ 500 500 500 556 556|ˆ 333 333 333 333 333|‰ 1000 1000 1000 1000 1000|'
  + '‹ 333 333 333 333 333|Œ 889 1000 944 1000 1000|‘ 333 333 333 222 278|’ 333 333 333 222 278|“ 444 500 556 333 500|” 444 500 556 333 500|• 350 350 350 350 350|– 500 500 500 556 556|— 1000 1000 889 1000 1000|'
  + '˜ 333 333 333 333 333|™ 980 1000 980 1000 1000|› 333 333 333 333 333|œ 722 722 667 944 944|¡ 333 333 389 333 333|¢ 500 500 500 556 556|£ 500 500 500 556 556|¤ 500 500 500 556 556|¥ 500 500 500 556 556|'
  + '¦ 200 220 275 260 280|§ 500 500 500 556 556|¨ 333 333 333 333 333|© 760 747 760 737 737|ª 276 300 276 370 370|« 500 500 500 556 556|¬ 564 570 675 584 584|® 760 747 760 737 737|¯ 333 333 333 333 333|'
  + '° 400 400 400 400 400|± 564 570 675 584 584|² 300 300 300 333 333|³ 300 300 300 333 333|´ 333 333 333 333 333|µ 500 556 500 556 611|¶ 453 540 523 537 556|· 250 250 250 278 278|¸ 333 333 333 333 333|'
  + '¹ 300 300 300 333 333|º 310 330 310 365 365|» 500 500 500 556 556|¼ 750 750 750 834 834|½ 750 750 750 834 834|¾ 750 750 750 834 834|¿ 444 500 500 611 611|Æ 889 1000 889 1000 1000|Ð 722 722 722 722 722|'
  + '× 564 570 675 584 584|Ø 722 778 722 778 778|Þ 556 611 611 667 667|ß 500 556 500 611 611|æ 667 722 667 889 889|ì 278 278 278 278 278|í 278 278 278 278 278|î 278 278 278 278 278|ï 278 278 278 278 278|'
  + 'ð 500 500 500 556 611|÷ 564 570 675 584 584|ø 500 500 500 611 611|þ 500 556 500 556 611'
).split('|').map((x) => { const [ch, ...w] = x.split(' '); return [ch, w.map(Number)]; }));

/** WinAnsi puts these characters where Latin-1 has control codes. */
const HIGH = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ';

/** The WinAnsi code of a character, or 0 when the standard fonts do not have it. */
export function winAnsi(ch: string): number {
  const c = ch.charCodeAt(0);
  if ((c >= 32 && c < 127) || (c >= 161 && c < 256 && c !== 173)) return c;
  if (c === 160) return 32;
  const k = HIGH.indexOf(ch);
  return c && k >= 0 ? 128 + k : 0;
}

/** Can the standard fonts set this text? */
export const isLatin = (s: string): boolean => [...s].every((ch) => winAnsi(ch) > 0);

const ORDER = Object.keys(FACES) as Face[];

/** Width of a text in Latin letters at size 1. */
export function latinWidth(s: string, face: Face): number {
  let w = 0;
  for (const ch of s) {
    const c = ch === '\u00a0' ? 32 : ch.charCodeAt(0);
    w += c < 127 ? ASCII[face][c - 32] ?? 0 : OTHER[ch]?.[ORDER.indexOf(face)] ?? ASCII[face][ch.normalize('NFD').charCodeAt(0) - 32] ?? 500;
  }
  return w / 1000;
}

/** What a PDF says about a font besides its name: the widths of all its characters, its box and its weight (from Adobe's published metrics). */
export const DESCRIPTOR: Record<Face, string> = {
  serif: '/Flags 34/FontBBox[-168 -218 1000 898]/ItalicAngle 0/Ascent 683/Descent -217/CapHeight 662/StemV 84',
  serifB: '/Flags 262178/FontBBox[-168 -218 1000 935]/ItalicAngle 0/Ascent 683/Descent -217/CapHeight 676/StemV 139',
  serifI: '/Flags 98/FontBBox[-169 -217 1010 883]/ItalicAngle -15.5/Ascent 683/Descent -217/CapHeight 653/StemV 76',
  sans: '/Flags 32/FontBBox[-166 -225 1000 931]/ItalicAngle 0/Ascent 718/Descent -207/CapHeight 718/StemV 88',
  sansB: '/Flags 262176/FontBBox[-170 -228 1003 962]/ItalicAngle 0/Ascent 718/Descent -207/CapHeight 718/StemV 140',
};
/** Widths of the WinAnsi codes 32 to 255. */
export const winAnsiWidths = (face: Face): number[] => Array.from({ length: 224 }, (_, i) => {
  const code = i + 32, ch = code < 128 || code > 159 ? String.fromCharCode(code) : HIGH[code - 128];
  return code === 127 || ch === '\0' ? 0 : Math.round(latinWidth(ch, face) * 1000);
});

/** How far capitals and small letters with a tail go above and below the baseline, at size 1. */
export const LATIN_UP = 0.72, LATIN_DOWN = 0.21;
