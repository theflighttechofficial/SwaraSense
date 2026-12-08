// Offline rendering to WAV (the same synthesis as live playback, faster than real time).
import type { Song } from '../generate/types';
import { buildEvents, createGraph, scheduleEvent, songSeconds } from './graph';

export async function renderSong(song: Song, opts: { sampleRate?: number; onProgress?: (f: number) => void; maxSeconds?: number } = {}): Promise<AudioBuffer> {
  const sr = opts.sampleRate ?? 44100;
  const total = Math.min(songSeconds(song) + 3.5, opts.maxSeconds ?? Infinity);
  const OAC: typeof OfflineAudioContext = (globalThis as any).OfflineAudioContext || (globalThis as any).webkitOfflineAudioContext;
  const ctx = new OAC(2, Math.ceil(total * sr), sr);
  const g = createGraph(ctx, song);
  const events = buildEvents(song);
  const spb = 60 / song.bpm;
  let cursor = 0;
  const scheduleUntil = (sec: number) => {
    while (cursor < events.length && events[cursor].t * spb < sec) {
      scheduleEvent(g, song, events[cursor], events[cursor].t * spb);
      cursor++;
    }
  };
  const step = 4;
  let incremental = false;
  if (typeof (ctx as any).suspend === 'function' && total > step * 2) {
    try {
      let at = step;
      const onSuspend = () => {
        scheduleUntil(at + step + 1);
        opts.onProgress?.(Math.min(0.99, at / total));
        at += step;
        if (at < total - 1) {
          ctx.suspend(at).then(onSuspend, () => scheduleUntil(Infinity));
        }
        void ctx.resume();
      };
      // must be registered before rendering starts; resolves when rendering reaches `at`
      ctx.suspend(at).then(onSuspend, () => scheduleUntil(Infinity));
      scheduleUntil(step + 1);
      incremental = true;
    } catch {
      incremental = false;
    }
  }
  if (!incremental) scheduleUntil(Infinity);
  const buf = await ctx.startRendering();
  opts.onProgress?.(1);
  return buf;
}
