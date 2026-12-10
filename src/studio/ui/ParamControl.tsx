// One control for one engine parameter: a switch, a menu or a dial, chosen from its specification.
import type { ParamSpec } from '../instruments/params';
import type { ParamValue } from '../model';
import { Dial } from './Dial';
import { ARTICULATIONS } from '../instruments/artic';

export function fmtParam(s: ParamSpec, v: number): string {
  const step = s.step ?? 0.01;
  if (s.label.includes('(Hz)') && v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k`;
  if (s.label.includes('(dB)')) return `${v > 0 ? '+' : ''}${v.toFixed(Math.abs(v) >= 10 ? 0 : 1)}`;
  if (step >= 1) return String(Math.round(v));
  if (step < 0.01) return v < 0.1 ? `${Math.round(v * 1000)}ms` : `${v.toFixed(2)}s`;
  return Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
}

const RATE_LABELS: Record<string, string> = { 1: '1/4', 0.5: '1/8', [String(1 / 3)]: '1/8 triplet', 0.25: '1/16', [String(1 / 6)]: '1/16 triplet', 0.125: '1/32' };
const SYNC_LABELS: Record<string, string> = { 0: 'off', 0.25: '1/16', 0.375: '1/16 dotted', 0.5: '1/8', 0.75: '1/8 dotted', 1: '1/4', 1.5: '1/4 dotted', 2: '1/2' };

export function optLabel(key: string, o: string | number): string {
  if (key === 'art') return o === '' ? 'as written' : ARTICULATIONS[String(o)]?.label ?? String(o);
  if (o === '') return '(none)';
  if (typeof o === 'string' && o.startsWith('wt:')) return `Wavetable: ${o.slice(3)}`;
  if (key === 'perc') return o === 0 ? 'off' : o === 2 ? '2nd harmonic' : '3rd harmonic';
  if (key === 'fx.delay.sync') return SYNC_LABELS[String(o)] ?? String(o);
  if (key === 'fx.trem.sync') return o === 0 ? 'off' : o === 1 ? '1 beat' : o === 2 ? '2 beats' : `${o} beat`;
  if (key === 'fx.cab.type') return o === 'bass410' ? '4x10 bass' : String(o);
  if (key === 'pick.div') return o === 0.25 ? 'sixteenths' : 'eighths';
  if (key === 'arp.rate' || key === 'seq.rate') return RATE_LABELS[String(o)] ?? String(o);
  if (/^m\d\.src$/.test(key) && o === 'seq') return 'step sequencer';
  if (key === 'chord.style') return o === 'power' ? 'power chords (5)' : 'full chords';
  if (key === 'strum') return o === 'travis' ? 'Travis picking' : o === 'arpeggio' ? 'arpeggio picking' : String(o);
  return String(o);
}

export function ParamControl({ spec, value, onSet, onReset, size = 34 }: { spec: ParamSpec; value: ParamValue | undefined; onSet: (v: ParamValue) => void; onReset: () => void; size?: number }) {
  const v = value ?? spec.def;
  if (spec.options) {
    const opts = spec.options;
    if (opts.length === 2 && opts[0] === 0 && opts[1] === 1) {
      return <label className="st-ie-sw" title={spec.label}><input type="checkbox" checked={v === 1} onChange={(e) => onSet(e.target.checked ? 1 : 0)} /> {spec.label}</label>;
    }
    return (
      <label className="st-ie-sel" title={spec.label}><span>{spec.label}</span>
        <select value={String(v)} onChange={(e) => { const o = opts.find((x) => String(x) === e.target.value); if (o !== undefined) onSet(o); }}>
          {opts.map((o) => <option key={String(o)} value={String(o)}>{optLabel(spec.key, o)}</option>)}
        </select>
      </label>
    );
  }
  const n = typeof v === 'number' ? v : Number(spec.def);
  const min = spec.min ?? 0, max = spec.max ?? 1;
  return <Dial label={spec.label} value={n} min={min} max={max} step={spec.step ?? 0.01} def={Number(spec.def)} bipolar={min < 0 && max > 0} fmt={(x) => fmtParam(spec, x)} onChange={onSet} onReset={onReset} size={size} />;
}
