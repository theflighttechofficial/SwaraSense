// Mixer: one channel strip per track (inserts, EQ, compressor, drive, sends, routing, pan, fader, meter), strips for
// aux, group (track stack) and VCA buses, and the master strip. 3.0 (Phase 10): buses, sends, the effects rack, VCA
// faders, sidechains and automation writing (Touch / Latch).
import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Plus, SlidersHorizontal, X } from 'lucide-react';
import { MIX_STYLES, applyMixStyle, roleOf, type Measured, type MixStyle } from '../mixpresets';
import { measureTracks } from '../quickmix';
import { useStore } from '../../state/store';
import type { Bus, FxSlot, Project, Track, TrackMix } from '../model';
import { useStudio, updateTrack } from '../store';
import { useLevels, dbOf } from './hooks';
import { Dial } from './Dial';
import { soundName } from '../instruments/pick';
import { useUserLookup } from './sounds';
import { addBus, addInsert, insertsOf, makeStack, moveInsert, removeBus, removeInsert, removeSend, setInsertParam, setOutput, setSend, setVca, toggleInsert, updateBus } from '../mix/ops';
import { RACK_BY_TYPE, RACK_TYPES, slotValue, type RackParam } from '../mix/rackspecs';
import { ECHO, ROOM } from '../mix/plan';
import { liveValue, useWriteMode, writeAutomation } from './autowrite';
import type { WriteMode } from '../mix/autorec';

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

