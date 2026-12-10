// Tamil 2020s studio: pick a vibe, a raga and a catchy hook, stack song blocks (hook, drop, rap…),
// write lyrics that fit the tune, then build the whole track in one go.
import { useMemo, useState } from 'react';
import {
  PartyPopper, Megaphone, Heart, Flame, MicVocal, Guitar, CloudRain, Sprout, Disc3, Play, Shuffle, Sparkles, Rocket,
  ArrowUp, ArrowDown, Trash2, Plus, Minus, Wand2, Repeat, SlidersHorizontal, Check, ListMusic, Lightbulb,
} from 'lucide-react';
import { useStore, type TamilState } from '../state/store';
import { STYLES, type StyleId } from '../generate/styles';
import { GEN_VERSION, generateSong, paramsForStyle, type GenParams } from '../generate/arrange';
import { lineBeatsFor, TALAS } from '../generate/rhythm';
import { randomSeed } from '../generate/rng';
import { BLOCKS, BLOCK_ORDER, TEMPLATES, VIBES, VIBE_BY_STYLE, blockNames, blocksFromTemplate, lyricSkeleton, newBlock, planFromBlocks, type BlockType } from '../generate/tamil';
import { countSyllables, fitFor, parseLyrics, type Fit } from '../theory/syllables';
import { RAGA_BY_ID, getRaga } from '../theory/ragas';
import { ragaFeel } from '../theory/feel';
import { NOTE_NAMES } from '../theory/swaras';
import { player } from '../engine/player';
import { RagaPicker, Seg, Slider, Swara, Toggle } from './kit';
import { KolamMini } from './Kolam';
import { Timeline, usePlayhead } from './charts';
import { ScreenTips, Term } from './Help';
import { playScale } from './actions';
import { LyricHelper } from './LyricHelper';
import type { Song } from '../generate/types';

const ICONS: Record<string, typeof Heart> = {
  tKuthu: PartyPopper, tGaana: Megaphone, tMelody: Heart, tMass: Flame, tRap: MicVocal, tIndie: Guitar, tSoup: CloudRain, tFolk: Sprout, tRetro: Disc3,
};

function studioParams(t: TamilState, tonicPc: number, tonicOctave: number, plan = planFromBlocks(t.blocks)): GenParams {
  const st = STYLES[t.vibe] ?? STYLES.tKuthu;
  const ragaName = getRaga(t.ragaId).name;
  return {
    ...paramsForStyle(st.id, { ragaId: t.ragaId, tonicPc, tonicOctave, seed: t.seed, genVersion: t.genVersion ?? 1 }),
    bpm: t.bpm ?? st.bpm[2],
    plan,
    catchy: t.catchy,
    motifRepeat: 1,
    title: t.title.trim() || `${ragaName} · ${st.name}`,
  };
}

const HOOK_PLAN = [{ kind: 'pallavi' as const, name: 'Hook', lines: 2, intensity: 0.8 }];

