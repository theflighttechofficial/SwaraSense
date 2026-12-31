// Region editors: piano roll (instrument), step grid (drums) and clip editor (audio).
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { Magnet, Wand2, Shuffle, ArrowUp, ArrowDown, Music, Ghost, Trash2, CopyPlus, Scissors } from 'lucide-react';
import { getRaga, labelFor } from '../../theory/ragas';
import { NOTE_NAMES } from '../../theory/swaras';
import { Grammar } from '../../generate/grammar';
import { parseNotation } from '../../generate/notation';
import { STROKE_NAMES } from '../../engine/drums';
import { studioEngine } from '../engine';
import { classicStroke, resolvePatch } from '../instruments/host';
import { ARTICULATIONS, articulationsFor } from '../instruments/artic';
import { getKit, padFor } from '../instruments/kits';
import { samplerPadFor, samplerPads } from '../instruments/sampler';
import { STRUM_MODES, TUNINGS, VOICINGS } from '../instruments/guitar';
import { secondsBetween, type Project, type Region, type StudioHit, type StudioNote, type Track } from '../model';
import { useStudio, updateRegion, findRegion, snapBeat, snapStep, splitRegionAt, duplicateRegion, updateTrack } from '../store';
import { quantize, transpose, humanize, snapToRaga, chordNotes, inRaga, nearestRagaPitch, notesInBox, legato, setVelocity, velocityCurve, glue, setProbability, stampChord, foldRows, type VelocityShape } from '../edit';
import { midiInputSupported, listenMidiNotes, StepRecorder } from '../midiIn';
import { CC_DEFAULT } from '../cc';
import type { AutoPoint, CcLane } from '../model';
import { GAMAKA_LIBRARY, GAMAKA_BY_ID, libraryGamaka, curveFromKind } from '../../theory/gamakas';
import { GLOSSARY_BY_KEY } from '../../theory/glossary';
import { splineAt, tempoDepth } from '../../generate/gamaka';
import type { Gamaka, GamakaPoint } from '../../generate/types';
import { tempoOf } from '../tempo';
import { DrumMachine } from './DrumMachine';
import { FlexPitch, Takes, TimePitch, Transients, VocalTools } from './AudioEdit';
import { FADE_SHAPES } from '../audio/fades';
import type { FadeShape } from '../model';
import { applyScore, scoreOf } from '../score';
import { TALAS } from '../../generate/rhythm';
import { usePosition } from './hooks';
import { TUNE_PRESETS, autotuneChannels, type TuneSettings } from '../tune';
import { tuneAll } from '../audio/harmony';
import { tunedPcs } from '../tuning';
import { VOCAL_PRESETS } from '../mixpresets';
import { loadBuffer, peaksOf, putClip } from '../clips';
import { encodeWavPcm } from '../exporter';
import { unlockAudio } from '../../engine/context';
import { uid } from '../model';
import { useStore } from '../../state/store';

const KEY_H = 14;
const LOW = 24, HIGH = 108;

export function RegionEditor() {
  const project = useStudio((s) => s.project);
  const selRegion = useStudio((s) => s.selRegion);
  const f = findRegion(project, selRegion);
  if (!f) {
    return <div className="st-empty-ed">Select a region on the timeline to edit it here. Double-click an empty spot on a track to draw a new region.</div>;
  }
  return (
    <div className="st-editor">
      <RegionBar track={f.track} region={f.region} project={project} />
      {f.region.audio ? <AudioEditor track={f.track} region={f.region} project={project} />
        : f.track.kind === 'drums' ? <DrumGrid track={f.track} region={f.region} project={project} />
        : <PianoRoll track={f.track} region={f.region} project={project} />}
    </div>
  );
}

