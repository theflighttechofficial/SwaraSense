// Practice: tala metronome, ear training quiz and a daily practice timer with streaks.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square, Hand, Timer, Ear, Flame, RotateCcw, Check, X, Volume2 } from 'lucide-react';
import { useStore, dayKey } from '../state/store';
import { TALAS, type Tala } from '../generate/rhythm';
import { audioContext, unlockAudio } from '../engine/context';
import { noiseBuffer } from '../engine/graph';
import { playStroke, type DrumCtx } from '../engine/drums';
import { RAGAS, getRaga, labelFor, type Raga } from '../theory/ragas';
import { swaraText, SWARA_FULL_NAMES } from '../theory/swaras';
import { TalaView } from './charts';
import { Seg, Slider, Select, RagaPicker } from './kit';
import { playPitches, playScale } from './actions';
import { ScreenTips, Term } from './Help';

/* ---------------- metronome ---------------- */

type ClickSound = 'click' | 'mridangam' | 'tabla' | 'woodblock';

class Metronome {
  private timer: ReturnType<typeof setInterval> | null = null;
  private next = 0;
  private beat = 0;
  private out: GainNode | null = null;
  bpm = 80;
  tala: Tala = TALAS.adi;
  sound: ClickSound = 'click';
  subdiv = 1;
  volume = 0.8;
  onBeat: (beat: number) => void = () => {};

  get running() { return this.timer !== null; }

  async start() {
    const ctx = await unlockAudio();
    if (this.timer) return;
    this.out = ctx.createGain();
    this.out.gain.value = this.volume;
    this.out.connect(ctx.destination);
    this.beat = 0;
    this.next = ctx.currentTime + 0.08;
    this.timer = setInterval(() => this.tick(), 25);
    this.tick();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const o = this.out;
    this.out = null;
    if (o) setTimeout(() => { try { o.disconnect(); } catch { /* gone */ } }, 600);
    this.onBeat(-1);
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.out) this.out.gain.value = v;
  }

  private tick() {
    const ctx = audioContext();
    if (!this.out) return;
    const step = 60 / this.bpm / this.subdiv;
    while (this.next < ctx.currentTime + 0.12) {
      const sub = this.beat % this.subdiv;
      const b = Math.floor(this.beat / this.subdiv) % this.tala.beats;
      this.sound_(this.next, b, sub);
      if (sub === 0) {
        const delay = Math.max(0, (this.next - ctx.currentTime) * 1000);
        setTimeout(() => this.onBeat(b), delay);
      }
      this.next += step;
      this.beat++;
    }
  }

  private sound_(t: number, b: number, sub: number) {
    const ctx = audioContext();
    const v: DrumCtx = { ctx, out: this.out!, noise: noiseBuffer(ctx), tonicHz: 277 };
    const anga = this.tala.angas[b];
    const sam = b === 0;
    const accent = anga === 'clap';
    if (sub > 0) {
      if (this.sound === 'mridangam') playStroke(v, 'ka', t, 0.5);
      else if (this.sound === 'tabla') playStroke(v, 'tin', t, 0.4);
      else this.beep(t, 1500, 0.12);
      return;
    }
    switch (this.sound) {
      case 'mridangam': playStroke(v, sam ? 'dhin' : accent ? 'nam' : anga === 'wave' ? 'chapu' : 'tha', t, sam ? 1 : 0.8); break;
      case 'tabla': playStroke(v, sam ? 'dha' : accent ? 'na' : anga === 'wave' ? 'tun' : 'tin', t, sam ? 1 : 0.75); break;
      case 'woodblock': playStroke(v, 'rim', t, sam ? 1.2 : accent ? 0.9 : 0.55); break;
      default: this.beep(t, sam ? 1760 : accent ? 1320 : 990, sam ? 0.5 : accent ? 0.35 : 0.22);
    }
  }

  private beep(t: number, f: number, g: number) {
    const ctx = audioContext();
    const o = ctx.createOscillator();
    o.frequency.value = f;
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(g, t + 0.002);
    e.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(e);
    e.connect(this.out!);
    o.start(t);
    o.stop(t + 0.08);
  }
}

const metro = new Metronome();

