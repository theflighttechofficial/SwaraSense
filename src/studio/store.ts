// Studio state: the open project, selection, view settings and snapshot undo/redo.
// Projects are immutable values; every edit produces a new project object, so undo is a stack of references.
import { create } from 'zustand';
import { followTune } from './guideVocal';
import { blankProject, migrateProject, projectForFile, secondsBetween, uid, type Project, type Region, type Track } from './model';
import { meterOf } from './tempo';
import { shiftFlexStart } from './audio/warp';

const AUTOSAVE_KEY = 'swarasense-studio-project';
const UNDO_LIMIT = 120;

export type Snap = 'off' | 'bar' | 'beat' | '1/2' | '1/4' | '1/8' | '1/16' | '1/3' | '1/6' | '1/5' | '1/7' | '1/10' | '1/14';
export const SNAP_BEATS: Record<Snap, number> = { off: 0, bar: -1, beat: 1, '1/2': 0.5, '1/4': 0.25, '1/8': 0.125, '1/16': 0.0625, '1/3': 1 / 3, '1/6': 1 / 6, '1/5': 1 / 5, '1/7': 1 / 7, '1/10': 1 / 10, '1/14': 1 / 14 };

export type Panel = 'editor' | 'sounds' | 'instrument' | 'mixer' | 'player' | 'generate' | 'assistant' | 'live' | 'surface' | 'master';

export interface StudioState {
  project: Project;
  past: Project[];
  future: Project[];
  /** label of the last edit (shown next to Undo) */
  lastLabel: string;
  selTrack: string | null;
  selRegion: string | null;
  /** selected note indices in the open region */
  selNotes: number[];
  snap: Snap;
  zoom: number; // pixels per beat
  panel: Panel;
  showAutomation: boolean;
  dirty: boolean;
  savedAt: number;

  /** Apply an edit. Consecutive edits with the same `merge` key collapse into one undo step (e.g. dragging). */
  edit: (label: string, fn: (p: Project) => Project, merge?: string) => void;
  /** change derived data (a re-baked audio clip) without an undo step */
  amend: (fn: (p: Project) => Project) => void;
  undo: () => void;
  redo: () => void;
  load: (p: Project, label?: string) => void;
  select: (track: string | null, region?: string | null) => void;
  setSelNotes: (ids: number[]) => void;
  setView: (v: Partial<Pick<StudioState, 'snap' | 'zoom' | 'panel' | 'showAutomation'>>) => void;
  markSaved: () => void;
}

let lastMerge = '';
let lastMergeAt = 0;

function loadAutosave(): Project {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (raw) return migrateProject(JSON.parse(raw));
  } catch { /* corrupt or missing: start fresh */ }
  return blankProject();
}

export const useStudio = create<StudioState>((set, get) => ({
  project: loadAutosave(),
  past: [],
  future: [],
  lastLabel: '',
  selTrack: null,
  selRegion: null,
  selNotes: [],
  snap: '1/4',
  zoom: 28,
  panel: 'editor',
  showAutomation: false,
  dirty: false,
  savedAt: 0,

  edit: (label, fn, merge) => {
    const s = get();
    // a guide vocal goes on singing the tune when the tune changes (3.0, Phase 16)
    const next = followTune(s.project, fn(s.project));
    if (next === s.project) return;
    const stamped = { ...next, updatedAt: Date.now() };
    const now = Date.now();
    const merging = !!merge && merge === lastMerge && now - lastMergeAt < 1500;
    lastMerge = merge ?? '';
    lastMergeAt = now;
    const past = merging ? s.past : [...s.past, s.project].slice(-UNDO_LIMIT);
    set({ project: stamped, past, future: [], lastLabel: label, dirty: true });
  },
  amend: (fn) => {
    const s = get();
    const next = fn(s.project);
    if (next !== s.project) set({ project: next, dirty: true });
  },
  undo: () => {
    const s = get();
    const prev = s.past[s.past.length - 1];
    if (!prev) return;
    lastMerge = '';
    set({ project: prev, past: s.past.slice(0, -1), future: [s.project, ...s.future].slice(0, UNDO_LIMIT), dirty: true, ...keepSelection(prev, s) });
  },
  redo: () => {
    const s = get();
    const next = s.future[0];
    if (!next) return;
    lastMerge = '';
    set({ project: next, future: s.future.slice(1), past: [...s.past, s.project].slice(-UNDO_LIMIT), dirty: true, ...keepSelection(next, s) });
  },
  load: (p, label = 'Open project') => {
    const s = get();
    lastMerge = '';
    set({
      project: p, past: [...s.past, s.project].slice(-UNDO_LIMIT), future: [], lastLabel: label, dirty: false,
      selTrack: p.tracks[0]?.id ?? null, selRegion: null, selNotes: [],
    });
  },
  select: (track, region = null) => set({ selTrack: track, selRegion: region, selNotes: [] }),
  setSelNotes: (ids) => set({ selNotes: ids }),
  setView: (v) => set(v),
  markSaved: () => set({ dirty: false, savedAt: Date.now() }),
}));

