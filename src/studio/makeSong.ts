// A whole new project from a plain-language request (the 2.0 keyword parser and generator), for the assistant. A
// request for a maqam or gamelan piece goes to the players of those packs instead (Phase 15): the 2.0 generator knows
// neither their rhythms nor their sounds.
import { PROFILE_BY_ID } from '../compose/styles';
import { generateSong } from '../generate/arrange';
import { randomSeed } from '../generate/rng';
import { STYLES } from '../generate/styles';
import { getRaga } from '../theory/ragas';
import { interpret, type Understood } from './assistant';
import { projectFromProfile } from './fromProfile';
import { projectFromSong } from './fromSong';
import type { Project } from './model';

/** The words that pick a style of a world pack, most specific first; the last one of each pack is its default. */
const WORLD: { system: string; asked: RegExp; styles: [RegExp, string][] }[] = [
  { system: 'Arabic maqam', asked: /\b(arabic|arabian|maqam|taqsim|middle eastern)\b/, styles: [[/\b(dance|party|fast|sa'?idi|belly)\b/, 'maqamDance'], [/\b(taqsim|sama'?i|instrumental|classical)\b/, 'maqamSamai'], [/./, 'maqamTarab']] },
  { system: 'Gamelan', asked: /\b(gamelan|javanese)\b/, styles: [[/\b(film|bgm|cinematic|epic|trailer|score)\b/, 'gamelanFilm'], [/\b(slow|calm|soft|quiet|gentle|ketawang)\b/, 'gamelanKetawang'], [/./, 'gamelanLancaran']] },
];

/** The new project and what was understood of the request; null when nothing in it was a style, raga, tempo or instrument. */
export function songFromText(text: string, now: Pick<Project, 'ragaId' | 'tonicMidi'>, seed = randomSeed()): { project: Project; understood: Understood[] } | null {
  const r = interpret(text, { ragaId: now.ragaId, tonicPc: ((now.tonicMidi % 12) + 12) % 12, tonicOctave: Math.floor(now.tonicMidi / 12) - 1, seed });
  const t = text.toLowerCase();
  const scale = r.understood.some((u) => u.label === 'Raga') ? getRaga(r.params.ragaId) : undefined;
  const pack = WORLD.find((w) => (scale ? scale.system === w.system : w.asked.test(t)));
  if (pack) {
    const prof = PROFILE_BY_ID[pack.styles.find(([re]) => re.test(t))![1]];
    const raga = scale?.id ?? prof.scales![0];
    const bpm = r.understood.some((u) => u.label === 'Tempo' && /^\d+ BPM$/.test(u.value)) ? r.params.bpm : undefined;
    const project = projectFromProfile(prof, { raga, sa: 12 * (r.params.tonicOctave + 1) + r.params.tonicPc, seed, ...(bpm ? { bpm } : {}), name: `${prof.name} in ${getRaga(raga).name}` });
    return { project, understood: [{ label: 'Style', value: prof.name }, { label: 'Scale', value: getRaga(raga).name }, ...(bpm ? [{ label: 'Tempo', value: `${bpm} BPM` }] : [])] };
  }
  if (!r.understood.length) return null;
  const params = { ...r.params, seed };
  const project = projectFromSong(generateSong(params), params);
  return { project: { ...project, name: `${STYLES[params.style].name} in ${getRaga(params.ragaId).name}` }, understood: r.understood };
}
