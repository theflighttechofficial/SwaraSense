// One-click mixing. Rule-based starting points, not a trained "AI mix":
//   - quick mixes measure every track's real loudness (an offline stem render, LUFS), then set each fader
//     so the track sits at a level for its role (melody, bass, drums ...) chosen by the mix style, and set
//     pan, EQ, compressor and reverb/echo sends per role. All of it lands on the normal mixer controls, so
//     every value can be changed afterwards, and one undo puts the old mix back.
//   - vocal presets set the same controls on one audio track.
import { parsePlayer } from '../compose/part';
import type { MasterMix, Project, Track, TrackMix } from './model';

export type MixRole = 'lead' | 'vocal' | 'counter' | 'pad' | 'bass' | 'arp' | 'drums' | 'drone' | 'other';

export function roleOf(t: Track): MixRole {
  if (t.kind === 'audio') return 'vocal';
  if (t.kind === 'drums') return 'drums';
  if (t.instrument === 'tanpura') return 'drone';
  const r = t.role;
  if (r === 'lead' || r === 'counter' || r === 'pad' || r === 'bass' || r === 'arp') return r;
  // 3.0 tracks with no generator role: the role their player plays (a project built from a style profile)
  if (!r) {
    const c = parsePlayer(t.player)?.composer;
    if (c === 'melody') return 'lead';
    if (c === 'hook' || c === 'counter') return 'counter';
    if (c === 'bass') return 'bass';
    if (c === 'keys' || c === 'strings') return 'pad';
    if (c === 'guitar') return 'arp';
  }
  return 'other';
}

interface RoleMix { db: number; pan?: number; eq?: Partial<TrackMix['eq']>; comp?: TrackMix['comp']; reverb?: number; delay?: number; drive?: number }

export interface MixStyle {
  id: string;
  name: string;
  hint: string;
  roles: Record<MixRole, RoleMix>;
  master?: Partial<Pick<MasterMix, 'eq' | 'comp' | 'limiter'>>;
}

const COMP_VOCAL = { on: true, threshold: -20, ratio: 4 };
const COMP_BASS = { on: true, threshold: -18, ratio: 3 };
const COMP_DRUMS = { on: true, threshold: -16, ratio: 3 };
const OFF = { on: false, threshold: -18, ratio: 3 };

