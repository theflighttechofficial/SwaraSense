// My style (Phase 13, FEATURES.md F13.1): choose the songs SwaraSense learns your habits from (this project, or saved
// project files), see and forget them, and set how much your chord moves count in chord suggestions. The weight for a
// track's tune is in its Player. Everything stays on this device.
import { useRef } from 'react';
import { FilePlus2, GraduationCap, X } from 'lucide-react';
import { useStore } from '../../state/store';
import { getRaga } from '../../theory/ragas';
import { projectFromFile, useMyStyle } from '../personal';
import { useStudio } from '../store';

export function MyStylePanel() {
  const project = useStudio((s) => s.project);
  const { songs, model, chordWeight, learn, forget, clear, setChordWeight } = useMyStyle();
  const toast = useStore((s) => s.toast);
  const files = useRef<HTMLInputElement>(null);
  const known = songs.some((s) => s.id === project.id);

  const teach = async () => {
    try { const n = await learn(project); toast(`Learned ${n} notes from “${project.name}”`, 'ok'); } catch (e) { toast((e as Error).message, 'info'); }
  };
  const teachFiles = async (list: FileList | null) => {
    let ok = 0;
    const failed: string[] = [];
    for (const f of Array.from(list ?? [])) {
      try { await learn(projectFromFile(await f.text())); ok++; } catch (e) { failed.push(`${f.name}: ${(e as Error).message}`); }
    }
    if (ok) toast(`Learned ${ok} song${ok === 1 ? '' : 's'}${failed.length ? `; ${failed.length} could not be used` : ''}`, failed.length ? 'info' : 'ok');
    else if (failed.length) toast(failed[0], 'error');
  };

  return (
    <>
      <p className="muted">Teach SwaraSense how you write. It counts how your tunes step, the rhythms you use and your chord moves, from songs you choose and nothing else, and keeps the counts on this device. Then turn up “My style” in a melody, hook or counter-melody Player.</p>
      {songs.length > 0 && (
        <ul className="st-songs" aria-label="Songs learned">
          {songs.map((s) => <li key={s.id}><span>{s.name}</span><span className="muted">{getRaga(s.raga).name} · {s.notes} notes{s.chords.length > 1 ? ` · ${s.chords.length} chords` : ''}</span><button className="st-mini icon" aria-label={`Forget ${s.name}`} title="Forget this song" onClick={() => void forget(s.id)}><X size={12} /></button></li>)}
        </ul>
      )}
      <div className="st-row-btns">
        <button className="btn small" onClick={() => void teach()}><GraduationCap size={15} /> {known ? 'Learn this project again' : 'Learn from this project'}</button>
        <button className="btn small" onClick={() => files.current?.click()}><FilePlus2 size={15} /> Add saved projects</button>
        <input ref={files} type="file" accept=".json,application/json" multiple hidden aria-label="Projects to learn from" onChange={(e) => { void teachFiles(e.target.files); e.target.value = ''; }} />
        {songs.length > 0 && <button className="btn small" onClick={() => void clear()}>Forget everything</button>}
      </div>
      {model && (
        <label className="st-field st-mystyle" title="How much Suggest (in the chord lane) prefers the chord moves of your own songs">
          My chord moves in Suggest
          <input type="range" min={0} max={100} step={5} aria-label="My chord moves" disabled={!Object.keys(model.chords).length} value={Math.round(chordWeight * 100)} onChange={(e) => void setChordWeight(Number(e.target.value) / 100)} />
          <output>{Object.keys(model.chords).length ? `${Math.round(chordWeight * 100)}%` : 'no chord tracks learned'}</output>
        </label>
      )}
    </>
  );
}
