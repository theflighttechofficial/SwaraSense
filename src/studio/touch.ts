// The sound of the play surface (Phase 17, FEATURES.md F17.5). TouchPlayer plays fingers on one track's instrument, each
// with a pitch and a vibrato of its own, and keeps what each of them did (surface.ts makes notes of it). It is told
// every moment in seconds of the audio clock, so that it also works in an offline render. TouchStage gives it a place to
// sound: the track's strip in the song while that plays, otherwise a small graph of its own.
import { audioContext, unlockAudio } from '../engine/context';
import { midiToHz } from '../theory/swaras';
import { autoValue } from './compile';
import { applyMixToGraph, buildGraph, graphShape, studioEngine, type StudioGraph } from './engine';
import { samples } from './instruments/cache';
import { isLegacyEngine, resolvePatch, trackSpecs, TrackHost, type Hand, type HostEnv } from './instruments/host';
import { patchSamples } from './instruments/sampler';
import { loadSample } from './library/sampleStore';
import type { AutoPoint, Patch, Project, Track } from './model';
import { cutTouch, steer, type Spot, type Touch } from './surface';
import { tempoOf } from './tempo';

/** The shortest a note can be (seconds): a tap is heard, however quick. */
const SHORTEST = 0.04;
/** A finger that is followed bends the note this fast: the time between two looks at it, within limits (seconds). */
const FOLLOW: [number, number] = [0.006, 0.02];

/** Whether a slide can bend a sound. The 1.4.0 voices play each note at one pitch. */
export const canBend = (t: Pick<Track, 'patch' | 'kind' | 'instrument'>) => !isLegacyEngine(resolvePatch(t).engine);

/** Whether the mod wheel, and so moving a finger up and down, does something to a sound. */
export function hasVibrato(p: Patch | undefined): boolean {
  if (!p) return false;
  if (p.engine === 'bowed' || p.engine === 'wind') return true;
  const on = (k: string) => Number(p.params[k] ?? 0) !== 0;
  return p.engine === 'synth' && (on('lfo1.modwheel') || on('lfo2.modwheel') || [1, 2, 3, 4].some((i) => p.params[`m${i}.src`] === 'mod' && on(`m${i}.amt`)));
}

/**
 * Makes the samples of rendered instruments that a surface needs, and loads the user's own: every note and pad on it, at
 * each of the strengths, those of the first one first.
 */
export async function prepareTouch(p: Pick<Project, 'tonicMidi'>, t: Pick<Track, 'patch' | 'kind' | 'instrument'>, on: { notes: number[]; pads: string[] }, strengths: number[], progress?: (done: number, total: number) => void, signal?: { cancelled: boolean }): Promise<void> {
  if (t.patch?.engine === 'sampler') await Promise.all(patchSamples(t.patch).map((id) => loadSample(id).catch(() => null)));
  if (signal?.cancelled) return;
  const all = (v: number) => ({
    ...t, regions: [{ id: 'hand', name: '', start: 0, length: on.notes.length + 1, notes: on.notes.map((n, i) => ({ t: i, d: 1, p: n, v })), hits: on.pads.map((s) => ({ t: 0, s, v })) }],
  });
  await samples.ensure(strengths.flatMap((v) => trackSpecs(all(v), midiToHz(p.tonicMidi))), progress, signal);
}

interface Finger {
  spot: Spot;
  touch: Touch;
  /** the pitch its note began at: bends are measured from there */
  base: number;
  hand: Hand & { bend?: ConstantSourceNode; mod?: ConstantSourceNode };
  /** when it last moved, sideways and up or down */
  moved: number;
  swayed: number;
}

export class TouchPlayer {
  /** a finger that slides to another swara plays it as a new note instead of bending */
  steps: boolean;
  private readonly host: TrackHost;
  private readonly env: HostEnv;
  private readonly bends: boolean;
  /** it plays one note at a time, the finger that came down last */
  private readonly mono: boolean;
  /** fingers that are down, in the order they came */
  private readonly down = new Map<number, Finger>();
  private readonly done: (t: Touch) => void;

  constructor(track: Pick<Track, 'patch' | 'kind' | 'instrument'>, env: Omit<HostEnv, 'gate'>, done: (t: Touch) => void, steps = false) {
    this.env = { ...env, gate: true };
    this.host = new TrackHost(track, this.env);
    this.bends = canBend(track);
    this.mono = Number(track.patch?.params.mono ?? 0) > 0;
    this.done = done;
    this.steps = steps || !this.bends;
  }

  /** A finger comes down near `spot`, at pitch `m` (MIDI, tuned), with velocity `v`. */
  press(id: number, spot: Spot, m: number, v: number, t: number): void {
    this.lift(id, t);
    this.begin(id, spot, this.steps ? spot.m : m, v, t);
  }