// Levels are LUFS relative to the melody (lead = 0).
export const MIX_STYLES: MixStyle[] = [
  {
    id: 'balanced', name: 'Balanced', hint: 'Melody clear on top, everything else heard: a safe starting mix',
    roles: {
      lead: { db: 0, pan: 0, reverb: 0.25, delay: 0.1, comp: OFF }, vocal: { db: 1, pan: 0, eq: { low: -4, mid: 1, high: 2 }, comp: COMP_VOCAL, reverb: 0.2, delay: 0.12 },
      counter: { db: -5, pan: -0.3, reverb: 0.3 }, pad: { db: -11, pan: 0, reverb: 0.35, eq: { low: -3 } }, bass: { db: -4, pan: 0, reverb: 0.02, comp: COMP_BASS },
      arp: { db: -8, pan: 0.35, reverb: 0.25, delay: 0.1 }, drums: { db: -3, pan: 0, reverb: 0.1, comp: COMP_DRUMS }, drone: { db: -15, pan: 0, reverb: 0.3 }, other: { db: -6, pan: 0.15, reverb: 0.2 },
    },
    master: { comp: { on: true, threshold: -14, ratio: 2.5 }, limiter: { on: true, ceiling: -1 } },
  },
  {
    id: 'vocal', name: 'Vocal up front', hint: 'The voice or melody well above the band, like a film-song mix',
    roles: {
      lead: { db: 0, pan: 0, reverb: 0.22, delay: 0.12, eq: { high: 1.5 } }, vocal: { db: 2, pan: 0, eq: { low: -5, mid: 1.5, high: 3 }, comp: { on: true, threshold: -22, ratio: 5 }, reverb: 0.22, delay: 0.15 },
      counter: { db: -8, pan: -0.4, reverb: 0.3 }, pad: { db: -14, pan: 0, reverb: 0.35, eq: { low: -4, mid: -2 } }, bass: { db: -6, pan: 0, comp: COMP_BASS },
      arp: { db: -11, pan: 0.45, reverb: 0.25 }, drums: { db: -6, pan: 0, reverb: 0.08, comp: COMP_DRUMS }, drone: { db: -18, pan: 0, reverb: 0.3 }, other: { db: -9, pan: 0.2, reverb: 0.2 },
    },
    master: { comp: { on: true, threshold: -16, ratio: 2 }, limiter: { on: true, ceiling: -1 } },
  },
  {
    id: 'club', name: 'Bass and beat', hint: 'Drums and bass lead the mix: kuthu, mass and dance numbers',
    roles: {
      lead: { db: -2, pan: 0, reverb: 0.15, delay: 0.1 }, vocal: { db: -1, pan: 0, eq: { low: -5, mid: 2, high: 3 }, comp: { on: true, threshold: -20, ratio: 6 }, reverb: 0.12, delay: 0.1 },
      counter: { db: -8, pan: -0.35, reverb: 0.18 }, pad: { db: -13, pan: 0, reverb: 0.2, eq: { low: -6 } }, bass: { db: 0, pan: 0, eq: { low: 3 }, comp: { on: true, threshold: -16, ratio: 4 }, drive: 0.12 },
      arp: { db: -9, pan: 0.4, delay: 0.15 }, drums: { db: 1, pan: 0, eq: { low: 2, high: 1.5 }, comp: { on: true, threshold: -14, ratio: 4 }, reverb: 0.05 }, drone: { db: -18, pan: 0 }, other: { db: -7, pan: 0.2, reverb: 0.12 },
    },
    master: { eq: { low: 1.5, mid: 0, high: 1 }, comp: { on: true, threshold: -12, ratio: 3 }, limiter: { on: true, ceiling: -1 } },
  },
  {
    id: 'cinematic', name: 'Wide cinematic', hint: 'Big pads and strings, wide stereo and long reverb: BGM and ballads',
    roles: {
      lead: { db: 0, pan: 0, reverb: 0.4, delay: 0.15 }, vocal: { db: 1, pan: 0, eq: { low: -4, high: 2 }, comp: COMP_VOCAL, reverb: 0.35, delay: 0.18 },
      counter: { db: -4, pan: -0.5, reverb: 0.45 }, pad: { db: -6, pan: 0, reverb: 0.5 }, bass: { db: -5, pan: 0, reverb: 0.05, comp: COMP_BASS },
      arp: { db: -9, pan: 0.55, reverb: 0.4, delay: 0.2 }, drums: { db: -4, pan: 0, reverb: 0.25, comp: COMP_DRUMS }, drone: { db: -14, pan: 0, reverb: 0.45 }, other: { db: -6, pan: 0.4, reverb: 0.4 },
    },
    master: { comp: { on: true, threshold: -16, ratio: 2 }, limiter: { on: true, ceiling: -1 } },
  },
  {
    id: 'lofi', name: 'Lo-fi', hint: 'Soft, warm and a little dull on top, with a relaxed beat',
    roles: {
      lead: { db: 0, pan: 0, eq: { high: -4 }, reverb: 0.3, drive: 0.1 }, vocal: { db: 0, pan: 0, eq: { low: -6, mid: 2, high: -3 }, comp: COMP_VOCAL, reverb: 0.25, drive: 0.15 },
      counter: { db: -6, pan: -0.3, eq: { high: -4 }, reverb: 0.3 }, pad: { db: -9, pan: 0, eq: { high: -5 }, reverb: 0.35 }, bass: { db: -4, pan: 0, eq: { high: -4 }, comp: COMP_BASS },
      arp: { db: -9, pan: 0.3, eq: { high: -4 }, reverb: 0.3 }, drums: { db: -4, pan: 0, eq: { high: -5, low: 1 }, comp: COMP_DRUMS, drive: 0.15 }, drone: { db: -16, pan: 0 }, other: { db: -7, pan: 0.2, eq: { high: -4 } },
    },
    master: { eq: { low: 1, mid: 0, high: -3 }, comp: { on: true, threshold: -16, ratio: 2.5 }, limiter: { on: true, ceiling: -1 } },
  },
];

/** Measured loudness per track (LUFS of its stem at its current fader). -70 or below = silent. */
export type Measured = Record<string, number>;

/**
 * Fader values that put each track at its style level. The melody (or, without one, the loudest track)
 * is the reference and keeps its current fader unless that would push another track past the fader's top.
 */
