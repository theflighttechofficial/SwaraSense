// Sampler editor: the zones of a sampler instrument (instrument track) or sampled drum kit (drum track).
// Import audio files and map them from their names, WAV metadata or detected pitch; edit each zone's keys, velocities,
// tuning, gain, trim and loop on a key map and a waveform; relink samples that are missing from this device.
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { FilePlus2, Wand2, Play, Trash2, AlertTriangle, Link2, Crosshair } from 'lucide-react';
import { useStore } from '../../state/store';
import { studioEngine } from '../engine';
import { mapDrums, noteLabel, respread, rootFromName, type MapInput, type MapResult } from '../library/automap';
import { importSampleFiles, useLibrary } from '../library/library';
import { detectRoot } from '../library/pitch';
import { loadSample, sampleBuffer, SAMPLE_ACCEPT, type SampleMeta } from '../library/sampleStore';
import { zoneSpan } from '../instruments/sampler';
import { zonesOf, type Patch, type Project, type SampleZone, type Track } from '../model';
import { fmtSecs, readFiles } from './sounds';

type SetPatch = (label: string, fn: (p: Patch) => Patch, merge?: string) => void;

const HOW: Record<MapResult['notes'][number]['how'], string> = {
  set: 'kept', name: 'from the file name', file: 'from the file’s root-note metadata', pitch: 'detected pitch', guess: 'guessed (C4): check it',
};

/** The decoded audio of a library sample, loading it if needed (null while loading or when missing). */
function useBuffer(id: string | undefined): AudioBuffer | null {
  const [state, setState] = useState<{ id?: string; buf: AudioBuffer | null }>(() => ({ id, buf: id ? sampleBuffer(id) : null }));
  useEffect(() => {
    if (!id) return;
    const now = sampleBuffer(id);
    if (now) { setState({ id, buf: now }); return; }
    let live = true;
    loadSample(id).then((b) => { if (live) setState({ id, buf: b }); }).catch(() => { if (live) setState({ id, buf: null }); });
    return () => { live = false; };
  }, [id]);
  return state.id === id ? state.buf : null;
}

/** Min/max per column of the loudest channel, for drawing. */
function peaksOf(buf: AudioBuffer, cols: number): [number, number][] {
  const out: [number, number][] = [];
  const per = Math.max(1, Math.floor(buf.length / cols));
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  for (let i = 0; i < cols; i++) {
    let lo = 0, hi = 0;
    const a = i * per, b = Math.min(buf.length, a + per);
    for (const ch of chans) for (let k = a; k < b; k++) { const v = ch[k]; if (v < lo) lo = v; else if (v > hi) hi = v; }
    out.push([lo, hi]);
  }
  return out;
}

/** Apply a change to one zone and re-validate the whole list (ranges clamped and ordered, empty values removed). */
function withZone(zones: readonly SampleZone[], i: number, change: Partial<SampleZone>): SampleZone[] {
  const next = zones.map((z, k) => {
    if (k !== i) return z;
    const m: Record<string, unknown> = { ...z, ...change };
    for (const key of Object.keys(m)) if (m[key] === undefined || m[key] === '') delete m[key];
    return m as unknown as SampleZone;
  });
  return zonesOf(next) ?? [];
}

const COLORS = ['#4fc7c1', '#f2b705', '#e46a8b', '#7c8cff', '#5fd36b', '#ff8c42', '#b48cff', '#3fb6ff'];

