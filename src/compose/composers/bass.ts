// Bass player (FEATURES.md F6.3). Complexity grows the vocabulary: root, then root and fifth, then a walking line
// with approach notes, then syncopation with pickups, dead notes and slides. Intensity sets velocity, how many
// onsets play and how often the line jumps an octave. The 2.0 generator's five bass styles are kept as "classic"
// players that reproduce its lines exactly (classicBass is a copy of src/generate/harmony.ts bassPart).
import type { Grammar } from '../../generate/grammar';
import type { Rng } from '../../generate/rng';
import type { NoteEv } from '../../generate/types';
import { bassPc, chordTones } from '../chords/model';
import type { MusicalContext } from '../context';
import type { PartNote, PlayerParams, TrackPart } from '../part';
import { clamp01, drawOf, effOf, fitPc, grammarFor, grid, monophonic, pc, spansOf, strengthAt, velOf, clip, type Span } from './common';

export const BASS_STYLES = [
  { id: 'player', label: 'Bass player (complexity sets the style)' },
  { id: 'root', label: 'Classic: root and fifth' },
  { id: 'walking', label: 'Classic: walking' },
  { id: 'syncopated', label: 'Classic: syncopated' },
  { id: 'pulse', label: 'Classic: 8th-note pulse' },
  { id: 'kuthu', label: 'Classic: kuthu bounce' },
] as const;

export type ClassicBassStyle = 'root' | 'walking' | 'syncopated' | 'pulse' | 'kuthu';
const CLASSIC: readonly string[] = ['root', 'walking', 'syncopated', 'pulse', 'kuthu'];

/** A chord as the 2.0 generator kept it: root and tones as pitch classes from Sa, in shape order. */
export interface ClassicChord { t: number; d: number; root: number; tones: number[] }

/** The 2.0 generator's bass line (src/generate/harmony.ts bassPart), unchanged, so the classic players match it. */
export function classicBass(g: Grammar, chords: ClassicChord[], style: ClassicBassStyle, rng: Rng): NoteEv[] {
  const out: NoteEv[] = [];
  const low = (p: number) => (((p % 12) + 12) % 12) - 24 + (p % 12 > 7 ? -12 : 0);
  chords.forEach((c, ci) => {
    const r = low(c.root);
    const fifth = c.tones.includes((c.root + 7) % 12) ? r + 7 : c.tones.length > 1 ? low(c.tones[1]) : r;
    const next = chords[ci + 1] ? low(chords[ci + 1].root) : r;
    for (let b = 0; b < c.d - 1e-6; b += 1) {
      const t = c.t + b;
      const left = c.d - b;
      switch (style) {
        case 'root':
          if (b % 4 === 0) out.push({ t, d: Math.min(2, left), p: r, v: 0.8 });
          else if (b % 4 === 2) out.push({ t, d: Math.min(2, left), p: fifth, v: 0.65 });
          break;
        case 'walking': {
          let p = r;
          if (b % 4 === 1) p = rng.chance(0.5) ? fifth : r + 12;
          else if (b % 4 === 2) p = fifth;
          else if (b % 4 === 3) p = next > r ? g.down(next) : g.up(next);
          if (p < -30) p += 12;
          out.push({ t, d: Math.min(1, left), p, v: b % 4 === 0 ? 0.85 : 0.65 });
          break;
        }
        case 'syncopated':
          if (b % 4 === 0) out.push({ t, d: 0.75, p: r, v: 0.85 });
          if (b % 4 === 1) out.push({ t: t + 0.5, d: 0.5, p: r, v: 0.6 });
          if (b % 4 === 2) out.push({ t: t + 0.5, d: 0.75, p: fifth, v: 0.7 });
          break;
        case 'pulse':
          out.push({ t, d: 0.45, p: r, v: 0.75 }, { t: t + 0.5, d: 0.45, p: r, v: 0.6 });
          break;
        case 'kuthu':
          out.push({ t, d: 0.4, p: r, v: 0.9 }, { t: t + 0.5, d: 0.3, p: b % 2 ? r + 12 : r, v: 0.6 });
          break;
      }
    }
  });
  return out.filter((n) => n.d > 0.05);
}

/** A chord-track chord as a classic chord (root, then its tones). */
export function toClassic(c: { t: number; d: number; root: number; quality: string; extensions: string[] }): ClassicChord {
  return { t: c.t, d: c.d, root: pc(c.root), tones: chordTones(c) };
}

/**
 * The same for the bass line of composer version 5: it plays the note under the slash (V/7, or Sa held under the
 * intro), where the older versions played the chord's root against the other players' bass note.
 */
function overSlash(c: { t: number; d: number; root: number; quality: string; extensions: string[]; bass?: number }): ClassicChord {
  const plain = toClassic(c), low = bassPc(c);
  return low === plain.root ? plain : { ...plain, root: low, tones: plain.tones.includes(low) ? [low, ...plain.tones.filter((x) => x !== low)] : [low] };
}

interface Pick { t: number; st: number; first: boolean }

