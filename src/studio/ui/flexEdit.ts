// Helpers for editing a region's audio processing (3.0, Phase 9), shared by the audio editor's panels.
import { isProcessed, recipeKey, type AudioFlex } from '../audio/warp';
import type { AudioClipRef, Project, Region, Track } from '../model';
import { useStudio, updateRegion } from '../store';

/** Drop empty settings, so a clip with nothing left to do plays its original recording again. */
export function cleanFlex(f: AudioFlex): AudioFlex | undefined {
  const out: AudioFlex = {};
  if (f.semis) out.semis = Math.max(-24, Math.min(24, f.semis));
  if (f.formant) out.formant = true;
  if (f.warp?.length && f.bpm) { out.warp = f.warp; out.bpm = f.bpm; }
  if (f.notes?.length) out.notes = f.notes;
  return Object.keys(out).length ? out : undefined;
}

/** Edit a region's flex settings (and its offset) as one undo step. */
export function useFlexEdit(track: Track, region: Region) {
  const { edit } = useStudio();
  return (label: string, fn: (f: AudioFlex, a: AudioClipRef) => { flex: AudioFlex; offset?: number }, merge?: string) =>
    edit(label, (p) => updateRegion(p, track.id, region.id, (r) => {
      const a = r.audio!;
      const res = fn(a.flex ?? {}, a);
      const flex = cleanFlex(res.flex);
      const out: AudioClipRef = { ...a, ...(res.offset !== undefined ? { offset: Math.max(0, res.offset) } : {}) };
      if (flex) out.flex = flex; else delete out.flex;
      return { ...r, audio: out };
    }), merge);
}

export function bakeState(p: Project, r: Region): 'none' | 'ready' | 'stale' {
  const a = r.audio;
  if (!a || !isProcessed(a)) return a?.src && a.clipId !== a.src.clipId ? 'stale' : 'none';
  if (!a.baked && a.tune && !a.flex) return 'ready';
  return a.baked === recipeKey(p, r, a) ? 'ready' : 'stale';
}

