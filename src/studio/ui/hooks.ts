// Glue between the Studio store, the audio engine and React.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { player } from '../../engine/player';
import { studioEngine } from '../engine';
import { useStudio } from '../store';
import { liveSongChanged } from './liveStore';

let wired = false;
/** Keep the engine on the latest project, and never let the song player and the Studio play at once. */
export function wireEngine(): void {
  if (wired) return;
  wired = true;
  studioEngine.setProject(useStudio.getState().project);
  // (while live loops play, the engine plays a project made from the song)
  useStudio.subscribe((s, prev) => { if (s.project !== prev.project && !liveSongChanged(s.project, prev.project)) studioEngine.setProject(s.project); });
  player.onChange(() => { if (player.playing && studioEngine.playing) studioEngine.pause(); });
  studioEngine.onChange(() => { if (studioEngine.playing && player.playing) player.pause(); });
}

// bumped on every engine event; registered at module load so it runs before React's listeners
let engineVer = 0;
studioEngine.onChange(() => { engineVer++; });

/** Engine state that changes rarely (playing, recording, monitoring). */
export function useEngineState(): { playing: boolean; recording: boolean; monitoring: boolean; preparing: [number, number] | null } {
  useSyncExternalStore((fn) => studioEngine.onChange(fn), () => engineVer);
  return { playing: studioEngine.playing, recording: !!studioEngine.recording, monitoring: !!studioEngine.monitor, preparing: studioEngine.preparing };
}

/** Playhead in beats, updated every animation frame while playing. */
export function usePosition(): number {
  const [pos, setPos] = useState(studioEngine.position);
  useEffect(() => {
    let raf = 0;
    const loop = () => { setPos(studioEngine.position); raf = requestAnimationFrame(loop); };
    const off = studioEngine.onChange(() => { setPos(studioEngine.position); cancelAnimationFrame(raf); if (studioEngine.playing) raf = requestAnimationFrame(loop); });
    if (studioEngine.playing) raf = requestAnimationFrame(loop);
    return () => { off(); cancelAnimationFrame(raf); };
  }, []);
  return pos;
}

/** The beat of the live loops that play, in steps of half a beat: views that show what plays need no more. -1 when none do. */
export function useLiveBeat(): number {
  const [beat, setBeat] = useState(-1);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      setBeat(studioEngine.live && studioEngine.playing ? Math.floor(studioEngine.beat * 2 + 1e-6) / 2 : -1);
      if (studioEngine.live) raf = requestAnimationFrame(loop);
    };
    const off = studioEngine.onChange(() => { cancelAnimationFrame(raf); loop(); });
    loop();
    return () => { off(); cancelAnimationFrame(raf); };
  }, []);
  return beat;
}

/** Meter levels (peak, linear) per track id and 'master', ~30 fps while playing. */
export function useLevels(): Record<string, number> {
  const [lv, setLv] = useState<Record<string, number>>({});
  useEffect(() => {
    let raf = 0, last = 0;
    const hold: Record<string, number> = {};
    const loop = (t: number) => {
      if (t - last > 33) {
        last = t;
        const now = studioEngine.levels();
        for (const k of Object.keys(now)) hold[k] = Math.max(now[k], (hold[k] ?? 0) * 0.86);
        for (const k of Object.keys(hold)) if (!(k in now)) hold[k] *= 0.8;
        setLv({ ...hold });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return lv;
}

export const dbOf = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
