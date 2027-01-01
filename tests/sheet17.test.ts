// Phase 17 (FEATURES.md F17.3): the score of a track. The rhythm that is written for what is played, the spelling of
// ragas on a staff, both layouts over songs in many styles, and the PDF file. The dialog is tested in scripts/test-ui.mjs.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PROFILE_BY_ID, PROFILES } from '../src/compose/styles';
import { Rng } from '../src/generate/rng';
import { leadTrackOf } from '../src/studio/chordtrack';
import { projectFromProfile } from '../src/studio/fromProfile';
import { applyLyrics, planLyrics } from '../src/studio/lyrics';
import { blankProject, migrateProject, type Project, type Track } from '../src/studio/model';
import { SYMBOLS } from '../src/studio/sheet/glyphs';
import { musicOf, partsOf, sheetTracks, type Music, type SheetOptions } from '../src/studio/sheet/music';
import { boxLettering, boxOf, type Op, type Sheet } from '../src/studio/sheet/page';
import { pdfOf } from '../src/studio/sheet/pdf';
import { Q, writeBars, writeNotes, type Bar, meterFor, type Piece } from '../src/studio/sheet/rhythm';
import { pageBox, sheetOf } from '../src/studio/sheet/sheet';
import { clefFor, spellingFor } from '../src/studio/sheet/spelling';
import { svgOf } from '../src/studio/sheet/svg';
import { getRaga, RAGAS } from '../src/theory/ragas';
import { check } from './util/check';

/** A song with one track; a note is [beat, beats, key, syllable]. */
const tune = (notes: [number, number, number, string?][], more: Partial<Project> = {}): Project => {
  const p = { ...blankProject('A tune'), ...more };
  return { ...p, tracks: [{ ...p.tracks[0], regions: [{ id: 'r', name: '', start: 0, length: 256, notes: notes.map(([t, d, k, ly]) => ({ t, d, p: k, v: 0.8, ...(ly ? { ly } : {}) })) }] }] };
};
/** A bar in words: rests, values with their dots, (3) for a tuplet, ~ for a tie. */
const said = (pieces: readonly Piece[]): string => pieces.map((x) => `${x.note ? '' : 'r'}${x.full ? 'bar' : x.value}${'.'.repeat(x.dots)}${x.tuplet ? `(${x.tuplet.n})` : ''}${x.tied ? '~' : ''}`).join(' ');
const bars = (p: Project): string[] => musicOf(p, p.tracks[0]).bars.map((b) => said(b.pieces));
const line = (...lengths: number[]): [number, number, number][] => { let t = 0; return lengths.map((d) => { const n: [number, number, number] = [t, d, 61]; t += d; return n; }); };
const options = (track: Track, o: Partial<SheetOptions> = {}): SheetOptions => ({ track: track.id, kind: 'staff', page: 'a4', size: 'medium', script: 'latin', variants: true, swaras: true, words: true, chords: true, gamakas: true, sections: true, title: 'A song', credit: '', ...o });
const draw = (p: Project, t: Track, o: Partial<SheetOptions> = {}): Sheet => sheetOf(p, options(t, o), boxLettering);
const textOf = (ops: readonly Op[], role?: string): string[] => ops.flatMap((o) => ((o.k === 'text' || o.k === 'word') && (!role || o.role === role) ? [o.s] : []));

