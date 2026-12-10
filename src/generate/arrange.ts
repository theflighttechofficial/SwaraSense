// Song arrangement: turns raga + style + settings into a full multi-track Song.
import { getRaga } from '../theory/ragas';
import { Grammar } from './grammar';
import { Rng } from './rng';
import { TALAS, lineBeatsFor, percCycle, type Kit, type Tala } from './rhythm';
import { STYLES, type BassStyle, type CounterStyle, type Harmony, type Register, type StyleId, type Structure, type GamakaStyle } from './styles';
import {
  alapana, buildLine, kalpanaswaram, makeLine, phraseNotes, shiftLine, tihai, transposeLine, varyLine, walkPitches, type Contour, type LineOpts,
} from './melody';
import { jitterPhrasing, phraseRhythm, phrasingFor, shapeOpts, type HookForm, type PhrasingId } from './phrasing';
import { assignGamakas } from './gamaka';
import { arpPart, bassPart, chooseChords, padPart } from './harmony';
import { lineRhythm } from './rhythm';
import { defaultMix, type DroneEv, type Hit, type MixChannel, type MixId, type NoteEv, type Section, type SectionKind, type Song, type TrackData } from './types';

export interface GenParams {
  ragaId: string;
  tonicPc: number; // 0 = C
  tonicOctave: number; // 4 => madhya Sa between C4 and B4
  style: StyleId;
  bpm: number;
  tala: string;
  structure: Structure;
  seed: number;
  density: number;
  gamaka: number;
  gamakaStyle: GamakaStyle;
  register: Register;
  motifRepeat: number;
  signature: boolean;
  tihaiEnd: boolean;
  harmony: Harmony;
  bass: BassStyle;
  arp: boolean;
  counter: CounterStyle;
  kit: Kit;
  groove: number;
  swing: number;
  fills: boolean;
  drone: boolean;
  bells: boolean;
  reverb: number;
  instruments: { lead: string; counter: string; pad: string; bass: string; arp: string };
  mix?: Partial<Record<MixId, Partial<MixChannel>>>;
  title?: string;
  /** Custom section order (Tamil 2020s studio). Overrides `structure` when set. */
  plan?: PlanItem[];
  /** Build the hook from one short repeated cell (A A A' resolve) so it is easy to sing back. */
  catchy?: boolean;
  /**
   * Melody generator version. Unset or 1 = the original generator (every style shares one rhythm
   * vocabulary and register), kept so seeds saved before 2.0.0-preview.4 still reproduce the same take.
   * 2 = per-style phrasing profiles (src/generate/phrasing.ts).
   */
  genVersion?: number;
  /** Version 2 only: use another style's phrasing (melody feel) instead of the style's own. */
  phrasing?: PhrasingId;
  /** Section-by-section mix of several takes (see src/generate/ideas.ts). generateSong ignores it; buildSong uses it. */
  ideas?: { seeds: number[]; pick: number[] };
}

/** The generator version new songs use. */
export const GEN_VERSION = 2;

export interface PlanItem { kind: SectionKind; name: string; lines: number; intensity: number }

export function paramsForStyle(style: StyleId, base: Partial<GenParams> = {}): GenParams {
  const s = STYLES[style];
  return {
    ragaId: 'kalyani',
    tonicPc: 1,
    tonicOctave: 4,
    seed: 1,
    ...base,
    style,
    bpm: s.bpm[2],
    tala: s.tala,
    structure: s.structure,
    density: s.density,
    gamaka: s.gamaka,
    gamakaStyle: s.gamakaStyle,
    register: s.register,
    motifRepeat: 0.6,
    signature: true,
    tihaiEnd: s.id === 'classical',
    harmony: s.harmony,
    bass: s.bass,
    arp: s.arp,
    counter: s.counter,
    kit: s.kit,
    groove: 0.6,
    swing: s.swing,
    fills: true,
    drone: s.drone,
    bells: !!s.bells,
    reverb: s.reverb,
    instruments: { ...s.instruments },
    plan: undefined,
    catchy: undefined,
    genVersion: base.genVersion ?? GEN_VERSION,
    phrasing: base.phrasing,
    ideas: undefined,
  };
}