function MetronomePanel() {
  const [on, setOn] = useState(false);
  const [beat, setBeat] = useState<number | null>(null);
  const [bpm, setBpm] = useState(80);
  const [talaId, setTalaId] = useState('adi');
  const [sound, setSound] = useState<ClickSound>('mridangam');
  const [subdiv, setSubdiv] = useState(1);
  const [vol, setVol] = useState(80);
  const taps = useRef<number[]>([]);
  const tala = TALAS[talaId];

  useEffect(() => {
    metro.onBeat = (b) => setBeat(b < 0 ? null : b);
    return () => { metro.stop(); metro.onBeat = () => {}; };
  }, []);
  useEffect(() => { metro.bpm = bpm; }, [bpm]);
  useEffect(() => { metro.tala = tala; }, [tala]);
  useEffect(() => { metro.sound = sound; }, [sound]);
  useEffect(() => { metro.subdiv = subdiv; }, [subdiv]);
  useEffect(() => { metro.setVolume(vol / 100); }, [vol]);

  const toggle = async () => {
    if (metro.running) { metro.stop(); setOn(false); }
    else { await metro.start(); setOn(true); }
  };
  const tap = () => {
    const now = performance.now();
    const t = taps.current.filter((x) => now - x < 2500);
    t.push(now);
    taps.current = t;
    if (t.length >= 2) {
      const gaps = t.slice(1).map((x, i) => x - t[i]);
      const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      setBpm(Math.max(30, Math.min(240, Math.round(60000 / avg))));
    }
  };

  return (
    <div className="panel stack">
      <div className="section-title"><h2>Tala metronome</h2><span className="muted small">{tala.note}</span></div>
      <div className="metro-bpm" aria-live="off">
        <button className="icon-btn" aria-label="Slower" onClick={() => setBpm((b) => Math.max(30, b - 1))}>−</button>
        <span><b>{bpm}</b> <span className="muted small">beats / min</span></span>
        <button className="icon-btn" aria-label="Faster" onClick={() => setBpm((b) => Math.min(240, b + 1))}>+</button>
      </div>
      <input type="range" min={30} max={240} value={bpm} aria-label="Tempo" onChange={(e) => setBpm(Number(e.target.value))} />
      <TalaView tala={tala} beat={beat} />
      <div className="grid2">
        <Select label="Tala" value={talaId} onChange={setTalaId} options={Object.values(TALAS).map((t) => ({ v: t.id, l: `${t.name} (${t.beats})` }))} />
        <Select label="Sound" value={sound} onChange={setSound} options={[{ v: 'mridangam', l: 'Mridangam' }, { v: 'tabla', l: 'Tabla' }, { v: 'woodblock', l: 'Wood block' }, { v: 'click', l: 'Click' }]} />
      </div>
      <div className="field">
        <span className="label">Clicks per beat (<Term k="nadai">nadai</Term>)</span>
        <Seg value={subdiv} onChange={setSubdiv} options={[{ v: 1, l: '1st speed' }, { v: 2, l: '2nd (×2)' }, { v: 3, l: 'Tisra (×3)' }, { v: 4, l: '3rd (×4)' }]} />
      </div>
      <Slider label="Metronome volume" value={vol} min={0} max={100} onChange={setVol} format={(v) => `${v}%`} />
      <div className="row">
        <button className="btn primary big" onClick={toggle}>{on ? <><Square size={18} /> Stop</> : <><Play size={18} /> Start</>}</button>
        <button className="btn big" onClick={tap}><Hand size={18} /> Tap tempo</button>
      </div>
    </div>
  );
}

/* ---------------- practice timer ---------------- */

