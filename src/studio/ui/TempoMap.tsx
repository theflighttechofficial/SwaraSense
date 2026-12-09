// Tempo map and meter map editor: tempo changes (jumps or ramps) and time-signature changes after the start.
// The starting tempo and meter stay in the transport bar; this panel lists what happens later in the song.
import { Plus, Trash2, X } from 'lucide-react';
import type { Project } from '../model';
import { useStudio } from '../store';
import { meterOf, tempoOf, type MeterPoint, type TempoPoint } from '../tempo';

const METERS = ['2/4', '3/4', '4/4', '5/4', '6/8', '7/8', '9/8', '7/4', '12/8'];

/** beat -> 1-based bar and beat (in the bar's denominator units) */
function barBeat(p: Project, beat: number): { bar: number; beat: number } {
  const b = meterOf(p).barAt(beat);
  return { bar: b.bar + 1, beat: Math.round(((beat - b.beat) / (4 / b.den)) * 100) / 100 + 1 };
}

function toBeat(p: Project, bar: number, beatInBar: number): number {
  const M = meterOf(p);
  const b = M.barAt(M.barStart(Math.max(0, bar - 1)));
  return b.beat + Math.max(0, Math.min(b.num - 1, beatInBar - 1)) * (4 / b.den);
}

export function TempoMapPanel({ project, position, onClose }: { project: Project; position: number; onClose: () => void }) {
  const { edit } = useStudio();
  const tempos = project.tempoMap ?? [];
  const meters = project.meterMap ?? [];
  const setTempos = (label: string, list: TempoPoint[], merge?: string) => edit(label, (p) => {
    const sorted = list.filter((x) => x.beat > 0).sort((a, b) => a.beat - b.beat);
    const q: Project = { ...p, tempoMap: sorted };
    if (!sorted.length) delete q.tempoMap;
    return q;
  }, merge);
  const setMeters = (label: string, list: MeterPoint[]) => edit(label, (p) => {
    const byBar = new Map(list.filter((x) => x.bar > 0).map((x) => [x.bar, x]));
    const sorted = [...byBar.values()].sort((a, b) => a.bar - b.bar);
    const q: Project = { ...p, meterMap: sorted };
    if (!sorted.length) delete q.meterMap;
    return q;
  });
  const T = tempoOf(project);
  const at = barBeat(project, position);
  const addTempo = () => {
    const beat = Math.max(1, toBeat(project, Math.max(2, at.bar), 1));
    if (tempos.some((x) => Math.abs(x.beat - beat) < 1e-6)) return;
    setTempos('Add tempo change', [...tempos, { beat, bpm: Math.round(T.bpmAt(beat)) }]);
  };
  const addMeter = () => {
    const bar = Math.max(1, at.bar); // 0-based index of the next bar after the playhead's bar
    if (meters.some((m) => m.bar === bar)) return;
    const cur = meterOf(project).barAt(meterOf(project).barStart(bar));
    setMeters('Add time signature change', [...meters, { bar, num: cur.num === 4 && cur.den === 4 ? 3 : 4, den: 4 }]);
  };
  return (
    <div className="st-pop st-tempomap" role="dialog" aria-label="Tempo and time-signature changes">
      <header>
        <b>Tempo map</b>
        <span className="muted">Starts at {project.bpm} BPM, {project.timeSig.num}/{project.timeSig.den}</span>
        <button className="st-btn" title="Close" onClick={onClose}><X size={15} /></button>
      </header>
      <section>
        <h4>Tempo changes</h4>
        {!tempos.length && <p className="muted">No tempo changes: the whole song plays at {project.bpm} BPM.</p>}
        {tempos.map((c, i) => {
          const bb = barBeat(project, c.beat);
          const upd = (patch: Partial<TempoPoint>, merge?: string) => setTempos('Edit tempo change', tempos.map((x, k) => (k === i ? { ...x, ...patch } : x)), merge);
          return (
            <div key={i} className="st-maprow">
              <label>Bar <input type="number" min={1} value={bb.bar} onChange={(e) => upd({ beat: toBeat(project, Number(e.target.value) || 1, bb.beat) }, `tbar${i}`)} /></label>
              <label>Beat <input type="number" min={1} step={1} value={bb.beat} onChange={(e) => upd({ beat: toBeat(project, bb.bar, Number(e.target.value) || 1) }, `tbeat${i}`)} /></label>
              <label>BPM <input type="number" min={20} max={400} step={0.5} value={c.bpm} onChange={(e) => { const v = Number(e.target.value); if (v >= 20 && v <= 400) upd({ bpm: v }, `tbpm${i}`); }} /></label>
              <label className="st-check" title="Ramp: change gradually from the previous tempo to this one"><input type="checkbox" checked={!!c.ramp} onChange={(e) => upd({ ramp: e.target.checked || undefined })} /> Ramp</label>
              <button className="st-btn" title="Delete tempo change" onClick={() => setTempos('Delete tempo change', tempos.filter((_, k) => k !== i))}><Trash2 size={14} /></button>
            </div>
          );
        })}
        <button className="st-chipbtn" onClick={addTempo}><Plus size={13} /> Add at bar {Math.max(2, at.bar)}</button>
      </section>
      <section>
        <h4>Time-signature changes</h4>
        {!meters.length && <p className="muted">No changes: every bar is {project.timeSig.num}/{project.timeSig.den}.</p>}
        {meters.map((m, i) => (
          <div key={i} className="st-maprow">
            <label>Bar <input type="number" min={2} value={m.bar + 1} onChange={(e) => { const v = Math.max(2, Math.round(Number(e.target.value) || 2)); setMeters('Move time signature change', meters.map((x, k) => (k === i ? { ...x, bar: v - 1 } : x))); }} /></label>
            <label>Meter <select value={`${m.num}/${m.den}`} onChange={(e) => { const [n, d] = e.target.value.split('/').map(Number); setMeters('Edit time signature change', meters.map((x, k) => (k === i ? { ...x, num: n, den: d } : x))); }}>
              {METERS.map((x) => <option key={x}>{x}</option>)}
            </select></label>
            <button className="st-btn" title="Delete time signature change" onClick={() => setMeters('Delete time signature change', meters.filter((_, k) => k !== i))}><Trash2 size={14} /></button>
          </div>
        ))}
        <button className="st-chipbtn" onClick={addMeter}><Plus size={13} /> Add at bar {Math.max(1, at.bar) + 1}</button>
      </section>
      <p className="muted small">Notes and drum hits stay on their beats when the tempo changes. Audio regions keep their recorded speed (time-stretching to follow tempo changes comes with audio warping).</p>
    </div>
  );
}
