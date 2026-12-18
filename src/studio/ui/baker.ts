// Keeps processed audio regions up to date in the background (3.0, Phase 9): after a tempo change, a new pitch, or a
// Flex-Pitch edit, the region's clip is baked again from its source recording. Results go into the project without
// an undo step (they follow from the edit, which has its own), and only if the region still wants that recipe.
import { useSyncExternalStore } from 'react';
import { unlockAudio } from '../../engine/context';
import { processRegionAudio, staleAudio } from '../audio/process';
import { recipeKey } from '../audio/warp';
import { useStudio } from '../store';

let running: Promise<void> | null = null;
let busy = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const yieldUi = () => new Promise<void>((r) => setTimeout(r, 0));

async function pass(): Promise<void> {
  const ctx = await unlockAudio();
  for (let guard = 0; guard < 50; guard++) {
    const p = useStudio.getState().project;
    const next = staleAudio(p)[0];
    if (!next) return;
    const r = p.tracks.find((t) => t.id === next.track)?.regions.find((x) => x.id === next.region);
    if (!r) return;
    busy++; emit();
    const a = await processRegionAudio(p, r, ctx, yieldUi).catch(() => null);
    busy--; emit();
    if (!a) return; // the source recording is missing: keep the clip the region has
    useStudio.getState().amend((q) => ({
      ...q,
      tracks: q.tracks.map((t) => (t.id !== next.track ? t : {
        ...t,
        regions: t.regions.map((x) => {
          if (x.id !== next.region || !x.audio) return x;
          // the region changed while it was baking: keep it as it is, the next pass bakes it again
          const want = a.baked ? recipeKey(q, x, { ...x.audio, src: a.src }) : undefined;
          if (a.baked && want !== a.baked) return x;
          const { clipId, offset, duration, peaks, src, baked } = a;
          const out = { ...x.audio, clipId, offset, duration, ...(peaks ? { peaks } : {}) };
          if (src) out.src = src; else delete out.src;
          if (baked) out.baked = baked; else delete out.baked;
          return { ...x, audio: out };
        }),
      })),
    }));
  }
}

/** Bake every stale region now (before an export); resolves when nothing is left to bake. */
export function bakeAll(): Promise<void> {
  if (!running) running = pass().finally(() => { running = null; });
  return running;
}

/** Start baking when the project has stale regions (call from an effect on project changes). */
export function bakeSoon(): void {
  if (staleAudio(useStudio.getState().project).length) void bakeAll().then(() => { if (staleAudio(useStudio.getState().project).length) setTimeout(bakeSoon, 50); });
}

/** Number of regions being processed right now (for a "Processing audio" note). */
export function useBaking(): number {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => busy);
}
