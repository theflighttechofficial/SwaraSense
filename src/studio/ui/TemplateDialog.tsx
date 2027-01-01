// New from a template (Phase 17, FEATURES.md F17.4): pick a film situation, see its sections and tracks, set the raga,
// Sa and tempo, and start with empty tracks or with every part written. The open project can be kept as a template too.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Save, Trash2, Wand2 } from 'lucide-react';
import { SECTION_COLORS } from '../../generate/types';
import { randomSeed } from '../../generate/rng';
import { useStore } from '../../state/store';
import { getRaga, RAGAS, WORLD_SCALES } from '../../theory/ragas';
import { noteName } from '../../theory/swaras';
import { Modal } from '../../ui/kit';
import { studioEngine } from '../engine';
import { beatsToSeconds } from '../model';
import { sectionsOf } from '../sections';
import { useStudio } from '../store';
import { projectFromOwn, projectFromTemplate, TEMPLATE_GROUPS, templateFor, templateProfile, TEMPLATES, useTemplates, writtenFromTemplate } from '../templates';

const SCALE_SYSTEMS = [...new Set(WORLD_SCALES.map((r) => r.system!))];
const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export function TemplateDialog({ onClose }: { onClose: () => void }) {
  const project = useStudio((s) => s.project);
  const dirty = useStudio((s) => s.dirty);
  const toast = useStore((s) => s.toast);
  const own = useTemplates();
  const [pick, setPick] = useState(TEMPLATES[0].id);
  const [raga, setRaga] = useState(TEMPLATES[0].raga);
  /** null = the template's own tempo */
  const [bpm, setBpm] = useState<number | null>(null);
  const [sa, setSa] = useState(project.tonicMidi);
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seed] = useState(randomSeed);
  const [name, setName] = useState(project.name);
  const [notes, setNotes] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  const load = own.load;
  useEffect(() => { void load(); first.current?.focus(); }, [load]);

  const t = templateFor(pick);
  const mine = own.list.find((x) => x.id === pick);
  const profile = t ? templateProfile(t) : null;
  const opts = useMemo(() => ({ raga, sa, seed, ...(bpm ? { bpm } : {}) }), [raga, sa, seed, bpm]);
  const preview = useMemo(() => (t ? projectFromTemplate(t, opts) : mine ? projectFromOwn(mine) : null), [t, mine, opts]);
  const secs = useMemo(() => (preview ? sectionsOf(preview) : []), [preview]);
  const choose = (id: string) => { setPick(id); setBpm(null); const x = templateFor(id); if (x) setRaga(x.raga); };

  const start = async () => {
    if (!preview || (dirty && !confirm('Start a new project? Unsaved changes stay in Undo history only.'))) return;
    setBusy(true);
    try {
      const p = t && write && profile ? await writtenFromTemplate(t, opts) : preview;
      studioEngine.stop();
      useStudio.getState().load(p, 'New from a template');
      if (profile && !write) useStudio.getState().setView({ panel: 'player' });
      onClose();
      toast(t?.record ? `“${p.name}” is ready: the lead voice is armed, press R to record.` : profile ? (write ? `“${p.name}”: ${p.tracks.length} tracks, every part written.` : `“${p.name}”: ${p.tracks.length} tracks and ${secs.length} sections, no notes yet. Write all parts in Player, or play them yourself.`) : `“${p.name}” opened from your template.`, 'ok');
    } catch (e) { toast((e as Error).message, 'error'); setBusy(false); }
  };
  const keep = async () => {
    try { await own.save(project, name, notes); toast(`“${name.trim() || project.name}” is kept as a template on this device${notes ? ', with its notes' : ''}.`, 'ok'); }
    catch (e) { toast((e as Error).message, 'error'); }
  };
  const card = (id: string, title: string, plain: string, i = -1) => (
    <button key={id} ref={i === 0 ? first : undefined} type="button" className={`st-tpl-card${pick === id ? ' sel' : ''}`} aria-pressed={pick === id} onClick={() => choose(id)} onDoubleClick={() => void start()}>
      <b>{title}</b><span>{plain}</span>
    </button>
  );

  return (
    <Modal title="New from a template" look="studio st-dialogs" onClose={onClose}>
      <div className="st-tpl" onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}>
        <div className="st-tpl-list">
          {own.list.length > 0 && <section><h3>Your templates</h3><div className="st-tpl-cards">{own.list.map((x) => card(x.id, x.name, `${x.project.tracks.length} tracks${x.notes ? ', with notes' : ''} · kept ${new Date(x.savedAt).toLocaleDateString()}`))}</div></section>}
          {TEMPLATE_GROUPS.map((g, k) => (
            <section key={g}><h3>{g}</h3><div className="st-tpl-cards">{TEMPLATES.filter((x) => x.group === g).map((x, i) => card(x.id, x.name, x.plain, k === 0 ? i : -1))}</div></section>
          ))}
        </div>
        {preview && (
          <div className="st-tpl-side" aria-live="polite">
            <h3>{t?.name ?? mine?.name}</h3>
            <p className="muted">{t ? t.plain : 'Your own template.'}{profile ? ` Style: ${profile.name}.` : ''}</p>
            {secs.length > 1 && (
              <div className="st-tpl-form" aria-label={`Sections: ${secs.map((s) => s.name).join(', ')}`}>
                {secs.map((s, i) => <i key={i} style={{ flexGrow: s.end - s.start, background: SECTION_COLORS[s.kind], height: `${30 + 70 * s.energy}%` }} title={`${s.name}, energy ${Math.round(100 * s.energy)}`} />)}
              </div>
            )}
            <p className="muted">{time(beatsToSeconds(preview, preview.lengthBeats))}{secs.length > 1 ? ` · ${secs.map((s) => s.name).join(', ')}` : ''}</p>
            {t && (
              <div className="st-form">
                <label>Raga
                  <select value={raga} onChange={(e) => setRaga(e.target.value)}>
                    {profile?.scales && <optgroup label="Written for">{profile.scales.map((id) => <option key={id} value={id}>{getRaga(id).name}</option>)}</optgroup>}
                    <optgroup label="Ragas">{RAGAS.filter((r) => r.common || r.id === raga).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>
                    {!profile?.scales && SCALE_SYSTEMS.map((g) => <optgroup key={g} label={g}>{WORLD_SCALES.filter((r) => r.system === g).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>)}
                  </select>
                </label>
                <label>Sa
                  <select value={sa} onChange={(e) => setSa(Number(e.target.value))}>
                    {[...new Set([...Array.from({ length: 12 }, (_, i) => 55 + i), sa])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{noteName(m % 12)}</option>)}
                  </select>
                </label>
                <label>BPM<input type="number" min={40} max={220} value={bpm ?? preview.bpm} onChange={(e) => { const v = Number(e.target.value); if (v >= 40 && v <= 220) setBpm(v); }} /></label>
              </div>
            )}
            <ul className="st-tpl-tracks">{preview.tracks.map((x) => <li key={x.id}><i style={{ background: x.color }} />{x.name}</li>)}</ul>
            {profile && <label className="st-check"><input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} /> Write every part now</label>}
            <div className="st-row-btns">
              <button className="btn primary small" disabled={busy} onClick={() => void start()}><Wand2 size={15} /> {busy ? 'Writing…' : 'Start with this'}</button>
              {mine && <button className="btn small" onClick={() => { void own.remove(mine.id); choose(TEMPLATES[0].id); }}><Trash2 size={14} /> Delete template</button>}
            </div>
            <div className="st-tpl-keep">
              <h3>Keep the open project as a template</h3>
              <p className="muted">Its tracks, sounds, sections, mix and raga, on this device.</p>
              <input aria-label="Template name" value={name} onChange={(e) => setName(e.target.value)} />
              <label className="st-check"><input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} /> With its notes and recordings</label>
              <div className="st-row-btns"><button className="btn small" onClick={() => void keep()}><Save size={14} /> Keep as template</button></div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
