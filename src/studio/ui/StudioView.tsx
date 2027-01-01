// SwaraSense Studio: a multitrack, offline DAW view (timeline + editor / mixer / generator / export dock).
import { useEffect, useRef, useState } from 'react';
import { Play, Pause, Square, SkipBack, Circle, Repeat, Undo2, Redo2, Timer, FilePlus2, FolderOpen, Save, Mic, Headphones, ZoomIn, ZoomOut, Gauge, History, LayoutTemplate } from 'lucide-react';
import { useStore } from '../../state/store';
import { saveBlob } from '../../platform/platform';
import { noteName } from '../../theory/swaras';
import { getRaga } from '../../theory/ragas';
import { studioEngine } from '../engine';
import { beatsToSeconds, blankProject, formatBarsBeats, migrateProject, newTrack, projectFile, uid, type Project } from '../model';
import { projectEnd } from '../compile';
import { putClip, loadBuffer, peaksOf } from '../clips';
import { unlockAudio } from '../../engine/context';
import { useStudio, updateTrack, findRegion, splitRegionAt, duplicateRegion, type Snap, type Panel } from '../store';
import { wireEngine, useEngineState, usePosition } from './hooks';
import { Timeline } from './Timeline';
import { TempoMapPanel } from './TempoMap';
import { TemplateDialog } from './TemplateDialog';
import { TuningPanel } from './TuningPanel';
import { tuningModeOf } from '../tuning';
import { tempoOf } from '../tempo';
import { RegionEditor } from './PianoRoll';
import { Mixer } from './Mixer';
import { GeneratePanel } from './GeneratePanel';
import { AssistantPanel } from './AssistantPanel';
import { useMyStyle } from '../personal';
import { PlayerPanel } from './PlayerPanel';
import { LiveClock, LivePanel } from './LivePanel';
import { useLive } from './liveStore';
import { PlaySurface } from './PlaySurface';
import { ExportPanel } from './ExportPanel';
import { SoundBrowser } from './SoundBrowser';
import { InstrumentEditor } from './InstrumentEditor';
import { initLibrary, importSampleFiles, useLibrary } from '../library/library';
import { projectSamples } from '../engine';
import './studio.css';
import { bakeSoon, useBaking } from './baker';
import type { RecordTarget } from '../engine';
import { latencyFor, planTakes, ROUND_TRIP_WARN_MS, takeRefs } from '../recording';
import { CaptureBuffer, lastPhrase, phraseNotes } from '../capture';
import { listenMidiNotes, midiInputSupported } from '../midiIn';
import { encodeWavPcm } from '../exporter';

const SNAPS: Snap[] = ['off', 'bar', 'beat', '1/2', '1/4', '1/8', '1/16', '1/3', '1/6', '1/5', '1/10', '1/7', '1/14'];
/** Tuplet grids, with the Carnatic nadai names: tisra 3, khanda 5, misra 7 notes to a beat (and their doubles). */
const SNAP_LABELS: Partial<Record<Snap, string>> = { '1/3': '1/3 (tisra)', '1/6': '1/6 (tisra x2)', '1/5': '1/5 (khanda)', '1/10': '1/10 (khanda x2)', '1/7': '1/7 (misra)', '1/14': '1/14 (misra x2)' };
const PANELS: { id: Panel; label: string }[] = [
  { id: 'editor', label: 'Editor' }, { id: 'sounds', label: 'Sounds' }, { id: 'instrument', label: 'Instrument' }, { id: 'mixer', label: 'Mixer' },
  { id: 'player', label: 'Player' }, { id: 'generate', label: 'Generate' }, { id: 'assistant', label: 'Assistant' },
  { id: 'live', label: 'Live loops' }, { id: 'surface', label: 'Play surface' }, { id: 'master', label: 'Master & export' },
];

function fileSafe(s: string) { return s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'project'; }

