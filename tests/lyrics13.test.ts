// Phase 13: prosody (syllables, vowel length, weight, stress) and lyrics-to-melody fitting (FEATURES.md F13.2;
// PROMPTS.md Phase 13: 30 hand-made lines per language with at least 90% of the long vowels on notes of a beat or more).
import { describe, expect, it } from 'vitest';
import { COMPOSERS } from '../src/compose/composers';
import { contextFromProfile, PROFILE_BY_ID } from '../src/compose/styles';
import type { MusicalContext } from '../src/compose/context';
import { composePart } from '../src/compose/levels';
import { beatsNeeded, fitRhythm, HOLD, lineOptions, placeOnNotes, singPhrases, type LyricFit, type PhraseWindow } from '../src/compose/lyricfit';
import { COMPOSER_VERSION, type PartNote } from '../src/compose/part';
import { flipLength, prosodyOf, scriptOf, splitLine, wordsOf, type SungLanguage } from '../src/theory/prosody';
import { getRaga } from '../src/theory/ragas';
import { countSyllables } from '../src/theory/syllables';
import { leadTrackOf } from '../src/studio/chordtrack';
import { projectToMidi } from '../src/studio/exporter';
import { projectFromProfile } from '../src/studio/fromProfile';
import { applyLyricRow, applyLyrics, clearLyrics, lyricsOf, planLyrics } from '../src/studio/lyrics';
import { projectToMusicXml } from '../src/studio/midi/musicxml';
import { migrateProject, projectForFile } from '../src/studio/model';
import lines from './fixtures/lyric-lines.json';
import { check } from './util/check';

const LANGS = ['tamil', 'telugu', 'malayalam'] as const;
const pattern = (line: string, lang?: SungLanguage) => prosodyOf(line, lang).map((s) => (s.long ? '-' : 'u')).join('');
const texts = (line: string, lang?: SungLanguage) => prosodyOf(line, lang).map((s) => s.text);

describe('prosody', () => {
  it('splits words into sung syllables in each script', () => {
    expect(texts('சந்தம்')).toEqual(['சந்', 'தம்']); // a pulli consonant stays with the syllable before it
    expect(texts('అమ్మ')).toEqual(['అ', 'మ్మ']); // a conjunct is written with the syllable it opens
    expect(texts('സംഗീതം')).toEqual(['സം', 'ഗീ', 'തം']);
    expect(texts('ಕನಸು')).toEqual(['ಕ', 'ನ', 'ಸು']);
    expect(texts('Thangamaana neram', 'tamil')).toEqual(['Tha', 'nga', 'maa', 'na', 'ne', 'ram']);
    expect(scriptOf('மழை')).toBe('tamil');
    expect(scriptOf('mazhai')).toBeNull();
  });
  it('marks long vowels: Tamil nedil, deergha, diphthongs, and the shortened Tamil ai', () => {
    expect(pattern('நீ வா')).toBe('--');
    expect(pattern('கனவு')).toBe('uuu');
    expect(pattern('கை')).toBe('-'); // ai in the first syllable is long
    expect(pattern('மழை')).toBe('uu'); // and short after it (aikaara kurukkam)
    expect(pattern('ప్రేమ')).toBe('-u');
    expect(pattern('മോഹം')).toBe('-u');
    expect(pattern('പാട്ട്')).toBe('-u'); // the half-u is a syllable of its own
  });
  it('marks heavy syllables and word stress', () => {
    const amma = prosodyOf('అమ్మ');
    expect(amma.map((s) => s.heavy)).toEqual([true, false]);
    expect(amma.map((s) => s.stress)).toEqual([1, 0]);
    // a short open first syllable gives its stress to a long second one
    expect(prosodyOf('വരാം').map((s) => s.stress)).toEqual([0, 1]);
    expect(prosodyOf('கண்ணாடி').map((s) => s.stress)).toEqual([1, 0.4, 0]);
  });
  it('gives each syllable its sounds, with Tamil voicing', () => {
    const s = prosodyOf('தங்கம் பாட்டு காகம்');
    expect(s.map((x) => `${x.onset.join('')}${x.vowel}${x.coda.join('')}`)).toEqual(['thang', 'gam', 'paaT', 'Tu', 'kaa', 'gam']);
    expect(prosodyOf('సంగీతం').map((x) => x.coda.join(''))).toEqual(['ng', '', 'm']);
  });
  it('agrees with the 2.0 syllable counter on Tamil script', () => {
    for (const l of lines.tamil) expect(prosodyOf(l).length, l).toBe(countSyllables(l));
  });
  it('reads Latin spelling with the same vowel lengths as the script', () => {
    let same = 0, all = 0;
    for (const lang of LANGS) for (const [script, latin] of lines.latin[lang]) {
      const a = pattern(script), b = pattern(latin, lang);
      expect(b.length, latin).toBe(a.length);
      for (let i = 0; i < a.length; i++) { all++; if (a[i] === b[i]) same++; }
    }
    expect(same / all).toBeGreaterThanOrEqual(0.95);
  });
  it('lets the writer force and flip vowel lengths, and splits a line at a word', () => {
    expect(pattern('ke:zhe', 'malayalam')).toBe('-u');
    expect(flipLength(prosodyOf('kanavu'), new Set([1])).map((s) => s.long)).toEqual([false, true, false]);
    expect(splitLine('Megam pole naanum poven, thooram pogum neram')).toEqual(['Megam pole naanum poven,', 'thooram pogum neram']);
    expect(splitLine('Megam')).toBeNull();
    expect(wordsOf('Vaa (x2) [Hook] nee, po!')).toEqual(['Vaa', 'nee', 'po']);
    expect(prosodyOf('')).toEqual([]);
    expect(prosodyOf('123 !!')).toEqual([]);
  });
});

