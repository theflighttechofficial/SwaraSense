// The signs of a score (Phase 17, FEATURES.md F17.3), drawn for this app: no music font is used or copied. A sign is a
// filled outline in staff spaces (the gap between two staff lines), y down, with its origin where it is placed: a clef on
// the line it names, a note head or an accidental on the middle of its place, a flag at the end of its stem.
// Most are pen strokes: a smooth line with a width at each point (brush), which gives them the thick and thin of engraving.

type Pen = readonly [x: number, y: number, width: number];

const r3 = (x: number): number => Math.round(x * 1000) / 1000 || 0;
const at = (...p: number[]): string => p.map(r3).join(' ');

/** A natural cubic spline through the values `v` at the places `t`. */
function spline(t: readonly number[], v: readonly number[]): (x: number) => number {
  const n = v.length - 1, h = Array.from({ length: n }, (_, i) => t[i + 1] - t[i]);
  const c = new Array<number>(n + 1).fill(0), u = [0], z = [0];
  for (let i = 1; i < n; i++) {
    const l = 2 * (t[i + 1] - t[i - 1]) - h[i - 1] * u[i - 1];
    u[i] = h[i] / l;
    z[i] = (3 * (v[i + 1] - v[i]) / h[i] - 3 * (v[i] - v[i - 1]) / h[i - 1] - h[i - 1] * z[i - 1]) / l;
  }
  for (let i = n - 1; i > 0; i--) c[i] = z[i] - u[i] * c[i + 1];
  return (x) => {
    let i = 0;
    while (i < n - 1 && x > t[i + 1]) i++;
    const s = x - t[i], b = (v[i + 1] - v[i]) / h[i] - h[i] * (c[i + 1] + 2 * c[i]) / 3, d = (c[i + 1] - c[i]) / (3 * h[i]);
    return v[i] + s * (b + s * (c[i] + s * d));
  };
}

