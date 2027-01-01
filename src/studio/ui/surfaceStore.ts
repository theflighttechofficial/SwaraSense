// What the play surface keeps while its tab is open (Phase 17, FEATURES.md F17.5): its settings, which stay on the
// device, what the fingers have played, and how that gets into the song. What is where and how touches become notes is in
// src/studio/surface.ts, the sound in src/studio/touch.ts, what a finger does in hands.ts.
import { create } from 'zustand';
import { audioContext, unlockAudio } from '../../engine/context';
import { useStore } from '../../state/store';
import { studioEngine } from '../engine';
import { resolvePatch } from '../instruments/host';
import { isGuide, type Project, type Track } from '../model';
import { SNAP_BEATS, useStudio, type Snap } from '../store';
import { follow, lastTouches, placeTouches, type Follow, type Layout, type Pass, type PlaceOpts, type Touch } from '../surface';
import { meterOf } from '../tempo';
import { TouchStage } from '../touch';

export interface SurfaceSettings {
  layout: Layout;
  /** Glide: how firmly a swara holds the finger, 0 to 1 */
  magnet: number;
  /** loudness: by where a pad is touched, or always the same */
  strength: 'place' | 'soft' | 'medium' | 'loud';
  /** pads and keys: a finger that goes on to another swara bends the note, or plays a new one; auto: as the instrument does */
  slides: 'auto' | 'bend' | 'new';
  /** write a note for each swara that was held, instead of one note with the slide as its gamaka */
  each: boolean;
  /** grid that recorded notes are moved to */
  grid: Snap;
}

export interface SurfaceState extends SurfaceSettings {
  /** it covers the whole app */
  fill: boolean;
  /** the computer keyboard plays it */
  letters: boolean;
  /** octaves up or down from where the sound is at home, by track */
  shift: Record<string, number>;
  /** the set of classic strokes shown, by track */
  strokes: Record<string, string>;
  rec: 'off' | 'starting' | 'on';
  /** touches since the last recording, so there is something to keep */
  played: number;
}

const KEY = 'swarasense-surface';
const CHOICES: { [K in 'layout' | 'strength' | 'slides' | 'grid']: readonly SurfaceSettings[K][] } = {
  layout: ['pads', 'keys', 'glide'], strength: ['place', 'soft', 'medium', 'loud'], slides: ['auto', 'bend', 'new'], grid: ['off', 'beat', '1/2', '1/4', '1/8', '1/3', '1/6'],
};

function remembered(): SurfaceSettings {
  const s: SurfaceSettings = { layout: 'pads', magnet: 0.6, strength: 'place', slides: 'auto', each: false, grid: 'off' };
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof SurfaceSettings, unknown>>;
    for (const k of ['layout', 'strength', 'slides', 'grid'] as const) if ((CHOICES[k] as readonly unknown[]).includes(was[k])) Object.assign(s, { [k]: was[k] });
    if (typeof was.magnet === 'number' && was.magnet >= 0 && was.magnet <= 1) s.magnet = was.magnet;
    s.each = was.each === true;
  } catch { /* private mode, or not ours */ }
  return s;
}

export const useSurface = create<SurfaceState>(() => ({ ...remembered(), fill: false, letters: false, shift: {}, strokes: {}, rec: 'off', played: 0 }));
const surf = () => useSurface.getState();
const song = () => useStudio.getState().project;
const say = (text: string, kind: 'info' | 'ok' | 'error' = 'info') => useStore.getState().toast(text, kind);

export function setSurface(v: Partial<SurfaceSettings>): void {
  useSurface.setState(v);
  const { layout, magnet, strength, slides, each, grid } = surf();
  try { localStorage.setItem(KEY, JSON.stringify({ layout, magnet, strength, slides, each, grid })); } catch { /* private mode */ }
}

/** Velocity of every touch for the fixed strengths; by place it depends on the touch. */
export const FIXED: Record<SurfaceSettings['strength'], number | null> = { place: null, soft: 0.4, medium: 0.65, loud: 0.9 };

/** Instruments that in life play each note of a run by itself. */
const KEYED = new Set(['piano', 'epiano', 'organ', 'mallet']);
export const playsSteps = (t: Track, slides: SurfaceSettings['slides']): boolean => slides === 'new' || (slides === 'auto' && KEYED.has(resolvePatch(t).engine));

/** Tracks that can be played by hand: not recordings, not the drone, and not the guide vocal, which sings the tune by itself. */
export const playable = (p: Project): Track[] => p.tracks.filter((t) => t.kind !== 'audio' && !isGuide(p, t) && resolvePatch(t).engine !== 'tanpura');
/** The track the surface plays: the selected one, or the first that can be played. */
export function surfaceTrack(p: Project, selected: string | null): Track | undefined {
  const all = playable(p);
  return all.find((t) => t.id === selected) ?? all[0];
}

// ------------------------------------------------------------------------------------------------ while the tab is open

