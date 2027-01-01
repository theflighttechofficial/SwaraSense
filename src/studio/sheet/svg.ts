// The pages of a score as pictures for the screen (Phase 17, FEATURES.md F17.3), from the same operations as the PDF.
// Pure: the text of an SVG element for each page.
import { cssFont } from './fonts';
import { SYMBOLS, type SymbolId } from './glyphs';
import { r2, type Op, type Sheet } from './page';

const escaped = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const ink = (g = 0): string => { const v = Math.round(g * 255); return `rgb(${v},${v},${v})`; };

/** One page. `id` keeps the signs of several pictures in one document apart. */
export function svgOf(sheet: Pick<Sheet, 'w' | 'h'>, ops: readonly Op[], id: string): string {
  const signs = new Set<SymbolId>(), lines = new Map<string, string>(), rest: string[] = [];
  for (const op of ops) {
    if (op.k === 'line') { const key = `stroke="${ink(op.g)}" stroke-width="${r2(op.w)}"`; lines.set(key, `${lines.get(key) ?? ''}M${r2(op.x1)} ${r2(op.y1)}L${r2(op.x2)} ${r2(op.y2)}`); }
    else if (op.k === 'fill') rest.push(`<path d="${op.d}" fill="${ink(op.g)}"/>`);
    else if (op.k === 'stroke') rest.push(`<path d="${op.d}" fill="none" stroke="${ink(op.g)}" stroke-width="${r2(op.w)}"/>`);
    else if (op.k === 'sym') { signs.add(op.id); rest.push(`<use href="#${id}-${op.id}" transform="matrix(${r2(op.s)} 0 0 ${r2(op.s)} ${r2(op.x)} ${r2(op.y)})" fill="${ink(op.g)}"/>`); }
    else {
      const f = cssFont(op.s, op.face), width = op.k === 'text' && op.s.length > 1 ? ` textLength="${r2(op.w)}" lengthAdjust="spacingAndGlyphs"` : '';
      rest.push(`<text x="${r2(op.x)}" y="${r2(op.y)}" font-size="${r2(op.size)}" font-family="${escaped(f.family)}"${f.weight === 400 ? '' : ` font-weight="${f.weight}"`}${f.italic ? ' font-style="italic"' : ''} fill="${ink(op.k === 'text' ? op.g : 0)}"${width}${op.role ? ` data-role="${op.role}"` : ''} xml:space="preserve">${escaped(op.s)}</text>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r2(sheet.w)} ${r2(sheet.h)}"><defs>${[...signs].map((s) => `<path id="${id}-${s}" d="${SYMBOLS[s].d}"/>`).join('')}</defs>${[...lines].map(([style, d]) => `<path d="${d}" ${style}/>`).join('')}${rest.join('')}</svg>`;
}