function RegionBar({ track, region, project }: { track: Track; region: Region; project: Project }) {
  const { edit, select } = useStudio();
  return (
    <div className="st-rbar">
      <span className="st-swatch" style={{ background: track.color }} />
      <input className="st-rtitle" value={region.name} placeholder={track.name} aria-label="Region name"
        onChange={(e) => edit('Rename region', (p) => updateRegion(p, track.id, region.id, (r) => ({ ...r, name: e.target.value })), `rname-${region.id}`)} />
      <span className="muted">starts bar {Math.floor(region.start / (project.timeSig.num * 4 / project.timeSig.den)) + 1} · {region.length.toFixed(2)} beats</span>
      <span className="st-sp" />
      <button className="st-mini" title="Split at the playhead (S)" onClick={() => {
        const parts = splitRegionAt(project, region, studioEngine.position);
        if (!parts) return;
        edit('Split region', (p) => updateTrack(p, track.id, (t) => ({ ...t, regions: t.regions.flatMap((r) => (r.id === region.id ? parts : [r])) })));
      }}><Scissors size={13} /> Split</button>
      <button className="st-mini" title="Duplicate after itself (Ctrl+D)" onClick={() => {
        const d = duplicateRegion(region, region.start + region.length);
        edit('Duplicate region', (p) => updateTrack(p, track.id, (t) => ({ ...t, regions: [...t.regions, d] })));
        select(track.id, d.id);
      }}><CopyPlus size={13} /> Duplicate</button>
      <button className="st-mini danger" title="Delete region" onClick={() => {
        edit('Delete region', (p) => updateTrack(p, track.id, (t) => ({ ...t, regions: t.regions.filter((r) => r.id !== region.id) })));
        select(track.id, null);
      }}><Trash2 size={13} /> Delete</button>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ piano roll

type NDrag =
  | { kind: 'move'; x0: number; y0: number; orig: StudioNote[]; ids: number[]; moved: boolean }
  | { kind: 'resize'; x0: number; orig: StudioNote[]; ids: number[] }
  | { kind: 'box'; t0: number; p0: number; t1: number; p1: number; add: boolean }
  | { kind: 'vel'; ids: number[] };

function PianoRoll({ track, region, project }: { track: Track; region: Region; project: Project }) {
  const { snap, selNotes, setSelNotes, edit } = useStudio();
  const pos = usePosition();
  const notes = region.notes ?? [];
  const raga = getRaga(project.ragaId);
  const [ragaSnap, setRagaSnap] = useState(true);
  const [ghosts, setGhosts] = useState(true);
  const [zoomX, setZoomX] = useState(64);
  const [qStrength, setQStrength] = useState(1);
  const [swing, setSwing] = useState(0);
  const [swaraText, setSwaraText] = useState('');
  const [swaraErr, setSwaraErr] = useState('');
  const [lastLen, setLastLen] = useState(0);
  const [showSwara, setShowSwara] = useState(false);
  const [fold, setFold] = useState(false);
  const [stamp, setStamp] = useState(0);
  const [velShape, setVelShape] = useState<VelocityShape>('rise');
  const [hSeed, setHSeed] = useState(1);
  const [lane, setLane] = useState<'vel' | CcLane>('vel');
  const [stepRec, setStepRec] = useState(false);
  const [showScore, setShowScore] = useState(false);
  /** the score text while it is being edited; null = it follows the notes */
  const [scoreText, setScoreText] = useState<string | null>(null);
  const [scoreMsg, setScoreMsg] = useState('');
  const velRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const drag = useRef<NDrag | null>(null);
  const [box, setBox] = useState<{ t0: number; p0: number; t1: number; p1: number } | null>(null);
  const step = snapStep(project, snap);
  const width = Math.max(region.length, 4) * zoomX;
  const key = `notes-${region.id}`;

  const setNotes = (label: string, fn: (ns: StudioNote[]) => StudioNote[], merge?: string) =>
    edit(label, (p) => updateRegion(p, track.id, region.id, (r) => ({ ...r, notes: fn(r.notes ?? []) })), merge);

  // rows of the grid, highest first: every key, or only the raga's notes when folded (like a scale fold)
  const rows = useMemo(() => (fold ? foldRows(project.ragaId, project.tonicMidi, LOW, HIGH) : Array.from({ length: HIGH - LOW + 1 }, (_, i) => HIGH - i)), [fold, project.ragaId, project.tonicMidi]);
  /** row of a pitch (a folded grid shows an out-of-raga note on the raga row below it) */
  const rowOf = (p: number) => { if (!fold) return HIGH - p; const i = rows.findIndex((r) => r <= p); return i < 0 ? rows.length - 1 : i; };
  const at = (e: { clientX: number; clientY: number }) => {
    const r = gridRef.current!.getBoundingClientRect();
    const i = Math.max(0, Math.min(rows.length - 1, Math.floor((e.clientY - r.top) / KEY_H)));
    return { t: (e.clientX - r.left) / zoomX, p: rows[i] };
  };
  const fit = (p: number) => (ragaSnap ? nearestRagaPitch(p, project.ragaId, project.tonicMidi) : p);
  const targets = (i: number) => (selNotes.includes(i) ? selNotes : [i]);

  const ghostNotes = useMemo(() => {
    if (!ghosts) return [];
    const out: { t: number; d: number; p: number; c: string }[] = [];
    const a = region.start, b = region.start + region.length;
    for (const t of project.tracks) {
      if (t.id === track.id || t.kind !== 'instrument' || t.instrument === 'tanpura') continue;
      for (const r of t.regions) {
        if (r.start >= b || r.start + r.length <= a || !r.notes) continue;
        for (const n of r.notes) {
          const abs = r.start + n.t;
          if (abs >= a && abs < b && n.t < r.length) out.push({ t: abs - a, d: n.d, p: n.p, c: t.color });
        }
      }
    }
    return out.slice(0, 1500);
  }, [ghosts, project.tracks, region.start, region.length, track.id]);

  const onGridDown = (e: RPE) => {
    if (e.button !== 0) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const { t, p } = at(e);
    drag.current = { kind: 'box', t0: t, p0: p, t1: t, p1: p, add: e.shiftKey };
  };

  const onNoteDown = (e: RPE, i: number, edge: boolean) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    let ids = targets(i);
    if (e.shiftKey) ids = selNotes.includes(i) ? selNotes.filter((x) => x !== i) : [...selNotes, i];
    else if (!selNotes.includes(i)) ids = [i];
    setSelNotes(ids);
    if (!edge) void studioEngine.preview(track, notes[i].p, project);
    drag.current = edge ? { kind: 'resize', x0: e.clientX, orig: notes, ids } : { kind: 'move', x0: e.clientX, y0: e.clientY, orig: notes, ids, moved: false };
  };

  const onMove = (e: RPE) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'box') {
      const { t, p } = at(e);
      d.t1 = t; d.p1 = p;
      if (Math.abs(t - d.t0) * zoomX > 4 || Math.abs(p - d.p0) > 0) setBox({ t0: d.t0, p0: d.p0, t1: t, p1: p });
      return;
    }
    if (d.kind === 'vel') return;
    const dt = (e.clientX - d.x0) / zoomX;
    if (d.kind === 'move') {
      const dr = -Math.round((e.clientY - d.y0) / KEY_H);
      if (!d.moved && Math.abs(e.clientX - d.x0) < 3 && dr === 0) return;
      d.moved = true;
      const lead = d.orig[d.ids[0]];
      const shift = snapBeat(project, lead.t + dt, snap) - lead.t;
      // folded, a row step is a raga step; otherwise a semitone
      const move = (p0: number) => (fold ? rows[Math.max(0, Math.min(rows.length - 1, rowOf(p0) - dr))] : p0 + dr);
      setNotes('Move notes', () => d.orig.map((n, i) => {
        if (!d.ids.includes(i)) return n;
        const p = Math.max(LOW, Math.min(HIGH, move(n.p)));
        return { ...n, t: Math.max(0, n.t + shift), p: d.ids.length === 1 ? fit(p) : p, ...(n.g?.ref !== undefined ? { g: { ...n.g, ref: n.g.ref + (p - n.p) } } : {}) };
      }), key);
    } else {
      setNotes('Resize notes', () => d.orig.map((n, i) => {
        if (!d.ids.includes(i)) return n;
        const end = snapBeat(project, n.t + n.d + dt, snap);
        return { ...n, d: Math.max(snap === 'off' ? 1 / 32 : step, end - n.t) };
      }), key);
    }
  };

  const onUp = (e: RPE) => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'box') {
      setBox(null);
      const dragged = Math.abs(d.t1 - d.t0) * zoomX > 4 || d.p1 !== d.p0;
      if (dragged) {
        const ids = notesInBox(notes, d.t0, d.t1, d.p0, d.p1);
        setSelNotes(d.add ? [...new Set([...selNotes, ...ids])] : ids);
      } else if (selNotes.length && !d.add) {
        setSelNotes([]);
      } else {
        // click on empty grid: add a note
        const t = snap === 'off' ? Math.max(0, d.t0) : Math.floor(d.t0 / step) * step;
        const p = fit(d.p0);
        if (t >= region.length) return;
        const len = lastLen || Math.max(step, 0.25);
        if (stamp) {
          const chord = stampChord(t, len, p, project.ragaId, project.tonicMidi, stamp);
          setNotes('Stamp chord', (ns) => [...ns, ...chord]);
          setSelNotes(chord.map((_, k) => notes.length + k));
        } else {
          setNotes('Add note', (ns) => [...ns, { t, d: len, p, v: 0.8 }]);
          setSelNotes([notes.length]);
        }
        void studioEngine.preview(track, p, project);
      }
    } else if (d?.kind === 'resize') {
      const n = (useStudio.getState().project.tracks.find((x) => x.id === track.id)?.regions.find((r) => r.id === region.id)?.notes ?? [])[d.ids[0]];
      if (n) setLastLen(n.d);
    }
    void e;
  };

  const del = () => { if (selNotes.length) { setNotes('Delete notes', (ns) => ns.filter((_, i) => !selNotes.includes(i))); setSelNotes([]); } };
  const onKey = (e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); del(); }
    else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); setSelNotes(notes.map((_, i) => i)); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const semis = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1);
      applySel('Transpose', (ns) => transpose(ns, semis));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const dt = (e.key === 'ArrowRight' ? 1 : -1) * step;
      applySel('Nudge', (ns) => ns.map((n) => ({ ...n, t: Math.max(0, n.t + dt) })));
    }
  };

  /** Apply an operation to the selection, or to every note if nothing is selected. */
  const applySel = (label: string, fn: (ns: StudioNote[]) => StudioNote[]) => {
    const ids = selNotes.length ? selNotes : notes.map((_, i) => i);
    setNotes(label, (ns) => {
      const picked = fn(ids.map((i) => ns[i]));
      const out = [...ns];
      ids.forEach((i, k) => { out[i] = picked[k]; });
      return out;
    });
  };

  const makeChords = () => {
    const ids = selNotes.length ? selNotes : notes.map((_, i) => i);
    setNotes('Raga chords', (ns) => {
      const extra: StudioNote[] = [];
      for (const i of ids) {
        const n = ns[i];
        for (const p of chordNotes(n.p, project.ragaId, project.tonicMidi, 3).slice(1)) extra.push({ t: n.t, d: n.d, p, v: n.v * 0.85 });
      }
      return [...ns, ...extra];
    });
  };

  // the swara score: the notes as notation with tala lines; edits go back into the notes on Apply
  const bpbScore = project.timeSig.num * (4 / project.timeSig.den);
  const tala = TALAS[project.tala] ?? { beats: bpbScore * 2, bar: bpbScore };
  const regionNotes = region.notes;
  const score = useMemo(() => (showScore ? scoreOf(regionNotes ?? [], raga, project.tonicMidi, TALAS[project.tala] ?? { beats: bpbScore * 2, bar: bpbScore }) : null), [showScore, regionNotes, raga, project.tonicMidi, project.tala, bpbScore]);
  const applyScoreText = () => {
    if (!score || scoreText === null) return;
    const res = applyScore(notes, score, scoreText, new Grammar(raga, -24, 36), project.tonicMidi);
    if (res.errors.length) { setScoreMsg(res.errors.join('; ')); return; }
    setSelNotes([]);
    // one undo step: the notes and, when the text runs past the region, its new length
    edit('Edit score', (p) => updateRegion(p, track.id, region.id, (r) => ({ ...r, notes: res.notes, length: Math.max(r.length, Math.ceil(res.lengthBeats)) })));
    setScoreMsg(res.outside ? `${res.outside} swara(s) outside ${raga.name}, kept as written` : '');
    setScoreText(null);
  };

  const addSwaras = () => {
    setSwaraErr('');
    const g = new Grammar(raga, -24, 36);
    const res = parseNotation(swaraText, g, Math.max(0.25, step));
    if (res.errors.length) { setSwaraErr(res.errors.map((x) => x.msg).join('; ')); return; }
    if (!res.notes.length) { setSwaraErr('No swaras found. Type e.g. "S R G P D S\'" (comma = hold).'); return; }
    const start = notes.length ? Math.max(...notes.map((n) => n.t + n.d)) : 0;
    const added = res.notes.map((n): StudioNote => ({ t: start + n.t, d: n.d, p: project.tonicMidi + n.p, v: n.v || 0.8 }));
    setNotes('Type swaras', (ns) => [...ns, ...added]);
    if (start + res.lengthBeats > region.length) edit('Extend region', (p) => updateRegion(p, track.id, region.id, (r) => ({ ...r, length: Math.ceil(start + res.lengthBeats) })), key);
    setSwaraText('');
  };

  // articulation of the selected notes: one value, or "*" when they differ
  const arts = articulationsFor(resolvePatch(track).engine);
  const selArt = !selNotes.length ? '' : selNotes.every((i) => (notes[i]?.a ?? '') === (notes[selNotes[0]]?.a ?? '')) ? notes[selNotes[0]]?.a ?? '' : '*';
  const setArt = (a: string) => {
    if (a === '*' || !selNotes.length) return;
    setNotes(a ? `Articulation: ${ARTICULATIONS[a]?.label ?? a}` : 'Clear articulation', (ns) => ns.map((n, i) => {
      if (!selNotes.includes(i)) return n;
      const m = { ...n };
      if (a) m.a = a; else delete m.a;
      return m;
    }));
  };

  // step recording from a MIDI keyboard: from the playhead (or the region start), one grid step per key press
  useEffect(() => {
    if (!stepRec) return;
    const rec = new StepRecorder(Math.max(0, Math.min(region.length, snapBeat(project, studioEngine.position - region.start, snap))), Math.max(step, 1 / 16));
    let stop: (() => void) | null = null, dead = false;
    void listenMidiNotes((m) => {
      if (!m.on) return;
      const n = rec.press(m.p, m.v, m.at);
      setNotes('Step record', (ns) => [...ns, n]);
    }).then((s) => { if (dead) s(); else stop = s; }, () => setStepRec(false));
    return () => { dead = true; stop?.(); };
    // the recorder lives while step recording is on; the grid and region are fixed meanwhile
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepRec]);

  const selOrAll = selNotes.length ? selNotes : notes.map((_, i) => i);
  const prOf = selOrAll.length ? notes[selOrAll[0]]?.pr ?? 1 : 1;
  const local = pos - region.start;
  const centre = notes.length ? notes.reduce((a, n) => a + n.p, 0) / notes.length : project.tonicMidi + 6;

  return (
    <div className="st-pr" tabIndex={0} onKeyDown={onKey}>
      <div className="st-pr-tools">
        <button className={`st-mini ${ragaSnap ? 'on' : ''}`} aria-pressed={ragaSnap} title={`New and moved notes snap to ${raga.name}`} onClick={() => setRagaSnap(!ragaSnap)}><Magnet size={13} /> Raga snap</button>
        <button className={`st-mini ${ghosts ? 'on' : ''}`} aria-pressed={ghosts} title="Show other tracks' notes faintly" onClick={() => setGhosts(!ghosts)}><Ghost size={13} /> Ghosts</button>
        {track.patch?.engine === 'pluck' && <PlayingControls track={track} />}
        {arts.length > 0 && <>
          <span className="st-sep" />
          <label className="st-inline" title={selNotes.length ? `How the selected notes are played: ${arts.map((a) => `${ARTICULATIONS[a].label} (${ARTICULATIONS[a].help})`).join('; ')}` : 'Select notes to choose how they are played'}>
            Articulation <select aria-label="Articulation" disabled={!selNotes.length} value={selArt} onChange={(e) => setArt(e.target.value)}>
              {selArt === '*' && <option value="*">(mixed)</option>}
              <option value="">Normal</option>
              {arts.map((a) => <option key={a} value={a}>{ARTICULATIONS[a].label}</option>)}
            </select>
          </label>
        </>}
        <span className="st-sep" />
        <button className="st-mini" title="Quantize the selection (or all notes) to the snap grid" onClick={() => applySel('Quantize', (ns) => quantize(ns, step, qStrength, swing))}>Quantize</button>
        <label className="st-inline" title="Quantize strength">str <input type="range" min={0.1} max={1} step={0.05} value={qStrength} onChange={(e) => setQStrength(Number(e.target.value))} /> {Math.round(qStrength * 100)}%</label>
        <label className="st-inline" title="Swing: delays every second grid step">swing <input type="range" min={0} max={0.66} step={0.02} value={swing} onChange={(e) => setSwing(Number(e.target.value))} /> {Math.round(swing * 100)}%</label>
        <button className="st-mini" title="Small random timing and velocity changes (repeatable: set the seed below)" onClick={() => applySel('Humanize', (ns) => humanize(ns, Math.min(0.03, step / 6), 0.08, hSeed))}><Shuffle size={13} /> Humanize</button>
        <button className="st-mini" title="Transpose up a semitone (↑; Shift+↑ = octave)" onClick={() => applySel('Transpose', (ns) => transpose(ns, 1))}><ArrowUp size={13} /></button>
        <button className="st-mini" title="Transpose down a semitone (↓)" onClick={() => applySel('Transpose', (ns) => transpose(ns, -1))}><ArrowDown size={13} /></button>
        <button className="st-mini" title="Octave up" onClick={() => applySel('Octave up', (ns) => transpose(ns, 12))}>+8va</button>
        <button className="st-mini" title="Octave down" onClick={() => applySel('Octave down', (ns) => transpose(ns, -12))}>−8va</button>
        <button className="st-mini" title={`Move out-of-raga notes to the nearest ${raga.name} note`} onClick={() => applySel('Snap to raga', (ns) => snapToRaga(ns, project.ragaId, project.tonicMidi))}><Wand2 size={13} /> Fix to raga</button>
        <button className="st-mini" title="Join notes end-to-start" onClick={() => applySel('Legato', legato)}>Legato</button>
        <button className="st-mini" title="Turn notes into raga-safe 3-note chords" onClick={makeChords}><Music size={13} /> Chords</button>
        <button className="st-mini danger" title="Delete selected notes (Del)" disabled={!selNotes.length} onClick={del}><Trash2 size={13} /></button>
        <button className={`st-mini ${showSwara ? 'on' : ''}`} aria-pressed={showSwara} title="Type notes as swaras (S R G M P D N)" onClick={() => setShowSwara(!showSwara)}>Type swaras</button>
        <button className={`st-mini ${showScore ? 'on' : ''}`} aria-pressed={showScore} title="Swara score: this region as notation with tala lines; edit the text and Apply to change the notes" onClick={() => { setShowScore(!showScore); setScoreText(null); setScoreMsg(''); }}>Score</button>
        <span className="st-sp" />
      </div>
      <div className="st-pr-tools st-pr-tools2">
        <button className={`st-mini ${fold ? 'on' : ''}`} aria-pressed={fold} title={`Show only the notes of ${raga.name} (fold to raga)`} onClick={() => setFold(!fold)}>Fold to raga</button>
        <label className="st-inline" title="Chord stamp: a click on the grid writes a raga chord on the clicked note instead of one note">
          Stamp <select aria-label="Chord stamp" value={stamp} onChange={(e) => setStamp(Number(e.target.value))}><option value={0}>Off (one note)</option><option value={3}>3-note chord</option><option value={4}>4-note chord</option></select>
        </label>
        <label className="st-inline" title="Chance that each selected note plays (or every note, when none is selected). Each note keeps its own draw, so a render always plays the same notes.">
          Chance <select aria-label="Note probability" value={Math.round(prOf * 100)} onChange={(e) => applySel('Note probability', (ns) => setProbability(ns, Number(e.target.value) / 100))}>
            {[100, 90, 75, 50, 25, 10].map((x) => <option key={x} value={x}>{x}%</option>)}
          </select>
        </label>
        <label className="st-inline" title="Velocity curve across the selection (or all notes), in time order">
          Velocity <select aria-label="Velocity curve" value={velShape} onChange={(e) => setVelShape(e.target.value as VelocityShape)}><option value="rise">Rise</option><option value="fall">Fall</option><option value="arch">Arch</option><option value="dip">Dip</option></select>
          <button className="st-mini" onClick={() => applySel('Velocity curve', (ns) => velocityCurve(ns, velShape))}>Apply</button>
        </label>
        <button className="st-mini" title="Glue: join touching notes of the same pitch into one" onClick={() => setNotes('Glue', (ns) => (selNotes.length ? [...ns.filter((_, i) => !selNotes.includes(i)), ...glue(selNotes.map((i) => ns[i]))] : glue(ns)))}>Glue</button>
        <label className="st-inline" title="Humanize seed: the same seed always gives the same small changes">
          seed <input type="number" min={1} max={9999} value={hSeed} aria-label="Humanize seed" style={{ width: 56 }} onChange={(e) => setHSeed(Math.max(1, Math.round(Number(e.target.value) || 1)))} />
        </label>
        {selNotes.length === 1 && notes[selNotes[0]] && <label className="st-inline" title="The syllable sung on this note: end it with - when the word goes on, _ holds the syllable before">
          Word <input aria-label="Syllable" value={notes[selNotes[0]].ly ?? ''} style={{ width: 72 }} onKeyDown={(e) => e.stopPropagation()}
            onChange={(e) => { const v = e.target.value.trim(); setNotes('Word', (ns) => ns.map((n, i) => { if (i !== selNotes[0]) return n; const m = { ...n }; if (v) m.ly = v; else delete m.ly; return m; }), `word-${region.id}-${selNotes[0]}`); }} />
        </label>}
        {midiInputSupported() && <button className={`st-mini ${stepRec ? 'on rec' : ''}`} aria-pressed={stepRec} title="Step record: each key on your MIDI keyboard writes a note one grid step long and moves on (keys pressed together make a chord)" onClick={() => setStepRec(!stepRec)}>Step record</button>}
        <span className="muted st-count" title="Click empty grid = add note · drag = select · Shift = add to selection · arrows = move / transpose · double-click a note = delete">{selNotes.length ? `${selNotes.length} selected` : `${notes.length} notes`}</span>
        <label className="st-inline" title="Horizontal zoom">zoom <input type="range" min={16} max={200} value={zoomX} onChange={(e) => setZoomX(Number(e.target.value))} /></label>
      </div>
      {selNotes.length === 1 && notes[selNotes[0]] && <GamakaEditor note={notes[selNotes[0]]} track={track} project={project} bpm={tempoOf(project).bpmAt(region.start + notes[selNotes[0]].t)}
        onSet={(g, label) => setNotes(label, (ns) => ns.map((n, i) => {
          if (i !== selNotes[0]) return n;
          const m = { ...n };
          if (g) m.g = g; else delete m.g;
          return m;
        }), `gam-${region.id}-${selNotes[0]}`)} />}
      {showSwara && <div className="st-swara">
        <input value={swaraText} onChange={(e) => setSwaraText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') addSwaras(); }}
          placeholder={`Type swaras to append in ${raga.name}, e.g. S R G , P D S'  (one swara per ${snap === 'off' ? '1/2 beat' : snap === 'beat' || snap === 'bar' ? snap : `${snap} beat`})`} aria-label="Swara entry" />
        <button className="st-mini" onClick={addSwaras}>Add</button>
        {swaraErr && <span className="st-err">{swaraErr}</span>}
        <span className="muted">appends after the last note · comma = hold · ' = upper octave · . = lower octave</span>
      </div>}
      {showScore && score && <div className="st-score">
        <div className="st-score-head">
          <strong>Swara score</strong>
          <span className="muted">{raga.name} · {TALAS[project.tala]?.name ?? `${tala.beats} beats`} · one step = {score.unit} beat · one line per cycle, | at each bar</span>
          <span className="st-sp" />
          <button className="st-mini" disabled={scoreText === null} onClick={applyScoreText}>Apply</button>
          <button className="st-mini" disabled={scoreText === null} onClick={() => { setScoreText(null); setScoreMsg(''); }}>Revert</button>
        </div>
        <textarea className="st-score-text" aria-label="Swara score" spellCheck={false} rows={Math.min(8, Math.max(2, (scoreText ?? score.text).split('\n').length))}
          value={scoreText ?? score.text} onChange={(e) => setScoreText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) applyScoreText(); }} />
        <div className="muted st-score-foot">
          {scoreMsg && <span className="st-err">{scoreMsg}</span>}
          {score.shown.length < notes.length && <span>Shows the top line only: {notes.length - score.shown.length} chord or overlapping note(s) are kept as they are.</span>}
          {score.rounded > 0 && <span>{score.rounded} note(s) off the step grid are rounded in the text; they keep their exact timing unless you change them.</span>}
          <span>comma = hold · _ = rest · ' = upper octave · . = lower octave · Ctrl+Enter = Apply</span>
        </div>
      </div>}
      <div className="st-pr-body" onScroll={(e) => { if (velRef.current) velRef.current.scrollLeft = e.currentTarget.scrollLeft; }}
        ref={(el) => { if (el && !el.dataset.scrolled) { el.dataset.scrolled = '1'; el.scrollTop = (HIGH - centre) * KEY_H - el.clientHeight / 2; } }}>
        <div className="st-keys">
          {rows.map((p) => {
            const pc = (((p - project.tonicMidi) % 12) + 12) % 12;
            const ok = inRaga(p, project.ragaId, project.tonicMidi);
            const black = [1, 3, 6, 8, 10].includes(p % 12);
            return (
              <div key={p} className={`st-key ${black && !fold ? 'b' : ''} ${ok ? 'in' : ''} ${pc === 0 ? 'sa' : ''}`} style={{ height: KEY_H }}
                onPointerDown={() => void studioEngine.preview(track, p, project)} title={`${NOTE_NAMES[p % 12]}${Math.floor(p / 12) - 1} · ${labelFor(raga, pc)}${ok ? '' : ' (not in raga)'}`}>
                <span>{ok ? labelFor(raga, pc) : ''}</span><em>{p % 12 === 0 ? `C${Math.floor(p / 12) - 1}` : ''}</em>
              </div>
            );
          })}
        </div>
        <div className="st-pr-scroll">
          <div className="st-pr-grid" ref={gridRef} style={{ width, height: rows.length * KEY_H, backgroundSize: `${zoomX * step}px 100%` }}
            onPointerDown={onGridDown} onPointerMove={onMove} onPointerUp={onUp}>
            {rows.map((p, i) => !inRaga(p, project.ragaId, project.tonicMidi) && <div key={p} className="st-row-out" style={{ top: i * KEY_H, height: KEY_H }} />)}
            {rows.map((p, i) => (((p - project.tonicMidi) % 12) + 12) % 12 === 0 && <div key={`sa${p}`} className="st-row-sa" style={{ top: i * KEY_H }} />)}
            <div className="st-pr-end" style={{ left: region.length * zoomX }} />
            {ghostNotes.map((n, i) => <div key={`g${i}`} className="st-ghost" style={{ left: n.t * zoomX, width: Math.max(2, n.d * zoomX), top: rowOf(n.p) * KEY_H, height: KEY_H, background: n.c }} />)}
            {notes.map((n, i) => (
              <div key={i} className={`st-note ${selNotes.includes(i) ? 'sel' : ''} ${n.t >= region.length ? 'out' : ''} ${!inRaga(n.p, project.ragaId, project.tonicMidi) ? 'foreign' : ''}`}
                style={{ left: n.t * zoomX, width: Math.max(4, n.d * zoomX - 1), top: rowOf(n.p) * KEY_H + 1, height: KEY_H - 2, ['--c' as string]: track.color, opacity: 0.45 + n.v * 0.55, ...(n.pr !== undefined && n.pr < 1 ? { borderStyle: 'dashed' } : {}) }}
                onPointerDown={(e) => onNoteDown(e, i, false)} onPointerMove={onMove} onPointerUp={onUp}
                onDoubleClick={(e) => { e.stopPropagation(); setNotes('Delete note', (ns) => ns.filter((_, k) => k !== i)); setSelNotes([]); }}
                title={`${labelFor(raga, ((n.p - project.tonicMidi) % 12 + 12) % 12)} · ${NOTE_NAMES[n.p % 12]}${Math.floor(n.p / 12) - 1} · vel ${Math.round(n.v * 127)}${n.pr !== undefined && n.pr < 1 ? ` · plays ${Math.round(n.pr * 100)}% of the time` : ''}${n.g && n.g.kind !== 'plain' ? ` · gamaka: ${n.g.kind}` : ''}${n.a ? ` · ${ARTICULATIONS[n.a]?.label ?? n.a}` : ''}`}>
                {n.g && n.g.kind !== 'plain' && <b className="st-gam">~</b>}
                {n.a && <b className="st-art" data-art={n.a}>{ARTICULATIONS[n.a]?.mark ?? n.a}</b>}
                {n.ly && <span className="st-ly">{n.ly}</span>}
                <i className="st-nedge" onPointerDown={(e) => onNoteDown(e, i, true)} />
              </div>
            ))}
            {box && <div className="st-box" style={{ left: Math.min(box.t0, box.t1) * zoomX, width: Math.abs(box.t1 - box.t0) * zoomX, top: rowOf(Math.max(box.p0, box.p1)) * KEY_H, height: (Math.abs(rowOf(box.p1) - rowOf(box.p0)) + 1) * KEY_H }} />}
            {local >= 0 && local <= region.length && <div className="st-pr-head" style={{ left: local * zoomX }} />}
          </div>
        </div>
      </div>
      {lane === 'vel'
        ? <VelocityLane outer={velRef} notes={notes} sel={selNotes} zoomX={zoomX} width={width} onSet={(fn, label) => setNotes(label, (ns) => setVelocity(ns, fn), `vel-${region.id}`)} color={track.color} lane={lane} setLane={setLane} />
        : <CcLaneEditor outer={velRef} lane={lane} setLane={setLane} points={region.cc?.[lane] ?? []} length={region.length} zoomX={zoomX} width={width} step={snap === 'off' ? 1 / 16 : step} color={track.color}
            onSet={(pts, label) => edit(label, (p) => updateRegion(p, track.id, region.id, (r) => {
              const cc = { ...(r.cc ?? {}) };
              if (pts.length) cc[lane] = pts; else delete cc[lane];
              const out = { ...r, cc };
              if (!Object.keys(cc).length) delete (out as Partial<Region>).cc;
              return out;
            }), `cc-${lane}-${region.id}`)} />}
    </div>
  );
}

