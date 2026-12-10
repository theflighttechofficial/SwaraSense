// Beginner raga guide: plain "colour" meters worked out from a raga's notes, a fixed tune that can be
// played in any raga (so the only thing that changes between ragas is the notes), and a suggested
// style for hearing a raga inside a short song.
//
// The meters are rules of thumb from which notes a raga uses. They are not a measured or learned
// mood: how a raga is sung (gamakas, phrases, tempo) also shapes how it feels.
import { Grammar } from '../generate/grammar';
import { Rng } from '../generate/rng';
import { assignGamakas } from '../generate/gamaka';
import { droneEvents } from '../generate/arrange';
import { defaultMix, type DroneEv, type NoteEv, type Section, type Song } from '../generate/types';
import type { StyleId } from '../generate/styles';
import { getRaga, type Raga } from './ragas';
import { WIZARD_MOODS } from './feel';

export interface Meter { id: 'bright' | 'simple' | 'eastern' | 'flow'; label: string; left: string; right: string; value: number; say: string }

// How much each note pulls the colour toward bright (+) or dark (−). Raised notes sound brighter,
// lowered ones darker; Sa, Pa and the plain Ma are neutral.
const BRIGHT: Record<number, number> = { 1: -2, 2: 0.5, 3: -1.5, 4: 1, 5: 0, 6: 1.5, 8: -1.5, 9: 0.5, 10: -0.5, 11: 1 };

/** -1 (very dark) .. +1 (very bright). */
export function brightness(r: Raga): number {
  const s = r.notes.reduce((a, pc) => a + (BRIGHT[pc] ?? 0), 0) / Math.max(1, r.notes.length);
  return Math.max(-1, Math.min(1, s / 0.75));
}

/** True when the raga has a wide 3-semitone step between neighbouring notes (R1–G3 or D1–N3), the "Middle-Eastern" sound. */
export function easternStep(r: Raga): boolean {
  const n = new Set(r.notes);
  return (n.has(1) && n.has(4) && !n.has(2) && !n.has(3)) || (n.has(8) && n.has(11) && !n.has(9) && !n.has(10));
}

export function ragaMeters(r: Raga): Meter[] {
  const b = brightness(r);
  const bWord = b > 0.55 ? 'Very bright' : b > 0.2 ? 'Bright' : b > -0.2 ? 'In between' : b > -0.55 ? 'Dark' : 'Very dark';
  const n = r.notes.length;
  const eastern = easternStep(r);
  return [
    { id: 'bright', label: 'Colour', left: 'Dark', right: 'Bright', value: (b + 1) / 2, say: `${bWord}: ${b > 0.2 ? 'mostly raised notes, so it sounds open and sunny' : b < -0.2 ? 'mostly lowered notes, so it sounds heavy or sad' : 'a mix of raised and lowered notes'}` },
    { id: 'simple', label: 'Notes', left: 'Simple', right: 'Rich', value: Math.max(0, Math.min(1, (n - 5) / 3)), say: n <= 5 ? `${n} notes: easy to hum, hard to sound wrong` : n === 6 ? '6 notes: one note left out gives it its character' : `${n} notes: a full scale with more room for colour` },
    { id: 'eastern', label: 'Flavour', left: 'Familiar', right: 'Exotic', value: eastern ? 0.9 : r.notes.includes(1) ? 0.6 : r.notes.includes(6) ? 0.45 : 0.15, say: eastern ? 'has a wide 3-step gap between two neighbouring notes, the sound many people call Middle-Eastern' : r.notes.includes(1) ? 'the very low Ri gives it an Eastern tinge' : r.notes.includes(6) ? 'the raised Ma adds a dreamy shine' : 'close to scales heard in pop and folk songs' },
    { id: 'flow', label: 'Melody path', left: 'Straight', right: 'Zig-zag', value: r.vakra ? 0.85 : r.aro.length !== r.avaro.length ? 0.5 : 0.15, say: r.vakra ? 'zig-zags: the tune doubles back on itself, which takes practice to recognise' : r.aro.length !== r.avaro.length ? 'goes up and comes down on different notes' : 'goes straight up and straight down the same notes' },
  ];
}

