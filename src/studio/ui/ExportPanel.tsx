// Master & export: the mastering assistant, master-channel presets, loudness targets, the mix as WAV (16/24/32-bit
// float) or MP3 at 44.1/48/96 kHz for the song, the loop or the selected region (cancellable, with a report), stems,
// MIDI, MusicXML, the score as a PDF, project files, and recording settings.
import { useEffect, useRef, useState } from 'react';
import { BookOpenText, Download, FileMusic, Layers, Save, Gauge, Mic, X, ScrollText } from 'lucide-react';
import { useStore } from '../../state/store';
import { saveBlob } from '../../platform/platform';
import { zipFiles } from '../../platform/zip';
import { projectSamples, renderMix, renderProject, studioEngine } from '../engine';
import { bufferChannels, encodeWavPcm, projectToMidi } from '../exporter';
import { parseAssistant } from '../master/dsp';
import { MP3_KBPS } from '../master/encode';
import { exportInWorker } from '../master/exportClient';
import type { ExportFormat, ExportReport } from '../master/exportjob';
import { projectToMusicXml } from '../midi/musicxml';
import { MasterAssistant } from './MasterAssistant';
import { getClipBlob } from '../clips';
import { useLibrary } from '../library/library';
import { sampleBytes } from '../library/sampleStore';
import { projectFile, type Project } from '../model';
import { useStudio } from '../store';
import { bakeAll } from './baker';
import { latencyFor, ROUND_TRIP_WARN_MS, setLatencyFor } from '../recording';
import { MasterStrip } from './Mixer';
import { ScoreDialog } from './ScoreDialog';
import { useLevels } from './hooks';

type Target = 'off' | '-14' | '-16' | '-9' | '-23';
const TARGETS: { v: Target; l: string }[] = [
  { v: 'off', l: 'No loudness change' }, { v: '-14', l: 'Streaming (−14 LUFS)' }, { v: '-16', l: 'Podcast / Apple (−16 LUFS)' },
  { v: '-9', l: 'Loud club master (−9 LUFS)' }, { v: '-23', l: 'Broadcast (−23 LUFS)' },
];

const PRESETS: { id: string; name: string; master: Project['master'] }[] = [
  { id: 'clean', name: 'Clean (no processing)', master: { volume: 0.9, eq: { low: 0, mid: 0, high: 0 }, comp: { on: false, threshold: -14, ratio: 2 }, limiter: { on: false, ceiling: -1 } } },
  { id: 'gentle', name: 'Gentle glue', master: { volume: 0.9, eq: { low: 0.5, mid: 0, high: 0.5 }, comp: { on: true, threshold: -14, ratio: 2 }, limiter: { on: true, ceiling: -1 } } },
  { id: 'film', name: 'Warm film song', master: { volume: 0.95, eq: { low: 1.5, mid: -0.5, high: 1 }, comp: { on: true, threshold: -16, ratio: 2.5 }, limiter: { on: true, ceiling: -1 } } },
  { id: 'kuthu', name: 'Punchy kuthu / EDM', master: { volume: 1.05, eq: { low: 3, mid: -1, high: 2 }, comp: { on: true, threshold: -20, ratio: 4 }, limiter: { on: true, ceiling: -0.8 } } },
  { id: 'classical', name: 'Open classical / devotional', master: { volume: 0.85, eq: { low: 0, mid: 0, high: 1 }, comp: { on: true, threshold: -10, ratio: 1.5 }, limiter: { on: true, ceiling: -1.5 } } },
];

