// Lyrics fit (Phase 13, FEATURES.md F13.2): a lyric sheet on the phrases of a tune. Each line shows its syllables with
// the long vowels marked (click one to correct it), the phrase it is sung on and how well it sits; the words go on the
// notes as they are, or the phrase is re-timed for them, or the line is split. Everything is one undo step.
import { useMemo, useState } from 'react';
import { Eraser, Music, Play, Scissors, Wand2 } from 'lucide-react';
import type { FitChoice } from '../../compose/lyricfit';
import { splitLine, SUNG_LANGUAGES, type SungLanguage } from '../../theory/prosody';
import { useStore } from '../../state/store';
import { Term } from '../../ui/Help';
import { studioEngine } from '../engine';
import { applyLyricRow, applyLyrics, clearLyrics, fitOf, hasLyrics, languageOf, lyricsOf, planLyrics, type LyricRow } from '../lyrics';
import { tuneOf } from '../guideVocal';
import type { StudioNote } from '../model';
import { useStudio } from '../store';
import { leadTrackOf } from '../chordtrack';
import { meterOf } from '../tempo';
import { GuideVocal } from './GuideVocal';

const LANG_KEY = 'swarasense.sungLanguage';
const isLang = (x: string | null): x is SungLanguage => SUNG_LANGUAGES.some((l) => l.id === x);
const CHOICE: Record<FitChoice, string> = { place: 'keep the tune', tweak: 're-time the tune', split: 'split the line' };

