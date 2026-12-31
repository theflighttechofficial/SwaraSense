// "Make a song": the full production wizard (FEATURES.md F7.4). Situation -> language -> raga -> style -> form and
// length -> voice and lyric language -> a batch of ideas to compare -> arranged, mixed and mastered in the Studio.
// Every step has a default, so a first-time user reaches a mixed song in 8 taps: open, a situation, Next five times,
// and "Use and mix". The 2.0 quick song in Create stays one button away on the last steps.
import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Square, Sparkles, Shuffle, Search, Check, Wand2, SlidersHorizontal } from 'lucide-react';
import { useStore } from '../state/store';
import { RAGAS, RAGA_BY_ID, getRaga, type Raga } from '../theory/ragas';
import { WIZARD_LANGUAGES, WIZARD_MOODS, WIZARD_SCENES, ragaFeel, sceneProfiles, type WizardLanguage, type WizardMood, type WizardScene } from '../theory/feel';
import { STYLES, STYLE_GROUPS, type StyleId } from '../generate/styles';
import { generateSong, paramsForStyle } from '../generate/arrange';
import { randomSeed } from '../generate/rng';
import { PROFILES } from '../compose/styles/profiles';
import type { StyleProfile } from '../compose/styles/schema';
import { player } from '../engine/player';
import { NOTE_NAMES } from '../theory/swaras';
import { Modal, Seg, RagaSearch } from './kit';
import { KolamMini } from './Kolam';
import { MeterBars } from './RagaGuide';
import { IdeaBatchPanel } from './IdeasPanel';
import { playScale } from './actions';
import { studioEngine } from '../studio/engine';
import { useStudio } from '../studio/store';
import { applyMixStyle, MIX_STYLES, type MixStyle } from '../studio/mixpresets';
import { mixStyleFor, quickMix } from '../studio/quickmix';
import type { Project } from '../studio/model';

type Speed = 'slow' | 'normal' | 'fast';
type Voice = 'any' | 'male' | 'female';
type Lyrics = 'tamil' | 'telugu' | 'malayalam' | 'kannada' | 'hindi' | 'english' | 'none';

const WIZARD_STEPS = ['Situation', 'Language', 'Raga', 'Style', 'Form', 'Voice', 'Ideas', 'Mix'] as const;
const LYRIC_KEY = 'swarasense.lyricLanguage';

function ragaSuggestions(m: WizardMood | undefined): Raga[] {
  if (!m) return RAGAS.filter((r) => r.common).slice(0, 9);
  const picked = m.picks.map((id) => RAGA_BY_ID[id]).filter(Boolean);
  const extra = RAGAS.filter((r) => r.common && !picked.includes(r) && r.mood.some((x) => m.ragaMoods.includes(x)))
    .sort((a, b) => b.songs.length - a.songs.length);
  return [...picked, ...extra].slice(0, 9);
}

/** The raga a style plays in: the chosen one, or the style's own scale when it is written for other scales (maqam, gamelan). */
const ragaForStyle = (p: StyleProfile | undefined, chosen: Raga): Raga => (p?.scales && !p.scales.includes(chosen.id) ? getRaga(p.scales[0]) : chosen);

const PROFILE_BY_ID: Record<string, StyleProfile> = Object.fromEntries(PROFILES.map((p) => [p.id, p]));
const groupName = (g: string) => STYLE_GROUPS.find((x) => x.id === g)?.name ?? g;