export function TamilView() {
  const t = useStore((s) => s.tamil);
  const setTamil = useStore((s) => s.setTamil);
  const tonicPc = useStore((s) => s.tonicPc);
  const tonicOctave = useStore((s) => s.tonicOctave);
  const setTonic = useStore((s) => s.setTonic);
  const setRaga = useStore((s) => s.setRaga);
  const setGen = useStore((s) => s.setGen);
  const setSong = useStore((s) => s.setSong);
  const setTab = useStore((s) => s.setTab);
  const toast = useStore((s) => s.toast);
  const song = useStore((s) => s.song);
  const songSource = useStore((s) => s.songSource);
  const pos = usePlayhead();
  const [moved, setMoved] = useState<number | null>(null);

  const style = STYLES[t.vibe] ?? STYLES.tKuthu;
  const vibe = VIBE_BY_STYLE[style.id] ?? VIBES[0];
  const raga = getRaga(t.ragaId);
  const bpm = t.bpm ?? style.bpm[2];
  const L = lineBeatsFor(TALAS[style.tala] ?? TALAS.keherwa);
  const names = blockNames(t.blocks);
  const totalLines = t.blocks.reduce((a, b) => a + b.lines, 0);
  const seconds = Math.round((totalLines * L * 60) / bpm);

  // the full song is generated (silently) so lyrics can be checked against the real tune
  const paramsKey = JSON.stringify([t.vibe, t.ragaId, t.seed, bpm, t.catchy, t.blocks, tonicPc, tonicOctave, t.genVersion]);
  const preview = useMemo<Song>(() => generateSong(studioParams(t, tonicPc, tonicOctave)), [paramsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const hookNotes = useMemo(() => {
    const hook = generateSong(studioParams(t, tonicPc, tonicOctave, HOOK_PLAN));
    return hook.tracks[0].notes.filter((n) => n.t < L);
  }, [paramsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickVibe = (id: StyleId) => {
    const v = VIBE_BY_STYLE[id];
    const keepRaga = v.ragas.includes(t.ragaId);
    setTamil({ vibe: id, ragaId: keepRaga ? t.ragaId : v.ragas[0], template: v.template, blocks: blocksFromTemplate(v.template), bpm: null });
  };

  const playHook = (seed = t.seed, genVersion = t.genVersion) => {
    const p = studioParams({ ...t, seed, genVersion }, tonicPc, tonicOctave, HOOK_PLAN);
    const s = generateSong({ ...p, title: `Hook · ${p.title}` });
    setSong(s, 'tamil');
    player.load(s);
    player.setLoop({ start: 0, end: s.sections[0].end });
    void player.play(0);
  };

  const newHook = () => {
    const seed = randomSeed();
    setTamil({ seed, genVersion: GEN_VERSION });
    playHook(seed, GEN_VERSION);
  };

  const build = (over?: Partial<TamilState>) => {
    const state = { ...t, ...over };
    const p = studioParams(state, tonicPc, tonicOctave);
    const s = generateSong(p);
    setRaga(state.ragaId);
    setGen(p);
    setSong(s, 'tamil');
    player.setLoop(null);
    player.load(s);
    void player.play(0);
    toast(`“${s.title}” is ready and playing. Export it from the player, or open it in Create to change instruments.`, 'ok');
  };

  const surprise = () => {
    const v = VIBES[Math.floor(Math.random() * VIBES.length)];
    const over: Partial<TamilState> = {
      vibe: v.style, ragaId: v.ragas[Math.floor(Math.random() * v.ragas.length)], template: v.template,
      blocks: blocksFromTemplate(v.template), seed: randomSeed(), genVersion: GEN_VERSION, bpm: null, title: '',
    };
    setTamil(over);
    build(over);
  };

  const openInCreate = () => {
    const p = studioParams(t, tonicPc, tonicOctave);
    setRaga(t.ragaId);
    setGen(p);
    const s = generateSong(p);
    setSong(s, 'create');
    player.load(s, player.playing);
    setTab('create');
  };

  // ---- structure editing ----
  const setBlocks = (blocks: TamilState['blocks']) => setTamil({ blocks, template: '' });
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= t.blocks.length) return;
    const b = [...t.blocks];
    [b[i], b[j]] = [b[j], b[i]];
    setBlocks(b);
    setMoved(b[j].id);
  };
  const add = (type: BlockType) => { if (t.blocks.length < 16) setBlocks([...t.blocks, newBlock(type)]); };
  const remove = (i: number) => { if (t.blocks.length > 1) setBlocks(t.blocks.filter((_, k) => k !== i)); };
  const resize = (i: number, d: number) => setBlocks(t.blocks.map((b, k) => (k === i ? { ...b, lines: Math.max(1, Math.min(8, b.lines + d)) } : b)));

  // ---- lyric fit ----
  const fit = useMemo(() => {
    const secs = parseLyrics(t.lyrics);
    const lead = preview.tracks[0].notes;
    return secs.map((ls) => {
      const sec = preview.sections.find((s) => s.name.toLowerCase() === ls.name.toLowerCase());
      const blockType = sec ? t.blocks[preview.sections.indexOf(sec)]?.type : undefined;
      const rap = blockType === 'rap';
      return {
        name: ls.name,
        found: !!sec,
        lines: ls.lines.map((text, i) => {
          const syl = countSyllables(text);
          if (!sec) return { text, syl, notes: 0, fit: 'empty' as Fit, rap };
          const a = sec.start + i * L;
          const notes = lead.filter((n) => n.t >= a - 1e-6 && n.t < a + L - 1e-6 && n.d >= 0.2).length;
          const f: Fit = rap ? (syl < L * 1.5 ? 'short' : syl > L * 3 ? 'long' : 'good') : i * L >= sec.end - sec.start ? 'long' : fitFor(syl, notes);
          return { text, syl, notes, fit: f, rap };
        }),
      };
    });
  }, [t.lyrics, preview, t.blocks, L]);

  const isTamilSong = song && (songSource === 'tamil') && song.sections.length > 1;

  return (
    <div className="stack tamil">
      <section className="tamil-hero">
        <div className="tamil-hero-bg" aria-hidden="true" />
        <div className="tamil-hero-body">
          <span className="chip gold"><Sparkles size={13} /> New</span>
          <h1>Tamil 2020s Studio</h1>
          <p className="lede">Build a track the way today’s Tamil songs are built: a catchy hook first, a big drop, room for a rap verse, and lyrics that fit the tune.</p>
          <div className="row">
            <button className="btn primary big" onClick={() => build()}><Rocket size={18} /> Build my track</button>
            <button className="btn big" onClick={surprise}><Shuffle size={18} /> Surprise me</button>
          </div>
          <ol className="tamil-steps" aria-label="Steps">
            <li><b>1</b> Vibe</li><li><b>2</b> Raga &amp; hook</li><li><b>3</b> Structure</li><li><b>4</b> Lyrics</li>
          </ol>
        </div>
      </section>

      <ScreenTips id="tamil" steps={[
        <>Pick a <b>vibe</b> (kuthu, gaana, soft melody, mass BGM, rap…). It sets the beat, instruments and speed.</>,
        <>Choose a <Term k="raga">raga</Term>, then press <b>New hook</b> until you hear a tune you like. That hook is kept for the whole song.</>,
        <>Stack song <b>blocks</b> — <Term k="hook">Hook</Term>, Verse, <Term k="drop">Drop</Term>, Rap — or start from a ready-made structure.</>,
        <>Optional: type your lyrics. Each line shows whether the words fit the notes. Then press <b>Build my track</b>.</>,
      ]} />

      {/* ---------------------------------------------------------------- 1 vibe */}
      <div className="section-title"><h2>1 · Pick a vibe</h2><span className="muted small">{VIBES.length} modern Tamil sounds</span></div>
      <div className="vibe-grid">
        {VIBES.map((v) => {
          const st = STYLES[v.style];
          const Icon = ICONS[v.style] ?? Sparkles;
          return (
            <button key={v.style} className="vibe-card" aria-pressed={t.vibe === v.style} style={{ ['--vc' as string]: v.color }} onClick={() => pickVibe(v.style)}>
              <span className="vibe-icon"><Icon size={22} /></span>
              <b>{st.name}</b>
              <span className="vibe-feel">{st.feel}</span>
              <span className="vibe-meta">{st.bpm[0]}–{st.bpm[1]} BPM</span>
              {t.vibe === v.style && <Check size={18} className="vibe-check" />}
            </button>
          );
        })}
      </div>

      {/* ---------------------------------------------------------------- 2 raga + hook */}
      <div className="section-title"><h2>2 · Raga &amp; hook</h2><span className="muted small">The raga sets the mood; the hook is the line people remember</span></div>
      <div className="grid2 align-start">
        <div className="panel stack">
          <span className="label muted small">Ragas that suit <b>{vibe.short}</b></span>
          <div className="raga-chips">
            {vibe.ragas.filter((id) => RAGA_BY_ID[id]).map((id) => {
              const r = RAGA_BY_ID[id];
              return (
                <div key={id} className="raga-chip" aria-pressed={t.ragaId === id}>
                  <button className="raga-chip-main" onClick={() => setTamil({ ragaId: id })}>
                    <KolamMini raga={r} size={30} />
                    <span><b>{r.name}</b><span className="feel">{ragaFeel(r).tagline}</span></span>
                  </button>
                  <button className="icon-btn small-icon" aria-label={`Hear ${r.name}`} onClick={() => playScale(r.id, 'both')}><Play size={14} /></button>
                </div>
              );
            })}
          </div>
          <RagaPicker label="Or any raga" value={t.ragaId} onChange={(id) => setTamil({ ragaId: id })} />
          <div className="field">
            <span className="label">Who sings?</span>
            <Seg value={tonicOctave === 3 && tonicPc === 1 ? 'male' : tonicOctave === 3 && tonicPc === 8 ? 'female' : 'keep'} onChange={(v) => {
              if (v === 'male') setTonic(1, 3); else if (v === 'female') setTonic(8, 3); else setTonic(tonicPc, 4);
            }} options={[{ v: 'male', l: 'Male (Sa C#)' }, { v: 'female', l: 'Female (Sa G#)' }, { v: 'keep', l: `Instrumental (Sa ${NOTE_NAMES[tonicPc]})` }]} />
          </div>
          <Slider label="Speed" value={bpm} min={Math.max(50, style.bpm[0] - 10)} max={style.bpm[1] + 10} onChange={(v) => setTamil({ bpm: v })} format={(v) => `${v} BPM`} />
        </div>

        <div className="panel stack hook-lab">
          <div className="row"><ListMusic size={18} /><b className="grow">Hook lab</b><span className="muted small">{raga.name} · {style.name}</span></div>
          <div className="hook-notes" aria-label="Hook notes">
            {hookNotes.map((n, i) => <span key={`${t.seed}-${i}`} className="hook-note" style={{ ['--i' as string]: i }}><Swara raga={raga} pitch={n.p} /></span>)}
          </div>
          <div className="row">
            <button className="btn primary" onClick={() => playHook()}><Play size={16} /> Play hook</button>
            <button className="btn" onClick={newHook}><Wand2 size={16} /> New hook</button>
            <button className="btn ghost" onClick={() => player.setLoop(null)}><Repeat size={16} /> Stop looping</button>
          </div>
          <Toggle label="Catchy hook" hint="Builds the hook from one short phrase repeated and lifted, so it is easy to sing back." checked={t.catchy} onChange={(catchy) => setTamil({ catchy })} />
          <div className="field">
            <label htmlFor="tamil-title">Song name</label>
            <input id="tamil-title" type="text" placeholder={`${raga.name} · ${style.name}`} value={t.title} onChange={(e) => setTamil({ title: e.target.value })} />
          </div>
        </div>
      </div>

      {/* ---------------------------------------------------------------- 3 structure */}
      <div className="section-title"><h2>3 · Song structure</h2><span className="muted small">{t.blocks.length} blocks · about {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span></div>
      <div className="row template-row">
        {TEMPLATES.map((tp) => (
          <button key={tp.id} className={`chip ${t.template === tp.id ? 'gold' : 'plain'}`} aria-pressed={t.template === tp.id} title={tp.blurb} onClick={() => setTamil({ template: tp.id, blocks: blocksFromTemplate(tp.id) })}>
            {tp.name}
          </button>
        ))}
      </div>
      {t.template && <p className="muted small">{TEMPLATES.find((x) => x.id === t.template)?.blurb}</p>}

      <div className="struct-strip" aria-hidden="true">
        {t.blocks.map((b, i) => (
          <span key={b.id} className="struct-seg" style={{ flexGrow: b.lines, background: BLOCKS[b.type].color }} title={names[i]}>{names[i]}</span>
        ))}
      </div>

      <ol className="blocks">
        {t.blocks.map((b, i) => {
          const d = BLOCKS[b.type];
          return (
            <li key={b.id} className={`block ${moved === b.id ? 'moved' : ''}`} style={{ ['--bc' as string]: d.color }} onAnimationEnd={() => setMoved(null)}>
              <span className="block-num">{i + 1}</span>
              <span className="block-main"><b>{names[i]}</b><span className="muted small">{d.hint}</span></span>
              <span className="block-lines" title="How many lines (each line is two bars)">
                <button className="icon-btn small-icon" aria-label="Fewer lines" onClick={() => resize(i, -1)}><Minus size={14} /></button>
                <output>{b.lines} line{b.lines > 1 ? 's' : ''}</output>
                <button className="icon-btn small-icon" aria-label="More lines" onClick={() => resize(i, 1)}><Plus size={14} /></button>
              </span>
              <span className="block-tools">
                <button className="icon-btn small-icon" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={15} /></button>
                <button className="icon-btn small-icon" aria-label="Move down" disabled={i === t.blocks.length - 1} onClick={() => move(i, 1)}><ArrowDown size={15} /></button>
                <button className="icon-btn small-icon" aria-label="Remove" disabled={t.blocks.length <= 1} onClick={() => remove(i)}><Trash2 size={15} /></button>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="add-blocks">
        <span className="muted small">Add a block:</span>
        {BLOCK_ORDER.map((bt) => (
          <button key={bt} className="add-block" style={{ ['--bc' as string]: BLOCKS[bt].color }} title={BLOCKS[bt].hint} onClick={() => add(bt)} disabled={t.blocks.length >= 16}>
            <Plus size={13} /> {BLOCKS[bt].name}
          </button>
        ))}
      </div>

      {/* ---------------------------------------------------------------- 4 lyrics */}
      <div className="section-title"><h2>4 · Lyrics <span className="muted small" style={{ fontWeight: 400 }}>(optional)</span></h2><span className="muted small">Tamil script, Tanglish or English</span></div>
      <div className="grid2 align-start">
        <div className="stack">
          <textarea className="lyrics" rows={12} aria-label="Lyrics" spellCheck={false}
            placeholder={'[Hook]\nWrite 2–4 short lines here\n\n[Verse 1]\nTell the story…'}
            value={t.lyrics} onChange={(e) => setTamil({ lyrics: e.target.value })} />
          <div className="row">
            <button className="btn small" onClick={() => setTamil({ lyrics: (t.lyrics.trim() ? t.lyrics.trim() + '\n\n' : '') + lyricSkeleton(t.blocks) })}><ListMusic size={14} /> Add section headers</button>
            {t.lyrics && <button className="btn small ghost" onClick={() => setTamil({ lyrics: '' })}>Clear</button>}
          </div>
          <LyricHelper blocks={t.blocks} song={preview} lineBeats={L} style={style.id} lyrics={t.lyrics} onApply={(lyrics) => setTamil({ lyrics })} />
          <div className="panel flat stack" style={{ gap: 6 }}>
            <div className="row"><Lightbulb size={16} /><b>Tips for a {vibe.short.toLowerCase()} song</b></div>
            <ul className="list-plain">{vibe.tips.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        </div>
        <div className="panel stack lyric-fit">
          <b>Do the words fit the tune?</b>
          {!fit.length && <p className="muted small">Type lyrics with headers like <span className="kbd">[Hook]</span> or <span className="kbd">[Verse 1]</span>. Each line is matched to a line of the melody: about one syllable per note sings best.</p>}
          {fit.map((sec, si) => (
            <div key={si} className="fit-sec">
              <div className="row"><b className="grow">{sec.name}</b>{!sec.found && <span className="chip plain">No “{sec.name}” block in the structure</span>}</div>
              {sec.lines.map((ln, i) => (
                <div key={i} className={`fit-line fit-${ln.fit}`}>
                  <span className="fit-text">{ln.text}</span>
                  <span className="fit-num">{ln.syl} syl{sec.found ? (ln.rap ? ` · aim ${Math.round(L * 1.5)}–${L * 3}` : ` · ${ln.notes} notes`) : ''}</span>
                  <span className="fit-badge">{ln.fit === 'good' ? 'Fits' : ln.fit === 'long' ? (ln.notes && !ln.rap ? `Cut ~${ln.syl - ln.notes}` : 'Too long') : ln.fit === 'short' ? (ln.rap ? 'Add words' : 'Hold notes') : '—'}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* ---------------------------------------------------------------- build */}
      <div className="build-bar">
        <div className="grow">
          <b>{t.title.trim() || `${raga.name} · ${style.name}`}</b>
          <span className="muted small"> · {vibe.short} · {bpm} BPM · {names.join(' → ')}</span>
        </div>
        <button className="btn" onClick={openInCreate}><SlidersHorizontal size={16} /> Change instruments &amp; mix</button>
        <button className="btn primary big" onClick={() => build()}><Rocket size={18} /> Build my track</button>
      </div>

      {isTamilSong && song && (
        <div className="panel stack page-pop">
          <div className="row"><b className="grow">{song.title}</b><span className="muted small">{song.bpm} BPM · {Math.round((song.lengthBeats * 60) / song.bpm)} s</span></div>
          <Timeline song={song} position={pos} onSeek={(b) => player.seek(b)} onSection={(s) => player.setLoop(player.loop && player.loop.start === s.start ? null : { start: s.start, end: s.end })} loop={player.loop} />
          <span className="muted small">Tap a coloured part to loop it. Export audio or MIDI from the player at the bottom.</span>
        </div>
      )}
    </div>
  );
}
