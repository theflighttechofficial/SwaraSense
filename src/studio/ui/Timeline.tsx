// Arrange view: ruler, markers, loop range, chord track, tracks with regions, automation lanes and the playhead.
import { useEffect, useRef, useState, type PointerEvent as RPE } from 'react';
import { Trash2, Plus, Drum, Music2, AudioLines, FileAudio, FileMusic, Activity, AlertTriangle, Snowflake } from 'lucide-react';
import { useStore } from '../../state/store';
import { unlockAudio } from '../../engine/context';
import { freezeTrack, studioEngine } from '../engine';
import { cannotFreeze, isFrozen } from '../freeze';
import { projectEnd, autoValue } from '../compile';
import { putClip, loadBuffer, peaksOf } from '../clips';
import { importMidiInto } from '../exporter';
import { beatsFor, beatsPerBar, newTrack, secondsBetween, uid, type AutoPoint, type Project, type Region, type Track } from '../model';
import { useStudio, updateTrack, updateRegion, snapBeat } from '../store';
import { meterOf } from '../tempo';
import { shiftFlexStart } from '../audio/warp';
import { automatable, type AutoParam } from '../mix/registry';
import { drawStroke, ramp } from '../mix/autorec';
import { updateBus } from '../mix/ops';
import { usePosition } from './hooks';
import { InstrumentPicker } from './InstrumentPicker';
import { applyPick, auditionOf } from '../instruments/pick';
import { patchSamples } from '../instruments/sampler';
import { touchRecent, useLibrary } from '../library/library';
import { useUserLookup } from './sounds';
import { ArrangerLane } from './ArrangerLane';
import { ChordLane } from './ChordLane';

const ROW = 66;
const AUTO_ROW = 54;
const HEAD = 212;

type Drag =
  | { kind: 'move' | 'resize' | 'trim'; region: Region; track: string; x0: number; moved: boolean }
  | { kind: 'loop'; b0: number }
  | { kind: 'auto'; track: string; param: string; index: number; lane: DOMRect }
  /** 3.0 (Phase 10): a freehand stroke, or a straight ramp (Shift-drag), over the lane as it was before */
  | { kind: 'draw'; track: string; param: string; lane: DOMRect; orig: AutoPoint[]; pts: AutoPoint[]; key: string }
  | { kind: 'ramp'; track: string; param: string; lane: DOMRect; orig: AutoPoint[]; b0: number; v0: number; key: string };


