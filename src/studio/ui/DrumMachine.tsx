// The drum machine editor (Phase 8, FEATURES.md F8.3): a pattern of lanes and steps that a drum region plays over
// its length. Click a step to add or remove it (Shift = soft), Alt-click for a roll / ratchet, Ctrl-click for a
// probability, right-click for a flam. Lanes have their own length (polymetre), rate and swing, Euclidean fills, and
// all start again at each sama. Patterns chain on the timeline as regions, one after another.
import { useState } from 'react';
import { Plus, Sparkles, Link2, Trash2 } from 'lucide-react';
import { studioEngine } from '../engine';
import { euclidLane, fillPattern, newPattern, patternBeats } from '../drummachine';
import { uid, type DrumLane, type DrumPattern, type DrumStep, type Project, type Region, type Track } from '../model';
import { useStudio, updateRegion, updateTrack } from '../store';
import { usePosition } from './hooks';

const RATES: { v: number; l: string }[] = [{ v: 2, l: '1/8' }, { v: 3, l: '1/8 triplet' }, { v: 4, l: '1/16' }, { v: 5, l: 'khanda 1/5' }, { v: 6, l: '1/16 triplet' }, { v: 7, l: 'misra 1/7' }, { v: 8, l: '1/32' }];
const PROBS = [1, 0.75, 0.5, 0.25];

/** Pads to start a new pattern with: kick, snare (or clap), closed hat, then whatever the kit has. */
function startPads(pads: string[]): string[] {
  const pick = (...ids: string[]) => ids.find((x) => pads.includes(x));
  const first = [pick('kick', 'thom', 'ge', 'thavil_bass', 'dhol'), pick('snare', 'clap', 'tha', 'na', 'parai'), pick('hat', 'shaker', 'ka', 'tin', 'manjira')].filter((x): x is string => !!x);
  return first.length ? first : pads.slice(0, 3);
}

