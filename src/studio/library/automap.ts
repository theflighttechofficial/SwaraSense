// Building sampler instruments from a set of files. Melodic sets are spread across the keyboard from their root notes
// (taken from the file name, the WAV "smpl" chunk or pitch detection), with velocity layers and round robins read from
// the usual naming conventions (pp/mf/ff, v1..v4, rr1..rr4). Drum sets map each file to a pad by its name.
import type { SampleZone } from '../model';
import { KITS } from '../instruments/kits';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const STEP: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** Note label for a MIDI note, with middle C (60) written as C4 or, when `middleC` is 3, C3. */
export function noteLabel(midi: number, middleC: 3 | 4 = 4): string {
  return `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - (middleC === 4 ? 1 : 2)}`;
}

const stem = (file: string) => file.replace(/\.[a-z0-9]{2,5}$/i, '');

/**
 * Root note written in a file name: a note name such as C4, F#3, Bb2, Cs4 or Db-1 (middle C = C4 unless `middleC` is 3),
 * or, failing that, a MIDI note number between 21 and 108 standing alone ("Piano_060_mf"). Null when there is none.
 */
export function rootFromName(file: string, middleC: 3 | 4 = 4): number | null {
  const s = stem(file);
  const re = /(?:^|[^A-Za-z0-9#])([A-Ga-g])(#|♯|s|b|♭)?(-?[0-9])(?![0-9])/g;
  let m: RegExpExecArray | null;
  let found: number | null = null;
  while ((m = re.exec(s))) {
    const acc = m[2] === '#' || m[2] === '♯' || m[2] === 's' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
    const oct = Number(m[3]);
    const midi = (oct + (middleC === 4 ? 1 : 2)) * 12 + STEP[m[1].toLowerCase()] + acc;
    if (midi >= 0 && midi <= 127) found = midi; // the last match wins: "Grand B C4" names C4
  }
  if (found !== null) return found;
  const nums = [...s.matchAll(/(?:^|[^0-9A-Za-z])(\d{2,3})(?=$|[^0-9A-Za-z])/g)].map((x) => Number(x[1])).filter((n) => n >= 21 && n <= 108);
  return nums.length ? nums[nums.length - 1] : null;
}

const DYNAMICS = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'];
const WORDS: Record<string, number> = { soft: 1, low: 1, quiet: 1, med: 4, medium: 4, mid: 4, hard: 6, loud: 6, high: 6 };

/** Dynamic level written in a file name (ppp..fff, v1..v16, vel1.., soft/medium/hard), as a rank where higher is louder. */
export function velocityRank(file: string): number | null {
  const tokens = stem(file).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (const t of tokens) {
    const d = DYNAMICS.indexOf(t);
    if (d >= 0) return d;
    const v = /^(?:v|vel|velocity|layer|l)(\d{1,3})$/.exec(t);
    if (v) return Number(v[1]);
  }
  for (const t of tokens) if (t in WORDS) return WORDS[t];
  return null;
}

/** Round-robin index written in a file name (rr1, rr2…, "var2", "take3"), or null. */
export function roundRobinIndex(file: string): number | null {
  const m = /(?:^|[^a-z0-9])(?:rr|var|take|alt)(\d{1,2})(?=$|[^0-9])/i.exec(stem(file));
  return m ? Number(m[1]) : null;
}

// ------------------------------------------------------------------------------------------------ drums

/** File-name words for each drum pad id (pad ids are the stroke names the kits and the step editor use). */
const DRUM_WORDS: [string, RegExp][] = [
  ['ohat', /open.?hat|open.?hh|\bohh?\b|hh.?open|hat.?open/],
  ['pedal', /pedal|foot.?hat|hh.?foot/],
  ['hat', /hi.?hat|hihat|closed.?hat|\bchh?\b|\bhh\b|\bhat\b/],
  ['sub808', /\b808\b|sub.?bass/],
  ['kick', /kick|\bbd\b|bass.?drum|\bkik\b/],
  ['rim', /rim|side.?stick|cross.?stick/],
  ['snare', /snare|\bsd\b|\bsnr\b/],
  ['clap', /clap/],
  ['snap', /snap/],
  ['tom_lo', /floor.?tom|low.?tom|tom.?(?:lo|low|3|floor)/],
  ['tom_hi', /high.?tom|hi.?tom|tom.?(?:hi|high|1)/],
  ['tom', /tom/],
  ['crash', /crash|splash|china/],
  ['ride', /ride/],
  ['shaker', /shaker|maraca/],
  ['tamb', /tamb/],
  ['cowbell', /cowbell|\bbell\b/],
  ['conga', /conga/],
  ['bongo', /bongo/],
  ['woodblock', /wood.?block|clave/],
  ['triangle', /triangle/],
  ['dhi', /\bdhi\b/], ['tha', /\btha\b/], ['thom', /\bthom\b/], ['nam', /\bnam\b/], ['ka', /\bka\b/],
  ['na', /\bna\b/], ['tin', /\btin\b/], ['ge', /\bge\b/], ['ke', /\bke\b/],
  ['gha', /ghatam/], ['kanjira', /kanjira|khanjira/], ['morsing', /morsing/], ['parai', /parai/],
  ['thavil_bass', /thavil/], ['dhol', /\bdhol\b/], ['dholak', /dholak/], ['chenda', /chenda/],
  ['impact', /impact|hit\b/], ['riser', /riser|sweep/],
];

/** The pad a drum sample is for, from its file name, or null. */
export function padFromName(file: string): string | null {
  const s = stem(file).toLowerCase().replace(/[_\-.]+/g, ' ');
  for (const [pad, re] of DRUM_WORDS) if (re.test(s)) return pad;
  return null;
}

/** General MIDI note (or the kits' own note) for each pad id. */
export const PAD_NOTES: Record<string, number> = (() => {
  const out: Record<string, number> = {};
  for (const k of KITS) for (const p of k.pads) if (!(p.id in out)) out[p.id] = p.note;
  return out;
})();

const HAT_PADS = new Set(['hat', 'ohat', 'pedal']);

// ------------------------------------------------------------------------------------------------ mapping

export interface MapInput {
  /** sample id in the library */
  sample: string;
  /** original file name */
  name: string;
  /** root note from the file's own metadata (WAV smpl chunk) */
  fileRoot?: number;
  /** root note found by pitch detection */
  detected?: number;
  /** sustain loop in seconds from the file's metadata */
  loop?: { start: number; end: number };
  /** root note already chosen (an existing zone being re-spread); overrides everything else */
  root?: number;
}

export interface MapResult {
  zones: SampleZone[];
  /** how each file's root note was found, for the user to check */
  notes: { name: string; root: number; how: 'set' | 'name' | 'file' | 'pitch' | 'guess' }[];
}

/**
 * Spread melodic samples across the keyboard. Each distinct root note covers the keys closest to it (the lowest
 * reaches down to note 0 and the highest up to 127); files with the same root become velocity layers, ordered by the
 * dynamic in their names, and files with the same root and dynamic take turns as round robins.
 */
export function mapMelodic(files: MapInput[], middleC: 3 | 4 = 4): MapResult {
  const notes: MapResult['notes'] = [];
  const rows = files.map((f) => {
    const fromName = f.root !== undefined ? null : rootFromName(f.name, middleC);
    const root = f.root ?? fromName ?? f.fileRoot ?? f.detected ?? 60;
    notes.push({ name: f.name, root, how: f.root !== undefined ? 'set' : fromName !== null ? 'name' : f.fileRoot !== undefined ? 'file' : f.detected !== undefined ? 'pitch' : 'guess' });
    return { f, root, vel: velocityRank(f.name) };
  });
  const roots = [...new Set(rows.map((r) => r.root))].sort((a, b) => a - b);
  const range = new Map<number, [number, number]>();
  roots.forEach((r, i) => {
    const lo = i === 0 ? 0 : Math.floor((roots[i - 1] + r) / 2) + 1;
    const hi = i === roots.length - 1 ? 127 : Math.floor((r + roots[i + 1]) / 2);
    range.set(r, [lo, hi]);
  });
  const zones: SampleZone[] = [];
  for (const r of roots) {
    const group = rows.filter((x) => x.root === r);
    const ranks = [...new Set(group.map((g) => g.vel).filter((v): v is number => v !== null))].sort((a, b) => a - b);
    const mid = ranks.length ? ranks[(ranks.length - 1) >> 1] : 0;
    const [lo, hi] = range.get(r)!;
    for (const g of group) {
      const layer = ranks.length ? ranks.indexOf(g.vel ?? mid) : 0;
      const n = Math.max(1, ranks.length);
      const vlo = Math.floor((layer * 127) / n) + 1, vhi = Math.floor(((layer + 1) * 127) / n);
      zones.push({
        sample: g.f.sample, name: g.f.name, root: r, lo, hi, vlo, vhi,
        ...(g.f.loop && g.f.loop.end > g.f.loop.start ? { loop: true, loopStart: g.f.loop.start, loopEnd: g.f.loop.end } : {}),
      });
    }
  }
  // stable order: by key, then velocity, then round-robin index in the name
  zones.sort((a, b) => a.lo - b.lo || a.vlo - b.vlo || (roundRobinIndex(a.name) ?? 0) - (roundRobinIndex(b.name) ?? 0));
  return { zones, notes };
}

/**
 * One zone per drum sample: the pad comes from the file name (kick, snare, hat…) and sits on that pad's General MIDI
 * note; unrecognised files get the next free note from C1 (36). Drum zones keep their recorded pitch and hi-hats choke
 * each other. Files that name the same pad become velocity layers or round robins of it.
 */
export function mapDrums(files: MapInput[], taken: Iterable<number> = []): MapResult {
  const used = new Set<number>(taken);
  const byPad = new Map<string, { note: number; files: MapInput[] }>();
  const unknown: MapInput[] = [];
  for (const f of files) {
    const pad = padFromName(f.name);
    if (!pad) { unknown.push(f); continue; }
    const e = byPad.get(pad);
    if (e) e.files.push(f);
    else { const note = PAD_NOTES[pad] ?? 36; byPad.set(pad, { note, files: [f] }); used.add(note); }
  }
  let next = 36;
  for (const f of unknown) {
    while (used.has(next) && next < 127) next++;
    used.add(next);
    const id = `x_${stem(f.name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || next}`;
    byPad.set(id, { note: next, files: [f] });
  }
  const zones: SampleZone[] = [];
  const notes: MapResult['notes'] = [];
  for (const [pad, { note, files: list }] of byPad) {
    const ranks = [...new Set(list.map((f) => velocityRank(f.name)).filter((v): v is number => v !== null))].sort((a, b) => a - b);
    for (const f of list) {
      const r = velocityRank(f.name);
      const layer = ranks.length && r !== null ? ranks.indexOf(r) : 0;
      const n = Math.max(1, ranks.length);
      zones.push({
        sample: f.sample, name: f.name, root: note, lo: note, hi: note,
        vlo: Math.floor((layer * 127) / n) + 1, vhi: Math.floor(((layer + 1) * 127) / n),
        track: false, pad, ...(HAT_PADS.has(pad) ? { choke: 'hh' } : {}),
      });
      notes.push({ name: f.name, root: note, how: pad.startsWith('x_') ? 'guess' : 'name' });
    }
  }
  zones.sort((a, b) => a.lo - b.lo || a.vlo - b.vlo);
  return { zones, notes };
}

/**
 * Re-spread melodic zones over the keyboard from their current root notes, optionally adding new files, while keeping
 * each existing zone's own settings: tuning, gain, pan, trim, loop and the rest. `notes` reports the added files only.
 */
export function respread(zones: readonly SampleZone[], extra: MapInput[] = [], middleC: 3 | 4 = 4): MapResult {
  const res = mapMelodic([...zones.map((z) => ({ sample: z.sample, name: z.name, root: z.root })), ...extra], middleC);
  const pool = zones.slice();
  return {
    zones: res.zones.map((m) => {
      const i = pool.findIndex((z) => z.sample === m.sample && z.root === m.root);
      const old = i >= 0 ? pool.splice(i, 1)[0] : undefined;
      return old ? { ...old, lo: m.lo, hi: m.hi, vlo: m.vlo, vhi: m.vhi } : m;
    }),
    notes: res.notes.slice(zones.length),
  };
}