export function Timeline() {
  const project = useStudio((s) => s.project);
  const { zoom, snap, selTrack, selRegion, select, edit, showAutomation, setView } = useStudio();
  const toast = useStore((s) => s.toast);
  const pos = usePosition();
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const audioIn = useRef<HTMLInputElement>(null);
  const midiIn = useRef<HTMLInputElement>(null);
  const [autoParam, setAutoParam] = useState<Record<string, string>>({});
  const [autoTool, setAutoTool] = useState<'points' | 'draw'>('points');
  const [renaming, setRenaming] = useState<number | null>(null);

  const bpb = beatsPerBar(project);
  const total = Math.max(project.lengthBeats, projectEnd(project)) + bpb * 16;
  const width = total * zoom;
  const beatAt = (clientX: number) => {
    const el = scroller.current!;
    const r = el.getBoundingClientRect();
    return Math.max(0, (clientX - r.left - HEAD + el.scrollLeft) / zoom);
  };

  // follow the playhead while playing
  useEffect(() => {
    const el = scroller.current;
    if (!el || !studioEngine.playing) return;
    const x = pos * zoom;
    const view = el.clientWidth - HEAD;
    if (x < el.scrollLeft || x > el.scrollLeft + view - 40) el.scrollLeft = Math.max(0, x - 60);
  }, [pos, zoom]);

  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setView({ zoom: Math.max(4, Math.min(160, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15))) });
  };

  // ---------------------------------------------------------------- region drag / resize / trim
  const startRegion = (e: RPE, track: Track, region: Region, kind: 'move' | 'resize' | 'trim') => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    select(track.id, region.id);
    drag.current = { kind, region, track: track.id, x0: e.clientX, moved: false };
  };

  const onMove = (e: RPE) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'loop') {
      const b = snapBeat(project, beatAt(e.clientX), snap === 'off' ? 'beat' : snap);
      const [s, en] = b >= d.b0 ? [d.b0, b] : [b, d.b0];
      if (en > s) edit('Set loop', (p) => ({ ...p, loop: { on: true, start: s, end: en } }), 'loop-drag');
      return;
    }
    if (d.kind === 'draw' || d.kind === 'ramp') {
      const tr0 = project.tracks.find((x) => x.id === d.track);
      if (!tr0) return;
      const b = d.kind === 'ramp' ? snapBeat(project, beatAt(e.clientX), snap) : beatAt(e.clientX);
      const v = valueFromY(tr0, d.param, e.clientY, d.lane);
      let lane: AutoPoint[];
      if (d.kind === 'draw') { d.pts.push({ t: b, v }); lane = drawStroke(d.orig, d.pts); } else lane = ramp(d.orig, d.b0, d.v0, b, v);
      edit(d.kind === 'draw' ? 'Draw automation' : 'Automation ramp', (p) => updateTrack(p, d.track, (tr) => ({ ...tr, automation: { ...tr.automation, [d.param]: lane } })), d.key);
      return;
    }
    if (d.kind === 'auto') {
      const tr0 = project.tracks.find((x) => x.id === d.track);
      if (!tr0) return;
      const t = snapBeat(project, beatAt(e.clientX), snap);
      const v = valueFromY(tr0, d.param, e.clientY, d.lane);
      edit('Move automation point', (p) => updateTrack(p, d.track, (tr) => {
        const pts = [...(tr.automation[d.param] ?? [])];
        pts[d.index] = { t, v };
        return { ...tr, automation: { ...tr.automation, [d.param]: pts } };
      }), `auto-${d.track}-${d.index}`);
      return;
    }
    const dxBeats = (e.clientX - d.x0) / zoom;
    if (!d.moved && Math.abs(e.clientX - d.x0) < 3) return;
    d.moved = true;
    const r = d.region;
    if (d.kind === 'move') {
      const start = snapBeat(project, r.start + dxBeats, snap);
      const lane = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('[data-lane]') as HTMLElement | null;
      const target = lane?.dataset.lane ?? d.track;
      const from = project.tracks.find((t) => t.id === d.track)!;
      const to = project.tracks.find((t) => t.id === target);
      const dest = to && to.kind === from.kind ? to.id : d.track;
      edit('Move region', (p) => {
        let q = updateTrack(p, d.track, (t) => ({ ...t, regions: t.regions.filter((x) => x.id !== r.id) }));
        q = updateTrack(q, dest, (t) => ({ ...t, regions: [...t.regions.filter((x) => x.id !== r.id), { ...r, start }] }));
        return q;
      }, `move-${r.id}`);
      if (dest !== d.track) { d.track = dest; select(dest, r.id); }
    } else if (d.kind === 'resize') {
      const endB = snapBeat(project, r.start + r.length + dxBeats, snap);
      let length = Math.max(snap === 'off' ? 0.125 : 0.25, endB - r.start);
      if (r.audio) length = Math.min(length, beatsFor(project, r.start, r.audio.duration - r.audio.offset));
      edit('Resize region', (p) => updateRegion(p, d.track, r.id, (x) => ({ ...x, length })), `resize-${r.id}`);
    } else {
      const end = r.start + r.length;
      let start = Math.min(end - 0.25, snapBeat(project, r.start + dxBeats, snap));
      if (r.audio) start = Math.max(start, r.start + beatsFor(project, r.start, -r.audio.offset));
      start = Math.max(0, start);
      const delta = start - r.start;
      edit('Trim region', (p) => updateRegion(p, d.track, r.id, () => ({
        ...r, start, length: end - start,
        ...(r.notes ? { notes: r.notes.map((n) => ({ ...n, t: n.t - delta })) } : {}),
        ...(r.hits ? { hits: r.hits.map((h) => ({ ...h, t: h.t - delta })) } : {}),
        ...(r.audio ? { audio: { ...r.audio, offset: Math.max(0, r.audio.offset + secondsBetween(project, r.start, start)), ...(r.audio.flex ? { flex: shiftFlexStart(r.audio.flex, start - r.start) } : {}) } } : {}),
      })), `trim-${r.id}`);
    }
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'auto') {
      // keep lanes time-ordered (merged into the drag's undo step)
      edit('Move automation point', (p) => updateTrack(p, d.track, (tr) => ({ ...tr, automation: { ...tr.automation, [d.param]: [...(tr.automation[d.param] ?? [])].sort((x, y) => x.t - y.t) } })), `auto-${d.track}-${d.index}`);
    }
  };

  // ---------------------------------------------------------------- lanes
  const newRegionAt = (track: Track, beat: number) => {
    if (track.kind === 'audio') { toast('Record or import audio to add a clip to an audio track', 'info'); return; }
    const start = snapBeat(project, beat, 'bar') > beat ? snapBeat(project, beat - bpb / 2, 'bar') : snapBeat(project, beat, 'bar');
    const region: Region = { id: uid('rgn'), name: '', start: Math.max(0, start), length: bpb * 2, ...(track.kind === 'drums' ? { hits: [] } : { notes: [] }) };
    edit('New region', (p) => updateTrack(p, track.id, (t) => ({ ...t, regions: [...t.regions, region] })));
    select(track.id, region.id);
    setView({ panel: 'editor' });
  };

  const addTrack = (kind: Track['kind']) => {
    const n = project.tracks.length;
    const name = kind === 'drums' ? 'Drums' : kind === 'audio' ? `Audio ${project.tracks.filter((t) => t.kind === 'audio').length + 1}` : `Instrument ${n + 1}`;
    const t = newTrack(kind, name, n, kind === 'instrument' ? 'epiano' : undefined);
    edit(`Add ${kind} track`, (p) => ({ ...p, tracks: [...p.tracks, t] }));
    select(t.id, null);
  };

  const importAudio = async (f: File) => {
    try {
      const id = uid('clip');
      await putClip(id, f);
      const ctx = await unlockAudio();
      const buf = await loadBuffer(id, ctx);
      if (!buf) throw new Error('Could not read that audio file.');
      const p = useStudio.getState().project;
      const t = newTrack('audio', f.name.replace(/\.[^.]+$/, '').slice(0, 40), p.tracks.length);
      const at = snapBeat(p, studioEngine.position, 'beat');
      t.regions = [{ id: uid('rgn'), name: t.name, start: at, length: beatsFor(p, at, buf.duration), audio: { clipId: id, offset: 0, duration: buf.duration, gain: 1, fadeIn: 0.005, fadeOut: 0.01, peaks: peaksOf(buf, 800) } }];
      edit('Import audio', (q) => ({ ...q, tracks: [...q.tracks, t] }));
      select(t.id, t.regions[0].id);
      toast(`Imported ${buf.duration.toFixed(1)} s of audio`, 'ok');
    } catch (e) { toast((e as Error).message || 'This audio format is not supported here', 'error'); }
  };

  const importMidi = async (f: File) => {
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const before = useStudio.getState().project.tracks.length;
      edit('Import MIDI', (p) => importMidiInto(p, bytes, f.name.replace(/\.[^.]+$/, '')));
      toast(`Imported ${useStudio.getState().project.tracks.length - before} MIDI track(s)`, 'ok');
    } catch (e) { toast((e as Error).message, 'error'); }
  };

  const deleteTrack = (t: Track) => {
    if (t.regions.length && !confirm(`Delete “${t.name}” and its ${t.regions.length} region(s)? (Undo brings it back.)`)) return;
    edit('Delete track', (p) => ({ ...p, tracks: p.tracks.filter((x) => x.id !== t.id) }));
    if (selTrack === t.id) select(null, null);
  };

  // ---------------------------------------------------------------- automation
  // 3.0 (Phase 10): any parameter in the registry (src/studio/mix/registry.ts), not only volume and pan
  const paramOf = (t: Track, param: string): AutoParam => automatable(project, { kind: 'track', t }).find((a) => a.id === param)
    ?? { id: param, label: param, group: '', min: 0, max: 1, value: 0 };
  const valueFromY = (t: Track, param: string, clientY: number, lane: DOMRect) => {
    const a = paramOf(t, param);
    const f = 1 - Math.max(0, Math.min(1, (clientY - lane.top - 4) / (lane.height - 8)));
    const step = (a.max - a.min) / 300;
    return Math.round((a.min + f * (a.max - a.min)) / step) * step;
  };
  const addPoint = (e: RPE, t: Track, param: string) => {
    const lane = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const orig = t.automation[param] ?? [];
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (e.shiftKey || autoTool === 'draw') {
      const b = e.shiftKey ? snapBeat(project, beatAt(e.clientX), snap) : beatAt(e.clientX);
      const v = valueFromY(t, param, e.clientY, lane);
      const key = `${e.shiftKey ? 'ramp' : 'draw'}-${t.id}-${Date.now()}`;
      drag.current = e.shiftKey ? { kind: 'ramp', track: t.id, param, lane, orig, b0: b, v0: v, key } : { kind: 'draw', track: t.id, param, lane, orig, pts: [{ t: b, v }], key };
      return;
    }
    const beat = snapBeat(project, beatAt(e.clientX), snap);
    const v = valueFromY(t, param, e.clientY, lane);
    const pts = [...orig.filter((x) => Math.abs(x.t - beat) > 1e-6), { t: beat, v }].sort((a, b) => a.t - b.t);
    edit('Add automation point', (p) => updateTrack(p, t.id, (tr) => ({ ...tr, automation: { ...tr.automation, [param]: pts } })));
    const index = pts.findIndex((x) => x.t === beat);
    drag.current = { kind: 'auto', track: t.id, param, index, lane };
  };
  const removePoint = (t: Track, param: string, i: number) =>
    edit('Delete automation point', (p) => updateTrack(p, t.id, (tr) => ({ ...tr, automation: { ...tr.automation, [param]: (tr.automation[param] ?? []).filter((_, k) => k !== i) } })));

  // track stacks: the tracks of a collapsed group bus are folded under one row (3.0, Phase 10)
  const stacks = new Map((project.buses ?? []).filter((b) => b.kind === 'group').map((b) => [b.id, b]));
  const folded = (t: Track) => !!t.output && !!stacks.get(t.output)?.collapsed;
  const firstOf = new Set(project.buses?.filter((b) => b.kind === 'group').map((b) => project.tracks.find((t) => t.output === b.id)?.id).filter((x): x is string => !!x));

  // ---------------------------------------------------------------- render
  const meter = meterOf(project);
  const barList = meter.bars(total);
  const barStep = zoom * bpb < 28 ? 4 : zoom * bpb < 60 ? 2 : 1;

  return (
    <div className="st-timeline" ref={scroller} onWheel={onWheel} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div className="st-inner" style={{ width: width + HEAD }}>
        <div className="st-ruler-row">
          <div className="st-corner">
            <button className={`st-chipbtn ${showAutomation ? 'on' : ''}`} aria-pressed={showAutomation} onClick={() => setView({ showAutomation: !showAutomation })} title="Show automation lanes (any mixer, effect or synth parameter)"><Activity size={14} /> Automation</button>
            {showAutomation && (
              <button className={`st-chipbtn ${autoTool === 'draw' ? 'on' : ''}`} aria-pressed={autoTool === 'draw'} onClick={() => setAutoTool(autoTool === 'draw' ? 'points' : 'draw')}
                title="Draw automation freehand. Off: click to add points. Shift-drag draws a straight ramp either way">Draw</button>
            )}
          </div>
          <div className="st-ruler" style={{ width }}>
            <div
              className="st-loopstrip"
              title="Drag to set the loop range"
              onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); drag.current = { kind: 'loop', b0: snapBeat(project, beatAt(e.clientX), snap === 'off' ? 'beat' : snap) }; }}
            >
              {project.loop.end > project.loop.start && (
                <div className={`st-loop ${project.loop.on ? 'on' : ''}`} style={{ left: project.loop.start * zoom, width: (project.loop.end - project.loop.start) * zoom }} />
              )}
            </div>
            <div className="st-bars" onPointerDown={(e) => studioEngine.seek(snapBeat(project, beatAt(e.clientX), snap === 'off' ? 'off' : 'beat'))} title="Click to move the playhead">
              {barList.map((b, i) => {
                const change = i > 0 && (b.num !== barList[i - 1].num || b.den !== barList[i - 1].den);
                if (b.bar % barStep !== 0 && !change) return null;
                return <span key={b.bar} className={`st-bar ${change ? 'meter' : ''}`} style={{ left: b.beat * zoom }}>{b.bar + 1}{change && <em>{b.num}/{b.den}</em>}</span>;
              })}
            </div>
            <div className="st-markers" onDoubleClick={(e) => {
              const t = snapBeat(project, beatAt(e.clientX), 'bar');
              edit('Add marker', (p) => ({ ...p, markers: [...p.markers, { t, name: `Marker ${p.markers.length + 1}`, color: '#7048e8' }].sort((a, b) => a.t - b.t) }));
            }} title="Double-click to add a marker">
              {project.markers.map((m, i) => (
                <span key={i} className="st-marker" style={{ left: m.t * zoom, borderColor: m.color }}
                  onClick={(e) => { e.stopPropagation(); studioEngine.seek(m.t); }}
                  onDoubleClick={(e) => { e.stopPropagation(); setRenaming(i); }}
                  onContextMenu={(e) => { e.preventDefault(); edit('Delete marker', (p) => ({ ...p, markers: p.markers.filter((_, k) => k !== i) })); }}
                  title={`${m.name} — click to jump, double-click to rename, right-click to delete`}>
                  {renaming === i ? (
                    <input autoFocus defaultValue={m.name} onBlur={(e) => { const name = e.target.value.trim() || m.name; edit('Rename marker', (p) => ({ ...p, markers: p.markers.map((x, k) => (k === i ? { ...x, name } : x)) })); setRenaming(null); }}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur(); }} />
                  ) : m.name}
                </span>
              ))}
            </div>
          </div>
        </div>

        <ArrangerLane width={width} zoom={zoom} beatAt={beatAt} />
        <ChordLane width={width} zoom={zoom} beatAt={beatAt} />

        {project.tracks.map((t) => {
          const param = autoParam[t.id] ?? 'volume';
          const pa = paramOf(t, param);
          const lanePts = t.automation[param] ?? [];
          const stack = t.output ? stacks.get(t.output) : undefined;
          if (folded(t)) {
            if (!firstOf.has(t.id)) return null;
            const n = project.tracks.filter((x) => x.output === stack!.id).length;
            return (
              <div key={t.id} className="st-track st-stackrow" style={{ ['--c' as string]: stack!.color }}>
                <div className="st-row" style={{ height: 30 }}>
                  <div className="st-head st-stackhead">
                    <i className="st-color" />
                    <button className="st-mini" aria-expanded={false} title="Show the tracks of this stack" onClick={() => edit('Open stack', (p) => updateBus(p, stack!.id, (b) => ({ ...b, collapsed: false })))}>▸ {stack!.name}</button>
                    <span className="muted">{n} track{n === 1 ? '' : 's'}</span>
                  </div>
                  <div className="st-lane st-stacklane" style={{ width }} />
                </div>
              </div>
            );
          }
          return (
            <div key={t.id} className={`st-track ${selTrack === t.id ? 'sel' : ''}`}>
              <div className="st-row" style={{ height: ROW }}>
                <TrackHeader t={t} project={project} onDelete={() => deleteTrack(t)} />
                <div className="st-lane" data-lane={t.id} style={{ width }} onPointerDown={() => select(t.id, null)} onDoubleClick={(e) => newRegionAt(t, beatAt(e.clientX))}>
                  <Grid total={total} bpb={bpb} zoom={zoom} bars={meter.constant ? null : barList.map((b) => b.beat)} />
                  {t.regions.map((r) => (
                    <div key={r.id} className={`st-region ${selRegion === r.id ? 'sel' : ''} ${t.mix.mute ? 'muted' : ''}`}
                      style={{ left: r.start * zoom, width: Math.max(4, r.length * zoom), ['--c' as string]: t.color }}
                      onPointerDown={(e) => startRegion(e, t, r, 'move')}
                      onDoubleClick={(e) => { e.stopPropagation(); select(t.id, r.id); setView({ panel: 'editor' }); }}
                      title={`${r.name || t.name} — drag to move, edges to resize, double-click to edit, S splits at the playhead`}>
                      <span className="st-rname">{r.name || (r.audio ? 'Audio' : t.kind === 'drums' ? 'Beat' : 'Notes')}</span>
                      <RegionPreview r={r} p={project} />
                      <i className="st-edge l" onPointerDown={(e) => startRegion(e, t, r, 'trim')} />
                      <i className="st-edge r" onPointerDown={(e) => startRegion(e, t, r, 'resize')} />
                    </div>
                  ))}
                </div>
              </div>
              {showAutomation && (
                <div className="st-row st-autorow" style={{ height: AUTO_ROW }}>
                  <div className="st-head st-autohead">
                    <select value={param} onChange={(e) => setAutoParam({ ...autoParam, [t.id]: e.target.value })} aria-label="Automation parameter">
                      {[...new Set(automatable(project, { kind: 'track', t }).map((a) => a.group))].map((g) => (
                        <optgroup key={g} label={g}>
                          {automatable(project, { kind: 'track', t }).filter((a) => a.group === g).map((a) => <option key={a.id} value={a.id}>{(t.automation[a.id]?.length ? '● ' : '') + a.label}</option>)}
                        </optgroup>
                      ))}
                    </select>
                    {lanePts.length > 0 && <button className="st-mini" title="Clear this lane" onClick={() => edit('Clear automation', (p) => updateTrack(p, t.id, (tr) => ({ ...tr, automation: { ...tr.automation, [param]: [] } })))}>Clear</button>}
                  </div>
                  <div className="st-lane st-autolane" data-autolane={`${t.id}:${param}`} style={{ width }} onPointerDown={(e) => addPoint(e, t, param)}
                    title={autoTool === 'draw' ? 'Drag to draw; Shift-drag for a straight ramp' : 'Click to add a point, drag to move, double-click a point to delete; Shift-drag for a straight ramp'}>
                    <AutoLine pts={lanePts} fallback={pa.value} range={[pa.min, pa.max]} zoom={zoom} width={width} height={AUTO_ROW}
                      onGrab={(i, e) => { if (autoTool === 'draw' || e.shiftKey) return; e.stopPropagation(); (e.target as Element).setPointerCapture(e.pointerId); drag.current = { kind: 'auto', track: t.id, param, index: i, lane: (e.currentTarget.parentElement!.parentElement as HTMLElement).getBoundingClientRect() }; }}
                      onRemove={(i) => removePoint(t, param, i)} />
                  </div>
                </div>
              )}
            </div>
          );
        })}

        <div className="st-addrow">
          <div className="st-head st-addhead">
            <button className="st-chipbtn" onClick={() => addTrack('instrument')} title="Add a software-instrument track"><Music2 size={14} /> Instrument</button>
            <button className="st-chipbtn" onClick={() => addTrack('drums')} title="Add a drum / percussion track"><Drum size={14} /> Drums</button>
            <button className="st-chipbtn" onClick={() => addTrack('audio')} title="Add an audio track for recording"><AudioLines size={14} /> Audio</button>
            <button className="st-chipbtn" onClick={() => audioIn.current?.click()} title="Import a WAV / MP3 / OGG file as a new audio track"><FileAudio size={14} /> Import audio</button>
            <button className="st-chipbtn" onClick={() => midiIn.current?.click()} title="Import a .mid file as new tracks"><FileMusic size={14} /> Import MIDI</button>
            <input ref={audioIn} type="file" accept="audio/*,.wav,.mp3,.ogg,.m4a,.flac" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importAudio(f); e.target.value = ''; }} />
            <input ref={midiIn} type="file" accept=".mid,.midi,audio/midi" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importMidi(f); e.target.value = ''; }} />
          </div>
          <div className="st-lane st-empty" style={{ width }}>
            {!project.tracks.some((t) => t.regions.length) && <span className="st-hint"><Plus size={14} /> Double-click a track lane to draw a region, or open <b>Generate</b> below to make a full arrangement.</span>}
          </div>
        </div>

        <div className="st-playhead" style={{ transform: `translateX(${HEAD + pos * zoom}px)` }} />
      </div>
    </div>
  );
}

