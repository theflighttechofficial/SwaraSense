// Instrument editor: every parameter the selected track's sound engine reads (from the parameter registry, so no
// control is a no-op), grouped as the engine groups them, plus per-pad controls for drum kits, the sampler's zones,
// a modulation-matrix table for synthesisers and the effects pedalboard. The layout is named after the instrument
// family (guitar, bass, keyboard, synthesiser, orchestral and Indian, drum kit, sampler).
// Edits change the track (with undo). The sound can be reverted to its preset, saved as a new user preset, written
// back to the user preset it came from, or exported as a preset file.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, RotateCcw, Save, Download, Plus, Library, AudioWaveform } from 'lucide-react';
import { useStore } from '../../state/store';
import { saveBlob } from '../../platform/platform';
import { ENGINE_PARAMS, type ParamSpec } from '../instruments/params';
import { DRUM_TONE_MODELS } from '../instruments/dsp';
import { getKit } from '../instruments/kits';
import { getPreset } from '../instruments/presets';
import { isLegacyEngine } from '../instruments/host';
import { rangeOf, sourceOf, soundEdited } from '../instruments/pick';
import { categoryFor } from '../library/presetIO';
import { exportPresets, savePreset, updatePreset, useLibrary } from '../library/library';
import { GENRES, MOODS, metaOf } from '../library/meta';
import { studioEngine } from '../engine';
import type { ParamValue, Patch, Project, Track } from '../model';
import { useStudio, updateTrack } from '../store';
import { Dial } from './Dial';
import { optLabel, ParamControl } from './ParamControl';
import { Pedalboard, type ParamChange } from './Pedalboard';
import { SamplerEditor } from './SamplerEditor';
import { ENGINE_INFO, phraseFor, useUserLookup } from './sounds';

const GROUP_TITLES: Record<string, string> = { osc1: 'Oscillator 1', osc2: 'Oscillator 2', env1: 'Amp envelope', env2: 'Filter / mod envelope', lfo1: 'LFO 1', lfo2: 'LFO 2' };

/** Which studio layout a sound belongs to. */
export function studioOf(patch: Patch): { name: string; fx: string } {
  const body = typeof patch.params.body === 'string' ? patch.params.body : 'steel';
  switch (patch.engine) {
    case 'piano': case 'epiano': case 'organ': case 'mallet': return { name: 'Keyboard studio', fx: 'Effects' };
    case 'synth': return { name: 'Synthesizer studio', fx: 'Effects' };
    case 'pluck':
      if (['bass', 'upright', 'fretless'].includes(body)) return { name: 'Bass studio', fx: 'Amp & pedalboard' };
      if (['steel', 'nylon', 'electric', 'jazz', 'banjo'].includes(body)) return { name: 'Guitar studio', fx: 'Amp & pedalboard' };
      if (['harpsichord', 'clav'].includes(body)) return { name: 'Keyboard studio', fx: 'Effects' };
      return { name: 'Indian & world strings', fx: 'Effects' };
    case 'bowed': case 'wind': return { name: 'Orchestral & Indian', fx: 'Effects' };
    case 'drumkit': return { name: 'Drum kit', fx: 'Effects' };
    case 'sampler': return { name: 'Sampler', fx: 'Effects' };
    default: return { name: 'Instrument', fx: 'Effects' };
  }
}

export function InstrumentEditor() {
  const project = useStudio((s) => s.project);
  const selTrack = useStudio((s) => s.selTrack);
  const t = project.tracks.find((x) => x.id === selTrack);
  if (!t) return <div className="st-empty-ed">Select a track to edit its sound.</div>;
  if (t.kind === 'audio') return <div className="st-empty-ed">“{t.name}” is an audio track: it plays recordings. Shape its sound in the Mixer.</div>;
  if (!t.patch || isLegacyEngine(t.patch.engine)) return <ClassicNotice t={t} />;
  return <SoundEditor key={t.id} t={t} project={project} />;
}

