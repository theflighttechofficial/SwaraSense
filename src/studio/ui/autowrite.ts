// Writing automation from the mixer while the song plays (3.0, Phase 10). In Touch or Latch, moving a track's control
// during playback writes points at the playhead instead of changing the control's setting; each gesture is one undo
// step. Touch lets go 0.4 s after the last move (the lane glides back to what it was); Latch holds the last value
// until playback stops. Read (the default) plays lanes and writes nothing.
import { create } from 'zustand';
import { studioEngine } from '../engine';
import { useStudio, updateTrack } from '../store';
import { endLatch, endTouch, writePoint, type WriteMode, type WriteState } from '../mix/autorec';
import { paramById } from '../mix/registry';

const KEY = 'swarasense-auto-write';

export const useWriteMode = create<{ mode: WriteMode; setMode: (m: WriteMode) => void; live: Record<string, number> }>((set) => ({
  /** the value being written now, per `trackId|param`, so the control shows it */
  live: {},
  mode: (() => { try { const v = localStorage.getItem(KEY); return v === 'touch' || v === 'latch' ? v : 'read'; } catch { return 'read'; } })(),
  setMode: (mode) => { try { localStorage.setItem(KEY, mode); } catch { /* private mode */ } set({ mode }); },
}));

interface Gesture { st: WriteState; timer: ReturnType<typeof setTimeout> | null; merge: string; label: string; fallback: number }
const gestures = new Map<string, Gesture>();
let lastBeat = 0;
let watching = false;

function dropLive(keys: string[]) {
  const live = { ...useWriteMode.getState().live };
  for (const k of keys) delete live[k];
  useWriteMode.setState({ live });
}

/** The value a track control shows: the one being written, if any, else its setting. */
export function liveValue(trackId: string, param: string, setting: number): number {
  return useWriteMode.getState().live[`${trackId}|${param}`] ?? setting;
}

function setLane(trackId: string, param: string, label: string, merge: string, fn: (lane: { t: number; v: number }[]) => { t: number; v: number }[]) {
  useStudio.getState().edit(`Write automation: ${label}`, (p) => updateTrack(p, trackId, (tr) => ({ ...tr, automation: { ...tr.automation, [param]: fn(tr.automation[param] ?? []) } })), merge);
}

function release(key: string) {
  const g = gestures.get(key);
  if (!g) return;
  gestures.delete(key);
  dropLive([key]);
  const [trackId, param] = key.split('|');
  setLane(trackId, param, g.label, g.merge, (lane) => endTouch(lane, g.st, lastBeat, g.fallback));
}

/** When playback stops, latched lanes hold their last value up to where it stopped. */
function watchStop() {
  if (watching) return;
  watching = true;
  const tick = setInterval(() => { if (studioEngine.playing && !studioEngine.live) lastBeat = studioEngine.position; }, 50);
  const off = studioEngine.onChange(() => {
    if (studioEngine.playing) return;
    // stop listening first: ending the gestures edits the project, which notifies again
    off();
    clearInterval(tick);
    watching = false;
    const ended = [...gestures];
    gestures.clear();
    dropLive(ended.map(([k]) => k));
    for (const [key, g] of ended) {
      if (g.timer) clearTimeout(g.timer);
      const [trackId, param] = key.split('|');
      setLane(trackId, param, g.label, g.merge, (lane) => endLatch(lane, g.st, lastBeat));
    }
  });
}

/**
 * A track control moved to `value`. While playing in Touch or Latch this writes automation for `param` and returns
 * true; otherwise it returns false and the caller changes the setting as usual.
 */
export function writeAutomation(trackId: string, param: string, value: number): boolean {
  const mode = useWriteMode.getState().mode;
  if (mode === 'read' || !studioEngine.playing || studioEngine.live) return false; // (live loops are not on the timeline)
  const p = useStudio.getState().project;
  const t = p.tracks.find((x) => x.id === trackId);
  if (!t) return false;
  const a = paramById(p, { kind: 'track', t }, param);
  if (!a) return false;
  const key = `${trackId}|${param}`;
  const beat = studioEngine.position;
  lastBeat = beat;
  const g = gestures.get(key);
  const lane = t.automation[param] ?? [];
  const { lane: next, st } = writePoint(lane, g?.st ?? null, beat, value, a.value);
  const merge = g?.merge ?? `aw-${key}-${Date.now()}`;
  setLane(trackId, param, a.label, merge, () => next);
  if (g?.timer) clearTimeout(g.timer);
  const timer = mode === 'touch' ? setTimeout(() => release(key), 400) : null;
  gestures.set(key, { st, timer, merge, label: a.label, fallback: a.value });
  useWriteMode.setState({ live: { ...useWriteMode.getState().live, [key]: value } });
  watchStop();
  return true;
}
