import { useMemo, useRef, useState } from 'react';
import { Play, Square, Sparkles, Delete, CornerDownLeft, BookTemplate, Upload, FileMusic, Eraser } from 'lucide-react';
import { useStore } from '../state/store';
import { getRaga } from '../theory/ragas';
import { Grammar } from '../generate/grammar';
import { parseNotation, formatNotation, pickUnit } from '../generate/notation';
import { arrangeMelody } from '../generate/arrange';
import { makeLine } from '../generate/melody';
import { Rng, randomSeed } from '../generate/rng';
import { TALAS, KITS, lineBeatsFor, type Kit } from '../generate/rhythm';
import { STYLES, STYLE_GROUPS, stylesIn, type StyleId } from '../generate/styles';
import { player } from '../engine/player';
import { unlockAudio } from '../engine/context';
import { getInstrument } from '../engine/voices';
import { noiseBuffer } from '../engine/graph';
import { midiToHz, swaraText } from '../theory/swaras';
import { labelFor } from '../theory/ragas';
import type { NoteEv } from '../generate/types';
import { RagaPicker, TonicPicker, Seg, Slider, Select, Toggle } from './kit';
import { openProject } from './actions';
import { ScreenTips, Term } from './Help';
import { ragaFeel } from '../theory/feel';

