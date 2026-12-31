// Arranger lane above the timeline (Phase 17, FEATURES.md F17.2): the song's sections as blocks. Drag a block to move
// the section with everything in it (Ctrl or Alt: play it again there), drag its right edge to change where the next
// section begins, click it for its name, kind and the rest. The edits are those of sections.ts.
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as RPE } from 'react';
import { ChevronDown, ChevronRight, Copy, Merge, Play, Plus, Repeat, Scissors, Trash2 } from 'lucide-react';
import { SECTION_KINDS } from '../../compose/context';
import { SECTION_COLORS, type SectionKind } from '../../generate/types';
import { useStore } from '../../state/store';
import { Term } from '../../ui/Help';
import { studioEngine } from '../engine';
import { beatsPerBar } from '../model';
import { deleteSection, insertSection, joinSection, moveBoundary, moveSection, renameSection, repeatSection, sectionsOf, setSectionKind, splitSectionAt } from '../sections';
import { snapBeat, useStudio } from '../store';
import { meterOf } from '../tempo';

const HIDE_KEY = 'swarasense.arrangerFolded';
const titleOf = (k: SectionKind) => k[0].toUpperCase() + k.slice(1);

export function ArrangerLane({ width, zoom, beatAt }: { width: number; zoom: number; beatAt: (clientX: number) => number }) {
  const project = useStudio((s) => s.project);
  const { edit, snap } = useStudio();
  const toast = useStore((s) => s.toast);
  const secs = useMemo(() => sectionsOf(project), [project]);
  const [sel, setSel] = useState<number | null>(null);
  const [folded, setFolded] = useState(() => { try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; } });
  /** the block being dragged and where it would land */
  const [drop, setDrop] = useState<{ i: number; dx: number; before: number; copy: boolean } | null>(null);
  const drag = useRef<{ i: number; x0: number; edge: boolean; moved: boolean } | null>(null);
  const cur = sel !== null ? secs[sel] : undefined;

  const fold = (x: boolean) => { setFolded(x); setSel(null); try { localStorage.setItem(HIDE_KEY, x ? '1' : '0'); } catch { /* private mode */ } };
  /** the section border nearest to a beat, as "before section n" */
  const borderAt = (beat: number) => [...secs.map((s) => s.start), secs[secs.length - 1].end].reduce((best, b, k, all) => (Math.abs(b - beat) < Math.abs(all[best] - beat) ? k : best), 0);
  const land = (i: number, before: number, copy: boolean) => {
    if (copy) { edit('Repeat section', (p) => repeatSection(p, i, before)); setSel(before); return; }
    if (before === i || before === i + 1) return;
    edit('Move section', (p) => moveSection(p, i, before));
    setSel(before > i ? before - 1 : before);
  };

  const down = (e: RPE, i: number, edge: boolean) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { i, x0: e.clientX, edge, moved: false };
  };
  const move = (e: RPE) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.abs(e.clientX - d.x0) < 4) return;
    d.moved = true;
    if (d.edge) {
      const at = snapBeat(project, beatAt(e.clientX), snap === 'off' ? 'beat' : snap);
      edit('Move section border', (p) => moveBoundary(p, d.i, at), `border-${d.i}`);
      return;
    }
    setDrop({ i: d.i, dx: e.clientX - d.x0, before: borderAt(beatAt(e.clientX)), copy: e.ctrlKey || e.altKey });
  };
  const up = (e: RPE) => {
    const d = drag.current;
    drag.current = null;
    setDrop(null);
    if (!d || d.edge) return;
    if (!d.moved) { setSel(sel === d.i ? null : d.i); return; }
    land(d.i, borderAt(beatAt(e.clientX)), e.ctrlKey || e.altKey);
  };
  const cancel = () => { drag.current = null; setDrop(null); };

  const remove = (i: number) => {
    if (secs.length < 2) { toast('A song needs at least one section', 'info'); return; }
    edit('Delete section', (p) => deleteSection(p, i));
    setSel(null);
    toast(`${secs[i].name || 'Section'} deleted with everything in it. Ctrl+Z brings it back.`, 'info');
  };
  const add = (before: number) => {
    const beats = 4 * beatsPerBar(project);
    edit('Insert section', (p) => insertSection(p, before, beats, `Section ${secs.length + 1}`, 'composed'));
    setSel(before);
  };
  const split = (i: number) => {
    const at = snapBeat(project, studioEngine.position, 'bar');
    if (at <= secs[i].start + 1e-6 || at >= secs[i].end - 1e-6) { toast('Put the playhead inside the section first', 'info'); return; }
    edit('Split section', (p) => splitSectionAt(p, at));
    setSel(i + 1);
  };
  const keys = (e: KeyboardEvent, i: number) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'ArrowLeft' && i > 0) land(i, i - 1, false);
    else if (e.key === 'ArrowRight' && i < secs.length - 1) land(i, i + 2, false);
    else if (e.key === 'Enter' || e.key === ' ') setSel(sel === i ? null : i);
    else if (e.key === 'Escape') setSel(null);
    else if (e.key === 'Delete' || e.key === 'Backspace') remove(i);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className={`st-chordrow st-arrrow${folded ? ' folded' : ''}`} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}>
      <div className="st-chordhead">
        <button className="st-mini icon" aria-expanded={!folded} aria-label={folded ? 'Show the arranger' : 'Fold the arranger'} title={folded ? 'Show the sections' : 'Fold the sections away'} onClick={() => fold(!folded)}>{folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}</button>
        <span className="st-chordtitle"><Term k="arranger">Arranger</Term></span>
        <button className="st-mini icon" aria-label="Add a section at the end" title="Add an empty section at the end" onClick={() => { fold(false); add(secs.length); }}><Plus size={13} /></button>
      </div>
      {!folded && (
        <div className="st-chordlane st-arrlane" style={{ width }} onPointerDown={() => setSel(null)}>
          {secs.map((s, i) => {
            const bar = meterOf(project).barAt(s.start).bar + 1, last = meterOf(project).barAt(Math.max(s.start, s.end - 1e-6)).bar + 1;
            const name = s.name || `Section ${i + 1}`;
            return (
              <div key={`${i}-${s.start}`} role="button" tabIndex={0} className={`st-arr${sel === i ? ' sel' : ''}${drop?.i === i ? ' dragging' : ''}`} aria-pressed={sel === i} aria-label={`${name}, bars ${bar} to ${last}`}
                style={{ left: s.start * zoom, width: Math.max(8, (s.end - s.start) * zoom - 1), ['--c' as string]: SECTION_COLORS[s.kind], ...(drop?.i === i ? { transform: `translateX(${drop.dx}px)` } : {}) }}
                title={`${name}: drag to move the whole section, Ctrl-drag to play it again there, click for more`}
                onPointerDown={(e) => down(e, i, false)} onKeyDown={(e) => keys(e, i)} onContextMenu={(e) => { e.preventDefault(); setSel(i); }}>
                <b>{name}</b>
                <i className="st-arr-energy" style={{ width: `${Math.round(s.energy * 100)}%` }} title={`Energy ${Math.round(s.energy * 100)}`} />
                {i < secs.length - 1 && <i className="st-chord-edge" title="Drag to change where the next section begins" onPointerDown={(e) => down(e, i, true)} />}
              </div>
            );
          })}
          {drop && <div className={`st-arr-drop${drop.copy ? ' copy' : ''}`} style={{ left: (drop.before < secs.length ? secs[drop.before].start : secs[secs.length - 1].end) * zoom }} />}
          {cur && sel !== null && !drop && (
            <div className="st-chordmenu st-arrmenu" role="dialog" aria-label="Section" style={{ left: Math.min(cur.start * zoom, Math.max(0, width - 520)) }} onPointerDown={(e) => e.stopPropagation()}>
              <input key={`${sel}-${cur.name}`} aria-label="Section name" defaultValue={cur.name} placeholder="Name" onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== cur.name) edit('Rename section', (p) => renameSection(p, sel, name)); }}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur(); }} />
              <select aria-label="Section kind" value={cur.kind} title="What the players make of this section" onChange={(e) => edit('Section kind', (p) => setSectionKind(p, sel, e.target.value as SectionKind))}>
                {SECTION_KINDS.map((k) => <option key={k} value={k}>{titleOf(k)}</option>)}
              </select>
              <button className="st-mini" title="Play from here" aria-label="Play from this section" onClick={() => void studioEngine.play(cur.start)}><Play size={12} /></button>
              <button className="st-mini" title="Loop this section" onClick={() => edit('Loop section', (p) => ({ ...p, loop: { on: true, start: cur.start, end: cur.end } }))}><Repeat size={12} /> Loop</button>
              <button className="st-mini" title="Play it again right after itself" onClick={() => land(sel, sel + 1, true)}><Copy size={12} /> Repeat</button>
              <button className="st-mini" title="Open an empty section of four bars after this one" onClick={() => add(sel + 1)}><Plus size={12} /> Insert after</button>
              <button className="st-mini" title="Start a new section at the playhead" onClick={() => split(sel)}><Scissors size={12} /> Split</button>
              {secs.length > 1 && <button className="st-mini" title="Make it one section with its neighbour; nothing in the song changes" onClick={() => { edit('Join sections', (p) => joinSection(p, sel)); setSel(Math.max(0, sel - 1)); }}><Merge size={12} /> Join</button>}
              <button className="st-mini danger" title="Delete the section and everything in it" aria-label="Delete section" onClick={() => remove(sel)}><Trash2 size={12} /></button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