/** A song context and its tune: a film melody by the melody player. */
function tuneFor(seed: number, profile: string): { ctx: MusicalContext; phrases: PhraseWindow[] } {
  const ragas = ['kalyani', 'mohanam', 'kharaharapriya', 'shankarabharanam', 'hamsadhwani', 'madhyamavati'];
  const ctx = contextFromProfile(PROFILE_BY_ID[profile], { raga: ragas[seed % ragas.length], seed, bpm: 80 + (seed % 5) * 8 });
  const part = composePart(ctx, { composer: 'melody', ...COMPOSERS.melody.defaults, style: seed % 2 ? 'film' : 'lyrical', follow: true, seed, version: COMPOSER_VERSION, level: 'musical' });
  return { ctx, phrases: singPhrases(ctx, part.notes) };
}

/** Checks every fit must pass: the tune's raga, one note at a time, inside the window, every syllable once and in order. */
function valid(ctx: MusicalContext, win: PhraseWindow, fit: LyricFit, syl: ReturnType<typeof prosodyOf>, tag: string) {
  const raga = getRaga(ctx.raga).notes;
  fit.notes.forEach((n, i) => {
    check(raga.includes(((n.p % 12) + 12) % 12), () => `${tag}: pitch ${n.p} outside the raga`);
    check(n.d > 0 && n.t >= win.from - 1e-6 && n.t + n.d <= Math.max(win.to, win.notes[win.notes.length - 1].t + win.notes[win.notes.length - 1].d) + 1e-6, () => `${tag}: note ${n.t}+${n.d} outside ${win.from}-${win.to}`);
    if (i) check(fit.notes[i - 1].t + fit.notes[i - 1].d <= n.t + 1e-6, () => `${tag}: overlap at ${n.t}`);
  });
  const sung = fit.notes.filter((n) => n.ly !== HOLD).map((n) => n.ly!.replace(/-$/, ''));
  expect(sung, tag).toEqual(syl.map((s) => s.text));
  expect(fit.starts.length, tag).toBe(syl.length);
}

