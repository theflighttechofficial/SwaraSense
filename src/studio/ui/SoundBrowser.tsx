// Sound browser: every factory, user and sound-pack preset in one searchable list, with categories, subcategories,
// genre and mood tags, favourites, recently used sounds, user folders, preview and one-click use on the selected
// track. Also the sample library and the sound-pack manager (install, remove, make a pack), and preset import/export.
import { useMemo, useRef, useState } from 'react';
import { Search, Star, Play, Square, FolderPlus, Folder, Clock, Package, AudioLines, Download, Upload, Trash2, Pencil, Check, X, Library, User } from 'lucide-react';
import { useStore } from '../../state/store';
import { saveBlob } from '../../platform/platform';
import { unlockAudio } from '../../engine/context';
import { studioEngine } from '../engine';
import { PRESET_CATEGORIES } from '../instruments/presets';
import { applyPick, rangeOf } from '../instruments/pick';
import { newTrack, type Track } from '../model';
import { useStudio, updateTrack } from '../store';
import {
  addFolder, deletePreset, exportPack, exportPresets, importPresetText, importSampleFiles, installPack, removeFolder, removePack, removeSample,
  renameFolder, toggleFavourite, touchRecent, updatePreset, useLibrary,
} from '../library/library';
import type { UserPreset } from '../library/presetIO';
import { factoryItems, searchSounds, subsOf, userItem, type SoundFilter, type SoundItem } from '../library/search';
import { GENRES, MOODS } from '../library/meta';
import { loadSample, SAMPLE_ACCEPT } from '../library/sampleStore';
import { noteLabel } from '../library/automap';
import { patchSamples } from '../instruments/sampler';
import { slug } from '../library/packs';
import { ENGINE_INFO, fmtBytes, fmtSecs, phraseFor, projectSampleRefs, readFiles, useUserLookup } from './sounds';