describe('the rhythm of a score', () => {
  it('writes notes, dots, ties and rests the usual way', () => {
    expect(bars(tune(line(1, 0.5, 0.5, 2)))).toEqual(['4 8 8 2']);
    expect(bars(tune(line(0.5, 1, 0.5, 1.5, 0.5)))).toEqual(['8 4 8 4. 8']);
    expect(bars(tune(line(3, 2, 3)))).toEqual(['2. 4~', '4 2.']);
    expect(bars(tune([[1, 1, 61], [9, 0.5, 61]]))).toEqual(['r4 4 r2', 'rbar', 'r4 8 r8 r2']);
    expect(bars(tune(line(4, 8)))).toEqual(['1', '1~', '1']);
  });
  it('writes triplets over a beat and over two, and fives and sevens where the notes are in them', () => {
    expect(bars(tune(line(1 / 3, 1 / 3, 1 / 3, 1, 2 / 3, 2 / 3, 2 / 3)))).toEqual(['8(3) 8(3) 8(3) 4 4(3) 4(3) 4(3)']);
    expect(bars(tune(line(2 / 3, 1 / 3, 1, 2)))).toEqual(['4(3) 8(3) 4 2']);
    for (const n of [5, 7]) expect(bars(tune(line(...Array<number>(n).fill(1 / n), 1, 2))), String(n)).toEqual([`${Array(n).fill(`16(${n})`).join(' ')} 4 2`]);
  });
  it('reads a beat of a long and a short note as the song is: in threes when the nadai is three', () => {
    const played = [[0, 0.64], [0.64, 1], [1, 1.66], [1.66, 2], [2, 4]].map(([t, end]) => ({ t, end, keys: [61] }));
    const write = (nadai: number): string => { const b: Bar[] = [{ index: 0, at: 0, len: 4 * Q, meter: meterFor(4, 4, { groups: [4, 4] }), pieces: [] }]; const w = writeNotes(played, b, () => 100, nadai); writeBars(b, w.notes, w.cells); return said(b[0].pieces); };
    expect(write(3)).toBe('4(3) 8(3) 4(3) 8(3) 2');
  });
  it('a played take looks like the written tune: a little early or late, a little short', () => {
    const cells = [[1], [0.5, 0.5], [0.25, 0.25, 0.25, 0.25], [0.75, 0.25], [0.5, 0.25, 0.25], [1 / 3, 1 / 3, 1 / 3], [1.5, 0.5], [2], [0.5, 1, 0.5]];
    for (let seed = 1; seed <= 60; seed++) {
      const rng = new Rng(seed), lengths: number[] = [];
      while (lengths.reduce((a, b) => a + b, 0) < 31.9) lengths.push(...rng.pick(cells));
      const straight = line(...lengths), taken = straight.map(([t, d, k]): [number, number, number] => [Math.max(0, t + (rng.next() - 0.5) * 0.045), d * (0.86 + 0.14 * rng.next()), k]);
      expect(bars(tune(taken, { bpm: 96 })), `seed ${seed}`).toEqual(bars(tune(straight, { bpm: 96 })));
    }
  });
});

describe('the spelling of a score', () => {
  const NATURAL = [0, 2, 4, 5, 7, 9, 11];
  const sounding = ({ step, alter }: { step: number; alter: number }): number => 12 * (Math.floor(step / 7) + 1) + NATURAL[((step % 7) + 7) % 7] + alter;
  it('every note sounds as it is played, and every swara keeps its staff letter, in all ragas and keys', () => {
    for (const raga of RAGAS) for (let sa = 60; sa < 72; sa++) {
      const s = spellingFor(sa, raga);
      for (let k = 43; k < 90; k++) check(sounding(s.spell(k)) === k, () => `${raga.id} on ${sa}: key ${k} became ${sounding(s.spell(k))}`);
      for (const n of raga.notes) { const letter = (s.name(n).letter - s.tonic.letter + 7) % 7; check(letter === 'SRGMPDN'.indexOf(raga.labels[n][0]), () => `${raga.id} on ${sa}: ${raga.labels[n]} stands on letter ${letter}`); }
      check(Math.abs(s.tonic.alter) < 2 && Math.abs(s.fifths) <= 7, () => raga.id);
    }
  });
  it('takes the key signature with the fewest signs', () => {
    const fifths = (raga: string, sa: number): number => spellingFor(sa, getRaga(raga)).fifths;
    expect(['shankarabharanam', 'kalyani', 'kharaharapriya', 'natabhairavi', 'todi'].map((r) => fifths(r, 60))).toEqual([0, 1, -2, -3, -4]);
    expect([61, 62, 64, 65, 67].map((sa) => fifths('shankarabharanam', sa))).toEqual([-5, 2, 4, -1, 1]);
    expect(fifths('mohanam', 62)).toBe(1); // D E F♯ A B: one sharp is all it needs
    expect(fifths('kalyani', 61)).toBe(-4);
  });
  it('a quarter tone keeps the letter of its swara', () => {
    const s = spellingFor(60, getRaga('shankarabharanam'));
    expect(s.spell(64 - 0.49)).toEqual({ step: 30, alter: -0.5 });
    expect(s.spell(65 + 0.49)).toEqual({ step: 31, alter: 0.5 });
  });
  it('an accidental lasts to the end of its bar, and the next bar takes it back', () => {
    // C major: F, F sharp, F sharp, F | F
    const p = tune([[0, 1, 65], [1, 1, 66], [2, 1, 66], [3, 1, 65], [4, 2, 66], [6, 2, 60], [8, 4, 65]], { tonicMidi: 60, ragaId: 'shankarabharanam' });
    const signs = draw(p, p.tracks[0]).pages[0].flatMap((o) => (o.k === 'sym' && ['sharp', 'natural', 'flat'].includes(o.id) ? [o.id] : []));
    expect(signs).toEqual(['sharp', 'natural', 'sharp', 'natural']);
  });
  it('chooses the clef by what is played, and two staves for wide chords', () => {
    const clef = (...keys: number[]): string => clefFor(keys.map((k) => spellingFor(60, null).spell(k).step));
    expect([clef(60, 72, 79), clef(40, 45, 52), clef(28, 31, 33), clef(48, 55, 60, 64), clef(79, 84, 91)]).toEqual(['treble', 'bass', 'bass8vb', 'treble8vb', 'treble8va']);
    const wide = tune([0, 4, 8].flatMap((t) => [43, 50, 62, 67, 71].map((k): [number, number, number] => [t, 4, k])));
    const ids = draw(wide, wide.tracks[0]).pages[0].flatMap((o) => (o.k === 'sym' ? [o.id] : []));
    expect(ids.filter((x) => x === 'gclef' || x === 'fclef')).toEqual(['gclef', 'fclef']);
    expect(ids.filter((x) => x === 'whole')).toHaveLength(15);
  });
});

