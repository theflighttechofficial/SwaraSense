// Talas, melodic rhythm cells and percussion pattern generation for every kit.
import type { Hit } from './types';
import { Rng } from './rng';

export type Anga = 'clap' | 'wave' | 'f1' | 'f2' | 'f3' | 'f4' | '-';

export interface Tala {
  id: string;
  name: string;
  beats: number;
  groups: number[];
  angas: Anga[];
  bar: number; // beats per bar for harmony
  note: string;
}

export const TALAS: Record<string, Tala> = {
  adi: { id: 'adi', name: 'Adi', beats: 8, groups: [4, 2, 2], angas: ['clap', 'f1', 'f2', 'f3', 'clap', 'wave', 'clap', 'wave'], bar: 4, note: '8 counts · 4+2+2 · most film songs' },
  rupaka: { id: 'rupaka', name: 'Rupakam', beats: 6, groups: [2, 4], angas: ['clap', 'wave', 'clap', 'f1', 'f2', 'f3'], bar: 3, note: '6 counts · 2+4' },
  misra_chapu: { id: 'misra_chapu', name: 'Misra Chapu', beats: 7, groups: [3, 2, 2], angas: ['wave', '-', '-', 'clap', '-', 'clap', '-'], bar: 7, note: '7 counts · 3+2+2' },
  khanda_chapu: { id: 'khanda_chapu', name: 'Khanda Chapu', beats: 5, groups: [2, 3], angas: ['clap', '-', 'clap', '-', '-'], bar: 5, note: '5 counts · 2+3' },
  dadra: { id: 'dadra', name: 'Dadra (6/8)', beats: 6, groups: [3, 3], angas: ['clap', '-', '-', 'wave', '-', '-'], bar: 6, note: '6 counts · 3+3 · light & romantic' },
  keherwa: { id: 'keherwa', name: 'Keherwa (4/4)', beats: 8, groups: [4, 4], angas: ['clap', '-', '-', '-', 'wave', '-', '-', '-'], bar: 4, note: '8 counts · 4+4 · film groove' },
  // 3.0 (Phase 7d): Hindustani talas. Claps are tali, a wave is khali (the open vibhag).
  teentaal: { id: 'teentaal', name: 'Teentaal (Hindustani)', beats: 16, groups: [4, 4, 4, 4], angas: ['clap', '-', '-', '-', 'clap', '-', '-', '-', 'wave', '-', '-', '-', 'clap', '-', '-', '-'], bar: 4, note: '16 counts · 4+4+4+4 · khali on 9' },
  rupak: { id: 'rupak', name: 'Rupak (Hindustani)', beats: 7, groups: [3, 2, 2], angas: ['wave', '-', '-', 'clap', '-', 'clap', '-'], bar: 7, note: '7 counts · 3+2+2 · starts on khali' },
  // 3.0 (Phase 15): Arabic iqa'at. A clap is a dum (the low stroke), a wave a tek (the high one); strokes between the
  // counts belong to the percussion player (src/compose/composers/world.ts).
  maqsum: { id: 'maqsum', name: 'Maqsum (Arabic)', beats: 4, groups: [2, 2], angas: ['clap', '-', 'clap', 'wave'], bar: 4, note: '4 counts · dum tek - tek dum - tek' },
  baladi: { id: 'baladi', name: 'Baladi (Arabic)', beats: 4, groups: [2, 2], angas: ['clap', '-', 'clap', 'wave'], bar: 4, note: '4 counts · dum dum - tek dum - tek' },
  saidi: { id: 'saidi', name: "Sa'idi (Arabic)", beats: 4, groups: [2, 2], angas: ['clap', '-', 'clap', 'wave'], bar: 4, note: '4 counts · dum tek - dum dum - tek · dance' },
  samai: { id: 'samai', name: "Sama'i thaqil (Arabic)", beats: 10, groups: [3, 2, 2, 3], angas: ['clap', '-', '-', 'wave', '-', 'clap', 'clap', 'wave', '-', '-'], bar: 10, note: '10 counts · 3+2+2+3' },
  // Javanese gong cycles, counted from the gong. A clap is the gong or a kenong, a wave a kempul.
  lancaran: { id: 'lancaran', name: 'Lancaran (gamelan)', beats: 16, groups: [4, 4, 4, 4], angas: ['clap', '-', '-', '-', 'clap', '-', 'wave', '-', 'clap', '-', 'wave', '-', 'clap', '-', 'wave', '-'], bar: 4, note: '16 counts · gong on 1, a kenong every 4' },
  ketawang: { id: 'ketawang', name: 'Ketawang (gamelan)', beats: 16, groups: [8, 8], angas: ['clap', '-', '-', '-', '-', '-', '-', '-', 'clap', '-', '-', '-', 'wave', '-', '-', '-'], bar: 4, note: '16 counts · gong on 1, kenong on 9 · calm' },
};