export function ComposeView() {
  const store = useStore();
  const { compose, gen, settings } = store;
  const raga = getRaga(store.ragaId);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [octave, setOctave] = useState(0);
  const [dur, setDur] = useState<'half' | 'one' | 'two'>('one');
  const g = useMemo(() => new Grammar(raga, -24, 36), [raga]);
  const parsed = useMemo(() => parseNotation(compose.text, g, compose.unit), [compose.text, g, compose.unit]);
  const tala = TALAS[gen.tala] ?? TALAS.adi;
  const playingCompose = player.playing && store.songSource === 'compose';

  const setText = (text: string) => store.setCompose({ text });

  const insert = (tok: string) => {
    const ta = taRef.current;
    const text = compose.text;
    const s = ta ? ta.selectionStart : text.length;
    const e = ta ? ta.selectionEnd : text.length;
    const before = text.slice(0, s);
    const pad = before.length && !/[\s(]$/.test(before) && tok !== ',' && tok !== ';' ? ' ' : '';
    const next = before + pad + tok + text.slice(e);
    setText(next);
    const caret = s + pad.length + tok.length;
    requestAnimationFrame(() => { if (ta) { ta.focus(); ta.setSelectionRange(caret, caret); } });
  };

  const backspace = () => {
    const ta = taRef.current;
    const text = compose.text;
    const s = ta ? ta.selectionStart : text.length;
    const e = ta ? ta.selectionEnd : text.length;
    if (s !== e) { setText(text.slice(0, s) + text.slice(e)); return; }
    const m = text.slice(0, s).match(/(\S+\s*)$/);
    const cut = m ? m[1].length : 1;
    setText(text.slice(0, s - cut) + text.slice(s));
    requestAnimationFrame(() => { if (ta) { ta.focus(); ta.setSelectionRange(s - cut, s - cut); } });
  };

  const preview = async (p: number) => {
    const ctx = await unlockAudio();
    const inst = getInstrument(gen.instruments.lead);
    const out = ctx.createGain();
    out.gain.value = 0.8;
    out.connect(ctx.destination);
    inst.play({ ctx, out, noise: noiseBuffer(ctx) }, { t: ctx.currentTime + 0.01, dur: 0.45, freq: midiToHz(12 * (store.tonicOctave + 1) + store.tonicPc + p + inst.octave), vel: 0.8, curve: null });
    setTimeout(() => out.disconnect(), 2500);
  };

  const keyToken = (p: number) => {
    const pc = ((p % 12) + 12) % 12;
    const label = labelFor(raga, pc);
    const letter = label[0];
    const needVariant = Object.values(raga.labels).filter((l) => l[0] === letter).length > 1;
    let tok = letter + (needVariant && label.length > 1 ? label[1] : '');
    const oct = Math.floor(p / 12);
    if (oct > 0) tok += "'".repeat(oct);
    if (oct < 0) tok += '.'.repeat(-oct);
    if (dur === 'two') tok += ',';
    if (dur === 'half') tok = `(${tok})`;
    return tok;
  };

  const play = async () => {
    if (playingCompose) { player.stop(); return; }
    if (!parsed.notes.length) { store.toast('Write a few swaras first, or tap the keys below.', 'error'); return; }
    await unlockAudio();
    const song = arrangeMelody(parsed.notes, parsed.sections, { ...gen, title: undefined, ragaId: raga.id, tonicPc: store.tonicPc, tonicOctave: store.tonicOctave }, compose.loops);
    store.setSong(song, 'compose');
    player.load(song);
    void player.play(0);
  };

  const continueAI = () => {
    const rng = new Rng(randomSeed());
    const gg = new Grammar(raga, -5, 15);
    const last = parsed.notes[parsed.notes.length - 1];
    const start = last ? (rng.chance(0.5) ? gg.up(gg.nearestNote(last.p)) : gg.down(gg.nearestNote(last.p))) : 0;
    const L = lineBeatsFor(tala);
    const line = makeLine(gg, rng, L, gen.density, { start: gg.isNote(start) ? start : 0, target: rng.pick([0, gg.nearestNote(7), 12]), contour: rng.pick(['arch', 'wave', 'fall', 'rise'] as const), peak: 12 }, 0.8);
    const unit = Math.min(compose.unit, pickUnit(line));
    let base = compose.text.trimEnd();
    if (unit < compose.unit && parsed.notes.length) {
      base = formatNotation(parsed.notes, raga, tala.beats, tala.bar, parsed.sections.map((s) => ({ name: s.name, kind: 'composed' as const, start: s.start, end: s.start })), unit).text;
    }
    const txt = formatNotation(line, raga, tala.beats, tala.bar, [], unit).text;
    store.setCompose({ text: (base ? base + '\n' : '') + txt, unit });
  };

  const template = (kind: string) => {
    if (kind === 'sarali') {
      const up = raga.aro.map((p) => keyTokenPlain(raga, p)).join(' ');
      const dn = raga.avaro.map((p) => keyTokenPlain(raga, p)).join(' ');
      store.setCompose({ text: `# Arohanam\n${up} ||\n# Avarohanam\n${dn} ||`, unit: 0.5 });
    } else if (kind === 'phrases') {
      if (!raga.phrases.length) { store.toast(`No signature phrases stored for ${raga.name} yet. Try "Continue with AI".`, 'info'); return; }
      store.setCompose({ text: `# ${raga.name} phrases\n` + raga.phrases.map((p) => `${p} ;`).join(' |\n') + ' ||', unit: 0.5 });
    } else if (kind === 'song') {
      writeWholeSong();
    } else if (kind === 'blank') {
      store.setCompose({ text: '# Pallavi\n\n# Anupallavi\n\n# Charanam\n', unit: 0.5 });
    } else if (kind === 'pallavi') {
      const rng = new Rng(randomSeed());
      const gg = new Grammar(raga, -5, 15);
      const L = lineBeatsFor(tala);
      const lines = [0, 1, 2, 3].map((i) => makeLine(gg, rng, L, gen.density, { start: i === 2 ? gg.nearestNote(7) : 0, target: i === 3 ? 0 : rng.pick([0, gg.nearestNote(7)]), contour: i === 2 ? 'arch' : 'wave', peak: i === 2 ? 14 : 9 }, 0.8));
      const notes = lines.flatMap((ln, i) => ln.map((n) => ({ ...n, t: n.t + i * L })));
      const f = formatNotation(notes, raga, tala.beats, tala.bar, [{ name: 'Pallavi', kind: 'composed', start: 0, end: 4 * L }]);
      store.setCompose({ text: f.text, unit: f.unit });
    }
  };

  /** A complete song skeleton (pallavi, anupallavi, charanam, pallavi again) that the user then edits. */
  const writeWholeSong = () => {
    const rng = new Rng(randomSeed());
    const gg = new Grammar(raga, -5, 17);
    const L = lineBeatsFor(tala);
    const d = Math.max(0.55, gen.density);
    const mk = (o: Parameters<typeof makeLine>[4], dens = d) => makeLine(gg, rng, L, dens, o, 0.8);
    const P = [
      mk({ start: 0, target: rng.pick([0, gg.nearestNote(7)]), contour: 'wave', peak: 9 }),
      mk({ start: gg.nearestNote(4), target: gg.nearestNote(7), contour: 'arch', peak: 10 }),
      mk({ start: gg.nearestNote(7), target: gg.nearestNote(7), contour: 'arch', peak: 14 }),
      mk({ start: gg.nearestNote(7), target: 0, contour: 'fall', peak: 10 }),
    ];
    const A = [
      mk({ start: gg.nearestNote(7), target: 12, contour: 'rise', peak: 15, low: 5 }),
      mk({ start: 12, target: gg.nearestNote(7), contour: 'arch', peak: 16, low: 5 }),
    ];
    const C = [
      mk({ start: gg.nearestNote(7), target: gg.nearestNote(7), contour: 'wave', peak: 12, low: 2 }),
      mk({ start: gg.nearestNote(5), target: gg.nearestNote(7), contour: 'arch', peak: 12, low: 2 }),
      mk({ start: 12, target: gg.nearestNote(9), contour: 'arch', peak: 16, low: 5 }, Math.min(1, d + 0.1)),
      mk({ start: gg.nearestNote(7), target: 0, contour: 'fall', peak: 12 }),
    ];
    const parts: [string, typeof P][] = [['Pallavi', P], ['Anupallavi', A], ['Charanam', C], ['Pallavi', P.slice(0, 2)]];
    const notes: NoteEv[] = [];
    const sections: { name: string; kind: 'composed'; start: number; end: number }[] = [];
    let t = 0;
    for (const [name, lines] of parts) {
      sections.push({ name, kind: 'composed', start: t, end: t + lines.length * L });
      for (const ln of lines) { for (const n of ln) notes.push({ ...n, t: n.t + t }); t += L; }
    }
    const f = formatNotation(notes, raga, tala.beats, tala.bar, sections);
    store.setCompose({ text: f.text, unit: f.unit, loops: 1 });
    store.toast('A full song (pallavi, anupallavi, charanam) is written. Press Play, then change any notes you like.', 'ok');
  };

  const keys = raga.notes.map((pc) => pc + 12 * octave).concat(octave < 1 ? [12 + 12 * octave] : []);

  return (
    <div className="stack">
      <div>
        <h1>Compose</h1>
        <p className="lede">Write your own tune with notes (swaras) — type them or tap the keys — and SwaraSense plays it with a full band in any style.</p>
      </div>

      <ScreenTips id="compose" steps={[
        <>In a hurry? Press <b>Write a whole song for me</b> — you get a complete pallavi, anupallavi and charanam to play with.</>,
        <>Or tap the <b>note keys</b> below. Only notes that belong to the raga are shown, so it always sounds right.</>,
        <>Press <b>Play with band</b> to hear it with drums, chords and drone. <b>Continue with AI</b> adds the next line for you.</>,
        <>Lines starting with <span className="kbd">#</span> name the parts of your song, e.g. <span className="kbd"># Charanam</span>.</>,
      ]} />

      <div className="compose-start">
        <button className="wizard-cta" onClick={writeWholeSong}>
          <FileMusic size={26} />
          <span><b>Write a whole song for me</b><span>Pallavi, anupallavi and charanam in {raga.name} — then edit any note.</span></span>
        </button>
      </div>

      <div className="panel stack">
        <div className="grid2">
          <RagaPicker value={store.ragaId} onChange={(id) => store.setRaga(id)} />
          <TonicPicker value={store.tonicPc} onChange={(pc) => store.setTonic(pc ?? 0)} octave={store.tonicOctave} onOctave={(o) => store.setTonic(store.tonicPc, o)} />
        </div>

        <div className="field">
          <label htmlFor="notation"><span>Your tune (notes) <span className="muted small">— {raga.name}: {ragaFeel(raga).tagline.toLowerCase()}</span></span></label>
          <textarea id="notation" ref={taRef} className="editor" spellCheck={false} value={compose.text} onChange={(e) => setText(e.target.value)} rows={7} />
        </div>
        <div className="row small">
          <span className="muted">{parsed.notes.length} swaras · {parsed.lengthBeats.toFixed(1)} beats ({Math.ceil(parsed.lengthBeats / tala.beats)} {tala.name} cycles)</span>
          {parsed.outside.length > 0 && <span className="chip gold">{parsed.outside.length} outside {raga.name} (anya swara)</span>}
        </div>
        {parsed.errors.slice(0, 4).map((e, i) => <p key={i} className="err">Line {e.line}, column {e.col}: {e.msg}</p>)}

        <div className="row">
          <button className="btn primary big" onClick={play}>{playingCompose ? <><Square size={18} /> Stop</> : <><Play size={18} /> Play with band</>}</button>
          <button className="btn" onClick={continueAI} title="Adds one more line that fits the raga"><Sparkles size={18} /> Continue with AI</button>
          <button className="btn ghost" onClick={() => { if (!compose.text.trim() || confirm('Clear your tune and start empty?')) template('blank'); }}><Eraser size={16} /> Start empty</button>
          <div className="field" style={{ minWidth: 190 }}>
            <select aria-label="Templates" value="" onChange={(e) => { if (e.target.value) template(e.target.value); }}>
              <option value="">More starting points…</option>
              <option value="song">A whole song (pallavi + anupallavi + charanam)</option>
              <option value="pallavi">Just a chorus (pallavi)</option>
              <option value="phrases">The raga's famous phrases</option>
              <option value="sarali">The raga's scale up and down</option>
            </select>
          </div>
          <button className="btn ghost" onClick={() => fileRef.current?.click()}><Upload size={16} /> Open project</button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try { await openProject(f); store.toast('Project opened', 'ok'); } catch (err) { store.toast(err instanceof Error ? err.message : 'Could not open file', 'error'); }
          }} />
        </div>
      </div>

      <div className="section-title"><h2>Note keys</h2><span className="muted small">Only {raga.name}'s notes · tap to hear and add</span></div>
      <div className="panel stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <Seg value={octave} onChange={setOctave} options={[{ v: -1, l: 'Low' }, { v: 0, l: 'Middle' }, { v: 1, l: 'High' }]} label="Octave" />
          <Seg value={dur} onChange={setDur} options={[{ v: 'half', l: 'Short note' }, { v: 'one', l: 'Normal' }, { v: 'two', l: 'Long note' }]} label="Length" />
        </div>
        <div className="keys">
          {keys.map((p) => (
            <button key={p} className={`key ${((p % 12) + 12) % 12 === 0 ? 'sa' : ''}`} onClick={() => { void preview(p); insert(keyToken(p)); }}>
              <span style={{ fontFamily: 'var(--display)', fontWeight: 700 }}>{swaraText(labelFor(raga, p), settings.script, true)}{p >= 12 ? '′' : p < 0 ? '.' : ''}</span>
              <small>{labelFor(raga, p)}</small>
            </button>
          ))}
          <button className="key" onClick={() => insert(',')} title="Hold the previous swara one more unit"><span>,</span><small>hold</small></button>
          <button className="key" onClick={() => insert('_')} title="Rest"><span>_</span><small>rest</small></button>
          <button className="key" onClick={() => insert('|')}><span>|</span><small>bar</small></button>
          <button className="key" onClick={() => insert('\n')} aria-label="New line"><CornerDownLeft size={20} /><small>line</small></button>
          <button className="key" onClick={backspace} aria-label="Delete"><Delete size={20} /><small>delete</small></button>
        </div>
      </div>

      <div className="section-title"><h2>Backing band</h2><span className="muted small">{STYLES[gen.style]?.feel}</span></div>
      <div className="panel stack">
        <div className="grid2">
          <div className="field">
            <label htmlFor="compose-style">Sound</label>
            <select id="compose-style" value={gen.style} onChange={(e) => { const st = STYLES[e.target.value as StyleId]; store.setGen({ style: st.id, instruments: { ...st.instruments }, kit: st.kit, harmony: st.harmony, bass: st.bass, arp: st.arp, drone: st.drone, gamakaStyle: st.gamakaStyle, reverb: st.reverb, swing: st.swing, bpm: st.bpm[2] }); }}>
              {STYLE_GROUPS.map((g) => (
                <optgroup key={g.id} label={g.name}>
                  {stylesIn(g.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <Select label="Rhythm cycle (tala)" value={gen.tala} onChange={(t) => store.setGen({ tala: t })} options={Object.values(TALAS).map((t) => ({ v: t.id, l: `${t.name} (${t.beats})` }))} />
        </div>
        <div className="grid2">
          <Slider label="Speed" value={gen.bpm} min={40} max={220} onChange={(bpm) => store.setGen({ bpm })} format={(v) => `${v} BPM`} />
          <Slider label="Play it how many times" value={compose.loops} min={1} max={8} onChange={(loops) => store.setCompose({ loops })} format={(v) => `${v}×`} />
        </div>
        <div className="grid2">
          <div className="field"><span className="label">Each note lasts</span><Seg value={compose.unit} onChange={(unit) => store.setCompose({ unit })} options={[{ v: 0.25, l: '¼ beat' }, { v: 0.5, l: '½ beat' }, { v: 1, l: '1 beat' }]} /></div>
          <Select label="Drums" value={gen.kit} onChange={(k) => store.setGen({ kit: k as Kit })} options={KITS.map((k) => ({ v: k.id, l: k.name }))} />
        </div>
        <div className="grid2">
          <div className="field"><span className="label">Harmony</span><Seg value={gen.harmony} onChange={(harmony) => store.setGen({ harmony })} options={[{ v: 'none', l: 'None' }, { v: 'drone', l: 'Drone' }, { v: 'chords', l: 'Chords' }]} /></div>
          <Slider label="Ornaments (gamaka)" value={Math.round(gen.gamaka * 100)} min={0} max={100} onChange={(v) => store.setGen({ gamaka: v / 100 })} format={(v) => `${v}%`} />
        </div>
        <Toggle label="Tanpura drone" checked={gen.drone} onChange={(drone) => store.setGen({ drone })} />
        <Toggle label="Violin shadows my melody" checked={gen.counter === 'shadow'} onChange={(v) => store.setGen({ counter: v ? 'shadow' : 'none' })} />
      </div>

      <details className="adv">
        <summary><span className="row" style={{ gap: 8 }}><BookTemplate size={18} /> How to write notes (cheat sheet)</span></summary>
        <div className="body">
          <p className="muted small">S R G M P D N are Sa Ri Ga Ma Pa Da Ni — like Do Re Mi Fa Sol La Ti. <Term k="sa">Sa</Term> is the home note.</p>
          <ul className="list-plain">
            <li><span className="kbd">S R G M P D N</span> swaras; the raga decides R1/R2 etc. Add a digit to force one: <span className="kbd">R1</span> <span className="kbd">M2</span></li>
            <li><span className="kbd">S'</span> upper octave (tara), <span className="kbd">N.</span> or <span className="kbd">.N</span> lower octave (mandra)</li>
            <li><span className="kbd">,</span> hold one more unit · <span className="kbd">;</span> hold two units · <span className="kbd">_</span> rest</li>
            <li><span className="kbd">( )</span> double speed inside the brackets, nest for four times speed</li>
            <li><span className="kbd">G~</span> oscillate (kampita) · <span className="kbd">/M</span> slide in · <span className="kbd">N^</span> flick from above (nokku) · <span className="kbd">P!</span> accent</li>
            <li><span className="kbd">#</span> starts a section name, e.g. <span className="kbd"># Charanam</span> · <span className="kbd">|</span> bar lines are only visual</li>
            <li>Tamil, Telugu, Kannada, Malayalam and Hindi swara letters work too: <span className="kbd">ஸ ரி க ம</span></li>
          </ul>
        </div>
      </details>
    </div>
  );
}

function keyTokenPlain(raga: ReturnType<typeof getRaga>, p: number): string {
  const pc = ((p % 12) + 12) % 12;
  const label = labelFor(raga, pc);
  const letter = label[0];
  const needVariant = Object.values(raga.labels).filter((l) => l[0] === letter).length > 1;
  let tok = letter + (needVariant && label.length > 1 ? label[1] : '');
  const oct = Math.floor(p / 12);
  if (oct > 0) tok += "'".repeat(oct);
  if (oct < 0) tok += '.'.repeat(-oct);
  return tok;
}

