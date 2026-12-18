// The named gamaka library for the gamaka editor (Phase 8, FEATURES.md F8.2). Each shape is a simplified pitch curve
// in units of its width (the distance to the neighbouring swara, 200 cents for a whole step by default), with a
// glossary entry that explains it in plain words. The shapes are a starting point to edit, not a transcription of
// any one singer; their exact forms are an assumption for the developer to check.
import { gamakaCurve } from '../generate/gamaka';
import type { Gamaka, GamakaPoint, NoteEv } from '../generate/types';

export interface GamakaShape {
  id: string;
  name: string;
  /** key in src/theory/glossary.ts */
  glossary: string;
  /** points, `c` in units of the width (1 = the neighbour above, -1 = the neighbour below) */
  shape: GamakaPoint[];
}

export const GAMAKA_LIBRARY: readonly GamakaShape[] = [
  { id: 'kampita', name: 'Kampita', glossary: 'kampita', shape: [{ t: 0, c: 0 }, { t: 0.12, c: 1 }, { t: 0.26, c: 0 }, { t: 0.4, c: 1 }, { t: 0.54, c: 0 }, { t: 0.68, c: 1 }, { t: 0.82, c: 0 }, { t: 1, c: 0 }] },
  { id: 'jaru-up', name: 'Jaru (rising)', glossary: 'jaru', shape: [{ t: 0, c: -1 }, { t: 0.3, c: 0 }, { t: 1, c: 0 }] },
  { id: 'jaru-down', name: 'Jaru (falling)', glossary: 'jaru', shape: [{ t: 0, c: 1 }, { t: 0.3, c: 0 }, { t: 1, c: 0 }] },
  { id: 'nokku', name: 'Nokku', glossary: 'nokku', shape: [{ t: 0, c: 1 }, { t: 0.12, c: 0 }, { t: 1, c: 0 }] },
  { id: 'odukkal', name: 'Odukkal', glossary: 'odukkal', shape: [{ t: 0, c: 0 }, { t: 0.1, c: -1 }, { t: 0.24, c: 0 }, { t: 1, c: 0 }] },
  { id: 'orikkai', name: 'Orikkai', glossary: 'orikkai', shape: [{ t: 0, c: 0 }, { t: 0.76, c: 0 }, { t: 0.9, c: 1 }, { t: 1, c: 1 }] },
  { id: 'sphuritam', name: 'Sphuritam', glossary: 'sphuritam', shape: [{ t: 0, c: 0 }, { t: 0.08, c: -1 }, { t: 0.18, c: 0 }, { t: 1, c: 0 }] },
  { id: 'pratyahatam', name: 'Pratyahatam', glossary: 'pratyahatam', shape: [{ t: 0, c: 0 }, { t: 0.08, c: 1 }, { t: 0.18, c: 0 }, { t: 1, c: 0 }] },
  { id: 'khandippu', name: 'Khandippu', glossary: 'khandippu', shape: [{ t: 0, c: 0.25 }, { t: 0.05, c: 0 }, { t: 1, c: 0 }] },
];

export const GAMAKA_BY_ID: Record<string, GamakaShape> = Object.fromEntries(GAMAKA_LIBRARY.map((g) => [g.id, g]));

/** A library gamaka as a drawn curve `width` cents wide. */
export function libraryGamaka(id: string, width = 200): Gamaka {
  const g = GAMAKA_BY_ID[id];
  if (!g) throw new Error(`No gamaka "${id}".`);
  return { kind: 'curve', name: id, curve: g.shape.map((p) => ({ t: p.t, c: Math.round(p.c * width) })) };
}

/**
 * An older gamaka kind (slide, kampita, nokku, vibrato) as an editable curve: its own pitch curve for a note of `sec`
 * seconds, sampled at up to `points` places (each turning point is kept). The old kinds still play from their own
 * code; this is only what the editor starts from when you edit one.
 */
export function curveFromKind(g: Gamaka, p: number, sec = 1, points = 24): Gamaka {
  if (g.kind === 'curve') return g;
  const c = gamakaCurve({ t: 0, d: 1, p, v: 0.8, g } as NoteEv, sec);
  if (!c) return { kind: 'curve', curve: [{ t: 0, c: 0 }, { t: 1, c: 0 }] };
  const n = c.length - 1;
  const keep = new Set<number>([0, n]);
  for (let i = 1; i < n; i++) if ((c[i] - c[i - 1]) * (c[i + 1] - c[i]) <= 0 && c[i] !== c[i - 1]) keep.add(i); // turning points
  const step = Math.max(1, Math.floor(n / points));
  for (let i = 0; i <= n; i += step) keep.add(i);
  const idx = [...keep].sort((a, b) => a - b);
  return { kind: 'curve', name: g.kind, curve: idx.map((i) => ({ t: Math.round((i / n) * 1000) / 1000, c: Math.round(c[i]) })) };
}
