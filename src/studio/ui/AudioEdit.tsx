// Audio region editing (3.0, Phase 9): time and pitch (tempo follow, pitch shift) and Flex-Pitch notes. Every edit
// changes the region's recipe; the baker (baker.ts) then makes the processed clip from the original recording.
import { useRef, useState } from 'react';
import { follows, sourceOfBeat } from '../audio/warp';
import { fixDrift, flexCurve, segmentNotes, setEdit, type FlexEdit, type FlexNote } from '../audio/flex';
import { detectPitch, type PitchTrack } from '../tune';
import { cacheBuffer, getClipBlob, loadBuffer, peaksOf, putClip } from '../clips';
import { unlockAudio } from '../../engine/context';
import { getRaga, labelFor } from '../../theory/ragas';
import { detectOnsets, quantizeMarkers, sliceZones } from '../audio/onsets';
import { importSampleFiles } from '../library/library';
import { beatsFor, newTrack, secondsBetween, uid, type Project, type Region, type StudioNote, type Track } from '../model';
import { useStudio, snapBeat, updateTrack, updateRegion, type Snap } from '../store';
import { compAudio, swipe, takeAt, type CompSeg } from '../recording';
import { encodeWavPcm } from '../exporter';
import { useStore } from '../../state/store';
import { tempoOf } from '../tempo';
import { useBaking } from './baker';
import { HARMONY_INTERVALS, harmonyEdits, harmonyTrack } from '../audio/harmony';
import { applyVocalChain } from '../mixpresets';
import { bakeState, useFlexEdit } from './flexEdit';

export function TimePitch({ track, region, project }: { track: Track; region: Region; project: Project }) {
  const a = region.audio!;
  const f = a.flex ?? {};
  const following = follows(f);
  const setFlex = useFlexEdit(track, region);
  const baking = useBaking();
  const [clipBpm, setClipBpm] = useState(() => f.bpm ?? Math.round(tempoOf(project).bpmAt(region.start)));
  const state = bakeState(project, region);
  const semis = f.semis ?? 0;

  const follow = (on: boolean) => {
    if (on) setFlex('Follow tempo', (g, x) => ({ flex: { ...g, bpm: clipBpm, warp: [{ s: x.offset, b: 0 }] } }));
    // back to plain time: the region starts where the source was playing at its start
    else setFlex('Stop following tempo', (g) => ({ flex: { ...g, warp: undefined, bpm: undefined }, offset: sourceOfBeat(g, 0) }));
  };

  return (
    <div className="st-tp st-timepitch">
      <div className="st-tune-head">
        <b>Time and pitch</b>
        <span className="muted">changes are made from the original recording, which is kept</span>
        <span className="st-sp" />
        <span className="muted" data-bake={state}>{state === 'stale' || baking ? 'Processing…' : state === 'ready' ? 'Processed' : 'Original recording'}</span>
      </div>
      <div className="st-tune-row">
        <label className="st-inline" title="Stretch the recording so its beats stay on the song's beats, through every tempo change">
          <input type="checkbox" aria-label="Follow tempo" checked={following} onChange={(e) => follow(e.target.checked)} /> Follow the song tempo
        </label>
        <label className="st-inline" title="The tempo the recording was played at">
          recorded at <input type="number" aria-label="Clip tempo" min={30} max={300} step={0.5} value={clipBpm} style={{ width: 64 }}
            onChange={(e) => {
              const v = Math.max(30, Math.min(300, Number(e.target.value) || clipBpm));
              setClipBpm(v);
              if (following) setFlex('Clip tempo', (g) => ({ flex: { ...g, bpm: v } }), `cbpm-${region.id}`);
            }} /> BPM
        </label>
      </div>
      <div className="st-tune-row">
        <label className="st-inline" title="Shift the pitch without changing the speed, e.g. to move a recording to another Sa">
          Pitch <input type="range" aria-label="Pitch shift" min={-12} max={12} step={1} value={Math.round(semis)} onChange={(e) => setFlex('Pitch shift', (g) => ({ flex: { ...g, semis: Number(e.target.value) } }), `semi-${region.id}`)} />
          <input type="number" aria-label="Pitch shift semitones" min={-24} max={24} step={0.1} value={semis} style={{ width: 60 }} onChange={(e) => setFlex('Pitch shift', (g) => ({ flex: { ...g, semis: Number(e.target.value) || 0 } }), `semi-${region.id}`)} /> semitones
        </label>
        <label className="st-inline" title="Keep the voice's own colour (its formants) when the pitch moves, so it does not sound smaller or bigger">
          <input type="checkbox" checked={!!f.formant} onChange={(e) => setFlex('Keep voice colour', (g) => ({ flex: { ...g, formant: e.target.checked } }))} /> keep voice colour
        </label>
      </div>
    </div>
  );
}