/** Beat grid; bar lines come from the CSS background for a constant meter, or are drawn one by one after meter changes. */
function Grid({ total, bpb, zoom, bars }: { total: number; bpb: number; zoom: number; bars: number[] | null }) {
  if (!bars) return <div className="st-grid" style={{ width: total * zoom, backgroundSize: `${bpb * zoom}px 100%, ${zoom}px 100%` }} />;
  return (
    <div className="st-grid beats" style={{ width: total * zoom, backgroundSize: `${zoom}px 100%` }}>
      {bars.map((b) => <i key={b} className="st-gridbar" style={{ left: b * zoom }} />)}
    </div>
  );
}

/** Sampler samples of a track that are not in this device's library (null until the library has loaded). */
function useMissingSamples(t: Track): string[] | null {
  const ready = useLibrary((s) => s.ready);
  const samples = useLibrary((s) => s.samples);
  if (t.patch?.engine !== 'sampler') return [];
  if (!ready) return null;
  const have = new Set(samples.map((x) => x.id));
  return patchSamples(t.patch).filter((id) => !have.has(id));
}

/**
 * Freeze (3.0, Phase 11): render the track's instrument and inserts to a file so playback does not run them live.
 * A frozen track whose notes or sound have changed since plays live again; the button then offers to refreeze.
 */