/** What the fingers have played, and where the song was meanwhile. */
let touches: Touch[] = [];
let heard: Follow = { passes: [] };
/** the track that is played (null while the tab is closed) */
let hand: string | null = null;
/** the recording: its track, since when (seconds of the audio clock), and whether it started the song */
let take: { track: string; since: number; started: boolean } | null = null;
const KEPT = 4000;

export const stage = new TouchStage((t) => {
  touches.push(t);
  if (!take && touches.length > KEPT) touches = touches.slice(-KEPT / 2);
  useSurface.setState((s) => ({ played: s.played + 1 }));
});

function forget(): void {
  touches = [];
  heard = { passes: [] };
  useSurface.setState({ played: 0 });
}

/** Notes down where the song is, for what is played along with it. */
const watch = (): void => follow(song(), heard, audioContext().currentTime, studioEngine.playing && !studioEngine.live ? studioEngine.position : null);

/** After every edit, change of track or event of the transport: the fingers sound through the right track. */
function refresh(): void {
  const p = song(), t = surfaceTrack(p, useStudio.getState().selTrack);
  if (hand !== (t?.id ?? null)) {
    stage.liftAll();
    endTake();
    hand = t?.id ?? null;
    forget();
  }
  if (t) stage.ready(p, t, playsSteps(t, surf().slides));
}

/** The tab opens. Comes back: what to do when it closes. */
export function openSurface(): () => void {
  void unlockAudio();
  refresh();
  const offs = [
    useStudio.subscribe(refresh),
    useSurface.subscribe((s, was) => { if (s.slides !== was.slides) refresh(); }),
    studioEngine.onChange(() => { if (take && !studioEngine.playing) endTake(); refresh(); }),
  ];
  let raf = 0;
  const loop = () => { watch(); raf = requestAnimationFrame(loop); };
  loop();
  return () => {
    cancelAnimationFrame(raf);
    for (const off of offs) off();
    stage.liftAll();
    endTake();
    stage.dispose();
    hand = null;
    forget();
    useSurface.setState({ fill: false, letters: false, rec: 'off' });
  };
}

/** Writes touches into the song as one edit. Comes back: how many notes and hits. */
function write(label: string, track: string, mine: readonly Touch[], passes: readonly Pass[], o: PlaceOpts): number {
  const { each, grid } = surf();
  let res: ReturnType<typeof placeTouches> = null;
  useStudio.getState().edit(label, (p) => (res = placeTouches(p, track, mine, passes, { ...o, each, grid: SNAP_BEATS[grid], name: 'Played' }))?.project ?? p);
  if (!res) return 0;
  const { region, count } = res as NonNullable<typeof res>;
  useStudio.getState().select(track, region);
  return count;
}
/** What is heard is late by this much (seconds). */
const delay = (): Promise<number> => studioEngine.deviceLatencyMs().then((ms) => ms / 1000, () => 0);
const some = (n: number) => `${n} note${n === 1 ? '' : 's'}`;

/** The Record button: starts recording, and the song with it, or ends it and writes what was played. */
export async function recordTouches(): Promise<void> {
  const track = hand;
  if (take) { endTake(); return; }
  if (!track || surf().rec !== 'off') return;
  if (studioEngine.live) { say('Live loops are playing. Stop them to record into the song.'); return; }
  const started = !studioEngine.playing;
  useSurface.setState({ rec: 'starting' });
  studioEngine.runOn(true);
  try { if (started) await studioEngine.play(undefined, song().metronome.countIn ? 1 : 0); } catch (e) { say((e as Error).message, 'error'); }
  if (!studioEngine.playing || hand !== track) { studioEngine.runOn(false); useSurface.setState({ rec: 'off' }); return; }
  take = { track, since: audioContext().currentTime, started };
  useSurface.setState({ rec: 'on' });
}

function endTake(): void {
  if (!take) return;
  const { track, since, started } = take;
  stage.liftAll();
  watch();
  take = null;
  const mine = touches.filter((t) => t.on >= since - 0.05), { passes } = heard;
  forget();
  useSurface.setState({ rec: 'off' });
  studioEngine.runOn(false);
  if (started) studioEngine.pause();
  void delay().then((late) => {
    const n = write('Record on the play surface', track, mine, passes, { late });
    say(n ? `Recorded ${some(n)}` : 'Nothing was played while the song ran', n ? 'ok' : 'info');
  });
}

/** "Keep what I played": the last phrase, where it was played if the song ran, else at the playhead. */
export async function keepTouches(): Promise<void> {
  const track = hand, last = lastTouches(touches), { passes } = heard;
  if (!track || !last.length) { say('Nothing has been played yet'); return; }
  const inSong = last.filter((t) => passes.some((q) => t.off > q.from && t.on < q.to)).length * 2 > last.length;
  forget();
  const at = Math.round(studioEngine.position);
  const n = inSong ? write('Keep what I played', track, last, passes, { late: await delay() }) : write('Keep what I played', track, last, [{ from: last[0].on, to: Infinity, beat: at }], { at });
  say(n ? `Kept ${some(n)} ${inSong ? 'where you played them' : `at the playhead (bar ${meterOf(song()).barAt(at).bar + 1})`}` : 'Nothing was played while the song ran', n ? 'ok' : 'info');
}
