// Player panel (Phase 6c, FEATURES.md F6.3, F6.4): the selected track's player (composer), its style, a
// complexity/intensity pad, level, Follow chord track and Lock; write the part, a new idea, a new idea only in the
// loop range, or every unlocked track at once. Composition runs in a worker. Below: the Song context (F6.1):
// raga, Sa, tala and nadai, tempo, and each section's kind, energy and density. At Expert and Creative (Phase 6d)
// the panel shows why the part was chosen, from the scorers.
import { useRef, useState, type KeyboardEvent, type PointerEvent as RPE } from 'react';
import { Lock, RefreshCw, Sparkles, Wand2 } from 'lucide-react';
import { COMPOSERS } from '../../compose/composers';
import { contextFromProject, NADAIS, SECTION_KINDS, type MusicalContext, type Nadai } from '../../compose/context';
import { COMPOSER_VERSION, LEVELS, type Level, type PlayerSettings } from '../../compose/part';
import type { ComposeJob } from '../../compose/song';
import type { SectionKind } from '../../generate/types';
import { getRaga } from '../../theory/ragas';
import { useStore } from '../../state/store';
import { Term } from '../../ui/Help';
import { composeJobs, lastCompose } from '../composeClient';
import { leadTrackOf, melodyOf } from '../chordtrack';
import { isGuide } from '../model';
import { applyPart, composersFor, contextFor, nextSeed, partOf, playerOf, withContext, withPlayer } from '../players';
import { useMyStyle } from '../personal';
import { recentMelodies, rememberMelody } from '../recentMelodies';
import { useStudio } from '../store';

const LEVEL_LABEL: Record<Level, string> = { simple: 'Simple', musical: 'Musical', expert: 'Expert', creative: 'Creative' };
const NADAI_LABEL: Record<Nadai, string> = { 3: 'Tisra (3)', 4: 'Chatusra (4)', 5: 'Khanda (5)', 7: 'Misra (7)', 9: 'Sankeerna (9)' };
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

