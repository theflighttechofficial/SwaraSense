// Compare three takes of the same settings and build a song from the best section of each (Create, 2.0), and its
// 3.0 extension: a batch of 6-12 tune and groove ideas written by the players, ranked by the scorers with their
// reasons, to audition, star and combine ("tune from A, groove from C") in a Studio project.
import { useEffect, useMemo, useState } from 'react';
import { Play, Dices, Check, Shuffle, Star, Drum } from 'lucide-react';
import { composeBatches } from '../studio/composeClient';
import { studioEngine } from '../studio/engine';
import { applyIdeas, batchRequests, ideaExcerpt, ideaSlots, mergeIdeas, type SlotIdea } from '../studio/ideas';
import type { Project } from '../studio/model';
import { nextSeed, withPlayer } from '../studio/players';
import { useMyStyle } from '../studio/personal';
import { recentMelodies } from '../studio/recentMelodies';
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

const BATCH_LETTERS = 'ABCDEFGHIJKL'.split('');
const pct = (x: number) => `${Math.round(x * 100)}`;
const CARDS_AT_ONCE = 3;

/**
 * A batch of ideas for a Studio project's tune and groove: each card shows the tune idea's score and reasons and the
 * groove idea's score; play either, star the ones you like, pick the tune from one card and the groove from another,
 * then use them. Ideas are written in the composition worker, so the page stays responsive.
 */