export function LyricsPanel() {
  const project = useStudio((s) => s.project);
  const { edit, selTrack, select } = useStudio();
  const toast = useStore((s) => s.toast);
  const chosen = project.tracks.find((t) => t.id === selTrack && t.kind === 'instrument' && t.role !== 'drone');
  // words go on the tune: a guide vocal takes them from there
  const track = (chosen && tuneOf(project, chosen)) ?? chosen ?? leadTrackOf(project);
  const [lang, setLang] = useState<SungLanguage>(() => { try { const x = localStorage.getItem(LANG_KEY); return isLang(x) ? x : 'tamil'; } catch { return 'tamil'; } });
  const [text, setText] = useState('');
  const [flips, setFlips] = useState<Record<number, Set<number>>>({});
  const [from, setFrom] = useState<'start' | 'region'>('start');
  const selRegion = useStudio((s) => s.selRegion);
  const region = track?.regions.find((r) => r.id === selRegion);
  const lineLang = languageOf(text, lang);
  const rows = useMemo(() => (track && text.trim() ? planLyrics(project, track, text, lineLang, { from: from === 'region' && region ? region.start : 0, flips }) : []), [project, track, text, lineLang, from, region, flips]);
  if (!track) return <p className="muted">Add an instrument track with a tune first: the words are sung on its notes.</p>;

  const chooseLang = (l: SungLanguage) => { setLang(l); try { localStorage.setItem(LANG_KEY, l); } catch { /* private mode */ } };
  const flip = (line: number, syl: number) => setFlips((f) => { const s = new Set(f[line] ?? []); if (s.has(syl)) s.delete(syl); else s.add(syl); return { ...f, [line]: s }; });
  const write = (row: LyricRow, choice: FitChoice) => edit(choice === 'place' ? 'Place words' : 'Fit tune to words', (p) => applyLyricRow(p, track.id, row, choice));
  const split = (row: LyricRow, i: number) => {
    const two = splitLine(row.text, lineLang);
    if (!two) { toast('One word cannot be split', 'info'); return; }
    // the i-th lyric line of the sheet (headers and blank lines are not lines)
    let k = -1;
    setText(text.split('\n').flatMap((l) => { const s = l.trim(); if (!s || /^\[.+\]$|^#/.test(s)) return [l]; k++; return k === i ? two : [l]; }).join('\n'));
    setFlips({});
  };
  const hear = (row: LyricRow, choice: FitChoice) => {
    const fit = fitOf(row, choice === 'split' ? (row.options?.tweak ? 'tweak' : 'place') : choice);
    if (!fit || !row.window) return;
    const k = 100 / project.bpm;
    const notes = fit.notes.map((n): StudioNote => ({ t: (n.t - row.window!.from) * k, d: n.d * k, p: project.tonicMidi + n.p, v: n.v, ...(n.ly ? { ly: n.ly } : {}) }));
    void studioEngine.audition(track, { notes }, project);
  };
  const all = () => {
    const { project: q, set } = applyLyrics(project, track.id, rows);
    if (!set) { toast('No line fits yet: split the long ones, or shorten them', 'info'); return; }
    edit('Fit lyrics', () => q);
    const left = rows.length - set;
    toast(`${set} line${set === 1 ? '' : 's'} set on ${track.name}${left ? `; ${left} still need${left === 1 ? 's' : ''} splitting or another phrase` : ''}`, left ? 'info' : 'ok');
  };

  return (
    <>
      <p className="muted">
        Type a line for each phrase of <b>{track.name}</b> (select a track to change), in Tamil, Telugu or Malayalam script or in Latin letters. A <Term k="long-vowel">long vowel</Term> gets a note of a beat or more, a word's stress a strong beat, and the line ends on one.
        {' '}Headers such as [Pallavi] send the lines under them to that section.
      </p>
      <div className="st-form">
        <label>Language (for Latin letters)
          <select value={lang} aria-label="Lyric language" onChange={(e) => chooseLang(e.target.value as SungLanguage)}>{SUNG_LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        </label>
        <label>Start at
          <select value={from} aria-label="Start lyrics at" onChange={(e) => setFrom(e.target.value as 'start' | 'region')}><option value="start">The first phrase</option><option value="region" disabled={!region}>The selected region</option></select>
        </label>
      </div>
      <textarea rows={4} value={text} aria-label="Lyrics to fit" onChange={(e) => { setText(e.target.value); setFlips({}); }} placeholder={'Kaalai neram pookkal paadum\nMegam pole naanum poven'} onKeyDown={(e) => e.stopPropagation()} />
      {rows.length > 0 && (
        <ol className="st-lyrows" aria-label="Lyric lines">
          {rows.map((r, i) => {
            const best = r.options?.best;
            const fit = best && fitOf(r, best);
            const at = r.window ? meterOf(project).barAt(r.window.from).bar + 1 : null;
            return (
              <li key={i} className="st-lyrow">
                <div className="st-syls" role="group" aria-label={`Syllables of line ${i + 1}`}>
                  {r.syllables.map((s, k) => (
                    <button key={k} type="button" className={`st-syl${s.long ? ' long' : ''}${s.stress === 1 ? ' stress' : ''}${s.last ? ' end' : ''}`} aria-pressed={s.long}
                      title={`${s.long ? 'Long vowel' : 'Short vowel'}${s.stress === 1 ? ', stressed' : ''}. Click if that is wrong.`} onClick={() => flip(i, k)}>{s.text}</button>
                  ))}
                </div>
                {r.window && r.options ? (
                  <>
                    <button type="button" className="st-linkbtn" title="Show this phrase in the editor" onClick={() => { const rg = track.regions.find((x) => x.start <= r.window!.from + 1e-6 && x.start + x.length > r.window!.from + 1e-6); if (rg) select(track.id, rg.id); }}>{r.section || 'Phrase'} · bar {at}</button>
                    <span className="muted">{r.syllables.length} syllables, {r.window.notes.length} notes</span>
                    <span className={fit ? (fit.report.score >= 0.75 ? 'fit-good' : 'fit-short') : 'fit-long'}>{fit ? `${fit.report.longOk} of ${fit.report.longs} long vowels held${fit.report.endStrong ? ', ends on a strong beat' : ''}` : 'does not fit'}</span>
                    <span className="st-lywhy">{r.options.why}</span>
                    <span className="st-row-btns">
                      <button className="st-mini" title="Hear the line's notes" onClick={() => hear(r, best!)}><Play size={12} /></button>
                      <button className={`st-mini${best === 'place' ? ' on' : ''}`} disabled={!r.options.place} title={r.options.place ? 'Put the words on the notes as they are; spare notes are held' : 'More syllables than notes'} onClick={() => write(r, 'place')}><Music size={12} /> Keep tune</button>
                      <button className={`st-mini${best === 'tweak' ? ' on' : ''}`} disabled={!r.options.tweak} title={r.options.tweak ? 'Change the rhythm of this phrase for the words; its pitches stay' : 'The phrase is too short for this line'} onClick={() => write(r, 'tweak')}><Wand2 size={12} /> Fit tune</button>
                      <button className={`st-mini${best === 'split' ? ' on' : ''}`} title="Sing the line over two phrases" onClick={() => split(r, i)}><Scissors size={12} /> Split line</button>
                    </span>
                  </>
                ) : <span className="fit-long">{track.name} has no phrase left for this line</span>}
              </li>
            );
          })}
        </ol>
      )}
      <div className="st-row-btns">
        <button className="btn primary small" disabled={!rows.length} title={rows.length ? rows.map((r, i) => `${i + 1}: ${r.options ? CHOICE[r.options.best] : 'no phrase'}`).join(', ') : ''} onClick={all}><Wand2 size={15} /> Fit all lines</button>
        {hasLyrics(track) && <button className="btn small" title="Copy the words back from the notes" onClick={() => { setText(lyricsOf(project, track)); setFlips({}); }}>Read from track</button>}
        {hasLyrics(track) && <button className="btn small" onClick={() => edit('Clear words', (p) => clearLyrics(p, track.id))}><Eraser size={14} /> Clear words</button>}
      </div>
      <GuideVocal key={track.id} track={track} lang={lang} />
    </>
  );
}