export function SamplerEditor({ t, project, setPatch }: { t: Track; project: Project; setPatch: SetPatch }) {
  const toast = useStore((s) => s.toast);
  const library = useLibrary((s) => s.samples);
  const ready = useLibrary((s) => s.ready);
  const zones = t.patch?.zones ?? [];
  const drums = t.kind === 'drums';
  const [sel, setSel] = useState(0);
  const [middleC, setMiddleC] = useState<3 | 4>(() => (localStorage.getItem('swarasense-middle-c') === '3' ? 3 : 4));
  const [busy, setBusy] = useState('');
  const [report, setReport] = useState<MapResult['notes']>([]);
  const fileIn = useRef<HTMLInputElement>(null);
  const relinkIn = useRef<HTMLInputElement>(null);
  const relinkId = useRef('');
  const metas = useMemo(() => new Map(library.map((m) => [m.id, m])), [library]);
  const missing = ready ? [...new Set(zones.map((z) => z.sample))].filter((id) => !metas.has(id)) : [];
  const z = zones[Math.min(sel, zones.length - 1)] as SampleZone | undefined;
  const zi = Math.min(sel, zones.length - 1);

  const setZones = (label: string, fn: (zs: SampleZone[]) => SampleZone[], merge?: string) =>
    setPatch(label, (p) => ({ ...p, zones: fn(p.zones ?? []) }), merge);
  const setZone = (i: number, change: Partial<SampleZone>, merge?: string) => setZones('Edit zone', (zs) => withZone(zs, i, change), merge && `${merge}-${t.id}-${i}`);

  const add = async (list: FileList) => {
    setBusy('Importing samples…');
    try {
      const files = await readFiles(list);
      const { added, failed } = await importSampleFiles(files);
      if (failed.length) toast(`${failed.length} file(s) could not be read. ${failed[0]}`, 'error');
      const fresh = added.filter((m, i, a) => a.findIndex((x) => x.id === m.id) === i && !zones.some((x) => x.sample === m.id));
      if (added.length > fresh.length) toast(`${added.length - fresh.length} file(s) were already in this instrument.`, 'info');
      if (!fresh.length) return;
      if (drums) {
        const res = mapDrums(fresh.map((m) => ({ sample: m.id, name: m.name })), zones.map((x) => x.lo));
        setZones(`Add ${fresh.length} sample(s)`, (zs) => [...zs, ...res.zones].sort((a, b) => a.lo - b.lo || a.vlo - b.vlo));
        setReport(res.notes);
      } else {
        setBusy('Finding root notes…');
        const inputs: MapInput[] = [];
        const cents = new Map<string, number>();
        for (const m of fresh) {
          let detected: number | undefined;
          if (rootFromName(m.name, middleC) === null && m.root === undefined) {
            const buf = await loadSample(m.id);
            const g = buf ? detectRoot(buf.getChannelData(0), buf.sampleRate) : null;
            if (g) { detected = g.midi; cents.set(m.id, g.cents); }
          } else if (m.root !== undefined && m.fine) cents.set(m.id, m.fine);
          inputs.push({ sample: m.id, name: m.name, ...(m.root !== undefined ? { fileRoot: m.root } : {}), ...(detected !== undefined ? { detected } : {}), ...(m.loop ? { loop: m.loop } : {}) });
        }
        const res = respread(zones, inputs, middleC);
        // samples found slightly sharp or flat play in tune
        const tuned = res.zones.map((x) => (cents.has(x.sample) && x.tune === undefined && cents.get(x.sample) ? { ...x, tune: -cents.get(x.sample)! } : x));
        setZones(`Add ${fresh.length} sample(s)`, () => tuned);
        setReport(res.notes);
      }
    } catch (e) { toast((e as Error).message, 'error'); }
    finally { setBusy(''); }
  };

  const relink = async (list: FileList) => {
    const old = relinkId.current;
    const f = list[0];
    if (!f || !old) return;
    const { added, failed } = await importSampleFiles(await readFiles([f]));
    if (!added.length) { toast(failed[0] ?? 'Could not read that file.', 'error'); return; }
    const m = added[0];
    setZones('Relink sample', (zs) => zs.map((x) => (x.sample === old ? { ...x, sample: m.id, name: m.name } : x)));
    toast(`Relinked to ${m.name}`, 'ok');
  };

  const detect = async () => {
    if (!z) return;
    const buf = await loadSample(z.sample);
    const g = buf ? detectRoot(buf.getChannelData(0), buf.sampleRate) : null;
    if (!g) { toast('No clear pitch found in this sample (it may be unpitched or too short).', 'info'); return; }
    setZone(zi, { root: g.midi, tune: g.cents ? -g.cents : undefined });
    toast(`Detected ${noteLabel(g.midi, middleC)} ${g.cents >= 0 ? '+' : ''}${g.cents} cents (${Math.round(g.confidence * 100)}% of frames agree). Use Auto-map to re-spread the keys.`, 'ok');
  };

  const playZone = (x: SampleZone) => {
    const dur = metas.get(x.sample)?.duration ?? 2;
    const solo: Track = { ...t, kind: 'instrument', patch: { ...t.patch!, zones: [{ ...x, lo: 0, hi: 127, vlo: 1, vhi: 127 }] } };
    void studioEngine.audition(solo, { notes: [{ t: 0, p: x.root, d: Math.min(12, dur / 0.6 + 0.2), v: (x.vlo + x.vhi) / 254 }] }, project);
  };

  const setMC = (v: 3 | 4) => { setMiddleC(v); try { localStorage.setItem('swarasense-middle-c', String(v)); } catch { /* private mode */ } };

  return (
    <section className="st-ie-card st-ie-wide st-se">
      <h4>{drums ? 'Sampled drum kit' : 'Sampler zones'} <span className="muted">· {zones.length} zone{zones.length === 1 ? '' : 's'} · {new Set(zones.map((x) => x.sample)).size} sample(s)</span></h4>
      <div className="st-row-btns">
        <button className="st-mini" disabled={!!busy} onClick={() => fileIn.current?.click()} title={drums ? 'Add WAV / OGG / FLAC / MP3 files; pads are chosen from the file names (kick, snare, hat…)' : 'Add WAV / OGG / FLAC / MP3 files; root notes come from the file names, WAV metadata or pitch detection'}>
          <FilePlus2 size={13} /> Add samples…
        </button>
        {!drums && <button className="st-mini" disabled={zones.length < 2} onClick={() => setZones('Auto-map zones', (zs) => respread(zs).zones)} title="Spread the zones over the keyboard from their root notes again (velocity layers and round robins come from the file names); per-zone settings are kept"><Wand2 size={13} /> Auto-map keys</button>}
        {!drums && (
          <label className="st-inline" title="Which octave number your files call middle C (MIDI 60): C4 (most software) or C3 (Yamaha, FL Studio, Ableton)">
            Middle C is <select value={middleC} onChange={(e) => setMC(Number(e.target.value) as 3 | 4)}><option value={4}>C4</option><option value={3}>C3</option></select>
          </label>
        )}
        {busy && <span className="muted">{busy}</span>}
        <input ref={fileIn} type="file" multiple accept={SAMPLE_ACCEPT} hidden onChange={(e) => { if (e.target.files?.length) void add(e.target.files); e.target.value = ''; }} />
        <input ref={relinkIn} type="file" accept={SAMPLE_ACCEPT} hidden onChange={(e) => { if (e.target.files?.length) void relink(e.target.files); e.target.value = ''; }} />
      </div>

      {missing.length > 0 && (
        <div className="st-se-missing" role="alert">
          <AlertTriangle size={14} /> {missing.length} sample(s) are not on this device, so their zones are silent. Relink each to a file, or install the sound pack that has them.
          {missing.map((id) => (
            <button key={id} className="st-mini" onClick={() => { relinkId.current = id; relinkIn.current?.click(); }}>
              <Link2 size={12} /> Relink {zones.find((x) => x.sample === id)?.name ?? id}
            </button>
          ))}
        </div>
      )}

      {report.length > 0 && (
        <div className="st-se-report">
          <b>Mapped:</b> {report.map((r, i) => <span key={i} className={r.how === 'guess' ? 'st-err' : ''}>{r.name}: {drums ? `note ${r.root}` : noteLabel(r.root, middleC)} ({HOW[r.how]})</span>)}
          <button className="st-mini" onClick={() => setReport([])}>OK</button>
        </div>
      )}

      {zones.length === 0
        ? <p className="muted">No samples yet. Add audio files you recorded or have the right to use{drums ? ': name them kick, snare, hat… to land on the right pads.' : '. Files named with a note (Piano_C4.wav, Bass-A#1.wav) are mapped to that note.'}</p>
        : (
          <>
            <KeyMap zones={zones} sel={zi} onSel={setSel} middleC={middleC} />
            <div className="st-se-body">
              <div className="st-se-list" role="listbox" aria-label="Zones">
                {zones.map((x, i) => (
                  <div key={i} role="option" aria-selected={i === zi} className={`st-se-zone ${i === zi ? 'sel' : ''} ${metas.has(x.sample) || !ready ? '' : 'missing'}`} onClick={() => setSel(i)}>
                    <i style={{ background: COLORS[i % COLORS.length] }} />
                    <span className="st-se-name" title={x.name}>{x.name}</span>
                    <span className="muted">{drums ? (x.pad ?? `note ${x.lo}`) : `${noteLabel(x.lo, middleC)}–${noteLabel(x.hi, middleC)}`}{x.vlo > 1 || x.vhi < 127 ? ` · v${x.vlo}–${x.vhi}` : ''}</span>
                    <button className="st-mini icon" title="Play this zone" onClick={(e) => { e.stopPropagation(); playZone(x); }}><Play size={12} /></button>
                    <button className="st-mini icon" title="Remove this zone (the sample stays in the library)" onClick={(e) => { e.stopPropagation(); setZones('Remove zone', (zs) => zs.filter((_, k) => k !== i)); setSel(Math.max(0, i - 1)); }}><Trash2 size={12} /></button>
                  </div>
                ))}
              </div>
              {z && <ZoneDetail key={`${zi}-${z.sample}`} z={z} meta={metas.get(z.sample)} drums={drums} middleC={middleC} onChange={(c, merge) => setZone(zi, c, merge)} onDetect={() => void detect()} onPlay={() => playZone(z)} />}
            </div>
          </>
        )}
    </section>
  );
}