/** Songs in every style, some with words, each with three of its tracks. */
const songs = PROFILES.filter((_, i) => i % 4 !== 3).map((profile, i) => {
  const ragas = ['mohanam', 'kalyani', 'hamsadhwani', 'mayamalavagowla', 'charukesi', 'todi', 'bhairavi', 'hindolam'];
  let p = projectFromProfile(profile, { seed: 40 + i, raga: ragas[i % ragas.length], sa: 57 + (i % 9) });
  const lead = leadTrackOf(p)!, words = ['vaanam paadum neram vandhadhe\nkaatril aadum poovin vaasame', 'வானம் பாடும் நேரம் வந்ததே\nகாற்றில் ஆடும் பூவின் வாசமே'][i % 3];
  if (words) p = applyLyrics(p, lead.id, planLyrics(p, lead, Array(6).fill(words).join('\n'), 'tamil')).project;
  const all = sheetTracks(p).filter((t) => partsOf(p, t).notes), tracks = [...new Set([all.find((t) => t.id === lead.id)!, all[i % all.length], all[(i * 5 + 2) % all.length]])];
  return { p, tracks, id: profile.id };
});
const syllables = (m: Music): string[] => m.notes.flatMap((n) => (m.words.has(n) ? [m.words.get(n)!.text] : []));

