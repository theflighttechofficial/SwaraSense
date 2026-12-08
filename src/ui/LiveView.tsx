import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, RotateCcw, Waves } from 'lucide-react';
import { useStore } from '../state/store';
import { Yin } from '../analysis/yin';
import { pcp12 } from '../analysis/features';
import { rankRagas, type RagaCandidate } from '../analysis/match';
import { getRaga, labelFor } from '../theory/ragas';
import { swaraText, noteName } from '../theory/swaras';
import { unlockAudio } from '../engine/context';
import { Player } from '../engine/player';
import { defaultMix, type Song } from '../generate/types';
import { droneEvents } from '../generate/arrange';
import { Grammar } from '../generate/grammar';
import { Contour } from './charts';
import { TonicPicker, pitchLabel } from './kit';
import { Kolam } from './Kolam';
import { ScreenTips } from './Help';

const dronePlayer = new Player();

function droneSong(ragaId: string, tonicMidi: number): Song {
  const r = getRaga(ragaId);
  const g = new Grammar(r, -24, 36);
  const bpm = 60;
  const len = 64;
  return {
    title: 'Tanpura', ragaId, tonicMidi, bpm, tala: 'adi', beatsPerCycle: 8, lengthBeats: len, sections: [{ name: 'Drone', kind: 'composed', start: 0, end: len }],
    tracks: [], hits: [], drone: droneEvents(g, len, bpm), droneInstrument: 'tanpura', style: 'meditation', seed: 1, reverbSize: 2.2,
    mix: { ...defaultMix(), drone: { gain: 0.9, pan: 0, reverb: 0.3, mute: false, solo: false } },
  };
}

interface Reading { midiCents: number; clarity: number }