export function lineBeatsFor(tala: Tala): number {
  return tala.beats * Math.ceil(7 / tala.beats);
}

export interface RhythmItem { d: number; rest?: boolean }

const CELLS: Record<'slow' | 'medium' | 'fast', number[][]> = {
  slow: [[2], [1, 1], [1.5, 0.5], [3, 1], [1, 1], [2]],
  medium: [[1], [0.5, 0.5], [0.75, 0.25], [1.5, 0.5], [0.5, 1, 0.5], [1], [0.5, 0.5]],
  fast: [[0.25, 0.25, 0.25, 0.25], [0.5, 0.25, 0.25], [0.25, 0.25, 0.5], [0.5, 0.5], [0.25, 0.25, 0.25, 0.25]],
};

/** Rhythm for one melodic line: cells chosen by density, ending on a held note and (sometimes) a breath. */
export function lineRhythm(lengthBeats: number, density: number, rng: Rng, opts: { endHold?: number; breath?: boolean } = {}): RhythmItem[] {
  const endHold = opts.endHold ?? (density > 0.75 ? 1 : rng.pick([1.5, 2, 2]));
  const breath = opts.breath ?? rng.chance(0.55);
  const restLen = breath ? (lengthBeats - endHold >= 2 ? rng.pick([0.5, 1]) : 0.5) : 0;
  const body = Math.max(0, lengthBeats - endHold - restLen);
  const items: RhythmItem[] = [];
  let used = 0;
  while (used < body - 1e-6) {
    const remain = body - used;
    const w: [keyof typeof CELLS, number][] = [
      ['slow', Math.max(0.05, 1 - density * 1.6)],
      ['medium', 0.8],
      ['fast', Math.max(0.02, density * 1.4 - 0.25)],
    ];
    const kind = rng.weighted(w);
    let cell = rng.pick(CELLS[kind]);
    let sum = cell.reduce((a, b) => a + b, 0);
    if (sum > remain + 1e-6) {
      cell = remain >= 1 ? [1] : remain >= 0.5 ? [0.5] : [remain];
      sum = cell.reduce((a, b) => a + b, 0);
      if (sum > remain + 1e-6) cell = [remain];
    }
    for (const d of cell) items.push({ d });
    used += cell.reduce((a, b) => a + b, 0);
  }
  items.push({ d: endHold });
  if (restLen > 0) items.push({ d: restLen, rest: true });
  return items;
}

/** Free-flowing rhythm for alapana (long, uneven notes). */
export function alapanaRhythm(lengthBeats: number, rng: Rng): RhythmItem[] {
  const items: RhythmItem[] = [];
  let used = 0;
  while (used < lengthBeats - 0.5) {
    const d = Math.min(lengthBeats - used, rng.pick([0.5, 0.75, 1, 1.5, 2, 3]));
    items.push({ d });
    used += d;
    if (rng.chance(0.12) && used < lengthBeats - 1) { items.push({ d: 1, rest: true }); used += 1; }
  }
  return items;
}

// ---------------------------------------------------------------- percussion

export type Kit = 'mridangam' | 'tabla' | 'kit' | 'kuthu' | 'electro' | 'lofi' | 'bhajan' | 'soft' | 'pop' | 'house' | 'trap' | 'epic'
  | 'kuthuEdm' | 'gaana' | 'mass' | 'boombap' | 'melody2k' | 'none';

