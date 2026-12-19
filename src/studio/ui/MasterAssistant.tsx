// 3.0 (Phase 11): the mastering assistant panel. It renders the mix (without the assistant), analyses it in a worker
// and proposes settings: corrective EQ toward the style's target curve, glue, width and warmth for the chosen character,
// and the gain that meets the loudness target under a -1 dBTP ceiling. Playback then runs through the same chain
// (an AudioWorklet), with a loudness-matched A/B and a mono check.
import { useState, useSyncExternalStore } from 'react';
import { Sparkles, Headphones } from 'lucide-react';
import { useStore } from '../../state/store';
import { renderMix, studioEngine } from '../engine';
import { bufferChannels } from '../exporter';
import { BAND_HZ, CHARACTERS, defaultAssistant, parseAssistant, type AssistantSettings, type Character } from '../master/dsp';
import { suggestInWorker } from '../master/exportClient';
import { useStudio } from '../store';
import { bakeAll } from './baker';

const MASTER_TARGETS: { v: number; l: string }[] = [
  { v: -14, l: 'Streaming (−14 LUFS)' }, { v: -16, l: 'Podcast / Apple (−16 LUFS)' },
  { v: -11, l: 'Film song, loud (−11 LUFS)' }, { v: -9, l: 'Dance / mass, very loud (−9 LUFS)' }, { v: -23, l: 'Broadcast (−23 LUFS)' },
];

const fmt = (x: number | undefined, d = 1) => (x === undefined || !Number.isFinite(x) || x <= -100 ? '−∞' : x.toFixed(d));
const sign = (x: number) => `${x > 0 ? '+' : ''}${x.toFixed(1)}`;
const hz = (f: number) => (f >= 1000 ? `${f / 1000}k` : `${f}`);

function useMonitor() {
  return useSyncExternalStore((cb) => { const off = studioEngine.onChange(cb); return () => { off(); }; }, () => studioEngine.masterMonitor);
}

