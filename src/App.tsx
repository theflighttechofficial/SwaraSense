import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AudioLines, Wand2, PenLine, BookOpen, Mic, Timer, Keyboard, HelpCircle, Sparkles, Settings as Gear, Menu, Search, Flame, SlidersHorizontal } from 'lucide-react';
import { useStore, type Tab } from './state/store';
import { getRaga } from './theory/ragas';
import { noteName } from './theory/swaras';
import { IdentifyView } from './ui/IdentifyView';
import { CreateView } from './ui/CreateView';
import { ComposeView } from './ui/ComposeView';
import { RagasView, RagaDetail } from './ui/RagasView';
import { LiveView } from './ui/LiveView';
import { SettingsView } from './ui/SettingsView';
import { PracticeView } from './ui/PracticeView';
import { TamilView } from './ui/TamilView';
import { StudioView } from './studio/ui/StudioView';
import { ShortcutsModal, useGlobalShortcuts } from './ui/Shortcuts';
import { HelpModal, Intro } from './ui/Help';
import { SongWizard } from './ui/SongWizard';
import { ragaFeel } from './theory/feel';
import { Transport } from './ui/Transport';
import { RagaSearch, Toasts } from './ui/kit';
import { player } from './engine/player';

type NavItem = { id: Tab; label: string; sub: string; icon: typeof Wand2; badge?: string };

const GROUPS: { name: string; items: NavItem[] }[] = [
  {
    name: 'Make music',
    items: [
      { id: 'create', label: 'Create', sub: 'Auto-make a song', icon: Wand2 },
      { id: 'tamil', label: 'Tamil 2020s', sub: 'Modern Tamil studio', icon: Flame, badge: 'New' },
      { id: 'compose', label: 'Compose', sub: 'Write your own tune', icon: PenLine },
      { id: 'studio', label: 'Studio', sub: 'Multitrack DAW: edit, mix, export', icon: SlidersHorizontal, badge: 'New' },
    ],
  },
  {
    name: 'Discover',
    items: [
      { id: 'identify', label: 'Identify', sub: "Find a song's raga", icon: AudioLines },
      { id: 'ragas', label: 'Ragas', sub: 'Library & moods', icon: BookOpen },
    ],
  },
  {
    name: 'Practice',
    items: [
      { id: 'live', label: 'Live', sub: 'Sing & see your note', icon: Mic },
      { id: 'practice', label: 'Practice', sub: 'Metronome & ear quiz', icon: Timer },
    ],
  },
];

const MOBILE_NAV: NavItem[] = [
  { id: 'identify', label: 'Identify', sub: '', icon: AudioLines },
  { id: 'create', label: 'Create', sub: '', icon: Wand2 },
  { id: 'tamil', label: 'Tamil', sub: '', icon: Flame },
  { id: 'compose', label: 'Compose', sub: '', icon: PenLine },
  { id: 'studio', label: 'Studio', sub: '', icon: SlidersHorizontal },
  { id: 'ragas', label: 'Ragas', sub: '', icon: BookOpen },
  { id: 'live', label: 'Live', sub: '', icon: Mic },
  { id: 'practice', label: 'Practice', sub: '', icon: Timer },
];

type Desktop = { titleBar?: boolean; setTheme?: (dark: boolean) => void };
const desktop: Desktop | undefined = (window as unknown as { swarasenseDesktop?: Desktop }).swarasenseDesktop;
const hasTitleBar = !!desktop?.titleBar;

function Mark({ size = 30 }: { size?: number }) {
  const dots = Array.from({ length: 12 }, (_, i) => {
    const a = ((-90 + i * 30) * Math.PI) / 180;
    return [16 + 11 * Math.cos(a), 16 + 11 * Math.sin(a)];
  });
  const star = [0, 2, 4, 7, 9, 0].map((i) => dots[i]);
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="mark">
      <path d={'M' + star.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')} fill="none" stroke="var(--gold)" strokeWidth={2} strokeLinejoin="round" />
      {dots.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i === 0 ? 2.6 : 1.5} fill={i === 0 ? 'var(--gold)' : 'var(--teal)'} />)}
    </svg>
  );
}

