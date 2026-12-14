// Composition jobs: write parts for several tracks in one go (the Studio's "Write all parts", the worker, the
// benchmark). Tune-writing players go first, so a counter-melody can answer the melody just written.
import type { MusicalContext } from './context';
import { composePart } from './levels';
import type { PlayerSettings, TrackPart } from './part';
import { regenerateRange } from './regen';

export interface ComposeJob {
  /** the caller's id (a track id) */
  id: string;
  settings: PlayerSettings;
  /** only rewrite [from, to) of `old` */
  range?: { from: number; to: number };
  old?: TrackPart;
}

export interface ComposeResult { id: string; part: TrackPart }

const ORDER: Record<string, number> = { melody: 0, hook: 1 };

/**
 * Runs jobs in a fixed order (melody and hook first, then the rest in the order given). When the context has no
 * melody guide, the first melody written becomes the guide for the parts after it.
 */
export function runJobs(ctx: MusicalContext, jobs: readonly ComposeJob[]): ComposeResult[] {
  const order = jobs.map((j, i) => ({ j, i })).sort((a, b) => (ORDER[a.j.settings.composer] ?? 9) - (ORDER[b.j.settings.composer] ?? 9) || a.i - b.i);
  let c = ctx;
  const out: ComposeResult[] = new Array(jobs.length);
  for (const { j, i } of order) {
    const part = j.range && j.old ? regenerateRange(c, j.settings, j.old, j.range.from, j.range.to) : composePart(c, j.settings);
    out[i] = { id: j.id, part };
    if (j.settings.composer === 'melody' && !c.melodyGuide?.length) c = { ...c, melodyGuide: part.notes.map(({ t, d, p, v }) => ({ t, d, p, v })) };
  }
  return out;
}
