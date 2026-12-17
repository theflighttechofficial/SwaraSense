// Generate: build a multi-track arrangement from a style or a plain-language request, bring in songs from the
// other sections, make new takes of single tracks, and check lyric syllables against the melody.
import { useMemo, useState } from 'react';
import { Sparkles, Wand2, RefreshCw, Import, Dices, Music, Lightbulb, Clapperboard } from 'lucide-react';
import { useStore } from '../../state/store';
import { GEN_VERSION, generateSong, type GenParams } from '../../generate/arrange';
import { PHRASINGS, phrasingFor, type PhrasingId } from '../../generate/phrasing';
import { STYLE_GROUPS, stylesIn, STYLES, type StyleId, type Structure } from '../../generate/styles';
import { randomSeed } from '../../generate/rng';
import { PROFILES } from '../../compose/styles/profiles';
import { RAGAS, getRaga } from '../../theory/ragas';
import { NOTE_NAMES } from '../../theory/swaras';
import { countSyllables, fitFor } from '../../theory/syllables';
import { studioEngine } from '../engine';
import { interpret } from '../assistant';
import { projectFromSong, regenerateTrack, paramsForProject } from '../fromSong';
import { useStudio } from '../store';
import { openSongInStudio } from '../open';
import { IdeaBatchPanel } from '../../ui/IdeasPanel';
import { ThemePanel } from './ThemePanel';

const STRUCTURES: { v: Structure; l: string }[] = [
  { v: 'short', l: 'Short (about 1 min)' }, { v: 'full', l: 'Full song' }, { v: 'loop', l: 'Loop / reel' }, { v: 'classical', l: 'Classical form' }, { v: 'ambient', l: 'Ambient' },
];
const EXAMPLES = [
  'fast kuthu in mohanam with nadaswaram and whistle, 132 bpm',
  'slow romantic melody in kalyani with flute and strings, catchy hook',
  'gaana with parai, energetic, short',
  'sad soup song in sindhu bhairavi, guitar and piano, 82 bpm',
  'devotional bhajan in mayamalavagowla with tanpura and harmonium',
  'mass hero bgm with brass, very fast',
];