const midiOfHz = (f: number) => 69 + 12 * Math.log2(f / 440);
const yieldUi = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Flex-Pitch: the clip's notes with swara labels. Drag a note up or down to move it (to the raga's notes; Alt = free),
 * flatten its gamaka, or fix every note's drift to the raga. Edits are kept by time and baked from the original.
 */
export function FlexPitch({ track, region, project }: { track: Track; region: Region; project: Project }) {
  const a = region.audio!;
  const srcId = a.src?.clipId ?? a.clipId;
  const setFlex = useFlexEdit(track, region);
  const raga = getRaga(project.ragaId);
  const [found, setFound] = useState<{ id: string; track: PitchTrack; notes: FlexNote[]; dur: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ i: number; y0: number; shift0: number; free: boolean } | null>(null);
  const edits: FlexEdit[] = a.flex?.notes ?? [];
  const data = found && found.id === srcId ? found : null;

  const find = async () => {
    setBusy(true);
    try {
      const ctx = await unlockAudio();
      const buf = await loadBuffer(srcId, ctx);
      if (!buf) return;
      const n = buf.length;
      const mono = new Float32Array(n);
      for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels; }
      const tr = await detectPitch(mono, buf.sampleRate, yieldUi);
      setFound({ id: srcId, track: tr, notes: segmentNotes(tr), dur: buf.duration });
    } finally { setBusy(false); }
  };

  const editOf = (x: FlexNote) => edits.find((e) => e.t0 < x.t1 - 1e-6 && e.t1 > x.t0 + 1e-6 && Math.abs(e.t0 - x.t0) < 0.03);
  const setNote = (x: FlexNote, patch: Partial<FlexEdit>, label: string, merge?: string) => {
    const old = editOf(x);
    setFlex(label, (g) => ({ flex: { ...g, notes: setEdit(g.notes ?? [], { t0: x.t0, t1: x.t1, shift: old?.shift ?? 0, ...(old?.flatten ? { flatten: old.flatten } : {}), ...patch }) } }), merge);
  };
  const tonic = project.tonicMidi;
  const pcs = raga.notes;

  if (!data) {
    return (
      <div className="st-tp st-flex">
        <div className="st-tune-head"><b>Notes (Flex-Pitch)</b><span className="muted">for one voice or one melodic instrument: find its notes, then move them, flatten a gamaka, or fix drift to {raga.name}</span></div>
        <div className="st-tune-row">
          <button className="btn small" disabled={busy} onClick={() => void find()}>{busy ? 'Finding notes…' : 'Find notes'}</button>
          {edits.length > 0 && <span className="muted">{edits.length} note edit(s) applied</span>}
          {edits.length > 0 && <button className="st-mini" onClick={() => setFlex('Reset notes', (g) => ({ flex: { ...g, notes: [] } }))}>Reset notes</button>}
        </div>
      </div>
    );
  }

  const W = 640, H = 150;
  const lo = Math.floor(Math.min(...data.notes.map((x) => x.centre + (editOf(x)?.shift ?? 0)), 60) - 2);
  const hi = Math.ceil(Math.max(...data.notes.map((x) => x.centre + (editOf(x)?.shift ?? 0)), lo + 6) + 2);
  const X = (t: number) => (t / Math.max(0.01, data.dur)) * W;
  const Y = (m: number) => H - ((m - lo) / Math.max(1, hi - lo)) * H;
  const curve = flexCurve(data.track, edits);
  const line: string[] = [];
  for (let i = 0; i < data.track.f0.length; i++) {
    const f = data.track.f0[i];
    if (f > 0) line.push(`${line.length && data.track.f0[i - 1] > 0 ? 'L' : 'M'}${X(i * data.track.hop).toFixed(1)},${Y(midiOfHz(f) + curve[i]).toFixed(1)}`);
  }
  const pxPerSemi = H / Math.max(1, hi - lo);
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const x = data.notes[d.i];
    const raw = d.shift0 + (d.y0 - e.clientY) / pxPerSemi;
    // to the nearest raga note (or any semitone with Alt): the centre lands on a whole note
    const target = d.free || e.altKey ? Math.round((x.centre + raw) * 10) / 10 : nearestIn(x.centre + raw, tonic, pcs);
    setNote(x, { shift: target - x.centre }, 'Move note', `flexmove-${region.id}-${d.i}`);
  };
  // every note's centre onto the raga; a flatten already set on a note stays
  const fixAll = () => setFlex('Fix drift', (g) => ({
    flex: { ...g, notes: fixDrift(data.notes, tonic, pcs).reduce((acc, e, i) => { const f = editOf(data.notes[i])?.flatten; return setEdit(acc, f ? { ...e, flatten: f } : e); }, g.notes ?? []) },
  }));
  const s = sel !== null ? data.notes[sel] : null;
  const se = s ? editOf(s) : undefined;

  return (
    <div className="st-tp st-flex">
      <div className="st-tune-head">
        <b>Notes (Flex-Pitch)</b>
        <span className="muted">{data.notes.length} notes · drag a note to move it to a {raga.name} note (Alt = free) · the gamaka keeps its shape</span>
      </div>
      <svg ref={svgRef} className="st-flex-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} onPointerMove={onMove} onPointerUp={() => { drag.current = null; }}>
        {Array.from({ length: hi - lo + 1 }, (_, k) => lo + k).map((m) => (
          <line key={m} x1={0} x2={W} y1={Y(m)} y2={Y(m)} className={pcs.includes((((m - tonic) % 12) + 12) % 12) ? 'in' : ''} />
        ))}
        <path d={line.join(' ')} className="st-flex-line" />
        {data.notes.map((x, i) => {
          const m = x.centre + (editOf(x)?.shift ?? 0);
          const pc = ((Math.round(m) - tonic) % 12 + 12) % 12;
          return (
            <g key={i} className={`st-flex-note ${sel === i ? 'sel' : ''} ${editOf(x) ? 'edited' : ''}`} data-note={i}
              onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); setSel(i); drag.current = { i, y0: e.clientY, shift0: editOf(x)?.shift ?? 0, free: e.altKey }; }}>
              <rect x={X(x.t0)} y={Y(m) - 5} width={Math.max(3, X(x.t1) - X(x.t0))} height={10} rx={3} />
              <text x={X(x.t0) + 2} y={Y(m) - 7}>{labelFor(raga, pc)}{Math.abs(m - Math.round(m)) > 0.1 ? ` ${m > Math.round(m) ? '+' : '−'}${Math.round(Math.abs(m - Math.round(m)) * 100)}c` : ''}</text>
            </g>
          );
        })}
      </svg>
      <div className="st-tune-row">
        <button className="st-mini" title={`Move every note's centre onto the nearest ${raga.name} note; gamakas keep their shape`} onClick={fixAll}>Fix drift to {raga.name}</button>
        {s && <label className="st-inline" title="Pull the selected note's pitch toward its centre: 0 keeps the gamaka, 100% sings it straight">
          Flatten <input type="range" aria-label="Flatten gamaka" min={0} max={1} step={0.05} value={se?.flatten ?? 0} onChange={(e) => setNote(s, { flatten: Number(e.target.value) }, 'Flatten gamaka', `flat-${region.id}-${sel}`)} /> {Math.round((se?.flatten ?? 0) * 100)}%
        </label>}
        {s && <span className="muted">{s.t0.toFixed(2)}-{s.t1.toFixed(2)} s · moved {((se?.shift ?? 0) * 100).toFixed(0)} cents</span>}
        <span className="st-sp" />
        {edits.length > 0 && <button className="st-mini" onClick={() => setFlex('Reset notes', (g) => ({ flex: { ...g, notes: [] } }))}>Reset notes</button>}
        <button className="st-mini" onClick={() => setFound(null)}>Close</button>
      </div>
    </div>
  );
}

