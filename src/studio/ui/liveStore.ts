// The live loops performance that is on (Phase 17, FEATURES.md F17.1): what has been launched, and the clock that keeps
// the engine's project a little ahead of it. What the launches mean is in src/studio/live.ts.
import { create } from 'zustand';
import { useStore } from '../../state/store';
import { prepareProject, studioEngine } from '../engine';
import { cutsAfter, cycleOf, hasContent, heardUntil, launch, launchScene, launchAt, liveProject, liveSounds, sameCell, tapCell, tapScene, writtenSet, type LiveCell, type LiveSet, type Quantise } from '../live';
import { beatsPerBar, type Project, type Track } from '../model';
import { sectionsOf } from '../sections';
import { useStudio } from '../store';

export interface LiveState {
  /** idle: nothing launched. starting: sounds are being made. over: it has ended, and can be written to the timeline */
  status: 'idle' | 'starting' | 'playing' | 'over';
  set: LiveSet;
  /** how long it was, in beats, once it is over */
  length: number;
  /** the song's sections when it was started (layoutOf): the cells are stretches of that song */
  layout: string;
  quantise: Quantise;
}

export const useLive = create<LiveState>(() => ({ status: 'idle', set: {}, length: 0, layout: '', quantise: 'sama' }));
const live = () => useLive.getState();
const song = () => useStudio.getState().project;
const IDLE = { status: 'idle', set: {}, length: 0, layout: '' } as const;

/** Where the song's sections and beats are. A performance fits the song only while this is the same. */
export const layoutOf = (p: Project): string => JSON.stringify([p.tala, p.timeSig, sectionsOf(p).map((s) => [s.start, s.end])]);

/** How far ahead of the performance its project is built (beats), and how often that is looked at (ms). */
const ahead = (p: Project) => Math.max(32, 2 * cycleOf(p).beats);
const TICK = 200;
let builtTo = 0;
let timer: ReturnType<typeof setInterval> | null = null;

/** The performance as it stands, from what plays now to some way ahead. */
function build(p: Project): Project {
  const beat = studioEngine.live ? studioEngine.beat : 0, bar = beatsPerBar(p);
  builtTo = Math.ceil((beat + ahead(p)) / bar) * bar;
  return liveProject(p, live().set, beat, builtTo);
}
/** Gives the engine the performance after a launch, after an edit of the song, and as time goes on. */
function refresh(p: Project): void {
  const next = build(p);
  studioEngine.setCuts(cutsAfter(live().set, studioEngine.beat));
  studioEngine.setProject(next);
}

function ended(beat: number): void {
  if (timer) clearInterval(timer);
  timer = null;
  const length = live().status === 'playing' ? heardUntil(live().set, beat) : 0;
  useLive.setState(length >= 1 ? { status: 'over', length } : IDLE);
  studioEngine.setProject(song());
}

/** Somebody pressed "play from here" or moved the playhead: say why nothing happens (not for every step of a drag). */
let toldAt = -Infinity;
function busy(): void {
  if (Date.now() - toldAt < 5000) return;
  toldAt = Date.now();
  useStore.getState().toast('Live loops are playing. Stop them to go back to the song.', 'info');
}

function begin(set: LiveSet): void {
  const p = song(), mine = { sounds: liveSounds(p), end: ended, busy };
  useLive.setState({ status: 'starting', set, length: 0, layout: layoutOf(p) });
  studioEngine.playLive(build(p), mine).then(() => {
    if (studioEngine.live !== mine || !studioEngine.playing) return; // it was ended before it began
    useLive.setState({ status: 'playing' });
    timer = setInterval(() => { if (studioEngine.beat > builtTo - ahead(song()) / 2) refresh(song()); }, TICK);
  }).catch((e: Error) => {
    if (!studioEngine.live) useLive.setState(IDLE);
    useStore.getState().toast(e.message, 'error');
  });
}

/** A change of what is launched: before the start everything begins on beat 1, and while it plays at the next boundary. */
function change(first: (p: Project, set: LiveSet) => LiveSet, next: (p: Project, set: LiveSet, q: Quantise, beat: number) => LiveSet): void {
  const p = song(), s = live();
  if (s.status === 'playing') { useLive.setState({ set: next(p, s.set, s.quantise, studioEngine.beat) }); refresh(p); return; }
  const set = first(p, s.status === 'starting' ? s.set : {});
  if (!Object.values(set).some((lane) => lane.length)) { if (s.status === 'starting') studioEngine.stop(); return; }
  if (s.status === 'starting') { useLive.setState({ set }); studioEngine.setProject(build(p)); } else begin(set);
}

/** A tap on a cell of the grid (null: an empty one, which stops the track). */
export function tapLive(track: string, cell: LiveCell | null): void {
  change((_, set) => launch(set, track, 0, sameCell(launchAt(set, track, 0)?.cell, cell) ? null : cell), (p, set, q, beat) => tapCell(p, set, q, beat, track, cell));
}
/** Starts section `k` on every track (a section with nothing in it cannot be started). */
export function tapLiveScene(k: number): void {
  const p = song(), s = sectionsOf(p)[k];
  if (!s || !p.tracks.some((t) => hasContent(t, s.start, s.end))) return;
  const c = { from: s.start, to: s.end };
  change((p, set) => launchScene(p, set, 0, c), (p, set, q, beat) => tapScene(p, set, q, beat, c));
}
/** Every track stops at the next boundary; the clock goes on. */
export function stopLiveTracks(): void { change(() => ({}), (p, set, q, beat) => tapScene(p, set, q, beat, null)); }

/** Ends the performance now. It stays, to be written to the timeline or let go. */
export function finishLive(): void { if (studioEngine.live) studioEngine.stop(); }

export function discardLive(): void {
  finishLive();
  useLive.setState(IDLE);
}

/** Is the song still laid out as it was when the performance was started? */
export const liveFits = (p: Project, s: Pick<LiveState, 'status' | 'layout'>): boolean => s.status === 'idle' || s.layout === layoutOf(p);

/** Writes the performance to the timeline, in place of the arrangement that was there (one undo step). */
export function writeLive(): void {
  finishLive();
  const s = live(), p = song();
  if (s.status !== 'over' || !liveFits(p, s)) return;
  useStudio.getState().edit('Write live loops', (q) => writtenSet(q, s.set, s.length));
  useStudio.getState().select(useStudio.getState().selTrack);
  useLive.setState(IDLE);
  studioEngine.seek(0);
  useStore.getState().toast('Your performance is on the timeline. Undo brings the old arrangement back.', 'ok');
}

/** The song was edited or changed for another one. True when the performance took care of the engine. */
export function liveSongChanged(p: Project, prev: Project): boolean {
  const { status } = live();
  if (p.id !== prev.id) { discardLive(); return false; }
  if (status !== 'starting' && status !== 'playing') return false;
  if (!liveFits(p, live())) {
    finishLive();
    useStore.getState().toast('The live loops stopped, because the sections of the song were changed.', 'info');
    return false;
  }
  const other = (t: Track, q: Track | undefined) => t.regions !== q?.regions || t.patterns !== q.patterns || t.patch !== q.patch;
  if (studioEngine.live && p.tracks.some((t, i) => other(t, prev.tracks[i]))) {
    // sounds that an edit added to a cell that does not play yet are made now
    studioEngine.live.sounds = liveSounds(p);
    void prepareProject(studioEngine.live.sounds);
  }
  if (status === 'playing') refresh(p); else studioEngine.setProject(build(p));
  return true;
}
