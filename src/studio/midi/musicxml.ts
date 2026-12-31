// 3.0 (Phase 11): MusicXML 4.0 export (score-partwise) of the pitched tracks, for notation programs (MuseScore,
// Dorico, Sibelius, Finale). One part per instrument track, the notes as stored (not strummed or arpeggiated),
// quantised to a 1/24-beat grid, split at bar lines with ties, chords for notes that start together. Meter changes
// and the starting tempo are written; key signatures are not (Carnatic ragas do not map onto them), so every note
// carries its own accidental. In a song tuned off equal temperament (Phase 15) a note about a quarter tone away gets a
// quarter-tone accidental; smaller differences are left to the ear, as in printed music. Drums and audio tracks are
// left out.
import { tempoOf, meterOf } from '../tempo';
import { trackKeyOf } from '../exporter';
import { syllableOf } from '../lyrics';
import { centsOf } from '../tuning';
import type { Project, Track } from '../model';

/** Divisions per quarter note. */
export const DIV = 24;

interface QNote { s: number; e: number; keys: number[]; /** lyric element (3.0, Phase 13) */ ly?: string }

/** Representable durations (in divisions), longest first: [length, type, dots, triplet]. */
const VALUES: [number, string, number, boolean][] = [
  [96, 'whole', 0, false], [72, 'half', 1, false], [48, 'half', 0, false], [36, 'quarter', 1, false], [32, 'half', 0, true],
  [24, 'quarter', 0, false], [18, 'eighth', 1, false], [16, 'quarter', 0, true], [12, 'eighth', 0, false], [9, '16th', 1, false],
  [8, 'eighth', 0, true], [6, '16th', 0, false], [4, '16th', 0, true], [3, '32nd', 0, false], [2, '32nd', 0, true], [1, '64th', 0, true],
];

/** Split a length into representable note values (greedy, longest first). */
export function splitDuration(len: number): [number, string, number, boolean][] {
  const out: [number, string, number, boolean][] = [];
  let left = len;
  while (left > 0) {
    const v = VALUES.find((x) => x[0] <= left)!;
    out.push(v);
    left -= v[0];
  }
  return out;
}