function FreezeButton({ t, project }: { t: Track; project: Project }) {
  const { edit } = useStudio();
  const toast = useStore((s) => s.toast);
  const [busy, setBusy] = useState<number | null>(null);
  const valid = isFrozen(project, t);
  const stale = !!t.freeze && !valid;
  const why = cannotFreeze(t);
  const doFreeze = async () => {
    setBusy(0);
    try {
      const fz = await freezeTrack(useStudio.getState().project, t.id, { onProgress: (f) => setBusy(f) });
      edit('Freeze track', (p) => updateTrack(p, t.id, (tr) => ({ ...tr, freeze: fz })));
    } catch (e) { toast(`Freeze failed: ${(e as Error).message}`, 'error'); }
    setBusy(null);
  };
  const title = busy !== null ? `Freezing… ${Math.round(busy * 100)}%`
    : valid ? 'Frozen: plays a rendered file of its instrument and inserts, which saves processing. Fader, pan and sends still work. Click to unfreeze.'
      : stale ? 'Frozen file is out of date (the track changed), so it plays live. Click to freeze again.'
        : why ?? 'Freeze: render this track\'s instrument and inserts to a file so playback uses less processing power';
  return (
    <button className={`st-ms ${valid ? 'on f' : stale ? 'st-warn' : ''}`} aria-pressed={valid} aria-label="Freeze track" title={title} disabled={busy !== null || (!t.freeze && !!why)}
      onClick={() => {
        if (valid) edit('Unfreeze track', (p) => updateTrack(p, t.id, (tr) => { const { freeze: _f, ...rest } = tr; return rest; }));
        else void doFreeze();
      }}>
      {busy !== null ? `${Math.round(busy * 100)}` : <Snowflake size={12} />}
    </button>
  );
}

