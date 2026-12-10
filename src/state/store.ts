// App state (Zustand) with light persistence in localStorage.
import { create } from 'zustand';
import type { Script } from '../theory/swaras';
import type { AnalysisResult } from '../analysis/analyze';
import type { Quality } from '../analysis/features';
import { GEN_VERSION, paramsForStyle, type GenParams } from '../generate/arrange';
import type { Song } from '../generate/types';
import { randomSeed } from '../generate/rng';
import { blocksFromTemplate, type StudioBlock } from '../generate/tamil';
import type { StyleId } from '../generate/styles';

export type Tab = 'identify' | 'create' | 'compose' | 'tamil' | 'studio' | 'ragas' | 'live' | 'practice' | 'settings';
export type Theme = 'system' | 'dark' | 'light';

export interface Settings {
  script: Script;
  showVariant: boolean;
  pitchNames: 'western' | 'kattai' | 'both';
  a4: number;
  theme: Theme;
  volume: number;
  quality: Quality;
  includeRare: boolean;
  midiBend: boolean;
  wavRate: 44100 | 22050;
  /** First-run welcome tour has been completed or skipped. */
  seenIntro: boolean;
  /** Screens whose "How this works" box the user has closed. */
  tipsHidden: string[];
  /** Sidebar shows icons only. */
  navCompact: boolean;
  /** Animations and smooth transitions. */
  motion: boolean;
}

/** Tamil 2020s studio: chosen vibe, raga, song structure, lyric sheet and the hook seed the user liked. */
export interface TamilState {
  vibe: StyleId;
  ragaId: string;
  blocks: StudioBlock[];
  lyrics: string;
  seed: number;
  bpm: number | null;
  template: string;
  catchy: boolean;
  title: string;
  /** Melody generator version for this seed (1 = before 2.0.0-preview.4). */
  genVersion?: number;
}

export interface AnalysisState {
  fileName: string;
  duration: number;
  status: 'idle' | 'decoding' | 'ready' | 'analyzing' | 'done' | 'error';
  progress: number;
  stage: string;
  error: string;
  region: [number, number] | null;
  result: AnalysisResult | null;
  /** Sa chosen by the user after analysis (null = automatic). */
  tonicOverride: number | null;
  peaks: number[]; // waveform overview
}

export interface ComposeState {
  text: string;
  unit: number;
  loops: number;
}

/** One finished identification, kept so the user can look back at earlier songs. */
export interface HistoryEntry {
  id: number;
  at: number; // epoch ms
  fileName: string;
  ragaId: string;
  tonicPc: number;
  prob: number;
  others: { ragaId: string; prob: number }[];
}

export interface PracticeState {
  /** Seconds practised per local day, keyed YYYY-MM-DD. */
  log: Record<string, number>;
  goalMin: number;
  bestQuiz: number;
}

export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface Toast { id: number; text: string; kind: 'info' | 'error' | 'ok' }

interface Store {
  tab: Tab;
  settings: Settings;
  ragaId: string;
  tonicPc: number;
  tonicOctave: number;
  gen: GenParams;
  song: Song | null;
  songSource: 'create' | 'compose' | 'tamil' | null;
  compose: ComposeState;
  analysis: AnalysisState;
  libraryRaga: string | null;
  favorites: string[];
  recent: string[];
  history: HistoryEntry[];
  practice: PracticeState;
  tamil: TamilState;
  shortcutsOpen: boolean;
  introOpen: boolean;
  helpOpen: string | null; // null = closed, otherwise a glossary key to highlight ('' = top)
  wizardOpen: boolean;
  toasts: Toast[];
  setTab: (t: Tab) => void;
  setSettings: (p: Partial<Settings>) => void;
  setRaga: (id: string) => void;
  setTonic: (pc: number, octave?: number) => void;
  setGen: (p: Partial<GenParams>) => void;
  setSong: (s: Song | null, source?: 'create' | 'compose' | 'tamil') => void;
  setCompose: (p: Partial<ComposeState>) => void;
  setAnalysis: (p: Partial<AnalysisState>) => void;
  openRaga: (id: string | null) => void;
  toggleFavorite: (id: string) => void;
  addHistory: (e: Omit<HistoryEntry, 'id' | 'at'>) => void;
  removeHistory: (id: number) => void;
  clearHistory: () => void;
  addPractice: (seconds: number) => void;
  setPractice: (p: Partial<PracticeState>) => void;
  setTamil: (p: Partial<TamilState>) => void;
  setShortcutsOpen: (v: boolean) => void;
  setIntroOpen: (v: boolean) => void;
  setHelpOpen: (v: string | null) => void;
  setWizardOpen: (v: boolean) => void;
  restoreBackup: (data: Partial<Persisted>) => void;
  toast: (text: string, kind?: Toast['kind']) => void;
  dismiss: (id: number) => void;
}

export const STORAGE_KEY = 'swarasense.v1';
const LEGACY_KEY = 'ragalens.v1'; // settings saved before the app was renamed

export type Persisted = Pick<Store, 'settings' | 'ragaId' | 'tonicPc' | 'tonicOctave' | 'gen' | 'compose' | 'favorites' | 'recent' | 'history' | 'practice' | 'tamil'>;

function load(): Partial<Persisted> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function persistedSnapshot(s: Store): Persisted {
  return { settings: s.settings, ragaId: s.ragaId, tonicPc: s.tonicPc, tonicOctave: s.tonicOctave, gen: s.gen, compose: s.compose, favorites: s.favorites, recent: s.recent, history: s.history, practice: s.practice, tamil: s.tamil };
}

const saved = load();