function keepSelection(p: Project, s: StudioState): Partial<StudioState> {
  const tr = p.tracks.find((t) => t.id === s.selTrack);
  const rg = tr?.regions.find((r) => r.id === s.selRegion);
  return { selTrack: tr ? tr.id : p.tracks[0]?.id ?? null, selRegion: rg ? rg.id : null, selNotes: rg ? s.selNotes : [] };
}

// autosave (debounced) to localStorage; audio stays in IndexedDB, only references are stored here
let saveTimer: ReturnType<typeof setTimeout> | null = null;
useStudio.subscribe((s, prev) => {
  if (s.project === prev.project) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(projectForFile(s.project))); } catch { /* quota: keep working in memory */ }
  }, 600);
});

// ------------------------------------------------------------------------------------------------ edit helpers

export function updateTrack(p: Project, id: string, fn: (t: Track) => Track): Project {
  return { ...p, tracks: p.tracks.map((t) => (t.id === id ? fn(t) : t)) };
}

export function updateRegion(p: Project, trackId: string, regionId: string, fn: (r: Region) => Region): Project {
  return updateTrack(p, trackId, (t) => ({ ...t, regions: t.regions.map((r) => (r.id === regionId ? fn(r) : r)) }));
}

export function findRegion(p: Project, regionId: string | null): { track: Track; region: Region } | null {
  if (!regionId) return null;
  for (const track of p.tracks) for (const region of track.regions) if (region.id === regionId) return { track, region };
  return null;
}

/** Split a region at an absolute beat; notes/hits move to the half they start in. Use splitRegionAt for audio. */
export function splitRegion(r: Region, at: number): [Region, Region] | null {
  const local = at - r.start;
  if (local <= 0.01 || local >= r.length - 0.01) return null;
  const a: Region = { ...r, length: local };
  const b: Region = { ...r, id: uid('rgn'), start: at, length: r.length - local };
  if (r.notes) { a.notes = r.notes.filter((n) => n.t < local); b.notes = r.notes.filter((n) => n.t >= local).map((n) => ({ ...n, t: n.t - local })); }
  if (r.hits) { a.hits = r.hits.filter((h) => h.t < local); b.hits = r.hits.filter((h) => h.t >= local).map((h) => ({ ...h, t: h.t - local })); }
  return [a, b];
}

/** Like splitRegion, but corrects the audio offset for tempo. */
export function splitRegionAt(p: Project, r: Region, at: number): [Region, Region] | null {
  const res = splitRegion(r, at);
  if (!res) return null;
  if (r.audio) res[1].audio = { ...r.audio, offset: r.audio.offset + secondsBetween(p, r.start, at), ...(r.audio.flex ? { flex: shiftFlexStart(r.audio.flex, at - r.start) } : {}) };
  return res;
}

export function duplicateRegion(r: Region, start: number): Region {
  return JSON.parse(JSON.stringify({ ...r, id: uid('rgn'), start })) as Region;
}

export function snapBeat(p: Project, beat: number, snap: Snap): number {
  if (SNAP_BEATS[snap] === -1) {
    // bar lines follow the meter map
    const b = meterOf(p).barAt(Math.max(0, beat));
    const next = b.beat + b.beats;
    return beat - b.beat <= next - beat ? b.beat : next;
  }
  const step = SNAP_BEATS[snap];
  if (!step) return Math.max(0, beat);
  return Math.max(0, Math.round(beat / step) * step);
}

export function snapStep(p: Project, snap: Snap): number {
  const step = SNAP_BEATS[snap];
  return step === -1 ? p.timeSig.num * (4 / p.timeSig.den) : step || 1 / 64;
}