function KeyMap({ zones, sel, onSel, middleC }: { zones: readonly SampleZone[]; sel: number; onSel: (i: number) => void; middleC: 3 | 4 }) {
  const black = [1, 3, 6, 8, 10];
  return (
    <div className="st-se-map">
      <svg viewBox="0 0 128 64" preserveAspectRatio="none" aria-label="Key and velocity map: keys left to right, velocity bottom to top">
        {Array.from({ length: 128 }, (_, k) => black.includes(k % 12) ? <rect key={k} x={k} y={0} width={1} height={64} className="st-se-black" /> : null)}
        {Array.from({ length: 11 }, (_, o) => <line key={o} x1={o * 12} x2={o * 12} y1={0} y2={64} className="st-se-oct" />)}
        {zones.map((z, i) => (
          <rect key={i} x={z.lo} width={z.hi - z.lo + 1} y={(127 - z.vhi) / 2} height={(z.vhi - z.vlo + 1) / 2} rx={0.4}
            className={`st-se-z ${i === sel ? 'sel' : ''}`} style={{ fill: COLORS[i % COLORS.length] }} onClick={() => onSel(i)}>
            <title>{`${z.name}: keys ${z.lo}–${z.hi}, velocity ${z.vlo}–${z.vhi}, root ${z.root}`}</title>
          </rect>
        ))}
        {zones.map((z, i) => <rect key={`r${i}`} x={z.root + 0.3} width={0.4} y={61} height={3} className="st-se-root" />)}
      </svg>
      <div className="st-se-oct-labels">
        {Array.from({ length: 11 }, (_, o) => <span key={o} style={{ left: `${(o * 12 / 128) * 100}%` }}>{noteLabel(o * 12, middleC)}</span>)}
      </div>
    </div>
  );
}

