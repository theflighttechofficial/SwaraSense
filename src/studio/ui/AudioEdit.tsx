// Audio region editing (3.0, Phase 9): time and pitch (tempo follow, pitch shift) and Flex-Pitch notes. Every edit
// changes the region's recipe; the baker (baker.ts) then makes the processed clip from the original recording.
import { useRef, useState } from 'react';
import { follows, sourceOfBeat } from '../audio/warp';
import { fixDrift, flexCurve, segmentNotes, setEdit, type FlexEdit, type FlexNote } from '../audio/flex';
import { detectPitch, type PitchTrack } from '../tune';
import { loadBuffer } from '../clips';
import { unlockAudio } from '../../engine/context';
import { getRaga, labelFor } from '../../theory/ragas';
import type { Project, Region, Track } from '../model';
import { tempoOf } from '../tempo';
import { useBaking } from './baker';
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
