// "Make a song" wizard: mood → raga → sound → details → a complete arranged song in one go.
import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Sparkles, Shuffle, Search, Check } from 'lucide-react';
import { useStore } from '../state/store';
import { RAGAS, RAGA_BY_ID, getRaga, type Raga } from '../theory/ragas';
import { WIZARD_MOODS, ragaFeel, type WizardMood } from '../theory/feel';
import { STYLES, STYLE_GROUPS, stylesIn, type StyleId } from '../generate/styles';
import { generateSong, paramsForStyle } from '../generate/arrange';
import { randomSeed } from '../generate/rng';
import { player } from '../engine/player';
import { NOTE_NAMES } from '../theory/swaras';
import { Modal, Seg, RagaSearch } from './kit';
import { KolamMini } from './Kolam';
import { playScale } from './actions';

type Length = 'short' | 'full' | 'loop';
type Speed = 'slow' | 'normal' | 'fast';
type Voice = 'any' | 'male' | 'female';

function suggestions(m: WizardMood): Raga[] {
  const picked = m.picks.map((id) => RAGA_BY_ID[id]).filter(Boolean);
  const extra = RAGAS.filter((r) => r.common && !picked.includes(r) && r.mood.some((x) => m.ragaMoods.includes(x)))
    .sort((a, b) => b.songs.length - a.songs.length);
  return [...picked, ...extra].slice(0, 9);
}