function ZoneDetail({ z, meta, drums, middleC, onChange, onDetect, onPlay }: {
  z: SampleZone; meta: SampleMeta | undefined; drums: boolean; middleC: 3 | 4;
  onChange: (c: Partial<SampleZone>, merge?: string) => void; onDetect: () => void; onPlay: () => void;
}) {
  const buf = useBuffer(z.sample);
  const dur = buf?.duration ?? meta?.duration ?? 0;
  const span = zoneSpan(z, dur || 1);
  const num = (v: string, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : undefined; };
  const field = (label: string, key: keyof SampleZone, lo: number, hi: number, step: number, value: number, title?: string) => (
    <label className="st-inline" title={title}>
      {label} <input type="number" min={lo} max={hi} step={step} value={Number(value.toFixed(4))} onChange={(e) => { const n = num(e.target.value, lo, hi); if (n !== undefined) onChange({ [key]: n } as Partial<SampleZone>, String(key)); }} />
    </label>
  );
  const check = (label: string, on: boolean, change: Partial<SampleZone>, off: Partial<SampleZone>, title: string) => (
    <label className="st-inline st-check" title={title}><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked ? change : off)} /> {label}</label>
  );
  return (
    <div className="st-se-detail">
      <div className="st-se-dhead">
        <b title={z.sample}>{z.name}</b>
        <span className="muted">{meta ? `${fmtSecs(meta.duration)} · ${meta.sampleRate / 1000} kHz · ${meta.channels === 1 ? 'mono' : 'stereo'}${meta.license ? ` · ${meta.license}` : ''}` : 'sample missing on this device'}</span>
        <button className="st-mini" onClick={onPlay} disabled={!meta}><Play size={12} /> Play</button>
        {!drums && <button className="st-mini" onClick={onDetect} disabled={!meta} title="Find the root note by pitch detection (YIN)"><Crosshair size={12} /> Detect root</button>}
      </div>
      <Wave buf={buf} z={z} span={span} dur={dur} onChange={onChange} />
      <div className="st-se-fields">
        {field('Root', 'root', 0, 127, 1, z.root, `Recorded pitch of the sample (${noteLabel(z.root, middleC)})`)}
        <span className="muted">{noteLabel(z.root, middleC)}</span>
        {field('Keys', 'lo', 0, 127, 1, z.lo, 'Lowest key')}
        {field('to', 'hi', 0, 127, 1, z.hi, 'Highest key')}
        {field('Velocity', 'vlo', 1, 127, 1, z.vlo, 'Softest velocity that plays this zone')}
        {field('to', 'vhi', 1, 127, 1, z.vhi, 'Hardest velocity that plays this zone')}
        {field('Tune (cents)', 'tune', -1200, 1200, 1, z.tune ?? 0)}
        {field('Gain (dB)', 'gain', -60, 24, 0.5, z.gain ?? 0)}
        {field('Pan', 'pan', -1, 1, 0.05, z.pan ?? 0)}
      </div>
      <div className="st-se-fields">
        {field('Start (s)', 'start', 0, Math.max(0, dur), 0.001, span.start, 'Playback starts here')}
        {field('End (s)', 'end', 0, Math.max(0, dur), 0.001, span.end, 'Playback stops here')}
        {check('Loop', !!z.loop, { loop: true, loopStart: z.loopStart ?? span.start, loopEnd: z.loopEnd ?? span.end }, { loop: undefined }, 'Repeat between the loop points while the note is held')}
        {z.loop && field('Loop start', 'loopStart', 0, Math.max(0, dur), 0.001, z.loopStart ?? span.start)}
        {z.loop && field('Loop end', 'loopEnd', 0, Math.max(0, dur), 0.001, z.loopEnd ?? span.end)}
        {check('Pitch tracking', z.track !== false, { track: undefined }, { track: false }, 'Off: every key plays the sample at its recorded pitch')}
        {check('Normalise', !!z.normalize, { normalize: true }, { normalize: undefined }, 'Raise the sample so its peak reaches full scale (at most +24 dB)')}
        {check('Mono', !!z.mono, { mono: true }, { mono: undefined }, 'Mix a stereo sample down to mono')}
        <label className="st-inline" title="Zones in the same choke group cut each other off (open and closed hi-hat)">Choke group
          <input type="text" size={5} value={z.choke ?? ''} onChange={(e) => onChange({ choke: e.target.value.trim().slice(0, 16) || undefined }, 'choke')} />
        </label>
        {drums && (
          <label className="st-inline" title="Drum hit name this zone answers to (kick, snare, hat, ohat, tom_hi, crash, thom, tha…)">Pad
            <input type="text" size={8} value={z.pad ?? ''} onChange={(e) => onChange({ pad: e.target.value.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24) || undefined }, 'pad')} />
          </label>
        )}
      </div>
    </div>
  );
}

