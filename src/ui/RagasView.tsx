import { useMemo, useState } from 'react';
import { Play, Wand2, PenLine, Star, Shuffle, Copy, Sun, Music2 } from 'lucide-react';
import { useStore } from '../state/store';
import { RAGAS, MOODS, getRaga, melaOf, janyasOf, similarRagas, grahaBhedam, searchRagas, type Raga } from '../theory/ragas';
import { SONG_SOURCES } from '../theory/songs';
import { KolamMini, Kolam } from './Kolam';
import { Seg, ScaleLine, Modal } from './kit';
import { playPhrase, playScale, ragaSummaryText, copyText } from './actions';
import { generateSong, paramsForStyle } from '../generate/arrange';
import { player } from '../engine/player';
import { randomSeed } from '../generate/rng';
import { ScreenTips, Term } from './Help';
import { ragaFeel } from '../theory/feel';
import { MeterBars, RagaGuide, playRagaHook } from './RagaGuide';

type Filter = 'popular' | 'favorites' | 'films' | 'all' | 'mela' | 'pentatonic' | 'vakra';

/** Same raga for everyone on a given day, cycling through the popular ones. */
function ragaOfTheDay(): Raga {
  const pool = RAGAS.filter((r) => r.common && r.songs.length > 0);
  const d = new Date();
  const n = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  return pool[(n * 7919) % pool.length] ?? RAGAS[0];
}

export function RagasView() {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('popular');
  const [mood, setMood] = useState<string | null>(null);
  const open = useStore((s) => s.openRaga);
  const favorites = useStore((s) => s.favorites);
  const recent = useStore((s) => s.recent);
  const today = useMemo(ragaOfTheDay, []);
  const list = useMemo(() => {
    let l = searchRagas(q);
    if (filter === 'popular') l = l.filter((r) => r.common);
    if (filter === 'favorites') l = l.filter((r) => favorites.includes(r.id));
    if (filter === 'films') l = l.filter((r) => r.songs.length > 0);
    if (filter === 'mela') l = l.filter((r) => r.isMela);
    if (filter === 'pentatonic') l = l.filter((r) => r.klass.startsWith('audava-audava'));
    if (filter === 'vakra') l = l.filter((r) => r.vakra);
    if (mood) l = l.filter((r) => r.mood.includes(mood));
    if (filter === 'films') l = [...l].sort((a, b) => b.songs.length - a.songs.length);
    return l;
  }, [q, filter, mood, favorites]);
  const songCount = RAGAS.reduce((a, r) => a + r.songs.length, 0);

  return (
    <div className="stack">
      <div>
        <h1>Raga library</h1>
        <p className="lede">{RAGAS.length} ragas, each with a plain description of its mood, and {songCount} film-song examples. Tap any raga to hear it.</p>
      </div>
      <ScreenTips id="ragas" steps={[
        <>Every raga card shows its <b>mood in a few words</b> (e.g. “Sad, full of longing”). Use the mood buttons to filter.</>,
        <>Tap a raga to <b>hear its scale</b>, see famous film songs, and make a song in it.</>,
        <>Tap ☆ to keep favourites. Press <b>Surprise me</b> to discover something new.</>,
      ]} />
      {!q && <RagaGuide />}
      {!q && (
        <div className="today panel">
          <KolamMini raga={today} size={64} />
          <div className="grow stack" style={{ gap: 4 }}>
            <span className="muted small"><Sun size={14} style={{ verticalAlign: '-2px' }} /> Raga of the day</span>
            <b className="today-name">{today.name}</b>
            <span className="feel">{ragaFeel(today).tagline}</span>
            <span className="muted small">{today.songs[0] ? `e.g. “${today.songs[0].song}” (${today.songs[0].film})` : ''}</span>
          </div>
          <div className="row">
            <button className="btn small" onClick={() => playScale(today.id, 'both')}><Play size={14} /> Listen</button>
            <button className="btn small primary" onClick={() => open(today.id)}>Explore</button>
          </div>
        </div>
      )}
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input type="search" placeholder="Search a raga, film song, film, mood or melakarta number" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search ragas" />
        <button className="btn" title="Open a random raga (R)" onClick={() => { const pool = RAGAS.filter((r) => r.common); open(pool[Math.floor(Math.random() * pool.length)].id); }}><Shuffle size={18} /> <span className="hide-sm">Surprise me</span></button>
      </div>
      {!q && recent.length > 0 && (
        <div className="row">
          <span className="muted small">Recently viewed:</span>
          {recent.slice(0, 8).map((id) => <button key={id} className="chip plain" onClick={() => open(id)}>{getRaga(id).name}</button>)}
        </div>
      )}
      <Seg value={filter} onChange={setFilter} options={[{ v: 'popular', l: 'Popular' }, { v: 'favorites', l: `★ Favourites${favorites.length ? ` (${favorites.length})` : ''}` }, { v: 'films', l: 'With film songs' }, { v: 'all', l: 'All' }, { v: 'mela', l: 'Parent ragas' }, { v: 'pentatonic', l: 'Simple 5-note' }, { v: 'vakra', l: 'Zig-zag' }]} />
      <div className="row">
        {MOODS.map((m) => (
          <button key={m} className={`chip ${mood === m ? 'gold' : 'plain'}`} aria-pressed={mood === m} onClick={() => setMood(mood === m ? null : m)}>{m}</button>
        ))}
      </div>
      <div className="raga-list">
        {list.map((r) => (
          <button key={r.id} className="raga-card" onClick={() => open(r.id)}>
            <KolamMini raga={r} size={56} />
            <span>
              <b>{r.name}{favorites.includes(r.id) && <Star size={14} className="fav-star" fill="currentColor" />}</b>
              <span className="feel">{ragaFeel(r).tagline}</span>
              <span className="sc">{r.notes.length}-note raga{r.songs.length ? ` · ${r.songs.length} film songs` : ''}</span>
            </span>
          </button>
        ))}
      </div>
      {!list.length && <div className="empty"><p>{filter === 'favorites' && !favorites.length ? 'No favourites yet. Open a raga and tap the star to keep it here.' : 'No raga matches. Clear the filters or search another name.'}</p></div>}
    </div>
  );
}

