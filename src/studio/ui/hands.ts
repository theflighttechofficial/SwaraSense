// Fingers on the field of the play surface (Phase 17, FEATURES.md F17.5): finds the swara under each of them, tells the
// stage (src/studio/touch.ts), and shows on the field what it did. A finger moves a hundred times a second, so this
// works on the elements directly and React takes no part in it.
import { nearestSpot, onStrip, padAt, slideTime, strengthAt, type Row, type Spot } from '../surface';
import type { TouchStage } from '../touch';

/** What the fingers find. */
export interface Board {
  /** from the top down */
  rows: Row[];
  magnet: number;
  /** velocity of every touch, or null: by where the pad is touched */
  fixed: number | null;
  /** moving up and down makes vibrato */
  sways: boolean;
  /** draw where a finger has been */
  trails: boolean;
  nameOf: (s: Spot) => string;
}

interface Finger {
  /** where the field is on the screen */
  box: DOMRect;
  row: number;
  col: number;
  /** the cell that is lit for it, as "row:column" */
  cell: string;
  spot?: Spot;
  /** on a strip: the pitch at a place along it */
  pitch?: (x: number) => number;
  /** where it came down, and where it is */
  y0: number;
  x: number;
  y: number;
  /** it hides what is under it, as a real finger does and a mouse does not */
  hides: boolean;
  trail: { x: number; y: number; t: number }[];
  gone: boolean;
}

/** Up and down: this far is no vibrato yet, and this much farther is all of it (pixels). */
const STILL = 14, SWAY = 70;
/** How long a trail is seen (ms). */
const FADE = 420;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** Rows of letters of the computer keyboard, by place: their codes are the same on every keyboard. */
const LETTERS: [string, string][][] = [
  [...'QWERTYUIOP'].map((c) => [`Key${c}`, c]),
  [...[...'ASDFGHJKL'].map((c): [string, string] => [`Key${c}`, c]), ['Semicolon', ';']],
  [...[...'ZXCVBNM'].map((c): [string, string] => [`Key${c}`, c]), ['Comma', ','], ['Period', '.'], ['Slash', '/']],
];

/** The keys of these rows. While they play, none of them is a shortcut, also those without a swara. */
export const LETTER_KEYS = new Set(LETTERS.flat().map(([code]) => code));

/** Which letter plays which cell: a row of letters for each octave, and for a kit as it lies on the field. */
export function lettersOf(rows: readonly Row[]): { code: string; letter: string; cell: string }[] {
  let groups = rows.flatMap((row, r): string[][] => {
    if ('strip' in row) return [row.strip.frets.map((_, c) => `${r}:${c}`).slice(1, -1)];
    if ('pads' in row) return [row.pads.flatMap((d, c) => (d ? [`${r}:${c}`] : []))];
    const sa = row.spots.findIndex((s, c) => c > 0 && s.pc === 0), cells = row.spots.map((_, c) => `${r}:${c}`);
    return sa > 0 && sa < cells.length - 1 ? [cells.slice(sa), cells.slice(0, sa)] : [cells];
  });
  if (groups.length > 3 || groups.some((g) => g.length > 10)) {
    const all = rows.some((row) => 'pads' in row) ? [...groups].reverse().flat() : groups.flat();
    groups = [0, 10, 20].map((i) => all.slice(i, i + 10));
  }
  return groups.flatMap((g, i) => g.slice(0, 10).map((cell, k) => { const [code, letter] = LETTERS[groups.length === 1 ? 1 : i][k]; return { code, letter, cell }; }));
}

export class Hands {
  board: Board | null = null;
  private readonly field: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly stage: TouchStage;
  private readonly down = new Map<number, Finger>();
  /** fingers that are gone, while their trails fade */
  private fading: Finger[] = [];
  private readonly lit = new Map<string, number>();
  private raf = 0;
  /** the font the swaras are written in */
  private font = 'sans-serif';

