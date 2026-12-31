// Live loops (Phase 17, FEATURES.md F17.1): a grid of what each track plays in each section, and of its drum patterns.
// Cells and sections are started by hand and change on the tala; the performance can be written to the timeline. What a
// tap does is in liveStore.ts and src/studio/live.ts.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Play, Square, Trash2 } from 'lucide-react';
import { SECTION_COLORS } from '../../generate/types';
import { Term } from '../../ui/Help';
import { patternHits } from '../drummachine';
import { studioEngine } from '../engine';
import { cycleOf, hasContent, launchAt, loopBeats, playedSections, QUANTISE, queuedAt, sameCell, type LiveCell, type Quantise } from '../live';
import { beatsPerBar, formatBarsBeats, secondsBetween, type Project, type Track } from '../model';
import { sectionsOf } from '../sections';
import { useStudio } from '../store';
import { useEngineState, useLiveBeat } from './hooks';
import { discardLive, finishLive, liveFits, stopLiveTracks, tapLive, tapLiveScene, useLive, writeLive } from './liveStore';
import './live.css';

const time = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const some = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const MAX_MARKS = 600;

/** What a track plays in a cell, drawn as one path in a box of 100 by 20. */
function drawing(p: Project, t: Track, cell: LiveCell): string {
  const [from, to] = 'pattern' in cell ? [0, 0] : [cell.from, cell.to];
  const out: string[] = [];
  const x = (b: number) => +(((b - from) / (to - from)) * 100).toFixed(1);
  const rows = new Map<string, number>();
  const hits = (list: readonly { t: number; s: string }[], at: (b: number) => number) => {
    for (const h of list) { if (!rows.has(h.s)) rows.set(h.s, rows.size); out.push(`M${at(h.t)} ${2 + (rows.get(h.s)! % 6) * 3.2}h1`); }
  };
  if ('pattern' in cell) {
    const pt = t.patterns?.find((q) => q.id === cell.pattern), len = pt ? pt.steps / pt.div : 1;
    if (pt) hits(patternHits(pt, len, 'cell').filter((h) => h.t >= 0), (b) => +((b / len) * 100).toFixed(1));
    return out.join('');
  }
  let lo = 127, hi = 0;
  for (const r of t.regions) for (const n of r.notes ?? []) { lo = Math.min(lo, n.p); hi = Math.max(hi, n.p); }
  for (const r of t.regions) {
    if (r.start >= to || r.start + r.length <= from) continue;
    const within = (e: { t: number }) => e.t >= 0 && e.t < r.length && r.start + e.t >= from && r.start + e.t < to;
    for (const n of (r.notes ?? []).filter(within)) out.push(`M${x(r.start + n.t)} ${(18 - ((n.p - lo) / Math.max(8, hi - lo)) * 16).toFixed(1)}h${Math.max(0.8, x(Math.min(to, r.start + Math.min(r.length, n.t + n.d))) - x(r.start + n.t)).toFixed(1)}`);
    const pt = r.pattern ? t.patterns?.find((q) => q.id === r.pattern) : undefined;
    hits([...(r.hits ?? []), ...(pt ? patternHits(pt, r.length, r.id) : [])].filter(within), (b) => x(r.start + b));
    if (r.audio?.peaks?.length) {
      const a = r.audio, per = a.peaks!.length / Math.max(0.001, a.duration);
      for (let b = Math.max(from, r.start); b < Math.min(to, r.start + r.length); b += (to - from) / 60) {
        const v = Math.min(1, (a.peaks![Math.floor((a.offset + secondsBetween(p, r.start, b)) * per)] ?? 0) * a.gain) * 9;
        out.push(`M${x(b)} ${(10 - v).toFixed(1)}v${(2 * v + 0.4).toFixed(1)}`);
      }
    }
  }
  return out.slice(0, MAX_MARKS).join('');
}

