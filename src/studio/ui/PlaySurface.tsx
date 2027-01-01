// The play surface (Phase 17, FEATURES.md F17.5): pads, keys and strings with the notes of the raga and no others, for
// fingers, the mouse and the computer keyboard. What a finger does is in hands.ts, recording and settings are in
// surfaceStore.ts, and which swara is where in src/studio/surface.ts.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Circle, History, Maximize2, Minimize2, Minus, Pause, Play, Plus, SlidersHorizontal, Square, Undo2 } from 'lucide-react';
import { useStore } from '../../state/store';
import { getRaga, swaraName } from '../../theory/ragas';
import { Term } from '../../ui/Help';
import { Swara } from '../../ui/kit';
import { studioEngine } from '../engine';
import { rangeOf } from '../instruments/pick';
import { getPreset, presetPatch } from '../instruments/presets';
import { newTrack, type Project, type Track } from '../model';
import { useStudio, type Snap } from '../store';
import { drumPads, drumRows, layOut, octaveFor, STROKE_SETS, strokeSetOf, type Layout, type Row, type Spot } from '../surface';
import { canBend, hasVibrato, prepareTouch } from '../touch';
import { Hands, LETTER_KEYS, lettersOf, type Board } from './hands';
import { useEngineState } from './hooks';
import { useUserLookup } from './sounds';
import { FIXED, keepTouches, openSurface, playable, recordTouches, setSurface, stage, surfaceTrack, useSurface, type SurfaceSettings } from './surfaceStore';
import './surface.css';

const LAYOUTS: [Layout, string, string][] = [
  ['pads', 'Pads', 'A row of pads for each octave, the lowest at the bottom'],
  ['keys', 'Keys', 'Keys over two octaves, without the notes that are not in the raga'],
  ['glide', 'Glide', 'Strings: the pitch follows the finger, as on a veena or a violin'],
];
const LOUDNESS: [SurfaceSettings['strength'], string][] = [['place', 'the lower the louder'], ['soft', 'always soft'], ['medium', 'always medium'], ['loud', 'always loud']];
const SLIDES: [SurfaceSettings['slides'], string][] = [['auto', 'as the instrument'], ['bend', 'glides'], ['new', 'plays a new note']];
const GRIDS: [Snap, string][] = [['off', 'as played'], ['beat', 'on the beat'], ['1/2', 'on 1/2 beats'], ['1/4', 'on 1/4 beats'], ['1/8', 'on 1/8 beats'], ['1/3', 'on 1/3 beats (tisra)'], ['1/6', 'on 1/6 beats (tisra x2)']];
/** Velocities at which a surface that is played louder and softer needs its sounds, the most used first. */
const STRENGTHS = [0.65, 0.95, 0.35, 0.5, 0.8];