export function SongWizard() {
  const open = useStore((s) => s.wizardOpen);
  const setOpen = useStore((s) => s.setWizardOpen);
  const store = useStore();
  const [step, setStep] = useState(0);
  const [mood, setMood] = useState<WizardMood | null>(null);
  const [ragaId, setRagaId] = useState<string | null>(null);
  const [styleId, setStyleId] = useState<StyleId | null>(null);
  const [length, setLength] = useState<Length>('full');
  const [speed, setSpeed] = useState<Speed>('normal');
  const [voice, setVoice] = useState<Voice>('any');
  const [title, setTitle] = useState('');
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (open) { setStep(0); setMood(null); setRagaId(null); setStyleId(null); setTitle(''); }
  }, [open]);

  const sugg = useMemo(() => (mood ? suggestions(mood) : []), [mood]);
  if (!open) return null;
  const close = () => { setOpen(false); };
  const raga = ragaId ? getRaga(ragaId) : null;

  const chooseMood = (m: WizardMood) => {
    setMood(m);
    setRagaId(null);
    setStyleId(m.styles[0] as StyleId);
    setStep(1);
  };

  const make = () => {
    if (!raga || !styleId) return;
    const st = STYLES[styleId];
    const [lo, hi, mid] = st.bpm;
    const bpm = speed === 'slow' ? Math.max(40, Math.round(lo * 0.95)) : speed === 'fast' ? Math.min(220, Math.round(hi)) : mid;
    const tonic = voice === 'male' ? { pc: 1, oct: 3 } : voice === 'female' ? { pc: 8, oct: 3 } : { pc: store.tonicPc, oct: store.tonicOctave };
    const name = title.trim() || `${mood ? mood.name + ' ' : ''}${raga.name} song`;
    const params = {
      ...paramsForStyle(styleId, { ragaId: raga.id, tonicPc: tonic.pc, tonicOctave: tonic.oct, seed: randomSeed() }),
      bpm,
      structure: length === 'short' ? 'short' as const : length === 'loop' ? 'loop' as const : st.structure === 'classical' || st.structure === 'ambient' ? st.structure : 'full' as const,
      title: name,
    };
    store.setRaga(raga.id);
    store.setTonic(tonic.pc, tonic.oct);
    store.setGen(params);
    const song = generateSong(params);
    store.setSong(song, 'create');
    player.load(song);
    void player.play(0);
    store.setTab('create');
    store.toast(`“${name}” is ready and playing. Tweak anything below, or export it from the player.`, 'ok');
    close();
  };

  const stepTitles = ['1 · What feeling?', '2 · Pick a raga', '3 · Pick a sound', '4 · Final touches'];
  const canNext = step === 0 ? !!mood : step === 1 ? !!raga : step === 2 ? !!styleId : true;

  return (
    <Modal title={`Make a song — ${stepTitles[step]}`} onClose={close}>
      <div className="stack wizard">
        <div className="wiz-progress" aria-hidden="true">{stepTitles.map((_, i) => <i key={i} className={i <= step ? 'on' : ''} />)}</div>

        {step === 0 && (
          <>
            <p className="muted">How should your song feel? We will suggest ragas and sounds that match.</p>
            <div className="mood-grid">
              {WIZARD_MOODS.map((m) => (
                <button key={m.id} className={`mood-card mood-${m.id}`} aria-pressed={mood?.id === m.id} onClick={() => chooseMood(m)}>
                  <b>{m.name}</b>
                  <span>{m.hint}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {step === 1 && mood && (
          <>
            <p className="muted">These ragas suit a <b>{mood.name.toLowerCase()}</b> song. Tap ▶ to hear one, then pick it.</p>
            <div className="wiz-ragas">
              {sugg.map((r) => (
                <div key={r.id} className="wiz-raga" aria-pressed={ragaId === r.id}>
                  <button className="wiz-raga-main" onClick={() => setRagaId(r.id)}>
                    <KolamMini raga={r} size={44} />
                    <span><b>{r.name}</b><span className="feel">{ragaFeel(r).tagline}</span></span>
                    {ragaId === r.id && <Check size={18} className="wiz-check" />}
                  </button>
                  <button className="icon-btn" aria-label={`Hear ${r.name}`} onClick={() => playScale(r.id, 'both')}><Play size={16} /></button>
                </div>
              ))}
            </div>
            <div className="row">
              <button className="btn small" onClick={() => setRagaId(sugg[Math.floor(Math.random() * sugg.length)]?.id ?? 'kalyani')}><Shuffle size={14} /> Pick one for me</button>
              <button className="btn small ghost" onClick={() => setSearching(true)}><Search size={14} /> Choose any other raga</button>
              {raga && !sugg.includes(raga) && <span className="chip gold">{raga.name}</span>}
            </div>
            {raga && <p className="muted small">{ragaFeel(raga).describe}</p>}
            {searching && <RagaSearch onPick={(id) => { setRagaId(id); setSearching(false); }} onClose={() => setSearching(false)} />}
          </>
        )}

        {step === 2 && mood && (
          <>
            <p className="muted">Choose how the band sounds. <span className="chip gold">Suggested</span> styles fit your mood best.</p>
            {STYLE_GROUPS.map((g) => (
              <div key={g.id} className="stack" style={{ gap: 8 }}>
                <div className="group-head"><b>{g.name}</b><span className="muted small">{g.blurb}</span></div>
                <div className="wiz-styles">
                  {stylesIn(g.id).map((st) => (
                    <button key={st.id} className="style-card" aria-pressed={styleId === st.id} onClick={() => setStyleId(st.id)}>
                      <b>{st.name} {mood.styles.includes(st.id) && <span className="chip gold" style={{ marginLeft: 4 }}>Suggested</span>}</b>
                      <span>{st.feel}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}

        {step === 3 && raga && styleId && (
          <>
            <div className="field">
              <label htmlFor="wiz-title">Song name</label>
              <input id="wiz-title" type="text" placeholder={`${mood ? mood.name + ' ' : ''}${raga.name} song`} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="field">
              <span className="label">How long?</span>
              <Seg value={length} onChange={setLength} options={[{ v: 'short', l: 'Short' }, { v: 'full', l: 'Full song' }, { v: 'loop', l: 'Just a loop' }]} />
              <span className="muted small">Full song: intro, chorus (pallavi), instrumental breaks, two verses (charanams) and an ending. Short: one verse. Loop: the chorus only, for practice or background.</span>
            </div>
            <div className="field">
              <span className="label">How fast?</span>
              <Seg value={speed} onChange={setSpeed} options={[{ v: 'slow', l: 'Slower' }, { v: 'normal', l: 'Normal' }, { v: 'fast', l: 'Faster' }]} />
            </div>
            <div className="field">
              <span className="label">Will someone sing along?</span>
              <Seg value={voice} onChange={setVoice} options={[{ v: 'any', l: `No / keep Sa ${NOTE_NAMES[store.tonicPc]}` }, { v: 'male', l: 'Male voice (Sa C#)' }, { v: 'female', l: 'Female voice (Sa G#)' }]} />
              <span className="muted small">Sets the home note (Sa) so the melody sits in a comfortable range.</span>
            </div>
            <div className="panel flat summary">
              <b>Your song:</b> {mood?.name} · {raga.name} ({ragaFeel(raga).tagline.toLowerCase()}) · {STYLES[styleId].name}
            </div>
          </>
        )}

        <div className="intro-nav">
          <span className="muted small">Step {step + 1} of 4</span>
          <div className="row">
            {step > 0 && <button className="btn ghost" onClick={() => setStep(step - 1)}><ChevronLeft size={16} /> Back</button>}
            {step < 3 ? (
              <button className="btn primary" disabled={!canNext} onClick={() => setStep(step + 1)}>Next <ChevronRight size={16} /></button>
            ) : (
              <button className="btn primary big" onClick={make}><Sparkles size={18} /> Make my song</button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
