// What a score prints (Phase 17, FEATURES.md F17.3): the options of the user, and a track of the project read into bars,
// notes, words, chords and sections. The staff (staff.ts) and the swara notation (swara.ts) are two layouts of this. Pure.
import { contextFromProject, type ChordEvent } from '../../compose/context';
import { TALAS, type Tala } from '../../generate/rhythm';
import { getRaga, type Raga } from '../../theory/ragas';
import type { Script } from '../../theory/swaras';
import { syllableOf } from '../lyrics';
import { isGuide, type Project, type Track } from '../model';
import { meterOf, tempoOf } from '../tempo';
import { meterFor, playedNotes, Q, writeBars, writeNotes, type Bar, type Beat, type Note } from './rhythm';
import { spellingFor, type Spelling } from './spelling';

export type SheetKind = 'staff' | 'swara';
export const PAGES = { a4: { label: 'A4', w: 595.28, h: 841.89 }, letter: { label: 'Letter', w: 612, h: 792 } } as const;
export type PageSize = keyof typeof PAGES;
export type MusicSize = 'small' | 'medium' | 'large';

export interface SheetOptions {
  /** track id */
  track: string;
  kind: SheetKind;
  page: PageSize;
  size: MusicSize;
  /** script of the swaras, and whether they show which R, G, M, D or N it is */
  script: Script;
  variants: boolean;
  swaras: boolean; words: boolean; chords: boolean; gamakas: boolean; sections: boolean;
  title: string;
  credit: string;
}

/** What a track has that a score can show. */
export interface SheetParts { notes: boolean; words: boolean; chords: boolean; gamakas: boolean; sections: boolean }

export interface Syllable { text: string; /** the word goes on: a hyphen follows */ more: boolean; /** the last note that holds it */ to: Note }

export interface Music {
  track: Track;
  bars: Bar[];
  notes: Note[];
  beats: Beat[];
  sa: number;
  /** the key of the Sa that is printed without octave dots: the one in the middle of what the track plays */
  middle: number;
  raga: Raga;
  tala: Tala | undefined;
  spelling: Spelling;
  /** in ticks, on bar lines */
  sections: { at: number; name: string }[];
  chords: { at: number; ch: ChordEvent }[];
  /** what is written where the tempo changes */
  tempos: { at: number; bpm: number; text: string }[];
  words: Map<Note, Syllable>;
}

export const sheetTracks = (p: Project): Track[] => p.tracks.filter((t) => t.kind === 'instrument' && !isGuide(p, t));

const named = (p: Project): boolean => p.markers.length > 0 || contextFromProject(p).sections.length > 1;

export function partsOf(p: Project, tr: Track): SheetParts {
  const notes = tr.regions.flatMap((r) => (r.notes ?? []).filter((n) => n.t >= 0 && n.t < r.length && n.d > 0));
  return {
    notes: notes.length > 0,
    words: notes.some((n) => { const s = syllableOf(n.ly); return !!s && !s.hold; }),
    chords: contextFromProject(p).chordTrack.length > 0,
    gamakas: notes.some((n) => n.g && n.g.kind !== 'plain'),
    sections: named(p),
  };
}

const ticks = (beat: number): number => Math.round(beat * Q);

/** The track as bars of printed notes, from the start of the song to the bar of its last note. */
export function musicOf(p: Project, tr: Track): Music {
  const ctx = contextFromProject(p), T = tempoOf(p), bpmAt = (b: number): number => T.bpmAt(b), raga = getRaga(p.ragaId), tala: Tala | undefined = TALAS[p.tala];
  const played = playedNotes(p, tr, bpmAt), end = Math.max(0, ...played.map((n) => n.end));
  const bars: Bar[] = (played.length ? meterOf(p).bars(end) : []).filter((b, i) => !i || b.beat < end - 0.2)
    .map((b, index) => ({ index, at: ticks(b.beat), len: ticks(b.beats), meter: meterFor(b.num, b.den, tala ?? { groups: [] }), pieces: [] }));
  const { notes, cells } = writeNotes(played, bars, bpmAt, ctx.tala.nadai);
  writeBars(bars, notes, cells);

  const last = bars[bars.length - 1], close = last ? last.at + last.len : 0;
  const barAt = (tick: number): number => bars.reduce((a, b) => (Math.abs(b.at - tick) < Math.abs(a - tick) ? b.at : a), 0);
  const sections = named(p) ? ctx.sections.map((s) => ({ at: barAt(ticks(s.start)), name: s.name.trim() })).filter((s, i, a) => s.name && s.at < close && a.findIndex((x) => x.at === s.at) === i) : [];
  const words = new Map<Note, Syllable>();
  let open: Syllable | null = null;
  for (const n of notes) {
    const s = syllableOf(n.ly);
    if (s && !s.hold) words.set(n, open = { text: s.text, more: s.more, to: n });
    else if (s && open) (open as Syllable).to = n;
    else open = null;
  }
  const pts = T.points.map((t) => ({ ...t, bpm: Math.round(t.bpm) })), keys = notes.flatMap((n) => n.keys), dots = (sa: number): number => keys.reduce((a, k) => a + Math.abs(Math.floor((Math.round(k) - sa) / 12)), 0);
  const middle = [0, -1, 1, -2, 2, -3, 3].map((o) => p.tonicMidi + 12 * o).reduce((a, b) => (dots(b) < dots(a) ? b : a));
  return {
    track: tr, bars, notes, beats: cells, sa: ctx.sa, middle, raga, tala, spelling: spellingFor(ctx.sa, raga), sections, words,
    chords: ctx.chordTrack.map((ch) => ({ at: ticks(ch.t), ch })).filter((c) => c.at < close).sort((a, b) => a.at - b.at),
    tempos: pts.map((t, i) => {
      const next = pts[i + 1], turn = next?.ramp && next.bpm !== t.bpm ? (next.bpm > t.bpm ? 'getting faster' : 'getting slower') : '', same = i > 0 && pts[i - 1].bpm === t.bpm;
      return { at: ticks(t.beat), bpm: t.bpm, text: [same ? '' : `♩ = ${t.bpm}`, turn].filter(Boolean).join(', ') };
    }).filter((t) => t.text && t.at < close),
  };
}

/** Do two chords have the same name? */
export const sameChord = (a: ChordEvent, b: ChordEvent): boolean => a.root === b.root && a.quality === b.quality && a.bass === b.bass && a.extensions.join() === b.extensions.join();
