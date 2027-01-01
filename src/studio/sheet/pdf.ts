// The pages of a score as a PDF file (Phase 17, FEATURES.md F17.3): a small writer for just what page.ts can draw. Text
// in Latin letters uses the readers' own fonts, a sign that repeats is stored once as a form and placed, a word in another
// script is stored once as an image with soft edges. The same pages with the same date give the same bytes.
import { DESCRIPTOR, FACES, winAnsi, winAnsiWidths, type Face } from './fonts';
import { SYMBOLS, type SymbolId } from './glyphs';
import type { Lettering, Op, Sheet, WordImage } from './page';

export interface PdfInfo { title: string; /** when it was made; a test leaves it out */ date?: Date }

/** Dots per inch of the words that are images: sharp on paper and when a page is read at three times its size. */
const DPI = 480;

const num = (x: number): string => String(Math.round(x * 100) / 100 || 0);
const hex = (bytes: Iterable<number>): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const utf16 = (s: string): string => `<feff${[...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>`;
const quote = (s: string): string => `(${s.replace(/[\\()]/g, '\\$&')})`;
/** A text of the document information: plain when it is ASCII, UTF-16 otherwise. */
const infoText = (s: string): string => (/^[ -~]*$/.test(s) ? quote(s) : utf16(s));
/** A text for a standard font, as the bytes of its characters in WinAnsi. */
const fontText = (s: string): string => (/^[ -~]*$/.test(s) ? quote(s) : `<${hex([...s].map(winAnsi))}>`);
/** `M x y L x y C … Z` in the operators of a page. */
const pathOps = (d: string): string => d.replace(/([MLCZ])([^MLCZ]*)/g, (_, c: string, v: string) => `${v.trim()} ${{ M: 'm', L: 'l', C: 'c', Z: 'h' }[c]} `).trim();

const ascii = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  return new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
}

/** A stream object: its dictionary (without length and filter) and data, compressed where the system can. */
async function stream(dict: string, data: Uint8Array): Promise<(string | Uint8Array)[]> {
  const z = await deflate(data), body = z ?? data;
  return [`<<${dict}${z ? '/Filter/FlateDecode' : ''}/Length ${body.length}>>stream\n`, body, '\nendstream'];
}