export const KITS: { id: Kit; name: string }[] = [
  { id: 'mridangam', name: 'Mridangam + ghatam' },
  { id: 'tabla', name: 'Tabla' },
  { id: 'kit', name: 'Drum kit' },
  { id: 'kuthu', name: 'Kuthu (parai + thavil)' },
  { id: 'electro', name: 'Electronic + tabla' },
  { id: 'lofi', name: 'Lo-fi' },
  { id: 'bhajan', name: 'Bhajan (tabla + manjira)' },
  { id: 'soft', name: 'Soft (shaker + rim)' },
  { id: 'pop', name: 'Modern pop (808 + claps)' },
  { id: 'house', name: 'EDM / house (4 on the floor)' },
  { id: 'trap', name: 'Trap (rolling hats + 808)' },
  { id: 'epic', name: 'Cinematic (big drums)' },
  { id: 'kuthuEdm', name: 'Kuthu × EDM (parai + 4-on-floor + 808)' },
  { id: 'gaana', name: 'Gaana (dholak, claps, tambourine)' },
  { id: 'mass', name: 'Mass BGM (taiko, 808, snare)' },
  { id: 'boombap', name: 'Boom-bap hip-hop' },
  { id: 'melody2k', name: 'Soft 2020s melody (snaps + soft 808)' },
  { id: 'none', name: 'None' },
];

const S16 = 4; // slots per beat

function grid(tokens: string[], beatsPerToken: number, start: number, vel = 0.8): Hit[] {
  const out: Hit[] = [];
  tokens.forEach((tok, i) => {
    if (!tok || tok === '.') return;
    for (const s of tok.split('+')) out.push({ t: start + i * beatsPerToken, s, v: vel });
  });
  return out;
}

function groupStarts(groups: number[]): number[] {
  const out: number[] = [];
  let b = 0;
  for (const g of groups) { out.push(b); b += g; }
  return out;
}