function fileSafe(s: string) { return s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'project'; }
function toBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export function ExportPanel() {
  const project = useStudio((s) => s.project);
  const { edit } = useStudio();
  const toast = useStore((s) => s.toast);
  const lv = useLevels();
  const [bits, setBits] = useState<16 | 24 | 32>(24);
  const [fmtSel, setFmtSel] = useState<string>('wav');
  const [rate, setRate] = useState<44100 | 48000 | 96000>(44100);
  const [range, setRange] = useState<'song' | 'loop' | 'region'>('song');
  const abortRef = useRef<AbortController | null>(null);
  const [abortable, setAbortable] = useState(false);
  const [midiWritten, setMidiWritten] = useState(false);
  const [score, setScore] = useState(false);
  const [target, setTarget] = useState<Target>('-14');
  const [busy, setBusy] = useState<{ what: string; f: number } | null>(null);
  const [report, setReport] = useState<(ExportReport & { ms: number; file: string }) | null>(null);
  const [latency, setLatency] = useState(() => Number(localStorage.getItem('swarasense-latency-ms') ?? '') || 0);
  const [devLatency, setDevLatency] = useState<number | null>(null);
  // 3.0 (Phase 9): the offset is kept per input device ('' = the default input), so each interface keeps its own
  const [latDevice, setLatDevice] = useState('');
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [devOffset, setDevOffset] = useState<number | null>(() => latencyFor(undefined));
  useEffect(() => { void navigator.mediaDevices?.enumerateDevices?.().then((d) => setInputs(d.filter((x) => x.kind === 'audioinput' && x.deviceId !== 'default'))).catch(() => {}); }, []);
  const shownLatency = devOffset ?? latency;
  const setShownLatency = (v: number) => {
    setLatencyFor(latDevice || undefined, v);
    setDevOffset(v);
    if (!latDevice) setLatency(v);
  };

  useEffect(() => { studioEngine.latencyMs = latency; localStorage.setItem('swarasense-latency-ms', String(latency)); }, [latency]);
  useEffect(() => { void studioEngine.deviceLatencyMs().then(setDevLatency).catch(() => setDevLatency(null)); }, []);

  const name = fileSafe(project.name);
  const hasNotes = project.tracks.some((t) => t.regions.length);

  const format: ExportFormat = fmtSel === 'wav' ? { kind: 'wav', bits } : { kind: 'mp3', kbps: Number(fmtSel.slice(4)) };
  const mp3 = format.kind === 'mp3';
  const selRegion = useStudio((s) => s.selRegion);
  const regionSpan = (() => {
    for (const t of project.tracks) for (const r of t.regions) if (r.id === selRegion) return { start: r.start, end: r.start + r.length };
    return null;
  })();
  const loopOk = project.loop.end > project.loop.start;
  const rangeOf = (): { start: number; end: number } | undefined => (range === 'loop' && loopOk ? { start: project.loop.start, end: project.loop.end } : range === 'region' && regionSpan ? regionSpan : undefined);

  const cancel = () => abortRef.current?.abort();

  const mixdown = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    setAbortable(true);
    setBusy({ what: 'Rendering mix', f: 0 });
    setReport(null);
    const t0 = performance.now();
    try {
      await bakeAll(); // processed audio regions must match the project before it is rendered
      const project = useStudio.getState().project;
      const assistant = parseAssistant(project.master.assistant);
      const buf = await renderMix(project, { sampleRate: rate, assistant: false, range: rangeOf(), signal: ac.signal, onProgress: (f) => setBusy({ what: 'Rendering mix', f: f * 0.7 }) });
      const { bytes, report } = await exportInWorker({
        channels: bufferChannels(buf).map((c) => c.slice()), sampleRate: rate,
        master: assistant?.on ? assistant : null, target: target === 'off' ? null : Number(target),
        ceiling: project.master.limiter.on ? project.master.limiter.ceiling : -1, format,
      }, (what, f) => setBusy({ what, f: 0.7 + 0.3 * f }), ac.signal);
      if (ac.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      const file = `${name}${range === 'song' ? '' : range === 'loop' ? '-loop' : '-region'}.${mp3 ? 'mp3' : 'wav'}`;
      setReport({ ...report, ms: performance.now() - t0, file });
      const msg = await saveBlob(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mp3 ? 'audio/mpeg' : 'audio/wav' }), file);
      toast(msg, 'ok');
    } catch (e) {
      if ((e as Error).name === 'AbortError' || ac.signal.aborted) toast('Export cancelled. Nothing was saved.', 'info');
      else toast(`Export failed: ${(e as Error).message}`, 'error');
    }
    abortRef.current = null;
    setAbortable(false);
    setBusy(null);
  };

  const saveReport = async () => {
    if (!report) return;
    const r = report;
    const line = (l: string, m: typeof r.before) => `${l}: ${fmt(m.lufs)} LUFS integrated, ${fmt(m.shortMax)} LUFS loudest 3 s, ${fmt(m.truePeak)} dBTP true peak, ${fmt(m.peak)} dBFS sample peak, ${m.range.toFixed(1)} LU range`;
    const text = [`SwaraSense export report`, `File: ${r.file}`, `Format: ${r.format}`, `Length: ${r.seconds.toFixed(2)} s`, `Size: ${(r.bytes / 1e6).toFixed(2)} MB`,
      `Mastering: ${r.mastered ?? `off (level change ${r.gainDb >= 0 ? '+' : ''}${r.gainDb.toFixed(1)} dB)`}`, line('Rendered', r.before), line('Exported', r.after), r.note === 'ok' ? '' : `Note: ${r.note}`, `Time taken: ${(r.ms / 1000).toFixed(1)} s`].filter(Boolean).join('\n');
    toast(await saveBlob(new Blob([text], { type: 'text/plain' }), `${name}-export-report.txt`), 'ok');
  };

  const musicXml = async () => {
    try { toast(await saveBlob(new Blob([projectToMusicXml(project)], { type: 'application/vnd.recordare.musicxml+xml' }), `${name}.musicxml`), 'ok'); }
    catch (e) { toast((e as Error).message, 'error'); }
  };

  const stems = async () => {
    const ac = new AbortController();
    abortRef.current = ac;
    setAbortable(true);
    await bakeAll();
    const project = useStudio.getState().project;
    const tracks = project.tracks.filter((t) => t.regions.length);
    const files: { name: string; data: Blob }[] = [];
    try {
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        setBusy({ what: `Stem ${i + 1} of ${tracks.length}: ${t.name}`, f: i / tracks.length });
        const buf = await renderProject(project, { sampleRate: rate, onlyTrack: t.id, signal: ac.signal, range: rangeOf(), onProgress: (f) => setBusy({ what: `Stem ${i + 1} of ${tracks.length}: ${t.name}`, f: (i + f) / tracks.length }) });
        files.push({ name: `${String(i + 1).padStart(2, '0')}-${fileSafe(t.name)}.wav`, data: encodeWavPcm(bufferChannels(buf), rate, { bits: mp3 ? 24 : bits }) });
      }
      setBusy({ what: 'Packing stems', f: 1 });
      const zip = await zipFiles(files);
      toast(await saveBlob(zip, `${name}-stems.zip`), 'ok');
    } catch (e) {
      if ((e as Error).name === 'AbortError') toast('Export cancelled. Nothing was saved.', 'info');
      else toast(`Stem export failed: ${(e as Error).message}`, 'error');
    }
    abortRef.current = null;
    setAbortable(false);
    setBusy(null);
  };

  const midi = async () => {
    try { toast(await saveBlob(projectToMidi(project, { pitchBend: true, asWritten: midiWritten }), `${name}.mid`), 'ok'); }
    catch (e) { toast((e as Error).message, 'error'); }
  };

  const saveWithAudio = async () => {
    setBusy({ what: 'Packing project and audio', f: 0.5 });
    try {
      const clips: Record<string, { type: string; data: string }> = {};
      // the playing clip, the untouched original behind an auto-tuned clip, and every recorded take
      for (const t of project.tracks) for (const r of t.regions) {
        const ids = [r.audio?.clipId, r.audio?.src?.clipId, ...(r.takes ?? []).flatMap((k) => [k.clipId, k.src?.clipId])];
        for (const id of ids) {
          if (!id || clips[id]) continue;
          const b = await getClipBlob(id);
          if (b) clips[id] = { type: b.type, data: toBase64(await b.arrayBuffer()) };
        }
      }
      // sampler samples travel too, so the project opens complete on another device
      const samples: Record<string, { name: string; type: string; data: string }> = {};
      const metas = new Map(useLibrary.getState().samples.map((m) => [m.id, m]));
      for (const id of projectSamples(project)) {
        const bytes = await sampleBytes(id);
        if (bytes) samples[id] = { name: metas.get(id)?.name ?? `${id}.wav`, type: metas.get(id)?.type ?? '', data: toBase64(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer) };
      }
      const body = projectFile(project, { clips, ...(Object.keys(samples).length ? { samples } : {}) });
      toast(await saveBlob(new Blob([body], { type: 'application/json' }), `${name}.swarastudio.json`), 'ok');
      useStudio.getState().markSaved();
    } catch (e) { toast((e as Error).message, 'error'); }
    setBusy(null);
  };

  const preset = PRESETS.find((p) => JSON.stringify(p.master) === JSON.stringify(project.master))?.id ?? '';
  const fmt = (x: number) => (Number.isFinite(x) && x > -100 ? x.toFixed(1) : '−∞');

  return (
    <div className="st-export">
      <MasterStrip project={project} level={lv.master ?? 0} />
      <div className="st-export-main">
        <MasterAssistant />

        <section className="st-card">
          <h3><Gauge size={16} /> Master channel</h3>
          <div className="st-form">
            <label>Preset
              <select value={preset} onChange={(e) => { const p = PRESETS.find((x) => x.id === e.target.value); if (p) edit(`Master preset: ${p.name}`, (q) => ({ ...q, master: p.master })); }}>
                {!preset && <option value="">Custom</option>}
                {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label>Loudness target
              <select value={target} disabled={!!parseAssistant(project.master.assistant)?.on} onChange={(e) => setTarget(e.target.value as Target)}>{TARGETS.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}</select>
            </label>
          </div>
          <p className="muted">The master chain (EQ, glue compressor, limiter) is on the left and is heard during playback. {parseAssistant(project.master.assistant)?.on ? 'The mastering assistant is on, so it sets the loudness of the export.' : 'On export, the whole mix is measured (ITU BS.1770 integrated loudness) and turned up or down to the target, never letting the true peak pass the limiter ceiling.'}</p>
        </section>

        <section className="st-card">
          <h3><Download size={16} /> Export</h3>
          <div className="st-form">
            <label>Format
              <select aria-label="Export format" value={fmtSel} onChange={(e) => { setFmtSel(e.target.value); if (e.target.value !== 'wav' && rate === 96000) setRate(48000); }}>
                <option value="wav">WAV</option>
                {MP3_KBPS.map((k) => <option key={k} value={`mp3-${k}`}>MP3 {k} kbps</option>)}
              </select>
            </label>
            {!mp3 && (
              <label>WAV bit depth
                <select aria-label="WAV bit depth" value={bits} onChange={(e) => setBits(Number(e.target.value) as 16 | 24 | 32)}><option value={24}>24-bit (studio)</option><option value={32}>32-bit float (no clipping)</option><option value={16}>16-bit (CD, dithered)</option></select>
              </label>
            )}
            <label>Sample rate
              <select aria-label="Sample rate" value={rate} onChange={(e) => setRate(Number(e.target.value) as 44100 | 48000 | 96000)}><option value={44100}>44.1 kHz</option><option value={48000}>48 kHz (video)</option>{!mp3 && <option value={96000}>96 kHz</option>}</select>
            </label>
            <label>Range
              <select aria-label="Export range" value={range} onChange={(e) => setRange(e.target.value as 'song' | 'loop' | 'region')}>
                <option value="song">Whole song</option>
                <option value="loop" disabled={!loopOk}>Loop range</option>
                <option value="region" disabled={!regionSpan}>Selected region</option>
              </select>
            </label>
          </div>
          <div className="st-row-btns">
            <button className="btn primary small" disabled={!!busy || !hasNotes} onClick={() => void mixdown()}><Download size={15} /> Export mix ({mp3 ? 'MP3' : 'WAV'})</button>
            <button className="btn small" disabled={!!busy || !hasNotes} onClick={() => void stems()} title="One WAV per track, without master processing, in a .zip"><Layers size={15} /> Export stems</button>
            <button className="btn small" disabled={!!busy || !hasNotes} onClick={() => void midi()} title="Standard MIDI File type 1: tempo, meter, markers, one track per instrument, drums on channel 10, gamakas and the project’s tuning as pitch bend. Strums, arpeggios, the pedal, note chance and drum patterns are written as they play."><FileMusic size={15} /> Export MIDI</button>
            <button className="btn small" disabled={!!busy || !hasNotes} onClick={() => void musicXml()} title="MusicXML score for notation programs (MuseScore, Dorico, Sibelius): one staff per instrument track, notes as written, tempo and meter changes"><ScrollText size={15} /> Export score (MusicXML)</button>
            <button className="btn small" disabled={!!busy || !hasNotes} onClick={() => setScore(true)} title="A track on paper: staff notation or swara notation, with words, chord names and gamaka signs"><BookOpenText size={15} /> Score (PDF)</button>
            <label className="st-inline" title="Write the notes as they are stored, without strums, arpeggios, the pedal setting, note chance or drum patterns (for editing them again elsewhere)"><input type="checkbox" checked={midiWritten} onChange={(e) => setMidiWritten(e.target.checked)} /> MIDI as written</label>
            <button className="btn small" disabled={!!busy} onClick={() => void saveWithAudio()} title="Project file that also carries recorded / imported audio, for moving to another computer"><Save size={15} /> Save project + audio</button>
          </div>
          {score && <ScoreDialog onClose={() => setScore(false)} />}
          {busy && (
            <div className="st-progress-row">
              <div className="st-progress" role="progressbar" aria-valuenow={Math.round(busy.f * 100)} aria-valuemin={0} aria-valuemax={100}>
                <span>{busy.what}… {Math.round(busy.f * 100)}%</span><i style={{ width: `${busy.f * 100}%` }} />
              </div>
              {abortable && <button className="btn small" aria-label="Cancel export" onClick={cancel}><X size={14} /> Cancel</button>}
            </div>
          )}
          {report && (
            <div className="st-export-report" aria-label="Export report">
              <table className="st-fit st-report">
                <thead><tr><th /><th>Integrated</th><th>Loudest 3 s</th><th>Sample peak</th><th>True peak</th><th>Range</th></tr></thead>
                <tbody>
                  <tr><td>Rendered</td><td>{fmt(report.before.lufs)} LUFS</td><td>{fmt(report.before.shortMax)} LUFS</td><td>{fmt(report.before.peak)} dBFS</td><td>{fmt(report.before.truePeak)} dBTP</td><td>{report.before.range.toFixed(1)} LU</td></tr>
                  <tr><td>Exported{report.mastered ? ' (mastered)' : ` (${report.gainDb >= 0 ? '+' : ''}${report.gainDb.toFixed(1)} dB)`}</td><td><b>{fmt(report.after.lufs)} LUFS</b></td><td>{fmt(report.after.shortMax)} LUFS</td><td>{fmt(report.after.peak)} dBFS</td><td>{fmt(report.after.truePeak)} dBTP</td><td>{report.after.range.toFixed(1)} LU</td></tr>
                </tbody>
              </table>
              <p className="muted">{report.file}: {report.format}, {report.seconds.toFixed(1)} s, {(report.bytes / 1e6).toFixed(1)} MB, made in {(report.ms / 1000).toFixed(1)} s. <button className="st-linkbtn" onClick={() => void saveReport()}>Save report</button></p>
              {report.note !== 'ok' && <p className="st-err">{report.note}</p>}
            </div>
          )}
        </section>

        <section className="st-card">
          <h3><Mic size={16} /> Recording</h3>
          <div className="st-form">
            <label className="st-check"><input type="checkbox" checked={project.metronome.countIn} onChange={(e) => edit('Count-in', (p) => ({ ...p, metronome: { ...p.metronome, countIn: e.target.checked } }))} /> One-bar count-in before recording</label>
            <label>Input device
              <select aria-label="Latency device" value={latDevice} onChange={(e) => { setLatDevice(e.target.value); setDevOffset(latencyFor(e.target.value || undefined)); }}>
                <option value="">Default input</option>
                {inputs.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Input ${i + 1}`}</option>)}
              </select>
            </label>
            <label>Latency offset (ms)
              <input type="number" aria-label="Latency offset" min={0} max={500} value={shownLatency} onChange={(e) => setShownLatency(Math.max(0, Math.min(500, Number(e.target.value) || 0)))} />
            </label>
          </div>
          {devLatency !== null && devLatency + shownLatency > ROUND_TRIP_WARN_MS && (
            <p className="st-warn" role="status">Round trip about {devLatency + shownLatency} ms on this device: above {ROUND_TRIP_WARN_MS} ms, playing along to the song feels late. Wired headphones, or a USB audio interface, help.</p>
          )}
          <p className="muted">Arm an audio track (R on the track) and press Record. Several armed tracks record at once, each from its own input. If recordings sound late against the beat, raise the offset (it is kept for each input device){devLatency !== null ? ` (this device reports about ${devLatency} ms output latency; input latency is similar)` : ''}. Audio is kept on this device only, in the browser's storage.</p>
        </section>
      </div>
    </div>
  );
}