const VOICING_LABELS: Record<string, string> = { off: 'As written', ...Object.fromEntries(Object.entries(TUNINGS).map(([k, t]) => [k, t.name])) };
const STRUM_LABELS: Record<string, string> = { off: 'Off', auto: 'Auto', down: 'Down', up: 'Up', travis: 'Travis picking', arpeggio: 'Arpeggio picking' };

/** Strum and chord-voicing settings of a plucked-string track. Applied at playback; the notes here stay as written. */
function PlayingControls({ track }: { track: Track }) {
  const { edit } = useStudio();
  const P = track.patch!.params;
  const set = (key: string, value: string | number, label: string) =>
    edit(label, (p) => updateTrack(p, track.id, (tr) => (tr.patch ? { ...tr, patch: { ...tr.patch, params: { ...tr.patch.params, [key]: value } } } : tr)), `${key}-${track.id}`);
  const strum = typeof P.strum === 'string' ? P.strum : 'off';
  const voicing = typeof P.voicing === 'string' ? P.voicing : 'off';
  const speed = typeof P['strum.speed'] === 'number' ? P['strum.speed'] : 30;
  const style = P['chord.style'] === 'power' ? 'power' : 'full';
  const div = P['pick.div'] === 0.25 ? 0.25 : 0.5;
  const picking = strum === 'travis' || strum === 'arpeggio';
  return (
    <>
      <span className="st-sep" />
      <label className="st-inline" title="Chords are strummed or finger-picked at playback. Auto follows the rhythm: down on the beat, up in between. Travis: alternating thumb bass with the fingers on top. Arpeggio: bass, then up and down the top strings">
        Strum <select value={strum} onChange={(e) => set('strum', e.target.value, 'Strum')}>{STRUM_MODES.map((m) => <option key={m} value={m}>{STRUM_LABELS[m]}</option>)}</select>
      </label>
      {strum !== 'off' && !picking && (
        <label className="st-inline" title="Time across the strings (faster when played harder)">
          <input type="range" min={0} max={150} step={1} value={speed} aria-label="Strum time" onChange={(e) => set('strum.speed', Number(e.target.value), 'Strum time')} /> {speed} ms
        </label>
      )}
      {picking && (
        <label className="st-inline" title="Note value of the picking pattern">
          Picking <select value={div} aria-label="Picking note value" onChange={(e) => set('pick.div', Number(e.target.value), 'Picking note value')}><option value={0.5}>Eighths</option><option value={0.25}>Sixteenths</option></select>
        </label>
      )}
      <label className="st-inline" title="Chords are re-voiced to fit this tuning at playback; the notes you see stay as written">
        Voicing <select value={voicing} onChange={(e) => set('voicing', e.target.value, 'Chord voicing')}>{VOICINGS.map((v) => <option key={v} value={v}>{VOICING_LABELS[v] ?? v}</option>)}</select>
      </label>
      {voicing !== 'off' && style === 'full' && (
        <label className="st-inline" title="Voice leading: choose each chord's shape with the next and previous ones in mind, so the hand moves as little as possible">
          <input type="checkbox" checked={P['voice.lead'] === 1} onChange={(e) => set('voice.lead', e.target.checked ? 1 : 0, 'Voice leading')} /> Smooth changes
        </label>
      )}
      <label className="st-inline" title="Power chords: root, fifth and octave on the low strings, for rock and metal rhythm parts">
        Chords <select value={style} aria-label="Chord style" onChange={(e) => set('chord.style', e.target.value, 'Chord style')}><option value="full">Full</option><option value="power">Power (5)</option></select>
      </label>
    </>
  );
}

