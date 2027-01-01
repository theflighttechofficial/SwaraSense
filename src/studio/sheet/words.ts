// Words that the standard fonts of a PDF do not have (Phase 17, FEATURES.md F17.3): Indian scripts, letters such as ā or
// ṭ. The browser measures and draws them on a canvas, and the PDF places them as images.
import { cssFont, type Face } from './fonts';
import type { Lettering, WordBox } from './page';

const SIZE = 200;
const fontOf = (s: string, face: Face, px: number): string => { const f = cssFont(s, face); return `${f.italic ? 'italic ' : ''}${f.weight} ${px}px ${f.family}`; };

let pen: CanvasRenderingContext2D | null = null;
const boxes = new Map<string, WordBox & { left: number; right: number }>();

function boxOfWord(s: string, face: Face): WordBox & { left: number; right: number } {
  const key = `${face} ${s}`, known = boxes.get(key);
  if (known) return known;
  pen ??= document.createElement('canvas').getContext('2d')!;
  pen.font = fontOf(s, face, SIZE);
  const m = pen.measureText(s), box = { w: m.width / SIZE, up: m.actualBoundingBoxAscent / SIZE, down: Math.max(0, m.actualBoundingBoxDescent / SIZE), left: m.actualBoundingBoxLeft / SIZE, right: m.actualBoundingBoxRight / SIZE };
  boxes.set(key, box);
  return box;
}

/** The browser's letters for a score. */
export const canvasLettering: Lettering = {
  measure: (s, face) => boxOfWord(s, face),
  draw: (s, face, px) => {
    const m = boxOfWord(s, face), x = Math.ceil(Math.max(0, m.left) * px) + 1, y = Math.ceil(m.up * px) + 1;
    const w = x + Math.ceil(Math.max(m.w, m.right) * px) + 1, h = y + Math.ceil(m.down * px) + 1;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.font = fontOf(s, face, px);
    g.fillText(s, x, y);
    const rgba = g.getImageData(0, 0, w, h).data, alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
    return { w, h, x, y, alpha };
  },
};

/** Loads the app's own fonts that these texts need, so that they are measured with them. */
export async function loadLetters(texts: readonly string[]): Promise<void> {
  const all = texts.join(' ').replace(/[ -~]/g, '');
  if (!all) return;
  const before = [...document.fonts].filter((f) => f.status === 'loaded').length;
  await Promise.all((['serif', 'serifB', 'sansB'] as const).map((face) => document.fonts.load(fontOf(all, face, 20), all).catch(() => [])));
  if ([...document.fonts].filter((f) => f.status === 'loaded').length !== before) boxes.clear();
}
