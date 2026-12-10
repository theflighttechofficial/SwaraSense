import { useEffect, useMemo, useRef, useState } from 'react';
import { Wand2, Dices, PenLine, Repeat, Sparkles } from 'lucide-react';
import { useStore } from '../state/store';
import { GEN_VERSION, paramsForStyle, type GenParams } from '../generate/arrange';
import { PHRASINGS, phrasingFor, type PhrasingId } from '../generate/phrasing';
import { STYLES, STYLE_GROUPS, stylesIn, type StyleId } from '../generate/styles';
import { TALAS, KITS, type Kit } from '../generate/rhythm';
import { getRaga } from '../theory/ragas';
import { player } from '../engine/player';
import { instrumentsFor, INSTRUMENTS } from '../engine/voices';
import { randomSeed } from '../generate/rng';
import { formatNotation } from '../generate/notation';
import type { MixId, Song, TrackId } from '../generate/types';
import { RagaPicker, TonicPicker, Seg, Slider, Toggle, Select, ScaleLine } from './kit';
import { Timeline, TalaView, usePlayhead } from './charts';
import { Kolam } from './Kolam';
import { ScreenTips, Term } from './Help';
import { ragaFeel } from '../theory/feel';
import { CinemaBrief } from './CinemaBrief';
import { LyricHelper } from './LyricHelper';
import { IdeasPanel } from './IdeasPanel';
import { buildSong, restyleParams } from '../generate/ideas';
import { lineBeatsFor } from '../generate/rhythm';

const STRUCT_KEYS: (keyof GenParams)[] = ['ragaId', 'tonicPc', 'tonicOctave', 'style', 'bpm', 'tala', 'structure', 'density', 'gamaka', 'gamakaStyle', 'register', 'motifRepeat', 'signature', 'tihaiEnd', 'harmony', 'bass', 'arp', 'counter', 'kit', 'groove', 'swing', 'fills', 'drone', 'bells', 'reverb', 'seed', 'plan', 'catchy', 'genVersion', 'phrasing', 'ideas'];