type KindSel = 'track' | 'instrument' | 'drums' | 'any';
const fileSafe = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'sounds';
const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export function SoundBrowser() {
  const project = useStudio((s) => s.project);
  const selTrackId = useStudio((s) => s.selTrack);
  const toast = useStore((s) => s.toast);
  const lib = useLibrary();
  const lookup = useUserLookup();
  const [source, setSource] = useState('all');
  const [q, setQ] = useState('');
  const [kindSel, setKindSel] = useState<KindSel>('track');
  const [category, setCategory] = useState('');
  const [sub, setSub] = useState('');
  const [genres, setGenres] = useState<string[]>([]);
  const [moods, setMoods] = useState<string[]>([]);
  const [selId, setSelId] = useState('');
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const importIn = useRef<HTMLInputElement>(null);

  const selTrack = project.tracks.find((t) => t.id === selTrackId);
  const items = useMemo(() => [...factoryItems(), ...lib.presets.map(userItem)], [lib.presets]);
  const trackKind = selTrack?.kind === 'drums' ? 'drums' : selTrack?.kind === 'instrument' ? 'instrument' : undefined;
  const kind = kindSel === 'track' ? trackKind : kindSel === 'any' ? undefined : kindSel;
  const filter: SoundFilter = { q, kind, category: category || undefined, sub: sub || undefined, genres, moods };
  if (source === 'favs') filter.ids = lib.favs;
  else if (source === 'recent') filter.ids = lib.recents;
  else if (source === 'mine') filter.source = 'user';
  else if (source.startsWith('folder:')) { filter.source = 'user'; filter.folder = source.slice(7); }
  else if (source.startsWith('pack:')) filter.pack = source.slice(5);
  const list = searchSounds(items, filter);
  const cats = [...PRESET_CATEGORIES, 'Sampler'].filter((c) => items.some((i) => i.category === c && (!kind || i.kind === kind)));
  const subs = category ? subsOf(items.filter((i) => !kind || i.kind === kind), category) : [];
  const sel = items.find((i) => i.id === selId) ?? null;
  const packName = (id?: string) => lib.packs.find((k) => k.id === id)?.name ?? id ?? '';

  const valueOf = (it: SoundItem) => (it.source === 'factory' ? `p:${it.id}` : `u:${it.id}`);
  const trackFor = (it: SoundItem): Track => applyPick(selTrack && selTrack.kind === it.kind ? selTrack : newTrack(it.kind, it.name, 0), valueOf(it), lookup);
  const preview = (it: SoundItem) => {
    const tr = trackFor(it);
    void studioEngine.audition(tr, phraseFor(tr, project.tonicMidi, rangeOf(tr, lookup)), project);
  };
  const use = (it: SoundItem) => {
    const s = useStudio.getState();
    const cur = s.project.tracks.find((t) => t.id === s.selTrack);
    if (cur && cur.kind === it.kind) {
      s.edit(`Sound: ${it.name}`, (p) => updateTrack(p, cur.id, (t) => applyPick(t, valueOf(it), lookup)));
      toast(`“${cur.name}” now plays ${it.name}`, 'ok');
    } else {
      const t = applyPick(newTrack(it.kind, it.name, s.project.tracks.length), valueOf(it), lookup);
      s.edit(`Add track: ${it.name}`, (p) => ({ ...p, tracks: [...p.tracks, t] }));
      s.select(t.id, null);
      toast(`Added a ${it.kind === 'drums' ? 'drum' : 'instrument'} track playing ${it.name}`, 'ok');
    }
    void touchRecent(it.id);
  };
  const labelForUse = (it: SoundItem) => (selTrack && selTrack.kind === it.kind ? `Use on “${selTrack.name}”` : `Add as a new ${it.kind === 'drums' ? 'drum' : 'instrument'} track`);

  const importPresets = async (f: File) => {
    try {
      const res = await importPresetText(await f.text());
      toast(`${res.added.length} preset(s) imported${res.warnings.length ? `. ${res.warnings.slice(0, 2).join(' · ')}${res.warnings.length > 2 ? ` (+${res.warnings.length - 2} more)` : ''}` : ''}`, res.added.length ? 'ok' : 'info');
      if (res.added.length) setSource('mine');
    } catch (e) { toast((e as Error).message, 'error'); }
  };
  const mineInView = list.filter((i) => i.source === 'user').map((i) => i.id);
  const exportView = async () => {
    const name = source.startsWith('folder:') ? source.slice(7) : 'my-sounds';
    toast(await saveBlob(exportPresets(mineInView), `${fileSafe(name)}.swarapreset.json`), 'ok');
  };
  const count = (f: SoundFilter) => searchSounds(items, { kind, ...f }).length;
  const src = (id: string, icon: React.ReactNode, label: string, n?: number) => (
    <button className={`st-sb-srcbtn ${source === id ? 'on' : ''}`} aria-pressed={source === id} onClick={() => { setSource(id); setSelId(''); }}>
      {icon}<span>{label}</span>{n !== undefined && <em>{n}</em>}
    </button>
  );

  return (
    <div className="st-sb">
      <nav className="st-sb-side" aria-label="Sound sources">
        {src('all', <Library size={14} />, 'All sounds', count({}))}
        {src('favs', <Star size={14} />, 'Favourites', count({ ids: lib.favs }))}
        {src('recent', <Clock size={14} />, 'Recently used', count({ ids: lib.recents }))}
        {src('mine', <User size={14} />, 'My sounds', count({ source: 'user' }))}
        <div className="st-sb-sidehead">Folders <button className="st-mini icon" title="New folder" onClick={() => setNewFolder('')}><FolderPlus size={13} /></button></div>
        {newFolder !== null && (
          <form className="st-sb-inline" onSubmit={(e) => { e.preventDefault(); void addFolder(newFolder).then(() => setNewFolder(null)); }}>
            <input autoFocus type="text" value={newFolder} maxLength={60} placeholder="Folder name" onChange={(e) => setNewFolder(e.target.value)} />
            <button className="st-mini icon" type="submit" title="Create"><Check size={13} /></button>
            <button className="st-mini icon" type="button" title="Cancel" onClick={() => setNewFolder(null)}><X size={13} /></button>
          </form>
        )}
        {lib.folders.map((f) => renaming?.from === f ? (
          <form key={f} className="st-sb-inline" onSubmit={(e) => { e.preventDefault(); void renameFolder(f, renaming.to).then(() => { setRenaming(null); if (source === `folder:${f}`) setSource(`folder:${renaming.to.trim()}`); }); }}>
            <input autoFocus type="text" value={renaming.to} maxLength={60} onChange={(e) => setRenaming({ from: f, to: e.target.value })} />
            <button className="st-mini icon" type="submit" title="Rename"><Check size={13} /></button>
            <button className="st-mini icon" type="button" title="Cancel" onClick={() => setRenaming(null)}><X size={13} /></button>
          </form>
        ) : (
          <div key={f} className="st-sb-folder">
            {src(`folder:${f}`, <Folder size={14} />, f, count({ source: 'user', folder: f }))}
            <button className="st-mini icon" title="Rename folder" onClick={() => setRenaming({ from: f, to: f })}><Pencil size={12} /></button>
            <button className="st-mini icon" title="Remove folder (its presets move to the top level)" onClick={() => { if (confirm(`Remove the folder “${f}”? Its presets are kept and move to the top level.`)) { void removeFolder(f); if (source === `folder:${f}`) setSource('mine'); } }}><Trash2 size={12} /></button>
          </div>
        ))}
        {!lib.folders.length && newFolder === null && <div className="st-sb-none">No folders yet</div>}
        <div className="st-sb-sidehead">Sound packs</div>
        {lib.packs.map((k) => <div key={k.id}>{src(`pack:${k.id}`, <Package size={14} />, k.name, count({ pack: k.id }))}</div>)}
        {src('packs', <Package size={14} />, 'Manage packs…')}
        <div className="st-sb-sidehead">Samples</div>
        {src('samples', <AudioLines size={14} />, 'Sample library', lib.samples.length)}
        {lib.error && <div className="st-err">Library storage is unavailable: {lib.error}</div>}
      </nav>

      {source === 'samples' ? <SampleManager /> : source === 'packs' ? <PackManager onBrowse={(id) => setSource(`pack:${id}`)} /> : (
        <div className="st-sb-main">
          <div className="st-sb-bar">
            <label className="st-sb-search"><Search size={14} />
              <input type="search" value={q} placeholder={`Search ${items.length} sounds: name, style, mood, instrument…`} aria-label="Search sounds" onChange={(e) => setQ(e.target.value)} />
            </label>
            <select value={kindSel} aria-label="Kind of sound" onChange={(e) => setKindSel(e.target.value as KindSel)}>
              <option value="track">{trackKind ? `For this track (${trackKind === 'drums' ? 'drum kits' : 'instruments'})` : 'For this track (all)'}</option>
              <option value="instrument">Instruments</option>
              <option value="drums">Drum kits</option>
              <option value="any">Everything</option>
            </select>
            <select value={category} aria-label="Category" onChange={(e) => { setCategory(e.target.value); setSub(''); }}>
              <option value="">All categories</option>
              {cats.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            {subs.length > 1 && (
              <select value={sub} aria-label="Subcategory" onChange={(e) => setSub(e.target.value)}>
                <option value="">All {category.toLowerCase()}</option>
                {subs.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            )}
            <span className="st-sp" />
            <button className="st-mini" onClick={() => importIn.current?.click()} title="Import presets from a .swarapreset.json file"><Upload size={13} /> Import presets</button>
            <button className="st-mini" disabled={!mineInView.length} onClick={() => void exportView()} title="Save your presets shown here to a file"><Download size={13} /> Export {mineInView.length || ''}</button>
            <input ref={importIn} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importPresets(f); e.target.value = ''; }} />
          </div>
          <div className="st-chips">
            <span className="muted">Genre</span>
            {Object.entries(GENRES).map(([id, label]) => <button key={id} className={`st-chipbtn ${genres.includes(id) ? 'on' : ''}`} aria-pressed={genres.includes(id)} onClick={() => setGenres(flip(genres, id))}>{label}</button>)}
          </div>
          <div className="st-chips">
            <span className="muted">Mood</span>
            {Object.entries(MOODS).map(([id, label]) => <button key={id} className={`st-chipbtn ${moods.includes(id) ? 'on' : ''}`} aria-pressed={moods.includes(id)} onClick={() => setMoods(flip(moods, id))}>{label}</button>)}
            {(genres.length > 0 || moods.length > 0 || q || category) && <button className="st-mini" onClick={() => { setGenres([]); setMoods([]); setQ(''); setCategory(''); setSub(''); }}>Clear filters</button>}
          </div>
          <div className="st-sb-body">
            <div className="st-sb-list" role="listbox" aria-label="Sounds">
              {!list.length && <div className="st-sb-none">{source === 'favs' ? 'No favourites yet: star a sound to keep it here.' : source === 'recent' ? 'Sounds you use appear here.' : source === 'mine' || source.startsWith('folder:') ? 'No presets here yet. Edit a sound in Instrument and choose “Save as new preset”.' : 'Nothing matches. Try fewer words or filters.'}</div>}
              {list.map((it) => {
                const fav = lib.favs.includes(it.id);
                return (
                  <div key={it.id} role="option" aria-selected={selId === it.id} className={`st-sb-row ${selId === it.id ? 'sel' : ''}`} onClick={() => setSelId(it.id)} onDoubleClick={() => use(it)} title={it.description}>
                    <button className={`st-sb-star ${fav ? 'on' : ''}`} aria-pressed={fav} aria-label={fav ? 'Remove from favourites' : 'Add to favourites'} onClick={(e) => { e.stopPropagation(); void toggleFavourite(it.id); }}><Star size={14} fill={fav ? 'currentColor' : 'none'} /></button>
                    <button className="st-mini icon st-sb-play" aria-label={`Preview ${it.name}`} title="Preview" onClick={(e) => { e.stopPropagation(); preview(it); }}><Play size={13} /></button>
                    <div className="st-sb-name"><b>{it.name}</b><span className="muted">{it.category} · {it.sub}</span></div>
                    <div className="st-sb-tags">
                      {it.genres.slice(0, 3).map((g) => <i key={g}>{GENRES[g] ?? g}</i>)}
                      {it.moods.slice(0, 2).map((m) => <i key={m} className="mood">{MOODS[m] ?? m}</i>)}
                    </div>
                    <span className={`st-sb-badge ${it.source}`}>{it.source === 'factory' ? 'Factory' : it.source === 'pack' ? packName(it.pack) : 'Mine'}</span>
                    <button className="st-mini" title={labelForUse(it)} onClick={(e) => { e.stopPropagation(); use(it); }}>Use</button>
                  </div>
                );
              })}
            </div>
            {sel && (
              <aside className="st-sb-detail">
                <h3>{sel.name}</h3>
                <div className="muted">{sel.category} · {sel.sub}{sel.source === 'pack' ? ` · pack “${packName(sel.pack)}”` : ''}</div>
                {sel.description && <p>{sel.description}</p>}
                <p className="st-sb-engine">{ENGINE_INFO[sel.engine] ?? sel.engine}</p>
                <div className="st-sb-tags wrap">
                  {sel.genres.map((g) => <i key={g}>{GENRES[g] ?? g}</i>)}
                  {sel.moods.map((m) => <i key={m} className="mood">{MOODS[m] ?? m}</i>)}
                  {sel.tags.map((x) => <i key={x} className="tag">{x}</i>)}
                </div>
                <div className="st-row-btns">
                  <button className="st-mini" onClick={() => preview(sel)}><Play size={13} /> Preview</button>
                  <button className="st-mini" onClick={() => use(sel)}>{labelForUse(sel)}</button>
                  <button className={`st-mini ${lib.favs.includes(sel.id) ? 'on' : ''}`} onClick={() => void toggleFavourite(sel.id)}><Star size={13} /> {lib.favs.includes(sel.id) ? 'Favourite' : 'Add to favourites'}</button>
                </div>
                {sel.source === 'pack' && <p className="muted small">Licence: {lib.packs.find((k) => k.id === sel.pack)?.license ?? 'unknown'}</p>}
                {sel.source === 'user' && (() => { const p = lib.presets.find((x) => x.id === sel.id); return p ? <PresetDetails key={p.id + p.updatedAt} p={p} onDeleted={() => setSelId('')} /> : null; })()}
              </aside>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function PresetDetails({ p, onDeleted }: { p: UserPreset; onDeleted: () => void }) {
  const toast = useStore((s) => s.toast);
  const folders = useLibrary((s) => s.folders);
  const [name, setName] = useState(p.name);
  const [folder, setFolder] = useState(p.folder);
  const [description, setDescription] = useState(p.description);
  const [genres, setGenres] = useState(p.genres);
  const [moods, setMoods] = useState(p.moods);
  const dirty = name !== p.name || folder !== p.folder || description !== p.description || genres.join() !== p.genres.join() || moods.join() !== p.moods.join();
  const save = async () => { await updatePreset(p.id, { name: name.trim() || p.name, folder, description, genres, moods }); toast('Preset updated', 'ok'); };
  const del = async () => {
    if (!confirm(`Delete the preset “${p.name}”? Tracks that use it keep their sound.`)) return;
    await deletePreset(p.id);
    onDeleted();
    toast(`Deleted “${p.name}”`, 'ok');
  };
  return (
    <div className="st-sb-edit">
      <div className="st-form">
        <label>Name<input type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
        <label>Folder<select value={folder} onChange={(e) => setFolder(e.target.value)}><option value="">(top level)</option>{folders.map((f) => <option key={f} value={f}>{f}</option>)}</select></label>
      </div>
      <label className="st-ie-desc">Description<textarea rows={2} maxLength={400} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <div className="st-chips"><span className="muted">Genres</span>{Object.entries(GENRES).map(([id, label]) => <button key={id} className={`st-chipbtn ${genres.includes(id) ? 'on' : ''}`} aria-pressed={genres.includes(id)} onClick={() => setGenres(flip(genres, id))}>{label}</button>)}</div>
      <div className="st-chips"><span className="muted">Moods</span>{Object.entries(MOODS).map(([id, label]) => <button key={id} className={`st-chipbtn ${moods.includes(id) ? 'on' : ''}`} aria-pressed={moods.includes(id)} onClick={() => setMoods(flip(moods, id))}>{label}</button>)}</div>
      <div className="st-row-btns">
        <button className="btn small primary" disabled={!dirty} onClick={() => void save()}><Check size={14} /> Save details</button>
        <button className="btn small" onClick={async () => toast(await saveBlob(exportPresets([p.id]), `${fileSafe(p.name)}.swarapreset.json`), 'ok')}><Download size={14} /> Export</button>
        <button className="btn small" onClick={() => void del()}><Trash2 size={14} /> Delete</button>
      </div>
      {p.engine === 'sampler' && <p className="muted small">Sampler preset with {p.zones?.length ?? 0} zones. A preset file lists its samples but does not carry them: share sampler sounds as a sound pack.</p>}
    </div>
  );
}

let playingSrc: AudioBufferSourceNode | null = null;

function SampleManager() {
  const toast = useStore((s) => s.toast);
  const samples = useLibrary((s) => s.samples);
  const presets = useLibrary((s) => s.presets);
  const packs = useLibrary((s) => s.packs);
  const project = useStudio((s) => s.project);
  const [q, setQ] = useState('');
  const [playing, setPlaying] = useState('');
  const [busy, setBusy] = useState(false);
  const fileIn = useRef<HTMLInputElement>(null);
  const usedBy = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of presets) for (const id of new Set(patchSamples(p))) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [presets]);
  const inProject = useMemo(() => new Set(project.tracks.flatMap((t) => (t.patch?.engine === 'sampler' ? patchSamples(t.patch) : []))), [project]);
  const have = new Set(samples.map((s) => s.id));
  const missing = [...inProject].filter((id) => !have.has(id));
  const shown = samples.filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase()));
  const total = samples.reduce((a, s) => a + s.bytes, 0);

  const play = async (id: string) => {
    playingSrc?.stop();
    playingSrc = null;
    if (playing === id) { setPlaying(''); return; }
    const ctx = await unlockAudio();
    const buf = await loadSample(id);
    if (!buf) { toast('This sample could not be loaded.', 'error'); return; }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.onended = () => { if (playingSrc === src) { playingSrc = null; setPlaying(''); } };
    src.start();
    playingSrc = src;
    setPlaying(id);
  };
  const add = async (list: FileList) => {
    setBusy(true);
    const { added, failed } = await importSampleFiles(await readFiles(list));
    setBusy(false);
    toast(`${added.length} sample(s) added${failed.length ? `; ${failed.length} could not be read (${failed[0]})` : ''}`, failed.length ? 'info' : 'ok');
  };
  const newSamplerTrack = (kind: 'instrument' | 'drums') => {
    const s = useStudio.getState();
    const t = newTrack(kind, kind === 'drums' ? 'Sampled kit' : 'Sampler', s.project.tracks.length);
    t.patch = { id: 'sampler.new', engine: 'sampler', name: kind === 'drums' ? 'My sampled kit' : 'My sampler', params: {}, zones: [] };
    s.edit(kind === 'drums' ? 'New sampled kit track' : 'New sampler track', (p) => ({ ...p, tracks: [...p.tracks, t] }));
    s.select(t.id, null);
    s.setView({ panel: 'instrument' });
  };
  const del = async (id: string, name: string) => {
    if (!confirm(`Delete the sample “${name}” from this device?`)) return;
    const why = await removeSample(id, projectSampleRefs());
    toast(why ? `Not deleted. ${why}` : `Deleted “${name}”`, why ? 'info' : 'ok');
  };
  return (
    <div className="st-sb-main">
      <div className="st-sb-bar">
        <button className="st-mini" disabled={busy} onClick={() => fileIn.current?.click()} title="WAV, OGG, FLAC or MP3 files you recorded or have the right to use"><Upload size={13} /> Import samples…</button>
        <input ref={fileIn} type="file" multiple accept={SAMPLE_ACCEPT} hidden onChange={(e) => { if (e.target.files?.length) void add(e.target.files); e.target.value = ''; }} />
        <label className="st-sb-search"><Search size={14} /><input type="search" value={q} placeholder="Filter by name" aria-label="Filter samples" onChange={(e) => setQ(e.target.value)} /></label>
        <button className="st-mini" onClick={() => newSamplerTrack('instrument')} title="Add an instrument track with an empty sampler, then add samples to it"><AudioLines size={13} /> New sampler track</button>
        <button className="st-mini" onClick={() => newSamplerTrack('drums')} title="Add a drum track with an empty sampled kit, then add drum samples to it"><AudioLines size={13} /> New sampled kit track</button>
        <span className="muted">{samples.length} samples · {fmtBytes(total)} on this device</span>
      </div>
      {missing.length > 0 && (
        <div className="st-se-missing" role="alert">
          {missing.length} sample(s) used by this project are not on this device; their zones are silent. Relink them in Instrument, or install the sound pack that has them.
        </div>
      )}
      <div className="st-sb-list">
        {!shown.length && <div className="st-sb-none">{samples.length ? 'No sample matches.' : 'No samples yet. Import audio files here or in the sampler editor.'}</div>}
        <table className="st-fit st-sm-table">
          {shown.length > 0 && <thead><tr><th /><th>Name</th><th>Length</th><th>Format</th><th>Root</th><th>Loop</th><th>Source</th><th>Used by</th><th /></tr></thead>}
          <tbody>
            {shown.map((s) => (
              <tr key={s.id}>
                <td><button className="st-mini icon st-sb-play" aria-label={playing === s.id ? 'Stop' : `Play ${s.name}`} onClick={() => void play(s.id)}>{playing === s.id ? <Square size={12} /> : <Play size={12} />}</button></td>
                <td title={s.id}>{s.name}</td>
                <td>{fmtSecs(s.duration)}</td>
                <td>{s.sampleRate / 1000} kHz · {s.channels === 1 ? 'mono' : s.channels === 2 ? 'stereo' : `${s.channels} ch`} · {fmtBytes(s.bytes)}</td>
                <td>{s.root !== undefined ? noteLabel(s.root) : '—'}</td>
                <td>{s.loop ? `${s.loop.start.toFixed(2)}–${s.loop.end.toFixed(2)} s` : '—'}</td>
                <td>{[s.user ? 'imported' : '', ...s.packs.map((id) => packs.find((k) => k.id === id)?.name ?? id)].filter(Boolean).join(', ')}{s.license ? <span className="muted" title={s.license}> · licensed</span> : null}</td>
                <td>{[(usedBy.get(s.id) ?? 0) ? `${usedBy.get(s.id)} preset(s)` : '', inProject.has(s.id) ? 'this project' : ''].filter(Boolean).join(', ') || <span className="muted">unused</span>}</td>
                <td><button className="st-mini icon" title="Delete from this device (refused while a preset or the project uses it)" onClick={() => void del(s.id, s.name)}><Trash2 size={12} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PackManager({ onBrowse }: { onBrowse: (id: string) => void }) {
  const toast = useStore((s) => s.toast);
  const packs = useLibrary((s) => s.packs);
  const presets = useLibrary((s) => s.presets);
  const [busy, setBusy] = useState('');
  const [making, setMaking] = useState(false);
  const fileIn = useRef<HTMLInputElement>(null);
  const install = async (f: File) => {
    setBusy(`Installing ${f.name}…`);
    try {
      const r = await installPack(new Uint8Array(await f.arrayBuffer()));
      toast(`${r.replaced ? 'Updated' : 'Installed'} “${r.pack.name}”: ${r.presets} preset(s), ${r.samples} sample(s) (${r.newSamples} new)${r.warnings.length ? `. ${r.warnings[0]}` : ''}`, 'ok');
    } catch (e) { toast((e as Error).message, 'error'); }
    setBusy('');
  };
  const remove = async (id: string, name: string) => {
    if (!confirm(`Remove the pack “${name}”? Its presets are removed. Samples still used by your presets or this project are kept.`)) return;
    const r = await removePack(id, projectSampleRefs());
    toast(`Removed “${name}”: ${r.presets} preset(s); ${r.deleted} sample(s) deleted${r.kept ? `, ${r.kept} kept because they are still in use` : ''}`, 'ok');
  };
  return (
    <div className="st-sb-main st-pk">
      <div className="st-sb-bar">
        <button className="st-mini" disabled={!!busy} onClick={() => fileIn.current?.click()} title="Install a .swarapack file"><Upload size={13} /> Install pack…</button>
        <button className={`st-mini ${making ? 'on' : ''}`} onClick={() => setMaking(!making)}><Package size={13} /> Make a pack from my presets…</button>
        <input ref={fileIn} type="file" accept=".swarapack,.zip,application/zip" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void install(f); e.target.value = ''; }} />
        {busy && <span className="muted">{busy}</span>}
      </div>
      {making && <MakePack presets={presets.filter((p) => !p.pack)} onDone={() => setMaking(false)} />}
      <div className="st-pk-list">
        {!packs.length && <div className="st-sb-none">No packs installed. A sound pack (.swarapack) holds presets, the samples they use and their licence. SwaraSense ships no third-party samples.</div>}
        {packs.map((k) => (
          <section key={k.id} className="st-card">
            <h3><Package size={15} /> {k.name} <span className="muted">v{k.version}</span></h3>
            <p className="muted">{k.author ? `by ${k.author} · ` : ''}{k.presets.length} preset(s) · {k.samples.length} sample(s) · installed {new Date(k.installedAt).toLocaleDateString()}</p>
            {k.description && <p>{k.description}</p>}
            <p className="small"><b>Licence:</b> {k.license}</p>
            <div className="st-row-btns">
              <button className="st-mini" onClick={() => onBrowse(k.id)}><Library size={13} /> Browse</button>
              <button className="st-mini danger" onClick={() => void remove(k.id, k.name)}><Trash2 size={13} /> Remove</button>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function MakePack({ presets, onDone }: { presets: UserPreset[]; onDone: () => void }) {
  const toast = useStore((s) => s.toast);
  const [name, setName] = useState('');
  const [author, setAuthor] = useState('');
  const [version, setVersion] = useState('1.0');
  const [license, setLicense] = useState('');
  const [description, setDescription] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const make = async () => {
    try {
      const blob = await exportPack({ id: name, name: name.trim(), author: author.trim(), version: version.trim() || '1.0', license: license.trim(), description: description.trim() }, ids);
      toast(await saveBlob(blob, `${slug(name)}.swarapack`), 'ok');
      onDone();
    } catch (e) { toast((e as Error).message, 'error'); }
  };
  return (
    <section className="st-card st-pk-make">
      <div className="st-form">
        <label>Pack name<input type="text" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
        <label>Author<input type="text" value={author} maxLength={60} onChange={(e) => setAuthor(e.target.value)} /></label>
        <label>Version<input type="text" value={version} maxLength={16} onChange={(e) => setVersion(e.target.value)} /></label>
      </div>
      <label className="st-ie-desc">Licence (required)<input type="text" value={license} maxLength={300} placeholder="e.g. CC0, CC BY 4.0, or “recorded by me, free to use”" onChange={(e) => setLicense(e.target.value)} /></label>
      <p className="muted small">Only include sounds you made yourself or have the right to share. The licence travels with the pack and is shown with every sample from it.</p>
      <label className="st-ie-desc">Description<textarea rows={2} maxLength={400} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <div className="st-pk-pick">
        {!presets.length && <span className="muted">Save some presets first (Instrument → Save as new preset).</span>}
        {presets.map((p) => (
          <label key={p.id} className="st-check"><input type="checkbox" checked={ids.includes(p.id)} onChange={() => setIds(flip(ids, p.id))} /> {p.name} <span className="muted">({p.category})</span></label>
        ))}
      </div>
      <div className="st-row-btns">
        <button className="btn small primary" disabled={!name.trim() || !license.trim() || !ids.length} onClick={() => void make()}><Download size={14} /> Save pack</button>
        <button className="btn small" onClick={onDone}>Cancel</button>
      </div>
    </section>
  );
}