/** One cycle of percussion. intensity 0..1; fill = last cycle of a section. */
export function percCycle(kit: Kit, tala: Tala, intensity: number, rng: Rng, fill: boolean, swing = 0): Hit[] {
  if (kit === 'none' || intensity <= 0) return [];
  const B = tala.beats;
  let hits: Hit[] = [];
  const four = tala.groups.every((g) => g % 2 === 0) && B % 4 === 0;

  if (kit === 'mridangam') {
    if (tala.id === 'adi') {
      const A = ['thom', '.', 'nam', 'ka', 'dhi', '.', 'nam', '.'];
      const Bp = ['tha', 'ka', 'dhin', '.', 'nam', 'ka', 'dhi', 'ka'];
      const Bend = ['tha', 'ka', 'dhin', 'ka', 'dhin', '.', 'thom', 'ka'];
      hits = grid([...A, ...Bp, ...A, ...(rng.chance(0.5) ? Bend : Bp)], 1 / S16, 0);
    } else {
      for (const [gi, gs] of groupStarts(tala.groups).entries()) {
        const len = tala.groups[gi];
        hits.push({ t: gs, s: gi === 0 ? 'dhin' : 'thom', v: 0.9 });
        for (let b = 0; b < len; b++) {
          if (b > 0) hits.push({ t: gs + b, s: b % 2 ? 'nam' : 'dhi', v: 0.7 });
          if (intensity > 0.4) hits.push({ t: gs + b + 0.5, s: rng.chance(0.5) ? 'ka' : 'tha', v: 0.45 });
        }
      }
    }
    if (intensity > 0.6) {
      for (let b = 0; b < B; b++) if (rng.chance(0.55)) hits.push({ t: b + 0.5, s: rng.chance(0.7) ? 'gha' : 'gha_low', v: 0.5 });
    }
    if (intensity < 0.45) hits = hits.filter((h) => h.s !== 'ka');
  } else if (kit === 'tabla' || kit === 'bhajan') {
    if (tala.id === 'dadra' || tala.id === 'rupaka') {
      hits = grid(['dha', 'dhinT', 'na', 'dha', 'tin', 'na'], 1, 0);
      if (intensity > 0.55) hits.push(...grid(['.', 'ke', '.', '.', 'ke', '.'], 1, 0.5, 0.45));
    } else if (tala.id === 'misra_chapu') {
      hits = grid(['tin', 'tin', 'na', 'dhinT', 'na', 'dhinT', 'na'], 1, 0);
    } else if (tala.id === 'khanda_chapu') {
      hits = grid(['dhinT', 'na', 'dhinT', 'dhinT', 'na'], 1, 0);
    } else {
      const bar1 = ['dha', 'ge', 'na', 'tin', 'na', 'ke', 'dhinT', 'na'];
      const bar2 = ['dha', 'ge', 'na', 'tin', 'na', 'ke', rng.chance(0.4) ? 'dha' : 'dhinT', 'na'];
      for (let b = 0; b < B; b += 4) hits.push(...grid(b % 8 === 0 ? bar1 : bar2, 0.5, b));
      if (intensity > 0.7) hits.push(...grid(['ti', 'ra', 'ki', 'ta'], 0.25, B - 1, 0.5).map((h) => ({ ...h, s: h.s === 'ti' ? 'tin' : 'ke' })));
    }
    if (kit === 'bhajan') {
      for (let b = 0; b < B; b++) hits.push({ t: b, s: b % 2 === 0 ? 'manjira' : 'manjira_closed', v: b % 2 === 0 ? 0.6 : 0.4 });
    }
  } else if ((kit === 'kuthuEdm' || kit === 'gaana' || kit === 'mass' || kit === 'boombap' || kit === 'melody2k') && four) {
    for (let bar = 0; bar < B; bar += 4) {
      if (kit === 'kuthuEdm') {
        // folk 3+3+2 parai over a four-on-the-floor kick and a Sa-tuned 808
        for (let k = 0; k < 4; k++) hits.push({ t: bar + k, s: 'kick', v: 0.95 });
        for (const k of [0, 0.75, 1.5, 2, 2.75, 3.5]) hits.push({ t: bar + k, s: 'parai', v: k === 0 || k === 2 ? 0.9 : 0.7 });
        hits.push({ t: bar, s: 'sub808', v: 0.85 }, { t: bar + 2.5, s: 'sub808', v: 0.7 });
        hits.push({ t: bar + 1, s: 'clap', v: 0.75 }, { t: bar + 3, s: 'clap', v: 0.8 });
        if (intensity > 0.55) for (let h = 0.5; h < 4; h += 1) hits.push({ t: bar + h, s: 'thavil_stick', v: 0.5 });
        if (intensity > 0.8) for (let h = 0.5; h < 4; h += 1) hits.push({ t: bar + h, s: 'ohat', v: 0.32 });
      } else if (kit === 'gaana') {
        // street dholak bounce: bass "ge" and bright "na" with claps and tambourine
        for (const [k, st] of [[0, 'ge'], [0.5, 'na'], [0.75, 'na'], [1.5, 'ge'], [2, 'ge'], [2.5, 'na'], [3, 'tin'], [3.5, 'na']] as [number, string][]) hits.push({ t: bar + k, s: st, v: st === 'ge' ? 0.85 : 0.6 });
        hits.push({ t: bar, s: 'kick', v: 0.8 }, { t: bar + 2, s: 'kick', v: 0.75 });
        hits.push({ t: bar + 1, s: 'clap', v: 0.75 }, { t: bar + 3, s: 'clap', v: 0.8 });
        for (let h = 0; h < 4; h += 0.5) hits.push({ t: bar + h, s: 'tamb', v: h % 1 === 0 ? 0.45 : 0.3 });
        if (intensity > 0.7) for (const k of [1.75, 3.75]) hits.push({ t: bar + k, s: 'parai', v: 0.6 });
      } else if (kit === 'mass') {
        // hero-intro power: boom + taiko gallop, 808, cracking snare
        hits.push({ t: bar, s: 'boom', v: 1 }, { t: bar, s: 'sub808', v: 0.8 }, { t: bar + 2, s: 'sub808', v: 0.7 });
        for (const k of [0, 2, 2.75]) hits.push({ t: bar + k, s: 'kick', v: 0.9 });
        for (const k of [0.5, 0.75, 1.5, 3.5]) hits.push({ t: bar + k, s: 'taiko', v: 0.7 });
        hits.push({ t: bar + 1, s: 'snare', v: 0.85 }, { t: bar + 3, s: 'snare', v: 0.9 });
        for (let h = 0; h < 4; h += 0.5) hits.push({ t: bar + h, s: 'hat', v: 0.35 });
        if (intensity > 0.85 && bar === 0) hits.push({ t: 0, s: 'crash', v: 0.6 });
      } else if (kit === 'boombap') {
        for (const k of [0, 1.5, 2.75]) hits.push({ t: bar + k, s: 'kick', v: 0.9 });
        hits.push({ t: bar + 1, s: 'snare', v: 0.85 }, { t: bar + 3, s: 'snare', v: 0.9 });
        if (intensity > 0.5) hits.push({ t: bar + 1, s: 'clap', v: 0.4 }, { t: bar + 3, s: 'clap', v: 0.4 });
        for (let h = 0; h < 4; h += 0.5) hits.push({ t: bar + h, s: h === 3.5 && intensity > 0.7 ? 'ohat' : 'hat', v: h % 1 === 0 ? 0.5 : 0.33 });
        for (let i = 0; i < 6; i++) hits.push({ t: bar + rng.range(0, 4), s: 'crackle', v: rng.range(0.08, 0.2) });
      } else {
        // melody2k: soft kick + gentle 808, finger snaps, light hats with an occasional roll
        hits.push({ t: bar, s: 'kick', v: 0.6 }, { t: bar + 2.5, s: 'kick', v: 0.5 });
        hits.push({ t: bar, s: 'sub808', v: 0.55 }, { t: bar + 2.5, s: 'sub808', v: 0.45 });
        hits.push({ t: bar + 1, s: 'snap', v: 0.6 }, { t: bar + 3, s: 'snap', v: 0.65 });
        for (let h = 0; h < 4; h += 0.5) {
          if (intensity > 0.6 && h === 3.5 && rng.chance(0.4)) { for (let r = 0; r < 3; r++) hits.push({ t: bar + h + r / 6, s: 'hat', v: 0.22 + 0.04 * r }); }
          else hits.push({ t: bar + h, s: 'hat', v: h % 1 === 0 ? 0.3 : 0.2 });
        }
        if (intensity > 0.5) for (let h = 0.25; h < 4; h += 0.5) hits.push({ t: bar + h, s: 'shaker', v: 0.18 });
      }
    }
    if (intensity < 0.45) hits = hits.filter((h) => (h.s !== 'hat' && h.s !== 'tamb') || Math.abs(h.t % 1) < 1e-6);
  } else if ((kit === 'pop' || kit === 'house' || kit === 'trap' || kit === 'epic') && four) {
    for (let bar = 0; bar < B; bar += 4) {
      if (kit === 'pop') {
        for (const k of [0, 1.5, 2.5]) hits.push({ t: bar + k, s: 'kick', v: 0.9 });
        hits.push({ t: bar, s: 'sub808', v: 0.7 }, { t: bar + 2.5, s: 'sub808', v: 0.6 });
        for (const k of [1, 3]) hits.push({ t: bar + k, s: 'clap', v: 0.8 }, { t: bar + k, s: 'snap', v: 0.5 });
        for (let h = 0; h < 4; h += 0.5) hits.push({ t: bar + h, s: 'hat', v: h % 1 === 0 ? 0.5 : 0.32 });
        if (intensity > 0.6) for (let h = 0.25; h < 4; h += 0.5) hits.push({ t: bar + h, s: 'shaker', v: 0.25 });
      } else if (kit === 'house') {
        for (let k = 0; k < 4; k++) hits.push({ t: bar + k, s: 'kick', v: 0.95 });
        hits.push({ t: bar + 1, s: 'clap', v: 0.75 }, { t: bar + 3, s: 'clap', v: 0.8 });
        for (let h = 0.5; h < 4; h += 1) hits.push({ t: bar + h, s: 'ohat', v: 0.4 });
        if (intensity > 0.6) for (let h = 0; h < 4; h += 0.25) if (h % 0.5 !== 0) hits.push({ t: bar + h, s: 'hat', v: 0.28 });
      } else if (kit === 'trap') {
        // half-time: snare on beat 3 of each bar, 808 + kick syncopated, hats with rolls
        for (const k of [0, 1.75, 2.5]) { hits.push({ t: bar + k, s: 'kick', v: 0.85 }); hits.push({ t: bar + k, s: 'sub808', v: k === 0 ? 0.9 : 0.7 }); }
        hits.push({ t: bar + 2, s: 'snare', v: 0.85 }, { t: bar + 2, s: 'clap', v: 0.6 });
        for (let h = 0; h < 4; h += 0.5) {
          const roll = intensity > 0.45 && rng.chance(0.28);
          if (roll) { const n = rng.chance(0.5) ? 3 : 4; for (let r = 0; r < n; r++) hits.push({ t: bar + h + (r * 0.5) / n, s: 'hat', v: 0.3 + 0.05 * r }); }
          else hits.push({ t: bar + h, s: 'hat', v: h % 1 === 0 ? 0.5 : 0.35 });
        }
        if (rng.chance(0.4)) hits.push({ t: bar + 3.5, s: 'snap', v: 0.4 });
      } else {
        for (const k of [0, 0.75, 1.5, 2, 3, 3.5]) hits.push({ t: bar + k, s: k === 0 || k === 2 ? 'boom' : 'taiko', v: k === 0 ? 1 : 0.7 });
        if (intensity > 0.55) for (const k of [1, 3]) hits.push({ t: bar + k, s: 'tom_hi', v: 0.55 });
        if (intensity > 0.75) for (let h = 0; h < 4; h += 0.5) hits.push({ t: bar + h, s: 'shaker', v: 0.25 });
      }
    }
    if (kit === 'epic' && intensity > 0.85) hits.push({ t: 0, s: 'crash', v: 0.55 });
    if (intensity < 0.45) hits = hits.filter((h) => h.s !== 'hat' || Math.abs(h.t % 1) < 1e-6);
  } else if (kit === 'kit' || kit === 'electro' || kit === 'lofi' || kit === 'soft' || kit === 'pop' || kit === 'house' || kit === 'trap' || kit === 'epic'
    || kit === 'kuthuEdm' || kit === 'gaana' || kit === 'mass' || kit === 'boombap' || kit === 'melody2k') {
    if (four) {
      for (let bar = 0; bar < B; bar += 4) {
        const kick = kit === 'lofi' ? [0, 1.75, 2.5] : kit === 'electro' ? [0, 1.5, 2] : kit === 'soft' ? [0, 2] : [0, 2, 2.5];
        for (const k of kick) hits.push({ t: bar + k, s: 'kick', v: kit === 'soft' ? 0.5 : 0.9 });
        const back = kit === 'soft' ? 'rim' : kit === 'electro' ? 'clap' : 'snare';
        hits.push({ t: bar + 1, s: back, v: 0.8 }, { t: bar + 3, s: back, v: 0.85 });
        const hatStep = kit === 'electro' && intensity > 0.6 ? 0.25 : 0.5;
        for (let h = 0; h < 4; h += hatStep) {
          const s = kit === 'soft' ? 'shaker' : h === 3.5 && intensity > 0.7 && kit === 'kit' ? 'ohat' : 'hat';
          hits.push({ t: bar + h, s, v: (h * 2) % 2 === 0 ? 0.55 : 0.35 });
        }
        if (kit === 'electro') {
          for (const [o, s] of [[0.5, 'na'], [1.5, 'tin'], [2.75, 'na'], [3.5, 'tin']] as [number, string][]) hits.push({ t: bar + o, s, v: 0.45 });
        }
      }
    } else {
      for (const [gi, gs] of groupStarts(tala.groups).entries()) {
        hits.push({ t: gs, s: 'kick', v: 0.85 });
        if (tala.groups[gi] >= 2) hits.push({ t: gs + Math.floor(tala.groups[gi] / 2), s: kit === 'soft' ? 'rim' : 'snare', v: 0.7 });
        for (let b = 0; b < tala.groups[gi]; b++) hits.push({ t: gs + b + 0.5, s: kit === 'soft' ? 'shaker' : 'hat', v: 0.4 }, { t: gs + b, s: kit === 'soft' ? 'shaker' : 'hat', v: 0.5 });
      }
    }
    if (kit === 'lofi') for (let i = 0; i < B * 3; i++) hits.push({ t: rng.range(0, B), s: 'crackle', v: rng.range(0.1, 0.35) });
    if (intensity < 0.45) hits = hits.filter((h) => h.s !== 'hat' || Math.abs(h.t % 1) < 1e-6);
  } else if (kit === 'kuthu') {
    for (let bar = 0; bar < B; bar += 4) {
      // 3+3+2 grouping that gives the folk "dappankuthu" swing
      for (const k of [0, 0.75, 1.5, 2, 2.75, 3.5]) hits.push({ t: bar + k, s: 'parai', v: k === 0 || k === 2 ? 0.95 : 0.75 });
      for (const k of [0, 1, 2, 3]) hits.push({ t: bar + k, s: 'kick', v: 0.8 });
      for (const k of [0, 1.5, 2, 3.5]) hits.push({ t: bar + k, s: 'thavil_bass', v: 0.75 });
      hits.push({ t: bar + 1, s: 'clap', v: 0.6 }, { t: bar + 3, s: 'clap', v: 0.65 });
      if (intensity > 0.6) for (let h = 0.5; h < 4; h += 1) hits.push({ t: bar + h, s: 'thavil_stick', v: 0.55 });
    }
    if (!four) hits = hits.filter((h) => h.t < B);
  }

  if (fill) hits = applyFill(kit, hits, B, rng);
  // swing: delay off-beat 8ths
  if (swing > 0) for (const h of hits) { const f = h.t % 1; if (Math.abs(f - 0.5) < 1e-6) h.t += swing * 0.25; }
  // humanise velocity
  for (const h of hits) h.v = Math.max(0.05, Math.min(1, h.v * (0.88 + rng.next() * 0.24) * (0.7 + 0.3 * intensity)));
  return hits.filter((h) => h.t < B);
}