function ClassicNotice({ t }: { t: Track }) {
  const { edit, setView } = useStudio();
  const newSampler = () => edit('New sampler instrument', (p) => updateTrack(p, t.id, (tr) => ({
    ...tr, patch: { id: 'sampler.new', engine: 'sampler', name: tr.kind === 'drums' ? 'My sampled kit' : 'My sampler', params: {}, zones: [] },
  })));
  return (
    <div className="st-empty-ed">
      <p>“{t.name}” plays a classic 1.4 {t.kind === 'drums' ? 'percussion set' : 'voice'}, which has no adjustable parameters.</p>
      <div className="st-row-btns st-center">
        <button className="st-mini" onClick={() => setView({ panel: 'sounds' })}><Library size={13} /> Choose a 2.0 sound</button>
        <button className="st-mini" onClick={newSampler} title="Start a sampler instrument from your own audio files"><AudioWaveform size={13} /> New sampler {t.kind === 'drums' ? 'kit' : 'instrument'}</button>
      </div>
    </div>
  );
}

function SoundEditor({ t, project }: { t: Track; project: Project }) {
  const { edit, setView } = useStudio();
  const toast = useStore((s) => s.toast);
  const lookup = useUserLookup();
  const presets = useLibrary((s) => s.presets);
  const packs = useLibrary((s) => s.packs);
  const patch = t.patch!;
  const factory = getPreset(patch.id);
  const user = factory ? undefined : presets.find((p) => p.id === patch.id);
  const src = sourceOf(t, lookup);
  const edited = soundEdited(t, lookup);
  const [autoPlay, setAutoPlay] = useState(() => localStorage.getItem('swarasense-ie-autoplay') !== '0');
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const audition = (tr: Track) => void studioEngine.audition(tr, phraseFor(tr, project.tonicMidi, rangeOf(tr, lookup)), project);
  const setPatch = (label: string, fn: (p: Patch) => Patch, merge?: string) => {
    const next: Track = { ...t, patch: fn(patch) };
    edit(label, (p) => updateTrack(p, t.id, (tr) => (tr.patch ? { ...tr, patch: fn(tr.patch) } : tr)), merge);
    if (autoPlay && patch.engine !== 'sampler') {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => audition(next), 450);
    }
  };
  const setParam = (key: string, v: ParamValue | undefined, label?: string) => setPatch(`${label ?? 'Edit'}: ${patch.name}`, (p) => {
    const params = { ...p.params };
    if (v === undefined) delete params[key]; else params[key] = v;
    // pad settings belong to one kit
    if (key === 'kit') for (const k of Object.keys(params)) if (k.startsWith('pad.')) delete params[k];
    return { ...p, params };
  }, `param-${t.id}-${key}`);
  const resetParam = (key: string) => setParam(key, src?.params[key], 'Reset');
  const setParams = (label: string, change: ParamChange, merge?: string) => setPatch(`${label}: ${patch.name}`, (p) => {
    const params = { ...p.params };
    for (const [k, v] of Object.entries(change)) { if (v === undefined) delete params[k]; else params[k] = v; }
    return { ...p, params };
  }, merge ? `param-${t.id}-${merge}` : undefined);
  const studio = studioOf(patch);

  const specs = ENGINE_PARAMS[patch.engine] ?? [];
  const groups = useMemo(() => {
    const m = new Map<string, ParamSpec[]>();
    for (const s of specs) {
      if (s.group.startsWith('fx:')) continue; // effects have their own pedalboard
      const g = s.group.startsWith('Matrix ') ? 'Matrix' : s.group;
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push(s);
    }
    return [...m];
  }, [specs]);

  const revert = () => {
    if (!src) return;
    setPatch(`Revert ${patch.name}`, (p) => ({ ...p, params: { ...src.params }, ...(src.zones ? { zones: src.zones.map((z) => ({ ...z })) } : {}) }));
  };
  const writeBack = async () => {
    if (!user) return;
    await updatePreset(user.id, { params: { ...patch.params }, ...(patch.zones ? { zones: patch.zones.map((z) => ({ ...z })) } : {}) });
    toast(`Saved to “${user.name}”`, 'ok');
  };
  const exportOne = async () => {
    if (!user) return;
    toast(await saveBlob(exportPresets([user.id]), `${user.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'preset'}.swarapreset.json`), 'ok');
  };
  const origin = factory ? `Factory preset · ${factory.category}`
    : user ? (user.pack ? `From pack “${packs.find((k) => k.id === user.pack)?.name ?? user.pack}”` : `My preset${user.folder ? ` · ${user.folder}` : ''}`)
    : patch.engine === 'sampler' ? 'New sampler instrument (not saved as a preset yet)' : 'Custom sound (its preset is not in this library)';

  return (
    <div className="st-ie">
      <div className="st-ie-head">
        <div className="st-ie-title">
          <div className="st-ie-name"><b>{patch.name}</b>{edited && <span className="st-badge" title="Changed from the saved preset">edited</span>}<span className="st-ie-studio">{studio.name}</span></div>
          <span className="muted">{origin}</span>
          <span className="muted st-ie-engine">{ENGINE_INFO[patch.engine] ?? patch.engine}</span>
        </div>
        <div className="st-row-btns">
          <button className="st-mini" onClick={() => audition(t)} title="Play a short phrase with this sound"><Play size={13} /> Play</button>
          {patch.engine !== 'sampler' && (
            <label className="st-inline st-check" title="Play a short phrase after each change">
              <input type="checkbox" checked={autoPlay} onChange={(e) => { setAutoPlay(e.target.checked); try { localStorage.setItem('swarasense-ie-autoplay', e.target.checked ? '1' : '0'); } catch { /* private mode */ } }} /> Play after changes
            </label>
          )}
          <button className="st-mini" disabled={!edited} onClick={revert} title={src ? `Back to the saved “${src.name}”` : 'No saved preset to go back to'}><RotateCcw size={13} /> Revert</button>
          {user && !user.pack && <button className="st-mini" disabled={!edited} onClick={() => void writeBack()} title="Write these settings into your preset"><Save size={13} /> Update “{user.name}”</button>}
          <button className={`st-mini ${saving ? 'on' : ''}`} onClick={() => setSaving(!saving)} disabled={patch.engine === 'sampler' && !patch.zones?.length} title="Keep this sound in your library"><Plus size={13} /> Save as new preset…</button>
          {user && <button className="st-mini" onClick={() => void exportOne()} title={edited ? 'Exports the saved preset; update it first to include your changes' : 'Save this preset to a file to share or back up'}><Download size={13} /> Export</button>}
          <button className="st-mini" onClick={() => setView({ panel: 'sounds' })}><Library size={13} /> Browse sounds</button>
        </div>
      </div>
      {saving && <SaveForm t={t} onDone={() => setSaving(false)} />}
      {patch.engine === 'sampler' && <SamplerEditor t={t} project={project} setPatch={setPatch} />}
      <div className="st-ie-groups">
        {groups.map(([g, list]) => (g === 'Matrix'
          ? <ModMatrix key={g} specs={list} params={patch.params} setParam={setParam} resetParam={resetParam} />
          : g === 'Step mod'
          ? <StepMod key={g} specs={list} params={patch.params} setParam={setParam} resetParam={resetParam} />
          : (
            <section key={g} className="st-ie-card">
              <h4>{GROUP_TITLES[g] ?? g}</h4>
              <div className="st-ie-ctls">
                {list.map((s) => <ParamControl key={s.key} spec={s} value={patch.params[s.key]} onSet={(v) => setParam(s.key, v)} onReset={() => resetParam(s.key)} />)}
              </div>
            </section>
          )))}
        {patch.engine === 'drumkit' && <PadTable t={t} project={project} setParam={setParam} />}
        <Pedalboard patch={patch} title={studio.fx} onChange={setParams} onReset={resetParam} />
      </div>
    </div>
  );
}