export function GeneratePanel() {
  const project = useStudio((s) => s.project);
  const { load, edit, selTrack, select } = useStudio();
  const song = useStore((s) => s.song);
  const toast = useStore((s) => s.toast);
  const [text, setText] = useState('');
  const base = useMemo(() => paramsForProject(project), [project]);
  const [form, setForm] = useState<GenParams>(() => ({ ...base, seed: project.source?.seed ?? randomSeed() }));
  const [lyrics, setLyrics] = useState('');
  const [showIdeas, setShowIdeas] = useState(false);
  const lyricLang = (() => { try { return localStorage.getItem('swarasense.lyricLanguage') ?? ''; } catch { return ''; } })();
  const ai = useMemo(() => (text.trim() ? interpret(text, { ragaId: form.ragaId, tonicPc: form.tonicPc, tonicOctave: form.tonicOctave, seed: form.seed }) : null), [text, form.ragaId, form.tonicPc, form.tonicOctave, form.seed]);

  const build = (params: GenParams, label: string) => {
    const s = generateSong(params);
    const p = projectFromSong(s, params);
    studioEngine.stop();
    load({ ...p, name: params.title || `${STYLES[params.style].name} in ${getRaga(params.ragaId).name}` }, label);
    toast(`Made ${p.tracks.length} tracks, ${Math.round((s.lengthBeats * 60) / s.bpm)} s. Undo returns to the previous project.`, 'ok');
  };

  const fromSong = () => { if (song) openSongInStudio(song); };

  // 3.0 style profiles (Phase 7b on): the players write every track; the composers load on first use
  const profiles = PROFILES.filter((p) => !p.legacy);
  const [profileId, setProfileId] = useState(profiles[0]?.id ?? '');
  const [formIndex, setFormIndex] = useState(0);
  const profile = profiles.find((p) => p.id === profileId) ?? profiles[0];
  const buildProfile = async () => {
    if (!profile) return;
    const { buildProjectFromProfile } = await import('../fromProfile');
    const sa = 12 * (form.tonicOctave + 1) + form.tonicPc;
    const p = await buildProjectFromProfile(profile, { raga: form.ragaId, sa, seed: form.seed, form: formIndex, name: `${profile.name} in ${getRaga(form.ragaId).name}` });
    studioEngine.stop();
    load(p, `Build ${profile.name}`);
    toast(`Made ${p.tracks.length} tracks with the players, ${Math.round((p.lengthBeats * 60) / p.bpm)} s. Undo returns to the previous project.`, 'ok');
  };

  const newTake = (id: string) => {
    const q = regenerateTrack(project, id, randomSeed());
    if (!q) { toast('Only generated tracks can make new takes', 'info'); return; }
    edit('New take', () => q);
  };

  const roles = project.tracks.filter((t) => t.role);
  const lyricTrack = project.tracks.find((t) => t.id === selTrack && t.kind === 'instrument') ?? project.tracks.find((t) => t.role === 'lead');
  const lines = lyrics.split('\n').map((l) => l.trim()).filter(Boolean);
  const regions = [...(lyricTrack?.regions ?? [])].sort((a, b) => a.start - b.start);

  return (
    <div className="st-gen">
      <section className="st-card">
        <h3><Sparkles size={16} /> Describe your song</h3>
        <p className="muted">Works offline: SwaraSense reads keywords (style, raga or mood, tempo, key, instruments, drums) and shows what it understood.</p>
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. fast kuthu in mohanam with nadaswaram, 130 bpm" onKeyDown={(e) => e.stopPropagation()} />
        <div className="st-examples">{EXAMPLES.map((x) => <button key={x} className="st-chipbtn" onClick={() => setText(x)}>{x}</button>)}</div>
        {ai && (
          <div className="st-understood">
            {ai.understood.map((u, i) => <span key={i} className="chip">{u.label}: <b>{u.value}</b></span>)}
            {ai.unknown.map((u, i) => <span key={i} className="st-err">{u}</span>)}
          </div>
        )}
        <div className="st-row-btns">
          <button className="btn primary small" disabled={!ai || !ai.understood.length} onClick={() => ai && build({ ...ai.params, seed: form.seed }, 'Generate from description')}><Wand2 size={15} /> Generate arrangement</button>
          {ai && <button className="btn small" onClick={() => setForm({ ...ai.params, seed: form.seed })}>Copy into settings below</button>}
        </div>
      </section>

      <section className="st-card">
        <h3><Wand2 size={16} /> Style generator</h3>
        <div className="st-form">
          <label>Style
            <select value={form.style} onChange={(e) => { const st = e.target.value as StyleId; const s = STYLES[st]; setForm({ ...form, genVersion: GEN_VERSION, style: st, bpm: s.bpm[2], tala: s.tala, structure: s.structure, kit: s.kit, instruments: { ...s.instruments }, drone: s.drone, density: s.density, gamaka: s.gamaka }); }}>
              {STYLE_GROUPS.map((g) => <optgroup key={g.id} label={g.name}>{stylesIn(g.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}
            </select>
          </label>
          <label title={(form.genVersion ?? 1) >= 2 ? phrasingFor(form.style, form.phrasing).feel : 'This seed uses the original melody writer so it reproduces the earlier take. Pick a style or a random seed to use melody feels.'}>Melody feel
            <select value={(form.genVersion ?? 1) >= 2 ? form.phrasing ?? '' : 'v1'} onChange={(e) => setForm({ ...form, genVersion: e.target.value === 'v1' ? 1 : GEN_VERSION, phrasing: e.target.value && e.target.value !== 'v1' ? (e.target.value as PhrasingId) : undefined })}>
              <option value="">Match the style ({phrasingFor(form.style).name})</option>
              {Object.values(PHRASINGS).map((ph) => <option key={ph.id} value={ph.id}>{ph.name}</option>)}
              <option value="v1">Original melody writer (1.x takes)</option>
            </select>
          </label>
          <label>Raga
            <select value={form.ragaId} onChange={(e) => setForm({ ...form, ragaId: e.target.value })}>
              {RAGAS.filter((r) => r.common || r.id === form.ragaId).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
          <label>Sa
            <select value={form.tonicPc} onChange={(e) => setForm({ ...form, tonicPc: Number(e.target.value) })}>{NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}</select>
          </label>
          <label>BPM <input type="number" min={40} max={220} value={form.bpm} onChange={(e) => setForm({ ...form, bpm: Number(e.target.value) || form.bpm })} /></label>
          <label>Length
            <select value={form.structure} onChange={(e) => setForm({ ...form, structure: e.target.value as Structure, plan: undefined })}>{STRUCTURES.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}</select>
          </label>
          <label>Seed
            <span className="st-seed"><input type="number" value={form.seed} onChange={(e) => setForm({ ...form, seed: Number(e.target.value) || 1 })} /><button className="st-mini icon" title="Random seed" onClick={() => setForm({ ...form, seed: randomSeed(), genVersion: GEN_VERSION })}><Dices size={14} /></button></span>
          </label>
          <label className="st-check"><input type="checkbox" checked={!!form.catchy} onChange={(e) => setForm({ ...form, catchy: e.target.checked })} /> Catchy repeated hook</label>
          <label className="st-check"><input type="checkbox" checked={form.drone} onChange={(e) => setForm({ ...form, drone: e.target.checked })} /> Tanpura drone</label>
        </div>
        <p className="muted">{STYLES[form.style].feel}{(form.genVersion ?? 1) >= 2 ? ` Melody: ${phrasingFor(form.style, form.phrasing).feel}` : ' Melody: original 1.x writer, so this seed gives the same take as before.'}</p>
        <div className="st-row-btns">
          <button className="btn primary small" onClick={() => build(form, 'Generate arrangement')}><Wand2 size={15} /> Generate arrangement</button>
          {song && <button className="btn small" onClick={fromSong} title="Turn the song from Create, Tamil 2020s or Compose into editable Studio tracks"><Import size={15} /> Bring in “{song.title}”</button>}
        </div>
      </section>

      {profile && (
        <section className="st-card st-profiles">
          <h3><Music size={16} /> Styles built by players</h3>
          <p className="muted">Every track is written by a player (Melody, Hook, Bass, Indian percussion…) with the style's instruments and song form. South Indian, Kannada and Hindi film, amapiano, K-pop and Hindustani. Raga, Sa and seed come from the settings above. Open a track's Player to change its style or write a new idea.</p>
          <div className="st-form">
            <label>Style
              <select value={profile.id} onChange={(e) => { setProfileId(e.target.value); setFormIndex(0); }}>
                {[...new Set(profiles.map((p) => p.group))].map((g) => <optgroup key={g} label={g}>{profiles.filter((p) => p.group === g).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
              </select>
            </label>
            <label>Form
              <select value={formIndex} onChange={(e) => setFormIndex(Number(e.target.value))}>
                {profile.forms.map((f, i) => <option key={f.id} value={i}>{f.name}</option>)}
              </select>
            </label>
          </div>
          <p className="muted">{profile.blurb}</p>
          <div className="st-row-btns">
            <button className="btn primary small" onClick={() => void buildProfile()}><Wand2 size={15} /> Build with players</button>
          </div>
        </section>
      )}

      <section className="st-card">
        <h3><Lightbulb size={16} /> Compare ideas</h3>
        {showIdeas ? <IdeaBatchPanel key={project.id} project={project} count={12} onUse={(p) => { edit('Use ideas', (cur) => ({ ...cur, tracks: cur.tracks.map((t) => p.tracks.find((x) => x.id === t.id) ?? t) })); setShowIdeas(false); }} />
          : <><p className="muted">Twelve tune and groove ideas from the players, ranked with their reasons. Take the tune from one and the groove from another.</p>
            <div className="st-row-btns"><button className="btn small" onClick={() => setShowIdeas(true)}><Lightbulb size={15} /> Write 12 ideas</button></div></>}
      </section>

      <section className="st-card">
        <h3><Clapperboard size={16} /> Theme engine</h3>
        <ThemePanel />
      </section>

      <section className="st-card">
        <h3><RefreshCw size={16} /> New takes</h3>
        {roles.length ? (
          <>
            <p className="muted">Re-write one generated part with a new random seed. Every other track, your mix and your edits on other tracks stay as they are.</p>
            <div className="st-takes">
              {roles.map((t) => (
                <div key={t.id} className="st-take" style={{ ['--c' as string]: t.color }}>
                  <i /> <span>{t.name}</span>
                  <button className="st-mini" onClick={() => newTake(t.id)}><RefreshCw size={13} /> New take</button>
                </div>
              ))}
            </div>
          </>
        ) : <p className="muted">Generate an arrangement first; its tracks can then be re-written one at a time.</p>}
      </section>

      <section className="st-card">
        <h3>Lyrics fit</h3>
        <p className="muted">One lyric line per region of <b>{lyricTrack?.name ?? 'the lead track'}</b> (select a track to change). One syllable per note fits best; a few spare notes can be held.</p>
        <textarea rows={4} value={lyrics} onChange={(e) => setLyrics(e.target.value)} placeholder={`Type lyrics, one line per region (${lyricLang && lyricLang !== 'none' ? lyricLang[0].toUpperCase() + lyricLang.slice(1) : 'Tamil or English'})`} onKeyDown={(e) => e.stopPropagation()} />
        {lines.length > 0 && (
          <table className="st-fit">
            <thead><tr><th>Line</th><th>Region</th><th>Syllables</th><th>Notes</th><th>Fit</th></tr></thead>
            <tbody>
              {lines.map((l, i) => {
                const r = regions[i];
                const notes = r?.notes?.filter((n) => n.t < r.length).length ?? 0;
                const syl = countSyllables(l);
                const fit = r ? fitFor(syl, notes) : 'empty';
                return (
                  <tr key={i} onClick={() => r && lyricTrack && select(lyricTrack.id, r.id)}>
                    <td>{l}</td><td>{r ? r.name || `bar ${Math.floor(r.start / 4) + 1}` : '—'}</td><td>{syl}</td><td>{r ? notes : '—'}</td>
                    <td className={`fit-${fit}`}>{!r ? 'no region' : fit === 'good' ? 'fits' : fit === 'long' ? 'too many words' : fit === 'short' ? 'add words or hold notes' : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