function NavButton({ item, active, compact, onClick }: { item: NavItem; active: boolean; compact: boolean; onClick: () => void }) {
  return (
    <button className="nav-item" aria-current={active ? 'page' : undefined} onClick={onClick} title={compact ? `${item.label} — ${item.sub}` : item.sub}>
      <item.icon size={18} className="nav-icon" />
      <span className="nav-label">{item.label}</span>
      {item.badge && <span className="nav-badge">{item.badge}</span>}
    </button>
  );
}

export default function App() {
  const tab = useStore((s) => s.tab);
  const setTab = useStore((s) => s.setTab);
  const theme = useStore((s) => s.settings.theme);
  const motion = useStore((s) => s.settings.motion);
  const compact = useStore((s) => s.settings.navCompact);
  const setSettings = useStore((s) => s.setSettings);
  const volume = useStore((s) => s.settings.volume);
  const ragaId = useStore((s) => s.ragaId);
  const tonicPc = useStore((s) => s.tonicPc);
  const openRaga = useStore((s) => s.openRaga);
  const raga = getRaga(ragaId);
  const setShortcutsOpen = useStore((s) => s.setShortcutsOpen);
  const setHelpOpen = useStore((s) => s.setHelpOpen);
  const setWizardOpen = useStore((s) => s.setWizardOpen);
  const [searching, setSearching] = useState(false);
  const railRef = useRef<HTMLElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ top: number; on: boolean }>({ top: 0, on: false });
  const firstTheme = useRef(true);
  useGlobalShortcuts();

  useEffect(() => {
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', dark ? '#1f1a19' : '#f3efee');
      desktop?.setTheme?.(dark);
    };
    const run = () => {
      // cross-fade the whole window when the theme changes (not on first paint, nor while the window is hidden)
      const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
      if (!firstTheme.current && motion && !document.hidden && doc.startViewTransition) doc.startViewTransition(apply);
      else apply();
      firstTheme.current = false;
    };
    run();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', run);
    return () => mq.removeEventListener?.('change', run);
  }, [theme, motion]);

  useEffect(() => { document.documentElement.dataset.motion = motion ? 'on' : 'off'; }, [motion]);
  useEffect(() => { document.documentElement.classList.toggle('has-titlebar', hasTitleBar); }, []);
  useEffect(() => { player.setVolume(volume); }, [volume]);
  useEffect(() => {
    window.scrollTo({ top: 0 });
    layerRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  // the selection pill slides between nav items, like Windows 11 navigation
  useLayoutEffect(() => {
    const rail = railRef.current;
    const scroller = rail?.querySelector('.rail-scroll');
    const measure = () => {
      const el = rail?.querySelector<HTMLElement>('.nav-item[aria-current="page"]');
      if (!rail || !el || !el.offsetParent) { setPill((p) => ({ ...p, on: false })); return; }
      const r = el.getBoundingClientRect();
      setPill({ top: r.top - rail.getBoundingClientRect().top + r.height / 2, on: true });
    };
    measure();
    const late = setTimeout(measure, 300); // after the collapse/expand animation
    window.addEventListener('resize', measure);
    scroller?.addEventListener('scroll', measure);
    return () => { clearTimeout(late); window.removeEventListener('resize', measure); scroller?.removeEventListener('scroll', measure); };
  }, [tab, compact]);

  const go = (t: Tab) => setTab(t);

  return (
    <div className={`app ${compact ? 'nav-compact' : ''}`}>
      {hasTitleBar && (
        <div className="titlebar">
          <Mark size={16} />
          <span className="titlebar-name">SwaraSense</span>
          <span className="titlebar-raga">{raga.name} · Sa {noteName(tonicPc)}</span>
        </div>
      )}
      <nav className="rail" aria-label="Sections" ref={railRef}>
        <div className="rail-top">
          <button className="nav-item hamburger" aria-label={compact ? 'Expand menu' : 'Collapse menu'} title={compact ? 'Expand menu' : 'Collapse menu'} onClick={() => setSettings({ navCompact: !compact })}>
            <Menu size={18} className="nav-icon" />
          </button>
          {!hasTitleBar && <div className="brand rail-brand"><Mark size={24} /> <span className="nav-label">SwaraSense</span></div>}
        </div>
        <button className="rail-search" onClick={() => setSearching(true)} title="Search ragas (/)">
          <Search size={16} className="nav-icon" /><span className="nav-label">Search ragas</span><span className="kbd nav-label">/</span>
        </button>
        <button className="rail-new" onClick={() => setWizardOpen(true)} title="Make a song (N)">
          <Sparkles size={18} className="nav-icon" /><span className="nav-label">Make a song</span>
        </button>
        <div className="rail-scroll">
          {GROUPS.map((g) => (
            <div key={g.name} className="nav-group">
              <div className="nav-group-name">{g.name}</div>
              {g.items.map((n) => <NavButton key={n.id} item={n} active={tab === n.id} compact={compact} onClick={() => go(n.id)} />)}
            </div>
          ))}
        </div>
        <div className="rail-bottom">
          <NavButton item={{ id: 'settings', label: 'Help & words', sub: 'Plain-language music words', icon: HelpCircle }} active={false} compact={compact} onClick={() => setHelpOpen('')} />
          <NavButton item={{ id: 'settings', label: 'Shortcuts', sub: 'Keyboard shortcuts', icon: Keyboard }} active={false} compact={compact} onClick={() => setShortcutsOpen(true)} />
          <NavButton item={{ id: 'settings', label: 'Settings', sub: 'Theme, notes, backup', icon: Gear }} active={tab === 'settings'} compact={compact} onClick={() => go('settings')} />
        </div>
        <span className={`nav-pill ${pill.on ? 'on' : ''}`} style={{ transform: `translateY(${pill.top - 8}px)` }} aria-hidden="true" />
      </nav>
      <div className="layer" ref={layerRef}>
        <header className="topbar">
          <div className="brand"><Mark size={26} /> <span className="brand-text">SwaraSense</span></div>
          <button className="ctx-chip" onClick={() => openRaga(raga.id)} title={`Current raga: ${raga.name} — ${ragaFeel(raga).tagline}. Home note Sa = ${noteName(tonicPc)}`}>
            <b>{raga.name}</b> <span className="muted ctx-feel">{ragaFeel(raga).tagline}</span> <span className="muted">· Sa {noteName(tonicPc)}</span>
          </button>
          <button className="icon-btn" aria-label="Make a song" title="Make a song" onClick={() => setWizardOpen(true)}><Sparkles size={20} /></button>
          <button className="icon-btn" aria-label="Help" title="Help & music words" onClick={() => setHelpOpen('')}><HelpCircle size={20} /></button>
          <button className="icon-btn topbar-settings" aria-label="Settings" onClick={() => setTab('settings')}><Gear size={20} /></button>
        </header>
        <main className={`content page ${tab === 'studio' ? 'content-studio' : ''}`} key={tab}>
          {tab === 'identify' && <IdentifyView />}
          {tab === 'create' && <CreateView />}
          {tab === 'compose' && <ComposeView />}
          {tab === 'tamil' && <TamilView />}
          {tab === 'studio' && <StudioView />}
          {tab === 'ragas' && <RagasView />}
          {tab === 'live' && <LiveView />}
          {tab === 'practice' && <PracticeView />}
          {tab === 'settings' && <SettingsView />}
        </main>
      </div>
      <Transport />
      <nav className="bottomnav" aria-label="Sections">
        {MOBILE_NAV.map((n) => (
          <button key={n.id} aria-current={tab === n.id ? 'page' : undefined} onClick={() => go(n.id)}>
            <n.icon size={21} />
            <span>{n.label}</span>
          </button>
        ))}
      </nav>
      {searching && <RagaSearch onPick={(id) => { setSearching(false); openRaga(id); }} onClose={() => setSearching(false)} />}
      <RagaDetail />
      <ShortcutsModal />
      <HelpModal />
      <SongWizard />
      <Intro />
      <Toasts />
    </div>
  );
}
