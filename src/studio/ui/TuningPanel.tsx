// Tuning (FEATURES.md F15.1): how the project's swaras are tuned. Equal temperament, just intonation worked out for the
// raga, the scale's own cents (maqam quarter tones, gamelan), or cents set by hand; each swara can be heard against a
// held Sa, and the scale can be compared with equal temperament.
import { Play, X } from 'lucide-react';
import { getRaga } from '../../theory/ragas';
import { centsText, justFor, MAX_OFFSET, tuningTable, type Tuning, type TuningMode } from '../../theory/tuning';
import { useStore } from '../../state/store';
import { Term } from '../../ui/Help';
import { studioEngine } from '../engine';
import { getPreset, presetPatch } from '../instruments/presets';
import { newTrack, type Project, type StudioNote, type Track } from '../model';
import { useStudio } from '../store';
import { tuningModeOf, withTuning } from '../tuning';

const LABEL: Record<TuningMode, string> = { equal: 'Equal', just: 'Just', scale: 'Scale’s own', custom: 'My own' };

/** A steady reed sound: held notes make the beating of an impure interval easy to hear. */
function reed(): Track {
  const preset = getPreset('ind.harmonium');
  return { ...newTrack('instrument', 'Tuning', 0), ...(preset ? { patch: presetPatch(preset) } : {}) };
}

export function TuningPanel({ project, onClose }: { project: Project; onClose: () => void }) {
  const { edit } = useStudio();
  const toast = useStore((s) => s.toast);
  const raga = getRaga(project.ragaId);
  const mode = tuningModeOf(project);
  const own: TuningMode = raga.cents ? 'scale' : 'equal';
  const table = tuningTable(raga, project.tuning);
  const ratios = new Map(justFor(raga.notes).map((s) => [s.pc, s.ratio]));
  const modes: TuningMode[] = raga.cents ? ['scale', 'equal', 'just', 'custom'] : ['equal', 'just', 'custom'];

  const choose = (m: TuningMode) => {
    if (m === mode) return;
    // going to "My own" starts from the tuning in use, so small changes are easy
    const t: Tuning | undefined = m === own ? undefined : m === 'custom'
      ? { mode: m, cents: Object.fromEntries(raga.notes.map((n) => [n, Math.round(table[n])]).filter(([, c]) => c !== 0)) }
      : { mode: m };
    edit(`Tuning: ${LABEL[m]}`, (p) => withTuning(p, t));
  };
  const setCents = (pc: number, c: number) => {
    const v = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, Math.round(c)));
    if (!Number.isFinite(v)) return;
    edit('Tune a swara', (p) => {
      const cents = { ...(p.tuning?.cents ?? {}) };
      if (v) cents[pc] = v; else delete cents[pc];
      return withTuning(p, { mode: 'custom', cents });
    }, `tune${pc}`);
  };

  const play = (notes: StudioNote[], p: Project) => studioEngine.audition(reed(), { notes }, p).catch((e: Error) => toast(e.message, 'error'));
  const hear = (pc: number) => void play([{ t: 0, d: 4, p: project.tonicMidi, v: 0.5 }, { t: 0.75, d: 3.25, p: project.tonicMidi + pc, v: 0.7 }], project);
  const hearScale = (p: Project) => {
    const path = [...raga.aro, ...raga.avaro.slice(1)];
    void play([{ t: 0, d: path.length * 0.75 + 0.5, p: p.tonicMidi, v: 0.35 }, ...path.map((s, i) => ({ t: i * 0.75, d: 0.7, p: p.tonicMidi + s, v: 0.7 }))], p);
  };

  return (
    <div className="st-pop st-tuning" role="dialog" aria-label="Tuning">
      <header>
        <b><Term k="tuning">Tuning</Term></b>
        <span className="muted">{raga.name}</span>
        <button className="st-btn" title="Close" aria-label="Close tuning" onClick={onClose}><X size={15} /></button>
      </header>
      <div className="st-segs" role="radiogroup" aria-label="Tuning system">
        {modes.map((m) => <button key={m} role="radio" aria-checked={mode === m} className={`st-chipbtn ${mode === m ? 'on' : ''}`} onClick={() => choose(m)}>{LABEL[m]}</button>)}
      </div>
      <p className="muted">
        {mode === 'equal' && <>Twelve equal steps, like a piano. {raga.cents ? 'The quarter tones of this scale are lost.' : 'This is how every project plays unless you change it.'}</>}
        {mode === 'just' && <><Term k="just-intonation">Just intonation</Term>: each swara sits on the <Term k="shruti">shruti</Term> that rings purest with the raga’s other notes.</>}
        {mode === 'scale' && <>The tuning this scale is known for, in <Term k="cents">cents</Term> from the piano’s notes.</>}
        {mode === 'custom' && <>Move each swara up or down, in <Term k="cents">cents</Term> (100 cents is one semitone).</>}
      </p>
      <table className="st-fit st-tune-table">
        <thead><tr><th>Swara</th><th>From equal</th><th>{mode === 'just' ? 'Ratio to Sa' : ''}</th><th /></tr></thead>
        <tbody>
          {raga.notes.map((n) => (
            <tr key={n}>
              <td><b>{raga.labels[n]}</b></td>
              <td>{mode === 'custom'
                ? <input type="number" aria-label={`Cents for ${raga.labels[n]}`} min={-MAX_OFFSET} max={MAX_OFFSET} step={1} value={Math.round(table[n])} onChange={(e) => setCents(n, Number(e.target.value))} />
                : <span>{centsText(table[n])} cents</span>}</td>
              <td>{mode === 'custom'
                ? <input type="range" aria-label={`Move ${raga.labels[n]}`} min={-MAX_OFFSET} max={MAX_OFFSET} step={1} value={Math.round(table[n])} onChange={(e) => setCents(n, Number(e.target.value))} />
                : mode === 'just' ? ratios.get(n)?.join('/') : <i className="st-tune-bar" style={{ ['--c' as string]: `${table[n]}%` }} />}</td>
              <td><button className="st-mini icon" aria-label={`Hear ${raga.labels[n]} against Sa`} title={`Hear ${raga.labels[n]} against a held Sa`} onClick={() => hear(n)}><Play size={12} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="st-row-btns">
        <button className="btn small" onClick={() => hearScale(project)}><Play size={14} /> Hear the scale</button>
        {mode !== 'equal' && <button className="btn small ghost" onClick={() => hearScale(withTuning(project, { mode: 'equal' }))}><Play size={14} /> Compare with equal</button>}
      </div>
      <p className="muted small">Every instrument, the bounce and the stems use this tuning. MIDI files carry it as pitch bend. Drums and recorded audio are not retuned.</p>
    </div>
  );
}