function TrackHeader({ t, project, onDelete }: { t: Track; project: Project; onDelete: () => void }) {
  const { edit, select, setView } = useStudio();
  const lookup = useUserLookup();
  const missing = useMissingSamples(t);
  const set = (label: string, fn: (tr: Track) => Track, merge?: string) => edit(label, (p) => updateTrack(p, t.id, fn), merge);
  return (
    <div className="st-head" onPointerDown={() => select(t.id, null)} style={{ ['--c' as string]: t.color }}>
      <i className="st-color" />
      <div className="st-head-main">
        <input className="st-tname" value={t.name} aria-label="Track name" onChange={(e) => set('Rename track', (tr) => ({ ...tr, name: e.target.value }), `name-${t.id}`)} />
        <div className="st-head-ctl">
          <button className={`st-ms ${t.mix.mute ? 'on m' : ''}`} aria-pressed={t.mix.mute} title="Mute" onClick={() => set('Mute', (tr) => ({ ...tr, mix: { ...tr.mix, mute: !tr.mix.mute } }))}>M</button>
          <button className={`st-ms ${t.mix.solo ? 'on s' : ''}`} aria-pressed={t.mix.solo} title="Solo" onClick={() => set('Solo', (tr) => ({ ...tr, mix: { ...tr.mix, solo: !tr.mix.solo } }))}>S</button>
          {t.kind === 'audio' && <button className={`st-ms ${t.armed ? 'on r' : ''}`} aria-pressed={!!t.armed} title="Arm for recording (several tracks can be armed; each records its own input)" onClick={() => set('Arm track', (tr) => ({ ...tr, armed: !tr.armed }))}>R</button>}
          {t.kind === 'audio' && t.armed && <InputPicker track={t} />}
          <FreezeButton t={t} project={project} />
          {(t.kind === 'instrument' || t.kind === 'drums') && (
            <InstrumentPicker track={t} onPick={(v) => {
              const next = applyPick(t, v, lookup);
              if (next === t) return;
              set('Change instrument', (tr) => applyPick(tr, v, lookup));
              if (next.patch) void touchRecent(next.patch.id);
              void studioEngine.preview(next, auditionOf(next, project.tonicMidi, lookup), project);
            }} />
          )}
          {missing && missing.length > 0 && (
            <button className="st-mini icon st-warn" title={`${missing.length} sample(s) of this sampler instrument are not on this device. Open Instrument to relink them.`}
              onClick={() => { select(t.id, null); setView({ panel: 'instrument' }); }}><AlertTriangle size={13} /></button>
          )}
          {t.kind === 'audio' && <span className="st-kind">Audio</span>}
          {t.output && project.buses?.find((b) => b.id === t.output && b.kind === 'group') && (
            <button className="st-mini st-stackchip" title="This track plays through a track stack. Click to fold the stack" onClick={(e) => { e.stopPropagation(); edit('Fold stack', (p) => updateBus(p, t.output!, (b) => ({ ...b, collapsed: true }))); }}>
              ▾ {project.buses.find((b) => b.id === t.output)!.name}
            </button>
          )}
          <input className="st-vol" type="range" min={0} max={1.5} step={0.01} value={t.mix.volume} aria-label="Volume" title={`Volume ${Math.round(t.mix.volume * 100)}%`}
            onChange={(e) => set('Volume', (tr) => ({ ...tr, mix: { ...tr.mix, volume: Number(e.target.value) } }), `vol-${t.id}`)} />
          <button className="st-mini icon" title="Delete track" onClick={onDelete}><Trash2 size={13} /></button>
        </div>
      </div>
    </div>
  );
}