// The test tune, in scale steps (0 = Sa, 1 = next note up the raga ...) and beats. Sixteen beats, two lines.
const TUNE: [number, number][] = [
  [0, 1], [2, 0.5], [4, 0.5], [5, 1], [4, 1], [3, 0.5], [2, 0.5], [1, 1], [2, 2],
  [4, 0.5], [5, 0.5], [7, 1], [6, 0.5], [5, 0.5], [4, 1], [3, 0.5], [2, 0.5], [1, 1], [0, 2],
];
export const TASTE_BEATS = 16;
const GAP = 2; // beats of silence between ragas

/** The test tune in one raga: the same steps, so only the raga's notes change. */
export function tasteTune(r: Raga): NoteEv[] {
  const notes = [...r.notes].sort((a, b) => a - b);
  const pitch = (step: number) => notes[((step % notes.length) + notes.length) % notes.length] + 12 * Math.floor(step / notes.length);
  let t = 0;
  return TUNE.map(([step, d]) => {
    const n: NoteEv = { t, d, p: pitch(step), v: Math.abs(t % 4) < 1e-6 ? 0.88 : 0.8 };
    t += d;
    return n;
  });
}

/** One song that plays the test tune in each raga in turn, with light gamakas and a drone that follows the raga. */
export function tasteTestSong(ragaIds: string[], tonicMidi: number, instrument: string, bpm = 92): Song {
  const lead: NoteEv[] = [];
  const drone: DroneEv[] = [];
  const sections: Section[] = [];
  ragaIds.forEach((id, i) => {
    const r = getRaga(id);
    const g = new Grammar(r, -12, 24);
    const start = i * (TASTE_BEATS + GAP);
    const tune = tasteTune(r);
    assignGamakas(tune, g, 0.45, 'film', bpm, new Rng(17 + i));
    lead.push(...tune.map((n) => ({ ...n, t: n.t + start })));
    drone.push(...droneEvents(g, TASTE_BEATS + GAP, bpm).map((e) => ({ ...e, t: e.t + start })));
    sections.push({ name: r.name, kind: 'composed', start, end: start + TASTE_BEATS + GAP });
  });
  const len = Math.max(4, ragaIds.length * (TASTE_BEATS + GAP));
  const first = getRaga(ragaIds[0] ?? 'kalyani');
  return {
    title: `Same tune in ${ragaIds.length} ragas`, ragaId: first.id, tonicMidi, bpm, tala: 'adi', beatsPerCycle: 8, lengthBeats: len, sections,
    tracks: [{ id: 'lead', instrument, notes: lead }, { id: 'counter', instrument, notes: [] }, { id: 'pad', instrument: 'strings', notes: [] }, { id: 'bass', instrument: 'bass', notes: [] }, { id: 'arp', instrument: 'guitar', notes: [] }],
    hits: [], drone, droneInstrument: 'tanpura', style: 'classical', seed: 1, reverbSize: 1.8, mix: defaultMix(),
  };
}

/** A style that suits the raga's mood, for hearing it inside a short song. */
export function styleForRaga(r: Raga): StyleId {
  const byPick = WIZARD_MOODS.find((m) => m.picks.includes(r.id));
  const byMood = byPick ?? WIZARD_MOODS.find((m) => m.ragaMoods.some((x) => r.mood.includes(x)));
  return (byMood?.styles[0] as StyleId | undefined) ?? 'film80s';
}

/** Ragas for a feeling: the Song Wizard's hand-picked ragas for that mood. */
export function ragasForFeeling(moodId: string, limit = 6): Raga[] {
  const m = WIZARD_MOODS.find((x) => x.id === moodId);
  if (!m) return [];
  const picked = m.picks.map(getRaga);
  return picked.slice(0, limit);
}
