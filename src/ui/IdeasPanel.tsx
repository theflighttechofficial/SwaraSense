// Compare three takes of the same settings and build a song from the best section of each.
import { useMemo, useState } from 'react';
import { Play, Dices, Check, Shuffle } from 'lucide-react';
import { generateSong, type GenParams } from '../generate/arrange';
import { sectionGroups } from '../generate/ideas';
import { randomSeed } from '../generate/rng';
import { player } from '../engine/player';

const LETTERS = ['A', 'B', 'C'];

export function IdeasPanel({ gen, onUse }: { gen: GenParams; onUse: (p: GenParams) => void }) {
  const [seeds, setSeeds] = useState<number[]>(() => gen.ideas?.seeds.length === 3 ? [...gen.ideas.seeds] : [gen.seed, randomSeed(), randomSeed()]);
  const base = useMemo(() => ({ ...gen, ideas: undefined }), [gen]);
  const songs = useMemo(() => seeds.map((seed) => generateSong({ ...base, seed })), [base, seeds]);
  const groups = useMemo(() => sectionGroups(songs[0]), [songs]);
  const [pick, setPick] = useState<number[]>(() => gen.ideas?.pick ?? songs[0].sections.map(() => 0));
  const pickOf = (i: number) => pick[i] ?? 0;

  const choose = (indexes: number[], k: number) => {
    const next = songs[0].sections.map((_, i) => pickOf(i));
    for (const i of indexes) next[i] = k;
    setPick(next);
  };
  const listen = (k: number, sectionIndex: number) => {
    const s = songs[k];
    const sec = s.sections[sectionIndex];
    player.load(s);
    player.setLoop({ start: sec.start, end: sec.end });
    void player.play(sec.start);
  };
  const freshBC = () => setSeeds([seeds[0], randomSeed(), randomSeed()]);
  const used = [...new Set(songs[0].sections.map((_, i) => pickOf(i)))];

  return (
    <div className="stack ideas">
      <p className="muted small">
        Three versions of this song with the same settings. Listen to each part, pick the best version of every part,
        then use the mix. The mix is saved as three version numbers plus your picks, so it always rebuilds the same.
      </p>
      <div className="ideas-grid" role="table" aria-label="Pick a version for each part">
        <div role="row" className="ideas-row head">
          <span role="columnheader">Part</span>
          {LETTERS.map((L, k) => (
            <span key={L} role="columnheader">
              <b>Idea {L}</b> <span className="muted small">#{seeds[k]}</span>
              <button className="btn small ghost" title={`Use idea ${L} for the whole song`} onClick={() => onUse({ ...base, seed: seeds[k] })}><Check size={13} /> All {L}</button>
            </span>
          ))}
        </div>
        {groups.map((g) => (
          <div key={g.name} role="row" className="ideas-row">
            <span role="rowheader">{g.name}{g.indexes.length > 1 ? <span className="muted small"> ×{g.indexes.length}</span> : null}</span>
            {LETTERS.map((L, k) => (
              <span key={L} role="cell" className={`ideas-cell${pickOf(g.indexes[0]) === k ? ' on' : ''}`}>
                <button className="st-mini icon" aria-label={`Play ${g.name} from idea ${L}`} onClick={() => listen(k, g.indexes[0])}><Play size={13} /></button>
                <label><input type="radio" name={`pick-${g.name}`} checked={pickOf(g.indexes[0]) === k} onChange={() => choose(g.indexes, k)} /> Use</label>
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="row">
        <button className="btn primary" onClick={() => onUse(used.length === 1 ? { ...base, seed: seeds[used[0]] } : { ...base, seed: seeds[0], ideas: { seeds, pick: songs[0].sections.map((_, i) => pickOf(i)) } })}><Shuffle size={16} /> Use this mix ({used.map((k) => LETTERS[k]).join(' + ')})</button>
        <button className="btn" onClick={freshBC}><Dices size={16} /> New ideas B and C</button>
      </div>
    </div>
  );
}
