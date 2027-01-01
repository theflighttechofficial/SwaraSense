// Global keyboard shortcuts and the help sheet that lists them.
import { useEffect } from 'react';
import { useStore, type Tab } from '../state/store';
import { player } from '../engine/player';
import { RAGAS } from '../theory/ragas';
import { Modal } from './kit';

const TAB_KEYS: Tab[] = ['identify', 'create', 'compose', 'tamil', 'studio', 'ragas', 'live', 'practice', 'settings'];

const LIST: [string, string][] = [
  ['Space', 'Play / pause'],
  ['Esc', 'Close a window'],
  ['1 – 9', 'Identify, Create, Compose, Tamil 2020s, Studio, Ragas, Live, Practice, Settings'],
  ['1 – 9, 0', 'With Live loops open in the Studio: start a section, stop every track'],
  ['Q, A, Z rows', 'On the play surface: play swaras, once that is switched on in its options'],
  ['/', 'Go to the raga library search'],
  ['N', 'Make a new song (song wizard)'],
  ['H', 'Help & music words'],
  ['R', 'Open a random raga'],
  ['T', 'Switch day / night theme'],
  ['M', 'Mute / unmute'],
  ['?', 'Show this list'],
];

function typing(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

let lastVolume = 0.85;

export function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      const s = useStore.getState();
      if (e.key === '?') { e.preventDefault(); s.setShortcutsOpen(!s.shortcutsOpen); return; }
      if (/^[1-9]$/.test(e.key)) { s.setTab(TAB_KEYS[Number(e.key) - 1]); return; }
      if (s.tab === 'studio') return; // the Studio has its own letter shortcuts
      const k = e.key.toLowerCase();
      if (e.key === '/') {
        e.preventDefault();
        s.setTab('ragas');
        setTimeout(() => (document.querySelector('input[aria-label="Search ragas"]') as HTMLInputElement | null)?.focus(), 50);
      } else if (k === 'n') {
        s.setWizardOpen(true);
      } else if (k === 'h') {
        s.setHelpOpen(s.helpOpen === null ? '' : null);
      } else if (k === 'r') {
        const pool = RAGAS.filter((r) => r.common);
        s.openRaga(pool[Math.floor(Math.random() * pool.length)].id);
      } else if (k === 't') {
        const dark = document.documentElement.dataset.theme === 'dark';
        s.setSettings({ theme: dark ? 'light' : 'dark' });
      } else if (k === 'm') {
        const v = s.settings.volume;
        if (v > 0) { lastVolume = v; s.setSettings({ volume: 0 }); player.setVolume(0); s.toast('Muted', 'info'); }
        else { s.setSettings({ volume: lastVolume || 0.85 }); player.setVolume(lastVolume || 0.85); s.toast('Sound on', 'info'); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function ShortcutsModal() {
  const open = useStore((s) => s.shortcutsOpen);
  const setOpen = useStore((s) => s.setShortcutsOpen);
  if (!open) return null;
  return (
    <Modal title="Keyboard shortcuts" onClose={() => setOpen(false)}>
      <table className="shortcuts">
        <tbody>
          {LIST.map(([k, d]) => (
            <tr key={k}><td><span className="kbd">{k}</span></td><td>{d}</td></tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}