describe('fitting lyrics to a tune', () => {
  for (const lang of LANGS) {
    it(`${lang}: 30 lines, at least 90% of long vowels on notes of a beat or more`, () => {
      expect(lines[lang].length).toBe(30);
      let longs = 0, ok = 0, ends = 0, fits = 0, stresses = 0, stressOk = 0;
      lines[lang].forEach((line, k) => {
        const { ctx, phrases } = tuneFor(k + 1, ['folkOrchestral80s', 'malayalamMelody', 'telugu-mass-dance'][k % 2]);
        const sing = (text: string, at: number, depth = 0): void => {
          const syl = prosodyOf(text, lang);
          const win = phrases[at % phrases.length];
          const o = lineOptions(ctx, win, syl);
          const halves = o.best === 'split' && depth < 2 ? splitLine(text, lang) : null;
          if (halves) { sing(halves[0], at, depth + 1); sing(halves[1], at + 1, depth + 1); return; }
          const fit = o.best === 'place' ? o.place : o.tweak ?? o.place;
          check(!!fit, () => `${lang} line ${k + 1}: no fit`);
          valid(ctx, win, fit!, syl, `${lang} line ${k + 1}`);
          longs += fit!.report.longs; ok += fit!.report.longOk;
          stresses += fit!.report.stresses; stressOk += fit!.report.stressOk;
          fits++; if (fit!.report.endStrong) ends++;
        };
        sing(line, k);
      });
      console.log(`${lang}: ${ok}/${longs} long vowels held (${((100 * ok) / longs).toFixed(1)}%), ${stressOk}/${stresses} stresses on strong beats, ${ends}/${fits} lines end on a strong beat`);
      expect(longs).toBeGreaterThan(60);
      expect(ok / longs).toBeGreaterThanOrEqual(0.9);
      expect(ends / fits).toBeGreaterThanOrEqual(0.9);
    });
  }

  const { ctx, phrases } = tuneFor(3, 'folkOrchestral80s');
  const win = phrases[0];
  it('is deterministic and does not change its input', () => {
    const syl = prosodyOf(lines.tamil[0]);
    const before = JSON.stringify(win);
    expect(fitRhythm(ctx, win, syl)).toEqual(fitRhythm(ctx, win, syl));
    expect(placeOnNotes(ctx, win.notes, prosodyOf('நீ வா'))).toEqual(placeOnNotes(ctx, win.notes, prosodyOf('நீ வா')));
    expect(JSON.stringify(win)).toBe(before);
  });
  it('keeps the tune when the words fit it, and holds spare notes', () => {
    const notes: PartNote[] = [[0, 1, 0], [1, 0.5, 2], [1.5, 0.5, 4], [2, 1, 4], [3, 0.5, 2], [3.5, 0.5, 0], [4, 2, 0]].map(([t, d, p]) => ({ t, d, p, v: 0.7 }));
    const fit = placeOnNotes(ctx, notes, prosodyOf('வா மகனே வா'))!;
    expect(fit.notes.map((n) => [n.t, n.d, n.p])).toEqual(notes.map((n) => [n.t, n.d, n.p]));
    expect(fit.notes[0].ly).toBe('வா');
    expect(fit.notes.filter((n) => n.ly === HOLD).length).toBe(notes.length - 5);
    expect(placeOnNotes(ctx, notes, prosodyOf('ஒரு சிறு பறவை வானில் பறந்தது'))).toBeNull();
  });
  it('says when a line is too long, and offers to split it', () => {
    const long = `${lines.tamil[1]} ${lines.tamil[7]} ${lines.tamil[24]}`;
    const syl = prosodyOf(long);
    expect(beatsNeeded(syl)).toBeGreaterThan(win.to - win.from);
    const o = lineOptions(ctx, win, syl);
    expect(o.best).toBe('split');
    expect(o.why).toMatch(/split/);
    expect(splitLine(long)!.join(' ')).toBe(long);
  });
});