function RegionPreview({ r, p }: { r: Region; p: Project }) {
  if (r.audio?.peaks?.length) {
    const a = r.audio;
    const pk = a.peaks!;
    const per = pk.length / Math.max(0.001, a.duration);
    const i0 = Math.floor(a.offset * per);
    const secs = secondsBetween(p, r.start, r.start + r.length);
    const i1 = Math.min(pk.length, Math.ceil((a.offset + secs) * per));
    const slice = pk.slice(i0, Math.max(i0 + 1, i1));
    const n = slice.length;
    const d = slice.map((v, i) => `${i},${(1 - Math.min(1, v * a.gain)) * 50}`).join(' ') + ' ' + slice.map((_, i) => `${n - 1 - i},${50 + Math.min(1, slice[n - 1 - i] * a.gain) * 50}`).join(' ');
    return <svg className="st-prev" viewBox={`0 0 ${Math.max(1, n - 1)} 100`} preserveAspectRatio="none"><polygon points={d} /></svg>;
  }
  if (r.notes?.length) {
    let lo = 127, hi = 0;
    for (const n of r.notes) { lo = Math.min(lo, n.p); hi = Math.max(hi, n.p); }
    const span = Math.max(12, hi - lo + 2);
    return (
      <svg className="st-prev" viewBox={`0 0 ${r.length} ${span}`} preserveAspectRatio="none">
        {r.notes.filter((n) => n.t < r.length && n.t >= 0).map((n, i) => <rect key={i} x={n.t} y={hi + 1 - n.p} width={Math.max(0.06, Math.min(n.d, r.length - n.t))} height={0.9} />)}
      </svg>
    );
  }
  if (r.hits?.length) {
    const rows = [...new Set(r.hits.map((h) => h.s))];
    return (
      <svg className="st-prev" viewBox={`0 0 ${r.length} ${rows.length}`} preserveAspectRatio="none">
        {r.hits.filter((h) => h.t < r.length && h.t >= 0).map((h, i) => <rect key={i} x={h.t} y={rows.indexOf(h.s)} width={0.08} height={0.8} opacity={0.4 + h.v * 0.6} />)}
      </svg>
    );
  }
  return null;
}