function fmtDur(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  if (m >= 60) return `${Math.floor(m / 60)} h ${m % 60} min`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function streakOf(log: Record<string, number>, goalSec: number): number {
  let n = 0;
  const d = new Date();
  // today counts if met; otherwise the streak can still continue from yesterday
  if ((log[dayKey(d)] ?? 0) < goalSec) d.setDate(d.getDate() - 1);
  for (;;) {
    if ((log[dayKey(d)] ?? 0) >= goalSec) { n++; d.setDate(d.getDate() - 1); } else break;
  }
  return n;
}

function TimerPanel() {
  const practice = useStore((s) => s.practice);
  const addPractice = useStore((s) => s.addPractice);
  const setPractice = useStore((s) => s.setPractice);
  const [running, setRunning] = useState(false);
  const [session, setSession] = useState(0);
  const last = useRef(0);

  useEffect(() => {
    if (!running) return;
    last.current = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const dt = (now - last.current) / 1000;
      if (dt >= 1) {
        const whole = Math.floor(dt);
        last.current += whole * 1000;
        addPractice(whole);
        setSession((s) => s + whole);
      }
    }, 250);
    return () => clearInterval(id);
  }, [running, addPractice]);

  const goalSec = practice.goalMin * 60;
  const today = practice.log[dayKey()] ?? 0;
  const streak = streakOf(practice.log, goalSec);
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    return { label: d.toLocaleDateString(undefined, { weekday: 'short' }), sec: practice.log[dayKey(d)] ?? 0 };
  }), [practice.log]);
  const maxSec = Math.max(goalSec, ...week.map((w) => w.sec), 1);
  const total = Object.values(practice.log).reduce((a, b) => a + b, 0);

  return (
    <div className="panel stack">
      <div className="section-title"><h2>Practice timer</h2><span className="chip gold"><Flame size={14} /> {streak} day streak</span></div>
      <div className="timer-face">
        <span className="muted small">This session</span>
        <b>{fmtDur(session)}</b>
        <span className="muted small">Today {fmtDur(today)} of {practice.goalMin} min goal</span>
        <div className="progress" style={{ width: '100%' }}><i style={{ width: `${Math.min(100, (today / goalSec) * 100)}%` }} /></div>
      </div>
      <div className="row">
        <button className="btn primary big" onClick={() => setRunning((r) => !r)}>{running ? <><Square size={18} /> Pause</> : <><Timer size={18} /> {session ? 'Resume' : 'Start practice'}</>}</button>
        {session > 0 && !running && <button className="btn ghost" onClick={() => setSession(0)}><RotateCcw size={16} /> New session</button>}
      </div>
      <div className="week" role="img" aria-label="Minutes practised over the last 7 days">
        {week.map((w, i) => (
          <div key={i} className="week-col" title={`${w.label}: ${Math.round(w.sec / 60)} min`}>
            <div className="week-bar"><i className={w.sec >= goalSec ? 'met' : ''} style={{ height: `${(w.sec / maxSec) * 100}%` }} /></div>
            <span>{w.label}</span>
          </div>
        ))}
      </div>
      <Slider label="Daily goal" value={practice.goalMin} min={5} max={120} step={5} onChange={(goalMin) => setPractice({ goalMin })} format={(v) => `${v} min`} />
      <p className="muted small">All-time practice: {fmtDur(total)}. Saved on this device.</p>
    </div>
  );
}

/* ---------------- ear trainer ---------------- */

type QuizMode = 'swara' | 'raga';

interface Question { answer: string; options: string[]; play: () => void }