/** The outline of a pen stroke through the points, with round ends where the pen is not thin. */
function brush(points: readonly Pen[], per = 3): string {
  const t = [0];
  for (let i = 1; i < points.length; i++) t.push(t[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const [X, Y, W] = [0, 1, 2].map((k) => spline(t, points.map((p) => p[k])));
  const end = t[t.length - 1], e = end * 1e-4;
  const heading = (s: number): number => { const a = Math.max(0, s - e), b = Math.min(end, s + e); return Math.atan2(Y(b) - Y(a), X(b) - X(a)); };
  const side = (s: number, k: 1 | -1): [number, number] => { const a = heading(s), w = Math.max(0, W(s)) / 2; return [X(s) + k * Math.sin(a) * w, Y(s) - k * Math.cos(a) * w]; };
  const stops = t.slice(1).flatMap((b, i) => Array.from({ length: per }, (_, j) => t[i] + (b - t[i]) * j / per)).concat(end);
  // one side of the stroke as curves whose tangents are those of the exact outline
  const run = (list: number[], k: 1 | -1): string => list.slice(1).map((b, i) => {
    const a = list[i], g = (s: number): [number, number] => { const lo = Math.max(0, s - e), hi = Math.min(end, s + e), p = side(lo, k), q = side(hi, k); return [(q[0] - p[0]) / (hi - lo), (q[1] - p[1]) / (hi - lo)]; };
    const p = side(a, k), q = side(b, k), dp = g(a), dq = g(b), m = (b - a) / 3;
    return `C${at(p[0] + dp[0] * m, p[1] + dp[1] * m, q[0] - dq[0] * m, q[1] - dq[1] * m, q[0], q[1])}`;
  }).join('');
  const cap = (s: number, from: 1 | -1): string => {
    const a = heading(s) + (s ? 0 : Math.PI), w = Math.max(0, W(s)) / 2, k = w * 0.5523, [px, py] = side(s, from), [qx, qy] = side(s, from === 1 ? -1 : 1), tx = X(s) + Math.cos(a) * w, ty = Y(s) + Math.sin(a) * w;
    const cx = Math.cos(a) * k, cy = Math.sin(a) * k, nx = (px - X(s)) * 0.5523, ny = (py - Y(s)) * 0.5523;
    return `C${at(px + cx, py + cy, tx + nx, ty + ny, tx, ty)}C${at(tx - nx, ty - ny, qx + cx, qy + cy, qx, qy)}`;
  };
  const back = [...stops].reverse(), first = side(0, 1);
  return `M${at(...first)}${run(stops, 1)}${cap(end, 1)}${run(back, -1)}${cap(0, -1)}Z`;
}

/** An ellipse, tilted by `deg` against the clock; `bulge` over 0.5523 makes it fuller. `hole` turns it round, so that it cuts. */
function oval(cx: number, cy: number, rx: number, ry: number, deg = 0, hole = false, bulge = 0.5523): string {
  const a = -deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), p = (x: number, y: number): string => at(cx + (x * c - y * s) * 1, cy + x * s + y * c);
  const k = hole ? -1 : 1, bx = rx * bulge, by = ry * bulge;
  return `M${p(rx, 0)}C${p(rx, k * by)} ${p(bx, k * ry)} ${p(0, k * ry)}C${p(-bx, k * ry)} ${p(-rx, k * by)} ${p(-rx, 0)}C${p(-rx, -k * by)} ${p(-bx, -k * ry)} ${p(0, -k * ry)}C${p(bx, -k * ry)} ${p(rx, -k * by)} ${p(rx, 0)}Z`;
}

const shape = (...p: number[]): string => `M${Array.from({ length: p.length / 2 }, (_, i) => at(p[2 * i], p[2 * i + 1])).join('L')}Z`;
const box = (x0: number, y0: number, x1: number, y1: number): string => shape(x0, y0, x1, y0, x1, y1, x0, y1);
/** A bar of an accidental: from the left to the right, rising, as thick as `h`. */
const slat = (x0: number, x1: number, y: number, rise: number, h: number): string => shape(x0, y + rise / 2 - h / 2, x1, y - rise / 2 - h / 2, x1, y - rise / 2 + h / 2, x0, y + rise / 2 + h / 2);

/** The outline moved, and scaled; a negative scale mirrors it. */
function move(d: string, dx: number, dy: number, sx = 1, sy = sx): string {
  let i = 0;
  return d.replace(/-?[\d.]+/g, (v) => String(r3(i++ % 2 ? Number(v) * sy + dy : Number(v) * sx + dx)));
}

const FLAG = 'M0 0C.04 .5 .3 .92 .62 1.33C.98 1.8 1.18 2.36 .84 3.16L.74 3.12C.98 2.42 .8 1.98 .5 1.62C.3 1.38 .1 1.2 0 1.06Z';
/** A flag with another one under it: it ends on the edge of that one. */
const UPPER = 'M0 0C.04 .42 .3 .76 .62 1.08C.94 1.4 1.12 1.72 1.03 2.24L.99 2.24C1 1.86 .82 1.6 .5 1.33C.3 1.16 .1 1.02 0 .86Z';
const FLAT = 'M-.06 -1.75L.06 -1.75L.06 -.33C.2 -.5 .4 -.58 .56 -.58C.75 -.58 .87 -.43 .87 -.22C.87 .18 .44 .42 .1 .66L-.06 .75ZM.06 .47C.3 .26 .52 0 .52 -.24C.52 -.37 .46 -.43 .37 -.43C.24 -.43 .11 -.33 .06 -.22Z';

function rest(balls: number): string {
  // the stem leans the same way however long it is, and every ball hangs from it in its own space
  const top = balls > 2 ? -1.72 : -0.72, foot = balls > 1 ? 2 : 1, x = (y: number): number => 0.44 - (y + 0.72) * 0.24;
  const stem = brush([[x(top), top, 0.1], [x((top + foot) / 2), (top + foot) / 2, 0.12], [x(foot), foot, 0.15]]);
  const hooks = Array.from({ length: balls }, (_, i) => {
    const y = top + i, r = x(y);
    return `${oval(r - 0.8, y + 0.2, 0.235, 0.235)}${brush([[r - 0.98, y + 0.33, 0.05], [r - 0.72, y + 0.45, 0.12], [r - 0.32, y + 0.34, 0.1], [r - 0.02, y + 0.03, 0.06]])}`;
  });
  return stem + hooks.join('');
}

const OUTLINES = {
  gclef: brush([
    [1.18, 0.5, 0.08], [0.88, 0.1, 0.16], [1.03, -0.46, 0.24], [1.56, -0.78, 0.32], [2.2, -0.5, 0.42], [2.44, 0.12, 0.43], [2.12, 0.76, 0.34], [1.45, 1.02, 0.2], [0.7, 0.76, 0.3],
    [0.23, 0.04, 0.43], [0.32, -0.86, 0.42], [0.86, -1.76, 0.34], [1.5, -2.52, 0.36], [1.9, -3.3, 0.35], [1.84, -4.02, 0.2], [1.62, -4.36, 0.09], [1.3, -3.94, 0.16], [1.13, -3.2, 0.17],
    [1.22, -2.2, 0.13], [1.45, -0.8, 0.12], [1.68, 0.6, 0.12], [1.8, 1.5, 0.13], [1.7, 2.2, 0.15], [1.24, 2.57, 0.13], [0.76, 2.38, 0.11], [0.63, 2.0, 0.06],
  ]) + oval(0.91, 2.0, 0.34, 0.34),
  fclef: oval(0.46, 0.04, 0.39, 0.39) + brush([[0.12, 0.02, 0.06], [0.3, -0.64, 0.12], [0.95, -1, 0.18], [1.64, -0.72, 0.36], [1.9, 0.05, 0.47], [1.6, 1.05, 0.34], [0.95, 1.85, 0.18], [0.02, 2.48, 0.04]])
    + oval(2.58, -0.5, 0.2, 0.2) + oval(2.58, 0.5, 0.2, 0.2),

  black: oval(0, 0, 0.665, 0.435, 24, false, 0.59),
  half: oval(0, 0, 0.665, 0.435, 24, false, 0.59) + oval(0, 0, 0.56, 0.225, 32, true),
  whole: oval(0, 0, 0.87, 0.5) + oval(0, 0, 0.41, 0.3, -58, true),
  dot: oval(0, 0, 0.19, 0.19),
  /** a quarter note in a line of text */
  crotchet: oval(0, 0, 0.665, 0.435, 24, false, 0.59) + box(0.5, -2.9, 0.62, -0.2),

  flag1: FLAG,
  flag2: UPPER + move(FLAG, 0, 0.78, 1, 0.8),
  flag3: UPPER + move(UPPER, 0, 0.75) + move(FLAG, 0, 1.52, 1, 0.8),

  // the same at the foot of a stem that goes down
  flag1d: move(FLAG, 0, 0, 1, -1),
  flag2d: move(UPPER, 0, 0, 1, -1) + move(FLAG, 0, -0.78, 1, -0.8),
  flag3d: move(UPPER, 0, 0, 1, -1) + move(UPPER, 0, -0.75, 1, -1) + move(FLAG, 0, -1.52, 1, -0.8),

  rest1: box(-0.62, 0, 0.62, 0.52),
  rest2: box(-0.62, -0.52, 0.62, 0),
  rest4: 'M-.24 -1.48C-.06 -1.16 .2 -.9 .43 -.6C.25 -.38 .14 -.18 .16 .04C.2 .3 .37 .52 .57 .8L.51 .86C.28 .72 .02 .72 -.04 .94C-.08 1.12 .04 1.3 .17 1.46L.11 1.52C-.16 1.34 -.42 1.08 -.41 .82C-.39 .6 -.15 .48 .13 .56C-.07 .3 -.27 .1 -.47 -.14C-.22 -.36 -.07 -.56 -.09 -.78C-.11 -1.02 -.27 -1.22 -.36 -1.42Z',
  rest8: rest(1),
  rest16: rest(2),
  rest32: rest(3),

  sharp: box(-0.3, -1.24, -0.19, 1.46) + box(0.19, -1.46, 0.3, 1.24) + slat(-0.5, 0.5, -0.5, 0.26, 0.34) + slat(-0.5, 0.5, 0.5, 0.26, 0.34),
  flat: move(FLAT, -0.38, 0),
  natural: box(-0.34, -1.42, -0.23, 0.73) + box(0.23, -0.73, 0.34, 1.42) + slat(-0.34, 0.34, -0.48, 0.18, 0.32) + slat(-0.34, 0.34, 0.48, 0.18, 0.32),
  dsharp: brush([[-0.36, -0.36, 0.14], [0, 0, 0.12], [0.36, 0.36, 0.14]]) + brush([[-0.36, 0.36, 0.14], [0, 0, 0.12], [0.36, -0.36, 0.14]]) + [-1, 1].flatMap((x) => [-1, 1].map((y) => box(x * 0.36 - 0.15, y * 0.36 - 0.15, x * 0.36 + 0.15, y * 0.36 + 0.15))).join(''),
  dflat: move(FLAT, -0.78, 0) + move(FLAT, 0, 0),
  hsharp: box(-0.055, -1.34, 0.055, 1.34) + slat(-0.34, 0.34, -0.5, 0.18, 0.34) + slat(-0.34, 0.34, 0.5, 0.18, 0.34),
  hflat: move(FLAT, 0.38, 0, -1, 1),
  sharph: box(-0.5, -1.18, -0.39, 1.52) + box(-0.055, -1.35, 0.055, 1.35) + box(0.39, -1.52, 0.5, 1.18) + slat(-0.7, 0.7, -0.5, 0.34, 0.34) + slat(-0.7, 0.7, 0.5, 0.34, 0.34),
  flath: move(FLAT, -0.13, 0, -1, 1) + move(FLAT, 0.13, 0),

  d0: oval(0, 0, 0.72, 1) + oval(0, 0, 0.27, 0.84, 0, true),
  d1: 'M-.5 -.4L-.04 -1L.24 -1L.24 .74C.24 .86 .32 .9 .48 .91L.48 1L-.46 1L-.46 .91C-.3 .9 -.22 .86 -.22 .74L-.22 -.5L-.42 -.34Z',
  d2: oval(-0.36, -0.46, 0.22, 0.22) + brush([[-0.55, -0.5, 0.06], [-0.36, -0.84, 0.13], [0.06, -0.9, 0.2], [0.42, -0.48, 0.44], [0.12, 0.06, 0.3], [-0.38, 0.54, 0.16], [-0.6, 0.98, 0.04]])
    + brush([[-0.6, 0.94, 0.06], [-0.28, 0.66, 0.28], [0.12, 0.78, 0.4], [0.5, 0.74, 0.22], [0.64, 0.42, 0.04]]),
  d3: oval(-0.34, -0.5, 0.21, 0.21) + brush([[-0.52, -0.54, 0.06], [-0.32, -0.88, 0.12], [0.06, -0.9, 0.2], [0.34, -0.5, 0.4], [0.1, -0.1, 0.16], [-0.2, -0.02, 0.1]])
    + brush([[-0.2, -0.04, 0.1], [0.16, 0.06, 0.2], [0.42, 0.46, 0.44], [0.08, 0.9, 0.2], [-0.34, 0.88, 0.12], [-0.56, 0.52, 0.06]]) + oval(-0.37, 0.48, 0.22, 0.22),
  d4: 'M-.12 -1L.3 -1C.16 -.42 -.14 .06 -.46 .32L.02 .32L.02 -.14L.42 -.5L.42 .32L.68 .32L.68 .5L.42 .5L.42 .72C.42 .86 .5 .9 .62 .91L.62 1L-.18 1L-.18 .91C-.06 .9 .02 .86 .02 .72L.02 .5L-.7 .5L-.7 .38C-.36 .02 -.14 -.46 -.12 -1Z',
  d5: 'M-.46 -1C-.16 -.9 .18 -.9 .48 -1C.46 -.62 .12 -.42 -.34 -.52L-.34 -.06L-.46 -.06Z' + brush([[-0.42, -0.02, 0.08], [-0.08, -0.22, 0.2], [0.38, 0.22, 0.46], [0.08, 0.86, 0.22], [-0.34, 0.86, 0.12], [-0.56, 0.5, 0.06]]) + oval(-0.37, 0.46, 0.22, 0.22),
  d6: oval(0.32, -0.56, 0.2, 0.2) + brush([[0.5, -0.6, 0.06], [0.3, -0.88, 0.1], [-0.08, -0.84, 0.24], [-0.42, -0.16, 0.46], [-0.36, 0.52, 0.38], [0.02, 0.92, 0.14], [0.4, 0.42, 0.42], [0.1, -0.04, 0.14], [-0.28, 0.24, 0.06]]),
  d7: 'M-.58 -1C-.5 -.86 -.42 -.84 -.3 -.94C-.1 -1.06 .14 -1 .28 -.88C.4 -.78 .5 -.82 .56 -.98L.64 -.98C.64 -.6 .46 -.36 .32 -.06C.2 .22 .16 .6 .18 1L-.32 1C-.32 .5 -.1 .14 .12 -.18C.24 -.34 .32 -.46 .34 -.56C.2 -.44 .02 -.46 -.14 -.54C-.32 -.62 -.44 -.56 -.5 -.38L-.58 -.38Z',
  d8: brush([[-0.1, 0.06, 0.14], [0.22, -0.18, 0.18], [0.38, -0.52, 0.28], [0.02, -0.93, 0.13], [-0.36, -0.56, 0.36], [0.04, -0.06, 0.42], [0.42, 0.44, 0.38], [0, 0.93, 0.14], [-0.44, 0.5, 0.3], [-0.24, 0.16, 0.2], [0.06, -0.06, 0.14]]),
  d9: '',

  // tala: the signs the app shows for a clap and a wave (ui/charts.tsx); finger counts are numbers
  clap: oval(0, 0, 0.42, 0.42),
  wave: brush([[-0.8, 0.12, 0.04], [-0.44, -0.2, 0.2], [0, 0, 0.24], [0.44, 0.2, 0.2], [0.8, -0.12, 0.04]]),
  count: oval(0, 0, 0.16, 0.16),

  // gamaka signs, set above a note
  kampita: brush([[-0.85, 0.12, 0.04], [-0.62, -0.13, 0.17], [-0.3, 0.1, 0.13], [0, -0.13, 0.17], [0.3, 0.1, 0.13], [0.6, -0.13, 0.17], [0.85, 0.12, 0.04]], 4),
  nokku: shape(-0.52, -0.34, -0.34, -0.34, -0.2, 0.08, 0, -0.3, 0.2, 0.08, 0.34, -0.34, 0.52, -0.34, 0.24, 0.36, 0.16, 0.36, 0, 0.04, -0.16, 0.36, -0.24, 0.36),
  odukkal: brush([[-0.34, -0.34, 0.1], [0, 0, 0.12], [0.34, 0.34, 0.1]]) + brush([[-0.34, 0.34, 0.1], [0, 0, 0.12], [0.34, -0.34, 0.1]]),
  orikkai: brush([[-0.42, 0.34, 0.06], [-0.2, -0.3, 0.14], [0.2, -0.3, 0.17], [0.4, 0.34, 0.05]]),
  sphuritam: oval(0, -0.28, 0.14, 0.14) + oval(-0.3, 0.2, 0.14, 0.14) + oval(0.3, 0.2, 0.14, 0.14),
  pratyahatam: oval(0, 0.28, 0.14, 0.14) + oval(-0.3, -0.2, 0.14, 0.14) + oval(0.3, -0.2, 0.14, 0.14),
  khandippu: brush([[-0.36, 0.02, 0.05], [-0.14, 0.32, 0.16], [0.4, -0.4, 0.06]]),
  jaruup: brush([[-0.62, 0.36, 0.05], [0, 0.1, 0.14], [0.58, -0.4, 0.07]]),
  jarudown: brush([[-0.62, -0.36, 0.07], [0, -0.1, 0.14], [0.58, 0.4, 0.05]]),
  /** a pitch line drawn by hand */
  curve: brush([[-0.7, 0.24, 0.05], [-0.36, -0.2, 0.14], [0.1, 0.08, 0.12], [0.5, -0.26, 0.13], [0.72, -0.1, 0.05]]),
};
OUTLINES.d9 = move(OUTLINES.d6, 0, 0, -1);

export type SymbolId = keyof typeof OUTLINES;

/** Every sign with the box around it. */
export const SYMBOLS = Object.fromEntries(Object.entries(OUTLINES).map(([id, d]) => {
  const n = (d.match(/-?[\d.]+/g) ?? []).map(Number), xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
  return [id, { d, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const }];
})) as unknown as Record<SymbolId, { d: string; box: readonly [number, number, number, number] }>;