  /** It goes to pitch `m`, near `spot`: over `sec` seconds, or as fast as the finger itself. */
  slide(id: number, spot: Spot, m: number, t: number, sec?: number): void {
    const f = this.down.get(id);
    if (!f) return;
    if (this.steps) {
      if (spot.p === f.spot.p) return;
      this.down.delete(id);
      this.begin(id, spot, spot.m, f.touch.v, t);
      this.finish(f, t);
      return;
    }
    f.spot = spot;
    const { path } = f.touch, last = f.moved;
    f.moved = t;
    if (Math.abs(path[path.length - 1].v - m) < 1e-4) return;
    f.hand.moved = m - f.base;
    this.ride(f.hand.bend, steer(path, t, m, sec ?? Math.max(FOLLOW[0], Math.min(FOLLOW[1], t - last))), (p) => (p - f.base) * 100);
  }

  /** Vibrato, 0 to 1. */
  sway(id: number, x: number, t: number): void {
    const f = this.down.get(id);
    if (!f || (!f.touch.mod && x < 0.02)) return;
    const mod = (f.touch.mod ??= [{ t: f.touch.on, v: 0 }]), last = f.swayed;
    f.swayed = t;
    if (Math.abs(mod[mod.length - 1].v - x) < 0.005) return;
    this.ride(f.hand.mod, steer(mod, t, x, Math.max(FOLLOW[0], Math.min(FOLLOW[1], t - last))), (v) => v);
  }

  lift(id: number, t: number): void {
    const f = this.down.get(id);
    if (!f) return;
    const newest = [...this.down.keys()].pop() === id;
    this.down.delete(id);
    // the finger that came before it is heard again, before this one is let go, so that the sound goes over from one to the other
    const before = this.mono && newest ? [...this.down.values()].pop() : undefined;
    if (before) this.strike(before, t);
    this.finish(f, t);
  }

  liftAll(t: number): void { for (const f of this.down.values()) this.finish(f, t); this.down.clear(); }

  /** A drum pad. */
  hit(pad: string, v: number, t: number): void {
    this.host.hit({ t: 0, s: pad, v }, t);
    this.done({ on: t, off: t + SHORTEST, v, path: [], pad });
  }

  /** What still sounds rings out. */
  retire(): void { this.host.retire(); }

  dispose(): void { this.host.dispose(); }

  private begin(id: number, spot: Spot, m: number, v: number, t: number): void {
    const f: Finger = { spot, touch: { on: t, off: Infinity, v, path: [{ t, v: m }] }, base: m, hand: { moved: 0 }, moved: t, swayed: t };
    this.down.set(id, f);
    this.strike(f, t);
  }

  /** Starts a finger's note, at the pitch it has now. */
  private strike(f: Finger, t: number): void {
    const { path, mod } = f.touch, now = (pts: AutoPoint[]) => [{ t, v: autoValue(pts, t, 0) }, ...pts.filter((q) => q.t > t)];
    const from = now(path), base = from[0].v;
    f.base = base;
    f.hand = { moved: 0, ...(this.bends ? { bend: this.source(from, (p) => (p - base) * 100), mod: this.source(now(mod ?? []), (v) => v) } : {}) };
    this.host.press(f.hand, { t: 0, d: 1, p: f.spot.p, v: f.touch.v }, t, this.env.bpm ?? 120, (base - f.spot.p) * 100);
  }

  private finish(f: Finger, t: number): void {
    const off = Math.max(t, f.touch.on + SHORTEST);
    // the pitch stays where the finger left it while the sound dies away
    for (const [s, pts, of] of [[f.hand.bend, f.touch.path, (p: number) => (p - f.base) * 100], [f.hand.mod, f.touch.mod, (v: number) => v]] as const) {
      if (s && pts && pts[pts.length - 1].t > off) this.ride(s, [{ t: off, v: autoValue(pts, off, 0) }], of);
    }
    const silent = this.host.release(off, f.hand) + 0.1;
    f.hand.bend?.stop(silent);
    f.hand.mod?.stop(silent);
    this.done(cutTouch({ ...f.touch, off }, f.touch.on, off)!);
  }

  private source(pts: AutoPoint[], of: (v: number) => number): ConstantSourceNode {
    const s = this.env.ctx.createConstantSource();
    s.offset.value = of(pts[0].v);
    s.offset.setValueAtTime(of(pts[0].v), pts[0].t);
    for (const q of pts.slice(1)) s.offset.linearRampToValueAtTime(of(q.v), q.t);
    s.start();
    return s;
  }

