// Canvas/HTML charts: waveform with region selection, swara histogram, pitch contour, song timeline, tala.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Raga } from '../theory/ragas';
import { labelFor } from '../theory/ragas';
import { swaraText, type Script } from '../theory/swaras';
import type { Section, Song } from '../generate/types';
import { SECTION_COLORS } from '../generate/types';
import { player } from '../engine/player';
import type { Tala } from '../generate/rhythm';

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
}

function useCanvas(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, deps: unknown[]) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const redraw = useCallback(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    drawRef.current(ctx, w, h);
  }, []);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ro = new ResizeObserver(() => redraw());
    ro.observe(c);
    const mo = new MutationObserver(() => redraw());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [redraw]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { redraw(); }, deps);
  return ref;
}

/** Re-renders while the player runs; returns the current beat. */
export function usePlayhead(): number {
  const [pos, setPos] = useState(player.position);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      setPos(player.position);
      if (player.playing) raf = requestAnimationFrame(loop);
    };
    const off = player.onChange(() => {
      cancelAnimationFrame(raf);
      loop();
    });
    loop();
    return () => { off(); cancelAnimationFrame(raf); };
  }, []);
  return pos;
}

export function Waveform({ peaks, duration, region, onRegion, playhead }: { peaks: number[]; duration: number; region: [number, number] | null; onRegion: (r: [number, number] | null) => void; playhead?: number | null }) {
  const drag = useRef<{ mode: 'new' | 'a' | 'b'; x0: number } | null>(null);
  const ref = useCanvas((ctx, w, h) => {
    const ink = cssVar('--ink2');
    const teal = cssVar('--teal');
    const gold = cssVar('--gold');
    const n = peaks.length || 1;
    const bw = w / n;
    ctx.fillStyle = ink;
    ctx.globalAlpha = 0.45;
    for (let i = 0; i < peaks.length; i++) {
      const v = peaks[i] * (h * 0.46);
      ctx.fillRect(i * bw, h / 2 - v, Math.max(1, bw - 0.5), v * 2);
    }
    ctx.globalAlpha = 1;
    if (region && duration) {
      const x0 = (region[0] / duration) * w, x1 = (region[1] / duration) * w;
      ctx.fillStyle = teal;
      ctx.globalAlpha = 0.16;
      ctx.fillRect(x0, 0, x1 - x0, h);
      ctx.globalAlpha = 1;
      ctx.fillStyle = teal;
      for (let i = Math.floor(x0 / bw); i < Math.min(peaks.length, Math.ceil(x1 / bw)); i++) {
        const v = peaks[i] * (h * 0.46);
        ctx.fillRect(i * bw, h / 2 - v, Math.max(1, bw - 0.5), v * 2);
      }
      ctx.fillStyle = gold;
      ctx.fillRect(x0 - 1.5, 0, 3, h);
      ctx.fillRect(x1 - 1.5, 0, 3, h);
    }
    if (playhead != null && duration) {
      ctx.fillStyle = cssVar('--rose');
      ctx.fillRect((playhead / duration) * w - 1, 0, 2, h);
    }
  }, [peaks, duration, region, playhead]);

  const toSec = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return Math.max(0, Math.min(duration, ((e.clientX - r.left) / r.width) * duration));
  };
  const onDown = (e: React.PointerEvent) => {
    if (!duration) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const s = toSec(e);
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const px = (sec: number) => (sec / duration) * r.width;
    if (region && Math.abs(px(region[0]) - px(s)) < 14) drag.current = { mode: 'a', x0: s };
    else if (region && Math.abs(px(region[1]) - px(s)) < 14) drag.current = { mode: 'b', x0: s };
    else drag.current = { mode: 'new', x0: s };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const s = toSec(e);
    if (d.mode === 'new') { if (Math.abs(s - d.x0) > 0.3) onRegion([Math.min(s, d.x0), Math.max(s, d.x0)]); }
    else if (region) onRegion(d.mode === 'a' ? [Math.min(s, region[1] - 2), region[1]] : [region[0], Math.max(s, region[0] + 2)]);
  };
  const onUp = () => {
    if (region && region[1] - region[0] < 2) onRegion(null);
    drag.current = null;
  };
  return (
    <div className="fig wave" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onDoubleClick={() => onRegion(null)} role="slider" aria-label="Select the part of the song to analyse" aria-valuetext={region ? `${region[0].toFixed(1)}s to ${region[1].toFixed(1)}s` : 'whole song'}>
      <canvas ref={ref} />
    </div>
  );
}

export function Histogram({ profile, raga, script }: { profile: number[]; raga: Raga | null; script: Script }) {
  const notes = new Set(raga?.notes ?? []);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, minmax(0,1fr))', gap: 4, alignItems: 'end', height: 150 }} aria-label="How much each swara was heard">
      {profile.map((v, pc) => (
        <div key={pc} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }}>
          <div title={`${Math.round(v * 100)}%`} style={{ width: '100%', maxWidth: 34, height: `${Math.max(2, v * 110)}px`, borderRadius: 6, background: pc === 0 ? 'var(--gold)' : notes.has(pc) ? 'var(--teal)' : 'var(--ink2)', opacity: notes.has(pc) || pc === 0 ? 1 : 0.35 }} />
          <span style={{ fontSize: 12, fontFamily: 'var(--display)', fontWeight: 700, color: notes.has(pc) ? 'var(--ink)' : 'var(--ink2)' }}>{swaraText(labelFor(raga, pc), script, true)}</span>
        </div>
      ))}
    </div>
  );
}