export function CreateView() {
  const gen = useStore((s) => s.gen);
  const song = useStore((s) => s.song);
  const setGen = useStore((s) => s.setGen);
  const setSong = useStore((s) => s.setSong);
  const setRaga = useStore((s) => s.setRaga);
  const setTonic = useStore((s) => s.setTonic);
  const setTab = useStore((s) => s.setTab);
  const setCompose = useStore((s) => s.setCompose);
  const setWizardOpen = useStore((s) => s.setWizardOpen);
  const [group, setGroup] = useState(() => STYLES[useStore.getState().gen.style]?.group ?? 'modern');
  const raga = getRaga(gen.ragaId);
  const pos = usePlayhead();
  const first = useRef(true);

  const build = (p: GenParams, autoplay: boolean) => {
    const s = buildSong(p);
    setSong(s, 'create');
    const keep = player.playing && player.loaded?.style === s.style && !autoplay;
    player.load(s, keep);
    if (autoplay) void player.play(0);
    return s;
  };

  // regenerate when musical settings change (debounced)
  const sig = STRUCT_KEYS.map((k) => JSON.stringify(gen[k])).join('|');
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!useStore.getState().song || useStore.getState().songSource !== 'create') return;
    const t = setTimeout(() => build(useStore.getState().gen, false), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  const pickStyle = (id: StyleId) => {
    const base = paramsForStyle(id, { ragaId: gen.ragaId, tonicPc: gen.tonicPc, tonicOctave: gen.tonicOctave, seed: gen.seed });
    setGen({ ...base, title: undefined });
    if (!song || useStore.getState().songSource !== 'create') build(base, true);
  };

  const recipe = (id: StyleId, ragaId: string) => {
    setRaga(ragaId);
    setGroup(STYLES[id].group);
    const base = paramsForStyle(id, { ragaId, tonicPc: gen.tonicPc, tonicOctave: gen.tonicOctave, seed: randomSeed() });
    setGen({ ...base, title: undefined });
    build(base, true);
  };

  const updateMix = (id: MixId, patch: Partial<Song['mix'][MixId]>) => {
    const s = useStore.getState().song;
    if (!s) return;
    const mix = { ...s.mix, [id]: { ...s.mix[id], ...patch } };
    const next = { ...s, mix };
    setSong(next, 'create');
    player.updateMix(next);
    setGen({ mix: { ...(gen.mix ?? {}), [id]: { ...(gen.mix?.[id] ?? {}), ...patch } } });
  };

  const setInstrument = (id: TrackId, inst: string) => {
    setGen({ instruments: { ...gen.instruments, [id]: inst } });
    const s = useStore.getState().song;
    if (!s) return;
    const next = { ...s, tracks: s.tracks.map((t) => (t.id === id ? { ...t, instrument: inst } : t)) };
    setSong(next, useStore.getState().songSource ?? 'create');
    player.load(next, true);
  };

  const notation = useMemo(() => {
    if (!song) return '';
    const lead = song.tracks.find((t) => t.id === 'lead');
    return lead ? formatNotation(lead.notes, getRaga(song.ragaId), song.beatsPerCycle, TALAS[song.tala]?.bar ?? 4, song.sections).text : '';
  }, [song]);

  const style = STYLES[gen.style];
  const tala = TALAS[gen.tala] ?? TALAS.adi;
  const beatInCycle = song && player.playing ? pos % song.beatsPerCycle : null;
  const fromThisView = song && useStore.getState().songSource === 'create';

  return (
    <div className="stack">
      <div>
        <h1>Create a song</h1>
        <p className="lede">SwaraSense writes a melody in the raga you choose and arranges it for a full band. Every setting below can be changed — the song updates as you go.</p>
      </div>

      <button className="wizard-cta" onClick={() => setWizardOpen(true)}>
        <Sparkles size={26} />
        <span><b>Make a whole song in one go</b><span>Pick a feeling, a raga and a sound — get a complete song with intro, chorus, verses and ending.</span></span>
      </button>

      <ScreenTips id="create" steps={[
        <>Choose a <b>raga</b> (the mood of the tune) and a <b>Sa</b> (how high or low it sits).</>,
        <>Pick a <b>sound</b> — Modern, Retro film or Traditional.</>,
        <>Press <b>Generate song</b>. Don't like it? <b>New version</b> writes a different melody with the same settings.</>,
        <>Save it from the player at the bottom: <b>Export → Audio (WAV)</b>.</>,
      ]} />

      <div className="panel stack">
        <div className="grid2">
          <RagaPicker value={gen.ragaId} onChange={(id) => setRaga(id)} />
          <TonicPicker value={gen.tonicPc} onChange={(pc) => setTonic(pc ?? 0)} octave={gen.tonicOctave} onOctave={(o) => setTonic(gen.tonicPc, o)} />
        </div>
        <div className="field">
          <span className="label">Sound</span>
          <Seg value={group} onChange={setGroup} options={STYLE_GROUPS.map((g) => ({ v: g.id, l: g.name }))} label="Style group" />
          <span className="muted small">{STYLE_GROUPS.find((g) => g.id === group)?.blurb}</span>
        </div>
        <div className="styles-row" role="group" aria-label="Style">
          {stylesIn(group).map((st) => (
            <button key={st.id} className="style-card" aria-pressed={gen.style === st.id} onClick={() => pickStyle(st.id)}>
              <b>{st.name}</b>
              <span>{st.feel}</span>
            </button>
          ))}
        </div>
        <CinemaBrief key={group === 'cinema26' ? 'open' : 'closed'} open={group === 'cinema26'} onRecipe={recipe} />
        <div className="field">
          <Select<PhrasingId | '' | 'v1'>
            label="Melody feel"
            value={(gen.genVersion ?? 1) >= 2 ? gen.phrasing ?? '' : 'v1'}
            onChange={(v) => setGen({ genVersion: v === 'v1' ? 1 : GEN_VERSION, phrasing: v && v !== 'v1' ? v : undefined })}
            options={[
              { v: '', l: `Match the sound (${phrasingFor(gen.style).name})` },
              ...Object.values(PHRASINGS).map((ph) => ({ v: ph.id, l: ph.name })),
              { v: 'v1', l: 'Original melody writer (songs made before this version)' },
            ]}
          />
          <span className="muted small">
            {(gen.genVersion ?? 1) >= 2
              ? <>{phrasingFor(gen.style, gen.phrasing).feel} Mix it with any sound: a trap flow over a film orchestra, a heroic theme over a folk beat.</>
              : <>This take uses the original melody writer, so version #{gen.seed} sounds exactly as it did before. Pick a melody feel, a sound or <b>New version</b> to use the new style-aware melodies.</>}
          </span>
        </div>
        <Toggle label="Catchy repeated hook" hint="Builds the chorus from one short cell, repeated and answered, so it is easy to sing back" checked={!!gen.catchy} onChange={(catchy) => setGen({ catchy })} />
        <div className="row">
          <button className="btn primary big" onClick={() => build(gen, true)}><Wand2 size={18} /> {fromThisView ? 'Generate again' : 'Generate song'}</button>
          <button className="btn" onClick={() => { const p = { ...gen, seed: randomSeed(), genVersion: GEN_VERSION, ideas: undefined }; setGen(p); build(p, true); }} title="Writes a different melody with the same settings"><Dices size={18} /> New version</button>
          <span className="muted small">Version #{gen.seed} — the same number and settings always give the same song</span>
        </div>
      </div>

      {song && fromThisView ? (
        <div className="stack">
          <div className="hero" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}>
            <div className="stack" style={{ gap: 8 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2>{song.title}</h2>
                <span className="muted small">{song.bpm} BPM · {tala.name} · {Math.round((song.lengthBeats * 60) / song.bpm)} s</span>
              </div>
              <Timeline song={song} position={pos} onSeek={(b) => player.seek(b)} onSection={(s) => player.setLoop(player.loop && player.loop.start === s.start ? null : { start: s.start, end: s.end })} loop={player.loop} />
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <TalaView tala={tala} beat={beatInCycle} />
                <div className="row">
                  {song.sections.map((s, i) => (
                    <button key={i} className="chip plain" onClick={() => player.setLoop({ start: s.start, end: s.end })} title="Loop this section"><Repeat size={12} /> {s.name}</button>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <details className="adv">
            <summary>See the melody as notes (swaras)</summary>
            <div className="body">
              <div className="notation-view">{notation}</div>
              <button className="btn" onClick={() => { setCompose({ text: notation, unit: 0.25 }); setTab('compose'); }}><PenLine size={16} /> Edit this melody in Compose</button>
            </div>
          </details>
          <div className="panel stack" style={{ gap: 8 }}>
            <div className="row">
              <b className="grow">Same tune, another style</b>
              <select aria-label="Remix this tune in another style" value="" onChange={(e) => { const id = e.target.value as StyleId; if (!id) return; const q = restyleParams(gen, id); setGroup(STYLES[id].group); setGen(q); build(q, true); }}>
                <option value="">Remix as…</option>
                {STYLE_GROUPS.map((g) => <optgroup key={g.id} label={g.name}>{stylesIn(g.id).filter((st) => st.id !== gen.style).map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}</optgroup>)}
              </select>
            </div>
            <span className="muted small">Keeps every note of the melody and changes the band, drums, chords and tempo.{gen.ideas ? ' This song mixes parts of several ideas; the remix keeps that mix.' : ''}</span>
          </div>
          <details className="adv">
            <summary>Compare 3 ideas and mix the best parts</summary>
            <div className="body">
              <IdeasPanel key={`${gen.style}-${gen.ragaId}-${gen.structure}-${gen.seed}`} gen={gen} onUse={(p) => { setGen(p); build(p, true); }} />
            </div>
          </details>
          <details className="adv">
            <summary>Lyrics for this tune</summary>
            <div className="body">
              <LyricHelper song={song} lineBeats={lineBeatsFor(TALAS[song.tala] ?? TALAS.adi)} style={gen.style} />
            </div>
          </details>
        </div>
      ) : (
        <div className="panel">
          <div className="hero">
            <Kolam raga={raga} animate={false} center={raga.isMela ? `Mela ${raga.mela}` : ''} />
            <div className="stack" style={{ gap: 10 }}>
              <div className="raga-name">{raga.name}</div>
              <span className="feel big-feel">{ragaFeel(raga).tagline}</span>
              <ScaleLine raga={raga} which="aro" />
              <ScaleLine raga={raga} which="avaro" />
              <p className="muted">{ragaFeel(raga).describe}</p>
              {raga.about && <p className="muted small">{raga.about}</p>}
              <p className="muted small">Style: {style.name} · {gen.bpm} BPM · {tala.name}</p>
            </div>
          </div>
        </div>
      )}

      <div className="section-title"><h2>Fine-tune (optional)</h2><span className="muted small">Changes apply instantly · the defaults already sound good</span></div>

      <details className="adv" open>
        <summary>Speed &amp; rhythm</summary>
        <div className="body">
          <p className="muted small">How fast the song goes and what the drums play. <Term k="bpm">BPM</Term> = beats per minute; <Term k="tala">tala</Term> = the rhythm cycle.</p>
          <Slider label="Tempo (speed)" value={gen.bpm} min={40} max={220} onChange={(bpm) => setGen({ bpm })} format={(v) => `${v} BPM`} />
          <div className="grid2">
            <Select label="Rhythm cycle (tala)" value={gen.tala} onChange={(t) => setGen({ tala: t })} options={Object.values(TALAS).map((t) => ({ v: t.id, l: `${t.name} — ${t.note}` }))} />
            <Select label="Drums" value={gen.kit} onChange={(k) => setGen({ kit: k as Kit })} options={KITS.map((k) => ({ v: k.id, l: k.name }))} />
          </div>
          <div className="grid2">
            <Slider label="How busy the drums are" value={Math.round(gen.groove * 100)} min={0} max={100} onChange={(v) => setGen({ groove: v / 100 })} format={(v) => `${v}%`} />
            <Slider label="Swing (bouncy feel)" value={Math.round(gen.swing * 100)} min={0} max={100} onChange={(v) => setGen({ swing: v / 100 })} format={(v) => `${v}%`} />
          </div>
          <Toggle label="Drum fills at the end of each part" checked={gen.fills} onChange={(fills) => setGen({ fills })} />
        </div>
      </details>

      <details className="adv">
        <summary>Song length &amp; parts</summary>
        <div className="body">
          {gen.plan?.length ? <p className="chip gold" style={{ whiteSpace: 'normal' }}>Using your Tamil 2020s structure: {gen.plan.map((x) => x.name).join(' → ')}. Pick a length below to replace it.</p> : null}
          <Seg value={gen.plan?.length ? ('' as typeof gen.structure) : gen.structure} onChange={(structure) => setGen({ structure, plan: undefined })} options={[{ v: 'short', l: 'Short' }, { v: 'full', l: 'Full song' }, { v: 'loop', l: 'Loop' }, { v: 'classical', l: 'Concert' }, { v: 'ambient', l: 'Ambient' }]} />
          <p className="muted small">Short ≈ 1½ min. Full song: intro, <Term k="pallavi">pallavi</Term> (chorus), instrumental breaks, two <Term k="charanam">charanams</Term> (verses), ending. Concert: <Term k="alapana">alapana</Term> → song → <Term k="kalpanaswaram">kalpanaswaram</Term> → <Term k="tihai">tihai</Term>.</p>
          <Toggle label="End with a tihai" hint="A phrase played three times, landing on the final beat" checked={gen.tihaiEnd} onChange={(tihaiEnd) => setGen({ tihaiEnd })} />
        </div>
      </details>

      <details className="adv">
        <summary>Melody</summary>
        <div className="body">
          <p className="muted small">How the tune moves. <Term k="gamaka">Gamakas</Term> are the slides and shakes that make it sound Indian.</p>
          <div className="grid2">
            <Slider label="Note density" value={Math.round(gen.density * 100)} min={5} max={100} onChange={(v) => setGen({ density: v / 100 })} format={(v) => (v < 35 ? 'Slow' : v < 70 ? 'Medium' : 'Fast')} />
            <Slider label="Gamaka (ornaments)" value={Math.round(gen.gamaka * 100)} min={0} max={100} onChange={(v) => setGen({ gamaka: v / 100 })} format={(v) => `${v}%`} />
          </div>
          <div className="grid2">
            <div className="field"><span className="label">Gamaka style</span><Seg value={gen.gamakaStyle} onChange={(gamakaStyle) => setGen({ gamakaStyle })} options={[{ v: 'carnatic', l: 'Carnatic' }, { v: 'film', l: 'Film' }, { v: 'western', l: 'Plain' }]} /></div>
            <div className="field"><span className="label">Register</span><Seg value={gen.register} onChange={(register) => setGen({ register })} options={[{ v: 'low', l: 'Low' }, { v: 'mid', l: 'Middle' }, { v: 'high', l: 'High' }]} /></div>
          </div>
          <Slider label="Hook repetition" value={Math.round(gen.motifRepeat * 100)} min={0} max={100} onChange={(v) => setGen({ motifRepeat: v / 100 })} format={(v) => (v > 60 ? 'Catchy' : v > 30 ? 'Balanced' : 'Evolving')} />
          <Toggle label="Use the raga's famous phrases" hint="Short note patterns that make the raga recognisable" checked={gen.signature} onChange={(signature) => setGen({ signature })} />
        </div>
      </details>

      <details className="adv">
        <summary>Backing band</summary>
        <div className="body">
          <p className="muted small">What plays behind the melody: chords, bass, a second instrument and the <Term k="tanpura">tanpura</Term> drone.</p>
          <div className="field"><span className="label">Harmony</span><Seg value={gen.harmony} onChange={(harmony) => setGen({ harmony })} options={[{ v: 'none', l: 'None' }, { v: 'drone', l: 'Drone' }, { v: 'chords', l: 'Raga chords' }]} /></div>
          <div className="grid2">
            <Select label="Bass line" value={gen.bass} onChange={(bass) => setGen({ bass })} options={[{ v: 'none', l: 'None' }, { v: 'root', l: 'Root & fifth' }, { v: 'walking', l: 'Walking' }, { v: 'syncopated', l: 'Syncopated' }, { v: 'pulse', l: 'Pulse (8ths)' }, { v: 'kuthu', l: 'Kuthu bounce' }]} />
            <Select label="Second instrument plays" value={gen.counter} onChange={(counter) => setGen({ counter })} options={[{ v: 'none', l: 'None' }, { v: 'shadow', l: 'Shadows the melody (violin style)' }, { v: 'fills', l: 'Fills the gaps' }, { v: 'response', l: 'Call & response in interludes' }]} />
          </div>
          <Toggle label="Arpeggio (guitar / harp / santoor)" checked={gen.arp} onChange={(arp) => setGen({ arp })} />
          <Toggle label="Tanpura drone" checked={gen.drone} onChange={(drone) => setGen({ drone })} />
          <Toggle label="Temple bells" checked={gen.bells} onChange={(bells) => setGen({ bells })} />
          <Slider label="Room (reverb)" value={Math.round(gen.reverb * 100)} min={0} max={100} onChange={(v) => setGen({ reverb: v / 100 })} format={(v) => `${v}%`} />
        </div>
      </details>

      <details className="adv">
        <summary>Instruments &amp; volumes</summary>
        <div className="body">
          <Mixer song={song} gen={gen} onInstrument={setInstrument} onMix={updateMix} />
        </div>
      </details>
    </div>
  );
}

export function Mixer({ song, gen, onInstrument, onMix }: { song: Song | null; gen: GenParams; onInstrument: (id: TrackId, inst: string) => void; onMix: (id: MixId, p: Partial<Song['mix'][MixId]>) => void }) {
  const rows: { id: MixId; name: string; role?: TrackId }[] = [
    { id: 'lead', name: 'Melody', role: 'lead' },
    { id: 'counter', name: 'Second', role: 'counter' },
    { id: 'pad', name: 'Pad', role: 'pad' },
    { id: 'bass', name: 'Bass', role: 'bass' },
    { id: 'arp', name: 'Arpeggio', role: 'arp' },
    { id: 'perc', name: 'Percussion' },
    { id: 'drone', name: 'Tanpura' },
  ];
  const mix = song?.mix;
  return (
    <div className="mixer">
      {rows.map((r) => (
        <div key={r.id} className="mix-row">
          <span className="name">{r.name}</span>
          <div className="stack" style={{ gap: 4 }}>
            {r.role ? (
              <select aria-label={`${r.name} instrument`} value={gen.instruments[r.role]} onChange={(e) => onInstrument(r.role!, e.target.value)}>
                {instrumentsFor(r.role).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                {!instrumentsFor(r.role).some((i) => i.id === gen.instruments[r.role!]) && <option value={gen.instruments[r.role]}>{INSTRUMENTS[gen.instruments[r.role]]?.name ?? gen.instruments[r.role]}</option>}
              </select>
            ) : null}
            <input type="range" aria-label={`${r.name} volume`} min={0} max={100} value={Math.round((mix?.[r.id].gain ?? 0.7) * 100)} disabled={!mix} onChange={(e) => onMix(r.id, { gain: Number(e.target.value) / 100 })} />
          </div>
          <button className="tiny-toggle" aria-pressed={!!mix?.[r.id].mute} disabled={!mix} onClick={() => onMix(r.id, { mute: !mix?.[r.id].mute })} title="Mute">M</button>
          <button className="tiny-toggle" aria-pressed={!!mix?.[r.id].solo} disabled={!mix} onClick={() => onMix(r.id, { solo: !mix?.[r.id].solo })} title="Solo">S</button>
        </div>
      ))}
      {!mix && <p className="muted small">Generate a track to adjust volumes.</p>}
    </div>
  );
}