const STEPS: [string, number][] = [['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0]];
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A key as [semitone, quarter tone]: whole keys, or just under half a semitone up or down (see voiceOf). */
function splitKey(key: number): [number, number] {
  const k = Math.max(0, Math.min(127, Math.round(key)));
  return [k, Math.round((key - k) * 2) / 2];
}

function pitchXml(key: number): string {
  const [k, q] = splitKey(key);
  const [step, sharp] = STEPS[k % 12];
  const alter = sharp + q;
  return `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${Math.floor(k / 12) - 1}</octave></pitch>`;
}

/** The printed accidental of a quarter tone (whole keys leave it to the reading program). */
function accidentalXml(key: number): string {
  const [k, q] = splitKey(key);
  if (!q) return '';
  const alter = STEPS[k % 12][1] + q;
  return `<accidental>${alter === -0.5 ? 'quarter-flat' : alter === 0.5 ? 'quarter-sharp' : 'three-quarters-sharp'}</accidental>`;
}

/** Cents from which a note counts as a quarter tone away. */
const QUARTER = 35;

/** The track's notes on the grid as one voice: notes that start together form a chord, each cut at the next onset. */
function voiceOf(p: Project, tr: Track): QNote[] {
  const keyOf = trackKeyOf(tr);
  const key = (m: number) => { const c = centsOf(p, m); return keyOf(m) + (c >= QUARTER ? 0.49 : c <= -QUARTER ? -0.49 : 0); };
  const raw: { s: number; e: number; k: number; ly?: string }[] = [];
  for (const r of tr.regions) for (const n of r.notes ?? []) {
    if (n.t < 0 || n.t >= r.length) continue;
    const s = Math.round((r.start + n.t) * DIV), e = Math.round((r.start + Math.min(n.t + n.d, r.length)) * DIV);
    if (e > s) raw.push({ s, e, k: key(n.p), ...(n.ly ? { ly: n.ly } : {}) });
  }
  raw.sort((a, b) => a.s - b.s || a.k - b.k);
  const out: QNote[] = [];
  for (const n of raw) {
    const last = out[out.length - 1];
    if (last && last.s === n.s) { if (!last.keys.includes(n.k)) last.keys.push(n.k); last.e = Math.min(last.e, n.e); if (n.ly && !last.ly) last.ly = n.ly; continue; }
    if (last && last.e > n.s) last.e = n.s;
    out.push({ s: n.s, e: n.e, keys: [n.k], ...(n.ly ? { ly: n.ly } : {}) });
  }
  const voice = out.filter((n) => n.e > n.s);
  // syllables to lyric elements: where in its word each one is, and a line under the notes that hold it
  const syl = voice.map((n) => syllableOf(n.ly));
  let open = false;
  voice.forEach((n, i) => {
    const s = syl[i];
    delete n.ly;
    if (!s || s.hold) return;
    const place = open ? (s.more ? 'middle' : 'end') : s.more ? 'begin' : 'single';
    open = s.more;
    n.ly = `<lyric number="1"><syllabic>${place}</syllabic><text>${esc(s.text)}</text>${syl[i + 1]?.hold ? '<extend/>' : ''}</lyric>`;
  });
  return voice;
}

const TRIPLET = '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>';

/**
 * A note (or chord, or rest) of `len` divisions: written as one or more note values, tied together, and tied to the
 * bar before (`tieIn`) or after (`tieOut`) when it crosses a bar line.
 */
function noteXml(keys: number[] | null, len: number, tieIn: boolean, tieOut: boolean, lyric = ''): string {
  const pieces = splitDuration(len);
  let x = '';
  pieces.forEach(([d, type, dots, trip], pi) => {
    const stop = !!keys && (tieIn || pi > 0);
    const start = !!keys && (tieOut || pi < pieces.length - 1);
    const ties = `${stop ? '<tie type="stop"/>' : ''}${start ? '<tie type="start"/>' : ''}`;
    const tied = stop || start ? `<notations>${stop ? '<tied type="stop"/>' : ''}${start ? '<tied type="start"/>' : ''}</notations>` : '';
    (keys ?? [null]).forEach((k, i) => {
      x += `<note>${i > 0 ? '<chord/>' : ''}${k === null ? '<rest/>' : pitchXml(k)}<duration>${d}</duration>${ties}<voice>1</voice><type>${type}</type>${'<dot/>'.repeat(dots)}${k === null ? '' : accidentalXml(k)}${trip ? TRIPLET : ''}${tied}${pi === 0 && i === 0 && !tieIn ? lyric : ''}</note>`;
    });
  });
  return x;
}

/** MusicXML for the project's pitched tracks. */
export function projectToMusicXml(p: Project): string {
  const tracks = p.tracks.filter((t) => t.kind === 'instrument' && t.regions.some((r) => r.notes?.length));
  const M = meterOf(p);
  const end = Math.max(...tracks.flatMap((t) => t.regions.map((r) => r.start + r.length)), M.barStart(1));
  const bars = M.bars(end);
  const bpm = Math.round(tempoOf(p).bpmAt(0));
  const parts = tracks.map((t, i) => `<score-part id="P${i + 1}"><part-name>${esc(t.name)}</part-name></score-part>`).join('');
  const body = tracks.map((t, i) => {
    const notes = voiceOf(p, t);
    const keys = notes.flatMap((n) => n.keys);
    const avg = keys.length ? keys.reduce((a, b) => a + b, 0) / keys.length : 60;
    const clef = avg < 55 ? '<clef><sign>F</sign><line>4</line></clef>' : '<clef><sign>G</sign><line>2</line></clef>';
    let ni = 0;
    let prevMeter = '';
    const measures = bars.map((b, bi) => {
      const bs = Math.round(b.beat * DIV), be = Math.round((b.beat + b.beats) * DIV);
      const meter = `${b.num}/${b.den}`;
      let attr = '';
      if (bi === 0) attr = `<attributes><divisions>${DIV}</divisions><key><fifths>0</fifths></key><time><beats>${b.num}</beats><beat-type>${b.den}</beat-type></time>${clef}</attributes>`;
      else if (meter !== prevMeter) attr = `<attributes><time><beats>${b.num}</beats><beat-type>${b.den}</beat-type></time></attributes>`;
      prevMeter = meter;
      let x = attr;
      if (bi === 0 && i === 0) x += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`;
      let pos = bs;
      while (ni < notes.length && notes[ni].e <= bs) ni++;
      for (let k = ni; k < notes.length && notes[k].s < be; k++) {
        const n = notes[k];
        const s = Math.max(n.s, bs), e = Math.min(n.e, be);
        if (s > pos) x += noteXml(null, s - pos, false, false);
        x += noteXml(n.keys, e - s, n.s < bs, n.e > be, n.ly);
        pos = e;
      }
      if (be > pos) x += noteXml(null, be - pos, false, false);
      return `<measure number="${bi + 1}">${x}</measure>`;
    }).join('');
    return `<part id="P${i + 1}">${measures}</part>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="4.0"><work><work-title>${esc(p.name)}</work-title></work><identification><encoding><software>SwaraSense</software></encoding></identification><part-list>${parts}</part-list>${body}</score-partwise>\n`;
}