/** The synthesiser's four modulation slots as one table: source, destination and amount per row. */
function ModMatrix({ specs, params, setParam, resetParam }: { specs: ParamSpec[]; params: Patch['params']; setParam: (k: string, v: ParamValue | undefined) => void; resetParam: (k: string) => void }) {
  const rows = [...new Set(specs.map((s) => s.group))];
  return (
    <section className="st-ie-card">
      <h4>Modulation matrix</h4>
      <table className="st-ie-matrix">
        <thead><tr><th>#</th><th>Source</th><th>Destination</th><th>Amount</th></tr></thead>
        <tbody>
          {rows.map((g) => {
            const [src, dst, amt] = ['src', 'dst', 'amt'].map((k) => specs.find((s) => s.group === g && s.key.endsWith(`.${k}`))!);
            return (
              <tr key={g}>
                <td className="muted">{g.slice(7)}</td>
                {[src, dst].map((s) => (
                  <td key={s.key}>
                    <select aria-label={`${g} ${s.label}`} value={String(params[s.key] ?? s.def)} onChange={(e) => setParam(s.key, e.target.value || undefined)}>
                      {s.options!.map((o) => <option key={String(o)} value={String(o)}>{optLabel(s.key, o)}</option>)}
                    </select>
                  </td>
                ))}
                <td><ParamControl spec={{ ...amt, label: 'Amount' }} value={params[amt.key]} size={28} onSet={(v) => setParam(amt.key, v)} onReset={() => resetParam(amt.key)} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** The step sequencer's settings and its eight steps as vertical sliders (a modulation source for the matrix). */
function StepMod({ specs, params, setParam, resetParam }: { specs: ParamSpec[]; params: Patch['params']; setParam: (k: string, v: ParamValue | undefined) => void; resetParam: (k: string) => void }) {
  const isStep = (k: string) => /^seq\.\d+$/.test(k);
  const used = typeof params['seq.steps'] === 'number' ? params['seq.steps'] : 8;
  const routed = [1, 2, 3, 4].some((i) => params[`m${i}.src`] === 'seq' && params[`m${i}.dst`] && params[`m${i}.amt`]);
  return (
    <section className="st-ie-card">
      <h4>Step modulation</h4>
      {!routed && <p className="muted st-ie-note">Not heard yet: choose “step sequencer” as a source in the modulation matrix.</p>}
      <div className="st-ie-ctls">
        {specs.filter((s) => !isStep(s.key)).map((s) => <ParamControl key={s.key} spec={s} value={params[s.key]} onSet={(v) => setParam(s.key, v)} onReset={() => resetParam(s.key)} />)}
      </div>
      <div className="st-ie-steps">
        {specs.filter((s) => isStep(s.key)).map((s, i) => {
          const v = typeof params[s.key] === 'number' ? (params[s.key] as number) : 0;
          return (
            <label key={s.key} className={`st-ie-step ${i >= used ? 'off' : ''}`} title={`${s.label}: ${v.toFixed(2)} (double-click to reset)`}>
              <input type="range" min={-1} max={1} step={0.01} value={v} aria-label={s.label} onChange={(e) => setParam(s.key, Number(e.target.value))} onDoubleClick={() => resetParam(s.key)} />
              <span>{i + 1}</span>
            </label>
          );
        })}
      </div>
    </section>
  );
}

function PadTable({ t, project, setParam }: { t: Track; project: Project; setParam: (key: string, v: ParamValue | undefined) => void }) {
  const P = t.patch!.params;
  const kit = getKit(typeof P.kit === 'string' ? P.kit : undefined);
  const val = (pad: string, k: string, d: number) => { const v = P[`pad.${pad}.${k}`]; return typeof v === 'number' ? v : d; };
  const sign = (v: number) => `${v > 0 ? '+' : ''}${v}`;
  return (
    <section className="st-ie-card st-ie-wide">
      <h4>Pads · {kit.name} <span className="muted">· double-click a control to reset it</span></h4>
      <div className="st-ie-pads">
        {kit.pads.map((pad) => {
          const key = (k: string) => `pad.${pad.id}.${k}`;
          const hasTone = pad.layers.some((l) => DRUM_TONE_MODELS.has(l.model));
          return (
            <div key={pad.id} className="st-ie-pad">
              <button className="st-mini" onClick={() => void studioEngine.preview(t, pad.id, project)} title={`Play ${pad.name}`}><Play size={11} /> {pad.name}</button>
              <div className="st-dials">
                <Dial label="Tune" value={val(pad.id, 'tune', 0)} min={-24} max={24} step={0.5} def={0} bipolar fmt={sign} onChange={(v) => setParam(key('tune'), v)} onReset={() => setParam(key('tune'), undefined)} />
                <Dial label="Decay" value={val(pad.id, 'decay', 1)} min={0.1} max={4} step={0.05} def={1} fmt={(v) => `×${v.toFixed(2)}`} onChange={(v) => setParam(key('decay'), v)} onReset={() => setParam(key('decay'), undefined)} />
                {hasTone && <Dial label="Tone" value={val(pad.id, 'tone', 0.5)} min={0} max={1} step={0.01} def={0.5} fmt={(v) => (typeof P[key('tone')] === 'number' ? v.toFixed(2) : 'kit')} onChange={(v) => setParam(key('tone'), v)} onReset={() => setParam(key('tone'), undefined)} />}
                <Dial label="Level" value={val(pad.id, 'level', 1)} min={0} max={2} step={0.01} def={1} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setParam(key('level'), v)} onReset={() => setParam(key('level'), undefined)} />
                <Dial label="Pan" value={val(pad.id, 'pan', pad.pan ?? 0)} min={-1} max={1} step={0.05} def={pad.pan ?? 0} bipolar fmt={(v) => (Math.abs(v) < 0.02 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`)} onChange={(v) => setParam(key('pan'), v)} onReset={() => setParam(key('pan'), undefined)} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function SaveForm({ t, onDone }: { t: Track; onDone: () => void }) {
  const { edit } = useStudio();
  const toast = useStore((s) => s.toast);
  const folders = useLibrary((s) => s.folders);
  const lookup = useUserLookup();
  const patch = t.patch!;
  const factory = getPreset(patch.id);
  const user = useLibrary((s) => s.presets.find((p) => p.id === patch.id));
  const meta = factory ? metaOf(factory.id) : null;
  const [name, setName] = useState(factory || user ? `${patch.name} (mine)` : patch.name);
  const [folder, setFolder] = useState(user?.folder ?? '');
  const [newFolder, setNewFolder] = useState('');
  const [description, setDescription] = useState(user?.description ?? (factory ? `Based on ${factory.name}.` : ''));
  const [genres, setGenres] = useState<string[]>(user?.genres ?? meta?.genres ?? []);
  const [moods, setMoods] = useState<string[]>(user?.moods ?? meta?.moods ?? []);
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const save = async () => {
    try {
      const p = await savePreset(patch, t.kind === 'drums' ? 'drums' : 'instrument', {
        name, folder: newFolder.trim() || folder, description, genres, moods, range: rangeOf(t, lookup),
        category: factory?.category ?? user?.category ?? categoryFor(patch.engine), basedOn: factory?.id ?? user?.id,
      });
      edit('Save as preset', (q) => updateTrack(q, t.id, (tr) => (tr.patch ? { ...tr, patch: { ...tr.patch, id: p.id, name: p.name } } : tr)));
      toast(`Saved “${p.name}” to My sounds`, 'ok');
      onDone();
    } catch (e) { toast((e as Error).message, 'error'); }
  };
  return (
    <div className="st-ie-save">
      <div className="st-form">
        <label>Name<input type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
        <label>Folder
          <select value={folder} onChange={(e) => setFolder(e.target.value)}>
            <option value="">(top level)</option>
            {folders.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
        <label>…or a new folder<input type="text" value={newFolder} maxLength={60} placeholder="Folder name" onChange={(e) => setNewFolder(e.target.value)} /></label>
      </div>
      <label className="st-ie-desc">Description<textarea rows={2} maxLength={400} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <div className="st-chips"><span className="muted">Genres</span>{Object.entries(GENRES).map(([id, label]) => <button key={id} className={`st-chipbtn ${genres.includes(id) ? 'on' : ''}`} aria-pressed={genres.includes(id)} onClick={() => setGenres(flip(genres, id))}>{label}</button>)}</div>
      <div className="st-chips"><span className="muted">Moods</span>{Object.entries(MOODS).map(([id, label]) => <button key={id} className={`st-chipbtn ${moods.includes(id) ? 'on' : ''}`} aria-pressed={moods.includes(id)} onClick={() => setMoods(flip(moods, id))}>{label}</button>)}</div>
      <div className="st-row-btns">
        <button className="btn small primary" disabled={!name.trim()} onClick={() => void save()}><Save size={14} /> Save preset</button>
        <button className="btn small" onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}