const REGISTER: Record<Register, [number, number]> = { low: [-8, 10], mid: [-5, 15], high: [0, 19] };

type Plan = PlanItem;

function planFor(structure: Structure): Plan[] {
  switch (structure) {
    case 'loop':
      return [{ kind: 'pallavi', name: 'Pallavi', lines: 4, intensity: 0.65 }];
    case 'short':
      return [
        { kind: 'intro', name: 'Intro', lines: 2, intensity: 0.35 },
        { kind: 'pallavi', name: 'Pallavi', lines: 4, intensity: 0.65 },
        { kind: 'interlude', name: 'Interlude', lines: 2, intensity: 0.9 },
        { kind: 'charanam', name: 'Charanam', lines: 4, intensity: 0.75 },
        { kind: 'pallavi', name: 'Pallavi', lines: 2, intensity: 0.7 },
        { kind: 'outro', name: 'Outro', lines: 1, intensity: 0.4 },
      ];
    case 'classical':
      return [
        { kind: 'alapana', name: 'Alapana', lines: 5, intensity: 0 },
        { kind: 'pallavi', name: 'Pallavi', lines: 4, intensity: 0.6 },
        { kind: 'anupallavi', name: 'Anupallavi', lines: 4, intensity: 0.7 },
        { kind: 'charanam', name: 'Charanam', lines: 4, intensity: 0.7 },
        { kind: 'kalpanaswaram', name: 'Kalpanaswaram', lines: 4, intensity: 0.85 },
        { kind: 'tihai', name: 'Tihai', lines: 1, intensity: 0.9 },
      ];
    case 'ambient':
      return [
        { kind: 'alapana', name: 'Alapana', lines: 6, intensity: 0 },
        { kind: 'pallavi', name: 'Theme', lines: 4, intensity: 0.3 },
        { kind: 'alapana', name: 'Alapana', lines: 4, intensity: 0 },
      ];
    case 'full':
    default:
      return [
        { kind: 'intro', name: 'Intro', lines: 2, intensity: 0.35 },
        { kind: 'pallavi', name: 'Pallavi', lines: 4, intensity: 0.65 },
        { kind: 'interlude', name: 'Interlude 1', lines: 4, intensity: 0.9 },
        { kind: 'charanam', name: 'Charanam 1', lines: 5, intensity: 0.75 },
        { kind: 'pallavi', name: 'Pallavi', lines: 2, intensity: 0.7 },
        { kind: 'interlude', name: 'Interlude 2', lines: 4, intensity: 0.95 },
        { kind: 'charanam', name: 'Charanam 2', lines: 5, intensity: 0.8 },
        { kind: 'pallavi', name: 'Pallavi', lines: 4, intensity: 0.75 },
        { kind: 'outro', name: 'Outro', lines: 1, intensity: 0.4 },
      ];
  }
}

function strongNotes(g: Grammar): number[] {
  const ny = g.raga.nyasa.length ? g.raga.nyasa : [0];
  const out = new Set<number>([0]);
  for (const pc of ny) out.add(pc);
  if (g.isNote(7)) out.add(7);
  return [...out];
}

/** Tanpura plucks: Pa (or Ma / Ni), Sa, Sa, low Sa, then a breath. */
export function droneEvents(g: Grammar, lengthBeats: number, bpm: number): DroneEv[] {
  const first = g.isNote(7) ? -5 : g.isNote(5) ? -7 : g.isNote(11) ? -1 : -5;
  const order = [first, 0, 0, -12];
  const step = 0.9 * (bpm / 60); // beats between plucks
  const out: DroneEv[] = [];
  let i = 0;
  for (let t = 0; t < lengthBeats; ) {
    out.push({ t, p: order[i % 4], v: i % 4 === 0 ? 0.85 : 0.75 });
    i++;
    t += i % 4 === 0 ? step * 2 : step;
  }
  return out;
}