export function RagaDetail() {
  const id = useStore((s) => s.libraryRaga);
  const store = useStore();
  if (!id) return null;
  const r = getRaga(id);
  const close = () => store.openRaga(null);
  const create = () => {
    store.setRaga(r.id);
    const p = { ...store.gen, ...paramsForStyle(store.gen.style, { ragaId: r.id, tonicPc: store.tonicPc, tonicOctave: store.tonicOctave, seed: randomSeed() }), instruments: store.gen.instruments };
    store.setGen(p);
    const song = generateSong(p);
    store.setSong(song, 'create');
    player.load(song);
    void player.play(0);
    close();
    store.setTab('create');
  };
  return (
    <Modal title={r.name} onClose={close}>
      <DetailBody r={r} onCreate={create} onCompose={() => { store.setRaga(r.id); close(); store.setTab('compose'); }} onOpen={(x) => store.openRaga(x)} />
    </Modal>
  );
}

function DetailBody({ r, onCreate, onCompose, onOpen }: { r: Raga; onCreate: () => void; onCompose: () => void; onOpen: (id: string) => void }) {
  const fav = useStore((s) => s.favorites.includes(r.id));
  const toggleFavorite = useStore((s) => s.toggleFavorite);
  const toast = useStore((s) => s.toast);
  const mela = melaOf(r);
  const janyas = r.isMela ? janyasOf(r.mela) : [];
  const sim = similarRagas(r, 6);
  const gb = grahaBhedam(r).slice(0, 6);
  return (
    <div className="stack">
      <div className="hero">
        <Kolam raga={r} center={r.isMela ? `Mela ${r.mela}` : ''} />
        <div className="stack" style={{ gap: 10 }}>
          <div className="feel-box">
            <span className="feel big-feel">{ragaFeel(r).tagline}</span>
            <p>{ragaFeel(r).describe}</p>
          </div>
          <MeterBars raga={r} />
          {r.aliases.length > 0 && <span className="muted small">Also called {r.aliases.join(', ')}</span>}
          <p className="muted small">
            {r.isMela ? <><Term k="melakarta">Parent raga</Term> no. {r.mela} · {r.chakra} chakra</> : <><Term k="janya">Child raga</Term> of <a href="#" onClick={(e) => { e.preventDefault(); onOpen(mela.id); }}>{mela.name}</a> ({r.mela})</>} · {r.notes.length} notes
            {r.vakra ? <> · <Term k="vakra">zig-zag</Term></> : ''}{r.bhashanga ? <> · borrows <Term k="anya">outside notes</Term></> : ''}
          </p>
          <ScaleLine raga={r} which="aro" />
          <ScaleLine raga={r} which="avaro" />
          {r.about && <p>{r.about}</p>}
          <div className="row">
            {r.mood.map((m) => <span key={m} className="chip">{m}</span>)}
            {r.time && <span className="chip gold">{r.time}</span>}
            {r.hindustani && <span className="chip plain">Hindustani: {r.hindustani}</span>}
          </div>
          <div className="row">
            <button className="btn" onClick={() => playScale(r.id, 'both')}><Play size={16} /> Hear it</button>
            <button className="btn" onClick={() => playRagaHook(r)} title="A short catchy hook in a style that suits this raga"><Music2 size={16} /> Hear it in a tune</button>
            <button className="btn primary" onClick={onCreate}><Wand2 size={16} /> Make a song in {r.name}</button>
            <button className="btn ghost" onClick={onCompose}><PenLine size={16} /> Write my own tune</button>
          </div>
          <div className="row">
            <button className="btn small" aria-pressed={fav} onClick={() => { toggleFavorite(r.id); toast(fav ? `Removed ${r.name} from favourites` : `Added ${r.name} to favourites`, 'ok'); }}>
              <Star size={14} fill={fav ? 'currentColor' : 'none'} className={fav ? 'fav-star' : ''} /> {fav ? 'Favourite' : 'Add to favourites'}
            </button>
            <button className="btn small" onClick={async () => toast((await copyText(ragaSummaryText(r.id))) ? 'Raga details copied' : 'Copy not allowed here', 'ok')}><Copy size={14} /> Copy details</button>
          </div>
        </div>
      </div>

      {r.phrases.length > 0 && (
        <>
          <div className="section-title"><h3>Famous phrases</h3><span className="muted small">short patterns that make {r.name} recognisable · tap to hear</span></div>
          <div className="row">
            {r.phrases.map((p) => (
              <button key={p} className="btn small" onClick={() => playPhrase(r.id, p)}><Play size={14} /> <span style={{ fontFamily: 'var(--mono)' }}>{p}</span></button>
            ))}
          </div>
        </>
      )}

      {r.songs.length > 0 && (
        <>
          <div className="section-title"><h3>Film songs</h3><span className="muted small">community attributions</span></div>
          <table className="songs stack">
            <thead><tr><th>Song</th><th>Film</th><th>Language</th><th>Composer</th></tr></thead>
            <tbody>
              {r.songs.map((s) => (
                <tr key={s.song + s.film}>
                  <td data-l="Song"><b>{s.song}</b></td>
                  <td data-l="Film">{s.film}{s.year ? ` (${s.year})` : ''}</td>
                  <td data-l="Language">{s.lang}</td>
                  <td data-l="Composer">{s.composer ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">Sources: {SONG_SOURCES.map((s, i) => <span key={s.url}>{i ? ' · ' : ''}<a href={s.url} target="_blank" rel="noreferrer">{s.title}</a></span>)}</p>
        </>
      )}

      {gb.length > 0 && (
        <>
          <div className="section-title"><h3>Same notes, different home note</h3><span className="muted small"><Term k="graha">graha bhedam</Term></span></div>
          <div className="row">{gb.map(({ raga, shift }) => <button key={raga.id + shift} className="chip plain" onClick={() => onOpen(raga.id)}>{raga.name} (from {r.labels[shift] ?? shift})</button>)}</div>
        </>
      )}

      {janyas.length > 0 && (
        <>
          <div className="section-title"><h3>Child ragas of {r.name}</h3></div>
          <div className="row">{janyas.map((j) => <button key={j.id} className="chip" onClick={() => onOpen(j.id)}>{j.name}</button>)}</div>
        </>
      )}

      <div className="section-title"><h3>Similar-sounding ragas</h3></div>
      <div className="row">{sim.map(({ raga }) => <button key={raga.id} className="chip plain" onClick={() => onOpen(raga.id)}>{raga.name}</button>)}</div>
    </div>
  );
}