export function StudioView() {
  wireEngine();
  const project = useStudio((s) => s.project);
  const { past, future, lastLabel, snap, zoom, panel, setView, edit, undo, redo, dirty } = useStudio();
  const toast = useStore((s) => s.toast);
  const { playing, recording, monitoring, preparing } = useEngineState();
  const live = useLive((s) => s.status === 'playing');
  const [tempoOpen, setTempoOpen] = useState(false);
  const [tuningOpen, setTuningOpen] = useState(false);
  const pos = usePosition();
  const openRef = useRef<HTMLInputElement>(null);
  const [recErr, setRecErr] = useState('');
  // record mode: plain, punch in and out on the loop range, or loop recording into takes
  const [recMode, setRecModeState] = useState<'plain' | 'punch' | 'takes'>(() => (localStorage.getItem('swarasense-rec-mode') as 'plain' | 'punch' | 'takes') || 'plain');
  const setRecMode = (m: 'plain' | 'punch' | 'takes') => { setRecModeState(m); try { localStorage.setItem('swarasense-rec-mode', m); } catch { /* private mode */ } };
  const rootRef = useRef<HTMLDivElement>(null);
  const [split, setSplit] = useState(() => Number(localStorage.getItem('swarasense-studio-split')) || 0.42);
  const setSplitSaved = (f: number) => {
    const v = Math.max(0.18, Math.min(0.8, f));
    setSplit(v);
    try { localStorage.setItem('swarasense-studio-split', String(v)); } catch { /* private mode */ }
  };
  const startSplit = (e: React.PointerEvent<HTMLDivElement>) => {
    const root = rootRef.current;
    if (!root) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const tl = root.querySelector('.st-tl-wrap') as HTMLElement;
    const top = tl.getBoundingClientRect().top;
    const avail = root.getBoundingClientRect().bottom - top;
    const move = (ev: PointerEvent) => setSplitSaved((ev.clientY - top) / avail);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // processed audio (tempo follow, pitch shift, Flex-Pitch) is baked again in the background when it goes stale
  const baking = useBaking();
  useEffect(() => { const id = setTimeout(bakeSoon, 300); return () => clearTimeout(id); }, [project]);

  // the sound library (user presets, packs, samples) lives in IndexedDB; load it once
  useEffect(() => { if (!useLibrary.getState().ready) void initLibrary(); void useMyStyle.getState().load(); }, []);

  const secs = beatsToSeconds(project, pos);
  const raga = getRaga(project.ragaId);
  const tuningMode = tuningModeOf(project);

  const play = () => { if (playing) studioEngine.pause(); else void studioEngine.play(); };

  /** The armed audio tracks (several can record at once), or the first audio track, or a new one. */
  const armedTargets = (): RecordTarget[] => {
    const p = useStudio.getState().project;
    const armed = p.tracks.filter((t) => t.kind === 'audio' && t.armed);
    if (armed.length) return armed.map((t) => ({ trackId: t.id, deviceId: t.input?.deviceId, channel: t.input?.channel }));
    let tr = p.tracks.find((t) => t.kind === 'audio');
    if (!tr) {
      tr = { ...newTrack('audio', `Audio ${p.tracks.filter((t) => t.kind === 'audio').length + 1}`, p.tracks.length), armed: true };
      const add = tr;
      edit('Add audio track', (q) => ({ ...q, tracks: [...q.tracks, add] }));
    }
    return [{ trackId: tr.id, deviceId: tr.input?.deviceId, channel: tr.input?.channel }];
  };

  const record = async () => {
    setRecErr('');
    if (recording) {
      const res = await studioEngine.stopRecording();
      if (!res) { toast('Nothing was recorded', 'info'); return; }
      try {
        const ctx = await unlockAudio();
        let made = 0, lastTrack = '', lastRegion = '';
        for (const take of res.takes) {
          let id = uid('clip');
          await putClip(id, take.blob);
          let buf = await loadBuffer(id, ctx);
          if (!buf) throw new Error('Could not decode the recording.');
          if (take.channel && take.channel !== 'stereo' && buf.numberOfChannels > 1) {
            // one side of a stereo input (two microphones on one interface): keep that channel only
            const one = buf.getChannelData(take.channel === 'left' ? 0 : 1).slice();
            id = uid('clip');
            await putClip(id, encodeWavPcm([one], buf.sampleRate, { bits: 24 }));
            buf = await loadBuffer(id, ctx);
            if (!buf) throw new Error('Could not decode the recording.');
          }
          const p = useStudio.getState().project;
          const plan = planTakes(p, { startBeat: res.startBeat, latency: take.latency, duration: buf.duration, loop: res.loop, punch: res.punch });
          if (!plan) continue;
          const base = { clipId: id, duration: buf.duration, gain: 1, fadeIn: 0.005, fadeOut: 0.01, peaks: peaksOf(buf, 800) };
          const takes = takeRefs(base, plan);
          const region = {
            id: uid('rgn'), name: res.loop ? `Takes (${takes.length})` : res.punch ? 'Punch-in' : 'Recording', start: plan.start, length: plan.length,
            audio: takes[takes.length - 1], ...(takes.length > 1 ? { takes } : {}),
          };
          edit('Record audio', (q) => updateTrack(q, take.trackId, (t) => ({ ...t, regions: [...t.regions, region] })));
          made++; lastTrack = take.trackId; lastRegion = region.id;
        }
        if (!made) { toast('Nothing was recorded inside the range', 'info'); return; }
        useStudio.getState().select(lastTrack, lastRegion);
        toast(res.loop ? `Recorded ${res.takes.length > 1 ? `${res.takes.length} tracks, ` : ''}loop takes: choose the best parts in the Editor` : `Recorded on ${made} track${made > 1 ? 's' : ''}`, 'ok');
      } catch (e) { toast((e as Error).message, 'error'); }
      return;
    }
    try {
      const targets = armedTargets();
      const p = useStudio.getState().project;
      if (recMode !== 'plain' && !(p.loop.on && p.loop.end > p.loop.start)) { toast(`${recMode === 'takes' ? 'Takes' : 'Punch'} uses the loop range: turn the loop on and set its range first`, 'info'); return; }
      // a slow round trip (common on Android) makes playing along feel late: say so before recording
      const out = await studioEngine.deviceLatencyMs().catch(() => 0);
      const worst = Math.max(...targets.map((t) => out + (latencyFor(t.deviceId) ?? studioEngine.latencyMs)));
      if (worst > ROUND_TRIP_WARN_MS) toast(`Round trip about ${Math.round(worst)} ms on this device: above ${ROUND_TRIP_WARN_MS} ms, playing along feels late. Wired headphones help.`, 'info');
      await studioEngine.startRecording(targets, studioEngine.position, p.metronome.countIn, { loop: recMode === 'takes', punch: recMode === 'punch' });
    } catch (e) {
      const msg = (e as Error).name === 'NotAllowedError' ? 'Microphone permission was refused.' : (e as Error).message;
      setRecErr(msg); toast(msg, 'error');
    }
  };

  // MIDI capture: once switched on, the Studio keeps what is played on a MIDI keyboard; Capture makes the last phrase
  // into a region (with its beats when the transport was running)
  const captured = useRef(new CaptureBuffer());
  const [midiListen, setMidiListen] = useState(() => localStorage.getItem('swarasense-midi-listen') === '1');
  useEffect(() => {
    if (!midiListen || !midiInputSupported()) return;
    let stop: (() => void) | null = null, live = true;
    void listenMidiNotes((n) => captured.current.push({ ...n, ...(studioEngine.playing && !studioEngine.live ? { beat: studioEngine.position } : {}) }))
      .then((s) => { if (live) stop = s; else s(); }).catch(() => {});
    return () => { live = false; stop?.(); };
  }, [midiListen]);
  const captureMidi = () => {
    if (!midiListen) {
      setMidiListen(true);
      try { localStorage.setItem('swarasense-midi-listen', '1'); } catch { /* private mode */ }
      toast('Listening to your MIDI keyboard. Play something, then press Capture to keep it.', 'info');
      return;
    }
    const p = useStudio.getState().project;
    const ph = lastPhrase(captured.current.events);
    const T = tempoOf(p);
    const { notes, start } = phraseNotes(ph, T.bpmAt(studioEngine.position));
    if (!notes.length) { toast('Nothing played yet on the MIDI keyboard', 'info'); return; }
    const sel = useStudio.getState().selTrack;
    let tr = p.tracks.find((t) => t.id === sel && t.kind === 'instrument') ?? p.tracks.find((t) => t.kind === 'instrument');
    const bpb = p.timeSig.num * (4 / p.timeSig.den);
    const at = start !== null ? Math.floor(start) : Math.round(studioEngine.position);
    const shift = start !== null ? start - at : 0;
    const placed = notes.map((n) => ({ ...n, t: Math.round((n.t + shift) * 1e6) / 1e6 }));
    const length = Math.max(bpb, Math.ceil(Math.max(...placed.map((n) => n.t + n.d)) / bpb) * bpb);
    const region = { id: uid('rgn'), name: 'Captured', start: at, length, notes: placed };
    if (!tr) {
      const add = { ...newTrack('instrument', 'Captured', p.tracks.length, 'epiano'), regions: [region] };
      edit('Capture MIDI', (q) => ({ ...q, tracks: [...q.tracks, add] }));
      tr = add;
    } else edit('Capture MIDI', (q) => updateTrack(q, tr!.id, (t) => ({ ...t, regions: [...t.regions, region] })));
    useStudio.getState().select(tr.id, region.id);
    toast(`Captured ${notes.length} notes${start !== null ? ' where you played them' : ' at the playhead'}`, 'ok');
  };

  const toggleMonitor = async () => {
    try { await studioEngine.setMonitoring(!monitoring); } catch (e) { toast((e as Error).message, 'error'); }
  };

  const save = async () => {
    const p = useStudio.getState().project;
    const msg = await saveBlob(new Blob([projectFile(p)], { type: 'application/json' }), `${fileSafe(p.name)}.swarastudio.json`);
    useStudio.getState().markSaved();
    toast(msg, 'ok');
  };

  const open = async (f: File) => {
    try {
      const raw = JSON.parse(await f.text()) as { clips?: Record<string, { type: string; data: string }>; samples?: Record<string, { name: string; type: string; data: string }> };
      const p = migrateProject(raw);
      const bytesOf = (data: string) => {
        const bin = atob(data);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes;
      };
      // projects saved with "Save project + audio" carry their clips and sampler samples
      for (const [id, c] of Object.entries(raw.clips ?? {})) await putClip(id, new Blob([bytesOf(c.data)], { type: c.type }));
      const embedded = Object.values(raw.samples ?? {});
      if (embedded.length) {
        const res = await importSampleFiles(embedded.map((x) => ({ name: x.name, type: x.type, bytes: bytesOf(x.data) })));
        if (res.failed.length) toast(`${res.failed.length} embedded sample(s) could not be read`, 'error');
      }
      studioEngine.stop();
      useStudio.getState().load(p, 'Open project');
      const missing: string[] = [];
      const ctx = await unlockAudio();
      for (const t of p.tracks) for (const r of t.regions) if (r.audio && !(await loadBuffer(r.audio.clipId, ctx).catch(() => null))) missing.push(r.name || t.name);
      if (!useLibrary.getState().ready) await initLibrary();
      const have = new Set(useLibrary.getState().samples.map((x) => x.id));
      const lost = projectSamples(p).filter((id) => !have.has(id)).length;
      const parts = [missing.length ? `${missing.length} audio clip(s)` : '', lost ? `${lost} sampler sample(s)` : ''].filter(Boolean);
      toast(parts.length ? `Opened. ${parts.join(' and ')} are not on this device${lost ? ' (relink them in Instrument)' : ''}.` : `Opened “${p.name}”`, parts.length ? 'info' : 'ok');
    } catch (e) { toast((e as Error).message, 'error'); }
  };

  const [templatesOpen, setTemplatesOpen] = useState(false);
  const newProject = () => {
    if (dirty && !confirm('Start a new project? Unsaved changes stay in Undo history only.')) return;
    studioEngine.stop();
    useStudio.getState().load(blankProject(), 'New project');
  };

  // keyboard shortcuts (Studio tab only)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (document.querySelector('.modal-back')) return; // a dialog has the keys: Enter presses its buttons
      const s = useStudio.getState();
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.code === 'Space') { e.preventDefault(); play(); }
      else if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); s.undo(); }
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); s.redo(); }
      else if (mod && k === 's') { e.preventDefault(); void save(); }
      else if (mod && k === 'd') {
        e.preventDefault();
        const f = findRegion(s.project, s.selRegion);
        if (f) { const d = duplicateRegion(f.region, f.region.start + f.region.length); s.edit('Duplicate region', (p) => updateTrack(p, f.track.id, (t) => ({ ...t, regions: [...t.regions, d] }))); s.select(f.track.id, d.id); }
      } else if (mod) return;
      else if (e.key === 'Enter' || e.key === 'Home') { e.preventDefault(); studioEngine.seek(s.project.loop.on ? s.project.loop.start : 0); }
      else if (k === 'r') void record();
      else if (k === 'c') s.edit('Metronome', (p) => ({ ...p, metronome: { ...p.metronome, on: !p.metronome.on } }));
      else if (k === 'l') s.edit('Loop', (p) => ({ ...p, loop: { ...p.loop, on: !p.loop.on } }));
      else if (k === 's' && !s.selNotes.length) {
        const f = findRegion(s.project, s.selRegion);
        const at = studioEngine.position;
        if (f) {
          const parts = splitRegionAt(s.project, f.region, at);
          if (parts) s.edit('Split region', (p) => updateTrack(p, f.track.id, (t) => ({ ...t, regions: t.regions.flatMap((r) => (r.id === f.region.id ? parts : [r])) })));
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && s.selRegion && !s.selNotes.length && s.panel !== 'editor') {
        const f = findRegion(s.project, s.selRegion);
        if (f) { s.edit('Delete region', (p) => updateTrack(p, f.track.id, (t) => ({ ...t, regions: t.regions.filter((r) => r.id !== f.region.id) }))); s.select(f.track.id, null); }
      } else if (k === '=' || k === '+') s.setView({ zoom: Math.min(160, s.zoom * 1.25) });
      else if (k === '-') s.setView({ zoom: Math.max(4, s.zoom / 1.25) });
      else return;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const set = (label: string, fn: (p: Project) => Project, merge?: string) => edit(label, fn, merge);
  const end = projectEnd(project);

  return (
    <div className={`studio panel-${panel}`} ref={rootRef}>
      <div className="st-toolbar">
        <div className="st-group">
          <button className="st-btn" title="New project" onClick={newProject}><FilePlus2 size={17} /></button>
          <button className="st-btn" title="New from a template" aria-haspopup="dialog" onClick={() => setTemplatesOpen(true)}><LayoutTemplate size={17} /></button>
          <button className="st-btn" title="Open project (.swarastudio.json)" onClick={() => openRef.current?.click()}><FolderOpen size={17} /></button>
          <button className="st-btn" title="Save project (Ctrl+S)" onClick={() => void save()}><Save size={17} />{dirty && <i className="st-dot" />}</button>
          <input ref={openRef} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void open(f); e.target.value = ''; }} />
        </div>
        <div className="st-group">
          <button className="st-btn" title={past.length ? `Undo ${lastLabel} (Ctrl+Z)` : 'Nothing to undo'} disabled={!past.length} onClick={undo}><Undo2 size={17} /></button>
          <button className="st-btn" title="Redo (Ctrl+Y)" disabled={!future.length} onClick={redo}><Redo2 size={17} /></button>
        </div>
        <div className="st-group st-transport">
          <button className="st-btn" title="Go to start (Enter)" onClick={() => studioEngine.seek(project.loop.on ? project.loop.start : 0)}><SkipBack size={17} /></button>
          <button className="st-btn" title="Stop" onClick={() => { if (recording) void record(); else studioEngine.stop(); }}><Square size={16} /></button>
          <button className={`st-btn st-play ${playing ? 'on' : ''}`} title="Play / pause (Space)" onClick={play}>{playing ? <Pause size={19} /> : <Play size={19} />}</button>
          <button className={`st-btn st-rec ${recording ? 'on' : ''}`} title={recording ? 'Stop recording (R)' : 'Record audio on the armed tracks (R)'} onClick={() => void record()}><Circle size={16} fill="currentColor" /></button>
          <select className="st-recmode" aria-label="Record mode" value={recMode} disabled={recording} title="Record: straight; Punch: keep only the loop range; Takes: loop the range and keep every pass as a take to comp" onChange={(e) => setRecMode(e.target.value as 'plain' | 'punch' | 'takes')}>
            <option value="plain">Record</option><option value="punch">Punch (loop range)</option><option value="takes">Takes (loop range)</option>
          </select>
          <button className={`st-btn ${project.loop.on ? 'on' : ''}`} aria-pressed={project.loop.on} title="Loop (L) — drag on the ruler's top strip to set the range" onClick={() => set('Loop', (p) => ({ ...p, loop: { ...p.loop, on: !p.loop.on } }))}><Repeat size={17} /></button>
          <button className={`st-btn ${project.metronome.on ? 'on' : ''}`} aria-pressed={project.metronome.on} title="Metronome click (C)" onClick={() => set('Metronome', (p) => ({ ...p, metronome: { ...p.metronome, on: !p.metronome.on } }))}><Timer size={17} /></button>
          {midiInputSupported() && <button className={`st-btn ${midiListen ? 'on' : ''}`} title={midiListen ? 'Capture: turn the last phrase you played on a MIDI keyboard into a region' : 'Capture MIDI: start listening to your MIDI keyboard'} aria-label="Capture MIDI" onClick={captureMidi}><History size={17} /></button>}
          <button className={`st-btn ${monitoring ? 'on' : ''}`} aria-pressed={monitoring} title="Hear the microphone through the speakers (use headphones)" onClick={() => void toggleMonitor()}><Headphones size={17} /></button>
        </div>
        <div className="st-lcd" title="Position: bar.beat.sixteenth and minutes:seconds">
          {live ? <LiveClock project={project} /> : <>
            <b>{formatBarsBeats(project, pos)}</b>
            <span>{Math.floor(secs / 60)}:{(secs % 60).toFixed(1).padStart(4, '0')}</span>
            {project.tempoMap?.length ? <span title="Tempo at the playhead">{tempoOf(project).bpmAt(pos).toFixed(1)} BPM</span> : null}
          </>}
          {recording && <em className="st-recflag"><Mic size={12} /> REC</em>}
          {baking > 0 && <em className="st-prepflag" title="Baking time-stretched or pitch-edited audio from its original recording">Processing audio…</em>}
          {preparing && <em className="st-prepflag" title="Rendering instrument samples before playback">Preparing sounds {preparing[0]}/{preparing[1]}</em>}
        </div>
        <div className="st-group st-fields">
          <label className="st-field" title={project.tempoMap?.length ? 'Starting tempo (beats per minute); later changes are in the tempo map' : 'Tempo (beats per minute)'}>BPM
            <input type="number" min={40} max={240} value={project.bpm} onChange={(e) => { const v = Number(e.target.value); if (v >= 40 && v <= 240) set('Tempo', (p) => ({ ...p, bpm: v }), 'bpm'); }} />
          </label>
          <span className="st-popwrap">
            <button className={`st-btn ${project.tempoMap?.length || project.meterMap?.length ? 'on' : ''}`} aria-expanded={tempoOpen} title="Tempo map: tempo changes, ramps and time-signature changes" onClick={() => setTempoOpen(!tempoOpen)}><Gauge size={17} /></button>
            {tempoOpen && <TempoMapPanel project={project} position={pos} onClose={() => setTempoOpen(false)} />}
          </span>
          <label className="st-field" title="Time signature">Meter
            <select value={`${project.timeSig.num}/${project.timeSig.den}`} onChange={(e) => { const [n, d] = e.target.value.split('/').map(Number); set('Time signature', (p) => ({ ...p, timeSig: { num: n, den: d } })); }}>
              {['2/4', '3/4', '4/4', '5/4', '6/8', '7/8', '7/4', '12/8'].map((x) => <option key={x}>{x}</option>)}
            </select>
          </label>
          <label className="st-field" title="Sa (tonic) — sets swara labels, raga snapping and generated parts">Sa
            <select value={project.tonicMidi} onChange={(e) => set('Tonic', (p) => ({ ...p, tonicMidi: Number(e.target.value) }))}>
              {[...new Set([...Array.from({ length: 12 }, (_, i) => 55 + i), project.tonicMidi])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{noteName(m % 12)}</option>)}
            </select>
          </label>
          <span className="st-popwrap">
            <button className="st-raga" aria-expanded={tuningOpen} title="Raga used for swara labels and snapping (change it in Generate). Click for its tuning." onClick={() => setTuningOpen(!tuningOpen)}>{raga.name}{tuningMode === 'equal' ? '' : <small> {tuningMode === 'just' ? 'just' : tuningMode === 'scale' ? 'own tuning' : 'custom tuning'}</small>}</button>
            {tuningOpen && <TuningPanel project={project} onClose={() => setTuningOpen(false)} />}
          </span>
        </div>
        <div className="st-group st-right">
          <label className="st-field" title="Grid / snap">Snap
            <select value={snap} onChange={(e) => setView({ snap: e.target.value as Snap })}>{SNAPS.map((s) => <option key={s} value={s}>{SNAP_LABELS[s] ?? s}</option>)}</select>
          </label>
          <button className="st-btn" title="Zoom out (-)" onClick={() => setView({ zoom: Math.max(4, zoom / 1.25) })}><ZoomOut size={17} /></button>
          <button className="st-btn" title="Zoom in (+)" onClick={() => setView({ zoom: Math.min(160, zoom * 1.25) })}><ZoomIn size={17} /></button>
        </div>
      </div>
      {recErr && <div className="st-banner">{recErr}</div>}
      {templatesOpen && <TemplateDialog onClose={() => setTemplatesOpen(false)} />}
      <div className="st-name">
        <input value={project.name} size={Math.max(12, Math.min(60, project.name.length + 2))} aria-label="Project name" onChange={(e) => set('Rename project', (p) => ({ ...p, name: e.target.value }), 'name')} />
        <span className="muted">{project.tracks.length} tracks · {Math.round(beatsToSeconds(project, end))} s · {lastLabel ? `last edit: ${lastLabel}` : 'no edits yet'}</span>
      </div>
      <div className="st-tl-wrap" style={{ flexBasis: `${split * 100}%` }}><Timeline /></div>
      <div className="st-splitter" role="separator" aria-orientation="horizontal" aria-label="Resize timeline and editor" tabIndex={0} title="Drag to resize the timeline and the editor"
        onPointerDown={startSplit} onKeyDown={(e) => { if (e.key === 'ArrowUp') setSplitSaved(split - 0.05); if (e.key === 'ArrowDown') setSplitSaved(split + 0.05); }} />
      <div className="st-dock">
        <div className="st-tabs" role="tablist">
          {PANELS.map((p) => <button key={p.id} role="tab" aria-selected={panel === p.id} onClick={() => setView({ panel: p.id })}>{p.label}</button>)}
        </div>
        <div className={`st-dock-body ${panel === 'editor' || panel === 'sounds' ? 'fill' : ''}`}>
          {panel === 'editor' && <RegionEditor />}
          {panel === 'sounds' && <SoundBrowser />}
          {panel === 'instrument' && <InstrumentEditor />}
          {panel === 'mixer' && <Mixer />}
          {panel === 'player' && <PlayerPanel />}
          {panel === 'generate' && <GeneratePanel />}
          {panel === 'assistant' && <AssistantPanel />}
          {panel === 'live' && <LivePanel />}
          {panel === 'surface' && <PlaySurface />}
          {panel === 'master' && <ExportPanel />}
        </div>
      </div>
    </div>
  );
}