function XYPad({ x, y, onChange }: { x: number; y: number; onChange: (x: number, y: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const at = (e: RPE) => {
    const r = ref.current!.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
    onChange(Math.round(nx * 100) / 100, Math.round(ny * 100) / 100);
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.05;
    const r = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
    if (e.key === 'ArrowLeft') onChange(r(x - step), y);
    else if (e.key === 'ArrowRight') onChange(r(x + step), y);
    else if (e.key === 'ArrowDown') onChange(x, r(y - step));
    else if (e.key === 'ArrowUp') onChange(x, r(y + step));
    else return;
    e.preventDefault();
  };
  return (
    <div className="st-xywrap">
      <span className="st-xy-y"><Term k="intensity">Intensity</Term> {Math.round(y * 100)}</span>
      <div ref={ref} className="st-xy" role="slider" tabIndex={0} aria-label="Complexity (left to right) and intensity (bottom to top)"
        aria-valuetext={`Complexity ${Math.round(x * 100)}, intensity ${Math.round(y * 100)}`} title="Drag: complexity left to right, intensity bottom to top. Arrow keys move it."
        onPointerDown={(e) => { drag.current = true; (e.target as Element).setPointerCapture(e.pointerId); at(e); }}
        onPointerMove={(e) => { if (drag.current) at(e); }} onPointerUp={() => { drag.current = false; }} onPointerCancel={() => { drag.current = false; }} onKeyDown={key}>
        <i className="st-xy-dot" style={{ left: `${x * 100}%`, bottom: `${y * 100}%` }} />
        <span className="st-xy-c">simple · complex</span>
      </div>
      <span className="st-xy-x"><Term k="complexity">Complexity</Term> {Math.round(x * 100)}</span>
    </div>
  );
}

function SongContext() {
  const project = useStudio((s) => s.project);
  const { edit } = useStudio();
  const ctx = contextFromProject(project);
  const raga = getRaga(ctx.raga);
  const setCtx = (label: string, fn: (c: typeof ctx) => typeof ctx, merge?: string) => edit(label, (p) => withContext(p, fn(contextFromProject(p))), merge);
  return (
    <details className="st-pl-ctx">
      <summary>
        <b>Song context</b> <span className="muted">{raga.name} · Sa {NOTE[((ctx.sa % 12) + 12) % 12]} · {ctx.tala.id.replace('_', ' ')} · {NADAI_LABEL[ctx.tala.nadai]} · {Math.round(ctx.tempo.bpm)} BPM · {ctx.sections.length} sections</span>
      </summary>
      <div className="st-pl-ctxbody">
        <label className="st-field" title="Pulses in one beat: how the players and the tihai divide the beat"><Term k="nadai">Nadai</Term>
          <select value={ctx.tala.nadai} onChange={(e) => setCtx('Nadai', (c) => ({ ...c, tala: { ...c.tala, nadai: Number(e.target.value) as Nadai } }))}>
            {NADAIS.map((n) => <option key={n} value={n}>{NADAI_LABEL[n]}</option>)}
          </select>
        </label>
        <span className="muted">Raga, Sa, tempo and length are the project's own (change them in the toolbar or in Generate).</span>
        <table className="st-pl-secs">
          <thead><tr><th>Section</th><th>Kind</th><th><Term k="section-energy">Energy</Term></th><th>Density</th></tr></thead>
          <tbody>
            {ctx.sections.map((s, i) => (
              <tr key={`${s.start}-${i}`}>
                <td>{s.name || '—'} <span className="muted">bar {Math.floor(s.start / 4) + 1}</span></td>
                <td>
                  <select aria-label={`Kind of section ${i + 1}`} value={s.kind} onChange={(e) => setCtx('Section kind', (c) => ({ ...c, sections: c.sections.map((x, k) => (k === i ? { ...x, kind: e.target.value as SectionKind } : x)) }))}>
                    {SECTION_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                </td>
                <td><input type="range" min={0} max={100} value={Math.round(s.energy * 100)} aria-label={`Energy of section ${i + 1}`}
                  onChange={(e) => { const v = Number(e.target.value) / 100; setCtx('Section energy', (c) => ({ ...c, sections: c.sections.map((x, k) => (k === i ? { ...x, energy: v } : x)) }), `energy-${i}`); }} /></td>
                <td><input type="range" min={0} max={100} value={Math.round(s.density * 100)} aria-label={`Density of section ${i + 1}`}
                  onChange={(e) => { const v = Number(e.target.value) / 100; setCtx('Section density', (c) => ({ ...c, sections: c.sections.map((x, k) => (k === i ? { ...x, density: v } : x)) }), `density-${i}`); }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function PlayerPanel() {
  const project = useStudio((s) => s.project);
  const selTrack = useStudio((s) => s.selTrack);
  const { edit } = useStudio();
  const toast = useStore((s) => s.toast);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [why, setWhy] = useState<string[]>([]);
  const mine = useMyStyle((s) => s.model);
  const track = project.tracks.find((t) => t.id === selTrack) ?? project.tracks[0];
  if (!track) return <div className="st-player st-empty">Add a track to give it a player.</div>;
  const s = playerOf(project, track);
  if (!s) {
    return (
      <div className="st-player">
        <p className="muted">{track.kind === 'audio' ? 'Audio tracks hold recordings; players write notes for instrument and drum tracks.' : isGuide(project, track) ? 'The guide vocal sings the tune of another track; it has no player.' : 'The drone plays Sa and Pa throughout; it has no player.'}</p>
        <SongContext />
      </div>
    );
  }
  const info = COMPOSERS[s.composer];
  const set = (patch: Partial<PlayerSettings>, label: string, merge?: string) => edit(label, (p) => withPlayer(p, track.id, { ...s, ...patch }), merge);
  const loop = project.loop.on && project.loop.end > project.loop.start ? project.loop : null;

  const run = async (ctx: MusicalContext, jobs: ComposeJob[], label: string, ranges: Record<string, { from: number; to: number } | undefined> = {}) => {
    setBusy(true);
    try {
      const results = await composeJobs(ctx, jobs, recentMelodies(project.id), useMyStyle.getState().model);
      const ms = lastCompose.ms;
      edit(label, (p) => {
        let q = p;
        for (const r of results) {
          const job = jobs.find((j) => j.id === r.id)!;
          q = applyPart(withPlayer(q, r.id, job.settings), r.id, r.part, ranges[r.id]);
        }
        return q;
      });
      const n = results.reduce((a, r) => a + r.part.notes.length + r.part.hits.length, 0);
      const one = results.length === 1 ? results[0].score : undefined;
      setStatus(`${results.length === 1 ? '' : `${results.length} parts, `}${n} notes and hits in ${Math.round(ms)} ms (${lastCompose.where === 'worker' ? 'in the background' : 'on the main thread'})${one ? `, score ${Math.round(one.total * 100)}` : ''}`);
      setWhy(one ? one.reasons.slice(0, 4) : []);
      // the lead line of this song, kept on this device so later ideas can avoid repeating it
      const after = useStudio.getState().project;
      const top: number[] = [];
      let lastT = -1;
      // melodyOf is in time order, lowest first at a time: the last note at a time is the top of a chord
      for (const x of melodyOf(after)) { if (Math.abs(x.t - lastT) < 1e-6) top[top.length - 1] = x.p; else top.push(x.p); lastT = x.t; }
      rememberMelody(after.id, top);
    } catch (err) {
      toast(`Could not write the part: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };
  const writeOne = (seed: number, range?: { from: number; to: number }) => {
    const settings = { ...s, seed };
    const job: ComposeJob = { id: track.id, settings, ...(range ? { range, old: partOf(project, track, settings) } : {}) };
    void run(contextFor(project, track.id), [job], range ? 'Player: new idea in the loop' : seed === s.seed ? 'Player: write part' : 'Player: new idea', { [track.id]: range });
  };
  const writeAll = () => {
    const jobs: ComposeJob[] = [];
    for (const t of project.tracks) {
      const ps = playerOf(project, t);
      if (ps && !ps.locked) jobs.push({ id: t.id, settings: ps });
    }
    if (!jobs.length) { toast('No unlocked tracks with a player.', 'info'); return; }
    // when the lead is rewritten too, the other parts follow the new tune (runJobs writes the melody first)
    const lead = leadTrackOf(project);
    void run(contextFor(project, lead && jobs.some((j) => j.id === lead.id) ? lead.id : undefined), jobs, 'Write all parts');
  };

  return (
    <div className="st-player" aria-busy={busy}>
      <div className="st-pl-grid">
        <div className="st-pl-col">
          <div className="st-pl-title"><b>{track.name}</b> <span className="muted"><Term k="player">Player</Term></span></div>
          <label className="st-field">Player
            <select value={s.composer} aria-label="Player" onChange={(e) => { const c = COMPOSERS[e.target.value as PlayerSettings['composer']]; set({ composer: c.id, style: c.defaults.style, complexity: c.defaults.complexity, intensity: c.defaults.intensity }, 'Player'); }}>
              {composersFor(track).map((c) => <option key={c} value={c}>{COMPOSERS[c].label}</option>)}
            </select>
          </label>
          <label className="st-field">Style
            <select value={s.style} aria-label="Player style" onChange={(e) => set({ style: e.target.value }, 'Player style')}>
              {info.styles.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
          </label>
          <label className="st-field"><Term k="player-level">Level</Term>
            <select value={s.level} aria-label="Player level" onChange={(e) => set({ level: e.target.value as Level }, 'Player level')}>
              {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
            </select>
          </label>
          <label className="st-check" title="Play over the song's chord track (off: the player makes its own raga chords)">
            <input type="checkbox" checked={s.follow} onChange={(e) => set({ follow: e.target.checked }, 'Follow chord track')} /> Follow the <Term k="chord-track">chord track</Term>
          </label>
          <label className="st-check" title="A locked track keeps its part when you write all parts">
            <input type="checkbox" checked={!!s.locked} onChange={(e) => set({ locked: e.target.checked || undefined }, e.target.checked ? 'Lock track' : 'Unlock track')} /> <Lock size={12} /> Lock
          </label>
          {['melody', 'hook', 'counter'].includes(s.composer) && (
            <label className="st-field st-mystyle" title={mine ? `How much the habits of your own ${mine.songs} song${mine.songs === 1 ? '' : 's'} decide the rhythm and the steps. At 0 the player writes by its own rules.` : 'Teach SwaraSense your songs first: Generate, My style'}>
              <Term k="my-style">My style</Term>
              <input type="range" min={0} max={100} step={5} aria-label="My style" disabled={!mine || s.level === 'simple'} value={Math.round((s.personal ?? 0) * 100)}
                onChange={(e) => { const v = Number(e.target.value) / 100; set({ personal: v > 0 ? v : undefined }, 'My style', `player-mine-${track.id}`); }} />
              <output>{mine ? `${Math.round((s.personal ?? 0) * 100)}%` : 'no songs learned'}</output>
            </label>
          )}
        </div>
        <XYPad x={s.complexity} y={s.intensity} onChange={(x, y) => set({ complexity: x, intensity: y }, 'Complexity and intensity', `player-xy-${track.id}`)} />
        <div className="st-pl-col">
          <button className="st-btn wide" disabled={busy} title="Write this track's part with its player (the same seed gives the same part)" onClick={() => writeOne(s.seed)}><Wand2 size={14} /> Write part</button>
          <button className="st-btn wide" disabled={busy} title="Write a different part: a new seed" onClick={() => writeOne(nextSeed(s.seed))}><Sparkles size={14} /> New idea</button>
          <button className="st-btn wide" disabled={busy || !loop} title={loop ? 'A new idea only inside the loop range; the rest of the track stays as it is' : 'Turn the loop on to choose bars to rewrite'} onClick={() => loop && writeOne(nextSeed(s.seed), { from: loop.start, to: loop.end })}><RefreshCw size={14} /> New idea in loop</button>
          <button className="st-btn wide" disabled={busy} title="Write every unlocked track with its player (one undo step)" onClick={writeAll}>Write all parts</button>
          <span className="muted">Seed {s.seed} · composer version {s.version}</span>
          {s.version < COMPOSER_VERSION && <button className="st-mini" title={`This track was written by composer version ${s.version}, and is written the same way again until you change it. The notes stay as they are until you write the part.`} onClick={() => set({ version: COMPOSER_VERSION }, 'Newest composer version')}>Use version {COMPOSER_VERSION}</button>}
          <span className="st-pl-status" role="status">{busy ? 'Writing…' : status}</span>
          {!busy && why.length > 0 && (
            <ul className="st-pl-why" aria-label="Why this part">
              {why.map((r) => <li key={r}>{r}</li>)}
            </ul>
          )}
        </div>
      </div>
      <SongContext />
    </div>
  );
}
