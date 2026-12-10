// Composing helpers on top of the generator:
//   - ideas: several takes of the same settings (different seeds) share one structure, tempo and key, so
//     their sections line up in time. A song can take each section from a different take ("hook from
//     idea B, verse from idea A"). The recipe is just seeds + picks, so the mix reproduces exactly.
//   - restyle: the same melody arranged in another style (same seed, melody settings and melody feel;
//     new instruments, drums, harmony and tempo).
import { generateSong, paramsForStyle, type GenParams } from './arrange';
import { STYLE_PHRASING } from './phrasing';
import type { StyleId } from './styles';
import type { Hit, NoteEv, Song, TrackData } from './types';

export type IdeaRecipe = NonNullable<GenParams['ideas']>;

const inWin = (t: number, a: number, b: number) => t >= a - 1e-6 && t < b - 1e-6;

/** Take each section from the song chosen for it. All songs must come from the same settings (only the seed differs). */
export function spliceSongs(songs: Song[], pick: number[]): Song {
  const base = songs[0];
  const pickFor = (i: number) => {
    const k = pick[i] ?? 0;
    return songs[k] && songs[k].sections.length === base.sections.length ? k : 0;
  };
  const tracks: TrackData[] = base.tracks.map((tr) => ({ ...tr, notes: [] as NoteEv[] }));
  const hits: Hit[] = [];
  base.sections.forEach((sec, i) => {
    const src = songs[pickFor(i)];
    for (const tr of tracks) {
      const from = src.tracks.find((x) => x.id === tr.id);
      if (from) tr.notes.push(...from.notes.filter((n) => inWin(n.t, sec.start, sec.end)).map((n) => ({ ...n, g: n.g ? { ...n.g } : undefined })));
    }
    hits.push(...src.hits.filter((h) => inWin(h.t, sec.start, sec.end)).map((h) => ({ ...h })));
  });
  for (const tr of tracks) tr.notes.sort((a, b) => a.t - b.t);
  hits.sort((a, b) => a.t - b.t);
  const letters = pick.map((k) => String.fromCharCode(65 + (k ?? 0)));
  return { ...base, tracks, hits, title: `${base.title} (mix ${[...new Set(letters)].join('+')})` };
}

/** Build a song, honouring an idea recipe when there is one. */
export function buildSong(p: GenParams): Song {
  const { ideas, ...rest } = p;
  if (!ideas || ideas.seeds.length < 2) return generateSong(rest);
  return spliceSongs(ideas.seeds.map((seed) => generateSong({ ...rest, seed })), ideas.pick);
}

/** Section groups by name, so "use idea B for the Pallavi" covers every Pallavi. */
export function sectionGroups(song: Song): { name: string; indexes: number[] }[] {
  const out: { name: string; indexes: number[] }[] = [];
  song.sections.forEach((s, i) => {
    const g = out.find((x) => x.name === s.name);
    if (g) g.indexes.push(i); else out.push({ name: s.name, indexes: [i] });
  });
  return out;
}

/**
 * The same melody arranged in another style. Everything that shapes the lead line is carried over
 * (seed, generator version, melody feel, density, register, rhythm cycle, structure, hook settings);
 * everything else comes from the new style.
 */
export function restyleParams(p: GenParams, style: StyleId): GenParams {
  const fresh = paramsForStyle(style, { ragaId: p.ragaId, tonicPc: p.tonicPc, tonicOctave: p.tonicOctave, seed: p.seed });
  const genVersion = p.genVersion ?? 1;
  return {
    ...fresh,
    genVersion,
    phrasing: genVersion >= 2 ? p.phrasing ?? STYLE_PHRASING[p.style] : undefined,
    density: p.density, register: p.register, tala: p.tala, structure: p.structure, plan: p.plan,
    catchy: p.catchy, signature: p.signature, motifRepeat: p.motifRepeat, tihaiEnd: p.tihaiEnd,
    ideas: p.ideas,
    title: undefined,
  };
}
