// Non-destructive audio processing for audio regions (3.0, Phase 9). The untouched recording stays in
// `audio.src.clipId`; auto-tune, Flex-Pitch note edits, pitch shift and tempo follow are applied to it in that order
// and the result is stored as a new clip in `audio.clipId`, with `audio.baked` = the recipe key it was made with.
// Playback and the offline render both play that stored clip.
import { autotuneChannels } from '../tune';
import { cacheBuffer, loadBuffer, peaksOf, putClip } from '../clips';
import { encodeWavPcm } from '../exporter';
import { uid, type AudioClipRef, type Project, type Region } from '../model';
import { getRaga } from '../../theory/ragas';
import { follows, isProcessed, recipeKey, timeMap } from './warp';
import { renderStretch } from './stretch';
import { applyFlexNotes } from './flexapply';

type Yield = () => Promise<void>;
const noYield: Yield = async () => {};

/** Regions whose stored clip no longer matches their processing (a tempo change, a new pitch, an edit). */
export function staleAudio(p: Project): { track: string; region: string }[] {
  const out: { track: string; region: string }[] = [];
  for (const t of p.tracks) for (const r of t.regions) {
    const a = r.audio;
    if (!a) continue;
    // a clip auto-tuned by 2.0.0-preview.4 has no recipe key; its tuned clip is already right
    if (!a.baked && a.tune && !a.flex) continue;
    if (isProcessed(a) ? a.baked !== recipeKey(p, r, a) : !!a.src && a.clipId !== a.src.clipId) out.push({ track: t.id, region: r.id });
  }
  return out;
}

/**
 * Process one region's audio from its source recording. Returns the new clip reference (the caller writes it into
 * the project), or null when the source recording is missing (the region keeps the clip it has).
 */
export async function processRegionAudio(p: Project, r: Region, ctx: BaseAudioContext, yieldFn: Yield = noYield): Promise<AudioClipRef | null> {
  const a = r.audio;
  if (!a) return null;
  const srcId = a.src?.clipId ?? a.clipId;
  if (!isProcessed(a)) {
    if (!a.src) return a;
    // nothing left to apply: play the source again
    const buf = await loadBuffer(srcId, ctx);
    const { src, baked, ...rest } = a;
    void src; void baked;
    return { ...rest, clipId: srcId, duration: buf?.duration ?? a.duration, ...(buf ? { peaks: peaksOf(buf, 800) } : {}) };
  }
  const buf = await loadBuffer(srcId, ctx);
  if (!buf) return null;
  const sr = buf.sampleRate;
  let chans: Float32Array[] = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c).slice());
  if (a.tune) {
    const pcs = a.tune.scale === 'raga' ? getRaga(a.tune.ragaId).notes : null;
    chans = (await autotuneChannels(chans, sr, a.tune, a.tune.tonicMidi, pcs, yieldFn)).out;
  }
  if (a.flex?.notes?.length) chans = await applyFlexNotes(chans, sr, a.flex.notes, yieldFn);
  let offset = a.offset;
  const f = a.flex ?? {};
  if (follows(f) || f.semis) {
    const map = follows(f)
      ? timeMap(p, r, f, buf.duration)
      : { segments: [{ o: 0, i: 0, rate: 1 }], length: buf.duration, atRegionStart: a.offset };
    chans = await renderStretch(chans, sr, map.segments, map.length, { semis: f.semis ?? 0, formant: f.formant });
    offset = Math.max(0, map.atRegionStart);
  }
  const id = uid('clip');
  await putClip(id, encodeWavPcm(chans, sr, { bits: 24 }));
  const out = ctx.createBuffer(chans.length, chans[0].length, sr);
  chans.forEach((d, c) => out.getChannelData(c).set(d));
  cacheBuffer(id, out);
  return {
    ...a, clipId: id, offset, duration: out.duration, peaks: peaksOf(out, 800),
    src: { clipId: srcId, ratio: 1, semis: 0 }, baked: recipeKey(p, r, { ...a, src: { clipId: srcId, ratio: 1, semis: 0 } }),
  };
}

/** Bring every stale region up to date; returns the updated project (the same object when nothing changed). */
export async function processStaleAudio(p: Project, ctx: BaseAudioContext, yieldFn: Yield = noYield, onRegion?: (done: number, total: number) => void): Promise<Project> {
  const stale = staleAudio(p);
  let q = p;
  let done = 0;
  for (const s of stale) {
    const t = q.tracks.find((x) => x.id === s.track);
    const r = t?.regions.find((x) => x.id === s.region);
    if (!t || !r) continue;
    const a = await processRegionAudio(q, r, ctx, yieldFn).catch(() => null);
    onRegion?.(++done, stale.length);
    if (!a) continue;
    q = { ...q, tracks: q.tracks.map((x) => (x.id !== t.id ? x : { ...x, regions: x.regions.map((y) => (y.id === r.id ? { ...y, audio: a } : y)) })) };
  }
  return q;
}