  constructor(field: HTMLElement, canvas: HTMLCanvasElement, stage: TouchStage) {
    this.field = field; this.canvas = canvas; this.stage = stage;
  }

  /** The field shows something else. */
  show(board: Board): void {
    this.letGo();
    this.board = board;
    const { clientWidth: w, clientHeight: h } = this.field, d = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.round(w * d);
    this.canvas.height = Math.round(h * d);
    const named = this.field.querySelector('.swara');
    if (named) this.font = getComputedStyle(named).fontFamily;
  }

  /** A finger comes down at a place of the screen, `lag` seconds ago. */
  press(id: number, clientX: number, clientY: number, hides: boolean, lag: number): void {
    const b = this.board, box = this.field.getBoundingClientRect();
    if (!b || !box.width || !box.height) return;
    this.lift(id);
    const x = clientX - box.left, y = clientY - box.top, high = box.height / b.rows.length;
    const r = clamp(Math.floor(y / high), 0, b.rows.length - 1), row = b.rows[r], along = x / box.width;
    const v = b.fixed ?? strengthAt((y - r * high) / high);
    const f: Finger = { box, row: r, col: 0, cell: '', y0: y, x, y, hides, trail: [{ x, y, t: performance.now() }], gone: false };
    if ('pads' in row) {
      f.col = padAt(row.pads.length, along);
      const pad = row.pads[f.col];
      if (!pad) return;
      this.stage.hit(pad.id, v, lag);
    } else if ('spots' in row) {
      f.col = padAt(row.spots.length, along);
      f.spot = row.spots[f.col];
      this.stage.press(id, f.spot, f.spot.m, v, lag);
    } else {
      f.pitch = onStrip(row.strip, along, b.magnet);
      const m = f.pitch(along);
      f.spot = nearestSpot(row.strip.frets, m);
      f.col = row.strip.frets.indexOf(f.spot);
      f.x = this.placeOf(m, row.strip, box);
      this.stage.press(id, f.spot, m, v, lag);
    }
    this.down.set(id, f);
    this.light(f, `${r}:${f.col}`);
    if (!this.raf) this.raf = requestAnimationFrame(this.draw);
  }

  /** A finger stays in the row it came down in: sideways it finds other swaras, up and down it makes vibrato. */
  move(id: number, clientX: number, clientY: number): void {
    const f = this.down.get(id), b = this.board;
    if (!f?.spot || !b) return;
    const row = b.rows[f.row], along = (clientX - f.box.left) / f.box.width;
    f.y = clientY - f.box.top;
    if ('spots' in row) {
      f.x = clientX - f.box.left;
      const col = padAt(row.spots.length, along, f.col);
      if (col !== f.col) {
        const from = f.spot;
        f.col = col;
        f.spot = row.spots[col];
        this.stage.slide(id, f.spot, f.spot.m, slideTime(f.spot.m - from.m));
      }
    } else if ('strip' in row) {
      const m = f.pitch!(along), near = nearestSpot(row.strip.frets, m);
      // well on the way to the next swara, not just past the middle, so that a sound that cannot bend does not waver
      if (Math.abs(near.m - m) + 0.15 < Math.abs(f.spot.m - m)) { f.spot = near; f.col = row.strip.frets.indexOf(near); }
      f.x = this.placeOf(m, row.strip, f.box);
      this.stage.slide(id, f.spot, m);
    }
    this.light(f, `${f.row}:${f.col}`);
    if (b.sways) this.stage.sway(id, clamp((Math.abs(f.y - f.y0) - STILL) / SWAY, 0, 1));
    f.trail.push({ x: f.x, y: f.y, t: performance.now() });
  }

  lift(id: number): void {
    const f = this.down.get(id);
    if (!f) return;
    this.down.delete(id);
    this.stage.lift(id);
    this.light(f, '');
    f.gone = true;
    this.fading.push(f);
  }

