// Real-time player with a look-ahead scheduler, looping and seeking.
import type { Song } from '../generate/types';
import { applyMix, buildEvents, createGraph, scheduleEvent, type Ev, type Graph } from './graph';
import { unlockAudio } from './context';

type Listener = () => void;

export class Player {
  private ctx: AudioContext | null = null;
  private graph: Graph | null = null;
  private song: Song | null = null;
  private events: Ev[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private cursor = 0; // next event index
  private segBeat = 0; // beat at segTime
  private segTime = 0;
  private segments: { beat: number; time: number }[] = [];
  private pausedBeat = 0;
  playing = false;
  loop: { start: number; end: number } | null = null;
  private listeners = new Set<Listener>();
  masterVolume = 0.9;

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() { for (const f of this.listeners) f(); }

  get loaded(): Song | null { return this.song; }

  get analyser(): AnalyserNode | null { return this.graph?.analyser ?? null; }

  load(song: Song, keepPosition = false): void {
    const wasPlaying = this.playing;
    const pos = this.position;
    if (wasPlaying) this.halt();
    this.song = song;
    this.events = buildEvents(song);
    this.pausedBeat = keepPosition ? Math.min(pos, song.lengthBeats) : 0;
    if (this.loop && (this.loop.end > song.lengthBeats || this.loop.start >= song.lengthBeats)) this.loop = null;
    if (wasPlaying && keepPosition) void this.play(this.pausedBeat);
    this.emit();
  }

  /** Update mix live (volumes, mute, solo, pan, reverb send). */
  updateMix(song: Song): void {
    this.song = song;
    if (this.graph) applyMix(this.graph, song.mix);
  }

  setVolume(v: number) {
    this.masterVolume = v;
    if (this.graph && this.ctx) this.graph.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }

  private beatToTime(beat: number): number {
    return this.segTime + ((beat - this.segBeat) * 60) / (this.song?.bpm ?? 120);
  }

  get position(): number {
    if (!this.playing || !this.ctx || !this.song) return this.pausedBeat;
    const now = this.ctx.currentTime;
    let seg = this.segments[0];
    for (const s of this.segments) if (s.time <= now) seg = s;
    if (!seg) return this.pausedBeat;
    return Math.max(0, seg.beat + ((now - seg.time) * this.song.bpm) / 60);
  }

  get seconds(): number {
    return this.song ? (this.position * 60) / this.song.bpm : 0;
  }

  async play(fromBeat?: number): Promise<void> {
    if (!this.song) return;
    this.ctx = await unlockAudio();
    if (this.playing) this.halt();
    const start = Math.max(0, Math.min(fromBeat ?? this.pausedBeat, this.song.lengthBeats - 0.01));
    this.graph = createGraph(this.ctx, this.song, this.ctx.destination, true);
    this.graph.master.gain.value = this.masterVolume;
    this.segBeat = start;
    this.segTime = this.ctx.currentTime + 0.08;
    this.segments = [{ beat: start, time: this.segTime }];
    this.cursor = this.events.findIndex((e) => e.t >= start - 1e-6);
    if (this.cursor < 0) this.cursor = this.events.length;
    this.playing = true;
    this.tick();
    this.timer = setInterval(() => this.tick(), 30);
    this.emit();
  }

  private tick() {
    if (!this.playing || !this.ctx || !this.song || !this.graph) return;
    const horizon = this.ctx.currentTime + 0.3;
    const song = this.song;
    const end = this.loop ? this.loop.end : song.lengthBeats;
    for (let guard = 0; guard < 4; guard++) {
      while (this.cursor < this.events.length) {
        const ev = this.events[this.cursor];
        if (ev.t >= end - 1e-6) break;
        const time = this.beatToTime(ev.t);
        if (time > horizon) return;
        if (time >= this.ctx.currentTime - 0.05) scheduleEvent(this.graph, song, ev, Math.max(time, this.ctx.currentTime));
        this.cursor++;
      }
      // reached the loop end or song end
      const endTime = this.beatToTime(end);
      if (this.loop) {
        if (endTime > horizon) return;
        this.segTime = endTime;
        this.segBeat = this.loop.start;
        this.segments.push({ beat: this.segBeat, time: this.segTime });
        if (this.segments.length > 8) this.segments.shift();
        this.cursor = this.events.findIndex((e) => e.t >= this.loop!.start - 1e-6);
        if (this.cursor < 0) this.cursor = this.events.length;
        continue;
      }
      if (this.ctx.currentTime > endTime + 2.5) {
        this.stop();
      }
      return;
    }
  }

  private halt() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.graph && this.ctx) {
      const g = this.graph;
      const now = this.ctx.currentTime;
      g.master.gain.cancelScheduledValues(now);
      g.master.gain.setValueAtTime(g.master.gain.value, now);
      g.master.gain.linearRampToValueAtTime(0, now + 0.04);
      setTimeout(() => g.disconnect(), 80);
    }
    this.graph = null;
    this.playing = false;
  }

  pause(): void {
    if (!this.playing) return;
    this.pausedBeat = this.position;
    this.halt();
    this.emit();
  }

  stop(): void {
    this.halt();
    this.pausedBeat = this.loop ? this.loop.start : 0;
    this.emit();
  }

  seek(beat: number): void {
    const b = Math.max(0, Math.min(beat, (this.song?.lengthBeats ?? 0)));
    if (this.playing) void this.play(b);
    else { this.pausedBeat = b; this.emit(); }
  }

  setLoop(loop: { start: number; end: number } | null): void {
    this.loop = loop;
    if (this.playing) void this.play(loop ? loop.start : this.position);
    else if (loop) this.pausedBeat = loop.start;
    this.emit();
  }
}

export const player = new Player();