/** Nearest note of the raga (pitch classes from the tonic) to a fractional MIDI pitch. */
function nearestIn(m: number, tonic: number, pcs: number[]): number {
  let best = Math.round(m), d = Infinity;
  for (let c = Math.floor(m) - 6; c <= Math.ceil(m) + 6; c++) {
    if (!pcs.includes((((c - tonic) % 12) + 12) % 12)) continue;
    if (Math.abs(c - m) < d) { d = Math.abs(c - m); best = c; }
  }
  return best;
}

const GRIDS: { id: Snap | 'grid'; name: string }[] = [
  { id: 'grid', name: 'the editor grid' }, { id: 'beat', name: 'beats' }, { id: '1/2', name: '1/2 beat' }, { id: '1/4', name: '1/4 beat (chatusra)' },
  { id: '1/3', name: '1/3 beat (tisra)' }, { id: '1/5', name: '1/5 beat (khanda)' }, { id: '1/7', name: '1/7 beat (misra)' },
];

async function monoOf(id: string): Promise<{ x: Float32Array; sr: number; dur: number } | null> {
  const ctx = await unlockAudio();
  const buf = await loadBuffer(id, ctx);
  if (!buf) return null;
  const x = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < buf.length; i++) x[i] += d[i] / buf.numberOfChannels; }
  return { x, sr: buf.sampleRate, dur: buf.duration };
}

