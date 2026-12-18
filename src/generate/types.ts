// Data model for generated / composed tracks. Times and durations are in beats (tala counts).

export type TrackId = 'lead' | 'counter' | 'pad' | 'bass' | 'arp';
export const TRACK_IDS: TrackId[] = ['lead', 'counter', 'pad', 'bass', 'arp'];
export type MixId = TrackId | 'perc' | 'drone';
export const MIX_IDS: MixId[] = ['lead', 'counter', 'pad', 'bass', 'arp', 'perc', 'drone'];

export type GamakaKind = 'plain' | 'slide' | 'kampita' | 'nokku' | 'vibrato' | 'curve';
/** A point of a drawn gamaka: `t` 0..1 across the note, `c` cents from the note's own pitch. */
export interface GamakaPoint { t: number; c: number }
export interface Gamaka {
  kind: GamakaKind;
  /** 3.0 (Phase 8), kind 'curve': the drawn pitch curve, joined by a smooth spline (never overshooting a point) */
  curve?: GamakaPoint[];
  /** the library gamaka the curve started from (src/theory/gamakas.ts), for its name and tooltip */
  name?: string;
  /** kind 'curve': false turns off the tempo rule (depth shrinks as the tempo rises) */
  tempo?: boolean;
  /** semitone offset of the note the gamaka moves toward / comes from */
  ref?: number;
  depth?: number; // 0..1
  rate?: number; // oscillations per second
}

export interface NoteEv {
  t: number;
  d: number;
  p: number; // semitones from madhya Sa
  v: number; // velocity 0..1
  g?: Gamaka;
}

export interface Hit { t: number; s: string; v: number }
export interface DroneEv { t: number; p: number; v: number }

export type SectionKind =
  | 'intro' | 'pallavi' | 'anupallavi' | 'charanam' | 'interlude' | 'outro'
  | 'alapana' | 'kalpanaswaram' | 'tihai' | 'composed'
  | 'drop' | 'rap';

export interface Section { name: string; kind: SectionKind; start: number; end: number }

export interface TrackData {
  id: TrackId;
  instrument: string;
  notes: NoteEv[];
}

export interface MixChannel { gain: number; pan: number; reverb: number; mute: boolean; solo: boolean }

export interface Song {
  title: string;
  ragaId: string;
  tonicMidi: number; // MIDI note of madhya Sa
  bpm: number;
  tala: string;
  beatsPerCycle: number;
  lengthBeats: number;
  sections: Section[];
  tracks: TrackData[];
  hits: Hit[];
  drone: DroneEv[];
  droneInstrument: string;
  style: string;
  seed: number;
  reverbSize: number;
  mix: Record<MixId, MixChannel>;
}

export const SECTION_COLORS: Record<SectionKind, string> = {
  intro: '#0e7a7a',
  pallavi: '#b8401f',
  anupallavi: '#7a3fa0',
  charanam: '#c2185b',
  interlude: '#d4930d',
  outro: '#0e7a7a',
  alapana: '#386641',
  kalpanaswaram: '#d4930d',
  tihai: '#6d4c41',
  composed: '#b8401f',
  drop: '#e03a8c',
  rap: '#3b5bdb',
};

export function defaultMix(): Record<MixId, MixChannel> {
  return {
    lead: { gain: 0.9, pan: 0, reverb: 0.3, mute: false, solo: false },
    counter: { gain: 0.55, pan: -0.25, reverb: 0.35, mute: false, solo: false },
    pad: { gain: 0.45, pan: 0.1, reverb: 0.45, mute: false, solo: false },
    bass: { gain: 0.7, pan: 0, reverb: 0.05, mute: false, solo: false },
    arp: { gain: 0.4, pan: 0.3, reverb: 0.3, mute: false, solo: false },
    perc: { gain: 0.75, pan: 0, reverb: 0.12, mute: false, solo: false },
    drone: { gain: 0.45, pan: 0, reverb: 0.25, mute: false, solo: false },
  };
}
