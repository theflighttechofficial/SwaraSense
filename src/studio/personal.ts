// The user's own style in the Studio (Phase 13, FEATURES.md F13.1): the songs they chose to learn from, kept on this
// device only (the sound library's IndexedDB), and the model built from them. A song is kept as step, rhythm and chord
// sequences, never as audio or lyrics, and can be forgotten at any time.
import { create } from 'zustand';
import { contextFromProject } from '../compose/context';
import { buildPersonal, parseSample, sampleOf, type PersonalModel, type PersonalPrior, type SongSample } from '../compose/personal';
import { parsePlayer } from '../compose/part';
import { leadTrackOf } from './chordtrack';
import { libraryKV } from './library/kv';
import { migrateProject, type Project, type Track } from './model';
import { defaultPlayer, partOf } from './players';

const KEY = 'myStyle.v1';
/** Songs kept at most (the oldest go first), and the fewest notes a song needs to teach anything. */
export const MAX_SONGS = 60;
export const MIN_NOTES = 16;

const TUNES = new Set(['melody', 'hook', 'counter']);

/** The tracks that carry tunes: melody, hook and counter-melody players, the generator's lead and counter, else the lead. */
export function tuneTracks(p: Project): Track[] {
  const own = p.tracks.filter((t) => t.kind === 'instrument' && (TUNES.has(parsePlayer(t.player)?.composer ?? '') || (!t.player && (t.role === 'lead' || t.role === 'counter'))));
  const lead = leadTrackOf(p);
  return own.length ? own : lead ? [lead] : [];
}

/** What a project teaches: its tunes and its chord track. */
export function sampleFromProject(p: Project): SongSample {
  const ctx = contextFromProject(p);
  const tunes = tuneTracks(p).map((t) => { const s = defaultPlayer(p, t); return s ? partOf(p, t, s).notes : []; });
  return sampleOf(ctx, tunes, { id: p.id, name: p.name });
}

interface Stored { songs: SongSample[]; chordWeight: number }

export interface MyStyle {
  ready: boolean;
  songs: SongSample[];
  model: PersonalModel | null;
  /** weight of the user's chord moves in "Suggest" (the chord lane) */
  chordWeight: number;
  load: () => Promise<void>;
  /** Learns a project (again). Returns the notes learned, or throws with a reason. */
  learn: (p: Project) => Promise<number>;
  forget: (id: string) => Promise<void>;
  clear: () => Promise<void>;
  setChordWeight: (w: number) => Promise<void>;
}

const save = (s: Pick<MyStyle, 'songs' | 'chordWeight'>) => libraryKV().put('kv', KEY, { songs: s.songs, chordWeight: s.chordWeight } satisfies Stored);

export const useMyStyle = create<MyStyle>((set, get) => ({
  ready: false,
  songs: [],
  model: null,
  chordWeight: 0,
  load: async () => {
    if (get().ready) return;
    try {
      const raw = await libraryKV().get<Partial<Stored>>('kv', KEY);
      const songs = (Array.isArray(raw?.songs) ? raw.songs : []).map(parseSample).filter((s): s is SongSample => !!s);
      const w = raw?.chordWeight;
      set({ ready: true, songs, model: buildPersonal(songs), chordWeight: typeof w === 'number' && w >= 0 && w <= 1 ? w : 0 });
    } catch {
      set({ ready: true }); // no storage (private window): the style starts empty and works for this session
    }
  },
  learn: async (p) => {
    const s = sampleFromProject(p);
    if (s.notes < MIN_NOTES) throw new Error(`“${p.name}” has too few tune notes to learn from (${s.notes}; at least ${MIN_NOTES}).`);
    const songs = [s, ...get().songs.filter((x) => x.id !== s.id)].slice(0, MAX_SONGS);
    set({ songs, model: buildPersonal(songs) });
    await save(get());
    return s.notes;
  },
  forget: async (id) => {
    const songs = get().songs.filter((s) => s.id !== id);
    set({ songs, model: buildPersonal(songs) });
    await save(get());
  },
  clear: async () => {
    set({ songs: [], model: null, chordWeight: 0 });
    await libraryKV().del('kv', KEY);
  },
  setChordWeight: async (w) => {
    set({ chordWeight: Math.max(0, Math.min(1, w)) });
    await save(get());
  },
}));

/** The user's style as a prior for the harmoniser, or undefined when it has no weight or nothing was learned. */
export function chordPrior(): PersonalPrior | undefined {
  const { model, chordWeight } = useMyStyle.getState();
  return model && chordWeight > 0 && Object.keys(model.chords).length ? { model, weight: chordWeight } : undefined;
}

/** The project inside a saved .swarastudio.json file, for learning from songs that are not open. */
export function projectFromFile(text: string): Project {
  return migrateProject(JSON.parse(text));
}
