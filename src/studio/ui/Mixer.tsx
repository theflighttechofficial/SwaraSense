// Mixer: one channel strip per track (EQ, compressor, drive, sends, pan, fader, meter) plus the master strip.
import { useState, type ReactNode } from 'react';
import { MIX_STYLES, applyMixStyle, roleOf, type Measured, type MixStyle } from '../mixpresets';
import { renderProject } from '../engine';
import { bufferChannels, measureLoudness } from '../exporter';
import { useStore } from '../../state/store';
import type { Project, Track, TrackMix } from '../model';
import { useStudio, updateTrack } from '../store';
import { useLevels, dbOf } from './hooks';
import { Dial } from './Dial';
import { soundName } from '../instruments/pick';
import { useUserLookup } from './sounds';

function Meter({ level }: { level: number }) {
  const db = dbOf(level);
  const h = Math.max(0, Math.min(1, (db + 60) / 66));
  return (
    <div className="st-meter" title={Number.isFinite(db) ? `${db.toFixed(1)} dBFS peak` : 'silent'}>
      <i style={{ height: `${h * 100}%` }} className={db > -0.5 ? 'clip' : db > -6 ? 'hot' : ''} />
    </div>
  );
}

const dbf = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const panf = (v: number) => (Math.abs(v) < 0.02 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`);
const volf = (v: number) => (v <= 0 ? '−∞' : `${(20 * Math.log10(v)).toFixed(1)}`);

function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return <div className="st-sec"><div className="st-sec-t">{title}</div><div className="st-dials">{children}</div></div>;
}

function Strip({ t, level }: { t: Track; level: number }) {
  const { edit, select, selTrack } = useStudio();
  const set = (label: string, fn: (m: TrackMix) => TrackMix, key: string) => edit(label, (p) => updateTrack(p, t.id, (tr) => ({ ...tr, mix: fn(tr.mix) })), `${key}-${t.id}`);
  const m = t.mix;
  const autoV = t.automation.volume.length > 0, autoP = t.automation.pan.length > 0;
  const sound = soundName(t, useUserLookup());
  return (
    <div className={`st-strip ${selTrack === t.id ? 'sel' : ''}`} style={{ ['--c' as string]: t.color }} onPointerDown={() => select(t.id, useStudio.getState().selRegion)}>
      <div className="st-strip-name" title={t.name}>{t.name}</div>
      <div className="st-strip-sound" title={sound}>{sound}</div>
      <div className="st-strip-body">
      <div className="st-strip-ctl">
      <Section title="EQ">
        <Dial label="Low" value={m.eq.low} min={-15} max={15} step={0.5} def={0} bipolar fmt={dbf} onChange={(v) => set('EQ low', (x) => ({ ...x, eq: { ...x.eq, low: v } }), 'eql')} />
        <Dial label="Mid" value={m.eq.mid} min={-15} max={15} step={0.5} def={0} bipolar fmt={dbf} onChange={(v) => set('EQ mid', (x) => ({ ...x, eq: { ...x.eq, mid: v } }), 'eqm')} />
        <Dial label="High" value={m.eq.high} min={-15} max={15} step={0.5} def={0} bipolar fmt={dbf} onChange={(v) => set('EQ high', (x) => ({ ...x, eq: { ...x.eq, high: v } }), 'eqh')} />
      </Section>
      <Section title={<label className="st-check"><input type="checkbox" checked={m.comp.on} onChange={(e) => set('Compressor', (x) => ({ ...x, comp: { ...x.comp, on: e.target.checked } }), 'compon')} /> Comp</label>}>
        <Dial label="Thresh" value={m.comp.threshold} min={-50} max={0} step={1} def={-18} disabled={!m.comp.on} fmt={(v) => `${v}`} onChange={(v) => set('Comp threshold', (x) => ({ ...x, comp: { ...x.comp, threshold: v } }), 'ct')} />
        <Dial label="Ratio" value={m.comp.ratio} min={1} max={20} step={0.5} def={3} disabled={!m.comp.on} fmt={(v) => `${v}:1`} onChange={(v) => set('Comp ratio', (x) => ({ ...x, comp: { ...x.comp, ratio: v } }), 'cr')} />
        <Dial label="Drive" value={m.drive} min={0} max={1} def={0} fmt={pct} onChange={(v) => set('Drive', (x) => ({ ...x, drive: v }), 'drv')} />
      </Section>
      <Section title="Sends · pan">
        <Dial label="Reverb" value={m.reverb} min={0} max={1} def={0.2} fmt={pct} onChange={(v) => set('Reverb send', (x) => ({ ...x, reverb: v }), 'rev')} />
        <Dial label="Delay" value={m.delay} min={0} max={1} def={0} fmt={pct} onChange={(v) => set('Delay send', (x) => ({ ...x, delay: v }), 'dly')} />
        <Dial label={autoP ? 'Pan·A' : 'Pan'} value={m.pan} min={-1} max={1} def={0} bipolar disabled={autoP} fmt={panf} onChange={(v) => set('Pan', (x) => ({ ...x, pan: v }), 'pan')} />
      </Section>
      </div>
      <div className="st-strip-out">
      <div className="st-fader-row">
        <input className="st-fader" type="range" min={0} max={1.5} step={0.005} value={m.volume} aria-label={`${t.name} volume`} disabled={autoV}
          title={autoV ? 'Volume is automated (clear the automation lane to use the fader)' : 'Volume (double-click = 0 dB-ish default)'}
          onChange={(e) => set('Volume', (x) => ({ ...x, volume: Number(e.target.value) }), 'vol')} onDoubleClick={() => set('Volume', (x) => ({ ...x, volume: 0.8 }), 'vol')} />
        <Meter level={level} />
      </div>
      <div className="st-strip-db">{autoV ? 'auto' : `${volf(m.volume)} dB`}</div>
      <div className="st-strip-ms">
        <button className={`st-ms ${m.mute ? 'on m' : ''}`} aria-pressed={m.mute} title="Mute" onClick={() => set('Mute', (x) => ({ ...x, mute: !x.mute }), 'mute')}>M</button>
        <button className={`st-ms ${m.solo ? 'on s' : ''}`} aria-pressed={m.solo} title="Solo" onClick={() => set('Solo', (x) => ({ ...x, solo: !x.solo }), 'solo')}>S</button>
      </div>
      </div>
      </div>
    </div>
  );
}

export function MasterStrip({ project, level }: { project: Project; level: number }) {
  const { edit } = useStudio();
  const M = project.master;
  const set = (label: string, fn: (p: Project) => Project, key: string) => edit(label, fn, `m-${key}`);
  const mm = (fn: (m: Project['master']) => Project['master']) => (p: Project) => ({ ...p, master: fn(p.master) });
  return (
    <div className="st-strip master">
      <div className="st-strip-name">Master</div>
      <div className="st-strip-body">
      <div className="st-strip-ctl">
      <Section title="EQ">
        <Dial label="Low" value={M.eq.low} min={-12} max={12} step={0.5} def={0} bipolar fmt={dbf} onChange={(v) => set('Master EQ', mm((m) => ({ ...m, eq: { ...m.eq, low: v } })), 'eql')} />
        <Dial label="Mid" value={M.eq.mid} min={-12} max={12} step={0.5} def={0} bipolar fmt={dbf} onChange={(v) => set('Master EQ', mm((m) => ({ ...m, eq: { ...m.eq, mid: v } })), 'eqm')} />
        <Dial label="High" value={M.eq.high} min={-12} max={12} step={0.5} def={0} bipolar fmt={dbf} onChange={(v) => set('Master EQ', mm((m) => ({ ...m, eq: { ...m.eq, high: v } })), 'eqh')} />
      </Section>
      <Section title={<span className="st-sec-2">
        <label className="st-check" title="Glue compressor"><input type="checkbox" checked={M.comp.on} onChange={(e) => set('Master comp', mm((m) => ({ ...m, comp: { ...m.comp, on: e.target.checked } })), 'con')} /> Comp</label>
        <label className="st-check" title="Peak limiter"><input type="checkbox" checked={M.limiter.on} onChange={(e) => set('Limiter', mm((m) => ({ ...m, limiter: { ...m.limiter, on: e.target.checked } })), 'lon')} /> Limit</label>
      </span>}>
        <Dial label="Thresh" value={M.comp.threshold} min={-40} max={0} step={1} def={-14} disabled={!M.comp.on} fmt={(v) => `${v}`} onChange={(v) => set('Master comp', mm((m) => ({ ...m, comp: { ...m.comp, threshold: v } })), 'ct')} />
        <Dial label="Ratio" value={M.comp.ratio} min={1} max={10} step={0.5} def={2.5} disabled={!M.comp.on} fmt={(v) => `${v}:1`} onChange={(v) => set('Master comp', mm((m) => ({ ...m, comp: { ...m.comp, ratio: v } })), 'cr')} />
        <Dial label="Ceiling" value={M.limiter.ceiling} min={-12} max={0} step={0.1} def={-1} disabled={!M.limiter.on} fmt={(v) => v.toFixed(1)} onChange={(v) => set('Limiter ceiling', mm((m) => ({ ...m, limiter: { ...m.limiter, ceiling: v } })), 'lc')} />
      </Section>
      <Section title="Space">
        <Dial label="Room" value={project.reverbSize} min={0.6} max={6} step={0.1} def={2} fmt={(v) => `${v.toFixed(1)}s`} onChange={(v) => set('Reverb size', (p) => ({ ...p, reverbSize: v }), 'rs')} />
        <Dial label="Echo" value={project.delay.beats} min={0.25} max={2} step={0.25} def={0.75} fmt={(v) => `${v}b`} onChange={(v) => set('Delay time', (p) => ({ ...p, delay: { ...p.delay, beats: v } }), 'dt')} />
        <Dial label="Repeat" value={project.delay.feedback} min={0} max={0.85} def={0.3} fmt={pct} onChange={(v) => set('Delay feedback', (p) => ({ ...p, delay: { ...p.delay, feedback: v } }), 'df')} />
      </Section>
      </div>
      <div className="st-strip-out">
      <div className="st-fader-row">
        <input className="st-fader" type="range" min={0} max={1.5} step={0.005} value={M.volume} aria-label="Master volume" onChange={(e) => set('Master volume', mm((m) => ({ ...m, volume: Number(e.target.value) })), 'vol')} />
        <Meter level={level} />
      </div>
      <div className="st-strip-db">{volf(M.volume)} dB</div>
      </div>
      </div>
    </div>
  );
}

/** One-click mixes: measure each track's loudness from an offline stem render, then set the mixer by role. */
function QuickMix({ project }: { project: Project }) {
  const { edit } = useStudio();
  const toast = useStore((s) => s.toast);
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (style: MixStyle) => {
    if (!project.tracks.length) return;
    const measured: Measured = {};
    try {
      // measure with every track unmuted and at its own fader, so a muted track still gets a sensible level
      const probe: Project = { ...project, tracks: project.tracks.map((t) => ({ ...t, mix: { ...t.mix, mute: false, solo: false } })) };
      for (let i = 0; i < probe.tracks.length; i++) {
        const t = probe.tracks[i];
        setBusy(`Measuring ${t.name} (${i + 1} of ${probe.tracks.length})`);
        const buf = await renderProject(probe, { onlyTrack: t.id, sampleRate: 22050, tail: 1 });
        measured[t.id] = measureLoudness(bufferChannels(buf), buf.sampleRate).lufs;
      }
      edit(`Quick mix: ${style.name}`, (p) => applyMixStyle(p, style, measured));
      const silent = project.tracks.filter((t) => measured[t.id] <= -60).map((t) => t.name);
      toast(`${style.name} mix applied by role${silent.length ? `. Silent, left as is: ${silent.join(', ')}` : ''}. Undo returns the previous mix.`, 'ok');
    } catch (e) {
      toast(`Could not measure the tracks: ${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="st-quickmix">
      <b>Quick mix</b>
      {MIX_STYLES.map((m) => <button key={m.id} className="st-mini" disabled={!!busy || !project.tracks.length} title={m.hint} onClick={() => void run(m)}>{m.name}</button>)}
      <span className="muted">{busy ?? `Measures each track's loudness, then sets faders, pan, EQ, compressor and sends by role (${[...new Set(project.tracks.map(roleOf))].join(', ') || 'no tracks'}). Rule-based starting point; adjust anything after.`}</span>
    </div>
  );
}

export function Mixer() {
  const project = useStudio((s) => s.project);
  const lv = useLevels();
  return (
    <div className="st-mixer-wrap">
    <QuickMix project={project} />
    <div className="st-mixer">
      <div className="st-strips">
        {project.tracks.map((t) => <Strip key={t.id} t={t} level={lv[t.id] ?? 0} />)}
        {!project.tracks.length && <div className="st-empty-ed">No tracks yet.</div>}
      </div>
      <MasterStrip project={project} level={lv.master ?? 0} />
    </div>
    </div>
  );
}