export function Contour({ t, c, tonicCents, raga, script, height = 220 }: { t: number[]; c: number[]; tonicCents: number; raga: Raga | null; script: Script; height?: number }) {
  // tonicCents: MIDI-cents of madhya Sa (chosen near the melody median)
  const ref = useCanvas((ctx, w, h) => {
    const lo = -700, hi = 1900;
    const y = (rel: number) => h - 8 - ((rel - lo) / (hi - lo)) * (h - 16);
    const left = 34;
    ctx.font = `600 11px ${cssVar('--display') || 'sans-serif'}`;
    ctx.textBaseline = 'middle';
    const notes = raga ? raga.notes : [0, 2, 4, 5, 7, 9, 11];
    for (let oct = -1; oct <= 1; oct++) {
      for (const pc of notes) {
        const rel = (pc + oct * 12) * 100;
        if (rel < lo || rel > hi) continue;
        const yy = y(rel);
        ctx.strokeStyle = pc === 0 ? cssVar('--gold') : cssVar('--line');
        ctx.lineWidth = pc === 0 ? 1.5 : 1;
        ctx.beginPath(); ctx.moveTo(left, yy); ctx.lineTo(w, yy); ctx.stroke();
        ctx.fillStyle = pc === 0 ? cssVar('--gold') : cssVar('--ink2');
        const lbl = swaraText(labelFor(raga, pc), script, false) + (oct > 0 ? '′' : oct < 0 ? '.' : '');
        ctx.fillText(lbl, 4, yy);
      }
    }
    if (!t.length) return;
    const t0 = t[0], t1 = t[t.length - 1] || 1;
    const x = (s: number) => left + ((s - t0) / Math.max(0.001, t1 - t0)) * (w - left - 4);
    ctx.strokeStyle = cssVar('--teal');
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i < t.length; i++) {
      const v = c[i];
      if (!Number.isFinite(v)) { pen = false; continue; }
      let rel = v - tonicCents;
      while (rel > hi) rel -= 1200;
      while (rel < lo) rel += 1200;
      const xx = x(t[i]), yy = y(rel);
      if (!pen) { ctx.moveTo(xx, yy); pen = true; } else ctx.lineTo(xx, yy);
    }
    ctx.stroke();
  }, [t, c, tonicCents, raga, script]);
  return <div className="fig" style={{ height }}><canvas ref={ref} aria-label="Melody pitch over time against the raga's swaras" /></div>;
}

export function Timeline({ song, position, onSeek, onSection, loop }: { song: Song; position: number; onSeek: (beat: number) => void; onSection: (s: Section) => void; loop: { start: number; end: number } | null }) {
  const ref = useCanvas((ctx, w, h) => {
    const L = song.lengthBeats || 1;
    const x = (b: number) => (b / L) * w;
    const band = 28;
    ctx.font = `600 12px sans-serif`;
    ctx.textBaseline = 'middle';
    for (const s of song.sections) {
      ctx.fillStyle = SECTION_COLORS[s.kind] ?? '#888';
      ctx.globalAlpha = 0.9;
      ctx.fillRect(x(s.start) + 1, 2, Math.max(1, x(s.end) - x(s.start) - 2), band - 4);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff';
      const label = s.name;
      if (x(s.end) - x(s.start) > 40) ctx.fillText(label, x(s.start) + 6, band / 2, x(s.end) - x(s.start) - 10);
    }
    if (loop) {
      ctx.fillStyle = cssVar('--gold');
      ctx.globalAlpha = 0.14;
      ctx.fillRect(x(loop.start), band, x(loop.end) - x(loop.start), h - band);
      ctx.globalAlpha = 1;
    }
    // notes: lead (strong) + counter (light)
    const lo = -10, hi = 22;
    const top = band + 6, bottom = h - 22;
    const y = (p: number) => bottom - ((Math.max(lo, Math.min(hi, p)) - lo) / (hi - lo)) * (bottom - top);
    for (const tr of song.tracks) {
      if (tr.id !== 'lead' && tr.id !== 'counter') continue;
      ctx.fillStyle = tr.id === 'lead' ? cssVar('--brand') : cssVar('--teal');
      ctx.globalAlpha = tr.id === 'lead' ? 0.95 : 0.55;
      for (const n of tr.notes) ctx.fillRect(x(n.t), y(n.p) - 1.5, Math.max(1.5, x(n.d) - 0.5), 3);
    }
    ctx.globalAlpha = 1;
    // percussion density
    ctx.fillStyle = cssVar('--ink2');
    ctx.globalAlpha = 0.5;
    for (const hit of song.hits) ctx.fillRect(x(hit.t), h - 14 + (1 - hit.v) * 8, 1, 4 + hit.v * 6);
    ctx.globalAlpha = 1;
    ctx.fillStyle = cssVar('--rose');
    ctx.fillRect(x(position) - 1, 0, 2, h);
  }, [song, position, loop]);
  const click = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const beat = ((e.clientX - r.left) / r.width) * song.lengthBeats;
    if (e.clientY - r.top < 28) {
      const s = song.sections.find((x) => beat >= x.start && beat < x.end);
      if (s) return onSection(s);
    }
    onSeek(beat);
  };
  return <div className="fig timeline" onClick={click} title="Tap to seek · tap a section name to loop it"><canvas ref={ref} /></div>;
}

export function TalaView({ tala, beat }: { tala: Tala; beat: number | null }) {
  const cur = beat == null ? -1 : Math.floor(beat) % tala.beats;
  const sym: Record<string, string> = { clap: '●', wave: '〜', f1: '1', f2: '2', f3: '3', f4: '4', '-': '·' };
  return (
    <div className="tala" aria-label={`${tala.name} tala`}>
      {tala.angas.map((a, i) => (
        <span key={i} className={i === cur ? 'on' : ''} title={a === '-' ? 'count' : a}>{a === 'clap' ? '●' : sym[a]}</span>
      ))}
    </div>
  );
}