export function LiveView() {
  const store = useStore();
  const { settings } = store;
  const [on, setOn] = useState(false);
  const [err, setErr] = useState('');
  const [reading, setReading] = useState<Reading | null>(null);
  const [ranking, setRanking] = useState<RagaCandidate[]>([]);
  const [autoSa, setAutoSa] = useState(true);
  const [drone, setDrone] = useState(false);
  const [trail, setTrail] = useState<{ t: number[]; c: number[] }>({ t: [], c: [] });
  const stopRef = useRef<() => void>(() => {});
  const hist = useRef(new Float64Array(120));
  const recent = useRef(new Float64Array(120));
  const circ = useRef({ c: 0, s: 0 });
  const asc = useRef(new Array(12).fill(0));
  const desc = useRef(new Array(12).fill(0));
  const tr = useRef<{ t: number[]; c: number[] }>({ t: [], c: [] });
  const [tick, setTick] = useState(0);
  const autoSaRef = useRef(autoSa);
  autoSaRef.current = autoSa;

  useEffect(() => () => { stopRef.current(); dronePlayer.stop(); }, []);

  const tuning = () => (Math.atan2(circ.current.s, circ.current.c) * 100) / (2 * Math.PI);

  const start = async () => {
    setErr('');
    try {
      const ctx = await unlockAudio();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 2048;
      src.connect(an);
      const yin = new Yin(ctx.sampleRate, 2048);
      const buf = new Float32Array(2048);
      let raf = 0;
      let lastNote = -999, run = 0, stableNote = -999;
      let lastRank = 0, lastUi = 0;
      const t0 = performance.now();
      const loop = () => {
        an.getFloatTimeDomainData(buf);
        const r = yin.detect(buf);
        const now = performance.now();
        if (r.hz > 60 && r.clarity > 0.86) {
          const mc = 6900 + 1200 * Math.log2(r.hz / settings.a4);
          const bin = (((mc / 10) % 120) + 120) % 120;
          const i0 = Math.floor(bin), f = bin - i0;
          hist.current[i0] += 1 - f; hist.current[(i0 + 1) % 120] += f;
          recent.current[i0] += 1 - f; recent.current[(i0 + 1) % 120] += f;
          const th = (2 * Math.PI * (((mc % 100) + 100) % 100)) / 100;
          circ.current.c += Math.cos(th); circ.current.s += Math.sin(th);
          const n = Math.round((mc - tuning()) / 100);
          if (n === lastNote) run++; else { lastNote = n; run = 1; }
          if (run === 5 && n !== stableNote) {
            if (stableNote > -999 && Math.abs(n - stableNote) <= 5) {
              const pc = ((n % 12) + 12) % 12;
              if (n > stableNote) asc.current[pc]++; else desc.current[pc]++;
            }
            stableNote = n;
          }
          tr.current.t.push((now - t0) / 1000);
          tr.current.c.push(mc);
          if (now - lastUi > 80) { setReading({ midiCents: mc, clarity: r.clarity }); lastUi = now; }
        } else {
          tr.current.t.push((now - t0) / 1000);
          tr.current.c.push(NaN);
          if (now - lastUi > 250) { setReading(null); lastUi = now; }
        }
        while (tr.current.t.length && tr.current.t[0] < (now - t0) / 1000 - 10) { tr.current.t.shift(); tr.current.c.shift(); }
        if (now - lastRank > 900) {
          lastRank = now;
          for (let i = 0; i < 120; i++) recent.current[i] *= 0.85;
          const tun = tuning();
          const P = pcp12(hist.current, tun);
          if (P.reduce((a, b) => a + b, 0) > 40) {
            const m = rankRagas({ pcdMel: P, pcdStable: P, pcdPoly: P, pcdBass: new Array(12).fill(0), pcdEnd: pcp12(recent.current, tun), asc: asc.current, desc: desc.current }, { tonicPc: autoSaRef.current ? null : useStore.getState().tonicPc, includeRare: false, limit: 5 });
            setRanking(m.candidates);
          }
          setTrail({ t: [...tr.current.t], c: [...tr.current.c] });
          setTick((x) => x + 1);
        }
        raf = requestAnimationFrame(loop);
      };
      loop();
      stopRef.current = () => {
        cancelAnimationFrame(raf);
        stream.getTracks().forEach((t) => t.stop());
        try { src.disconnect(); } catch { /* gone */ }
      };
      setOn(true);
    } catch {
      setErr('Microphone not available. Allow microphone access in your browser, or use the Windows / Android app. (Embedded previews block the mic.)');
    }
  };
  const stop = () => { stopRef.current(); setOn(false); setReading(null); };
  const reset = () => {
    hist.current.fill(0); recent.current.fill(0); circ.current = { c: 0, s: 0 };
    asc.current.fill(0); desc.current.fill(0); setRanking([]); tr.current = { t: [], c: [] }; setTrail({ t: [], c: [] });
  };

  const toggleDrone = async () => {
    if (drone) { dronePlayer.stop(); setDrone(false); return; }
    const s = droneSong(store.ragaId, 12 * (store.tonicOctave + 1) + store.tonicPc);
    dronePlayer.load(s);
    dronePlayer.setLoop({ start: 0, end: s.lengthBeats });
    await dronePlayer.play(0);
    setDrone(true);
  };

  const top = ranking[0];
  const saPc = autoSa && top ? top.tonicPc : store.tonicPc;
  const ctxRaga = top ? getRaga(top.ragaId) : getRaga(store.ragaId);
  let rel = 0, idx = 0, dev = 0;
  if (reading) {
    rel = (((reading.midiCents - saPc * 100 - tuning()) % 1200) + 1200) % 1200;
    idx = Math.round(rel / 100) % 12;
    dev = rel - Math.round(rel / 100) * 100;
  }
  const medianC = trail.c.filter(Number.isFinite).sort((a, b) => a - b)[Math.floor(trail.c.filter(Number.isFinite).length / 2)] ?? 6000;
  const base = saPc * 100 + tuning();
  const tonicCents = base + 1200 * Math.floor((medianC - base) / 1200);
  void tick;

  return (
    <div className="stack">
      <div>
        <h1>Sing live</h1>
        <p className="lede">Sing, hum or play. See which swara you are on against your Sa, practise with a tanpura, and watch SwaraSense guess the raga as you go.</p>
      </div>
      <ScreenTips id="live" steps={[
        <>Pick <b>your Sa</b> (home note). Not sure? Press <b>Tanpura drone</b> and choose the Sa that feels comfortable to sing along with.</>,
        <>Press <b>Start listening</b> and sing or play. The big letter shows the note you're on; the dot shows if you are sharp (right) or flat (left).</>,
        <>Keep going for 10–20 seconds and SwaraSense guesses which raga you're singing.</>,
      ]} />
      <div className="panel stack">
        <div className="grid2">
          <TonicPicker value={store.tonicPc} onChange={(pc) => { store.setTonic(pc ?? 0); setAutoSa(false); }} octave={store.tonicOctave} onOctave={(o) => store.setTonic(store.tonicPc, o)} label="Your Sa (for the drone and the tuner)" />
          <div className="field">
            <span className="label">Sa for raga guessing</span>
            <div className="row">
              <button className={`chip ${autoSa ? 'gold' : 'plain'}`} onClick={() => setAutoSa(true)}>Detect</button>
              <button className={`chip ${!autoSa ? 'gold' : 'plain'}`} onClick={() => setAutoSa(false)}>Use my Sa ({noteName(store.tonicPc)})</button>
            </div>
          </div>
        </div>
        <div className="row">
          {on ? <button className="btn primary big" onClick={stop}><MicOff size={18} /> Stop listening</button> : <button className="btn primary big" onClick={start}><Mic size={18} /> Start listening</button>}
          <button className="btn" onClick={toggleDrone}><Waves size={18} /> {drone ? 'Stop tanpura' : 'Tanpura drone'}</button>
          <button className="btn ghost" onClick={reset}><RotateCcw size={16} /> Reset</button>
        </div>
        {err && <p className="err">{err}</p>}
      </div>

      <div className="grid2">
        <div className="tuner" aria-live="polite">
          <span className="muted small">{reading ? `${(440 * Math.pow(2, (reading.midiCents / 100 - 69) / 12) * settings.a4 / 440).toFixed(1)} Hz` : on ? 'Listening…' : 'Not listening'}</span>
          <div className="big">{reading ? swaraText(labelFor(ctxRaga, idx), settings.script, true) : '–'}</div>
          <div className="needle" aria-label={reading ? `${Math.round(dev)} cents` : 'no pitch'}>
            <div className="scale-line" />
            <div className="center" />
            {reading && <div className="dot" style={{ left: `${50 + dev}%`, background: Math.abs(dev) < 12 ? 'var(--teal)' : 'var(--rose)' }} />}
          </div>
          <span className="small muted">{reading ? `${dev > 0 ? '+' : ''}${Math.round(dev)} cents · Sa = ${pitchLabel(saPc, settings.pitchNames)}` : 'Flat ← · → Sharp'}</span>
        </div>
        <div className="panel" style={{ display: 'grid', placeItems: 'center' }}>
          <div style={{ width: 'min(260px, 70vw)' }}>
            <Kolam raga={ctxRaga} active={reading ? idx : null} animate={false} center={top ? `${Math.round(top.prob * 100)}%` : ''} />
          </div>
        </div>
      </div>

      <div className="section-title"><h2>Raga guess</h2><span className="muted small">updates every second</span></div>
      {ranking.length ? (
        <div className="grid2">
          {ranking.slice(0, 4).map((k) => (
            <button key={k.ragaId + k.tonicPc} className="cand" onClick={() => store.openRaga(k.ragaId)}>
              <span><b>{getRaga(k.ragaId).name}</b> <span className="muted small">Sa = {noteName(k.tonicPc)}</span></span>
              <span className="confidence">{Math.max(1, Math.round(k.prob * 100))}%</span>
              <span className="bar"><i style={{ width: `${Math.max(2, k.prob * 100)}%` }} /></span>
            </button>
          ))}
        </div>
      ) : (
        <div className="empty"><p>Sing or play for 10–20 seconds, moving up and down the scale.</p></div>
      )}

      <div className="section-title"><h2>Last 10 seconds</h2></div>
      <div className="panel"><Contour t={trail.t} c={trail.c} tonicCents={tonicCents} raga={ctxRaga} script={settings.script} height={180} /></div>
    </div>
  );
}
