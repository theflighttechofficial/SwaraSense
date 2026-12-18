// Audio region editing (3.0, Phase 9): time and pitch (tempo follow, pitch shift) and Flex-Pitch notes. Every edit
// changes the region's recipe; the baker (baker.ts) then makes the processed clip from the original recording.
import { useState } from 'react';
import { follows, sourceOfBeat } from '../audio/warp';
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