/** Give it `key={project.id}` so another project starts a fresh batch. */
export function IdeaBatchPanel({ project, count = 12, onUse, useLabel = 'Use' }: { project: Project; count?: number; onUse: (p: Project) => void; useLabel?: string }) {
  const [base, setBase] = useState(project);
  const [round, setRound] = useState(0);
  // the result of the latest request (a request is its own object, so an older answer is never shown)
  const req = useMemo(() => ({ base, count, round }), [base, count, round]);
  const [res, setRes] = useState<{ req: object; ideas?: { melody: SlotIdea[]; groove: SlotIdea[] }; error?: string } | null>(null);
  const ideas = res?.req === req ? res.ideas ?? null : null;
  const error = res?.req === req ? res.error ?? null : null;
  /** cards drawn so far: they appear a few at a time, so drawing twelve never blocks the page for long */
  const [drawn, setDrawn] = useState(CARDS_AT_ONCE);
  const [stars, setStars] = useState<Set<number>>(() => new Set());
  const [onlyStars, setOnlyStars] = useState(false);
  const [pick, setPick] = useState<{ melody: number; groove: number }>({ melody: 0, groove: 0 });
  const [follow, setFollow] = useState(true);
  const slots = useMemo(() => ideaSlots(base), [base]);

  useEffect(() => {
    let live = true;
    const reqs = batchRequests(req.base, req.count);
    void (async () => {
      try {
        const got = await Promise.all(reqs.map((r) => composeBatches(r.ctx, r.jobs, r.slot === 'melody' ? recentMelodies(req.base.id) : undefined, useMyStyle.getState().model)));
        if (!live) return;
        const out = { melody: [] as SlotIdea[], groove: [] as SlotIdea[] };
        reqs.forEach((r, i) => { out[r.slot] = mergeIdeas(r.jobs, got[i], req.count); });
        setRes({ req, ideas: out });
        setDrawn(CARDS_AT_ONCE);
        setPick({ melody: 0, groove: 0 });
        setStars(new Set());
      } catch (e) {
        if (live) setRes({ req, error: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => { live = false; };
  }, [req]);

  const more = () => {
    // new ideas: every slot's player moves to the next seed
    let q = base;
    for (const s of [slots.melody, slots.groove]) if (s) q = withPlayer(q, s.track.id, { ...s.settings, seed: nextSeed(s.settings.seed) });
    setBase(q);
    setRound((r) => r + 1);
  };
  const hear = (slot: 'melody' | 'groove', idea: SlotIdea) => {
    const s = slots[slot];
    if (s) void studioEngine.audition(s.track, ideaExcerpt(base, idea), base);
  };
  const n = Math.max(ideas?.melody.length ?? 0, ideas?.groove.length ?? 0);
  useEffect(() => {
    if (!ideas || drawn >= n) return;
    const id = setTimeout(() => setDrawn((d) => d + CARDS_AT_ONCE), 0);
    return () => clearTimeout(id);
  }, [ideas, drawn, n]);
  const shown = Array.from({ length: Math.min(n, drawn) }, (_, i) => i).filter((i) => !onlyStars || stars.has(i));
  const tuneL = BATCH_LETTERS[pick.melody], grooveL = BATCH_LETTERS[pick.groove];

  if (!slots.melody && !slots.groove) return <p className="muted">This project has no tune or groove player to write ideas for.</p>;
  return (
    <div className="stack ideas idea-batch" aria-busy={!ideas || drawn < n}>
      <p className="muted small">
        {count} ideas for {[slots.melody && `the tune (${slots.melody.track.name})`, slots.groove && `the groove (${slots.groove.track.name})`].filter(Boolean).join(' and ')}, best first.
        Every idea differs from the others in at least half of its four-note figures. Play them, star the ones you like, then take the tune from one card and the groove from another.
      </p>
      {error && <p className="st-err">Could not write ideas: {error}</p>}
      {!ideas && !error && <p className="muted">Writing {count} ideas…</p>}
      {ideas && (
        <div className="idea-cards" role="list" aria-label="Ideas">
          {shown.map((i) => {
            const m = ideas.melody[i], g = ideas.groove[i];
            return (
              <div key={i} role="listitem" className={`idea-card${pick.melody === i || pick.groove === i ? ' on' : ''}`}>
                <div className="idea-head">
                  <b>Idea {BATCH_LETTERS[i]}</b>
                  <button className={`st-mini icon${stars.has(i) ? ' starred' : ''}`} aria-pressed={stars.has(i)} aria-label={`Star idea ${BATCH_LETTERS[i]}`} onClick={() => setStars((x) => { const y = new Set(x); if (y.has(i)) y.delete(i); else y.add(i); return y; })}><Star size={13} /></button>
                </div>
                {m && (
                  <div className="idea-part">
                    <button className="st-mini icon" aria-label={`Play tune ${BATCH_LETTERS[i]}`} onClick={() => hear('melody', m)}><Play size={13} /></button>
                    <span>Tune <b>{pct(m.total)}</b></span>
                    <label><input type="radio" name="idea-tune" checked={pick.melody === i} onChange={() => setPick({ ...pick, melody: i })} /> Use</label>
                  </div>
                )}
                {m && <ul className="idea-why">{m.eval.reasons.slice(0, 3).map((r, k) => <li key={k}>{r}</li>)}</ul>}
                {g && (
                  <div className="idea-part">
                    <button className="st-mini icon" aria-label={`Play groove ${BATCH_LETTERS[i]}`} onClick={() => hear('groove', g)}><Drum size={13} /></button>
                    <span>Groove <b>{pct(g.total)}</b></span>
                    <label><input type="radio" name="idea-groove" checked={pick.groove === i} onChange={() => setPick({ ...pick, groove: i })} /> Use</label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="row">
        <button className="btn primary" disabled={!ideas} onClick={() => ideas && onUse(applyIdeas(base, { melody: ideas.melody[pick.melody], groove: ideas.groove[pick.groove] }, follow, useMyStyle.getState().model))}>
          <Shuffle size={16} /> {useLabel}{ideas ? ` (tune ${tuneL}${ideas.groove.length ? `, groove ${grooveL}` : ''})` : ''}
        </button>
        <button className="btn" disabled={!ideas} onClick={more}><Dices size={16} /> More ideas</button>
        <label className="st-check"><input type="checkbox" checked={onlyStars} onChange={(e) => setOnlyStars(e.target.checked)} /> Starred only</label>
        <label className="st-check" title="Bass, chords, counter-melody and the other players are written again so they follow the chosen tune"><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Other parts follow the tune</label>
      </div>
    </div>
  );
}
