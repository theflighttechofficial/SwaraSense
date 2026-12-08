// Beginner help: glossary terms, per-screen "how this works" boxes, the help window and the first-run tour.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AudioLines, Wand2, PenLine, BookOpen, Mic, Timer, Sparkles, ChevronRight, ChevronLeft, Play, HelpCircle, X } from 'lucide-react';
import { useStore } from '../state/store';
import { GLOSSARY, GLOSSARY_BY_KEY } from '../theory/glossary';
import { getRaga } from '../theory/ragas';
import { ragaFeel } from '../theory/feel';
import { Modal } from './kit';
import { playScale } from './actions';

/** A music word with a plain-language tooltip. Tap it to open the glossary. */
export function Term({ k, children }: { k: string; children?: ReactNode }) {
  const g = GLOSSARY_BY_KEY[k];
  const setHelpOpen = useStore((s) => s.setHelpOpen);
  if (!g) return <>{children}</>;
  return (
    <button type="button" className="term" title={g.plain} onClick={(e) => { e.stopPropagation(); e.preventDefault(); setHelpOpen(k); }}>
      {children ?? g.term}
    </button>
  );
}

/** "How this screen works" box at the top of each screen. Closing it is remembered. */
export function ScreenTips({ id, title = 'How this works', steps }: { id: string; title?: string; steps: ReactNode[] }) {
  const hidden = useStore((s) => s.settings.tipsHidden.includes(id));
  const setSettings = useStore((s) => s.setSettings);
  if (hidden) return null;
  const close = () => setSettings({ tipsHidden: [...useStore.getState().settings.tipsHidden, id] });
  return (
    <div className="tips" role="note">
      <div className="tips-head">
        <HelpCircle size={18} />
        <b className="grow">{title}</b>
        <button className="icon-btn small-icon" aria-label="Hide these tips" title="Hide (you can bring tips back in Settings)" onClick={close}><X size={16} /></button>
      </div>
      <ol>{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
    </div>
  );
}

export function HelpModal() {
  const focus = useStore((s) => s.helpOpen);
  const setHelpOpen = useStore((s) => s.setHelpOpen);
  const setIntroOpen = useStore((s) => s.setIntroOpen);
  const setShortcutsOpen = useStore((s) => s.setShortcutsOpen);
  const setSettings = useStore((s) => s.setSettings);
  const [q, setQ] = useState('');
  const refs = useRef<Record<string, HTMLDivElement | null>>({});
  useEffect(() => {
    if (focus) setTimeout(() => refs.current[focus]?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
  }, [focus]);
  if (focus === null) return null;
  const list = GLOSSARY.filter((g) => !q || (g.term + ' ' + g.plain).toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal title="Help & music words" onClose={() => setHelpOpen(null)}>
      <div className="stack">
        <div className="row">
          <button className="btn small" onClick={() => { setHelpOpen(null); setIntroOpen(true); }}><Sparkles size={14} /> Replay the welcome tour</button>
          <button className="btn small" onClick={() => { setHelpOpen(null); setShortcutsOpen(true); }}>Keyboard shortcuts</button>
          <button className="btn small ghost" onClick={() => setSettings({ tipsHidden: [] })}>Show all screen tips again</button>
        </div>
        <input type="search" placeholder="Search a word (e.g. gamaka, tala, Sa)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search glossary" />
        <div className="glossary">
          {list.map((g) => (
            <div key={g.key} ref={(el) => { refs.current[g.key] = el; }} className={`gloss ${focus === g.key ? 'focus' : ''}`}>
              <b>{g.term}</b>
              <p>{g.plain}</p>
              {g.more && <p className="muted small">{g.more}</p>}
            </div>
          ))}
          {!list.length && <p className="muted">No word matches “{q}”.</p>}
        </div>
      </div>
    </Modal>
  );
}

const SECTIONS = [
  { icon: AudioLines, name: 'Identify', text: 'Play or load a song and find out which raga it uses.' },
  { icon: Wand2, name: 'Create', text: 'Pick a mood and a sound — SwaraSense makes a complete song for you.' },
  { icon: PenLine, name: 'Compose', text: 'Write your own tune by tapping notes; hear it with a full band.' },
  { icon: BookOpen, name: 'Ragas', text: 'Browse 137 ragas with their mood, sound and famous film songs.' },
  { icon: Mic, name: 'Live', text: 'Sing into the mic and see which note you are on.' },
  { icon: Timer, name: 'Practice', text: 'Metronome, ear-training quiz and a daily practice timer.' },
];

export function Intro() {
  const open = useStore((s) => s.introOpen);
  const setIntroOpen = useStore((s) => s.setIntroOpen);
  const setWizardOpen = useStore((s) => s.setWizardOpen);
  const setTab = useStore((s) => s.setTab);
  const [step, setStep] = useState(0);
  useEffect(() => { if (open) setStep(0); }, [open]);
  if (!open) return null;
  const close = () => setIntroOpen(false);
  const happy = getRaga('mohanam');
  const sad = getRaga('shivaranjani');
  const steps: { title: string; body: ReactNode }[] = [
    {
      title: 'Welcome to SwaraSense',
      body: (
        <div className="stack">
          <p className="intro-big">Your pocket music room for Indian ragas.</p>
          <p>You don't need to know any music theory. SwaraSense can <b>make complete songs for you</b>, <b>tell you the raga of a film song</b>, help you <b>write your own tunes</b> and <b>practise singing</b>.</p>
          <p className="muted small">Everything runs on this device. Nothing you record or load is uploaded.</p>
        </div>
      ),
    },
    {
      title: 'What is a raga?',
      body: (
        <div className="stack">
          <p>A <b>raga</b> is a set of notes with rules for how to move between them. Each raga has its own <b>mood</b> — think of it as the flavour of a tune.</p>
          <div className="grid2">
            <button className="intro-demo" onClick={() => playScale(happy.id, 'both')}><Play size={16} /> <span><b>{happy.name}</b><span className="muted small">{ragaFeel(happy).tagline}</span></span></button>
            <button className="intro-demo" onClick={() => playScale(sad.id, 'both')}><Play size={16} /> <span><b>{sad.name}</b><span className="muted small">{ragaFeel(sad).tagline}</span></span></button>
          </div>
          <p className="muted small">Tap both to hear how different two ragas feel. Every raga in the app shows a short line like this describing its mood.</p>
        </div>
      ),
    },
    {
      title: 'Notes and the home note',
      body: (
        <div className="stack">
          <p>Indian music names its notes <b>Sa Ri Ga Ma Pa Da Ni</b> — just like <b>Do Re Mi Fa Sol La Ti</b>.</p>
          <p><b>Sa</b> is the home note. Changing Sa moves the whole song higher or lower (like changing key), so pick one that suits your voice.</p>
          <p>Words with a <span className="term" style={{ cursor: 'default' }}>dotted underline</span> have a simple explanation — hover or tap them any time.</p>
        </div>
      ),
    },
    {
      title: "What's inside",
      body: (
        <ul className="intro-list">
          {SECTIONS.map((s) => (
            <li key={s.name}><s.icon size={20} /><span><b>{s.name}</b> — {s.text}</span></li>
          ))}
        </ul>
      ),
    },
    {
      title: 'Where would you like to start?',
      body: (
        <div className="intro-start">
          <button className="start-card primary" onClick={() => { close(); setWizardOpen(true); }}>
            <Sparkles size={22} /><b>Make my first song</b><span>Answer 4 quick questions and get a full song.</span>
          </button>
          <button className="start-card" onClick={() => { close(); setTab('identify'); }}>
            <AudioLines size={22} /><b>Find a song's raga</b><span>Load or record a song.</span>
          </button>
          <button className="start-card" onClick={() => { close(); setTab('ragas'); }}>
            <BookOpen size={22} /><b>Explore ragas</b><span>See what each raga sounds like.</span>
          </button>
        </div>
      ),
    },
  ];
  const last = step === steps.length - 1;
  return (
    <Modal title={steps[step].title} onClose={close}>
      <div className="stack intro">
        {steps[step].body}
        <div className="intro-nav">
          <div className="dots" aria-label={`Step ${step + 1} of ${steps.length}`}>
            {steps.map((_, i) => <button key={i} className={i === step ? 'on' : ''} aria-label={`Go to step ${i + 1}`} onClick={() => setStep(i)} />)}
          </div>
          <div className="row">
            {step > 0 && <button className="btn ghost" onClick={() => setStep(step - 1)}><ChevronLeft size={16} /> Back</button>}
            {!last && <button className="btn ghost" onClick={close}>Skip</button>}
            {!last ? <button className="btn primary" onClick={() => setStep(step + 1)}>Next <ChevronRight size={16} /></button> : <button className="btn" onClick={close}>Close</button>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