const defaultSettings: Settings = {
  script: 'latin',
  showVariant: true,
  pitchNames: 'both',
  a4: 440,
  theme: 'system',
  volume: 0.85,
  quality: 'balanced',
  includeRare: true,
  midiBend: true,
  wavRate: 44100,
  seenIntro: false,
  tipsHidden: [],
  navCompact: false,
  motion: true,
};

const defaultCompose: ComposeState = {
  text: "# Pallavi\nS , R G | P , D P | G R S , | _ ; , ||\nG P D S' | D P G R | S R G , | _ ; , ||",
  unit: 0.5,
  loops: 2,
};

export const useStore = create<Store>((set) => ({
  tab: 'identify',
  settings: { ...defaultSettings, ...(saved.settings ?? {}) },
  ragaId: saved.ragaId ?? 'kalyani',
  tonicPc: saved.tonicPc ?? 1,
  tonicOctave: saved.tonicOctave ?? 4,
  // Settings saved before generator version 2 keep version 1 so their seed still gives the same take.
  gen: { ...paramsForStyle('film80s', { ragaId: saved.ragaId ?? 'kalyani', tonicPc: saved.tonicPc ?? 1, seed: randomSeed() }), ...(saved.gen ? { genVersion: 1, ...saved.gen } : {}) },
  song: null,
  songSource: null,
  compose: { ...defaultCompose, ...(saved.compose ?? {}) },
  analysis: { fileName: '', duration: 0, status: 'idle', progress: 0, stage: '', error: '', region: null, result: null, tonicOverride: null, peaks: [] },
  libraryRaga: null,
  favorites: Array.isArray(saved.favorites) ? saved.favorites : [],
  recent: Array.isArray(saved.recent) ? saved.recent : [],
  history: Array.isArray(saved.history) ? saved.history : [],
  practice: { log: {}, goalMin: 15, bestQuiz: 0, ...(saved.practice ?? {}) },
  tamil: { vibe: 'tKuthu', ragaId: 'harikambhoji', blocks: blocksFromTemplate('banger'), lyrics: '', seed: randomSeed(), bpm: null, template: 'banger', catchy: true, title: '', genVersion: GEN_VERSION, ...(saved.tamil ? { genVersion: 1, ...saved.tamil } : {}) },
  shortcutsOpen: false,
  introOpen: !(saved.settings?.seenIntro ?? false),
  helpOpen: null,
  wizardOpen: false,
  toasts: [],
  setTab: (tab) => set({ tab }),
  setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
  setRaga: (ragaId) => set((s) => ({ ragaId, gen: { ...s.gen, ragaId, title: undefined } })),
  setTonic: (tonicPc, octave) => set((s) => ({ tonicPc, tonicOctave: octave ?? s.tonicOctave, gen: { ...s.gen, tonicPc, tonicOctave: octave ?? s.tonicOctave } })),
  setGen: (p) => set((s) => ({ gen: { ...s.gen, ...p } })),
  setSong: (song, source) => set({ song, songSource: source ?? null }),
  setCompose: (p) => set((s) => ({ compose: { ...s.compose, ...p } })),
  setAnalysis: (p) => set((s) => ({ analysis: { ...s.analysis, ...p } })),
  openRaga: (libraryRaga) => set((s) => ({ libraryRaga, recent: libraryRaga ? [libraryRaga, ...s.recent.filter((r) => r !== libraryRaga)].slice(0, 12) : s.recent })),
  toggleFavorite: (id) => set((s) => ({ favorites: s.favorites.includes(id) ? s.favorites.filter((f) => f !== id) : [id, ...s.favorites] })),
  addHistory: (e) => set((s) => ({ history: [{ ...e, id: Date.now() + Math.random(), at: Date.now() }, ...s.history].slice(0, 60) })),
  removeHistory: (id) => set((s) => ({ history: s.history.filter((h) => h.id !== id) })),
  clearHistory: () => set({ history: [] }),
  addPractice: (seconds) => set((s) => {
    const k = dayKey();
    return { practice: { ...s.practice, log: { ...s.practice.log, [k]: (s.practice.log[k] ?? 0) + seconds } } };
  }),
  setPractice: (p) => set((s) => ({ practice: { ...s.practice, ...p } })),
  setTamil: (p) => set((s) => ({ tamil: { ...s.tamil, ...p } })),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  setIntroOpen: (introOpen) => set((s) => ({ introOpen, settings: introOpen ? s.settings : { ...s.settings, seenIntro: true } })),
  setHelpOpen: (helpOpen) => set({ helpOpen }),
  setWizardOpen: (wizardOpen) => set({ wizardOpen }),
  restoreBackup: (d) => set((s) => ({
    settings: { ...s.settings, ...(d.settings ?? {}) },
    ragaId: d.ragaId ?? s.ragaId,
    tonicPc: d.tonicPc ?? s.tonicPc,
    tonicOctave: d.tonicOctave ?? s.tonicOctave,
    gen: d.gen ? { ...s.gen, genVersion: 1, ...d.gen } : s.gen,
    compose: d.compose ? { ...s.compose, ...d.compose } : s.compose,
    favorites: Array.isArray(d.favorites) ? d.favorites : s.favorites,
    recent: Array.isArray(d.recent) ? d.recent : s.recent,
    history: Array.isArray(d.history) ? d.history : s.history,
    practice: d.practice ? { ...s.practice, ...d.practice } : s.practice,
    tamil: d.tamil ? { ...s.tamil, genVersion: 1, ...d.tamil } : s.tamil,
  })),
  toast: (text, kind = 'info') => {
    const id = Date.now() + Math.random();
    set((s) => ({ toasts: [...s.toasts, { id, text, kind }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 6000 : 3500);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

let timer: ReturnType<typeof setTimeout> | null = null;
useStore.subscribe((s) => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persistedSnapshot(s)));
    } catch { /* storage unavailable */ }
  }, 400);
});
