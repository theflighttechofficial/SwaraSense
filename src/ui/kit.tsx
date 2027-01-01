// Small shared UI pieces.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import { useStore } from '../state/store';
import { kattai, noteName, NOTE_NAMES } from '../theory/swaras';
import { getRaga, searchRagas, swaraName, type Raga } from '../theory/ragas';
import { KolamMini } from './Kolam';
import { ragaFeel } from '../theory/feel';
import { Term } from './Help';

export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; l: ReactNode }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.v)} type="button" aria-pressed={o.v === value} onClick={() => onChange(o.v)}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

export function Slider({ label, value, min, max, step = 1, onChange, format }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  const id = useMemo(() => 'sl' + Math.random().toString(36).slice(2), []);
  return (
    <div className="field">
      <label htmlFor={id}>
        {label} <output>{format ? format(value) : value}</output>
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="toggle">
      <span>
        {label}
        {hint && <span className="muted small" style={{ display: 'block' }}>{hint}</span>}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  const id = useMemo(() => 'se' + Math.random().toString(36).slice(2), []);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.v} value={o.v}>{o.l}</option>
        ))}
      </select>
    </div>
  );
}

/** A swara rendered in the user's script with octave dots. pitch = semitones from madhya Sa. */
export function Swara({ raga, pitch, size }: { raga: Raga | null; pitch: number; size?: number }) {
  const settings = useStore((s) => s.settings);
  const oct = Math.floor(pitch / 12);
  return (
    <span className="swara" style={size ? { fontSize: size } : undefined}>
      {swaraName(raga, pitch, settings)}
      {oct > 0 && <span className="oct-up">{'•'.repeat(oct)}</span>}
      {oct < 0 && <span className="oct-dn">{'•'.repeat(-oct)}</span>}
    </span>
  );
}

export function ScaleLine({ raga, which }: { raga: Raga; which: 'aro' | 'avaro' }) {
  const seq = which === 'aro' ? raga.aro : raga.avaro;
  return (
    <div className="scale">
      <span className="arrow">{which === 'aro' ? <><Term k="arohanam">Going up</Term> ↑</> : <><Term k="avarohanam">Coming down</Term> ↓</>}</span>
      {seq.map((p, i) => (
        <Swara key={i} raga={raga} pitch={p} />
      ))}
    </div>
  );
}

export function pitchLabel(pc: number, mode: 'western' | 'kattai' | 'both'): string {
  if (mode === 'western') return noteName(pc);
  if (mode === 'kattai') return `${kattai(pc)} kattai`;
  return `${noteName(pc)} · ${kattai(pc)} kattai`;
}

export function TonicPicker({ value, onChange, label = 'Sa — home note (key)', allowAuto, octave, onOctave }: { value: number | null; onChange: (pc: number | null) => void; label?: string; allowAuto?: boolean; octave?: number; onOctave?: (o: number) => void }) {
  const mode = useStore((s) => s.settings.pitchNames);
  const id = useMemo(() => 'tp' + Math.random().toString(36).slice(2), []);
  return (
    <div className="field">
      <label htmlFor={id}><span>{label} <Term k="sa">?</Term></span></label>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <select id={id} value={value === null ? 'auto' : String(value)} onChange={(e) => onChange(e.target.value === 'auto' ? null : Number(e.target.value))}>
          {allowAuto && <option value="auto">Detect automatically</option>}
          {NOTE_NAMES.map((_, pc) => (
            <option key={pc} value={pc}>{pitchLabel(pc, mode)}</option>
          ))}
        </select>
        {onOctave && octave !== undefined && (
          <select aria-label="Octave" style={{ width: 110, flex: 'none' }} value={octave} onChange={(e) => onOctave(Number(e.target.value))}>
            <option value={3}>Low (male)</option>
            <option value={4}>Middle</option>
          </select>
        )}
      </div>
    </div>
  );
}

export function RagaPicker({ value, onChange, label = 'Raga' }: { value: string; onChange: (id: string) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const r = getRaga(value);
  return (
    <div className="field">
      <span className="label">{label}</span>
      <button type="button" className="btn" style={{ justifyContent: 'space-between', width: '100%' }} onClick={() => setOpen(true)}>
        <span className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
          <KolamMini raga={r} size={28} />
          <span className="picker-name">
            <b style={{ fontFamily: 'var(--display)', fontSize: 17 }}>{r.name}</b>
            <span className="feel">{ragaFeel(r).tagline}</span>
          </span>
        </span>
        <Search size={18} />
      </button>
      {open && <RagaSearch onPick={(id) => { onChange(id); setOpen(false); }} onClose={() => setOpen(false)} />}
    </div>
  );
}

export function RagaSearch({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'popular' | 'all' | 'mela'>('popular');
  const [mood, setMood] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const list = searchRagas(q).filter((r) => (filter === 'popular' ? r.common : filter === 'mela' ? r.isMela : true)).filter((r) => !mood || r.mood.includes(mood));
  return (
    <Modal onClose={onClose} title="Choose a raga (each one has its own mood)">
      <div className="stack">
        <input ref={ref} type="search" placeholder="Name, film song, mood or melakarta number" value={q} onChange={(e) => setQ(e.target.value)} />
        <Seg value={filter} onChange={setFilter} options={[{ v: 'popular', l: 'Popular' }, { v: 'all', l: 'All' }, { v: 'mela', l: 'Parent ragas (melakarta)' }]} />
        <div className="row">
          {[['joyful', 'Happy'], ['romantic', 'Romantic'], ['pathos', 'Sad'], ['devotional', 'Devotional'], ['serene', 'Calm'], ['heroic', 'Bold']].map(([m, l]) => (
            <button key={m} className={`chip ${mood === m ? 'gold' : 'plain'}`} aria-pressed={mood === m} onClick={() => setMood(mood === m ? null : m)}>{l}</button>
          ))}
        </div>
        <div className="raga-list">
          {list.slice(0, 160).map((r) => (
            <button key={r.id} className="raga-card" onClick={() => onPick(r.id)}>
              <KolamMini raga={r} size={52} />
              <span>
                <b>{r.name}</b>
                <span className="feel">{ragaFeel(r).tagline}</span>
                <span className="sc">{r.isMela ? `Parent raga ${r.mela}` : `${r.notes.length}-note raga`}</span>
              </span>
            </button>
          ))}
          {!list.length && <p className="muted">No raga matches “{q}”.</p>}
        </div>
      </div>
    </Modal>
  );
}

/** `look`: classes around the dialog, for one with colours of its own (the Studio's). */
export function Modal({ children, onClose, title, look }: { children: ReactNode; onClose: () => void; title: string; look?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const dialog = (
    <div className="modal-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2 className="grow">{title}</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><X size={22} /></button>
        </div>
        {children}
      </div>
    </div>
  );
  // in the body: inside a page, whose entrance is animated, "fixed" means fixed to that page, below the app's own bars
  return createPortal(look ? <div className={look}>{dialog}</div> : dialog, document.body);
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismiss);
  if (!toasts.length) return null;
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <span>{t.text}</span>
          <button aria-label="Dismiss" onClick={() => dismiss(t.id)}>×</button>
        </div>
      ))}
    </div>
  );
}

export function fmtTime(sec: number): string {
  if (!Number.isFinite(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