/** A labelled select. It gives the keyboard back once something is chosen: the letters may be playing. */
function Choice<T extends string>({ label, title, value, options, onPick, look }: { label: string; title?: string; value: T; options: [T, string][]; onPick: (v: T) => void; look?: string }) {
  return (
    <label className={`st-inline ${look ?? ''}`} title={title}><span className="st-sf-word">{label}</span>
      <select value={value} aria-label={label} onChange={(e) => { onPick(e.target.value as T); e.target.blur(); }}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
}

interface FieldProps { rows: Row[]; layout: Layout; ragaId: string; tonicMidi: number; letters: boolean; fixed: number | null; magnet: number; sways: boolean }

/** What is touched. It is drawn when something else is to be shown on it; the fingers are drawn by Hands. */
const Field = memo(function Field({ rows, layout, ragaId, tonicMidi, letters, fixed, magnet, sways }: FieldProps) {
  const settings = useStore((s) => s.settings), raga = getRaga(ragaId);
  const field = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), hands = useRef<Hands | null>(null);
  const names = useMemo(() => lettersOf(rows), [rows]);

  useLayoutEffect(() => {
    const h = new Hands(field.current!, canvas.current!, stage), off = () => h.letGo();
    hands.current = h;
    window.addEventListener('blur', off);
    document.addEventListener('visibilitychange', off);
    return () => { window.removeEventListener('blur', off); document.removeEventListener('visibilitychange', off); h.dispose(); hands.current = null; };
  }, []);
  const board = useMemo<Board>(() => ({
    rows, fixed, magnet, sways, trails: settings.motion && !matchMedia('(prefers-reduced-motion: reduce)').matches,
    nameOf: (s: Spot) => swaraName(getRaga(ragaId), s.p - tonicMidi, settings),
  }), [rows, fixed, magnet, sways, settings, ragaId, tonicMidi]);
  useLayoutEffect(() => hands.current?.show(board), [board]);

  // the letter rows play while the switch is on; then none of those keys reaches the shortcuts of the Studio or the app
  useEffect(() => {
    if (!letters) return;
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null, i = names.findIndex((n) => n.code === e.code);
      if (!LETTER_KEYS.has(e.code) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.modal-back')) return;
      if (el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) return;
      e.preventDefault();
      e.stopPropagation();
      if (i >= 0 && !e.repeat) hands.current?.pressCell(-1 - i, names[i].cell);
    };
    const up = (e: KeyboardEvent) => { const i = names.findIndex((n) => n.code === e.code); if (i >= 0) hands.current?.lift(-1 - i); };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => { window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true); };
  }, [letters, names]);

  const press = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is gone already */ }
    hands.current?.press(e.pointerId, e.clientX, e.clientY, e.pointerType === 'touch', Math.max(0, Math.min(0.1, (performance.now() - e.timeStamp) / 1000)));
  };
  const lift = (e: PointerEvent) => hands.current?.lift(e.pointerId);

  const key = (cell: string) => (letters ? names.find((n) => n.cell === cell)?.letter : undefined);
  // (a cell keeps its element whatever it shows: Hands has lit the cell, not the swara)
  const swara = (s: Spot, r: number, c: number, look: string, style?: CSSProperties): ReactNode => {
    const pitch = s.p - tonicMidi, octave = Math.floor(pitch / 12), letter = key(`${r}:${c}`);
    return (
      <div key={c} role="button" data-c={`${r}:${c}`} style={style} className={`${look}${s.pc === 0 ? ' sa' : s.pc === 7 ? ' pa' : ''}`}
        aria-label={`${swaraName(raga, pitch, settings)}${octave ? `, octave ${octave > 0 ? '+' : ''}${octave}` : ''}`}>
        <Swara raga={raga} pitch={pitch} />
        {s.way && <i className="st-sf-way" title={s.way === 'up' ? `${raga.name} has this swara only on the way up` : `${raga.name} has this swara only on the way down`}>{s.way === 'up' ? '↑' : '↓'}</i>}
        {letter && <kbd aria-hidden="true">{letter}</kbd>}
      </div>
    );
  };
  return (
    <div ref={field} className={`st-sf-field ${'pads' in (rows[0] ?? {}) ? 'kit' : layout}`} role="group" aria-label={`Play surface: ${raga.name}`}
      onPointerDown={press} onPointerMove={(e) => hands.current?.move(e.pointerId, e.clientX, e.clientY)} onPointerUp={lift} onPointerCancel={lift}
      onLostPointerCapture={(e) => { if (e.target === e.currentTarget) lift(e); }} onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => { // a screen reader presses a pad without a pointer
        const cell = e.detail ? undefined : (e.target as HTMLElement).closest<HTMLElement>('[data-c]')?.dataset.c;
        if (cell) { hands.current?.pressCell(-100, cell); setTimeout(() => hands.current?.lift(-100), 400); }
      }}>
      {rows.map((row, r) => ('strip' in row ? (
        <div key={r} className="st-sf-strip">{row.strip.frets.map((s, c) => swara(s, r, c, 'st-sf-fret', { left: `${((s.m - row.strip.lo) / (row.strip.hi - row.strip.lo)) * 100}%` }))}</div>
      ) : (
        <div key={r} className="st-sf-row">
          {'spots' in row ? row.spots.map((s, c) => swara(s, r, c, 'st-sf-pad')) : row.pads.map((d, c) => (d ? (
            <div key={c} role="button" data-c={`${r}:${c}`} className={`st-sf-pad ${d.family ?? ''}`} aria-label={d.name}><span>{d.name}</span>{key(`${r}:${c}`) && <kbd aria-hidden="true">{key(`${r}:${c}`)}</kbd>}</div>
          ) : <div key={c} className="st-sf-gap" />))}
        </div>
      )))}
      <canvas ref={canvas} aria-hidden="true" />
    </div>
  );
});