  letGo(): void { for (const id of [...this.down.keys()]) this.lift(id); }

  /** A letter of the computer keyboard, or a screen reader, presses a cell in its middle. */
  pressCell(id: number, cell: string): void {
    const el = this.field.querySelector(`[data-c="${cell}"]`);
    if (!el) return;
    const a = el.getBoundingClientRect(), box = this.field.getBoundingClientRect(), rows = this.board?.rows.length ?? 1;
    this.press(id, a.left + a.width / 2, box.top + (box.height / rows) * (Number(cell.split(':')[0]) + 0.5), false, 0);
  }

  dispose(): void { this.letGo(); cancelAnimationFrame(this.raf); this.raf = 0; }

  private placeOf(m: number, s: { lo: number; hi: number }, box: DOMRect): number { return ((m - s.lo) / (s.hi - s.lo)) * box.width; }

  /** Lights the cell a finger is on. Two fingers can be on one. */
  private light(f: Finger, cell: string): void {
    if (f.cell === cell) return;
    for (const [c, n] of [[f.cell, -1], [cell, 1]] as const) {
      if (!c) continue;
      const on = (this.lit.get(c) ?? 0) + n, el = this.field.querySelector<HTMLElement>(`[data-c="${c}"]`);
      this.lit.set(c, on);
      if (el) { if (on > 0) el.dataset.on = ''; else delete el.dataset.on; }
    }
    f.cell = cell;
  }

  private readonly draw = (now: number): void => {
    const g = this.canvas.getContext('2d'), b = this.board;
    this.raf = 0;
    for (const [id, f] of [...this.down]) if (f.spot && !this.stage.holds(id)) this.lift(id);
    if (!g || !b) return;
    const d = this.canvas.width / Math.max(1, this.field.clientWidth);
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const ivory = this.field.classList.contains('keys');
    this.fading = this.fading.filter((f) => b.trails && now - f.trail[f.trail.length - 1].t < FADE);
    for (const f of [...this.fading, ...this.down.values()]) {
      f.trail = f.trail.filter((q, i) => now - q.t < FADE || i === f.trail.length - 1);
      if (b.trails) for (let i = 1; i < f.trail.length; i++) {
        const q = f.trail[i], left = 1 - (now - q.t) / FADE;
        if (left <= 0) continue;
        g.strokeStyle = `rgb(${ivory ? '190 92 14' : '255 226 140'} / ${Math.round(70 * left)}%)`;
        g.lineWidth = 3 + 9 * left;
        g.beginPath();
        g.moveTo(f.trail[i - 1].x, f.trail[i - 1].y);
        g.lineTo(q.x, q.y);
        g.stroke();
      }
      if (f.gone) continue;
      g.fillStyle = 'rgb(255 255 255 / 22%)';
      g.strokeStyle = ivory ? 'rgb(96 52 8 / 85%)' : 'rgb(255 255 255 / 90%)';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(f.x, f.y, f.hides ? 27 : 13, 0, 2 * Math.PI);
      g.fill();
      g.stroke();
      if (f.hides && f.spot) {
        // the finger hides the name of its pad: it is written above it, or beside it at the upper edge
        const text = b.nameOf(f.spot), side = f.y < 78;
        g.font = `700 21px ${this.font}`;
        const wide = g.measureText(text).width + 18, x = clamp(side ? f.x + (f.x > f.box.width / 2 ? -56 : 56) : f.x, wide / 2 + 2, f.box.width - wide / 2 - 2), y = side ? Math.max(18, f.y) : f.y - 58;
        g.fillStyle = 'rgb(13 14 17 / 88%)';
        g.beginPath();
        g.roundRect(x - wide / 2, y - 16, wide, 32, 9);
        g.fill();
        g.fillStyle = '#fff';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(text, x, y + 1);
      }
    }
    if (this.down.size || this.fading.length) this.raf = requestAnimationFrame(this.draw);
  };
}
