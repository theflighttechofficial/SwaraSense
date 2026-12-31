// Chord lane above the timeline (Phase 6b): the song's chord track. Double-click to add a chord, click a chord to
// choose from raga-safe chords or hear it, drag its right edge to resize, right-click to delete, and "Suggest"
// for five whole-song progressions to audition and use.
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { Play, Sparkles, Trash2, X } from 'lucide-react';
import { HARMONY_MODES, sameChord, swaraName, westernName, type ChordEvent, type HarmonyMode } from '../../compose/chords';
import { getRaga } from '../../theory/ragas';
import { useStore } from '../../state/store';
import { auditionNotes, choicesAt, chordsOf, suggestSteps, withChords } from '../chordtrack';
import { studioEngine } from '../engine';
import { chordPrior } from '../personal';
import { newTrack, type Track } from '../model';
import { meterOf } from '../tempo';
import { snapBeat, useStudio } from '../store';
import { Term } from '../../ui/Help';

const MODE_LABEL: Record<HarmonyMode, string> = { drone: 'Drone', modal: 'Modal', film: 'Film', pop: 'Pop loop', cinematic: 'Cinematic' };

export function ChordLane({ width, zoom, beatAt }: { width: number; zoom: number; beatAt: (clientX: number) => number }) {
  const project = useStudio((s) => s.project);
  const { edit, snap } = useStudio();
  const toast = useStore((s) => s.toast);
  const chords = useMemo(() => chordsOf(project), [project]);
  const raga = getRaga(project.ragaId);
  const [mode, setMode] = useState<HarmonyMode>('film');
  const [sel, setSel] = useState<number | null>(null);
  const [variants, setVariants] = useState<ChordEvent[][] | null>(null);
  const [working, setWorking] = useState(false);
  const run = useRef(0);
  const seed = useRef(1);
  const drag = useRef<{ i: number; x0: number; chord: ChordEvent } | null>(null);

  // the sound chords are auditioned on: the project's pad track if it has one, else a plain electric piano
  const keys: Track = useMemo(() => {
    const pad = project.tracks.find((t) => t.role === 'pad' && t.kind === 'instrument');
    return pad ?? newTrack('instrument', 'Chords', 0, 'epiano');
  }, [project.tracks]);
  const hear = (cs: readonly ChordEvent[], from = 0, beats = 16) => void studioEngine.audition(keys, { notes: auditionNotes(cs, project.tonicMidi, from, beats) }, project);

  const name = (c: ChordEvent) => westernName(c, project.tonicMidi);
  const swaras = (c: ChordEvent) => swaraName(c, raga);
  const sel0 = sel !== null && sel < chords.length ? chords[sel] : null;
  const choices = useMemo(() => (sel0 ? choicesAt(project, sel0.t, sel0.d, mode) : []), [sel0, project, mode]);

  const addAt = (beat: number) => {
    const bar = meterOf(project).barAt(beat);
    if (chords.some((c) => bar.beat < c.t + c.d - 1e-6 && bar.beat + bar.beats > c.t + 1e-6)) { toast('There is already a chord there. Click it to change it, or drag its edge.', 'info'); return; }
    const best = choicesAt(project, bar.beat, bar.beats, mode)[0];
    if (!best) return;
    edit('Add chord', (p) => withChords(p, [...chordsOf(p), best]));
    setSel(chords.filter((c) => c.t < bar.beat).length);
    closeSuggest();
  };
  const replace = (i: number, c: ChordEvent) => edit('Change chord', (p) => withChords(p, chordsOf(p).map((x, k) => (k === i ? { ...c, t: x.t, d: x.d } : x))));
  const remove = (i: number) => { edit('Delete chord', (p) => withChords(p, chordsOf(p).filter((_, k) => k !== i))); setSel(null); };

  const startResize = (e: RPE, i: number) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    setSel(i);
    drag.current = { i, x0: e.clientX, chord: chords[i] };
  };
  const onMove = (e: RPE) => {
    const d = drag.current;
    if (!d) return;
    const end = snapBeat(project, d.chord.t + d.chord.d + (e.clientX - d.x0) / zoom, snap === 'off' ? 'beat' : snap);
    const next = chords[d.i + 1];
    const len = Math.max(0.5, Math.min(end, next ? next.t : Infinity) - d.chord.t);
    if (Math.abs(len - chords[d.i].d) < 1e-6) return;
    edit('Resize chord', (p) => withChords(p, chordsOf(p).map((x, k) => (k === d.i ? { ...x, d: len } : x))), `chord-resize-${d.i}`);
  };
  const onUp = () => { drag.current = null; };

  // one harmoniser run per task, so the UI thread never blocks for the whole batch (CLAUDE.md §6: no task over 50 ms)
  const suggest = () => {
    const id = ++run.current;
    const steps = suggestSteps(project, mode, seed.current, 5, chordPrior());
    seed.current += 7;
    const found: ChordEvent[][] = [];
    setVariants([]);
    setWorking(true);
    setSel(null);
    const step = () => {
      if (run.current !== id) return;
      const r = steps.next();
      if (!r.done) {
        if (r.value) { found.push(r.value); setVariants([...found]); }
        setTimeout(step, 0);
        return;
      }
      setWorking(false);
      if (!found.length) { setVariants(null); toast('No progression fits this raga in that style. Try another harmony style.', 'info'); }
    };
    setTimeout(step, 0);
  };
  const closeSuggest = () => { run.current++; setWorking(false); setVariants(null); };
  useEffect(() => () => { run.current++; }, []);

  return (
    <div className="st-chordrow" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div className="st-chordhead">
        <span className="st-chordtitle"><Term k="chord-track">Chords</Term></span>
        <select value={mode} onChange={(e) => setMode(e.target.value as HarmonyMode)} aria-label="Harmony style" title="Harmony style for suggested and added chords">
          {HARMONY_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
        </select>
        <button className="st-mini icon" onClick={suggest} aria-label="Suggest chords" title="Suggest chord progressions"><Sparkles size={13} /></button>
        {chords.length > 0 && <button className="st-mini icon" title="Clear the chord track" onClick={() => { edit('Clear chords', (p) => withChords(p, [])); setSel(null); }}><Trash2 size={13} /></button>}
        {variants && (
          <div className="st-chordsuggest" role="dialog" aria-label="Suggested progressions" aria-busy={working}>
            <div className="st-cs-head">
              <b>Suggested progressions</b> <span className="muted">({MODE_LABEL[mode]}, whole song{chordPrior() ? ', with your own chord moves' : ''})</span>
              <button className="st-mini icon" title="Close" onClick={closeSuggest}><X size={13} /></button>
            </div>
            {variants.map((v, k) => (
              <div key={k} className="st-cs-row">
                <span className="st-cs-n">{k + 1}</span>
                <span className="st-cs-names" title={v.map(name).join(' ')}>{v.slice(0, 8).map(name).join('  ')}{v.length > 8 ? ' …' : ''}</span>
                <button className="st-mini" title="Hear the first 16 beats" onClick={() => hear(v)}><Play size={12} /></button>
                <button className="st-mini" title="Use this progression as the chord track" onClick={() => { edit('Use suggested chords', (p) => withChords(p, v)); closeSuggest(); toast(`Chord track set: ${v.length} chords`, 'ok'); }}>Use</button>
              </div>
            ))}
            {working ? <span className="muted st-cs-wait">Finding progressions…</span> : <button className="st-mini" onClick={suggest}>More ideas</button>}
          </div>
        )}
      </div>
      <div className="st-chordlane" style={{ width }} onPointerDown={() => setSel(null)} onDoubleClick={(e) => addAt(beatAt(e.clientX))}
        title="Double-click to add a chord. Click a chord to change it, drag its right edge to resize, right-click to delete.">
        {chords.map((c, i) => (
          <div key={`${c.t}-${i}`} className={`st-chord ${sel === i ? 'sel' : ''} ${c.ragaSafe ? '' : 'anya'}`}
            style={{ left: c.t * zoom, width: Math.max(6, c.d * zoom) }}
            onPointerDown={(e) => { e.stopPropagation(); setSel(i); }}
            onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => { e.preventDefault(); remove(i); }}
            title={`${name(c)} · ${swaras(c)}${c.function ? ` · ${c.function}` : ''}${c.ragaSafe ? '' : ' · uses a note outside the raga'}`}>
            <b>{name(c)}</b><small>{swaras(c)}</small>
            <i className="st-chord-edge" onPointerDown={(e) => startResize(e, i)} />
          </div>
        ))}
        {sel0 && sel !== null && (
          <div className="st-chordmenu" style={{ left: Math.min(sel0.t * zoom, Math.max(0, width - 280)) }} onPointerDown={(e) => e.stopPropagation()}>
            <select aria-label="Chord" value={Math.max(0, choices.findIndex((c) => sameChord(c, sel0)))} onChange={(e) => { const c = choices[Number(e.target.value)]; if (c) { replace(sel, c); hear([{ ...c, t: 0, d: 2 }], 0, 2); } }}>
              {!choices.some((c) => sameChord(c, sel0)) && <option value={-1}>{name(sel0)} · {swaras(sel0)}</option>}
              {choices.map((c, k) => <option key={k} value={k}>{name(c)} · {swaras(c)}</option>)}
            </select>
            <button className="st-mini" title="Hear this chord" onClick={() => hear([{ ...sel0, t: 0, d: 2 }], 0, 2)}><Play size={12} /></button>
            <button className="st-mini danger" title="Delete this chord" onClick={() => remove(sel)}><Trash2 size={12} /></button>
          </div>
        )}
      </div>
    </div>
  );
}