// ------------------------------------------------------------------------------------------------ gamaka editor

const GW = 420, GH = 130;

/**
 * The gamaka of one note as a pitch curve: pick a named gamaka from the library (each explained in plain words),
 * then drag its points, click to add one, double-click a point to remove it. The curve is cents from the note's own
 * pitch across the note's length. Preview plays the note; the tempo rule makes fast songs move less.
 */
function GamakaEditor({ note, track, project, bpm, onSet }: { note: StudioNote; track: Track; project: Project; bpm: number; onSet: (g: Gamaka | undefined, label: string) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const dragIdx = useRef<number | null>(null);
  const g = note.g;
  const curve: GamakaPoint[] | null = g?.kind === 'curve' ? [...(g.curve ?? [])].sort((a, b) => a.t - b.t) : null;
  // width of a library gamaka: the distance to the raga's next note above (a whole step when there is none)
  const above = nearestRagaPitch(note.p + 1, project.ragaId, project.tonicMidi);
  const width = above > note.p && above - note.p <= 4 ? (above - note.p) * 100 : 200;
  const span = Math.max(300, ...(curve ?? []).map((p) => Math.abs(p.c) + 100));
  const toX = (t: number) => t * GW, toY = (c: number) => GH / 2 - (c / span) * (GH / 2 - 6);
  const fromEv = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const c = Math.round(((GH / 2 - ((e.clientY - r.top) / r.height) * GH) / (GH / 2 - 6)) * span / 5) * 5;
    return { t: Math.round(t * 1000) / 1000, c: Math.max(-1200, Math.min(1200, c)) };
  };
  const put = (pts: GamakaPoint[], label: string) => onSet({ kind: 'curve', ...(g?.name ? { name: g.name } : {}), ...(g?.tempo === false ? { tempo: false } : {}), curve: pts.sort((a, b) => a.t - b.t) }, label);
  const pick = (id: string) => { if (id) onSet({ ...libraryGamaka(id, width), ...(g?.tempo === false ? { tempo: false } : {}) }, `Gamaka: ${GAMAKA_BY_ID[id].name}`); };
  const lib = g?.name ? GAMAKA_BY_ID[g.name] : undefined;
  const scale = g?.kind === 'curve' && g.tempo !== false ? tempoDepth(bpm) : 1;
  const path = curve && curve.length ? Array.from({ length: 61 }, (_, i) => i / 60).map((x, i) => `${i ? 'L' : 'M'}${toX(x)} ${toY(splineAt(curve, x))}`).join(' ') : '';
  return (
    <div className="st-gam-ed" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="st-gam-tools">
        <strong title={GLOSSARY_BY_KEY.gamaka?.plain}>Gamaka</strong>
        <label className="st-inline" title={lib ? GLOSSARY_BY_KEY[lib.glossary]?.plain : 'Start from a named gamaka, then shape it'}>
          <select aria-label="Gamaka library" value={g?.kind === 'curve' && g.name && GAMAKA_BY_ID[g.name] ? g.name : ''} onChange={(e) => pick(e.target.value)}>
            <option value="">{g?.kind === 'curve' ? (g.name && !GAMAKA_BY_ID[g.name] ? `Drawn (from ${g.name})` : 'Drawn') : g && g.kind !== 'plain' ? `${g.kind} (written by the generator)` : 'Plain note'}</option>
            {GAMAKA_LIBRARY.map((x) => <option key={x.id} value={x.id} title={GLOSSARY_BY_KEY[x.glossary]?.plain}>{x.name}</option>)}
          </select>
        </label>
        {g && g.kind !== 'curve' && g.kind !== 'plain' && <button className="st-mini" onClick={() => onSet(curveFromKind(g, note.p), 'Edit gamaka as a curve')}>Edit as curve</button>}
        {!g || g.kind === 'plain' ? <button className="st-mini" onClick={() => onSet({ kind: 'curve', curve: [{ t: 0, c: 0 }, { t: 0.5, c: 0 }, { t: 1, c: 0 }] }, 'Draw gamaka')}>Draw</button> : null}
        {g && g.kind !== 'plain' && <button className="st-mini" onClick={() => onSet(undefined, 'Plain note')}>Plain</button>}
        {g?.kind === 'curve' && <label className="st-inline" title="Tempo rule: a fast song leaves less time to move, so the gamaka is shallower">
          <input type="checkbox" checked={g.tempo !== false} onChange={(e) => onSet({ ...g, tempo: e.target.checked ? undefined : false }, 'Gamaka tempo rule')} /> tempo rule ({`x${scale.toFixed(2)}`} at {Math.round(bpm)} BPM)
        </label>}
        <button className="st-mini" onClick={() => void studioEngine.audition(track, { notes: [{ ...note, t: 0 }] }, project)}>Preview</button>
        {lib && <span className="muted st-gam-help">{GLOSSARY_BY_KEY[lib.glossary]?.plain}</span>}
      </div>
      {curve && <svg ref={svg} className="st-gam-svg" width={GW} height={GH} viewBox={`0 0 ${GW} ${GH}`} aria-label="Gamaka curve"
        onPointerDown={(e) => {
          if ((e.target as Element).tagName.toLowerCase() === 'circle') return; // a point: dragged, not added
          const p = fromEv(e);
          put([...curve, p], 'Add gamaka point');
        }}
        onPointerMove={(e) => {
          const i = dragIdx.current;
          if (i === null) return;
          const p = fromEv(e);
          const pts = curve.map((q, k) => (k === i ? { t: k === 0 ? 0 : k === curve.length - 1 ? 1 : p.t, c: p.c } : q));
          put(pts, 'Move gamaka point');
        }}
        onPointerUp={() => { dragIdx.current = null; }}>
        <line x1={0} x2={GW} y1={toY(0)} y2={toY(0)} className="st-gam-zero" />
        {[-200, 200].map((c) => <line key={c} x1={0} x2={GW} y1={toY(c)} y2={toY(c)} className="st-gam-grid" />)}
        <path d={path} className="st-gam-line" />
        {curve.map((p, i) => <circle key={i} cx={toX(p.t)} cy={toY(p.c)} r={5} className="st-gam-pt" data-c={p.c}
          onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId); dragIdx.current = i; }}
          onDoubleClick={() => { if (i > 0 && i < curve.length - 1) put(curve.filter((_, k) => k !== i), 'Remove gamaka point'); }}>
          <title>{`${Math.round(p.t * 100)}% of the note: ${p.c > 0 ? '+' : ''}${p.c} cents`}</title>
        </circle>)}
      </svg>}
    </div>
  );
}

