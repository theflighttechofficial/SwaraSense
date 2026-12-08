import { useMemo, useRef, useState } from 'react';
import { Upload, Mic, Sparkles, Play, Square, Wand2, PenLine, BookOpen, AlertTriangle, Music2, History, Trash2, Copy, Star } from 'lucide-react';
import { useStore } from '../state/store';
import { decodeFile, peaksOf, analyzeBuffer, analysisWindow } from '../analysis/client';
import { rankRagas } from '../analysis/match';
import { getRaga, melaOf, RAGAS } from '../theory/ragas';
import { noteName, kattai } from '../theory/swaras';
import { Kolam } from './Kolam';
import { Waveform, Histogram, Contour } from './charts';
import { Seg, ScaleLine, TonicPicker, Toggle, fmtTime, pitchLabel } from './kit';
import { playScale, copyText } from './actions';
import { unlockAudio } from '../engine/context';
import { generateSong, paramsForStyle } from '../generate/arrange';
import { renderSong } from '../engine/render';
import { formatNotation } from '../generate/notation';
import { player } from '../engine/player';
import { STYLES } from '../generate/styles';
import type { NoteEv } from '../generate/types';
import { randomSeed } from '../generate/rng';
import { ScreenTips, Term } from './Help';
import { ragaFeel } from '../theory/feel';

let currentBuffer: AudioBuffer | null = null;
let previewNode: AudioBufferSourceNode | null = null;