export function MasterAssistant() {
  const project = useStudio((s) => s.project);
  const { edit } = useStudio();
  const toast = useStore((s) => s.toast);
  const stored = parseAssistant(project.master.assistant);
  const a: AssistantSettings = stored ?? defaultAssistant();
  const [character, setCharacter] = useState<Character>(a.character);
  const [target, setTarget] = useState(a.target);
  const [busy, setBusy] = useState<string | null>(null);
  const mon = useMonitor();
  const hasNotes = project.tracks.some((t) => t.regions.length);

  const put = (label: string, fn: (s: AssistantSettings) => AssistantSettings, merge?: string) =>
    edit(label, (p) => ({ ...p, master: { ...p.master, assistant: fn(parseAssistant(p.master.assistant) ?? defaultAssistant()) } }), merge);

  const analyse = async () => {
    setBusy('Rendering the mix');
    try {
      await bakeAll();
      const p = useStudio.getState().project;
      const buf = await renderMix(p, { assistant: false, onProgress: (f) => setBusy(`Rendering the mix… ${Math.round(f * 100)}%`) });
      setBusy('Listening and choosing settings');
      const settings = await suggestInWorker({
        channels: bufferChannels(buf).map((c) => c.slice()), sampleRate: buf.sampleRate, character, target, ceiling: -1, profile: p.compose?.profile ?? p.source?.style ?? '',
      });
      edit(`Mastering assistant: ${CHARACTERS.find((c) => c.id === character)?.name}`, (q) => ({ ...q, master: { ...q.master, assistant: settings } }));
      toast(`Mastered to ${fmt(settings.analysis?.outLufs)} LUFS, true peak ${fmt(settings.analysis?.outTruePeak)} dBTP.`, 'ok');
    } catch (e) { toast(`Mastering failed: ${(e as Error).message}`, 'error'); }
    setBusy(null);
  };

  const an = a.analysis;
  return (
    <section className="st-card st-assistant" aria-label="Mastering assistant">
      <h3><Sparkles size={16} /> Mastering assistant</h3>
      <div className="st-form">
        <label>Character
          <select aria-label="Mastering character" value={character} onChange={(e) => setCharacter(e.target.value as Character)}>
            {CHARACTERS.map((c) => <option key={c.id} value={c.id} title={c.hint}>{c.name}</option>)}
          </select>
        </label>
        <label>Loudness
          <select aria-label="Mastering loudness" value={target} onChange={(e) => setTarget(Number(e.target.value))}>
            {MASTER_TARGETS.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
          </select>
        </label>
      </div>
      <p className="muted">{CHARACTERS.find((c) => c.id === character)?.hint}. The assistant listens to the whole mix (loudness, true peak, tone against the style's target, stereo width), then sets a gentle EQ (at most ±6 dB at three points), glue compression, width and a true-peak limiter at −1 dBTP.</p>
      <div className="st-row-btns">
        <button className="btn primary small" disabled={!!busy || !hasNotes} onClick={() => void analyse()}><Sparkles size={15} /> {stored ? 'Analyse again' : 'Analyse and master'}</button>
        {stored && (
          <label className="st-inline"><input type="checkbox" aria-label="Mastering on" checked={a.on} onChange={(e) => put(e.target.checked ? 'Mastering on' : 'Mastering off', (s) => ({ ...s, on: e.target.checked }))} /> On</label>
        )}
        {stored && a.on && (
          <>
            <span className="st-ab" role="group" aria-label="Compare">
              <button className={`st-chipbtn ${mon.bypass ? 'on' : ''}`} aria-pressed={mon.bypass} title="Hear the mix without mastering, turned to the same loudness, so the comparison is fair" onClick={() => studioEngine.setMasterMonitor({ bypass: true })}>A: original</button>
              <button className={`st-chipbtn ${!mon.bypass ? 'on' : ''}`} aria-pressed={!mon.bypass} onClick={() => studioEngine.setMasterMonitor({ bypass: false })}>B: mastered</button>
            </span>
            <button className={`st-chipbtn ${mon.mono ? 'on' : ''}`} aria-pressed={mon.mono} title="Hear the master in mono: anything that disappears is out of phase between left and right" onClick={() => studioEngine.setMasterMonitor({ mono: !mon.mono })}><Headphones size={13} /> Mono check</button>
          </>
        )}
      </div>
      {busy && <p className="st-progress-text" role="status">{busy}…</p>}
      {stored && an && (
        <>
          <table className="st-fit st-report" aria-label="Mastering analysis">
            <thead><tr><th /><th>Loudness</th><th>True peak</th><th>Loudest 3 s</th><th>Stereo</th></tr></thead>
            <tbody>
              <tr><td>Mix</td><td>{fmt(an.lufs)} LUFS</td><td>{fmt(an.truePeak)} dBTP</td><td>{fmt(an.shortMax)} LUFS</td><td title="Correlation: 1 = mono, 0 = very wide, below 0 = out of phase">corr. {an.correlation.toFixed(2)}, side {fmt(an.widthDb)} dB</td></tr>
              <tr><td>Mastered</td><td><b>{fmt(an.outLufs)} LUFS</b></td><td><b>{fmt(an.outTruePeak)} dBTP</b></td><td /><td>width ×{a.width.toFixed(2)}</td></tr>
            </tbody>
          </table>
          <div className="st-tone" aria-label="Tone against the target">
            {an.deviation.map((d, i) => (
              <span key={BAND_HZ[i]} title={`${hz(BAND_HZ[i])} Hz: ${sign(d)} dB against the target`}>
                <i style={{ height: `${Math.min(24, Math.abs(d) * 3)}px`, transform: d < 0 ? 'translateY(100%)' : undefined }} className={d > 0 ? 'up' : 'down'} />
                <small>{hz(BAND_HZ[i])}</small>
              </span>
            ))}
          </div>
          <div className="st-form st-assist-ctl">
            {(['low', 'mid', 'high'] as const).map((k) => (
              <label key={k}>{k === 'low' ? 'Low (110 Hz)' : k === 'mid' ? `Mid (${hz(a.eq.midHz)} Hz)` : 'High (8 kHz)'}
                <input type="range" aria-label={`Mastering EQ ${k}`} min={-6} max={6} step={0.5} value={a.eq[k]} onChange={(e) => put('Mastering EQ', (s) => ({ ...s, eq: { ...s.eq, [k]: Number(e.target.value) } }), `meq-${k}`)} />
                <output>{sign(a.eq[k])} dB</output>
              </label>
            ))}
            <label>Width
              <input type="range" aria-label="Mastering width" min={0.5} max={1.5} step={0.05} value={a.width} onChange={(e) => put('Mastering width', (s) => ({ ...s, width: Number(e.target.value) }), 'mwidth')} />
              <output>×{a.width.toFixed(2)}</output>
            </label>
            <label>Warmth
              <input type="range" aria-label="Mastering warmth" min={0} max={0.6} step={0.05} value={a.warmth} onChange={(e) => put('Mastering warmth', (s) => ({ ...s, warmth: Number(e.target.value) }), 'mwarm')} />
              <output>{Math.round(a.warmth * 100)}%</output>
            </label>
          </div>
          <p className="muted">Glue: {a.glue.map((g, i) => (g.ratio > 1 ? `${['low', 'mid', 'high'][i]} ${g.ratio.toFixed(1)}:1` : null)).filter(Boolean).join(', ') || 'off'}. Gain into the limiter {sign(a.gainDb)} dB. On export the loudness is fitted again, so the file meets the target even after mix changes.</p>
        </>
      )}
    </section>
  );
}