describe('lyrics on a Studio track', () => {
  const p = projectFromProfile(PROFILE_BY_ID.folkOrchestral80s, { raga: 'mohanam', seed: 5 });
  const lead = leadTrackOf(p)!;
  const sheet = `[Pallavi]\n${lines.tamil[0]}\n${lines.tamil[1]}\n\n[Charanam 1]\n${lines.tamil[2]}`;
  const tuneOf = (q: typeof p) => q.tracks.find((t) => t.id === lead.id)!;

  it('sends the lines under a header to that section, one line to a phrase', () => {
    const rows = planLyrics(p, lead, sheet, 'tamil');
    expect(rows.map((r) => r.section)).toEqual(['Pallavi', 'Pallavi', 'Charanam 1']);
    expect(rows[1].phrase).toBe(rows[0].phrase + 1);
    expect(rows.every((r) => r.window && r.options)).toBe(true);
    expect(planLyrics(p, lead, lines.tamil.slice(0, 2).join('\n'), 'tamil').map((r) => r.phrase)).toEqual([0, 1]);
    // more lines than phrases: the last ones have nowhere to go, and say so
    const many = planLyrics(p, lead, Array(200).fill(lines.tamil[0]).join('\n'), 'tamil');
    expect(many[199].phrase).toBe(-1);
  });
  it('writes the words into the notes, only where they are sung, and reads them back', () => {
    const rows = planLyrics(p, lead, sheet, 'tamil');
    const { project: q, set } = applyLyrics(p, lead.id, rows);
    expect(set).toBe(3);
    expect(lyricsOf(q, tuneOf(q))).toBe([lines.tamil[0], lines.tamil[1], lines.tamil[2]].join('\n'));
    const outside = (x: typeof p) => tuneOf(x).regions.flatMap((r) => r.notes!.map((n) => ({ ...n, t: r.start + n.t }))).filter((n) => !rows.some((w) => n.t >= w.window!.from - 1e-6 && n.t < w.window!.to + 1e-6)).map((n) => [n.t, n.p, n.d]);
    expect(outside(q)).toEqual(outside(p));
    expect(q.tracks.filter((t) => t.id !== lead.id)).toEqual(p.tracks.filter((t) => t.id !== lead.id));
    expect(projectForFile(q).schema).toBe(2);
    expect(lyricsOf(migrateProject(JSON.parse(JSON.stringify(projectForFile(q)))), tuneOf(q))).toBe(lyricsOf(q, tuneOf(q)));
    expect(clearLyrics(q, lead.id).tracks.find((t) => t.id === lead.id)!.regions.some((r) => r.notes!.some((n) => n.ly))).toBe(false);
  });
  it('keeping the tune adds words and changes nothing else', () => {
    const rows = planLyrics(p, lead, 'நீ வா', 'tamil');
    const q = applyLyricRow(p, lead.id, rows[0], 'place');
    const bare = clearLyrics(q, lead.id);
    expect(JSON.stringify(bare.tracks)).toBe(JSON.stringify(p.tracks));
    expect(q).not.toBe(p);
  });
  it('the words travel to MusicXML and MIDI', async () => {
    const { project: q } = applyLyrics(p, lead.id, planLyrics(p, lead, lines.tamil[0], 'tamil'));
    const xml = projectToMusicXml(q);
    expect(xml).toContain('<lyric number="1"><syllabic>begin</syllabic><text>கா</text>');
    expect(xml).toContain('<syllabic>end</syllabic><text>டும்</text>');
    expect((xml.match(/<lyric /g) ?? []).length).toBe(prosodyOf(lines.tamil[0]).length);
    const midi = new Uint8Array(await projectToMidi(q).arrayBuffer());
    const text = new TextDecoder().decode(midi);
    expect(text).toContain('கா-');
    expect(text).toContain('டும் ');
    expect(projectToMusicXml(p)).not.toContain('<lyric');
  });
});