export function IdentifyView() {
  const a = useStore((s) => s.analysis);
  const settings = useStore((s) => s.settings);
  const set = useStore((s) => s.setAnalysis);
  const toast = useStore((s) => s.toast);
  const [over, setOver] = useState(false);
  const [rec, setRec] = useState<{ t0: number; stop: () => void } | null>(null);
  const [recTime, setRecTime] = useState(0);
  const [previewing, setPreviewing] = useState(false);
  const [demoAnswer, setDemoAnswer] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadBlob = async (blob: Blob, name: string) => {
    stopPreview();
    setDemoAnswer(null);
    set({ fileName: name, status: 'decoding', progress: 0, stage: 'Decoding audio', error: '', result: null, region: null, tonicOverride: null });
    try {
      const buf = await decodeFile(blob);
      currentBuffer = buf;
      set({ status: 'ready', duration: buf.duration, peaks: peaksOf(buf) });
      return buf;
    } catch {
      set({ status: 'error', error: 'This file could not be decoded. Try MP3, M4A/AAC, WAV, OGG or FLAC.' });
      return null;
    }
  };

  const analyze = async (bufIn?: AudioBuffer) => {
    const buf = bufIn ?? currentBuffer;
    if (!buf) return;
    stopPreview();
    set({ status: 'analyzing', progress: 0, stage: 'Starting', error: '' });
    const win = analysisWindow(buf.duration, useStore.getState().analysis.region, settings.quality);
    try {
      const result = await analyzeBuffer(buf, win, { quality: settings.quality, includeRare: settings.includeRare, tonicPc: useStore.getState().analysis.tonicOverride }, (p, stage) => set({ progress: p, stage }));
      set({ status: 'done', result, progress: 1 });
      const top = result.match.candidates[0];
      const st = useStore.getState();
      if (top && !st.analysis.fileName.startsWith('Demo clip')) {
        st.addHistory({ fileName: st.analysis.fileName, ragaId: top.ragaId, tonicPc: top.tonicPc, prob: top.prob, others: result.match.candidates.slice(1, 4).map((k) => ({ ragaId: k.ragaId, prob: k.prob })) });
      }
    } catch (e) {
      set({ status: 'error', error: `Analysis failed: ${e instanceof Error ? e.message : e}` });
    }
  };

  const onFile = async (f: File | undefined | null) => {
    if (!f) return;
    const buf = await loadBlob(f, f.name);
    if (buf) void analyze(buf);
  };

  const startRec = async () => {
    try {
      await unlockAudio();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const mr = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRec(null);
        const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        const buf = await loadBlob(blob, 'Microphone recording');
        if (buf) void analyze(buf);
      };
      mr.start(250);
      const t0 = Date.now();
      const timer = setInterval(() => {
        const s = (Date.now() - t0) / 1000;
        setRecTime(s);
        if (s >= 90) stop();
      }, 200);
      const stop = () => { clearInterval(timer); if (mr.state !== 'inactive') mr.stop(); };
      setRec({ t0, stop });
    } catch {
      toast('Microphone not available here. Allow mic access, or open the installed app / your own deployed site.', 'error');
    }
  };

  const demo = async () => {
    stopPreview();
    const pool = RAGAS.filter((r) => r.common && (r.songs.length > 0 || r.phrases.length > 0));
    const r = pool[Math.floor(Math.random() * pool.length)];
    const tonic = Math.floor(Math.random() * 12);
    const style = (['film80s', 'classical', 'devotional', 'synth90s'] as const)[Math.floor(Math.random() * 4)];
    set({ fileName: 'Demo clip (hidden raga)', status: 'decoding', stage: 'Synthesising a demo clip', progress: 0, error: '', result: null, region: null, tonicOverride: null });
    try {
      const song = generateSong({ ...paramsForStyle(style, { ragaId: r.id, tonicPc: tonic, seed: randomSeed() }), structure: 'short', drone: true });
      const buf = await renderSong(song, { sampleRate: 22050, maxSeconds: 48, onProgress: (f) => set({ progress: f * 0.5, stage: 'Synthesising a demo clip' }) });
      currentBuffer = buf;
      setDemoAnswer(`${r.name} with Sa = ${noteName(tonic)} (${STYLES[style].name})`);
      set({ status: 'ready', duration: buf.duration, peaks: peaksOf(buf) });
      void analyze(buf);
    } catch (e) {
      set({ status: 'error', error: `Demo failed: ${e instanceof Error ? e.message : e}` });
    }
  };

  const stopPreview = () => {
    try { previewNode?.stop(); } catch { /* ended */ }
    previewNode = null;
    setPreviewing(false);
  };
  const preview = async () => {
    if (previewing) return stopPreview();
    if (!currentBuffer) return;
    player.pause();
    const ctx = await unlockAudio();
    const n = ctx.createBufferSource();
    n.buffer = currentBuffer;
    n.connect(ctx.destination);
    const [s, e] = a.region ?? [0, currentBuffer.duration];
    n.start(0, s, e - s);
    n.onended = () => setPreviewing(false);
    previewNode = n;
    setPreviewing(true);
  };

  const busy = a.status === 'decoding' || a.status === 'analyzing';

  return (
    <div className="stack">
      <div>
        <h1>Find a song's raga</h1>
        <p className="lede">Play or load a song and SwaraSense tells you which raga it is in — and what that raga feels like. Then make your own song in the same raga.</p>
      </div>

      <ScreenTips id="identify" steps={[
        <>Load a song file (MP3, M4A, WAV…), <b>record</b> one playing nearby, or press <b>Try a demo</b>.</>,
        <>Optional: drag across the waveform to pick the part where the singing is clearest.</>,
        <>Press <b>Analyse</b>. You get the most likely raga, what it sounds like, and 5 other possibilities.</>,
        <>Film songs mix ragas, so treat the answer as a strong guess. Then press <b>Create a similar song</b> to make your own in that raga.</>,
      ]} />

      <div
        className={`drop ${over ? 'over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void onFile(e.dataTransfer.files?.[0]); }}
      >
        <Music2 size={28} color="var(--gold)" />
        <p><b>Drop an audio file here</b> <span className="muted">or choose one — MP3, M4A, WAV, OGG, FLAC, or a video file</span></p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn primary" onClick={() => fileRef.current?.click()} disabled={busy}><Upload size={18} /> Choose audio</button>
          {rec ? (
            <button className="btn" onClick={() => rec.stop()}><span className="rec-dot" /> Stop · {fmtTime(recTime)}</button>
          ) : (
            <button className="btn" onClick={startRec} disabled={busy}><Mic size={18} /> Record</button>
          )}
          <button className="btn ghost" onClick={demo} disabled={busy}><Sparkles size={18} /> Try a demo</button>
        </div>
        <input ref={fileRef} type="file" accept="audio/*,video/*,.mp3,.m4a,.aac,.wav,.ogg,.flac,.opus,.webm,.mp4" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>

      {a.status !== 'idle' && a.fileName && (
        <div className="panel stack">
          <div className="row">
            <b className="grow" style={{ overflowWrap: 'anywhere' }}>{a.fileName}</b>
            {a.duration > 0 && <span className="muted small">{fmtTime(a.duration)}</span>}
          </div>
          {a.peaks.length > 0 && (
            <>
              <Waveform peaks={a.peaks} duration={a.duration} region={a.region} onRegion={(region) => set({ region })} />
              <p className="muted small">
                {a.region ? `Selected ${fmtTime(a.region[0])}–${fmtTime(a.region[1])}. ` : 'Drag across the waveform to analyse just the singing part. '}
                Choruses with a clear voice or flute work best.
              </p>
            </>
          )}
          <div className="grid2">
            <TonicPicker allowAuto value={a.tonicOverride} onChange={(v) => set({ tonicOverride: v })} label="Sa (tonic)" />
            <div className="field">
              <span className="label">Analysis depth</span>
              <Seg value={settings.quality} onChange={(q) => useStore.getState().setSettings({ quality: q })} options={[{ v: 'fast', l: 'Fast' }, { v: 'balanced', l: 'Balanced' }, { v: 'thorough', l: 'Thorough' }]} />
            </div>
          </div>
          <Toggle label="Include rare melakartas" checked={settings.includeRare} onChange={(v) => useStore.getState().setSettings({ includeRare: v })} />
          <div className="row">
            <button className="btn primary big" onClick={() => analyze()} disabled={busy || !currentBuffer}><Wand2 size={18} /> {a.result ? 'Analyse again' : 'Analyse'}</button>
            <button className="btn" onClick={preview} disabled={!currentBuffer}>{previewing ? <><Square size={16} /> Stop preview</> : <><Play size={16} /> Preview</>}</button>
          </div>
          {busy && (
            <div className="stack" style={{ gap: 6 }}>
              <div className="progress"><i style={{ width: `${Math.round(a.progress * 100)}%` }} /></div>
              <span className="muted small">{a.stage}…</span>
            </div>
          )}
          {a.status === 'error' && <p className="err">{a.error}</p>}
        </div>
      )}

      {a.status === 'done' && a.result && <Results demoAnswer={demoAnswer} />}

      <HistoryPanel />

      {a.status === 'idle' && (
        <div className="panel flat stack">
          <h3>How it works</h3>
          <ol className="list-plain">
            <li>Listens for the main tune, even with a full orchestra behind it.</li>
            <li>Works out the home note (Sa) from the drone, bass and the notes the singer rests on. You can set it yourself if you know it.</li>
            <li>Compares what it heard with {RAGAS.length} ragas — which notes are used, and how the tune goes up and comes down.</li>
          </ol>
          <p className="muted small">Film songs often borrow notes from outside a raga, so look at the top three answers, not just the first.</p>
        </div>
      )}
    </div>
  );
}

function Results({ demoAnswer }: { demoAnswer: string | null }) {
  const a = useStore((s) => s.analysis);
  const settings = useStore((s) => s.settings);
  const store = useStore();
  const res = a.result!;
  const [pick, setPick] = useState(0);
  const match = useMemo(
    () => (a.tonicOverride == null ? res.match : rankRagas(res.features, { tonicPc: a.tonicOverride, includeRare: settings.includeRare })),
    [res, a.tonicOverride, settings.includeRare],
  );
  const cands = match.candidates.slice(0, 6);
  const c = cands[Math.min(pick, Math.max(0, cands.length - 1))] ?? match.candidates[0];
  const raga = getRaga(c ? c.ragaId : 'kalyani');
  const tonicPcSel = c ? c.tonicPc : 0;
  const f = res.features;
  const P = f.pcdStable.reduce((x, y) => x + y, 0) > 20 ? f.pcdStable.map((v, i) => v + f.pcdMel[i]) : f.pcdMel;
  const rel = Array.from({ length: 12 }, (_, i) => P[(tonicPcSel + i) % 12]);
  const mx = Math.max(...rel, 1e-9);
  const profile = rel.map((v) => v / mx);
  const medianC = f.melodyMedianMidi * 100;
  const base = tonicPcSel * 100 + f.tuning;
  const tonicCents = base + 1200 * Math.floor((medianC - base) / 1200);
  const tonicMidi = Math.round(tonicCents / 100);
  const hz = 440 * Math.pow(2, (tonicCents / 100 - 69) / 12);
  const octave = Math.floor(tonicMidi / 12) - 1;

  const transcription = useMemo(() => {
    const bpm = f.bpm > 40 ? f.bpm : 90;
    const notes = f.notes.slice(0, 120);
    if (!notes.length) return { text: '', notes: [] as NoteEv[] };
    const t0 = notes[0].t;
    const q = (x: number) => Math.round(x * 2) / 2;
    const out: NoteEv[] = [];
    for (const n of notes) {
      if ((n.d * bpm) / 60 < 0.3) continue; // drop flickers shorter than a third of a beat
      const t = q(((n.t - t0) * bpm) / 60);
      const d = Math.max(0.5, q((n.d * bpm) / 60));
      const last = out[out.length - 1];
      if (last && t < last.t + last.d) continue;
      out.push({ t, d, p: n.midi - tonicMidi, v: 0.8 });
    }
    return { text: formatNotation(out, raga, 8, 4).text, notes: out };
  }, [f, tonicMidi, raga]);

  if (!c) return <p className="muted">No candidates found.</p>;

  const createSimilar = () => {
    const stylePick = f.bpm > 118 ? 'kuthu' : f.bpm < 70 ? 'meditation' : store.gen.style;
    const st = STYLES[stylePick];
    const bpm = f.bpm > 40 ? Math.round(Math.min(st.bpm[1], Math.max(st.bpm[0], f.bpm))) : st.bpm[2];
    store.setRaga(raga.id);
    store.setTonic(c.tonicPc, octave >= 4 ? 4 : 3);
    const params = { ...paramsForStyle(stylePick, { ragaId: raga.id, tonicPc: c.tonicPc, tonicOctave: octave >= 4 ? 4 : 3, seed: randomSeed() }), bpm, instruments: { ...store.gen.instruments, ...st.instruments } };
    store.setGen(params);
    const song = generateSong(params);
    store.setSong(song, 'create');
    player.load(song);
    store.setTab('create');
    void player.play(0);
  };

  const composeHere = () => {
    store.setRaga(raga.id);
    store.setTonic(c.tonicPc, octave >= 4 ? 4 : 3);
    if (transcription.text) store.setCompose({ text: `# Transcribed from ${a.fileName}\n${transcription.text}`, unit: 0.5 });
    store.setTab('compose');
  };

  return (
    <div className="stack">
      <div className="panel">
        <div className="hero">
          <Kolam raga={raga} profile={profile} center={raga.isMela ? `Mela ${raga.mela}` : `Mela ${raga.mela} janya`} />
          <div className="stack" style={{ gap: 10 }}>
            <span className="muted small">{pick === 0 ? 'Best match' : `Candidate ${pick + 1}`}</span>
            <div className="raga-name">{raga.name}</div>
            <span className="feel big-feel">{ragaFeel(raga).tagline}</span>
            <p className="muted small">{ragaFeel(raga).describe}</p>
            <div className="row">
              <span className="confidence">{Math.round(c.prob * 100)}% match</span>
              <span className="chip gold">Sa = {pitchLabel(c.tonicPc, settings.pitchNames)}</span>
              <span className="chip plain">{hz.toFixed(1)} Hz</span>
              {f.bpm > 40 && <span className="chip plain">~{Math.round(f.bpm)} BPM</span>}
            </div>
            <p className="muted small">
              {raga.isMela ? `Melakarta ${raga.mela} (${raga.chakra} chakra)` : `Janya of ${melaOf(raga).name} (${raga.mela})`} · {raga.klass}
              {raga.hindustani ? ` · Hindustani: ${raga.hindustani}` : ''}
            </p>
            <ScaleLine raga={raga} which="aro" />
            <ScaleLine raga={raga} which="avaro" />
            <div className="row">
              <button className="btn primary" onClick={createSimilar}><Wand2 size={18} /> Create a similar song</button>
              <button className="btn" onClick={() => { store.setTonic(c.tonicPc); playScale(raga.id); }}><Play size={16} /> Hear the scale</button>
              <button className="btn" onClick={composeHere}><PenLine size={16} /> Compose in {raga.name}</button>
              <button className="btn ghost" onClick={() => store.openRaga(raga.id)}><BookOpen size={16} /> About</button>
              <button className="btn ghost" aria-pressed={store.favorites.includes(raga.id)} onClick={() => store.toggleFavorite(raga.id)}><Star size={16} fill={store.favorites.includes(raga.id) ? 'currentColor' : 'none'} /> Favourite</button>
              <button className="btn ghost" onClick={async () => {
                const text = `${a.fileName}: ${raga.name} (${Math.round(c.prob * 100)}% match), Sa = ${noteName(c.tonicPc)}. Other candidates: ${cands.filter((k) => k.ragaId !== raga.id).slice(0, 3).map((k) => getRaga(k.ragaId).name).join(', ')}. — identified with SwaraSense`;
                store.toast((await copyText(text)) ? 'Result copied' : 'Copy not allowed here', 'ok');
              }}><Copy size={16} /> Copy result</button>
            </div>
          </div>
        </div>
      </div>

      {demoAnswer && <div className="panel"><b>Demo answer:</b> {demoAnswer}</div>}

      {res.warnings.map((w) => (
        <p key={w} className="warn"><AlertTriangle size={16} style={{ flex: 'none', marginTop: 3 }} /> {w}</p>
      ))}

      <div className="section-title"><h2>Other possible ragas</h2><span className="muted small">Tap one to see it above</span></div>
      <div className="grid2">
        {cands.map((k, i) => {
          const r = getRaga(k.ragaId);
          return (
            <button key={k.ragaId + k.tonicPc} className="cand" aria-pressed={i === pick} onClick={() => setPick(i)}>
              <span><b>{r.name}</b> <span className="muted small">{ragaFeel(r).tagline} · Sa = {noteName(k.tonicPc)} ({kattai(k.tonicPc)})</span></span>
              <span className="confidence">{Math.max(1, Math.round(k.prob * 100))}%</span>
              <span className="bar"><i style={{ width: `${Math.max(2, k.prob * 100)}%` }} /></span>
            </button>
          );
        })}
      </div>
      {cands.some((k) => k.tonicPc !== cands[0].tonicPc) && (
        <p className="muted small">Some answers use a different home note (Sa): the same notes heard from another Sa make a different raga (<Term k="graha">graha bhedam</Term>). If you know the singer's Sa, set it above.</p>
      )}

      <div className="section-title"><h2>Which notes were heard</h2><span className="muted small">taller bar = used more · home note Sa = {noteName(c.tonicPc)}</span></div>
      <div className="panel"><Histogram profile={profile} raga={raga} script={settings.script} /></div>

      <div className="section-title"><h2>The melody line</h2><span className="muted small">how the tune moved over {fmtTime(f.duration)} · lines = the raga's notes</span></div>
      <div className="panel"><Contour t={f.contourT} c={f.contourC} tonicCents={tonicCents} raga={raga} script={settings.script} /></div>

      {transcription.text && (
        <>
          <div className="section-title"><h2>Rough notes of the tune</h2><button className="btn small" onClick={composeHere}><PenLine size={16} /> Edit in Compose</button></div>
          <div className="notation-view">{transcription.text}</div>
          <p className="muted small">Automatic transcription from a full mix is rough. Use it as a starting sketch.</p>
        </>
      )}

      {raga.songs.length > 0 && (
        <>
          <div className="section-title"><h2>Film songs in {raga.name}</h2><button className="btn small ghost" onClick={() => store.openRaga(raga.id)}>All songs</button></div>
          <div className="grid2">
            {raga.songs.slice(0, 6).map((s) => (
              <div key={s.song + s.film} className="panel" style={{ padding: 12 }}>
                <b>{s.song}</b>
                <div className="muted small">{s.film} · {s.lang}{s.composer ? ` · ${s.composer}` : ''}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}


function HistoryPanel() {
  const history = useStore((s) => s.history);
  const openRaga = useStore((s) => s.openRaga);
  const removeHistory = useStore((s) => s.removeHistory);
  const clearHistory = useStore((s) => s.clearHistory);
  const [all, setAll] = useState(false);
  if (!history.length) return null;
  const shown = all ? history : history.slice(0, 5);
  return (
    <div className="panel stack">
      <div className="section-title">
        <h2><History size={20} style={{ verticalAlign: '-3px' }} /> Recent identifications</h2>
        <button className="btn small ghost" onClick={() => { if (confirm('Clear all identification history?')) clearHistory(); }}><Trash2 size={14} /> Clear</button>
      </div>
      <ul className="history">
        {shown.map((h) => (
          <li key={h.id}>
            <button className="history-main" onClick={() => openRaga(h.ragaId)} title="Open raga">
              <b>{getRaga(h.ragaId).name}</b>
              <span className="muted small">{Math.round(h.prob * 100)}% · Sa {noteName(h.tonicPc)}{h.others.length ? ` · also ${h.others.map((o) => getRaga(o.ragaId).name).join(', ')}` : ''}</span>
              <span className="muted small history-file">{h.fileName} · {new Date(h.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </button>
            <button className="icon-btn" aria-label="Remove from history" onClick={() => removeHistory(h.id)}><Trash2 size={16} /></button>
          </li>
        ))}
      </ul>
      {history.length > 5 && <button className="btn small ghost" onClick={() => setAll((x) => !x)}>{all ? 'Show fewer' : `Show all ${history.length}`}</button>}
    </div>
  );
}