/** Transients: find the attacks, quantise the audio to a grid or a nadai with warp markers, or slice it to a sampler. */
export function Transients({ track, region, project }: { track: Track; region: Region; project: Project }) {
  const a = region.audio!;
  const srcId = a.src?.clipId ?? a.clipId;
  const { edit, snap } = useStudio();
  const toast = useStore((s) => s.toast);
  const setFlex = useFlexEdit(track, region);
  const [sens, setSens] = useState(0.5);
  const [found, setFound] = useState<{ id: string; sens: number; on: number[]; dur: number } | null>(null);
  const [grid, setGrid] = useState<Snap | 'grid'>('grid');
  const [strength, setStrength] = useState(1);
  const [busy, setBusy] = useState(false);
  const data = found && found.id === srcId && found.sens === sens ? found : null;

  const find = async () => {
    setBusy(true);
    try {
      const m = await monoOf(srcId);
      if (m) setFound({ id: srcId, sens, on: detectOnsets(m.x, m.sr, sens), dur: m.dur });
    } finally { setBusy(false); }
  };

  const quantise = () => {
    if (!data) return;
    const g: Snap = grid === 'grid' ? (snap === 'off' ? '1/4' : snap) : grid;
    setFlex('Quantise audio', (f, x) => {
      // a clip that does not follow the tempo yet starts to, at the tempo it plays at now
      const base = follows(f) ? f : { ...f, bpm: Math.round(tempoOf(project).bpmAt(region.start) * 100) / 100, warp: [{ s: x.offset, b: 0 }] };
      return { flex: { ...base, warp: quantizeMarkers(base, data.on, (b) => snapBeat(project, region.start + b, g) - region.start, strength) } };
    });
  };

  const slice = async () => {
    setBusy(true);
    try {
      // the clip as it plays now (with its processing), cut at its own transients
      const blob = await getClipBlob(a.clipId);
      const m = await monoOf(a.clipId);
      if (!blob || !m) { toast('The clip is missing, so it cannot be sliced', 'error'); return; }
      const { added, failed } = await importSampleFiles([{ name: `${region.name || track.name} slices.wav`, type: 'audio/wav', bytes: new Uint8Array(await blob.arrayBuffer()) }]);
      const meta = added[0];
      if (!meta) { toast(`Slicing failed: ${failed.join('; ')}`, 'error'); return; }
      const zones = sliceZones(meta.id, region.name || track.name, detectOnsets(m.x, m.sr, sens), m.dur, 36);
      const notes: StudioNote[] = zones.flatMap((z) => {
        const at = (z.start ?? 0) - a.offset;
        if (at < -1e-6) return [];
        const t = beatsFor(project, region.start, at);
        if (t >= region.length) return [];
        return [{ t, d: Math.max(1 / 16, beatsFor(project, region.start + t, (z.end ?? m.dur) - (z.start ?? 0))), p: z.lo, v: 0.8 }];
      });
      const t = newTrack('instrument', `${track.name} slices`, project.tracks.length);
      t.patch = { id: 'sampler.slices', engine: 'sampler', name: `${track.name} slices`, params: {}, zones };
      t.regions = [{ id: `${region.id}-sl`, name: 'slices', start: region.start, length: region.length, notes }];
      edit('Slice to sampler', (p) => {
        const q = updateTrack(p, track.id, (x) => ({ ...x, mix: { ...x.mix, mute: true } }));
        return { ...q, tracks: [...q.tracks, t] };
      });
      toast(`${zones.length} slices on a new sampler track (keys from C2); the audio track is muted`, 'ok');
    } catch (e) {
      toast(`Slicing failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally { setBusy(false); }
  };

  return (
    <div className="st-tp st-trans">
      <div className="st-tune-head"><b>Transients</b><span className="muted">the attacks of drums, strokes and plucks: quantise them to the grid or a nadai, or cut the clip into sampler pads</span></div>
      <div className="st-tune-row">
        <label className="st-inline" title="Higher finds softer attacks">Sensitivity <input type="range" aria-label="Transient sensitivity" min={0} max={1} step={0.05} value={sens} onChange={(e) => setSens(Number(e.target.value))} /></label>
        <button className="btn small" disabled={busy} onClick={() => void find()}>{busy ? 'Working…' : 'Find transients'}</button>
        {data && <span className="muted" data-transients={data.on.length}>{data.on.length} found</span>}
      </div>
      {data && <svg className="st-trans-svg" viewBox={`0 0 600 24`} preserveAspectRatio="none">
        {data.on.map((t, i) => <line key={i} x1={(t / data.dur) * 600} x2={(t / data.dur) * 600} y1={0} y2={24} />)}
      </svg>}
      {data && <div className="st-tune-row">
        <label className="st-inline">Quantise to <select aria-label="Quantise grid" value={grid} onChange={(e) => setGrid(e.target.value as Snap | 'grid')}>{GRIDS.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
        <label className="st-inline" title="How far each attack moves toward the grid">strength <input type="range" min={0} max={1} step={0.05} value={strength} onChange={(e) => setStrength(Number(e.target.value))} /> {Math.round(strength * 100)}%</label>
        <button className="st-mini" onClick={quantise}>Quantise audio</button>
        <button className="st-mini" disabled={busy} title="Cut the clip at its transients into the pads of a new sampler track, with a region that plays them in the original order" onClick={() => void slice()}>Slice to sampler track</button>
        {a.flex?.warp && a.flex.warp.length > 1 && <span className="muted">{a.flex.warp.length} warp markers</span>}
      </div>}
    </div>
  );
}

/**
 * Takes and comping: each recorded pass is a lane; drag across a lane to use that take there (Quick-Swipe style).
 * The comp is baked into one clip from the takes, with short equal-power crossfades at the joins.
 */
export function Takes({ track, region, project }: { track: Track; region: Region; project: Project }) {
  const { edit } = useStudio();
  const toast = useStore((s) => s.toast);
  const takes = region.takes ?? [];
  const secs = secondsBetween(project, region.start, region.start + region.length);
  const segs: CompSeg[] = region.comp ?? [{ take: takes.length - 1, from: 0, to: secs }];
  const [drag, setDrag] = useState<{ take: number; a: number; b: number } | null>(null);
  const [busy, setBusy] = useState(false);
  if (takes.length < 2) return null;

  const apply = async (next: CompSeg[]) => {
    setBusy(true);
    try {
      const ctx = await unlockAudio();
      const bufs = new Map<string, AudioBuffer>();
      for (const t of takes) if (!bufs.has(t.clipId)) { const b = await loadBuffer(t.clipId, ctx); if (!b) throw new Error('A take is missing'); bufs.set(t.clipId, b); }
      const sr = bufs.get(takes[0].clipId)!.sampleRate;
      const lined = takes.map((t) => {
        const b = bufs.get(t.clipId)!;
        const i0 = Math.round(t.offset * b.sampleRate);
        return Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c).subarray(i0));
      });
      const out = compAudio(lined, next, sr, secs);
      const id = uid('clip');
      await putClip(id, encodeWavPcm(out, sr, { bits: 24 }));
      const buf = ctx.createBuffer(out.length, out[0].length, sr);
      out.forEach((d, c) => buf.getChannelData(c).set(d));
      cacheBuffer(id, buf);
      edit('Comp takes', (p) => updateRegion(p, track.id, region.id, (r) => {
        const a = r.audio!;
        // processed clips (tempo, pitch, notes) are made again from the new comp by the baker
        const audio = a.src
          ? { ...a, src: { ...a.src, clipId: id } }
          : { ...a, clipId: id, offset: 0, duration: buf.duration, peaks: peaksOf(buf, 800) };
        return { ...r, comp: next, audio };
      }));
    } catch (e) {
      toast(`Comping failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally { setBusy(false); }
  };

  const W = 600, H = 34;
  const X = (t: number) => (t / Math.max(0.01, secs)) * W;
  const at = (e: React.PointerEvent) => { const r = (e.currentTarget as Element).getBoundingClientRect(); return Math.max(0, Math.min(secs, ((e.clientX - r.left) / r.width) * secs)); };
  return (
    <div className="st-tp st-takes-ed">
      <div className="st-tune-head"><b>Takes</b><span className="muted">{takes.length} takes · drag across a take to use it there · {busy ? 'comping…' : `${segs.length} piece(s)`}</span></div>
      {takes.map((t, k) => {
        const pk = t.peaks ?? [];
        const per = pk.length / Math.max(0.001, t.duration);
        const i0 = Math.floor(t.offset * per), i1 = Math.min(pk.length, Math.ceil((t.offset + secs) * per));
        const win = pk.slice(i0, i1);
        return (
          <div key={k} className="st-take-row">
            <button className="st-mini" title={`Use take ${k + 1} for the whole region`} disabled={busy} onClick={() => void apply(swipe(segs, k, 0, secs))}>{k + 1}</button>
            <svg className="st-take" data-take={k} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none"
              onPointerDown={(e) => { (e.currentTarget as Element).setPointerCapture(e.pointerId); const x = at(e); setDrag({ take: k, a: x, b: x }); }}
              onPointerMove={(e) => { if (drag && drag.take === k) setDrag({ ...drag, b: at(e) }); }}
              onPointerUp={() => { if (drag && drag.take === k && Math.abs(drag.b - drag.a) > 0.01) void apply(swipe(segs, k, drag.a, drag.b)); setDrag(null); }}>
              {segs.filter((s) => s.take === k).map((s, i) => <rect key={i} className="on" x={X(s.from)} width={X(s.to) - X(s.from)} y={0} height={H} />)}
              {drag && drag.take === k && <rect className="drag" x={X(Math.min(drag.a, drag.b))} width={Math.abs(X(drag.b) - X(drag.a))} y={0} height={H} />}
              <polyline points={win.map((v, i) => `${(i / Math.max(1, win.length - 1)) * W},${H / 2 - v * H * 0.45}`).join(' ')} />
              <polyline points={win.map((v, i) => `${(i / Math.max(1, win.length - 1)) * W},${H / 2 + v * H * 0.45}`).join(' ')} />
            </svg>
          </div>
        );
      })}
      <span className="muted" data-playing-take={takeAt(segs, takes.length, 0)} />
    </div>
  );
}

/**
 * Vocal tools (3.0, Phase 10): the full vocal chain (EQ, de-esser, compressor, plate and throw buses) and harmony
 * voices made from this track's recordings, every harmony note a note of the song's raga.
 */
export function VocalTools({ track, project }: { track: Track; project: Project }) {
  const { edit, select } = useStudio();
  const toast = useStore((s) => s.toast);
  const [steps, setSteps] = useState(HARMONY_INTERVALS[0].steps);
  const [busy, setBusy] = useState<string | null>(null);
  const raga = getRaga(project.ragaId);
  const pcs = [...new Set(raga.notes.map((n) => ((n % 12) + 12) % 12))];
  const makeHarmony = async () => {
    const regions = track.regions.filter((r) => r.audio);
    if (!regions.length) return;
    setBusy('Finding the sung notes…');
    try {
      const ctx = await unlockAudio();
      const edits: Record<string, FlexEdit[]> = {};
      for (const [k, r] of regions.entries()) {
        setBusy(`Finding the sung notes (${k + 1} of ${regions.length})…`);
        const buf = await loadBuffer(r.audio!.clipId, ctx);
        if (!buf) continue;
        const n = buf.length;
        const mono = new Float32Array(n);
        for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels; }
        const notes = segmentNotes(await detectPitch(mono, buf.sampleRate, yieldUi));
        if (notes.length) edits[r.id] = harmonyEdits(notes, project.tonicMidi, pcs, steps);
      }
      if (!Object.keys(edits).length) { toast('No sung notes found in this track, so there is nothing to harmonise', 'error'); return; }
      const label = HARMONY_INTERVALS.find((h) => h.steps === steps)?.name.split(' (')[0] ?? 'Harmony';
      let id = '';
      edit(`Harmony: ${label}`, (p) => { const r = harmonyTrack(p, track.id, edits, `${track.name} ${label.toLowerCase()}`); id = r.id; return r.project; });
      if (id) select(id, null);
      toast(`Harmony track added: ${label.toLowerCase()}, in ${raga.name}. It renders in the background.`, 'ok');
    } catch (e) {
      toast(`Harmony failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="st-tune-row st-vocaltools">
      <b>Vocal chain</b>
      <button className="st-mini" title="Adds an 8-band EQ, de-esser and compressor to this track, a plate reverb bus and a throw delay bus with sends, and throws on the last beat of each phrase. Undo removes it all."
        onClick={() => edit('Full vocal chain', (p) => applyVocalChain(p, track.id))}>Full vocal chain</button>
      <b>Harmony</b>
      <select aria-label="Harmony interval" value={steps} onChange={(e) => setSteps(Number(e.target.value))}>
        {HARMONY_INTERVALS.map((h) => <option key={h.steps} value={h.steps}>{h.name}</option>)}
      </select>
      <button className="st-mini" disabled={!!busy} title={`Copies this track and moves each sung note to the ${raga.name} note that many steps away (formants kept)`} onClick={() => void makeHarmony()}>{busy ? 'Working…' : 'Add harmony track'}</button>
      {busy && <span className="muted">{busy}</span>}
    </div>
  );
}