function shuffle<T>(a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function ragaPitches(r: Raga): number[] {
  const set = new Set<number>();
  for (const p of [...r.aro, ...r.avaro]) set.add(((p % 12) + 12) % 12);
  return [...set].sort((a, b) => a - b);
}

const QUIZ_RAGAS = RAGAS.filter((r) => r.common);

function EarTrainer() {
  const ragaId = useStore((s) => s.ragaId);
  const setRaga = useStore((s) => s.setRaga);
  const script = useStore((s) => s.settings.script);
  const practice = useStore((s) => s.practice);
  const setPractice = useStore((s) => s.setPractice);
  const [mode, setMode] = useState<QuizMode>('swara');
  const [chromatic, setChromatic] = useState(false);
  const [q, setQ] = useState<Question | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState({ right: 0, total: 0, streak: 0 });
  const raga = getRaga(ragaId);

  const makeQuestion = (): Question => {
    if (mode === 'raga') {
      const answer = QUIZ_RAGAS[Math.floor(Math.random() * QUIZ_RAGAS.length)];
      const others = shuffle(QUIZ_RAGAS.filter((r) => r.id !== answer.id && r.aro.join() !== answer.aro.join())).slice(0, 3);
      return { answer: answer.id, options: shuffle([answer.id, ...others.map((r) => r.id)]), play: () => playScale(answer.id, 'both') };
    }
    const pool = chromatic ? Array.from({ length: 12 }, (_, i) => i) : ragaPitches(raga);
    const choices = pool.filter((p) => p !== 0);
    const target = choices[Math.floor(Math.random() * choices.length)] ?? 7;
    return {
      answer: String(target),
      options: pool.map(String),
      play: () => playPitches(raga.id, [0, target], { drone: true }),
    };
  };

  const next = () => {
    const nq = makeQuestion();
    setQ(nq);
    setPicked(null);
    nq.play();
  };

  const choose = (opt: string) => {
    if (!q || picked) return;
    setPicked(opt);
    const ok = opt === q.answer;
    setScore((s) => {
      const streak = ok ? s.streak + 1 : 0;
      if (streak > practice.bestQuiz) setPractice({ bestQuiz: streak });
      return { right: s.right + (ok ? 1 : 0), total: s.total + 1, streak };
    });
    if (mode === 'swara' && !ok) playPitches(raga.id, [0, Number(q.answer)], { drone: false });
  };

  useEffect(() => { setQ(null); setPicked(null); }, [mode, chromatic, ragaId]);

  const label = (opt: string) => {
    if (mode === 'raga') return getRaga(opt).name;
    const tok = labelFor(chromatic ? null : raga, Number(opt));
    return swaraText(tok, script, true);
  };
  const fullName = (opt: string) => (mode === 'swara' ? SWARA_FULL_NAMES[labelFor(chromatic ? null : raga, Number(opt))] ?? '' : '');

  return (
    <div className="panel stack">
      <div className="section-title"><h2>Ear trainer</h2><span className="muted small">Best streak {practice.bestQuiz}</span></div>
      <Seg value={mode} onChange={setMode} options={[{ v: 'swara', l: 'Name the swara' }, { v: 'raga', l: 'Name the raga' }]} />
      {mode === 'swara' ? (
        <>
          <p className="muted small">You hear Sa, then one swara. Pick the swara.</p>
          <div className="grid2">
            <RagaPicker value={ragaId} onChange={setRaga} label="Swaras from raga" />
            <div className="field">
              <span className="label">Difficulty</span>
              <Seg value={chromatic ? 'all' : 'raga'} onChange={(v) => setChromatic(v === 'all')} options={[{ v: 'raga', l: "Raga's swaras" }, { v: 'all', l: 'All 12' }]} />
            </div>
          </div>
        </>
      ) : (
        <p className="muted small">You hear an arohanam and avarohanam. Pick the raga.</p>
      )}
      <div className="row">
        <button className="btn primary big" onClick={next}><Ear size={18} /> {q ? 'Next question' : 'Start quiz'}</button>
        {q && <button className="btn big" onClick={() => q.play()}><Volume2 size={18} /> Play again</button>}
      </div>
      {q && (
        <div className="quiz-opts">
          {q.options.map((o) => {
            const state = picked ? (o === q.answer ? 'right' : o === picked ? 'wrong' : '') : '';
            return (
              <button key={o} className={`quiz-opt ${state}`} onClick={() => choose(o)} disabled={!!picked && state === ''}>
                <b>{label(o)}</b>
                {fullName(o) && <span className="muted small">{fullName(o)}</span>}
                {state === 'right' && <Check size={16} />}
                {state === 'wrong' && <X size={16} />}
              </button>
            );
          })}
        </div>
      )}
      {picked && q && <p className={picked === q.answer ? 'ok-text' : 'err'}>{picked === q.answer ? 'Correct!' : `Not quite — it was ${label(q.answer)}.`}</p>}
      <div className="row">
        <span className="chip">{score.right} / {score.total} correct</span>
        <span className="chip gold"><Flame size={14} /> streak {score.streak}</span>
        {score.total > 0 && <button className="btn small ghost" onClick={() => setScore({ right: 0, total: 0, streak: 0 })}><RotateCcw size={14} /> Reset score</button>}
      </div>
    </div>
  );
}

export function PracticeView() {
  return (
    <div className="stack">
      <div>
        <h1>Practice</h1>
        <p className="lede">Keep tala with a metronome, train your ear on swaras and ragas, and track daily practice with a goal and streak.</p>
      </div>
      <ScreenTips id="practice" steps={[
        <><b>Metronome</b>: keeps the beat. Pick a <Term k="tala">tala</Term> (rhythm cycle); ● marks beat 1.</>,
        <><b>Practice timer</b>: press Start while you practise. Hit your daily goal to grow your streak.</>,
        <><b>Ear trainer</b>: listen and guess the note or the raga. Great for learning to recognise ragas by ear.</>,
      ]} />
      <div className="grid2 align-start">
        <MetronomePanel />
        <TimerPanel />
      </div>
      <EarTrainer />
    </div>
  );
}