describe('the pages of a score', () => {
  it('has enough songs to look at', () => {
    expect(songs.length).toBeGreaterThanOrEqual(40);
    expect(songs.filter(({ p, tracks }) => partsOf(p, tracks[0]).words).length).toBeGreaterThan(20);
    expect(new Set(songs.map(({ p }) => p.tala)).size).toBeGreaterThan(6);
  });
  it('every bar adds up, and every note of the track is in it', () => {
    for (const { p, tracks, id } of songs) for (const t of tracks) {
      const m = musicOf(p, t);
      for (const b of m.bars) {
        let at = b.at;
        for (const x of b.pieces) { check(x.at === at && x.len > 0, () => `${id} ${t.name} bar ${b.index + 1}: a hole at ${at}`); at += x.len; }
        check(at === b.at + b.len, () => `${id} ${t.name} bar ${b.index + 1} is ${(at - b.at) / Q} beats long`);
      }
      const begun = new Set(m.bars.flatMap((b) => b.pieces.filter((x) => x.note && x.first).map((x) => x.note)));
      check(begun.size === m.notes.length, () => `${id} ${t.name}: ${begun.size} of ${m.notes.length} notes begin in a bar`);
    }
  });
  /** What is the same for both layouts: on the page, clear of each other, every word and section once. */
  const look = (kind: SheetOptions['kind'], each: (m: Music, s: Sheet, name: string) => void): void => {
    for (const [i, { p, tracks, id }] of songs.entries()) for (const t of tracks) {
      const s = draw(p, t, { kind, page: i % 2 ? 'letter' : 'a4', size: (['small', 'medium', 'large'] as const)[i % 3] }), m = musicOf(p, t), name = `${id} ${t.name} (${kind})`;
      for (const [k, ops] of s.pages.entries()) {
        const [x0, y0, x1, y1] = pageBox(ops);
        check(x0 > 30 && y0 > 30 && x1 < s.w - 30 && y1 < s.h - 15, () => `${name}, page ${k + 1}: ${[x0, y0, x1, y1].map(Math.round).join()} on ${s.w} x ${s.h}`);
        for (const role of ['word', 'chord', 'swara', 'section'] as const) {
          const own = ops.filter((o) => 'role' in o && o.role === role && (o.k === 'text' || o.k === 'word')).map((o) => ({ b: boxOf(o), o: o as Extract<Op, { k: 'text' }> })).sort((a, b) => a.o.y - b.o.y || a.o.x - b.o.x);
          own.forEach(({ b, o }, j) => { const n = own[j + 1]; check(!n || Math.abs(n.o.y - o.y) > 1 || n.b[0] >= b[2] - 0.3, () => `${name}, page ${k + 1}: ${role} "${o.s}" runs into "${n.o.s}"`); });
        }
      }
      const all = s.pages.flat();
      check(textOf(all, 'word').join('|') === syllables(m).flatMap((x) => x.split(' ')).join('|'), () => `${name}: the words are ${textOf(all, 'word').slice(0, 9).join('|')}`);
      check(textOf(all, 'section').join(' ') === m.sections.map((x) => x.name).join(' '), () => `${name}: the sections are ${textOf(all, 'section').join(', ')}`);
      each(m, s, name);
    }
  };
  it('staff: notes keep clear of each other, and there is a head for every one', () => {
    look('staff', (m, s, name) => {
      for (const ops of s.pages) {
        const heads = ops.filter((o): o is Extract<Op, { k: 'sym' }> => o.k === 'sym' && o.role === 'head').sort((a, b) => a.y - b.y);
        heads.forEach((a, i) => { for (let j = i + 1; j < heads.length && heads[j].y - a.y < 0.45 * a.s; j++) check(Math.abs(heads[j].x - a.x) > 1.05 * a.s, () => `${name}: two heads at ${Math.round(a.x)}, ${Math.round(a.y)}`); });
      }
      const heads = s.pages.flat().filter((o) => o.k === 'sym' && o.role === 'head').length, least = m.notes.reduce((a, n) => a + n.keys.length, 0);
      check(heads >= least, () => `${name}: ${heads} heads for ${least} notes`);
    });
  });
  it('swara notation: every note has its letter once', () => {
    look('swara', (m, s, name) => {
      const header = (m.raga?.aro.length ?? 0) + (m.raga?.avaro.length ?? 0), letters = textOf(s.pages.flat(), 'swara').length - header, notes = m.notes.reduce((a, n) => a + n.keys.length, 0);
      const legend = m.notes.some((n) => n.keys.some((k) => Math.round(k) >= m.middle + 12)), low = m.notes.some((n) => n.keys.some((k) => Math.round(k) < m.middle));
      check(letters === notes + Number(legend) + Number(low), () => `${name}: ${letters} letters for ${notes} notes`);
    });
  });
  it('prints what is ticked and nothing else', () => {
    const { p, tracks: [t] } = songs.find(({ p: q, tracks }) => { const x = partsOf(q, tracks[0]); return x.words && x.chords && x.sections && x.gamakas; })!;
    const off = draw(p, t, { words: false, chords: false, sections: false, swaras: false, gamakas: false }).pages.flat();
    for (const role of ['word', 'chord', 'section', 'swara']) expect(textOf(off, role), role).toEqual([]);
    expect(off.some((o) => o.k === 'sym' && ['kampita', 'nokku', 'jaruup', 'jarudown'].includes(o.id))).toBe(false);
    expect(textOf(off).join(' ')).not.toMatch(/undefined|NaN/);
  });
  it('an old project, a project without notes and one that is nearly empty', () => {
    const old = migrateProject(JSON.parse(readFileSync('tests/fixtures/project-1.4.0.swarastudio.json', 'utf8')));
    for (const t of sheetTracks(old)) for (const kind of ['staff', 'swara'] as const) expect(draw(old, t, { kind }).pages.length).toBeGreaterThan(0);
    const none = tune([]), one = tune([[18, 0.5, 61]]);
    expect(draw(none, none.tracks[0]).pages).toHaveLength(1);
    expect(textOf(draw(one, one.tracks[0], { kind: 'swara' }).pages[0]).join(' ')).toMatch(/2 cycles without notes/);
  });
  it('breaks the cycle at the angas when words leave no room for it on one line', () => {
    const word = (i: number): string => ['thiruvaa', 'noorndhu', 'kaalangal', 'paarvaiyil'][i % 4], p = tune(Array.from({ length: 64 }, (_, i): [number, number, number, string] => [i / 2, 0.5, 61 + (i % 3) * 2, word(i)]), { tala: 'adi' });
    const ops = draw(p, p.tracks[0], { kind: 'swara' }).pages.flat(), first = ops.find((o) => o.k === 'text' && o.role === 'word')!, marks = ops.filter((o) => o.k === 'sym' && (o.id === 'clap' || o.id === 'wave')).length;
    expect(textOf(ops, 'word')).toHaveLength(64);
    expect(first).toBeTruthy();
    expect(marks).toBe(4 * 5 + 2); // four cycles of adi have three claps and two waves each; two more in the legend
  });
});

