import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Square, Repeat, Download, FileMusic, FileJson, Loader2, SlidersHorizontal } from 'lucide-react';
import { player } from '../engine/player';
import { usePlayhead } from './charts';
import { fmtTime } from './kit';
import { exportMidi, exportWav, saveProject } from './actions';
import { useStore } from '../state/store';
import { openSongInStudio } from '../studio/open';

export function Transport() {
  const pos = usePlayhead();
  const song = player.loaded;
  const toast = useStore((s) => s.toast);
  const tab = useStore((s) => s.tab);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space' && player.loaded && useStore.getState().tab !== 'studio') {
        e.preventDefault();
        if (player.playing) player.pause(); else void player.play();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false); };
    setTimeout(() => window.addEventListener('click', close), 0);
    return () => window.removeEventListener('click', close);
  }, [menu]);

  if (!song || tab === 'studio') return null;
  const secs = (pos * 60) / song.bpm;
  const total = (song.lengthBeats * 60) / song.bpm;
  const cur = song.sections.find((s) => pos >= s.start && pos < s.end);
  const loopOn = !!player.loop;

  const doWav = async () => {
    setMenu(false);
    setBusy(0);
    try {
      const msg = await exportWav(song, (f) => setBusy(f));
      toast(msg, 'ok');
    } catch (e) {
      toast(`WAV export failed: ${e instanceof Error ? e.message : e}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="transport" role="region" aria-label="Player">
      <button className={`play ${player.playing ? 'playing' : ''}`} aria-label={player.playing ? 'Pause' : 'Play'} onClick={() => (player.playing ? player.pause() : void player.play())}>
        {player.playing ? <Pause size={22} /> : <Play size={22} style={{ marginLeft: 2 }} />}
      </button>
      <button className="icon-btn stop-btn" aria-label="Stop" onClick={() => player.stop()}><Square size={18} /></button>
      <div className="meta" style={{ width: 150, flex: 'none' }}>
        <b title={song.title}>{player.playing && <span className="eq" aria-hidden="true"><i /><i /><i /></span>}{song.title}</b>
        <span>{fmtTime(secs)} / {fmtTime(total)}{cur ? ` · ${cur.name}` : ''}</span>
      </div>
      <input className="seek" type="range" min={0} max={song.lengthBeats} step={0.25} value={Math.min(pos, song.lengthBeats)} aria-label="Position" onChange={(e) => player.seek(Number(e.target.value))} />
      <button className="tiny-toggle" aria-pressed={loopOn} title={loopOn ? 'Looping section — tap to stop looping' : 'Loop the current section'} onClick={() => {
        if (loopOn) player.setLoop(null);
        else {
          const s = cur ?? song.sections[0];
          if (s) player.setLoop({ start: s.start, end: s.end });
        }
      }}><Repeat size={16} /></button>
      <div className="export-wrap" style={{ position: 'relative' }} ref={menuRef}>
        <button className="btn small" aria-haspopup="menu" aria-expanded={menu} aria-label="Export" onClick={() => setMenu((m) => !m)} disabled={busy !== null}>
          {busy !== null ? <><Loader2 size={16} className="spin" /> {Math.round(busy * 100)}%</> : <><Download size={16} /> <span className="export-label">Export</span></>}
        </button>
        {menu && (
          <div className="menu" role="menu">
            <button role="menuitem" onClick={doWav}><Download size={18} /> Audio (WAV)</button>
            <button role="menuitem" onClick={async () => { setMenu(false); toast(await exportMidi(song), 'ok'); }}><FileMusic size={18} /> MIDI for GarageBand / DAW</button>
            <button role="menuitem" onClick={async () => { setMenu(false); toast(await saveProject(), 'ok'); }}><FileJson size={18} /> Project file</button>
            <button role="menuitem" onClick={() => { setMenu(false); openSongInStudio(song); }}><SlidersHorizontal size={18} /> Edit in Studio (multitrack)</button>
          </div>
        )}
      </div>
    </div>
  );
}