  /** Steers a source anew from the first point on. Up to there it goes on in a straight line, as it was going. */
  private ride(s: ConstantSourceNode | undefined, pts: AutoPoint[], of: (v: number) => number): void {
    if (!s) return;
    s.offset.cancelScheduledValues(pts[0].t);
    for (const q of pts) s.offset.linearRampToValueAtTime(of(q.v), q.t);
  }
}

/** Seconds between a finger and its sound: enough for the first samples not to be late. */
const AHEAD = 0.003;

/** Fingers on a track of the open project. */
export class TouchStage {
  private own: StudioGraph | null = null;
  private at: { graph: StudioGraph; key: unknown[]; player: TouchPlayer } | null = null;
  /** the player each finger is down on: it stays there when the song starts under it */
  private readonly on = new Map<number, { player: TouchPlayer; late: number }>();
  private late = 0;
  private readonly done: (t: Touch) => void;

  constructor(done: (t: Touch) => void) { this.done = done; }

  /** Makes everything ready for the next touch: to be called after every edit and when the transport starts or stops. */
  ready(p: Project, t: Track, steps: boolean): void {
    let graph = studioEngine.playingGraph;
    if (!graph?.strips.has(t.id)) {
      // heard whatever is muted or soloed in the song
      const mix = { ...t.mix, mute: false, solo: true };
      const solo: Project = { ...p, buses: p.buses?.map((b) => ({ ...b, mute: false })), tracks: [{ ...t, mix, freeze: undefined, regions: [], automation: { volume: [], pan: [] } }] };
      if (this.own?.shape !== graphShape(solo)) {
        this.own?.dispose();
        const ctx = audioContext();
        this.own = buildGraph(ctx, solo, ctx.destination, { gate: true, assistant: false });
      } else applyMixToGraph(this.own!, solo);
      graph = this.own!;
    }
    const bpm = tempoOf(p).bpmAt(0), key = [t.patch, t.instrument, t.kind, p.tonicMidi, bpm], old = this.at;
    if (old?.graph === graph && old.key.every((x, i) => x === key[i])) { old.player.steps = steps || !canBend(t); return; }
    const player = new TouchPlayer(t, { ctx: graph.ctx, noise: graph.noise, dest: graph.strips.get(t.id)!.input, tonicHz: midiToHz(p.tonicMidi), bpm }, (x) => this.played(x), steps);
    this.at = { graph, key, player };
    if (!old) return;
    // fingers on a graph that is gone, or on a sound that was changed, are let go; on the surface's own graph they go on
    if (old.graph !== this.own || old.graph === graph) this.letGo(old.player);
    old.player.retire();
  }

  /** `lag` is how long ago the finger came down (seconds). */
  press(id: number, spot: Spot, m: number, v: number, lag = 0): void {
    if (!this.at) return;
    this.lift(id);
    const on = { player: this.at.player, late: AHEAD + lag };
    this.on.set(id, on);
    this.tell(on, (p, t) => p.press(id, spot, m, v, t));
  }
  slide(id: number, spot: Spot, m: number, sec?: number): void { this.tell(this.on.get(id), (p, t) => p.slide(id, spot, m, t, sec)); }
  sway(id: number, x: number): void { this.tell(this.on.get(id), (p, t) => p.sway(id, x, t)); }
  lift(id: number): void { this.tell(this.on.get(id), (p, t) => p.lift(id, t)); this.on.delete(id); }
  liftAll(): void { for (const id of [...this.on.keys()]) this.lift(id); }
  /** Whether a finger still sounds. It can have been let go: the track is gone, or the song it played in has stopped. */
  holds(id: number): boolean { return this.on.has(id); }
  hit(pad: string, v: number, lag = 0): void { if (this.at) this.tell({ player: this.at.player, late: AHEAD + lag }, (p, t) => p.hit(pad, v, t)); }

  dispose(): void {
    this.liftAll();
    this.at?.player.dispose();
    this.own?.dispose();
    this.at = this.own = null;
  }

  private letGo(player: TouchPlayer): void { for (const [id, f] of [...this.on]) if (f.player === player) this.lift(id); }

  private tell(f: { player: TouchPlayer; late: number } | undefined, what: (p: TouchPlayer, t: number) => void): void {
    if (!f) return;
    const ctx = audioContext();
    if (ctx.state !== 'running') void unlockAudio();
    this.late = f.late;
    what(f.player, ctx.currentTime + AHEAD);
  }

  /** A touch is kept at the times of the finger, not of its sound. */
  private played(t: Touch): void {
    const back = (pts: AutoPoint[]) => pts.map((q) => ({ t: q.t - this.late, v: q.v }));
    this.done({ ...t, on: t.on - this.late, off: t.off - this.late, path: back(t.path), ...(t.mod ? { mod: back(t.mod) } : {}) });
  }
}