export function SongWizard() {
  const open = useStore((s) => s.wizardOpen);
  const setOpen = useStore((s) => s.setWizardOpen);
  const store = useStore();
  const [step, setStep] = useState(0);
  const [scene, setScene] = useState<WizardScene | null>(null);
  const [lang, setLang] = useState<WizardLanguage>('tamil');
  const [ragaId, setRagaId] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [formIndex, setFormIndex] = useState(0);
  const [speed, setSpeed] = useState<Speed>('normal');
  const [voice, setVoice] = useState<Voice>('any');
  const [lyrics, setLyrics] = useState<Lyrics>('tamil');
  const [title, setTitle] = useState('');
  const [searching, setSearching] = useState(false);
  const [draft, setDraft] = useState<Project | null>(null);
  const [song, setSong] = useState<Project | null>(null);
  const [mix, setMix] = useState<MixStyle>(MIX_STYLES[0]);
  const [busy, setBusy] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (open) { setStep(0); setScene(null); setRagaId(null); setProfileId(null); setTitle(''); setDraft(null); setSong(null); setBusy(null); setPlaying(false); }
  }, [open]);

  const mood = useMemo(() => WIZARD_MOODS.find((m) => m.id === scene?.mood), [scene]);
  const sugg = useMemo(() => ragaSuggestions(mood), [mood]);
  const suggested = useMemo(() => (scene ? sceneProfiles(scene, lang).filter((id) => PROFILE_BY_ID[id]) : []), [scene, lang]);
  const chosen = ragaId ? getRaga(ragaId) : sugg[0] ?? getRaga('kalyani');
  const profile: StyleProfile | undefined = (profileId ? PROFILE_BY_ID[profileId] : undefined) ?? PROFILE_BY_ID[suggested[0] ?? 'film80s'];
  const raga = ragaForStyle(profile, chosen);
  const tonic = voice === 'male' ? { pc: 1, oct: 3 } : voice === 'female' ? { pc: 8, oct: 3 } : { pc: store.tonicPc, oct: store.tonicOctave };
  const name = title.trim() || `${scene ? scene.name + ' · ' : ''}${raga.name}`;

  // step 7: the project is built (players write every track) when the ideas step opens
  useEffect(() => {
    if (!open || step !== 6 || draft || !profile) return;
    let live = true;
    void (async () => {
      const { buildProjectFromProfile } = await import('../studio/fromProfile');
      const [lo, hi] = [profile.tempo.min, profile.tempo.max];
      const bpm = speed === 'slow' ? Math.max(30, Math.round(lo)) : speed === 'fast' ? Math.round(hi) : profile.tempo.default;
      const p = await buildProjectFromProfile(profile, { raga: raga.id, sa: 12 * (tonic.oct + 1) + tonic.pc, seed: randomSeed(), form: formIndex, bpm, name });
      if (live) setDraft(p);
    })();
    return () => { live = false; };
  }, [open, step, draft, profile, raga.id, tonic.oct, tonic.pc, formIndex, speed, name]);

  if (!open) return null;
  const close = () => { if (playing) studioEngine.stop(); setOpen(false); };

  const chooseScene = (s: WizardScene) => {
    setScene(s);
    setRagaId(null);
    setProfileId(null);
    setFormIndex(0);
    setStep(1);
  };
  const chooseLang = (l: WizardLanguage) => {
    setLang(l);
    setProfileId(null);
    setFormIndex(0);
    setLyrics(l === 'instrumental' ? 'none' : l);
  };
  const go = (n: number) => {
    // a change before the ideas step means the arrangement must be written again
    if (n < 6) { setDraft(null); setSong(null); }
    setStep(n);
  };

  /** Ideas chosen: mix by role with the style's mix, put it in the Studio and play it from the start. */
  const finish = (p: Project) => {
    const style = mixStyleFor(profile!);
    const mixed = applyMixStyle(p, style);
    setMix(style);
    setSong(mixed);
    try { localStorage.setItem(LYRIC_KEY, lyrics); } catch { /* private mode */ }
    store.setRaga(chosen.id);
    store.setTonic(tonic.pc, tonic.oct);
    player.pause();
    studioEngine.stop();
    useStudio.getState().load(mixed, 'Make a song');
    store.setTab('studio');
    studioEngine.setProject(mixed);
    void studioEngine.play(0);
    setPlaying(true);
    setStep(7);
    store.toast(`“${name}” is in the Studio: ${mixed.tracks.length} tracks, mixed (${style.name}) and playing. Undo in the Studio returns to the previous project.`, 'ok');
  };
  const remix = async (style: MixStyle, measure: boolean) => {
    if (!song) return;
    setMix(style);
    let q: Project;
    if (measure) {
      setBusy('Measuring…');
      try { q = await quickMix(song, style, (n, i, total) => setBusy(`Measuring ${n} (${i + 1} of ${total})`)); } finally { setBusy(null); }
    } else q = applyMixStyle(song, style);
    setSong(q);
    useStudio.getState().edit(`Quick mix: ${style.name}`, () => q);
    studioEngine.setProject(q);
  };
  const togglePlay = () => {
    if (playing) { studioEngine.stop(); setPlaying(false); return; }
    if (song) { studioEngine.setProject(useStudio.getState().project); void studioEngine.play(0); setPlaying(true); }
  };

  /** The 2.0 song in Create, as the earlier wizard made it (for styles the 2.0 generator knows). */
  const quickCreate = () => {
    const styleId = (profile?.legacy ? profile.id : mood?.styles[0] ?? 'film80s') as StyleId;
    const st = STYLES[styleId];
    const [lo, hi, mid] = st.bpm;
    const bpm = speed === 'slow' ? Math.max(40, Math.round(lo * 0.95)) : speed === 'fast' ? Math.min(220, Math.round(hi)) : mid;
    const params = {
      ...paramsForStyle(styleId, { ragaId: chosen.id, tonicPc: tonic.pc, tonicOctave: tonic.oct, seed: randomSeed() }),
      bpm, structure: st.structure === 'classical' || st.structure === 'ambient' ? st.structure : 'full' as const, title: name,
    };
    store.setRaga(chosen.id);
    store.setTonic(tonic.pc, tonic.oct);
    store.setGen(params);
    const s = generateSong(params);
    store.setSong(s, 'create');
    studioEngine.stop();
    player.load(s);
    void player.play(0);
    store.setTab('create');
    store.toast(`“${name}” is ready in Create and playing.`, 'ok');
    setOpen(false);
  };

  const others = PROFILES.filter((p) => !suggested.includes(p.id));
  const groups = [...new Set(others.map((p) => p.group))];
  const canNext = step === 0 ? !!scene : true;

  return (
    <Modal title={`Make a song: ${step + 1} · ${WIZARD_STEPS[step]}`} onClose={close}>
      <div className="stack wizard">
        <div className="wiz-progress" aria-hidden="true">{WIZARD_STEPS.map((_, i) => <i key={i} className={i <= step ? 'on' : ''} />)}</div>

        {step === 0 && (
          <>
            <p className="muted">What is the song for? Pick the scene; every later step comes with a suggestion you can keep.</p>
            <div className="mood-grid">
              {WIZARD_SCENES.map((s) => (
                <button key={s.id} className={`mood-card mood-${s.mood}`} aria-pressed={scene?.id === s.id} onClick={() => chooseScene(s)}>
                  <b>{s.name}</b>
                  <span>{s.hint}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <p className="muted">Which film language or region? It picks the styles to suggest and the lyric language.</p>
            <div className="wiz-styles">
              {WIZARD_LANGUAGES.map((l) => (
                <button key={l.id} className="style-card" aria-pressed={lang === l.id} onClick={() => chooseLang(l.id)}>
                  <b>{l.name}</b><span>{l.hint}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <p className="muted">These ragas suit a <b>{scene?.name.toLowerCase() ?? 'film'}</b> song. Tap ▶ to hear one. The meters show how each one colours a tune.</p>
            <div className="wiz-ragas">
              {sugg.map((r) => (
                <div key={r.id} className="wiz-raga" aria-pressed={chosen.id === r.id}>
                  <button className="wiz-raga-main" onClick={() => setRagaId(r.id)}>
                    <KolamMini raga={r} size={44} />
                    <span><b>{r.name}</b><span className="feel">{ragaFeel(r).tagline}</span><MeterBars raga={r} compact /></span>
                    {chosen.id === r.id && <Check size={18} className="wiz-check" />}
                  </button>
                  <button className="icon-btn" aria-label={`Hear ${r.name}`} onClick={() => playScale(r.id, 'both')}><Play size={16} /></button>
                </div>
              ))}
            </div>
            <div className="row">
              <button className="btn small" onClick={() => setRagaId(sugg[(sugg.findIndex((r) => r.id === chosen.id) + 1) % sugg.length]?.id ?? 'kalyani')}><Shuffle size={14} /> Another one</button>
              <button className="btn small ghost" onClick={() => setSearching(true)}><Search size={14} /> Choose any other raga</button>
              {!sugg.includes(chosen) && <span className="chip gold">{chosen.name}</span>}
            </div>
            <p className="muted small">{ragaFeel(chosen).describe}</p>
            {searching && <RagaSearch onPick={(id) => { setRagaId(id); setSearching(false); }} onClose={() => setSearching(false)} />}
          </>
        )}

        {step === 3 && profile && (
          <>
            <p className="muted">How should the band sound? <span className="chip gold">Suggested</span> styles fit the scene and the language.</p>
            <div className="wiz-styles" role="radiogroup" aria-label="Suggested styles">
              {suggested.map((id) => { const p = PROFILE_BY_ID[id]; return (
                <button key={id} className="style-card" aria-pressed={profile.id === id} onClick={() => { setProfileId(id); setFormIndex(0); }}>
                  <b>{p.name} <span className="chip gold" style={{ marginLeft: 4 }}>Suggested</span></b><span>{p.blurb}</span>
                </button>
              ); })}
            </div>
            {raga.id !== chosen.id && <p className="muted">This style is written for its own scale, so the song uses <b>{raga.name}</b> instead of {chosen.name}. {raga.about}</p>}
            <details className="wiz-more">
              <summary>All {PROFILES.length} styles</summary>
              {groups.map((g) => (
                <div key={g} className="stack" style={{ gap: 8 }}>
                  <div className="group-head"><b>{groupName(g)}</b></div>
                  <div className="wiz-styles">
                    {others.filter((p) => p.group === g).map((p) => (
                      <button key={p.id} className="style-card" aria-pressed={profile.id === p.id} onClick={() => { setProfileId(p.id); setFormIndex(0); }}><b>{p.name}</b><span>{p.blurb}</span></button>
                    ))}
                  </div>
                </div>
              ))}
            </details>
          </>
        )}

        {step === 4 && profile && (
          <>
            <div className="field">
              <span className="label">Song form</span>
              <div className="wiz-styles">
                {profile.forms.map((f, i) => (
                  <button key={f.id} className="style-card" aria-pressed={formIndex === i} onClick={() => setFormIndex(i)}>
                    <b>{f.name}</b><span>{f.sections.map((s) => s.name).join(' · ')}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <span className="label">How fast?</span>
              <Seg value={speed} onChange={setSpeed} options={[{ v: 'slow', l: `Slower (${profile.tempo.min})` }, { v: 'normal', l: `Normal (${profile.tempo.default})` }, { v: 'fast', l: `Faster (${profile.tempo.max})` }]} />
              <span className="muted small">Beats per minute; the style's own range.</span>
            </div>
          </>
        )}

        {step === 5 && profile && (
          <>
            <div className="field">
              <label htmlFor="wiz-title">Song name</label>
              <input id="wiz-title" type="text" placeholder={name} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="field">
              <span className="label">Who will sing it?</span>
              <Seg value={voice} onChange={setVoice} options={[{ v: 'any', l: `No one yet / keep Sa ${NOTE_NAMES[store.tonicPc]}` }, { v: 'male', l: 'Male voice (Sa C#)' }, { v: 'female', l: 'Female voice (Sa G#)' }]} />
              <span className="muted small">Sets the home note (Sa) so the tune sits in a comfortable range for the voice.</span>
            </div>
            <div className="field">
              <span className="label">Lyric language</span>
              <Seg value={lyrics} onChange={setLyrics} options={[{ v: 'tamil', l: 'Tamil' }, { v: 'telugu', l: 'Telugu' }, { v: 'malayalam', l: 'Malayalam' }, { v: 'kannada', l: 'Kannada' }, { v: 'hindi', l: 'Hindi' }, { v: 'english', l: 'English' }, { v: 'none', l: 'No words' }]} />
              <span className="muted small">The Studio's lyric helper (Generate) starts in this language; it counts syllables in any script.</span>
            </div>
            <div className="panel flat summary">
              <b>Your song:</b> {scene?.name} · {WIZARD_LANGUAGES.find((l) => l.id === lang)?.name} · {raga.name} ({ragaFeel(raga).tagline.toLowerCase()}) · {profile.name} · {profile.forms[formIndex]?.name}
            </div>
          </>
        )}

        {step === 6 && (
          <>
            {!draft && <p className="muted">Writing the arrangement…</p>}
            {draft && <IdeaBatchPanel key={draft.id} project={draft} count={12} onUse={finish} useLabel="Use and mix" />}
          </>
        )}

        {step === 7 && song && (
          <>
            <p><b>“{name}”</b> is in the Studio: {song.tracks.length} tracks, {Math.round((song.lengthBeats * 60) / song.bpm)} s, mixed by role with the <b>{mix.name}</b> mix and the master chain on (EQ, glue compressor, limiter at {song.master.limiter.ceiling} dB).</p>
            <div className="row">
              <button className="btn primary" onClick={togglePlay}>{playing ? <><Square size={16} /> Stop</> : <><Play size={16} /> Play from the start</>}</button>
            </div>
            <div className="field">
              <span className="label">Mix</span>
              <div className="row">
                {MIX_STYLES.map((m) => <button key={m.id} className="btn small" aria-pressed={mix.id === m.id} disabled={!!busy} title={m.hint} onClick={() => void remix(m, false)}>{m.name}</button>)}
                <button className="btn small ghost" disabled={!!busy} title="Renders every track to measure its loudness, then balances the faders (Quick mix)" onClick={() => void remix(mix, true)}><SlidersHorizontal size={14} /> Measure and balance</button>
              </div>
              <span className="muted small">{busy ?? 'Each button is one undo step in the Studio. Fine-tune in the Mixer; set the loudness target and export in Master & export.'}</span>
            </div>
          </>
        )}

        <div className="intro-nav">
          <span className="muted small">Step {step + 1} of {WIZARD_STEPS.length}</span>
          <div className="row">
            {step >= 5 && (profile?.legacy || mood) && <button className="btn ghost small" onClick={quickCreate} title="The quick 2.0 song in Create, as the wizard made it before">Quick song in Create instead</button>}
            {step > 0 && step < 7 && <button className="btn ghost" onClick={() => go(step - 1)}><ChevronLeft size={16} /> Back</button>}
            {step < 6 && <button className="btn primary" disabled={!canNext} onClick={() => go(step + 1)}>{step === 5 ? <><Wand2 size={16} /> Write ideas</> : <>Next <ChevronRight size={16} /></>}</button>}
            {step === 7 && <button className="btn primary" onClick={() => setOpen(false)}><Sparkles size={16} /> Done</button>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