function Surface({ project, track }: { project: Project; track: Track }) {
  const s = useSurface(), lookup = useUserLookup(), { playing } = useEngineState();
  const undoable = useStudio((x) => x.past.length > 0);
  const area = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [busy, setBusy] = useState<[number, number] | null>(null);
  const [options, setOptions] = useState(false);
  const { ragaId, tuning, tonicMidi } = project, { patch, kind, instrument } = track;
  const drums = kind === 'drums', classic = drums && !patch;

  useLayoutEffect(() => {
    const look = () => { const { clientWidth: w, clientHeight: h } = area.current!; setSize((was) => (was.w === w && was.h === h ? was : { w, h })); };
    const seen = new ResizeObserver(look);
    seen.observe(area.current!);
    look();
    return () => seen.disconnect();
  }, []);

  const scale = useMemo(() => ({ ragaId, tuning, tonicMidi }), [ragaId, tuning, tonicMidi]);
  const by = s.shift[track.id] ?? 0, octaveAt = (n: number) => octaveFor(scale, s.layout, rangeOf(track, lookup), n, size.h);
  const move = (n: number) => useSurface.setState({ shift: { ...s.shift, [track.id]: n } });
  const octave = octaveAt(by), set = classic ? s.strokes[track.id] ?? strokeSetOf(track) : '';
  const rows = useMemo(() => (!size.w || !size.h ? [] : drums ? drumRows(drumPads({ patch }, set), size.w, size.h) : layOut(scale, s.layout, octave, size.w, size.h)), [drums, patch, set, scale, s.layout, octave, size]);

  // the sounds of everything on the surface are made before it is touched
  useEffect(() => {
    if (!rows.length) return;
    const signal = { cancelled: false }, v = FIXED[s.strength];
    const notes = rows.flatMap((r) => ('spots' in r ? r.spots : 'strip' in r ? r.strip.frets : [])).map((x) => x.p);
    const pads = rows.flatMap((r) => ('pads' in r ? r.pads : [])).flatMap((d) => (d ? [d.id] : []));
    const show = (b: [number, number] | null) => { if (!signal.cancelled) setBusy(b); };
    prepareTouch({ tonicMidi }, { patch, kind, instrument }, { notes: [...new Set(notes)], pads }, v === null ? STRENGTHS : [v], (done, total) => show(done < total ? [done, total] : null), signal)
      .catch(() => { /* a sound that cannot be made stays silent, as in the song */ }).finally(() => show(null));
    return () => { signal.cancelled = true; };
  }, [rows, patch, kind, instrument, tonicMidi, s.strength]);

  // Escape closes the options, then leaves the full screen
  useEffect(() => {
    if (!s.fill && !options) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.modal-back')) return;
      e.stopPropagation();
      if (options) setOptions(false); else useSurface.setState({ fill: false });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [s.fill, options]);

  const bends = canBend(track), sways = !drums && hasVibrato(patch);
  const silent = track.mix.mute || (!track.mix.solo && project.tracks.some((t) => t.mix.solo));
  const oneWay = rows.some((r) => ('spots' in r ? r.spots : 'strip' in r ? r.strip.frets : []).some((x) => x.way));
  const says = busy ? `Preparing the sound ${busy[0]}/${busy[1]}`
    : s.rec === 'on' ? `Recording into ${track.name}. Press Stop, or stop the song, to write it.`
      : s.rec === 'starting' ? 'The song is about to start'
        : silent ? 'While the song plays you will not hear this track: it is muted, or another one is soloed.'
          : !drums && !bends ? 'This sound holds one pitch for each note: a slide plays the next swara.'
            : drums ? 'Tap the pads, with several fingers if you like.'
              : `${s.layout === 'glide' ? 'Move along a string' : 'Slide to the next swara'} for a gamaka${sways ? ', up or down for vibrato' : ''}.${oneWay ? ' ↑ only on the way up, ↓ only on the way down.' : ''}`;

  return (
    <div className={`st-surf${s.fill ? ' fill' : ''}`} {...(s.fill ? { role: 'dialog', 'aria-modal': true, 'aria-label': 'Play surface' } : {})}>
      <div className="st-sf-bar">
        <Choice look="st-sf-track" label="Track" value={track.id} options={playable(project).map((t) => [t.id, t.name])} onPick={(id) => useStudio.getState().select(id)} />
        <div className="st-sf-tools">
          {classic && <Choice label="Strokes" title="Strokes of the classic percussion" value={set} options={Object.keys(STROKE_SETS).map((k) => [k, k])} onPick={(k) => useSurface.setState({ strokes: { ...s.strokes, [track.id]: k } })} />}
          {!drums && <>
            <span className="st-seg" role="group" aria-label="Layout">
              {LAYOUTS.map(([id, name, plain]) => <button key={id} className={`st-mini${s.layout === id ? ' on' : ''}`} aria-pressed={s.layout === id} title={plain} onClick={() => setSurface({ layout: id })}>{name}</button>)}
            </span>
            <span className="st-inline" role="group" aria-label="Octave"><span className="st-sf-word">Octave</span>
              <button className="st-mini" aria-label="An octave lower" title="An octave lower" disabled={octaveAt(by - 1) === octave} onClick={() => move(by - 1)}><Minus size={13} /></button>
              <b className="st-sf-num">{by > 0 ? `+${by}` : by}</b>
              <button className="st-mini" aria-label="An octave higher" title="An octave higher" disabled={octaveAt(by + 1) === octave} onClick={() => move(by + 1)}><Plus size={13} /></button>
            </span>
            {s.layout === 'glide' && (
              <label className="st-inline" title="How firmly a swara holds the finger. Loose: the pitch is exactly under it, as on a bare string. Tight: it stays on the swara until the finger is well on its way.">Magnet
                <input type="range" min={0} max={1} step={0.05} value={s.magnet} aria-label="Magnet, loose to tight" onChange={(e) => setSurface({ magnet: Number(e.target.value) })} />
              </label>
            )}
          </>}
        </div>
        <div className="st-sf-acts">
          <div className="st-popwrap">
            <button className={`st-mini${options ? ' on' : ''}`} aria-expanded={options} title="How it plays, and what is written" aria-label="Options" onClick={() => setOptions(!options)}><SlidersHorizontal size={14} /></button>
            {options && (
              <div className="st-pop st-sf-pop">
                <h4>How it plays</h4>
                <Choice label="Loudness" value={s.strength} options={LOUDNESS} onPick={(strength) => setSurface({ strength })} />
                {!drums && bends && s.layout !== 'glide' && <Choice label="A slide to another swara" title="Pianos, organs and bells play each note of a run by itself. Other instruments glide." value={s.slides} options={SLIDES} onPick={(slides) => setSurface({ slides })} />}
                <label className="st-check"><input type="checkbox" checked={s.letters} onChange={(e) => { useSurface.setState({ letters: e.target.checked }); e.target.blur(); }} /> Play with the letters of the computer keyboard</label>
                <h4>What is written</h4>
                <Choice label="Notes start" title="Where recorded and kept notes start: as you played them, or on the nearest step" value={s.grid} options={GRIDS} onPick={(grid) => setSurface({ grid })} />
                {!drums && bends && <Choice label="A slide becomes" title="One note keeps the slide as its gamaka. A note for each swara you held is easier to read and to edit." value={s.each ? 'each' : 'one'} options={[['one', 'one note'], ['each', 'a note each']]} onPick={(v) => setSurface({ each: v === 'each' })} />}
              </div>
            )}
          </div>
          {s.fill && <>
            <button className="st-mini" title={playing ? 'Pause (Space)' : 'Play (Space)'} aria-label={playing ? 'Pause' : 'Play'} onClick={() => { if (playing) studioEngine.pause(); else void studioEngine.play(); }}>{playing ? <Pause size={15} /> : <Play size={15} />}</button>
            <button className="st-mini" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!undoable} onClick={() => useStudio.getState().undo()}><Undo2 size={15} /></button>
          </>}
          <button className={`st-mini st-sf-rec${s.rec === 'on' ? ' on' : ''}`} disabled={s.rec === 'starting'} aria-pressed={s.rec === 'on'} title={s.rec === 'on' ? 'Stop recording and write what you played into the track' : 'Record what you play into the track. The song starts with it.'} onClick={() => void recordTouches()}>
            {s.rec === 'on' ? <Square size={12} fill="currentColor" /> : <Circle size={13} fill="currentColor" />}<span>{s.rec === 'on' ? 'Stop' : 'Record'}</span>
          </button>
          <button className="st-mini" disabled={!s.played || s.rec !== 'off'} title="Make a region of the last phrase you played: where you played it if the song ran, else at the playhead" onClick={() => void keepTouches()}><History size={14} /><span>Keep what I played</span></button>
          <button className="st-mini" title={s.fill ? 'Back to the Studio (Escape)' : 'Fill the screen'} aria-label={s.fill ? 'Back to the Studio' : 'Fill the screen'} onClick={() => useSurface.setState({ fill: !s.fill })}>{s.fill ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
        </div>
      </div>
      <p className="st-sf-says" role="status">{says}</p>
      <div ref={area} className="st-sf-area" onPointerDownCapture={() => { if (options) setOptions(false); }} style={{ ['--u' as string]: `${Math.min(size.h / Math.max(1, rows.length), size.w / Math.max(1, ...rows.map((r) => ('spots' in r ? r.spots.length : 'strip' in r ? r.strip.frets.length : r.pads.length))))}px` }}>
        <Field rows={rows} layout={s.layout} ragaId={ragaId} tonicMidi={tonicMidi} letters={s.letters} fixed={FIXED[s.strength]} magnet={s.magnet} sways={sways} />
      </div>
    </div>
  );
}

export function PlaySurface() {
  const project = useStudio((s) => s.project), selected = useStudio((s) => s.selTrack), fill = useSurface((s) => s.fill);
  const track = surfaceTrack(project, selected);
  useEffect(openSurface, []);
  // a phone on its side has no room for anything else: there it fills the screen by itself
  useEffect(() => {
    const low = matchMedia('(max-height: 480px)'), look = () => { if (low.matches) useSurface.setState({ fill: true }); };
    look();
    low.addEventListener('change', look);
    return () => low.removeEventListener('change', look);
  }, []);
  if (!track) {
    const add = () => {
      const t = { ...newTrack('instrument', 'Veena', project.tracks.length, 'veena'), patch: presetPatch(getPreset('ind.veena')!) };
      useStudio.getState().edit('Add instrument track', (p) => ({ ...p, tracks: [...p.tracks, t] }));
      useStudio.getState().select(t.id);
    };
    return <div className="st-surf"><p className="st-sf-none">The <Term k="play-surface">play surface</Term> plays an instrument or drum track, and this project has none yet. <button className="st-mini" onClick={add}><Plus size={13} /> Add a veena</button></p></div>;
  }
  const surface = <Surface project={project} track={track} />;
  // in the body, so that nothing of the app is above it
  return fill ? createPortal(<div className="studio st-dialogs">{surface}</div>, document.body) : surface;
}
