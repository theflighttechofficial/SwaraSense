// 3.0 (Phase 11): track freeze. A frozen track plays one rendered file of its instrument, inserts and channel EQ,
// saturation and compressor (everything before the pan and fader) instead of running them live, which frees the CPU for
// more tracks. Fader, pan, width, sends, output and their automation stay live. The file is only used while the
// track's freeze key matches: any edit that changes what was rendered makes the track play live again.
import type { Project, Track } from './model';

/** Region id of the event that plays a frozen track's file. */
export const FREEZE_REGION = '__freeze__';

/** Mixer settings that sit after the freeze point: they stay live and do not change the frozen file. */
const LIVE_MIX = new Set(['volume', 'pan', 'mute', 'solo', 'reverb', 'delay']);
const LIVE_TRACK = new Set(['name', 'color', 'sends', 'output', 'vca', 'width', 'mono', 'freeze', 'frozen', 'armed', 'input', 'monitor', 'height', 'collapsed', 'mix', 'automation']);
const liveLane = (k: string) => k === 'volume' || k === 'pan' || k === 'width' || k.startsWith('send:');

/** 53-bit string hash (cyrb53): stable across runs and platforms. */
export function hash53(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** JSON with object keys in sorted order, so the key does not depend on field order. */
function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(x) ?? 'null';
}

/** Everything the frozen file depends on: the track (minus its live controls) and the project's timing and key. */
export function freezeKey(p: Project, t: Track): string {
  const track: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t)) if (!LIVE_TRACK.has(k)) track[k] = v;
  const mix: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t.mix)) if (!LIVE_MIX.has(k)) mix[k] = v;
  const lanes: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t.automation ?? {})) if (!liveLane(k) && Array.isArray(v) && v.length) lanes[k] = v;
  return hash53(stable({ v: 1, track, mix, lanes, bpm: p.bpm, tempoMap: p.tempoMap ?? [], timeSig: p.timeSig, meterMap: p.meterMap ?? [], tonic: p.tonicMidi, raga: p.ragaId, ...(p.tuning ? { tuning: p.tuning } : {}) }));
}

/** True when the track has a frozen file that still matches it. */
export function isFrozen(p: Project, t: Track): boolean {
  return !!t.freeze && t.freeze.key === freezeKey(p, t);
}

/** Why a track cannot be frozen, or null when it can. */
export function cannotFreeze(t: Track): string | null {
  if (!t.regions.length) return 'The track is empty.';
  if ((t.inserts ?? []).some((s) => typeof s.params?.sc === 'string' && s.params.sc)) return 'An insert listens to a sidechain from another track, so it has to run live.';
  return null;
}