export function generateSong(p: GenParams): Song {
  const raga = getRaga(p.ragaId);
  const tala: Tala = TALAS[p.tala] ?? TALAS.adi;
  const style = STYLES[p.style] ?? STYLES.film80s;
  const rng = new Rng(p.seed);
  const [lo, hi] = REGISTER[p.register];
  const g = new Grammar(raga, lo, hi);
  const L = lineBeatsFor(tala);
  const B = tala.beats;
  const density = Math.max(0.05, Math.min(1, p.density));
  const strong = strongNotes(g);
  const mel = rng.fork(1);
  const top = Math.min(hi, 12 + (g.isNote(16) ? 4 : 2));
  // Generator v2: the style's phrasing shapes rhythm, register, leaps and repeats. The jitter uses its
  // own seeded stream so it never shifts the main random sequence.
  const ph = (p.genVersion ?? 1) >= 2 ? jitterPhrasing(phrasingFor(p.style, p.phrasing), new Rng((p.seed ^ 0x5bd1e995) >>> 0)) : null;
  const rhythmOf = (len: number, dens: number, r: Rng, o?: { endHold?: number; breath?: boolean }) => (ph ? phraseRhythm(len, dens, r, ph, o) : lineRhythm(len, dens, r, o));
  const shaped = (o: LineOpts): LineOpts => (ph ? shapeOpts(o, ph, lo, hi) : o);
  const mkLine = (r: Rng, len: number, dens: number, o: LineOpts, vel?: number) => (ph ? buildLine(g, r, phraseRhythm(len, dens, r, ph), shapeOpts(o, ph, lo, hi), vel) : makeLine(g, r, len, dens, o, vel));
  const nearest = (x: number) => g.nearestNote(Math.max(lo, Math.min(hi, x)));
  const startChoices = ph ? ph.starts.map(nearest) : null;
  const targetChoices = ph ? [...new Set(ph.targets.map(nearest))] : null;

  // ---- motifs (generated once, reused with variation) ----
  const signature = p.signature && raga.phrases.length ? phraseNotes(g, mel.pick(raga.phrases), density > 0.6 ? 0.25 : 0.5) : null;
  const lineA = (() => {
    const startP = mel.pick(startChoices ?? [0, strong[strong.length - 1], g.nearestNote(4)]);
    const targetP = () => mel.pick(targetChoices ?? strong);
    const contours: Contour[] = ph ? ph.contours : ['arch', 'wave', 'rise'];
    if (p.catchy) {
      // hook = one short cell, repeated, lifted one raga step, then resolved: easy to remember
      const cell = ph ? Math.max(1, Math.min(ph.hookCell, L / 2)) : Math.max(1, Math.min(2, L / 4));
      const n = Math.max(2, Math.round(L / cell));
      const cr = rhythmOf(cell, Math.min(1, density + 0.2), mel, { endHold: cell >= 2 ? 0.5 : 0.25, breath: false });
      const m = buildLine(g, mel, cr, shaped({ start: startP, target: ph ? targetP() : mel.pick(strong), contour: mel.pick(contours), peak: 9, low: -3 }));
      const form: HookForm = ph ? mel.pick(ph.hookForms) : 'repeat';
      // the contrasting cell of an A A B A hook, or the answer of a call-and-answer hook
      const alt = form === 'aaba' ? varyLine(g, mel, m, 0.7, g.up(m[m.length - 1]?.p ?? 0, 2)) : form === 'callAnswer' ? transposeLine(g, m, -1) : null;
      const out: NoteEv[] = [];
      for (let k = 0; k < n; k++) {
        const t0 = k * cell;
        if (t0 >= L - 1e-6) break;
        let c = k === n - 1 ? varyLine(g, mel, m, 0.6, mel.pick(strong))
          : form === 'sequence' && k > 0 ? transposeLine(g, m, k % 3)
          : form === 'aaba' && k === n - 2 && alt ? alt.map((x) => ({ ...x }))
          : form === 'callAnswer' && k % 2 === 1 && alt ? alt.map((x) => ({ ...x }))
          : form === 'repeat' && k === n - 2 && n >= 4 ? transposeLine(g, m, 1) : m.map((x) => ({ ...x }));
        if (k === n - 1 && c.length) { const last = c[c.length - 1]; last.d = Math.max(last.d, L - t0 - last.t); c = c.filter((x) => x.t < L - t0); }
        out.push(...shiftLine(c, t0));
      }
      return out;
    }
    const r = rhythmOf(L, density, mel);
    return buildLine(g, mel, r, shaped({ start: startP, target: targetP(), contour: mel.pick(contours), peak: 9, low: -3 }));
  })();
  if (signature && signature.length && !p.catchy) {
    // weave the raga's characteristic phrase into the opening line
    const sigLen = signature[signature.length - 1].t + signature[signature.length - 1].d;
    if (sigLen <= L * 0.75) {
      const keep = lineA.filter((n) => n.t + n.d <= L - sigLen - 0.01);
      const tail = shiftLine(signature, L - sigLen - (L - sigLen) % 1);
      lineA.length = 0;
      lineA.push(...keep, ...tail.filter((n) => n.t < L));
    }
  }
  const lineA2 = varyLine(g, mel, lineA, 0.5, mel.pick(strong.filter((x) => x !== lineA[lineA.length - 1]?.p).concat([7]).filter((x) => g.isNote(x))) ?? 0);
  const lineB = mkLine(mel, L, density, { start: g.nearestNote(7), target: g.nearestNote(7), contour: 'arch', peak: top, low: 2 });
  const lineA3 = varyLine(g, mel, lineA, 0.35, 0);
  const pallaviLines = [lineA, lineA2, lineB, lineA3];
  const charC = mkLine(mel, L, density, { start: g.nearestNote(7), target: g.nearestNote(12), contour: 'rise', peak: top + 2, low: 4 });
  const charC2 = varyLine(g, mel, charC, 0.5, g.nearestNote(7));
  const charD = mkLine(mel, L, Math.min(1, density + 0.1), { start: 12, target: g.nearestNote(7), contour: 'arch', peak: Math.min(hi, top + 4), low: 5 });
  const charD2 = varyLine(g, mel, charD, 0.6, 0);
  const charanamLines = [charC, charC2, charD, charD2];
  const anuLines = [
    mkLine(mel, L, density, { start: g.nearestNote(7), target: 12, contour: 'rise', peak: top + 2, low: 5 }),
    mkLine(mel, L, density, { start: 12, target: g.nearestNote(7), contour: 'arch', peak: top + 3 }),
  ];

  // ---- section-by-section melody ----
  const plan = p.plan?.length ? p.plan : planFor(p.structure);
  const sections: Section[] = [];
  const lead: NoteEv[] = [];
  const counter: NoteEv[] = [];
  const riffs: NoteEv[] = []; // rap-section loops, kept whatever the counter style
  const sectionIntensity: { start: number; end: number; intensity: number; kind: SectionKind }[] = [];
  let t = 0;
  let pallaviCount = 0;
  let charanamCount = 0;
  for (const sec of plan) {
    const start = t;
    const lines = sec.lines;
    const len = lines * L;
    const rs = rng.fork(sections.length + 11);
    switch (sec.kind) {
      case 'intro': {
        const slow = mkLine(rs, L, Math.max(0.1, density * 0.4), { start: 0, target: g.nearestNote(7), contour: 'arch', peak: 9 }, 0.6);
        lead.push(...shiftLine(slow, start));
        if (lines > 1) counter.push(...shiftLine(lineA, start + L).map((n) => ({ ...n, v: n.v * 0.8 })));
        break;
      }
      case 'pallavi': {
        const level = p.catchy ? 0 : Math.min(0.9, pallaviCount * 0.3 * (1 - p.motifRepeat * 0.4));
        for (let i = 0; i < lines; i++) {
          const src = pallaviLines[i % pallaviLines.length];
          const ln = level > 0.05 ? varyLine(g, rs, src, level) : src;
          lead.push(...shiftLine(ln, start + i * L));
        }
        pallaviCount++;
        break;
      }
      case 'anupallavi': {
        for (let i = 0; i < lines; i++) lead.push(...shiftLine(anuLines[i % 2], start + i * L));
        break;
      }
      case 'charanam': {
        const level = charanamCount * 0.35;
        for (let i = 0; i < lines; i++) {
          const isReturn = i === lines - 1 && sec.lines >= 5;
          const src = isReturn ? lineA : charanamLines[i % charanamLines.length];
          const ln = level > 0.05 && !isReturn ? varyLine(g, rs, src, level) : src;
          lead.push(...shiftLine(ln, start + i * L));
        }
        charanamCount++;
        break;
      }
      case 'interlude': {
        // sequence: a short fast motif climbing the raga, answered by the counter instrument
        const motifBeats = Math.min(2, B / 2);
        const mr = rhythmOf(motifBeats, Math.min(1, density + 0.35), rs, { endHold: 0.5, breath: false });
        const motif = buildLine(g, rs, mr, shaped({ start: rs.pick([0, 4, 7]), target: rs.pick([7, 12, 4]), contour: rs.pick(['rise', 'arch'] as Contour[]), peak: 12 }), 0.85);
        for (let i = 0; i < lines; i++) {
          const ls = start + i * L;
          const call: NoteEv[] = [];
          for (let k = 0; k * motifBeats < L / 2; k++) call.push(...shiftLine(transposeLine(g, motif, k), k * motifBeats));
          const answer = varyLine(g, rs, call, 0.4, i === lines - 1 ? 0 : g.nearestNote(7));
          if (i % 2 === 0) {
            lead.push(...shiftLine(call.filter((n) => n.t < L / 2), ls));
            counter.push(...shiftLine(answer.filter((n) => n.t < L / 2), ls + L / 2).map((n) => ({ ...n, v: n.v * 0.85 })));
          } else {
            counter.push(...shiftLine(call.filter((n) => n.t < L / 2), ls).map((n) => ({ ...n, v: n.v * 0.85 })));
            lead.push(...shiftLine(answer.filter((n) => n.t < L / 2), ls + L / 2));
          }
        }
        break;
      }
      case 'drop': {
        // the hook returns, an octave up when it fits, chopped short like a vocal chop
        const top12 = lineA.reduce((m, n) => Math.max(m, n.p), -99) + 12 <= hi + 5 ? 12 : 0;
        for (let i = 0; i < lines; i++) {
          const src = i % 2 === 0 ? lineA : lineA2;
          lead.push(...shiftLine(src.map((n) => ({ ...n, p: n.p + top12, d: Math.min(n.d, 0.45), v: Math.min(1, n.v * 1.05), g: undefined })), start + i * L));
        }
        break;
      }
      case 'rap': {
        // beat-led: a two-beat riff loops underneath while the lead rests (room for a rap verse)
        const rr = rhythmOf(2, 0.7, rs, { endHold: 0.5, breath: true });
        const riff = buildLine(g, rs, rr, shaped({ start: 0, target: g.nearestNote(7), contour: 'wave', peak: 7, low: -5 }), 0.6);
        for (let k = 0; k * 2 < len - 1e-6; k++) riffs.push(...shiftLine(riff, start + k * 2).filter((n) => n.t < start + len));
        break;
      }
      case 'alapana':
        lead.push(...shiftLine(alapana(g, rs, len), start));
        break;
      case 'kalpanaswaram':
        lead.push(...shiftLine(kalpanaswaram(g, rs, L, lines), start));
        break;
      case 'tihai':
        lead.push(...shiftLine(tihai(g, rs, L), start));
        break;
      case 'outro': {
        const ln = varyLine(g, rs, lineA, 0.2, 0);
        lead.push(...shiftLine(ln, start));
        break;
      }
    }
    t += len;
    sections.push({ name: sec.name, kind: sec.kind, start, end: t });
    sectionIntensity.push({ start, end: t, intensity: sec.intensity, kind: sec.kind });
  }
  let length = t;
  const lastSec = plan[plan.length - 1];
  if (p.tihaiEnd && lastSec.kind !== 'tihai' && lastSec.kind !== 'alapana') {
    // replace the final line with a tihai landing on the closing sam
    const s = sections[sections.length - 1];
    const cut = s.end - L;
    for (let i = lead.length - 1; i >= 0; i--) if (lead[i].t >= cut) lead.splice(i, 1);
    lead.push(...shiftLine(tihai(g, rng.fork(77), L), cut));
  }
  const endNote = lead.reduce((m, n) => Math.max(m, n.t + n.d), 0);
  if (endNote > length) length = Math.ceil(endNote / B) * B;
  // let the final note ring
  const lastLead = lead.reduce<NoteEv | null>((m, n) => (!m || n.t > m.t ? n : m), null);
  if (lastLead) { lastLead.p = lastLead.p === 12 ? 12 : 0; lastLead.d = Math.max(lastLead.d, 2); length = Math.max(length, Math.ceil((lastLead.t + lastLead.d) / B) * B); }

  // ---- counter melody ----
  const crng = rng.fork(5);
  if (p.counter === 'shadow') {
    counter.length = 0;
    for (const n of lead) {
      if (n.d < 0.24 && crng.chance(0.5)) continue;
      counter.push({ ...n, t: n.t + 0.25, d: Math.max(0.2, n.d - 0.05), v: n.v * 0.72, g: n.g ? { ...n.g } : undefined });
    }
  } else if (p.counter === 'fills') {
    const sorted = [...lead].sort((a, b) => a.t - b.t);
    for (let i = 0; i < sorted.length; i++) {
      const n = sorted[i];
      const next = sorted[i + 1];
      const gapEnd = next ? next.t : n.t + n.d;
      const room = gapEnd - (n.t + 0.5);
      const sec = sectionIntensity.find((s) => n.t >= s.start && n.t < s.end);
      if (!sec || sec.kind === 'interlude' || sec.kind === 'drop' || sec.kind === 'rap' || room < 1.5 || !crng.chance(0.7)) continue;
      const k = room >= 3 ? 4 : 3;
      const target = next ? next.p : 0;
      const ps = walkPitches(g, crng, k, { start: g.nearestNote(target + (crng.chance(0.5) ? 5 : -4)), target: g.nearestNote(target + (crng.chance(0.5) ? 2 : 0)), contour: 'fall' });
      const stepD = Math.min(0.5, (room - 0.25) / k);
      const t0 = gapEnd - stepD * k - 0.25;
      ps.forEach((pp, j) => counter.push({ t: t0 + j * stepD, d: stepD * 1.1, p: pp + (pp < 3 ? 12 : 0), v: 0.6 }));
    }
  } else if (p.counter === 'none') {
    counter.length = 0;
  }
  // response style keeps the interlude call/response already written
  counter.push(...riffs);

  // ---- gamakas ----
  assignGamakas(lead, g, p.gamaka, p.gamakaStyle, p.bpm, rng.fork(9));
  assignGamakas(counter.filter((n) => !n.g), g, p.gamaka * 0.6, p.gamakaStyle, p.bpm, rng.fork(10));

  // ---- harmony ----
  const hrng = rng.fork(13);
  const barBeats = tala.bar;
  const chordRegion = sections.filter((s) => s.kind !== 'alapana');
  const chordLength = length;
  const harmonyOn = p.harmony !== 'none';
  let chords = harmonyOn ? chooseChords(g, lead, sections, chordLength, barBeats, p.harmony === 'drone' ? 'drone' : 'chords', hrng) : [];
  // no harmony during alapana
  chords = chords.filter((c) => chordRegion.some((s) => c.t >= s.start && c.t < s.end));
  const pad = harmonyOn ? padPart(chords) : [];
  const bassNotes = harmonyOn ? bassPart(g, chords.filter((c) => {
    const s = sectionIntensity.find((x) => c.t >= x.start && c.t < x.end);
    return !s || s.kind !== 'intro' || s.intensity > 0.3;
  }), p.bass, hrng) : [];
  const arpKind = (['guitar', 'harp', 'pluck', 'santoor', 'epiano'].includes(p.instruments.arp) ? p.instruments.arp : 'guitar') as 'guitar' | 'harp' | 'pluck' | 'santoor' | 'epiano';
  const arp = harmonyOn && p.arp ? arpPart(chords.filter((c) => {
    const s = sectionIntensity.find((x) => c.t >= x.start && c.t < x.end);
    return s && s.kind !== 'intro' && s.kind !== 'outro';
  }), arpKind, hrng) : [];

  // ---- percussion ----
  const prng = rng.fork(17);
  const hits: Hit[] = [];
  const riserBeats = 1.7 * (p.bpm / 60);
  for (const [si, s] of sectionIntensity.entries()) {
    if (s.intensity <= 0 || p.kit === 'none') continue;
    const cycles = Math.round((s.end - s.start) / B);
    const intoDrop = sectionIntensity[si + 1]?.kind === 'drop';
    for (let c = 0; c < cycles; c++) {
      const cs = s.start + c * B;
      const fill = p.fills && c === cycles - 1;
      const inten = Math.min(1, s.intensity * (0.6 + 0.6 * p.groove));
      let cyc = percCycle(p.kit, tala, inten, prng, fill && !intoDrop, p.swing);
      if (intoDrop && c === cycles - 1) {
        // build-up: snare roll speeding up, then half a beat of silence before the drop
        const from = Math.max(0, B - 4);
        cyc = cyc.filter((h) => h.t < from);
        for (let t2 = from; t2 < B - 0.5 - 1e-6; t2 += t2 < from + 2 ? 0.5 : 0.25) cyc.push({ t: t2, s: 'snare', v: 0.35 + 0.55 * ((t2 - from) / 3.5) });
      }
      for (const h of cyc) hits.push({ ...h, t: h.t + cs });
    }
    if (intoDrop) hits.push({ t: Math.max(s.start, s.end - riserBeats), s: 'riser', v: 0.8 });
    if (s.kind === 'drop') hits.push({ t: s.start, s: 'impact', v: 0.9 }, { t: s.start, s: 'crash', v: 0.6 });
    if (p.kit === 'kit' || p.kit === 'electro') if (s.kind === 'interlude' || s.kind === 'charanam') hits.push({ t: s.start, s: 'crash', v: 0.6 });
    if (p.bells && (s.kind === 'pallavi' || s.kind === 'intro')) hits.push({ t: s.start, s: 'bell', v: 0.55 });
  }
  if (p.bells) hits.push({ t: length - B, s: 'bell', v: 0.5 });
  // final hit on the closing sam
  if (p.kit !== 'none' && lastSec.intensity > 0) hits.push({ t: Math.floor(endNote / B) * B >= length ? length - B : Math.ceil(endNote - 0.01), s: p.kit === 'mridangam' ? 'dhin' : p.kit === 'tabla' || p.kit === 'bhajan' ? 'dha' : 'crash', v: 0.8 });

  const drone = p.drone ? droneEvents(g, length, p.bpm) : [];
  const mix = defaultMix();
  if (p.mix) for (const k of Object.keys(p.mix) as MixId[]) mix[k] = { ...mix[k], ...p.mix[k] };
  mix.lead.reverb = Math.min(1, p.reverb * 0.9 + 0.05);

  const tracks: TrackData[] = [
    { id: 'lead', instrument: p.instruments.lead, notes: lead.sort((a, b) => a.t - b.t) },
    { id: 'counter', instrument: p.instruments.counter, notes: counter.sort((a, b) => a.t - b.t) },
    { id: 'pad', instrument: p.instruments.pad, notes: pad },
    { id: 'bass', instrument: p.instruments.bass, notes: bassNotes },
    { id: 'arp', instrument: p.instruments.arp, notes: arp },
  ];
  return {
    title: p.title ?? `${raga.name} · ${style.name}`,
    ragaId: raga.id,
    tonicMidi: 12 * (p.tonicOctave + 1) + p.tonicPc,
    bpm: p.bpm,
    tala: tala.id,
    beatsPerCycle: B,
    lengthBeats: length,
    sections,
    tracks,
    hits: hits.sort((a, b) => a.t - b.t),
    drone,
    droneInstrument: 'tanpura',
    style: style.id,
    seed: p.seed,
    reverbSize: 1.2 + p.reverb * 2.6,
    mix,
  };
}