function playerLine(ctx: MusicalContext, params: PlayerParams, rng: Rng): PartNote[] {
  const draw = drawOf(params);
  const g = grammarFor(ctx.raga);
  const rr = rng.fork(1), pr = rng.fork(2);
  const cx = clamp01(params.complexity);
  const tier = cx < 0.25 ? 0 : cx < 0.5 ? 1 : cx < 0.75 ? 2 : 3;
  const nadai = ctx.tala.nadai;
  const sub = nadai === 4 ? (tier === 3 ? 4 : 2) : nadai;
  const spans = spansOf(ctx, params);
  const out: PartNote[] = [];
  let prev: number | undefined;

  const chooseOnsets = (s: Span, e: number): Pick[] => {
    const picks: Pick[] = [];
    for (const t of grid(s.t, s.t + s.d, sub)) {
      const u = draw(rr); // drawn for every grid point, so intensity changes only which onsets pass
      const st = strengthAt(ctx, t);
      if (Math.abs(t - s.t) < 1e-6 && (s.change || st >= 0.55)) { picks.push({ t, st, first: s.change }); continue; }
      const ok = tier === 0 ? st >= 0.55 : tier <= 2 ? st >= 0.4 : true;
      if (!ok) continue;
      const p = clamp01(e * (0.7 + 0.6 * s.section.density) + st * 0.7 - (tier === 3 ? 0.45 : 0.3));
      if (u < p) picks.push({ t, st, first: false });
    }
    return picks;
  };

  spans.forEach((s, si) => {
    const e = effOf(params, s.section);
    const range = s.section.register.bass;
    const bpc = bassPc(s.chord);
    const root = fitPc(bpc, range, prev ?? range.lo + 4);
    const tones = chordTones(s.chord);
    const fifthPc = tones.includes(pc(s.chord.root + 7)) ? pc(s.chord.root + 7) : tones.find((x) => x !== bpc) ?? bpc;
    const fifth = fitPc(fifthPc, range, root + 5);
    const nextS = spans[si + 1];
    const nextRoot = nextS ? fitPc(bassPc(nextS.chord), range, root) : root;
    const picks = chooseOnsets(s, e);
    picks.forEach((pk, i) => {
      const end = i + 1 < picks.length ? picks[i + 1].t : s.t + s.d;
      const lastBeforeChange = i === picks.length - 1 && nextS?.change && picks.length > 1;
      let p = root, a: string | undefined;
      let d = (end - pk.t) * (tier === 3 ? 0.62 : 0.92);
      if (pk.first || i === 0) p = root;
      else if (tier === 1) p = pk.st >= 0.75 || draw(pr) < 0.3 ? root : fifth;
      else if (tier >= 2) {
        if (lastBeforeChange && nextRoot !== root) {
          // approach the next root by one raga step from the side it is coming from
          const ap = nextRoot > root ? g.down(nextRoot) : g.up(nextRoot);
          p = ap >= range.lo && ap <= range.hi ? ap : fitPc(pc(ap), range, nextRoot);
        } else {
          const r = draw(pr);
          p = r < 0.4 ? fifth : r < 0.6 && root + 12 <= range.hi ? root + 12 : r < 0.8 ? fitPc(tones[Math.min(1, tones.length - 1)], range, root + 3) : root;
        }
        if (tier === 3 && pk.st < 0.2 && draw(pr) < 0.35) { a = 'mute'; p = root; d = Math.min(d, 0.12); }
        else if (tier === 3 && e > 0.7 && pk.st < 0.4 && root + 12 <= range.hi && draw(pr) < 0.25) p = root + 12;
      }
      const n: PartNote = { t: pk.t, d: Math.max(0.08, d), p, v: velOf(e, pk.st, 0.4, 0.45, 0.12) * (a === 'mute' ? 0.55 : 1) };
      if (a) n.a = a;
      // slide into a new root from the last note when the line moves far and plays hard
      if (pk.first && tier >= 2 && e > 0.6 && prev !== undefined && Math.abs(root - prev) >= 3 && draw(pr) < 0.5) n.g = { kind: 'slide', ref: prev };
      out.push(n);
      prev = p;
    });
  });
  return monophonic(out);
}

export function composeBass(ctx: MusicalContext, params: PlayerParams, rng: Rng): TrackPart {
  const style = CLASSIC.includes(params.style) ? params.style : 'player';
  let notes: PartNote[];
  if (style !== 'player') {
    const chords = spansOf(ctx, params).filter((s) => s.change || s.t === s.section.start).map((s, i, arr) => {
      const end = arr[i + 1]?.t ?? ctx.length;
      return ((params.version ?? 3) >= 5 ? overSlash : toClassic)({ ...s.chord, t: s.t, d: end - s.t });
    });
    // the 2.0 line, made one note at a time where a short chord (cut at a section start) let two notes overlap
    notes = monophonic(classicBass(grammarFor(ctx.raga), chords, style as ClassicBassStyle, rng));
  } else notes = playerLine(ctx, params, rng);
  return { composer: 'bass', style, notes: clip(notes, ctx.length), hits: [], fills: [] };
}
