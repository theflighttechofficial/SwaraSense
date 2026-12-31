// Composition jobs: write parts for several tracks in one go (the Studio's "Write all parts", the worker, the
// benchmark). Tune-writing players go first, so a counter-melody can answer the melody just written.
import type { MusicalContext } from './context';
import { composeScored } from './levels';
import type { PlayerSettings, TrackPart } from './part';
import type { PersonalModel } from './personal';
import { mergeRange } from './regen';

export interface ComposeJob {
  /** the caller's id (a track id) */
  id: string;
  settings: PlayerSettings;
  /** only rewrite [from, to) of `old` */
  range?: { from: number; to: number };
  old?: TrackPart;
}

export interface JobOptions {
  /** the user's recent lead lines (pitch lists, kept on the device), for the novelty score */
  recent?: number[][];
  /** the user's own style (Phase 13) */
  personal?: PersonalModel | null;
}

export interface ComposeResult {
  id: string;
  part: TrackPart;
  /** at Expert and Creative: the chosen part's total score (0-1) and why it was chosen */
  score?: { total: number; reasons: string[] };
}

const ORDER: Record<string, number> = { melody: 0, hook: 1 };

/**
 * Runs jobs in a fixed order (melody and hook first, then the rest in the order given). When the context has no
 * melody guide, the first melody written becomes the guide for the parts after it.
 */
export function runJobs(ctx: MusicalContext, jobs: readonly ComposeJob[], o: JobOptions = {}): ComposeResult[] {
  const order = jobs.map((j, i) => ({ j, i })).sort((a, b) => (ORDER[a.j.settings.composer] ?? 9) - (ORDER[b.j.settings.composer] ?? 9) || a.i - b.i);
  let c = ctx;
  const out: ComposeResult[] = new Array(jobs.length);
  for (const { j, i } of order) {
    const tune = j.settings.composer === 'melody' || j.settings.composer === 'hook';
    const scored = composeScored(c, j.settings, { recent: tune ? o.recent : undefined, personal: o.personal });
    const part = j.range && j.old ? mergeRange(c, j.old, scored.part, j.range.from, j.range.to) : scored.part;
    out[i] = { id: j.id, part, ...(scored.eval ? { score: { total: scored.eval.total, reasons: scored.eval.reasons } } : {}) };
    if (j.settings.composer === 'melody' && !c.melodyGuide?.length) c = { ...c, melodyGuide: part.notes.map(({ t, d, p, v }) => ({ t, d, p, v })) };
  }
  return out;
}