/** Build a song around a user-written melody (Compose view): accompaniment follows the chosen style. */
export function arrangeMelody(melody: NoteEv[], namedSections: { name: string; start: number }[], p: GenParams, loops = 1): Song {
  const raga = getRaga(p.ragaId);
  const tala: Tala = TALAS[p.tala] ?? TALAS.adi;
  const B = tala.beats;
  const g = new Grammar(raga, -24, 36);
  const rng = new Rng(p.seed);
  const melEnd = melody.reduce((m, n) => Math.max(m, n.t + n.d), 0);
  const unitLen = Math.max(B, Math.ceil(melEnd / B) * B);
  const lead: NoteEv[] = [];
  for (let k = 0; k < loops; k++) lead.push(...shiftLine(melody, k * unitLen));
  const length = unitLen * loops;
  const sections: Section[] = [];
  const named = namedSections.length ? namedSections : [{ name: 'Melody', start: 0 }];
  for (let k = 0; k < loops; k++) {
    named.forEach((s, i) => {
      const end = i + 1 < named.length ? named[i + 1].start : unitLen;
      if (end > s.start) sections.push({ name: s.name, kind: 'composed', start: s.start + k * unitLen, end: end + k * unitLen });
    });
  }
  assignGamakas(lead.filter((n) => !n.g), g, p.gamaka, p.gamakaStyle, p.bpm, rng.fork(9));
  const harmonyOn = p.harmony !== 'none';
  const chords = harmonyOn ? chooseChords(g, lead, sections, length, tala.bar, p.harmony === 'drone' ? 'drone' : 'chords', rng.fork(13)) : [];
  const counter: NoteEv[] = p.counter === 'shadow' ? lead.filter((n) => n.d >= 0.24).map((n) => ({ ...n, t: n.t + 0.25, d: Math.max(0.2, n.d - 0.05), v: n.v * 0.7, g: n.g ? { ...n.g } : undefined })) : [];
  const hits: Hit[] = [];
  const prng = rng.fork(17);
  const cycles = Math.round(length / B);
  for (let c = 0; c < cycles; c++) {
    for (const h of percCycle(p.kit, tala, 0.45 + 0.4 * p.groove, prng, p.fills && (c + 1) % 4 === 0, p.swing)) hits.push({ ...h, t: h.t + c * B });
  }
  const arpKind = (['guitar', 'harp', 'pluck', 'santoor', 'epiano'].includes(p.instruments.arp) ? p.instruments.arp : 'guitar') as 'guitar' | 'harp' | 'pluck' | 'santoor' | 'epiano';
  const mix = defaultMix();
  if (p.mix) for (const k of Object.keys(p.mix) as MixId[]) mix[k] = { ...mix[k], ...p.mix[k] };
  return {
    title: p.title ?? `My ${raga.name} melody`,
    ragaId: raga.id,
    tonicMidi: 12 * (p.tonicOctave + 1) + p.tonicPc,
    bpm: p.bpm,
    tala: tala.id,
    beatsPerCycle: B,
    lengthBeats: length,
    sections,
    tracks: [
      { id: 'lead', instrument: p.instruments.lead, notes: lead },
      { id: 'counter', instrument: p.instruments.counter, notes: counter },
      { id: 'pad', instrument: p.instruments.pad, notes: harmonyOn ? padPart(chords) : [] },
      { id: 'bass', instrument: p.instruments.bass, notes: harmonyOn ? bassPart(g, chords, p.bass, rng.fork(3)) : [] },
      { id: 'arp', instrument: p.instruments.arp, notes: harmonyOn && p.arp ? arpPart(chords, arpKind, rng.fork(4)) : [] },
    ],
    hits: hits.sort((a, b) => a.t - b.t),
    drone: p.drone ? droneEvents(g, length, p.bpm) : [],
    droneInstrument: 'tanpura',
    style: p.style,
    seed: p.seed,
    reverbSize: 1.2 + p.reverb * 2.6,
    mix,
  };
}