function AutoLine({ pts, fallback, range, zoom, width, height, onGrab, onRemove }: {
  pts: AutoPoint[]; fallback: number; range: [number, number]; zoom: number; width: number; height: number;
  onGrab: (i: number, e: RPE<SVGCircleElement>) => void; onRemove: (i: number) => void;
}) {
  const [lo, hi] = range;
  const y = (v: number) => 4 + (1 - (v - lo) / (hi - lo)) * (height - 8);
  const line = pts.length
    ? [`0,${y(autoValue(pts, 0, fallback))}`, ...pts.map((p) => `${p.t * zoom},${y(p.v)}`), `${width},${y(pts[pts.length - 1].v)}`].join(' ')
    : `0,${y(fallback)} ${width},${y(fallback)}`;
  return (
    <svg className="st-auto" width={width} height={height}>
      <polyline points={line} className={pts.length ? '' : 'flat'} />
      {pts.map((p, i) => (
        <circle key={i} cx={p.t * zoom} cy={y(p.v)} r={5} onPointerDown={(e) => onGrab(i, e)} onDoubleClick={(e) => { e.stopPropagation(); onRemove(i); }}>
          <title>{`Beat ${p.t.toFixed(2)} → ${p.v}`}</title>
        </circle>
      ))}
    </svg>
  );
}

/** Input device and channel of an armed audio track (3.0, Phase 9). Device names appear once recording was allowed. */
function InputPicker({ track }: { track: Track }) {
  const { edit } = useStudio();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    let live = true;
    void navigator.mediaDevices?.enumerateDevices?.().then((d) => { if (live) setDevices(d.filter((x) => x.kind === 'audioinput' && x.deviceId !== 'default')); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const set = (input: Track['input']) => edit('Track input', (p) => updateTrack(p, track.id, (t) => ({ ...t, input })));
  const inp = track.input ?? {};
  return (
    <span className="st-input-pick">
      <select aria-label="Input device" title="Input device for this track" value={inp.deviceId ?? ''} onChange={(e) => set({ ...inp, deviceId: e.target.value || undefined })}>
        <option value="">Default input</option>
        {devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Input ${i + 1}`}</option>)}
      </select>
      <select aria-label="Input channel" title="Both channels, or one side of a stereo input (one microphone each)" value={inp.channel ?? 'stereo'} onChange={(e) => set({ ...inp, channel: e.target.value as 'stereo' | 'left' | 'right' })}>
        <option value="stereo">Stereo</option><option value="left">Left</option><option value="right">Right</option>
      </select>
    </span>
  );
}
