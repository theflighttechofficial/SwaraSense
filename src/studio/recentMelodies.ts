// The user's recent songs for the novelty score (FEATURES.md F6.5): the lead line's pitches of the last 10 projects
// the user wrote parts in, kept only on this device (localStorage). Nothing else is ever compared with.
const KEY = 'swarasense.recentMelodies.v1';
export const RECENT_MAX = 10;
/** pitches kept per song: plenty for 4-note figures, small enough for localStorage */
export const PITCH_MAX = 1024;

interface Entry { id: string; p: number[] }

function load(): Entry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((e): e is Entry => !!e && typeof (e as Entry).id === 'string' && Array.isArray((e as Entry).p) && (e as Entry).p.every((x) => Number.isFinite(x))).slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

/** Lead lines of the user's recent songs (newest first), leaving out the project being worked on. */
export function recentMelodies(exceptProjectId?: string): number[][] {
  return load().filter((e) => e.id !== exceptProjectId).map((e) => e.p);
}

/** Remembers a project's lead line (newest first, at most RECENT_MAX songs). */
export function rememberMelody(projectId: string, pitches: readonly number[]): void {
  if (pitches.length < 4) return;
  const next = [{ id: projectId, p: pitches.slice(0, PITCH_MAX).map((x) => Math.round(x)) }, ...load().filter((e) => e.id !== projectId)].slice(0, RECENT_MAX);
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full or blocked: novelty then compares candidates only */ }
}

/** Forgets every remembered song. */
export function clearRecentMelodies(): void {
  try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ }
}
