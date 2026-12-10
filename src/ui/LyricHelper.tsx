// Lyric suggestions for the current song structure. Offline and rule-based (phrase banks + rhyme +
// syllable fit + a memory of what was already suggested); never overwrites what the user typed.
import { useMemo, useState } from 'react';
import { PenLine, RefreshCw, Eraser } from 'lucide-react';
import { THEME_LIST, type ThemeId } from '../lyrics/bank';
import { clearLyricMemory, loadLyricMemory, remember, saveLyricMemory, writeLyrics, type LyricLang, type LyricResult, type LyricSectionSpec } from '../lyrics/write';
import { blockNames, type StudioBlock } from '../generate/tamil';
import type { StyleId } from '../generate/styles';
import type { Song } from '../generate/types';
import { randomSeed } from '../generate/rng';
import { useStore } from '../state/store';

const THEME_FOR_STYLE: Partial<Record<StyleId, ThemeId>> = {
  tKuthu: 'dance', tGaana: 'friendship', tMelody: 'love', tMass: 'mass', tRap: 'motivation', tIndie: 'love', tSoup: 'heartbreak', tFolk: 'dance', tRetro: 'love',
  teMass: 'mass', teFolk: 'dance', teMelody: 'love', kuthu: 'dance', romantic: 'love', trap: 'motivation', edm: 'dance', cinematic: 'mass',
  c26Anthem: 'mass', c26Melody: 'love', c26Bounce: 'dance', c26Bgm: 'mass', c26Sad: 'heartbreak', c26RapHook: 'motivation',
};

export function sectionSpecs(blocks: StudioBlock[], song: Song, lineBeats: number): LyricSectionSpec[] {
  const names = blockNames(blocks);
  const lead = song.tracks.find((t) => t.id === 'lead')?.notes ?? [];
  return blocks.map((b, i) => {
    const sec = song.sections[i];
    const targets = sec ? Array.from({ length: b.lines }, (_, k) => {
      const a = sec.start + k * lineBeats;
      return lead.filter((n) => n.t >= a - 1e-6 && n.t < a + lineBeats - 1e-6 && n.d >= 0.2).length;
    }) : undefined;
    return { name: names[i], type: b.type, lines: b.lines, targets: b.type === 'rap' ? targets?.map(() => Math.round(lineBeats * 2)) : targets };
  });
}

const KIND_TYPE: Record<string, LyricSectionSpec['type']> = {
  intro: 'intro', pallavi: 'hook', anupallavi: 'prehook', charanam: 'verse', interlude: 'bgm', outro: 'outro', drop: 'drop', rap: 'rap',
  alapana: 'bgm', kalpanaswaram: 'bgm', tihai: 'bgm', composed: 'verse',
};

/** Lyric sections for any generated song (Create): pallavi = hook, charanam = verse, and so on. */
export function specsFromSong(song: Song, lineBeats: number): LyricSectionSpec[] {
  const lead = song.tracks.find((t) => t.id === 'lead')?.notes ?? [];
  return song.sections.map((sec) => {
    const lines = Math.max(1, Math.round((sec.end - sec.start) / lineBeats));
    const type = KIND_TYPE[sec.kind] ?? 'verse';
    const targets = Array.from({ length: lines }, (_, k) => {
      const a = sec.start + k * lineBeats;
      return lead.filter((n) => n.t >= a - 1e-6 && n.t < a + lineBeats - 1e-6 && n.d >= 0.2).length;
    });
    return { name: sec.name, type, lines, targets };
  });
}

export function LyricHelper({ blocks, song, lineBeats, style, lyrics = '', onApply }: { blocks?: StudioBlock[]; song: Song; lineBeats: number; style: StyleId; lyrics?: string; onApply?: (text: string) => void }) {
  const toast = useStore((s) => s.toast);
  const [theme, setTheme] = useState<ThemeId>(THEME_FOR_STYLE[style] ?? 'love');
  const [lang, setLang] = useState<LyricLang>('tanglish');
  const [res, setRes] = useState<LyricResult | null>(null);
  const specs = useMemo(() => (blocks ? sectionSpecs(blocks, song, lineBeats) : specsFromSong(song, lineBeats)), [blocks, song, lineBeats]);

  const write = () => {
    const mem = loadLyricMemory();
    const r = writeLyrics({ sections: specs, theme, lang, seed: randomSeed(), memory: mem });
    saveLyricMemory(remember(mem, r));
    setRes(r);
  };

  const apply = async () => {
    if (!res) return;
    if (!onApply) {
      let ok = false;
      try { await navigator.clipboard.writeText(res.text); ok = true; } catch { /* clipboard blocked */ }
      toast(ok ? 'Lyrics copied' : 'Copy not allowed here: select the text and copy it', ok ? 'ok' : 'info');
      return;
    }
    onApply(lyrics.trim() ? `${lyrics.trim()}\n\n${res.text}` : res.text);
    toast(lyrics.trim() ? 'Suggestions added below your lyrics. Your own lines were kept.' : 'Suggestions put in the lyrics box. Edit them freely.', 'ok');
  };

  return (
    <div className="panel stack lyric-helper">
      <div className="row"><PenLine size={16} /><b className="grow">Suggest lyrics</b></div>
      <p className="muted small">
        Picks lines from SwaraSense’s own hand-written phrase lists, fills them with words for your theme, rhymes them,
        and fits each line to the number of notes in your tune. It remembers what it suggested before, so the next set
        uses different lines. Offline, not AI. Please have a native speaker check Tamil lines before you release a song.
      </p>
      <div className="grid2">
        <label className="field"><span className="label">Theme</span>
          <select value={theme} onChange={(e) => setTheme(e.target.value as ThemeId)}>
            {THEME_LIST.map((t) => <option key={t.id} value={t.id}>{t.name} — {t.blurb}</option>)}
          </select>
        </label>
        <label className="field"><span className="label">Language</span>
          <select value={lang} onChange={(e) => setLang(e.target.value as LyricLang)}>
            <option value="tanglish">Tanglish (Tamil in English letters)</option>
            <option value="tamil">தமிழ் (Tamil script)</option>
            <option value="english">English</option>
            <option value="mix">Tamil hook and verses, Tanglish rap</option>
          </select>
        </label>
      </div>
      <div className="row">
        <button className="btn primary small" onClick={write}>{res ? <><RefreshCw size={14} /> Another set</> : <><PenLine size={14} /> Write lyrics for my structure</>}</button>
        {res && <button className="btn small" onClick={() => void apply()}>{!onApply ? 'Copy lyrics' : lyrics.trim() ? 'Add below my lyrics' : 'Put in the lyrics box'}</button>}
        <button className="btn small ghost" title="Forget earlier suggestions, so any line can come back" onClick={() => { clearLyricMemory(); toast('Lyric memory cleared', 'ok'); }}><Eraser size={14} /> Forget past suggestions</button>
      </div>
      {res && (
        <div className="lyric-suggest">
          {res.text.split('\n').map((ln, i) => {
            if (!ln) return <br key={i} />;
            if (ln.startsWith('[')) return <b key={i} className="ls-head">{ln}</b>;
            const meta = res.lines.find((l) => l.text === ln);
            return (
              <div key={i} className="ls-line">
                <span>{ln}</span>
                {meta && <span className="muted small">{meta.syl} syl · aim {meta.target}</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