export function DrumMachine({ track, region, project, pads, label }: { track: Track; region: Region; project: Project; pads: string[]; label: (s: string) => string }) {
  const { edit, select } = useStudio();
  const pos = usePosition();
  const [euk, setEuk] = useState<Record<number, number>>({});
  const patterns = track.patterns ?? [];
  const pt = patterns.find((x) => x.id === region.pattern);
  const bpb = project.timeSig.num * (4 / project.timeSig.den);

  const setPatterns = (labelText: string, fn: (ps: DrumPattern[]) => DrumPattern[], merge?: string) =>
    edit(labelText, (p) => updateTrack(p, track.id, (t) => ({ ...t, patterns: fn(t.patterns ?? []) })), merge);
  const setPattern = (labelText: string, fn: (x: DrumPattern) => DrumPattern, merge?: string) =>
    pt && setPatterns(labelText, (ps) => ps.map((x) => (x.id === pt.id ? fn(x) : x)), merge);
  const setLane = (labelText: string, i: number, fn: (l: DrumLane) => DrumLane, merge?: string) =>
    setPattern(labelText, (x) => ({ ...x, lanes: x.lanes.map((l, k) => (k === i ? fn(l) : l)) }), merge);
  const playPattern = (id: string) => edit('Region pattern', (p) => updateRegion(p, track.id, region.id, (r) => {
    const out = { ...r };
    if (id) out.pattern = id; else delete out.pattern;
    return out;
  }));

  const create = () => {
    const np = newPattern(`Pattern ${patterns.length + 1}`, startPads(pads), bpb, 4);
    edit('New drum pattern', (p) => updateRegion(updateTrack(p, track.id, (t) => ({ ...t, patterns: [...(t.patterns ?? []), np] })), track.id, region.id, (r) => ({ ...r, pattern: np.id })));
  };
  /** a new region right after the last one on this track, playing `id` for one sama */
  const chain = (id: string) => {
    const p = patterns.find((x) => x.id === id);
    if (!p) return;
    const start = Math.max(...track.regions.map((r) => r.start + r.length));
    const r: Region = { id: uid('rgn'), name: p.name, start, length: patternBeats(p), pattern: id };
    edit('Chain pattern', (q) => updateTrack(q, track.id, (t) => ({ ...t, regions: [...t.regions, r] })));
    select(track.id, r.id);
  };

  if (!pt) {
    return (
      <div className="st-dm st-dm-empty">
        <p className="muted">This region plays no pattern. A pattern repeats over the whole region; its lanes all start again at each sama.</p>
        <div className="st-row-btns">
          <button className="btn small primary" onClick={create}><Plus size={14} /> New pattern</button>
          {patterns.length > 0 && <label className="st-inline">or play <select aria-label="Pattern for this region" value="" onChange={(e) => playPattern(e.target.value)}>
            <option value="">choose…</option>{patterns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select></label>}
        </div>
      </div>
    );
  }

  const cell = Math.max(18, Math.min(30, 480 / pt.steps));
  const cycle = patternBeats(pt);
  const local = pos - region.start;
  const head = local >= 0 && local <= region.length ? (local % cycle) / cycle : -1;
  const cellClick = (li: number, k: number, e: React.MouseEvent) => {
    const lane = pt.lanes[li];
    const cur = lane.steps[k] ?? null;
    let next: DrumStep | null;
    if (e.altKey && cur) next = { ...cur, r: ((cur.r ?? 1) % 4) + 1 };
    else if ((e.ctrlKey || e.metaKey) && cur) { const i = PROBS.indexOf(cur.p ?? 1); const p = PROBS[(i + 1) % PROBS.length]; next = { ...cur }; if (p >= 1) delete next.p; else next.p = p; }
    else if (cur && !e.shiftKey) next = null;
    else { next = { v: e.shiftKey ? 0.45 : 0.85 }; void studioEngine.preview(track, lane.pad, project); }
    if (next && next.r === 1) delete next.r;
    setLane(next ? 'Drum step' : 'Remove drum step', li, (l) => { const steps = [...l.steps]; while (steps.length <= k) steps.push(null); steps[k] = next; return { ...l, steps }; });
  };
  const flam = (li: number, k: number, e: React.MouseEvent) => {
    e.preventDefault();
    const cur = pt.lanes[li].steps[k];
    if (!cur) return;
    setLane('Flam', li, (l) => { const steps = [...l.steps]; const s = { ...cur }; if (s.f) delete s.f; else s.f = 0.03; steps[k] = s; return { ...l, steps }; });
  };

  return (
    <div className="st-dm">
      <div className="st-pr-tools">
        <label className="st-inline">Pattern <select aria-label="Pattern for this region" value={pt.id} onChange={(e) => playPattern(e.target.value)}>
          {patterns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="">(none: hits only)</option>
        </select></label>
        <input className="st-dm-name" aria-label="Pattern name" value={pt.name} onChange={(e) => setPattern('Rename pattern', (x) => ({ ...x, name: e.target.value }), `pname-${pt.id}`)} />
        <span className="muted">{pt.steps} steps · {cycle} beats a sama</span>
        <label className="st-inline" title="Swing: delays every second step">swing <input type="range" min={0} max={0.75} step={0.05} value={pt.swing} onChange={(e) => setPattern('Pattern swing', (x) => ({ ...x, swing: Number(e.target.value) }), `pswing-${pt.id}`)} /> {Math.round(pt.swing * 100)}%</label>
        <button className="st-mini" onClick={create}><Plus size={13} /> New</button>
        <button className="st-mini" title="A fill over the last beat, as a new pattern placed after the last region" onClick={() => {
          const f = fillPattern(pt, (patterns.length + 1) * 7919);
          const start = Math.max(...track.regions.map((r) => r.start + r.length));
          const r: Region = { id: uid('rgn'), name: f.name, start, length: patternBeats(f), pattern: f.id };
          edit('Drum fill', (q) => updateTrack(q, track.id, (t) => ({ ...t, patterns: [...(t.patterns ?? []), f], regions: [...t.regions, r] })));
        }}><Sparkles size={13} /> Fill</button>
        <button className="st-mini" title="Chain: play this pattern again in a new region after the last one" onClick={() => chain(pt.id)}><Link2 size={13} /> Chain</button>
        <span className="st-sp" />
        <span className="muted">click = step · Shift = soft · Alt = roll · Ctrl = chance · right-click = flam</span>
      </div>
      <div className="st-dm-lanes">
        {pt.lanes.map((lane, li) => {
          const len = Math.min(lane.steps.length || pt.steps, lane.len ?? (lane.steps.length || pt.steps));
          const div = lane.div ?? pt.div;
          const n = Math.max(pt.steps, Math.round(cycle * div));
          const w = (pt.steps * cell) / n;
          return (
            <div key={li} className={`st-dm-lane ${lane.mute ? 'muted' : ''}`} data-pad={lane.pad}>
              <div className="st-dm-head">
                <select aria-label="Lane sound" value={lane.pad} onChange={(e) => setLane('Lane sound', li, (l) => ({ ...l, pad: e.target.value }))}>
                  {[...new Set([lane.pad, ...pads])].map((s) => <option key={s} value={s}>{label(s)}</option>)}
                </select>
                <label title="Lane length in steps (a shorter lane repeats on its own, then starts again at the sama)">len <input type="number" min={1} max={64} value={len} aria-label="Lane length" onChange={(e) => {
                  const v = Math.max(1, Math.min(64, Math.round(Number(e.target.value) || 1)));
                  setLane('Lane length', li, (l) => { const steps = [...l.steps]; while (steps.length < v) steps.push(null); return { ...l, steps, len: v }; }, `len-${pt.id}-${li}`);
                }} /></label>
                <select aria-label="Lane rate" title="Steps per beat for this lane" value={div} onChange={(e) => setLane('Lane rate', li, (l) => ({ ...l, div: Number(e.target.value) }))}>
                  {RATES.map((r) => <option key={r.v} value={r.v}>{r.l}</option>)}
                </select>
                <label title="Euclidean: spread this many hits as evenly as possible over the lane length">E <input type="number" min={0} max={len} value={euk[li] ?? Math.max(1, Math.round(len / 4))} aria-label="Euclidean hits" onChange={(e) => setEuk({ ...euk, [li]: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /></label>
                <button className="st-mini" title="Fill the lane with the Euclidean rhythm" onClick={() => setLane('Euclidean lane', li, (l) => euclidLane(l, Math.min(len, euk[li] ?? Math.max(1, Math.round(len / 4))), len))}>Euclid</button>
                <button className={`st-mini ${lane.mute ? 'on' : ''}`} aria-pressed={!!lane.mute} onClick={() => setLane('Mute lane', li, (l) => ({ ...l, mute: !l.mute }))}>M</button>
                <button className="st-mini danger" title="Remove lane" onClick={() => setPattern('Remove lane', (x) => ({ ...x, lanes: x.lanes.filter((_, k) => k !== li) }))}><Trash2 size={12} /></button>
              </div>
              <div className="st-dm-steps" style={{ width: pt.steps * cell }}>
                {Array.from({ length: n }, (_, k) => {
                  const s = lane.steps[k % len] ?? null;
                  const echo = k >= len;
                  const beat = (k / div) % 1 < 1e-9;
                  return (
                    <button key={k} className={`st-dm-step ${s ? 'on' : ''} ${echo ? 'echo' : ''} ${beat ? 'beat' : ''}`} style={{ width: w - 2, ['--c' as string]: track.color, opacity: s ? 0.4 + s.v * 0.6 : undefined }}
                      aria-label={`${lane.pad} step ${k + 1}${s ? ' on' : ''}`} disabled={echo}
                      onClick={(e) => cellClick(li, k, e)} onContextMenu={(e) => flam(li, k, e)}>
                      {s && (s.r ?? 1) > 1 ? `×${s.r}` : ''}{s && s.p !== undefined ? `${Math.round(s.p * 100)}` : ''}{s?.f ? 'ғ' : ''}
                    </button>
                  );
                })}
                {head >= 0 && <div className="st-pr-head" style={{ left: head * pt.steps * cell }} />}
              </div>
            </div>
          );
        })}
        <div className="st-row-btns">
          <label className="st-inline">Add lane <select aria-label="Add lane" value="" onChange={(e) => {
            const pad = e.target.value;
            if (pad) setPattern('Add lane', (x) => ({ ...x, lanes: [...x.lanes, { pad, steps: Array(x.steps).fill(null) }] }));
          }}><option value="">sound…</option>{pads.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></label>
        </div>
      </div>
    </div>
  );
}
