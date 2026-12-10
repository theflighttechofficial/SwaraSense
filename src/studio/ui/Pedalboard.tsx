// The instrument's effects as a pedalboard: the units on the board in signal order (compressor to reverb), each with a
// footswitch (bypass), its controls and a remove button, plus a menu to add the others. A unit on the board but bypassed
// keeps its settings; removing it clears them. Every control is a patch parameter read by fx/chain.ts.
import { ArrowRight, Plus, X } from 'lucide-react';
import { FX_HELP, FX_PARAMS, FX_TITLES, FX_UNITS, type FxUnit } from '../fx/specs';
import type { ParamValue, Patch } from '../model';
import { ParamControl } from './ParamControl';

export type ParamChange = Record<string, ParamValue | undefined>;

const SPECS = new Map<FxUnit, typeof FX_PARAMS>(FX_UNITS.map((u) => [u, FX_PARAMS.filter((s) => s.group === `fx:${u}` && !s.key.endsWith('.on'))]));

export function Pedalboard({ patch, title, onChange, onReset }: {
  patch: Patch;
  title: string;
  /** apply several parameter changes as one edit (undefined deletes a key) */
  onChange: (label: string, change: ParamChange, merge?: string) => void;
  onReset: (key: string) => void;
}) {
  const P = patch.params;
  const onBoard = FX_UNITS.filter((u) => P[`fx.${u}.on`] !== undefined);
  const free = FX_UNITS.filter((u) => P[`fx.${u}.on`] === undefined);
  const remove = (u: FxUnit) => {
    const change: ParamChange = {};
    for (const k of Object.keys(P)) if (k.startsWith(`fx.${u}.`)) change[k] = undefined;
    onChange(`Remove ${FX_TITLES[u]}`, change);
  };
  return (
    <section className="st-ie-card st-ie-wide st-pb">
      <h4>{title} <span className="muted">· signal flows left to right; the footswitch bypasses a unit</span></h4>
      <div className="st-pb-row">
        {onBoard.length === 0 && <span className="muted st-pb-empty">No effects yet: the instrument plays dry.</span>}
        {onBoard.map((u, i) => {
          const on = P[`fx.${u}.on`] === 1;
          return (
            <div key={u} className="st-pb-slot">
              {i > 0 && <ArrowRight size={14} className="st-pb-arrow" aria-hidden />}
              <div className={`st-pedal st-pedal-${u} ${on ? 'on' : 'off'}`}>
                <div className="st-pedal-head">
                  <button className="st-pedal-sw" aria-pressed={on} title={on ? `Bypass the ${FX_TITLES[u].toLowerCase()}` : `Switch the ${FX_TITLES[u].toLowerCase()} on`}
                    onClick={() => onChange(`${on ? 'Bypass' : 'Engage'} ${FX_TITLES[u]}`, { [`fx.${u}.on`]: on ? 0 : 1 })}>
                    <i className="st-led" />
                  </button>
                  <b title={FX_HELP[u]}>{FX_TITLES[u]}</b>
                  <button className="st-icon-btn" title={`Remove the ${FX_TITLES[u].toLowerCase()} from the board`} onClick={() => remove(u)}><X size={12} /></button>
                </div>
                <div className="st-pedal-ctls">
                  {SPECS.get(u)!.map((s) => (
                    <ParamControl key={s.key} spec={s} value={P[s.key]} size={30}
                      onSet={(v) => onChange(`${FX_TITLES[u]}: ${s.label}`, { [s.key]: v }, s.key)} onReset={() => onReset(s.key)} />
                  ))}
                </div>
              </div>
            </div>
          );
        })}
        {free.length > 0 && (
          <label className="st-pb-add" title="Add an effect to the board (it goes to its place in the chain)">
            <Plus size={13} />
            <select value="" aria-label="Add an effect" onChange={(e) => { const u = e.target.value as FxUnit; if (u) onChange(`Add ${FX_TITLES[u]}`, { [`fx.${u}.on`]: 1 }); }}>
              <option value="">Add effect…</option>
              {free.map((u) => <option key={u} value={u}>{FX_TITLES[u]}</option>)}
            </select>
          </label>
        )}
      </div>
    </section>
  );
}