function applyFill(kit: Kit, hits: Hit[], B: number, rng: Rng): Hit[] {
  const from = B - (B >= 6 ? 2 : 1);
  const kept = hits.filter((h) => h.t < from);
  const span = B - from;
  const fill: Hit[] = [];
  const strokes: Record<Kit, string[]> = {
    mridangam: ['tha', 'ka', 'dhi', 'nam'],
    tabla: ['tin', 'ke', 'na', 'dha'],
    bhajan: ['tin', 'ke', 'na', 'dha'],
    kit: ['tom', 'tom_hi', 'snare', 'tom'],
    electro: ['snare', 'snare', 'clap', 'snare'],
    lofi: ['snare', 'tom', 'snare', 'kick'],
    soft: ['rim', 'shaker', 'rim', 'shaker'],
    pop: ['snare', 'clap', 'snare', 'tom'],
    house: ['clap', 'clap', 'snare', 'clap'],
    trap: ['hat', 'hat', 'snare', 'hat'],
    epic: ['taiko', 'taiko', 'boom', 'taiko'],
    kuthu: ['parai', 'parai', 'thavil_stick', 'parai'],
    kuthuEdm: ['parai', 'clap', 'parai', 'snare'],
    gaana: ['na', 'na', 'ge', 'clap'],
    mass: ['taiko', 'snare', 'taiko', 'tom'],
    boombap: ['snare', 'kick', 'snare', 'hat'],
    melody2k: ['snap', 'hat', 'rim', 'hat'],
    none: [],
  };
  const st = strokes[kit];
  if (!st.length) return kept;
  if (kit === 'mridangam' && span >= 2) {
    // a little korvai: phrase x3 landing on the next sam
    const phrase = ['tha', 'ka', 'dhi', 'mi'];
    let t = from + (span - (3 * phrase.length * 0.25 + 2 * 0.25)) ;
    for (let r = 0; r < 3; r++) {
      for (const s of phrase) { fill.push({ t, s: s === 'mi' ? 'nam' : s, v: 0.75 }); t += 0.25; }
      t += 0.25;
    }
  } else {
    const step = span >= 2 ? 0.25 : 0.25;
    let i = 0;
    for (let t = from; t < B - 1e-6; t += step, i++) fill.push({ t, s: st[i % st.length], v: 0.55 + 0.4 * ((t - from) / span) });
  }
  if (rng.chance(0.4)) fill.push({ t: B - 0.5, s: kit === 'mridangam' ? 'thom' : kit === 'tabla' || kit === 'bhajan' ? 'ge' : 'kick', v: 0.8 });
  return [...kept, ...fill];
}
