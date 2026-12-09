import { useRef } from 'react';
import { useStore, STORAGE_KEY } from '../state/store';
import { exportBackup, importBackup } from './actions';
import { SCRIPTS } from '../theory/swaras';
import { Seg, Slider, Toggle, Select } from './kit';
import { player } from '../engine/player';
import { platform } from '../platform/platform';
import { SONG_SOURCES } from '../theory/songs';

export function SettingsView() {
  const { settings, setSettings, toast, setShortcutsOpen, history, favorites, setIntroOpen, setHelpOpen } = useStore();
  const backupRef = useRef<HTMLInputElement>(null);
  return (
    <div className="stack">
      <div>
        <h1>Settings</h1>
        <p className="lede">Notation, pitch names, sound and analysis defaults. Saved on this device.</p>
      </div>

      <div className="panel stack">
        <h3>Look &amp; feel</h3>
        <Seg value={settings.theme} onChange={(theme) => setSettings({ theme })} options={[{ v: 'system', l: 'Match device' }, { v: 'light', l: 'Light' }, { v: 'dark', l: 'Dark' }]} label="Theme" />
        <Toggle label="Animations & smooth transitions" hint="Turn off for a calmer, instant interface" checked={settings.motion} onChange={(motion) => setSettings({ motion })} />
        <Toggle label="Compact side menu" hint="Show only icons in the navigation pane (desktop)" checked={settings.navCompact} onChange={(navCompact) => setSettings({ navCompact })} />
      </div>

      <div className="panel stack">
        <h3>Help</h3>
        <div className="row">
          <button className="btn" onClick={() => setIntroOpen(true)}>Replay the welcome tour</button>
          <button className="btn" onClick={() => setHelpOpen('')}>Music words explained</button>
          <button className="btn ghost" onClick={() => { setSettings({ tipsHidden: [] }); toast('Screen tips are back on every screen', 'ok'); }}>Show screen tips again</button>
        </div>
      </div>

      <div className="panel stack">
        <h3>Swaras</h3>
        <div className="field">
          <span className="label">Script</span>
          <Seg value={settings.script} onChange={(script) => setSettings({ script })} options={SCRIPTS.map((s) => ({ v: s.id, l: s.label }))} />
          <span className="muted small">{SCRIPTS.find((s) => s.id === settings.script)?.sample}</span>
        </div>
        <Toggle label="Show variant numbers (R₁, G₃…)" checked={settings.showVariant} onChange={(showVariant) => setSettings({ showVariant })} />
        <div className="field">
          <span className="label">Pitch names for Sa</span>
          <Seg value={settings.pitchNames} onChange={(pitchNames) => setSettings({ pitchNames })} options={[{ v: 'western', l: 'C D E' }, { v: 'kattai', l: 'Kattai' }, { v: 'both', l: 'Both' }]} />
        </div>
      </div>

      <div className="panel stack">
        <h3>Sound</h3>
        <Slider label="Master volume" value={Math.round(settings.volume * 100)} min={0} max={100} onChange={(v) => { setSettings({ volume: v / 100 }); player.setVolume(v / 100); }} format={(v) => `${v}%`} />
        <Slider label="Reference pitch A4" value={settings.a4} min={427} max={453} onChange={(a4) => setSettings({ a4 })} format={(v) => `${v} Hz`} />
        <Select label="WAV export quality" value={String(settings.wavRate)} onChange={(v) => setSettings({ wavRate: Number(v) as 44100 | 22050 })} options={[{ v: '44100', l: '44.1 kHz (best)' }, { v: '22050', l: '22 kHz (smaller file)' }]} />
        <Toggle label="Gamakas in MIDI as pitch bends" hint="Keeps oscillations when you open the MIDI in GarageBand or a DAW" checked={settings.midiBend} onChange={(midiBend) => setSettings({ midiBend })} />
      </div>

      <div className="panel stack">
        <h3>Identification</h3>
        <div className="field">
          <span className="label">Default analysis depth</span>
          <Seg value={settings.quality} onChange={(quality) => setSettings({ quality })} options={[{ v: 'fast', l: 'Fast (60 s)' }, { v: 'balanced', l: 'Balanced (2½ min)' }, { v: 'thorough', l: 'Thorough (7 min)' }]} />
        </div>
        <Toggle label="Consider rare melakartas" checked={settings.includeRare} onChange={(includeRare) => setSettings({ includeRare })} />
      </div>

      <div className="panel stack">
        <h3>Keyboard</h3>
        <p><span className="kbd">Space</span> play / pause · <span className="kbd">1</span>–<span className="kbd">7</span> switch screens · <span className="kbd">?</span> all shortcuts</p>
        <div className="row"><button className="btn small" onClick={() => setShortcutsOpen(true)}>Show all shortcuts</button></div>
      </div>

      <div className="panel stack">
        <h3>Backup &amp; restore</h3>
        <p className="muted small">Save your settings, {favorites.length} favourite ragas, {history.length} identifications and practice log to a file. Restore it on another device or after reinstalling.</p>
        <div className="row">
          <button className="btn" onClick={async () => toast(await exportBackup(), 'ok')}>Save backup file</button>
          <button className="btn" onClick={() => backupRef.current?.click()}>Restore from file</button>
          <input ref={backupRef} type="file" accept=".json,application/json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try { await importBackup(f); toast('Backup restored', 'ok'); } catch (err) { toast(err instanceof Error ? err.message : 'Could not read that file', 'error'); }
          }} />
        </div>
      </div>

      <div className="panel stack">
        <h3>About SwaraSense</h3>
        <p className="muted">Version {__APP_VERSION__} · {platform() === 'desktop' ? 'Windows app' : platform() === 'android' ? 'Android app' : 'Web app'}. All analysis and synthesis run on your device; no audio leaves it.</p>
        <p className="muted small">Raga identification is a best guess from pitch statistics. Film songs mix ragas and add outside notes, so confirm with your ears or a teacher.</p>
        <p className="muted small">Film-song attributions: {SONG_SOURCES.map((s, i) => <span key={s.url}>{i ? ' · ' : ''}<a href={s.url} target="_blank" rel="noreferrer">{s.title}</a></span>)}</p>
        <button className="btn" onClick={() => { try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem('ragalens.v1'); } catch { /* ignore */ } toast('Saved settings cleared. Reload to start fresh.', 'ok'); }}>Clear saved settings</button>
      </div>
    </div>
  );
}