export function balanceVolumes(p: Project, measured: Measured, style: MixStyle): Record<string, number> {
  const tracks = p.tracks.filter((t) => (measured[t.id] ?? -70) > -60);
  const out: Record<string, number> = {};
  if (!tracks.length) return out;
  const ref = tracks.find((t) => roleOf(t) === 'lead') ?? tracks.find((t) => roleOf(t) === 'vocal') ?? tracks.reduce((a, b) => (measured[a.id] >= measured[b.id] ? a : b));
  const refRole = style.roles[roleOf(ref)].db;
  // target loudness of the reference: where it already is
  const refLufs = measured[ref.id];
  const want = (t: Track) => refLufs + (style.roles[roleOf(t)].db - refRole);
  // linear fader that moves a stem from its measured loudness to the wanted one
  const raw = tracks.map((t) => ({ t, v: t.mix.volume * Math.pow(10, (want(t) - measured[t.id]) / 20) }));
  const top = Math.max(...raw.map((x) => x.v));
  const scale = top > 1.2 ? 1.2 / top : 1; // keep headroom on every fader
  for (const { t, v } of raw) out[t.id] = Math.max(0.02, Math.min(1.5, v * scale));
  return out;
}

/** Apply a mix style: faders from the measurement (when given), plus pan, EQ, compressor, drive and sends by role. */
export function applyMixStyle(p: Project, style: MixStyle, measured?: Measured): Project {
  const vols = measured ? balanceVolumes(p, measured, style) : {};
  const tracks = p.tracks.map((t) => {
    const r = style.roles[roleOf(t)];
    const m = t.mix;
    const mix: TrackMix = {
      ...m,
      volume: vols[t.id] ?? m.volume,
      pan: r.pan ?? m.pan,
      eq: { low: 0, mid: 0, high: 0, ...r.eq },
      comp: r.comp ?? OFF,
      drive: r.drive ?? 0,
      reverb: r.reverb ?? m.reverb,
      delay: r.delay ?? 0,
    };
    return { ...t, mix };
  });
  const master = { ...p.master, ...(style.master?.eq ? { eq: style.master.eq } : { eq: { low: 0, mid: 0, high: 0 } }), ...(style.master?.comp ? { comp: style.master.comp } : {}), ...(style.master?.limiter ? { limiter: style.master.limiter } : {}) };
  return { ...p, tracks, master, updatedAt: Date.now() };
}

/** Vocal sounds for one audio track. They only set the track's EQ, compressor, drive, pan and sends. */
export const VOCAL_PRESETS: { id: string; name: string; hint: string; mix: Partial<TrackMix> }[] = [
  { id: 'pop', name: 'Clear pop vocal', hint: 'Low end trimmed, presence lifted, firm compression, short room and echo', mix: { eq: { low: -4, mid: 1, high: 3 }, comp: { on: true, threshold: -20, ratio: 4 }, drive: 0, reverb: 0.18, delay: 0.12, pan: 0 } },
  { id: 'ballad', name: 'Big ballad', hint: 'Softer compression and a long, lush reverb', mix: { eq: { low: -3, mid: 0, high: 2 }, comp: { on: true, threshold: -22, ratio: 3 }, drive: 0, reverb: 0.4, delay: 0.2, pan: 0 } },
  { id: 'rap', name: 'Rap, dry and close', hint: 'Mids forward, hard compression, almost no reverb', mix: { eq: { low: -2, mid: 2.5, high: 2 }, comp: { on: true, threshold: -18, ratio: 6 }, drive: 0.05, reverb: 0.05, delay: 0.04, pan: 0 } },
  { id: 'phone', name: 'Old radio / phone', hint: 'Band-limited and slightly distorted, for intros and ad-libs', mix: { eq: { low: -15, mid: 6, high: -12 }, comp: { on: true, threshold: -20, ratio: 6 }, drive: 0.35, reverb: 0.08, delay: 0, pan: 0 } },
  { id: 'double', name: 'Chorus double (side)', hint: 'For a second take of the hook: panned, darker and further back', mix: { eq: { low: -6, mid: -1, high: -1 }, comp: { on: true, threshold: -22, ratio: 4 }, drive: 0, reverb: 0.3, delay: 0.1, pan: -0.45 } },
];