/** Apply a mixer edit that can be refused (a routing loop): the reason is shown instead. */
function useSafeEdit() {
  const { edit } = useStudio();
  const toast = useStore((s) => s.toast);
  return (label: string, fn: (p: Project) => Project, merge?: string) => {
    try {
      const next = fn(useStudio.getState().project);
      edit(label, () => next, merge);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };
}

/** Where a track or bus can send its output: the master, and every aux or group bus but itself. */
function OutputPicker({ project, id, value }: { project: Project; id: string; value: string }) {
  const safe = useSafeEdit();
  const buses = (project.buses ?? []).filter((b) => b.kind !== 'vca' && b.id !== id);
  return (
    <label className="st-route" title="Where this channel's sound goes: the master, or a bus (a track stack or an aux)">
      <span>Out</span>
      <select aria-label="Output" value={value} onChange={(e) => safe('Route output', (p) => setOutput(p, id, e.target.value))}>
        <option value="master">Master</option>
        {buses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </label>
  );
}

/** The insert slots of a track, bus or the master, with an add menu. */
function Inserts({ owner, slots, open, onOpen }: { owner: string; slots: FxSlot[]; open: string | null; onOpen: (slot: string | null) => void }) {
  const safe = useSafeEdit();
  return (
    <div className="st-ins" aria-label="Insert effects">
      {slots.map((s, i) => (
        <div key={s.id} className={`st-ins-row ${s.on ? '' : 'off'} ${open === s.id ? 'open' : ''}`}>
          <input type="checkbox" checked={s.on} aria-label={`${RACK_BY_TYPE.get(s.type)?.name ?? s.type} on`} title="On / off" onChange={(e) => safe('Insert on/off', (p) => toggleInsert(p, owner, s.id, e.target.checked))} />
          <button className="st-ins-name" title={RACK_BY_TYPE.get(s.type)?.help} onClick={() => onOpen(open === s.id ? null : s.id)}>{RACK_BY_TYPE.get(s.type)?.name ?? s.type}</button>
          <button className="st-mini icon" title="Move up" aria-label="Move up" disabled={i === 0} onClick={() => safe('Move insert', (p) => moveInsert(p, owner, s.id, -1))}><ChevronUp size={11} /></button>
          <button className="st-mini icon" title="Move down" aria-label="Move down" disabled={i === slots.length - 1} onClick={() => safe('Move insert', (p) => moveInsert(p, owner, s.id, 1))}><ChevronDown size={11} /></button>
          <button className="st-mini icon" title="Remove" aria-label="Remove insert" onClick={() => { if (open === s.id) onOpen(null); safe('Remove insert', (p) => removeInsert(p, owner, s.id)); }}><X size={11} /></button>
        </div>
      ))}
      <select className="st-ins-add" aria-label="Add insert effect" value="" onChange={(e) => {
        const type = e.target.value;
        if (!type) return;
        let id = '';
        safe(`Insert: ${RACK_BY_TYPE.get(type)?.name}`, (p) => { const r = addInsert(p, owner, type); id = r.id; return r.project; });
        if (id) onOpen(id);
      }}>
        <option value="">+ Insert…</option>
        {[...new Set(RACK_TYPES.map((t) => t.group))].map((g) => (
          <optgroup key={g} label={g}>{RACK_TYPES.filter((t) => t.group === g).map((t) => <option key={t.type} value={t.type} title={t.help}>{t.name}</option>)}</optgroup>
        ))}
      </select>
    </div>
  );
}

function fmtParam(q: RackParam) {
  return (v: number) => {
    if (q.unit === 'Hz') return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : `${Math.round(v)}`;
    if (q.unit === 'dB') return dbf(v);
    if (q.unit === 's') return v < 1 ? `${Math.round(v * 1000)}ms` : `${v.toFixed(2)}s`;
    if (q.unit === ':1') return `${v.toFixed(1)}:1`;
    if (q.max === 1 && q.min === 0) return pct(v);
    return Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2);
  };
}

/** Every parameter of one insert effect. A track's automatable parameters write automation in Touch / Latch. */
function InsertEditor({ project, owner, slot, onClose }: { project: Project; owner: string; slot: FxSlot; onClose: () => void }) {
  const safe = useSafeEdit();
  const spec = RACK_BY_TYPE.get(slot.type);
  // re-render when a Touch / Latch gesture writes a value (hooks run before any early return)
  useWriteMode((s) => s.live);
  if (!spec) return null;
  const isTrack = project.tracks.some((t) => t.id === owner);
  const ownerName = owner === 'master' ? 'Master' : project.tracks.find((t) => t.id === owner)?.name ?? project.buses?.find((b) => b.id === owner)?.name ?? owner;
  const set = (key: string, v: number | string) => {
    if (typeof v === 'number' && isTrack && spec.params.find((q) => q.key === key)?.auto && writeAutomation(owner, `fx:${slot.id}:${key}`, v)) return;
    safe(`${spec.name}: ${key}`, (p) => setInsertParam(p, owner, slot.id, key, v), `ins-${slot.id}-${key}`);
  };
  // the eight EQ bands are shown band by band
  const groups: [string, RackParam[]][] = slot.type === 'eq8'
    ? [...Array.from({ length: 8 }, (_, i) => [`Band ${i + 1}`, spec.params.filter((q) => q.key.startsWith(`b${i + 1}.`))] as [string, RackParam[]]), ['Output', spec.params.filter((q) => q.key === 'out')]]
    : [['', spec.params]];
  const sources = [...project.tracks.filter((t) => t.id !== owner).map((t) => [t.id, t.name]), ...(project.buses ?? []).filter((b) => b.kind !== 'vca' && b.id !== owner).map((b) => [b.id, `${b.name} (bus)`])];
  return (
    <div className="st-ined" role="group" aria-label={`${spec.name} on ${ownerName}`}>
      <div className="st-ined-head">
        <b><SlidersHorizontal size={13} /> {spec.name}</b> <span className="muted">on {ownerName} · {spec.help}</span>
        <button className="st-mini icon" title="Close" aria-label="Close effect" onClick={onClose}><X size={12} /></button>
      </div>
      <div className="st-ined-body">
        {groups.map(([g, qs]) => (
          <div key={g || 'all'} className={`st-ined-grp ${g.startsWith('Band') && slotValue(slot, `${qs[0]?.key}`) !== 1 ? 'off' : ''}`}>
            {g && <div className="st-sec-t">{g}</div>}
            <div className="st-dials">
              {qs.map((q) => {
                const v0 = slotValue(slot, q.key);
                const v = isTrack && typeof v0 === 'number' ? liveValue(owner, `fx:${slot.id}:${q.key}`, v0) : v0;
                if (q.key === 'sc') {
                  return (
                    <label key={q.key} className="st-inline" title="The track or bus this effect listens to (sidechain); none = its own input">{q.label}
                      <select aria-label="Sidechain source" value={String(v)} onChange={(e) => set('sc', e.target.value)}>
                        <option value="">None (own input)</option>
                        {sources.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                      </select>
                    </label>
                  );
                }
                if (q.options) {
                  const onOff = q.options.length === 2 && q.options[0] === 0 && q.options[1] === 1;
                  if (onOff) return <label key={q.key} className="st-check" title={q.label}><input type="checkbox" checked={v === 1} onChange={(e) => set(q.key, e.target.checked ? 1 : 0)} /> {q.label.replace(/^Band \d+ /, '')}</label>;
                  return (
                    <label key={q.key} className="st-inline">{q.label.replace(/^Band \d+ /, '')}
                      <select aria-label={q.label} value={String(v)} onChange={(e) => set(q.key, typeof q.options![0] === 'number' ? Number(e.target.value) : e.target.value)}>
                        {q.options.map((o) => <option key={String(o)} value={String(o)}>{String(o)}</option>)}
                      </select>
                    </label>
                  );
                }
                return <Dial key={q.key} label={q.label.replace(/^Band \d+ /, '') + (q.auto ? '' : '')} value={Number(v)} min={q.min ?? 0} max={q.max ?? 1} step={q.step ?? 0.01} def={Number(q.def)}
                  bipolar={(q.min ?? 0) < 0 && (q.max ?? 1) > 0} fmt={fmtParam(q)} onChange={(x) => set(q.key, x)} />;
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

type OpenSlot = { owner: string; slot: string } | null;

function Strip({ t, level, project, open, onOpen }: { t: Track; level: number; project: Project; open: OpenSlot; onOpen: (o: OpenSlot) => void }) {
  const { edit, select, selTrack } = useStudio();
  const safe = useSafeEdit();
  const set = (label: string, fn: (m: TrackMix) => TrackMix, key: string) => edit(label, (p) => updateTrack(p, t.id, (tr) => ({ ...tr, mix: fn(tr.mix) })), `${key}-${t.id}`);
  // a control that can write automation while playing (Touch / Latch); otherwise it changes the setting
  const ctl = (param: string, v: number, label: string, fn: (m: TrackMix) => TrackMix, key: string) => { if (!writeAutomation(t.id, param, v)) set(label, fn, key); };
  const m = t.mix;
  const writing = useWriteMode((s) => s.mode) !== 'read';
  useWriteMode((s) => s.live); // re-render while a control writes automation
  const lv = (param: string, v: number) => liveValue(t.id, param, v);
  const autoV = t.automation.volume.length > 0 && !writing, autoP = t.automation.pan.length > 0 && !writing;
  const sound = soundName(t, useUserLookup());
  const vcas = (project.buses ?? []).filter((b) => b.kind === 'vca');
  const auxes = (project.buses ?? []).filter((b) => b.kind === 'aux');
  const sendable = auxes.filter((b) => !(t.sends ?? []).some((s) => s.bus === b.id));
  return (
    <div className={`st-strip ${selTrack === t.id ? 'sel' : ''}`} data-strip={t.id} style={{ ['--c' as string]: t.color }} onPointerDown={() => select(t.id, useStudio.getState().selRegion)}>
      <div className="st-strip-name" title={t.name}>{t.name}</div>
      <div className="st-strip-sound" title={sound}>{sound}</div>
      <div className="st-strip-route">
        <OutputPicker project={project} id={t.id} value={t.output ?? 'master'} />
        {vcas.length > 0 && (
          <label className="st-route" title="A VCA fader scales this track's fader">
            <span>VCA</span>
            <select aria-label="VCA" value={t.vca ?? ''} onChange={(e) => safe('Set VCA', (p) => setVca(p, t.id, e.target.value || undefined))}>
              <option value="">None</option>
              {vcas.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <Inserts owner={t.id} slots={t.inserts ?? []} open={open?.owner === t.id ? open.slot : null} onOpen={(s) => onOpen(s ? { owner: t.id, slot: s } : null)} />
      <div className="st-strip-body">
      <div className="st-strip-ctl">
      <Section title="EQ">
        <Dial label="Low" value={lv('eq.low', m.eq.low)} min={-15} max={15} step={0.5} def={0} bipolar fmt={dbf} onChange={(v) => ctl('eq.low', v, 'EQ low', (x) => ({ ...x, eq: { ...x.eq, low: v } }), 'eql')} />
        <Dial label="Mid" value={lv('eq.mid', m.eq.mid)} min={-15} max={15} step={0.5} def={0} bipolar fmt={dbf} onChange={(v) => ctl('eq.mid', v, 'EQ mid', (x) => ({ ...x, eq: { ...x.eq, mid: v } }), 'eqm')} />
        <Dial label="High" value={lv('eq.high', m.eq.high)} min={-15} max={15} step={0.5} def={0} bipolar fmt={dbf} onChange={(v) => ctl('eq.high', v, 'EQ high', (x) => ({ ...x, eq: { ...x.eq, high: v } }), 'eqh')} />
      </Section>
      <Section title={<label className="st-check"><input type="checkbox" checked={m.comp.on} onChange={(e) => set('Compressor', (x) => ({ ...x, comp: { ...x.comp, on: e.target.checked } }), 'compon')} /> Comp</label>}>
        <Dial label="Thresh" value={lv('comp.threshold', m.comp.threshold)} min={-50} max={0} step={1} def={-18} disabled={!m.comp.on} fmt={(v) => `${v}`} onChange={(v) => ctl('comp.threshold', v, 'Comp threshold', (x) => ({ ...x, comp: { ...x.comp, threshold: v } }), 'ct')} />
        <Dial label="Ratio" value={m.comp.ratio} min={1} max={20} step={0.5} def={3} disabled={!m.comp.on} fmt={(v) => `${v}:1`} onChange={(v) => set('Comp ratio', (x) => ({ ...x, comp: { ...x.comp, ratio: v } }), 'cr')} />
        <Dial label="Drive" value={m.drive} min={0} max={1} def={0} fmt={pct} onChange={(v) => set('Drive', (x) => ({ ...x, drive: v }), 'drv')} />
      </Section>
      <Section title="Sends · pan">
        <Dial label="Reverb" value={lv(`send:${ROOM}`, m.reverb)} min={0} max={1} def={0.2} fmt={pct} onChange={(v) => ctl(`send:${ROOM}`, v, 'Reverb send', (x) => ({ ...x, reverb: v }), 'rev')} />
        <Dial label="Delay" value={lv(`send:${ECHO}`, m.delay)} min={0} max={1} def={0} fmt={pct} onChange={(v) => ctl(`send:${ECHO}`, v, 'Delay send', (x) => ({ ...x, delay: v }), 'dly')} />
        <Dial label={autoP ? 'Pan·A' : 'Pan'} value={lv('pan', m.pan)} min={-1} max={1} def={0} bipolar disabled={autoP} fmt={panf} onChange={(v) => ctl('pan', v, 'Pan', (x) => ({ ...x, pan: v }), 'pan')} />
      </Section>
      {(t.sends?.length || sendable.length > 0) ? (
        <div className="st-sec st-sends">
          <div className="st-sec-t">Bus sends</div>
          {(t.sends ?? []).map((s) => {
            const b = auxes.find((x) => x.id === s.bus);
            if (!b) return null;
            return (
              <div key={s.bus} className="st-send-row">
                <Dial label={b.name} value={lv(`send:${s.bus}`, s.level)} min={0} max={1} def={0.3} fmt={pct} size={24}
                  onChange={(v) => { if (!writeAutomation(t.id, `send:${s.bus}`, v)) safe('Send level', (p) => setSend(p, t.id, s.bus, v), `send-${t.id}-${s.bus}`); }} />
                <label className="st-check" title="Pre-fader: the send does not follow the track's fader"><input type="checkbox" checked={!!s.pre} onChange={(e) => safe('Pre-fader send', (p) => setSend(p, t.id, s.bus, s.level, e.target.checked))} /> Pre</label>
                <button className="st-mini icon" aria-label={`Remove send to ${b.name}`} title="Remove send" onClick={() => safe('Remove send', (p) => removeSend(p, t.id, s.bus))}><X size={11} /></button>
              </div>
            );
          })}
          {sendable.length > 0 && (
            <select aria-label="Add send" value="" onChange={(e) => e.target.value && safe('Add send', (p) => setSend(p, t.id, e.target.value, 0.3))}>
              <option value="">+ Send…</option>
              {sendable.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
        </div>
      ) : null}
      </div>
      <div className="st-strip-out">
      <div className="st-fader-row">
        <input className="st-fader" type="range" min={0} max={1.5} step={0.005} value={lv('volume', m.volume)} aria-label={`${t.name} volume`} disabled={autoV}
          title={autoV ? 'Volume is automated (clear the lane, or write in Touch or Latch)' : 'Volume (double-click = 0 dB-ish default)'}
          onChange={(e) => ctl('volume', Number(e.target.value), 'Volume', (x) => ({ ...x, volume: Number(e.target.value) }), 'vol')} onDoubleClick={() => set('Volume', (x) => ({ ...x, volume: 0.8 }), 'vol')} />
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

const BUS_KIND: Record<Bus['kind'], string> = { aux: 'Aux bus', group: 'Track stack', vca: 'VCA' };

/** A bus: aux (fed by sends), group (a track stack) or VCA (scales its tracks' faders). */
function BusStrip({ b, level, project, open, onOpen }: { b: Bus; level: number; project: Project; open: OpenSlot; onOpen: (o: OpenSlot) => void }) {
  const safe = useSafeEdit();
  const set = (label: string, fn: (x: Bus) => Bus, key?: string) => safe(label, (p) => updateBus(p, b.id, fn), key ? `${key}-${b.id}` : undefined);
  const members = b.kind === 'vca' ? project.tracks.filter((t) => t.vca === b.id) : project.tracks.filter((t) => t.output === b.id);
  const senders = b.kind === 'aux' ? project.tracks.filter((t) => t.sends?.some((s) => s.bus === b.id)) : [];
  const fed = b.kind === 'aux' ? senders : members;
  return (
    <div className={`st-strip st-busstrip ${b.kind}`} data-bus={b.id} style={{ ['--c' as string]: b.color }}>
      <input className="st-strip-name st-bus-name" value={b.name} aria-label="Bus name" onChange={(e) => set('Rename bus', (x) => ({ ...x, name: e.target.value }), 'name')} />
      <div className="st-strip-sound" title={fed.map((t) => t.name).join(', ')}>{BUS_KIND[b.kind]} · {fed.length} track{fed.length === 1 ? '' : 's'}</div>
      {b.kind !== 'vca' && (
        <>
          <div className="st-strip-route"><OutputPicker project={project} id={b.id} value={b.output} /></div>
          <Inserts owner={b.id} slots={b.inserts} open={open?.owner === b.id ? open.slot : null} onOpen={(s) => onOpen(s ? { owner: b.id, slot: s } : null)} />
        </>
      )}
      <div className="st-strip-body">
        <div className="st-strip-ctl">
          {b.kind !== 'vca' && (
            <Section title="Pan">
              <Dial label="Pan" value={b.pan} min={-1} max={1} def={0} bipolar fmt={panf} onChange={(v) => set('Bus pan', (x) => ({ ...x, pan: v }), 'pan')} />
            </Section>
          )}
          {b.kind === 'group' && (
            <button className="st-mini" title="Fold or unfold this stack's tracks in the arrange view" onClick={() => set(b.collapsed ? 'Open stack' : 'Fold stack', (x) => ({ ...x, collapsed: !x.collapsed }))}>{b.collapsed ? 'Unfold' : 'Fold'}</button>
          )}
          <button className="st-mini" title="Remove this bus; what fed it goes to the master" onClick={() => safe('Remove bus', (p) => removeBus(p, b.id))}>Remove</button>
        </div>
        <div className="st-strip-out">
          <div className="st-fader-row">
            <input className="st-fader" type="range" min={0} max={1.5} step={0.005} value={b.volume} aria-label={`${b.name} volume`} onChange={(e) => set('Bus volume', (x) => ({ ...x, volume: Number(e.target.value) }), 'vol')} onDoubleClick={() => set('Bus volume', (x) => ({ ...x, volume: b.kind === 'aux' ? 0.8 : 1 }), 'vol')} />
            {b.kind !== 'vca' && <Meter level={level} />}
          </div>
          <div className="st-strip-db">{volf(b.volume)} dB</div>
          <div className="st-strip-ms">
            <button className={`st-ms ${b.mute ? 'on m' : ''}`} aria-pressed={b.mute} title="Mute" onClick={() => set('Mute bus', (x) => ({ ...x, mute: !x.mute }))}>M</button>
            <button className={`st-ms ${b.solo ? 'on s' : ''}`} aria-pressed={b.solo} title="Solo: the tracks that reach this bus" onClick={() => set('Solo bus', (x) => ({ ...x, solo: !x.solo }))}>S</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MasterStrip({ project, level, open, onOpen }: { project: Project; level: number; open?: OpenSlot; onOpen?: (o: OpenSlot) => void }) {
  const { edit } = useStudio();
  const M = project.master;
  const set = (label: string, fn: (p: Project) => Project, key: string) => edit(label, fn, `m-${key}`);
  const mm = (fn: (m: Project['master']) => Project['master']) => (p: Project) => ({ ...p, master: fn(p.master) });
  return (
    <div className="st-strip master">
      <div className="st-strip-name">Master</div>
      {onOpen && <Inserts owner="master" slots={M.inserts ?? []} open={open?.owner === 'master' ? open.slot : null} onOpen={(s) => onOpen(s ? { owner: 'master', slot: s } : null)} />}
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
    let measured: Measured = {};
    try {
      // measure with every track unmuted and at its own fader, so a muted track still gets a sensible level
      measured = await measureTracks(project, (name, i, n) => setBusy(`Measuring ${name} (${i + 1} of ${n})`));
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
      <span className="muted">{busy ?? `Measures each track's loudness, then sets faders, pan, EQ, compressor and sends by role (${[...new Set(project.tracks.map(roleOf))].join(', ') || 'no tracks'}), and stacks the drums on a bus. Rule-based starting point; adjust anything after.`}</span>
    </div>
  );
}

const WRITE_HINT: Record<WriteMode, string> = {
  read: 'Read: automation lanes play; moving a control changes its setting',
  touch: 'Touch: while playing, moving a track control writes automation; let go and the lane returns to what it was',
  latch: 'Latch: while playing, moving a track control writes automation and holds the last value until you stop',
};

/** Add buses and choose how controls write automation. */
function MixBar({ project }: { project: Project }) {
  const safe = useSafeEdit();
  const selTrack = useStudio((s) => s.selTrack);
  const { mode, setMode } = useWriteMode();
  return (
    <div className="st-mixbar">
      <button className="st-mini" title="An aux bus: tracks send to it (a shared reverb or delay), and its inserts process what they send" onClick={() => safe('Add aux bus', (p) => addBus(p, 'aux').project)}><Plus size={12} /> Aux bus</button>
      <button className="st-mini" disabled={!selTrack} title="A track stack: the selected track (and any you route to it later) plays through one bus with its own inserts and fader"
        onClick={() => selTrack && safe('Make track stack', (p) => makeStack(p, [selTrack]).project)}><Plus size={12} /> Track stack</button>
      <button className="st-mini" title="A VCA fader: moves the faders of the tracks you assign to it, keeping their balance" onClick={() => safe('Add VCA', (p) => addBus(p, 'vca').project)}><Plus size={12} /> VCA</button>
      <label className="st-inline" title={WRITE_HINT[mode]}>Automation
        <select aria-label="Automation write mode" value={mode} onChange={(e) => setMode(e.target.value as WriteMode)}>
          <option value="read">Read</option><option value="touch">Touch</option><option value="latch">Latch</option>
        </select>
      </label>
      <span className="muted">{project.buses?.length ? `${project.buses.length} bus${project.buses.length === 1 ? '' : 'es'}` : 'No buses yet'} · {WRITE_HINT[mode]}</span>
    </div>
  );
}

export function Mixer() {
  const project = useStudio((s) => s.project);
  const lv = useLevels();
  const [open, setOpen] = useState<OpenSlot>(null);
  const slot = open ? insertsOf(project, open.owner).find((s) => s.id === open.slot) : undefined;
  const stacks = new Map((project.buses ?? []).filter((b) => b.kind === 'group').map((b) => [b.id, b]));
  // tracks in a folded stack are hidden here too
  const shown = project.tracks.filter((t) => !(t.output && stacks.get(t.output)?.collapsed));
  return (
    <div className="st-mixer-wrap">
    <QuickMix project={project} />
    <MixBar project={project} />
    {slot && open && <InsertEditor project={project} owner={open.owner} slot={slot} onClose={() => setOpen(null)} />}
    <div className="st-mixer">
      <div className="st-strips">
        {shown.map((t) => <Strip key={t.id} t={t} level={lv[t.id] ?? 0} project={project} open={open} onOpen={setOpen} />)}
        {!project.tracks.length && <div className="st-empty-ed">No tracks yet.</div>}
        {(project.buses ?? []).map((b) => <BusStrip key={b.id} b={b} level={lv[b.id] ?? 0} project={project} open={open} onOpen={setOpen} />)}
      </div>
      <MasterStrip project={project} level={lv.master ?? 0} open={open} onOpen={setOpen} />
    </div>
    </div>
  );
}