type Marker = 'start' | 'end' | 'loopStart' | 'loopEnd';

function Wave({ buf, z, span, dur, onChange }: { buf: AudioBuffer | null; z: SampleZone; span: ReturnType<typeof zoneSpan>; dur: number; onChange: (c: Partial<SampleZone>, merge?: string) => void }) {
  const W = 800;
  const peaks = useMemo(() => (buf ? peaksOf(buf, W) : null), [buf]);
  const drag = useRef<Marker | null>(null);
  const x = (sec: number) => (dur > 0 ? (sec / dur) * W : 0);
  const marks: [Marker, number][] = [['start', span.start], ['end', span.end]];
  if (z.loop) marks.push(['loopStart', z.loopStart ?? span.start], ['loopEnd', z.loopEnd ?? span.end]);
  const secAt = (e: RPE<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(dur, ((e.clientX - r.left) / r.width) * dur));
  };
  const down = (e: RPE<SVGSVGElement>) => {
    if (!dur) return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best: Marker | null = null, d = 14;
    for (const [m, s] of marks) if (Math.abs(x(s) - px) < d) { d = Math.abs(x(s) - px); best = m; }
    if (!best) return;
    drag.current = best;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: RPE<SVGSVGElement>) => {
    const m = drag.current;
    if (!m) return;
    const s = Number(secAt(e).toFixed(4));
    const ls = z.loopStart ?? span.start, le = z.loopEnd ?? span.end;
    if (m === 'start') onChange({ start: Math.min(s, span.end - 0.005) }, 'wstart');
    else if (m === 'end') onChange({ end: Math.max(s, span.start + 0.005) }, 'wend');
    else if (m === 'loopStart') onChange({ loopStart: Math.min(s, le - 0.002) }, 'wls');
    else onChange({ loopEnd: Math.max(s, ls + 0.002) }, 'wle');
  };
  return (
    <svg className="st-se-wave" viewBox={`0 0 ${W} 100`} preserveAspectRatio="none" onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }}
      aria-label="Waveform: drag the start, end and loop markers">
      {peaks
        ? <polygon points={[...peaks.map(([, hi], i) => `${i},${50 - hi * 48}`), ...peaks.map((_, i) => { const c = peaks.length - 1 - i; return `${c},${50 - peaks[c][0] * 48}`; })].join(' ')} />
        : <text x={W / 2} y={54} textAnchor="middle" className="st-se-wtext">{dur ? 'Loading…' : 'Sample not on this device'}</text>}
      <rect x={0} width={x(span.start)} y={0} height={100} className="st-se-cut" />
      <rect x={x(span.end)} width={Math.max(0, W - x(span.end))} y={0} height={100} className="st-se-cut" />
      {span.loop && <rect x={x(span.loop[0])} width={Math.max(0.5, x(span.loop[1]) - x(span.loop[0]))} y={0} height={100} className="st-se-loop" />}
      {marks.map(([m, s]) => <line key={m} x1={x(s)} x2={x(s)} y1={0} y2={100} className={`st-se-mark ${m.startsWith('loop') ? 'loop' : ''}`}><title>{`${m}: ${s.toFixed(3)} s`}</title></line>)}
    </svg>
  );
}