export async function pdfOf(sheet: Sheet, info: PdfInfo, env: Lettering): Promise<Uint8Array> {
  const objects: ((string | Uint8Array)[] | Promise<(string | Uint8Array)[]>)[] = [];
  /** Adds an object (or keeps its place when it comes later) and gives its number. */
  const add = (body?: string | Promise<(string | Uint8Array)[]>): number => objects.push(typeof body === 'string' ? [body] : body ?? ['null']);

  const catalog = add(), pages = add(), resources = add();
  const fonts = new Map<Face, number>(), symbols = new Map<SymbolId, number>(), words = new Map<string, { id: number; img: WordImage; px: number }>();
  const all = sheet.pages.flat();
  for (const op of all) {
    if (op.k === 'text' && !fonts.has(op.face)) {
      // with its widths, because a reader may show the text in a font that only looks like it
      const about = add(`<</Type/FontDescriptor/FontName/${FACES[op.face]}${DESCRIPTOR[op.face]}>>`);
      fonts.set(op.face, add(`<</Type/Font/Subtype/Type1/BaseFont/${FACES[op.face]}/Encoding/WinAnsiEncoding/FirstChar 32/LastChar 255/Widths[${winAnsiWidths(op.face).join(' ')}]/FontDescriptor ${about} 0 R>>`));
    }
    if (op.k === 'sym' && !symbols.has(op.id)) {
      const { d, box } = SYMBOLS[op.id];
      symbols.set(op.id, add(stream(`/Type/XObject/Subtype/Form/BBox[${[box[0] - 0.05, box[1] - 0.05, box[2] + 0.05, box[3] + 0.05].map(num).join(' ')}]`, ascii(`${pathOps(d)} f`))));
    }
  }
  // each word once, as sharp as its largest place needs
  const largest = new Map<string, Extract<Op, { k: 'word' }>>();
  for (const op of all) if (op.k === 'word') { const key = `${op.face} ${op.s}`; if (op.size > (largest.get(key)?.size ?? 0)) largest.set(key, op); }
  for (const [key, op] of largest) {
    const px = Math.ceil(op.size * DPI / 72), img = env.draw(op.s, op.face, px), dict = `/Type/XObject/Subtype/Image/Width ${img.w}/Height ${img.h}/ColorSpace/DeviceGray`;
    const mask = add(stream(`${dict}/BitsPerComponent 8`, img.alpha));
    words.set(key, { id: add(stream(`${dict}/BitsPerComponent 1/SMask ${mask} 0 R`, new Uint8Array(Math.ceil(img.w / 8) * img.h))), img, px });
  }

  const kids = sheet.pages.map((ops) => {
    const content = add(stream('', ascii(contentOf(ops, sheet.h, words))));
    return add(`<</Type/Page/Parent ${pages} 0 R/MediaBox[0 0 ${num(sheet.w)} ${num(sheet.h)}]/Resources ${resources} 0 R/Contents ${content} 0 R>>`);
  });
  objects[catalog - 1] = [`<</Type/Catalog/Pages ${pages} 0 R/ViewerPreferences<</DisplayDocTitle true>>>>`];
  objects[pages - 1] = [`<</Type/Pages/Count ${kids.length}/Kids[${kids.map((k) => `${k} 0 R`).join(' ')}]>>`];
  const xobjects = [...[...symbols].map(([id, n]) => `/${symName(id)} ${n} 0 R`), ...[...words.values()].map((w) => `/W${w.id} ${w.id} 0 R`)].join('');
  objects[resources - 1] = [`<</Font<<${[...fonts].map(([f, n]) => `/${f} ${n} 0 R`).join('')}>>/XObject<<${xobjects}>>>>`];
  const when = info.date ? `/CreationDate(D:${info.date.toISOString().slice(0, 19).replace(/[-:T]/g, '')}Z)` : '';
  const infoId = add(`<</Title${infoText(info.title)}/Creator(SwaraSense)/Producer(SwaraSense)${when}>>`);

  const parts: Uint8Array[] = [], offsets: number[] = [];
  let size = 0;
  const write = (x: string | Uint8Array): void => { const b = typeof x === 'string' ? ascii(x) : x; parts.push(b); size += b.length; };
  write('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
  for (const [i, body] of (await Promise.all(objects)).entries()) {
    offsets.push(size);
    write(`${i + 1} 0 obj\n`);
    body.forEach(write);
    write('\nendobj\n');
  }
  const xref = size;
  write(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  write(`trailer\n<</Size ${offsets.length + 1}/Root ${catalog} 0 R/Info ${infoId} 0 R>>\nstartxref\n${xref}\n%%EOF\n`);
  const file = new Uint8Array(size);
  parts.reduce((at, b) => { file.set(b, at); return at + b.length; }, 0);
  return file;
}

const symName = (id: SymbolId): string => `S-${id}`;

/** The operators of one page. The first one turns the page over, so that y runs down as in page.ts. */
function contentOf(ops: Op[], height: number, words: Map<string, { id: number; img: WordImage; px: number }>): string {
  const out = [`1 0 0 -1 0 ${num(height)} cm`];
  let grey = 0, width = 1;
  const ink = (g = 0, w = 0): void => {
    if (g !== grey) { out.push(`${num(g)} g ${num(g)} G`); grey = g; }
    if (w && num(w) !== num(width)) { out.push(`${num(w)} w`); width = w; }
  };
  for (const op of ops) {
    if (op.k === 'line') { ink(op.g, op.w); out.push(`${num(op.x1)} ${num(op.y1)} m ${num(op.x2)} ${num(op.y2)} l S`); }
    else if (op.k === 'fill') { ink(op.g); out.push(`${pathOps(op.d)} f`); }
    else if (op.k === 'stroke') { ink(op.g, op.w); out.push(`${pathOps(op.d)} S`); }
    else if (op.k === 'sym') { ink(op.g); out.push(`q ${num(op.s)} 0 0 ${num(op.s)} ${num(op.x)} ${num(op.y)} cm /${symName(op.id)} Do Q`); }
    else if (op.k === 'text') { ink(op.g); out.push(`BT /${op.face} ${num(op.size)} Tf 1 0 0 -1 ${num(op.x)} ${num(op.y)} Tm ${fontText(op.s)} Tj ET`); }
    else {
      const { id, img, px } = words.get(`${op.face} ${op.s}`)!, k = op.size / px;
      out.push(`/Span<</ActualText${utf16(op.s)}>>BDC q ${num(img.w * k)} 0 0 ${num(-img.h * k)} ${num(op.x - img.x * k)} ${num(op.y + (img.h - img.y) * k)} cm /W${id} Do Q EMC`);
    }
  }
  return out.join('\n');
}