describe('the files of a score', () => {
  const { p, tracks: [t] } = songs.find(({ p: q, tracks }) => partsOf(q, tracks[0]).words)!;
  const latin1 = (b: Uint8Array): string => Buffer.from(b).toString('latin1');
  const streams = (b: Uint8Array): string => { const s = latin1(b); return [...s.matchAll(/\/FlateDecode\/Length (\d+)>>stream\n/g)].map((m) => inflateSync(Buffer.from(b).subarray(m.index + m[0].length, m.index + m[0].length + Number(m[1]))).toString('latin1')).join('\n'); };
  it('a PDF that holds together: offsets, pages, text, title', async () => {
    const sheet = draw(p, t, { title: 'Evening (a demo)', credit: 'José' }), bytes = await pdfOf(sheet, { title: 'மாலை (demo)', date: new Date('2027-01-01T10:20:30Z') }, boxLettering), s = latin1(bytes);
    expect(s.startsWith('%PDF-1.4\n')).toBe(true);
    const from = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(s)![1]), table = s.slice(from).split('\n');
    expect(table[0]).toBe('xref');
    const size = Number(table[1].split(' ')[1]);
    for (let i = 1; i < size; i++) { const at = Number(table[2 + i].slice(0, 10)); check(s.startsWith(`${i} 0 obj\n`, at), () => `object ${i} is not at ${at}`); }
    expect(s).toContain(`/Size ${size}/`);
    expect(s).toContain(`/Type/Pages/Count ${sheet.pages.length}/`);
    expect(s.match(/\/Type\/Page\//g)).toHaveLength(sheet.pages.length);
    expect(s).toContain('/CreationDate(D:20270101102030Z)');
    expect(s).toContain('/Title<feff0bae0bbe0bb20bc8002000280064'); // UTF-16, because it is not all ASCII
    const text = streams(bytes);
    expect(text).toContain('(Evening \\(a demo\\)) Tj');
    expect(text).toContain('<4a6f73e9> Tj'); // José in WinAnsi
    expect(text.split(' re').length).toBe(1);
  });
  it('the same pages make the same bytes, and stay small', async () => {
    const big = songs.map(({ p: q, tracks }) => ({ q, t: tracks[0], n: musicOf(q, tracks[0]).notes.length })).sort((a, b) => b.n - a.n)[0];
    const make = (): Promise<Uint8Array> => pdfOf(draw(big.q, big.t, { words: false }), { title: 'x' }, boxLettering), [a, b] = [await make(), await make()];
    expect(Buffer.compare(Buffer.from(a), Buffer.from(b))).toBe(0);
    expect(a.length).toBeLessThan(300e3);
  });
  it('each word in another script is stored once', async () => {
    const tamil = songs.find(({ p: q, tracks }) => /[\u0b80-\u0bff]/.test(syllables(musicOf(q, tracks[0])).join('')))!, sheet = draw(tamil.p, tamil.tracks[0], { script: 'tamil' });
    const words = new Set(sheet.pages.flat().flatMap((o) => (o.k === 'word' ? [`${o.face} ${o.s}`] : [])));
    expect(latin1(await pdfOf(sheet, { title: 'x' }, boxLettering)).match(/\/SMask/g)).toHaveLength(words.size);
    expect(words.size).toBeGreaterThan(12);
  });
  it('the picture on the screen has the same text, made safe', () => {
    const sheet = draw(p, t, { title: '<b>"Rain" & me</b>' }), svg = svgOf(sheet, sheet.pages[0], 'a');
    expect(svg).toContain('&lt;b&gt;&quot;Rain&quot; &amp; me&lt;/b&gt;');
    expect(svg).not.toContain('<b>');
    for (const id of svg.match(/(?<=href="#a-)[^"]+/g)!) check(id in SYMBOLS && svg.includes(`<path id="a-${id}"`), () => id);
  });
  it('a track of every style is laid out in well under a second', () => {
    const { p: q, tracks } = songs[0], t0 = performance.now();
    for (const x of tracks) draw(q, x);
    expect((performance.now() - t0) / tracks.length).toBeLessThan(700);
    expect(PROFILE_BY_ID[songs[0].id]).toBeTruthy();
  });
});