const LANE_NAMES: Record<'vel' | CcLane, string> = { vel: 'Velocity', pb: 'Pitch bend', mod: 'Mod wheel', expr: 'Expression', sus: 'Sustain pedal', at: 'Aftertouch' };

function LanePicker({ lane, setLane }: { lane: 'vel' | CcLane; setLane: (l: 'vel' | CcLane) => void }) {
  return (
    <select className="st-lane-pick" aria-label="Controller lane" value={lane} onPointerDown={(e) => e.stopPropagation()} onChange={(e) => setLane(e.target.value as 'vel' | CcLane)}>
      {Object.entries(LANE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}

/**
 * A controller lane: drag to draw points on the grid (pitch bend centres at the middle, the others rest at the
 * bottom; expression rests at the top), Alt-drag to erase, "Clear" to remove the lane.
 */
function CcLaneEditor({ outer, lane, setLane, points, length, zoomX, width, step, color, onSet }: {
  outer: React.RefObject<HTMLDivElement | null>; lane: CcLane; setLane: (l: 'vel' | CcLane) => void; points: AutoPoint[]; length: number;
  zoomX: number; width: number; step: number; color: string; onSet: (pts: AutoPoint[], label: string) => void;
}) {
  const inner = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const H = 64;
  const bipolar = lane === 'pb';
  const toY = (v: number) => (bipolar ? (1 - (v + 1) / 2) * H : (1 - v) * H);
  const draw = (e: RPE) => {
    const r = inner.current!.getBoundingClientRect();
    const t = Math.max(0, Math.min(length, Math.round((e.clientX - r.left) / zoomX / step) * step));
    const y = Math.max(0, Math.min(1, (e.clientY - r.top) / H));
    let v = bipolar ? 1 - 2 * y : 1 - y;
    if (lane === 'sus') v = v >= 0.5 ? 1 : 0;
    if (bipolar && Math.abs(v) < 0.04) v = 0;
    const keep = points.filter((p) => Math.abs(p.t - t) > step / 2 - 1e-9);
    const next = e.altKey ? keep : [...keep, { t, v: Math.round(v * 1000) / 1000 }];
    onSet(next.sort((a, b) => a.t - b.t), e.altKey ? `Erase ${LANE_NAMES[lane]}` : `Draw ${LANE_NAMES[lane]}`);
  };
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const def = CC_DEFAULT[lane];
  const path = sorted.length ? [`M0 ${toY(sorted[0].v)}`, ...sorted.map((p) => `L${p.t * zoomX} ${toY(lane === 'sus' ? p.v : p.v)}`), `L${length * zoomX} ${toY(sorted[sorted.length - 1].v)}`].join(' ') : '';
  return (
    <div className="st-vel st-cc" ref={outer} title={`${LANE_NAMES[lane]}: drag to draw, Alt-drag to erase`}
      onPointerDown={(e) => { dragging.current = true; (e.currentTarget as Element).setPointerCapture(e.pointerId); draw(e); }}
      onPointerMove={(e) => { if (dragging.current) draw(e); }} onPointerUp={() => { dragging.current = false; }}>
      <div className="st-vel-label"><LanePicker lane={lane} setLane={setLane} />
        {points.length > 0 && <button className="st-mini" onPointerDown={(e) => e.stopPropagation()} onClick={() => onSet([], `Clear ${LANE_NAMES[lane]}`)}>Clear</button>}
      </div>
      <div ref={inner} data-lane={lane} data-points={points.length} style={{ width, height: H, position: 'relative', flex: 'none' }}>
        <svg width={width} height={H} style={{ position: 'absolute', inset: 0 }}>
          <line x1={0} x2={width} y1={toY(def)} y2={toY(def)} stroke="currentColor" strokeOpacity={0.2} strokeDasharray="3 3" />
          {path && <path d={path} fill="none" stroke={color} strokeWidth={2} />}
          {sorted.map((p, i) => <circle key={i} cx={p.t * zoomX} cy={toY(p.v)} r={3} fill={color} />)}
        </svg>
      </div>
    </div>
  );
}

function VelocityLane({ outer, notes, sel, zoomX, width, onSet, color, lane, setLane }: { outer: React.RefObject<HTMLDivElement | null>; notes: StudioNote[]; sel: number[]; zoomX: number; width: number; color: string; onSet: (fn: (v: number, i: number) => number, label: string) => void; lane: 'vel' | CcLane; setLane: (l: 'vel' | CcLane) => void }) {
  const inner = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const H = 64;
  const apply = (e: RPE) => {
    const r = inner.current!.getBoundingClientRect(); // already shifted by the lane's scroll
    const t = (e.clientX - r.left) / zoomX;
    const v = Math.max(0.02, Math.min(1, 1 - (e.clientY - r.top) / H));
    // nearest note start under the pointer (within 6 px), or every selected note
    let hit = -1, best = 6 / zoomX;
    notes.forEach((n, i) => { const d = Math.abs(n.t - t); if (d < best) { best = d; hit = i; } });
    if (hit < 0) return;
    const ids = sel.includes(hit) ? sel : [hit];
    onSet((old, i) => (ids.includes(i) ? v : old), 'Velocity');
  };
  return (
    <div className="st-vel" ref={outer} title="Velocity: drag bars up / down (applies to the whole selection when you drag a selected note)"
      onPointerDown={(e) => { dragging.current = true; (e.currentTarget as Element).setPointerCapture(e.pointerId); apply(e); }}
      onPointerMove={(e) => { if (dragging.current) apply(e); }} onPointerUp={() => { dragging.current = false; }}>
      <div className="st-vel-label"><LanePicker lane={lane} setLane={setLane} /></div>
      <div ref={inner} style={{ width, height: H, position: 'relative', flex: 'none' }}>
        {notes.map((n, i) => <i key={i} className={sel.includes(i) ? 'sel' : ''} style={{ left: n.t * zoomX, height: n.v * H, background: color }} />)}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ drums

const PALETTES: Record<string, string[]> = {
  'Drum kit': ['kick', 'sub808', 'snare', 'clap', 'snap', 'rim', 'hat', 'ohat', 'shaker', 'tamb', 'tom', 'tom_hi', 'crash', 'impact', 'riser'],
  Mridangam: ['thom', 'tha', 'ka', 'ke', 'nam', 'dhi', 'chapu', 'dhin', 'gumki'],
  Tabla: ['na', 'tin', 'tun', 'ge', 'ge_bend', 'dha', 'dhinT'],
  'Folk & temple': ['parai', 'parai_low', 'thavil_bass', 'thavil_stick', 'kanjira', 'gha', 'gha_low', 'manjira', 'manjira_closed', 'bell', 'boom', 'taiko'],
};

function DrumGrid({ track, region, project }: { track: Track; region: Region; project: Project }) {
  const { snap, edit } = useStudio();
  const pos = usePosition();
  const hits = region.hits ?? [];
  const [palette, setPalette] = useState('Drum kit');
  const [vel, setVel] = useState(0.85);
  const [machine, setMachine] = useState(!!region.pattern);
  const step = snap === 'off' ? 0.25 : snapStep(project, snap);
  const cell = Math.max(16, Math.min(40, 26 * (0.25 / step)));
  const zoomX = cell / step;
  const used = [...new Set(hits.map((h) => h.s))];
  // a 2.0 kit lists its own pads, a sampler kit the pads of its zones; the classic percussion lists the 1.4 strokes of the chosen palette
  const kitId = track.patch?.engine === 'drumkit' ? track.patch.params.kit : undefined;
  const kit = track.patch?.engine === 'drumkit' ? getKit(typeof kitId === 'string' ? kitId : undefined) : null;
  const sampled = track.patch?.engine === 'sampler' ? samplerPads(track.patch.zones ?? []) : null;
  const base = kit ? kit.pads.map((p) => p.id) : sampled ? sampled.map((p) => p.id) : PALETTES[palette].filter((s) => STROKE_NAMES.includes(s));
  const rows = [...used, ...base.filter((s) => !used.includes(s))];
  /** Row label; a hit the current sound set lacks shows what plays instead, or that it is silent. */
  const label = (s: string): string => {
    const name = s.replace(/_/g, ' ');
    if (sampled) {
      const pad = samplerPadFor(track.patch!.zones ?? [], s);
      const padName = (id: string) => sampled.find((p) => p.id === id)?.name ?? id.replace(/_/g, ' ');
      return !pad ? `${name} (silent)` : pad === s ? padName(s) : `${name} → ${padName(pad)}`;
    }
    if (kit) {
      const pad = padFor(kit, s);
      return !pad ? `${name} (silent)` : pad.id === s ? pad.name : `${name} → ${pad.name}`;
    }
    const c = classicStroke(s);
    return !c ? `${name} (silent)` : c === s ? name : `${name} → ${c.replace(/_/g, ' ')}`;
  };
  const cols = Math.ceil(region.length / step);
  const setHits = (label: string, fn: (h: StudioHit[]) => StudioHit[]) => edit(label, (p) => updateRegion(p, track.id, region.id, (r) => ({ ...r, hits: fn(r.hits ?? []) })));
  const toggle = (s: string, c: number, e: React.MouseEvent) => {
    const t = c * step;
    const found = hits.findIndex((h) => h.s === s && Math.abs(h.t - t) < step / 2 - 1e-6);
    if (found >= 0 && !e.altKey) setHits('Remove hit', (hs) => hs.filter((_, i) => i !== found));
    else {
      setHits('Add hit', (hs) => [...hs, { t, s, v: e.shiftKey ? vel * 0.5 : vel }]);
      void studioEngine.preview(track, s, project);
    }
  };
  const local = pos - region.start;
  const bpb = project.timeSig.num * (4 / project.timeSig.den);
  const modes = (
    <span className="st-seg" role="group" aria-label="Drum editor">
      <button className={`st-mini ${!machine ? 'on' : ''}`} aria-pressed={!machine} onClick={() => setMachine(false)}>Hits</button>
      <button className={`st-mini ${machine ? 'on' : ''}`} aria-pressed={machine} onClick={() => setMachine(true)}>Drum machine</button>
    </span>
  );
  if (machine) return <div className="st-drums"><div className="st-pr-tools">{modes}</div><DrumMachine track={track} region={region} project={project} pads={base} label={label} /></div>;
  return (
    <div className="st-drums">
      <div className="st-pr-tools">
        {modes}
        {kit || sampled
          ? <span className="st-inline" title="Rows are this kit's pads; choose another kit in the track header">{kit ? kit.name : track.patch!.name}</span>
          : <label className="st-inline">Sounds <select value={palette} onChange={(e) => setPalette(e.target.value)}>{Object.keys(PALETTES).map((k) => <option key={k}>{k}</option>)}</select></label>}
        <label className="st-inline" title="Velocity for new hits (Shift-click = half)">velocity <input type="range" min={0.1} max={1} step={0.05} value={vel} onChange={(e) => setVel(Number(e.target.value))} /> {Math.round(vel * 127)}</label>
        <button className="st-mini" title="Quantize hits to the grid" onClick={() => setHits('Quantize hits', (hs) => hs.map((h) => ({ ...h, t: Math.round(h.t / step) * step })))}>Quantize</button>
        <button className="st-mini" title="Small random timing and velocity changes" onClick={() => setHits('Humanize hits', (hs) => hs.map((h) => ({ ...h, t: Math.max(0, h.t + (Math.random() - 0.5) * 0.02), v: Math.max(0.1, Math.min(1, h.v + (Math.random() - 0.5) * 0.15)) })))}><Shuffle size={13} /> Humanize</button>
        <button className="st-mini danger" title="Clear all hits" onClick={() => setHits('Clear hits', () => [])}><Trash2 size={13} /> Clear</button>
        <span className="muted">click a cell to add / remove · Shift = soft · grid follows Snap ({snap === 'off' ? '1/4' : snap})</span>
      </div>
      <div className="st-dr-body">
        <div className="st-dr-names">{rows.map((s) => <button key={s} onClick={() => void studioEngine.preview(track, s, project)} title={`Preview ${label(s)}`}>{label(s)}</button>)}</div>
        <div className="st-dr-scroll">
          <div className="st-dr-grid" style={{ width: cols * cell, height: rows.length * 26 }}>
            {rows.map((s, ri) => Array.from({ length: cols }, (_, c) => (
              <div key={`${s}${c}`} className={`st-cell ${(c * step) % bpb < 1e-6 ? 'bar' : (c * step) % 1 < 1e-6 ? 'beat' : ''}`} style={{ left: c * cell, top: ri * 26, width: cell, height: 26 }} onClick={(e) => toggle(s, c, e)} />
            )))}
            {hits.map((h, i) => {
              const ri = rows.indexOf(h.s);
              if (ri < 0 || h.t >= region.length) return null;
              return <i key={i} className="st-hit" style={{ left: h.t * zoomX + 3, top: ri * 26 + 4, width: cell - 6, height: 18, opacity: 0.35 + h.v * 0.65, background: track.color }} />;
            })}
            {local >= 0 && local <= region.length && <div className="st-pr-head" style={{ left: local * zoomX }} />}
          </div>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ audio

function AudioEditor({ track, region, project }: { track: Track; region: Region; project: Project }) {
  const { edit } = useStudio();
  const a = region.audio!;
  const set = (label: string, patch: Partial<typeof a>, merge?: string) => edit(label, (p) => updateRegion(p, track.id, region.id, (r) => ({ ...r, audio: { ...r.audio!, ...patch } })), merge);
  const secs = secondsBetween(project, region.start, region.start + region.length);
  const pk = a.peaks ?? [];
  const per = pk.length / Math.max(0.001, a.duration);
  const db = (g: number) => (g > 0 ? `${(20 * Math.log10(g)).toFixed(1)} dB` : '−∞');
  return (
    <div className="st-audio-ed">
      <svg className="st-wave" viewBox={`0 0 ${Math.max(1, pk.length)} 100`} preserveAspectRatio="none">
        <rect x={a.offset * per} width={secs * per} y={0} height={100} className="st-wave-win" />
        <polygon points={pk.map((v, i) => `${i},${50 - v * 50 * a.gain}`).join(' ') + ' ' + pk.map((_, i) => `${pk.length - 1 - i},${50 + pk[pk.length - 1 - i] * 50 * a.gain}`).join(' ')} />
      </svg>
      <div className="st-audio-ctl">
        <label className="st-inline">Clip gain <input type="range" min={0} max={2} step={0.01} value={a.gain} onChange={(e) => set('Clip gain', { gain: Number(e.target.value) }, `cg-${region.id}`)} /> {db(a.gain)}</label>
        <label className="st-inline">Fade in <input type="range" min={0} max={Math.min(5, secs / 2)} step={0.01} value={a.fadeIn} onChange={(e) => set('Fade in', { fadeIn: Number(e.target.value) }, `fi-${region.id}`)} /> {a.fadeIn.toFixed(2)} s</label>
        <label className="st-inline">Fade out <input type="range" min={0} max={Math.min(5, secs / 2)} step={0.01} value={a.fadeOut} onChange={(e) => set('Fade out', { fadeOut: Number(e.target.value) }, `fo-${region.id}`)} /> {a.fadeOut.toFixed(2)} s</label>
        <label className="st-inline" title="Where in the recording this region starts">Start offset <input type="range" min={0} max={Math.max(0, a.duration - secs)} step={0.005} value={Math.min(a.offset, Math.max(0, a.duration - secs))} onChange={(e) => set('Clip offset', { offset: Number(e.target.value) }, `off-${region.id}`)} /> {a.offset.toFixed(3)} s</label>
        <label className="st-inline" title="Shape of both fades">Fade shape <select aria-label="Fade shape" value={a.fadeShape ?? 'linear'} onChange={(e) => set('Fade shape', e.target.value === 'linear' ? { fadeShape: undefined } : { fadeShape: e.target.value as FadeShape })}>
          {FADE_SHAPES.map((f) => <option key={f.id} value={f.id} title={f.hint}>{f.name}</option>)}
        </select></label>
        <button className="st-mini" title="Set clip gain so the loudest peak reaches -1 dBFS" onClick={() => { const m = Math.max(0.001, ...pk); set('Normalize clip', { gain: Math.min(4, 0.891 / m) }); }}>Normalize</button>
        <span className="muted">{a.duration.toFixed(2)} s recorded · region plays {secs.toFixed(2)} s · drag the region's edges on the timeline to trim</span>
      </div>
      <Takes track={track} region={region} project={project} />
      <TimePitch track={track} region={region} project={project} />
      <FlexPitch track={track} region={region} project={project} />
      <Transients track={track} region={region} project={project} />
      <AutoTune track={track} region={region} project={project} />
      <VocalTools track={track} project={project} />
      <div className="st-tune-row">
        <b>Vocal sound</b>
        {VOCAL_PRESETS.map((v) => (
          <button key={v.id} className="st-mini" title={`${v.hint}. Sets this track's EQ, compressor, drive, pan and sends in the Mixer.`} onClick={() => edit(`Vocal sound: ${v.name}`, (p) => updateTrack(p, track.id, (t) => ({ ...t, mix: { ...t.mix, ...v.mix } })))}>{v.name}</button>
        ))}
      </div>
    </div>
  );
}

const yieldUi = () => new Promise<void>((r) => setTimeout(r, 0));

/** Non-destructive auto-tune: the original clip is kept in `audio.src` and re-processed on every change. */
function AutoTune({ track, region, project }: { track: Track; region: Region; project: Project }) {
  const { edit } = useStudio();
  const toast = useStore((s) => s.toast);
  const a = region.audio!;
  const [s, setS] = useState<TuneSettings>(() => (a.tune ? { scale: a.tune.scale, speed: a.tune.speed, amount: a.tune.amount, humanize: a.tune.humanize } : TUNE_PRESETS[0].s));
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<string>('');
  const raga = getRaga(project.ragaId);
  const tonicName = NOTE_NAMES[((project.tonicMidi % 12) + 12) % 12];

  const apply = async () => {
    if (a.flex) {
      // other processing on this clip: the baker re-makes it from the original with the tune first
      edit('Auto-tune clip', (p) => updateRegion(p, track.id, region.id, (r) => ({ ...r, audio: { ...r.audio!, tune: { ...s, ragaId: project.ragaId, tonicMidi: project.tonicMidi, ...(project.tuning ? { tuning: project.tuning } : {}) } } })));
      setReport('Tuning with the clip\'s other changes…');
      return;
    }
    setBusy(true);
    try {
      const ctx = await unlockAudio();
      const srcId = a.src?.clipId ?? a.clipId;
      const buf = await loadBuffer(srcId, ctx);
      if (!buf) { toast('The original recording is missing, so it cannot be tuned', 'error'); return; }
      const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
      const { out, report: rep } = await autotuneChannels(chans, buf.sampleRate, s, project.tonicMidi, tunedPcs(project), yieldUi);
      const id = uid('clip');
      await putClip(id, encodeWavPcm(out, buf.sampleRate, { bits: 24 }));
      const tuned = ctx.createBuffer(out.length, out[0].length, buf.sampleRate);
      out.forEach((d, c) => tuned.getChannelData(c).set(d));
      edit('Auto-tune clip', (p) => updateRegion(p, track.id, region.id, (r) => ({
        ...r,
        audio: { ...r.audio!, clipId: id, peaks: peaksOf(tuned, 800), src: { clipId: srcId, ratio: 1, semis: 0 }, tune: { ...s, ragaId: project.ragaId, tonicMidi: project.tonicMidi, ...(project.tuning ? { tuning: project.tuning } : {}) } },
      })));
      setReport(rep.voiced < 0.05 ? 'No clear sung pitch found: is this a single voice?' : `Sung parts: ${Math.round(rep.voiced * 100)}% · average correction ${Math.round(rep.meanCents)} cents · largest ${Math.round(rep.maxCents)} cents`);
    } catch (e) {
      toast(`Auto-tune failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = () => {
    if (!a.src) return;
    edit('Remove auto-tune', (p) => updateRegion(p, track.id, region.id, (r) => {
      if (r.audio!.flex) { const { tune, ...keep } = r.audio!; void tune; return { ...r, audio: keep }; }
      const { src, tune, ...rest } = r.audio!;
      void tune;
      return { ...r, audio: { ...rest, clipId: src!.clipId } };
    }));
    setReport('');
  };

  return (
    <div className="st-tune">
      <div className="st-tune-head">
        <b>Auto-tune</b>
        <span className="muted">for one voice at a time · the original recording is kept, so you can change or remove it</span>
      </div>
      <div className="st-tune-row">
        {TUNE_PRESETS.map((p) => (
          <button key={p.id} className="st-mini" title={p.hint} aria-pressed={s.speed === p.s.speed && s.humanize === p.s.humanize && s.amount === p.s.amount} onClick={() => setS({ ...p.s, scale: s.scale })}>{p.name}</button>
        ))}
        <label className="st-inline">Notes
          <select value={s.scale} onChange={(e) => setS({ ...s, scale: e.target.value as TuneSettings['scale'] })}>
            <option value="raga">{raga.name} on {tonicName} (song raga)</option>
            <option value="chromatic">All 12 notes</option>
          </select>
        </label>
      </div>
      <div className="st-tune-row">
        <label className="st-inline" title="How fast a note is pulled to pitch. 0 = instant (robotic effect)">Retune speed <input type="range" min={0} max={200} step={5} value={s.speed} onChange={(e) => setS({ ...s, speed: Number(e.target.value) })} /> {s.speed} ms</label>
        <label className="st-inline" title="How far toward the right note">Amount <input type="range" min={0} max={1} step={0.05} value={s.amount} onChange={(e) => setS({ ...s, amount: Number(e.target.value) })} /> {Math.round(s.amount * 100)}%</label>
        <label className="st-inline" title="Keep the singer's vibrato and gamaka slides">Humanize <input type="range" min={0} max={1} step={0.05} value={s.humanize} onChange={(e) => setS({ ...s, humanize: Number(e.target.value) })} /> {Math.round(s.humanize * 100)}%</label>
      </div>
      <div className="st-tune-row">
        <button className="btn small primary" disabled={busy} onClick={() => void apply()}>{busy ? 'Tuning…' : a.src ? 'Re-tune with these settings' : 'Auto-tune this clip'}</button>
        {a.src && <button className="btn small" disabled={busy} onClick={remove}>Remove auto-tune</button>}
        {project.tracks.filter((t) => t.kind === 'audio').length > 1 && (
          <button className="btn small" disabled={busy} title="Auto-tune every clip on every audio track with these settings, each voice on its own track. They render in the background."
            onClick={() => edit('Auto-tune all vocal tracks', (p) => tuneAll(p, s))}>Tune all vocal tracks</button>
        )}
        {a.tune && !busy && <span className="muted">Tuned: {a.tune.scale === 'raga' ? `${getRaga(a.tune.ragaId).name} notes` : 'all 12 notes'}, {a.tune.speed} ms</span>}
        {report && <span className="muted">{report}</span>}
      </div>
    </div>
  );
}
