// Arpeggiator for synth tracks. The held notes of the region (chords, usually) are played one at a time on a step
// grid instead of together, as a hardware arpeggiator would play the keys held down. It works at playback on the
// stored notes, which are not changed. Parameters (synth engine): arp.mode, arp.rate (beats per step), arp.oct
// (octave range) and arp.gate (note length as a fraction of a step).
//
// The grid follows the project's beats, so arpeggios in different regions and tracks line up. A note counts as held
// from the step it starts on (notes up to a quarter of a step late still catch that step) until it ends. The
// pattern starts again from its first note whenever the set of held notes changes. "random" is repeatable: the same
// region always plays the same order.

import type { Region, StudioNote, Track } from '../model';

export const ARP_MODES = ['off', 'up', 'down', 'updown', 'random', 'order'];
/** Step lengths in beats: quarter, eighth, eighth triplet, sixteenth, sixteenth triplet, thirty-second. */
export const ARP_RATES = [1, 0.5, 1 / 3, 0.25, 1 / 6, 0.125];

interface ArpSettings { mode: string; rate: number; oct: number; gate: number }

export function arpSettings(t: Track): ArpSettings | null {
  const P = t.patch?.engine === 'synth' ? t.patch.params : null;
  const mode = P && typeof P['arp.mode'] === 'string' && ARP_MODES.includes(P['arp.mode']) ? P['arp.mode'] : 'off';
  if (!P || mode === 'off') return null;
  const rate = typeof P['arp.rate'] === 'number' && P['arp.rate'] > 0 ? Math.max(1 / 16, Math.min(2, P['arp.rate'])) : 0.25;
  const oct = typeof P['arp.oct'] === 'number' ? Math.max(1, Math.min(4, Math.round(P['arp.oct']))) : 1;
  const gate = typeof P['arp.gate'] === 'number' ? Math.max(0.05, Math.min(1, P['arp.gate'])) : 0.8;
  return { mode, rate, oct, gate };
}

/** Deterministic 0..1 from two integers (for the random mode). */
function hash01(a: number, b: number): number {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const idSeed = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h; };

/** The notes of region `r` (already performed: `notes`) as arpeggiated, or `notes` itself when the arpeggiator is off. */
export function arpNotes(t: Track, r: Region, notes: StudioNote[]): StudioNote[] {
  const A = arpSettings(t);
  if (!A || !notes.length) return notes;
  const late = A.rate * 0.25;
  const from = Math.min(...notes.map((n) => n.t)), to = Math.max(...notes.map((n) => n.t + n.d));
  const k0 = Math.ceil((r.start + from - late) / A.rate - 1e-9), k1 = Math.ceil((r.start + to) / A.rate - 1e-9);
  const seed = idSeed(r.id);
  const out: StudioNote[] = [];
  let lastKey = '', index = 0;
  for (let k = k0; k < k1; k++) {
    const s = k * A.rate - r.start; // step time, region-local
    const held = notes.filter((n) => n.t <= s + late + 1e-9 && s < n.t + n.d - 1e-6);
    if (!held.length) { lastKey = ''; continue; }
    // one entry per pitch (the loudest note on it), in the mode's order
    const byPitch = new Map<number, StudioNote>();
    for (const n of held) { const o = byPitch.get(n.p); if (!o || n.v > o.v) byPitch.set(n.p, n); }
    const base = [...byPitch.values()].sort(A.mode === 'order' ? (a, b) => a.t - b.t || a.p - b.p : (a, b) => a.p - b.p);
    const key = base.map((n) => n.p).join(',');
    if (key !== lastKey) { lastKey = key; index = 0; }
    const up: { n: StudioNote; p: number }[] = [];
    for (let o = 0; o < A.oct; o++) for (const n of base) up.push({ n, p: n.p + 12 * o });
    const seq = A.mode === 'down' ? [...up].reverse()
      : A.mode === 'updown' ? (up.length > 2 ? [...up, ...up.slice(1, -1).reverse()] : up)
      : up;
    const pick = A.mode === 'random' ? seq[Math.floor(hash01(seed, k) * seq.length)] : seq[index % seq.length];
    index++;
    const step = Math.max(s, 0);
    const d = Math.max(0.02, A.rate * A.gate - (step - s));
    out.push({ t: step, d, p: pick.p, v: pick.n.v, ...(pick.n.a ? { a: pick.n.a } : {}) });
  }
  return out;
}