interface CellProps {
  track: string; label: string; cell: LiveCell | null; path: string; color: string;
  /** beat it was started at, when it plays */
  since: number | null;
  /** beats until it starts (or stops, when it plays), while it waits */
  wait: number | null;
  len: number;
}
/** One cell. Its bar shows how far the round is, moved by the panel for all cells at once. */
const Cell = memo(function Cell({ track, label, cell, path, color, since, wait, len }: CellProps) {
  const on = since !== null;
  const says = on ? (wait !== null ? 'playing, about to stop' : 'playing') : wait !== null ? 'about to start' : cell ? '' : 'nothing here: stops the track';
  return (
    <button className={`st-lv-cell${cell ? '' : ' none'}${on ? ' on' : ''}${wait !== null ? ' waits' : ''}`} style={{ ['--c' as string]: color }} aria-pressed={on} aria-label={`${label}${says ? `, ${says}` : ''}`}
      title={cell ? (on ? 'Stop this' : 'Play this') : 'Nothing here: stops the track'} onClick={() => tapLive(track, cell)}>
      {cell ? <svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true"><path d={path} /></svg> : <Square size={9} aria-hidden="true" />}
      {wait !== null && <em>{Math.max(1, Math.ceil(wait))}</em>}
      {on && <i data-at={since} data-len={len} />}
    </button>
  );
});

/** The counts of the tala, with the one that plays lit. */
function Counts({ project, beat }: { project: Project; beat: number }) {
  const c = cycleOf(project);
  const now = beat < 0 ? -1 : Math.floor(beat % c.beats);
  const parts = c.groups.map((g, i) => ({ first: Math.ceil(c.groups.slice(0, i).reduce((a, b) => a + b, 0)), counts: Math.ceil(g) }));
  return (
    <div className="st-lv-counts" aria-hidden="true">
      {parts.map((x) => <span key={x.first}>{Array.from({ length: x.counts }, (_, i) => x.first + i).map((k) => <b key={k} className={`${k === now ? 'now' : ''}${k === 0 ? ' sam' : ''}`}>{k + 1}</b>)}</span>)}
    </div>
  );
}

export function LivePanel() {
  const project = useStudio((s) => s.project);
  const { status, set, length, layout, quantise } = useLive();
  const { preparing } = useEngineState();
  const beat = useLiveBeat();
  const grid = useRef<HTMLTableElement>(null);
  const secs = useMemo(() => sectionsOf(project), [project]);
  const fits = useMemo(() => liveFits(project, { status, layout }), [project, status, layout]);

  // the rows: every track that has something to start, with a drawing of each cell
  const rows = useMemo(() => project.tracks.map((t) => ({
    t,
    cells: secs.map((s) => { const cell = { from: s.start, to: s.end }; return hasContent(t, s.start, s.end) ? { cell, path: drawing(project, t, cell) } : null; }),
    patterns: (t.patterns ?? []).map((x) => ({ name: x.name, cell: { pattern: x.id }, path: drawing(project, t, { pattern: x.id }) })),
  })).filter((r) => r.cells.some(Boolean) || r.patterns.length), [project, secs]);
  const patterns = Math.max(0, ...rows.map((r) => r.patterns.length));

  // number keys start sections and stop everything (elsewhere in the app they change the screen)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || !/^[0-9]$/.test(e.key) || document.querySelector('.modal-back')) return;
      if (el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.key === '0') stopLiveTracks(); else tapLiveScene(Number(e.key) - 1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // how far each playing cell is in its round, moved every frame without a render
  const playing = status === 'playing';
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      const b = studioEngine.beat;
      grid.current?.querySelectorAll<HTMLElement>('i[data-at]').forEach((el) => {
        const len = Number(el.dataset.len), at = b - Number(el.dataset.at);
        el.style.transform = `scaleX(${at > 0 ? ((at % len) / len).toFixed(4) : 0})`;
      });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  /** what a track plays and what it waits for */
  const at = playing ? Math.max(0, beat) : 0;
  const nowOf = (id: string) => (playing ? launchAt(set, id, at) : undefined);
  const nextOf = (id: string) => (playing ? queuedAt(set, id, at) : status === 'starting' ? launchAt(set, id, 0) : undefined);
  const lookOf = (id: string, cell: LiveCell) => {
    const now = nowOf(id), next = nextOf(id);
    const on = !!now?.cell && sameCell(now.cell, cell);
    return { since: on ? now.at : null, wait: next && (on || sameCell(next.cell, cell)) ? next.at - at : null };
  };

  const summary = useMemo(() => (status === 'over' ? playedSections(project, set, length).map((s) => s.section?.name || 'Pause') : []), [status, project, set, length]);
  const bars = Math.max(1, Math.round(length / beatsPerBar(project)));
  const q = QUANTISE.find((x) => x.id === quantise)!;

  if (!rows.length) return <div className="st-live"><p className="st-lv-says">This song has no music yet. Make some in <b>Generate</b>, or double-click a track to draw a region. Its sections then appear here, to be started by hand.</p></div>;
  return (
    // Enter presses the focused cell here (elsewhere in the Studio it goes to the start of the song); Space stays the transport's
    <div className={`st-live ${status}`} onKeyDown={(e) => { if (e.key === 'Enter') e.stopPropagation(); }}>
      <div className="st-lv-bar">
        <span className="st-inline"><Term k="tala">Tala</Term></span>
        <Counts project={project} beat={playing ? beat : -1} />
        <label className="st-inline" title={q.plain}>Start on
          <select value={quantise} aria-label="Start on" onChange={(e) => useLive.setState({ quantise: e.target.value as Quantise })}>
            {QUANTISE.map((x) => <option key={x.id} value={x.id} title={x.plain}>{x.label}</option>)}
          </select>
        </label>
        {(playing || status === 'starting') && <>
          <button className="st-mini" title="Every track stops at the next change (0). The beat goes on." onClick={stopLiveTracks}><Square size={12} /> Stop all</button>
          <button className="st-mini" title="End the performance now. You can then write it to the timeline." onClick={finishLive}>Finish</button>
        </>}
        {status === 'over' && <>
          <button className="st-mini on" disabled={!fits} title="Replace the arrangement on the timeline with this performance (Undo brings it back)" onClick={writeLive}><ArrowDownToLine size={13} /> Write to timeline</button>
          <button className="st-mini danger" title="Let this performance go" onClick={discardLive}><Trash2 size={12} /> Discard</button>
        </>}
        <p className="st-lv-says" role="status">
          {status === 'idle' ? <><Term k="live-loops">Live loops</Term>: tap a cell to start it, or a section to start all its tracks. Each repeats until you change it.</>
            : status === 'starting' ? (preparing ? `Preparing sounds ${preparing[0]}/${preparing[1]}` : 'Starting')
              : status === 'playing' ? q.plain
                : fits ? `You played ${some(bars, 'bar')} (${time((length * 60) / project.bpm)}): ${summary.join(', ')}. The next cell you tap starts a new performance.`
                  : 'The sections of the song have changed since you played this, so it no longer fits. Undo that change to write it, or discard it.'}
        </p>
      </div>
      <div className="st-lv-scroll">
        <table ref={grid} className="st-lv-grid">
          <thead>
            <tr>
              <td className="st-lv-corner"><button className="st-lv-stopall" disabled={!playing} title="Every track stops at the next change (0)" aria-label="Stop every track" onClick={stopLiveTracks}><Square size={11} /></button></td>
              {secs.map((s, i) => {
                const has = rows.filter((r) => r.cells[i]);
                const looks = has.map((r) => lookOf(r.t.id, { from: s.start, to: s.end }));
                const on = looks.length > 0 && looks.every((l) => l.since !== null), part = !on && looks.some((l) => l.since !== null), waits = looks.some((l) => l.since === null && l.wait !== null);
                const name = s.name || `Section ${i + 1}`;
                return (
                  <th key={`${i}-${s.start}`} scope="col">
                    <button className={`st-lv-scene${on ? ' on' : part ? ' part' : ''}${waits ? ' waits' : ''}`} style={{ ['--c' as string]: SECTION_COLORS[s.kind] }} disabled={!has.length} aria-pressed={on}
                      title={`Start ${name} on every track${i < 9 ? ` (${i + 1})` : ''}. Tracks with nothing in it stop.`} onClick={() => tapLiveScene(i)}>
                      <Play size={11} aria-hidden="true" /><b>{name}</b><small>{some(Math.round(loopBeats(project, { from: s.start, to: s.end }) / beatsPerBar(project)), 'bar')}</small>{i < 9 && <kbd aria-hidden="true">{i + 1}</kbd>}
                    </button>
                  </th>
                );
              })}
              {patterns > 0 && <th scope="col" colSpan={patterns} className="st-lv-pats">Drum patterns</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, cells, patterns: pats }) => {
              const now = nowOf(t.id), next = nextOf(t.id);
              return (
                <tr key={t.id}>
                  <th scope="row" style={{ ['--c' as string]: t.color }}><span title={t.name}>{t.name}</span>
                    <button className={`st-lv-stop${next && !next.cell ? ' waits' : ''}`} disabled={!now?.cell && !next?.cell} title="Stop this track at the next change" aria-label={`Stop ${t.name}`} onClick={() => tapLive(t.id, null)}><Square size={9} /></button>
                  </th>
                  {cells.map((c, i) => (
                    <td key={i}><Cell track={t.id} label={`${t.name}, ${secs[i].name || `section ${i + 1}`}`} cell={c?.cell ?? null} path={c?.path ?? ''} color={t.color} len={c ? loopBeats(project, c.cell) : 0} {...(c ? lookOf(t.id, c.cell) : { since: null, wait: null })} /></td>
                  ))}
                  {pats.map((x) => <td key={x.cell.pattern}><Cell track={t.id} label={`${t.name}, pattern ${x.name}`} cell={x.cell} path={x.path} color={t.color} len={cycleOf(project).beats} {...lookOf(t.id, x.cell)} /></td>)}
                  {patterns > pats.length && <td colSpan={patterns - pats.length} />}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Where the performance is, for the toolbar's display. */
export function LiveClock({ project }: { project: Project }) {
  const [beat, setBeat] = useState(() => studioEngine.beat);
  useEffect(() => {
    let raf = 0;
    const loop = () => { setBeat(studioEngine.beat); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const steady = useMemo(() => { const p = { ...project }; delete p.meterMap; return p; }, [project]);
  const sec = (beat * 60) / project.bpm;
  return (
    <>
      <b>{formatBarsBeats(steady, beat)}</b>
      <span>{Math.floor(sec / 60)}:{(sec % 60).toFixed(1).padStart(4, '0')}</span>
      <button className="st-recflag st-liveflag" title="Live loops are playing. Open them" onClick={() => useStudio.getState().setView({ panel: 'live' })}>LIVE</button>
    </>
  );
}
