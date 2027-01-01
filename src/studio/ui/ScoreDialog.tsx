// The score of a track (Phase 17, FEATURES.md F17.3): what to print on one side, the pages as they will be printed on
// the other, and the PDF. The pages come from src/studio/sheet, the same ones for the screen and for the file.
import { useEffect, useMemo, useState } from 'react';
import { Download, ZoomIn, ZoomOut } from 'lucide-react';
import { useStore } from '../../state/store';
import { saveBlob } from '../../platform/platform';
import { SCRIPTS, type Script } from '../../theory/swaras';
import { Term } from '../../ui/Help';
import { Modal } from '../../ui/kit';
import { leadTrackOf } from '../chordtrack';
import { PAGES, partsOf, sheetTracks, type MusicSize, type PageSize, type SheetKind, type SheetOptions } from '../sheet/music';
import type { Sheet } from '../sheet/page';
import { pdfOf } from '../sheet/pdf';
import { sheetOf } from '../sheet/sheet';
import { svgOf } from '../sheet/svg';
import { canvasLettering, loadLetters } from '../sheet/words';
import { useStudio } from '../store';
import './sheet.css';

const KINDS: { id: SheetKind; label: string; plain: string }[] = [
  { id: 'staff', label: 'Staff notation', plain: 'Notes on five lines, as most players of Western instruments read them.' },
  { id: 'swara', label: 'Swara notation', plain: 'Swaras along the counts of the tala, the way Carnatic songs are printed.' },
];
const SIZES: { id: MusicSize; label: string }[] = [{ id: 'small', label: 'Small' }, { id: 'medium', label: 'Medium' }, { id: 'large', label: 'Large' }];
const ZOOMS = [1, 1.35, 1.8, 2.5];

/** What is printed, as the user left it on this device. The title and the credit line belong to the song and are not kept. */
type Choice = Pick<SheetOptions, 'kind' | 'page' | 'size' | 'swaras' | 'words' | 'chords' | 'gamakas' | 'sections'>;
const KEY = 'swarasense-score';
function lastChoice(): Choice {
  let c: Partial<Record<keyof Choice, unknown>> = {};
  try { c = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* nothing kept */ }
  const on = (k: keyof Choice): boolean => c[k] !== false;
  return {
    kind: c.kind === 'swara' ? 'swara' : 'staff', page: typeof c.page === 'string' && c.page in PAGES ? c.page as PageSize : 'a4', size: SIZES.find((s) => s.id === c.size)?.id ?? 'medium',
    swaras: on('swaras'), words: on('words'), chords: on('chords'), gamakas: on('gamakas'), sections: on('sections'),
  };
}

export function ScoreDialog({ onClose }: { onClose: () => void }) {
  const project = useStudio((s) => s.project);
  const picked = useStudio((s) => s.selTrack);
  const settings = useStore((s) => s.settings);
  const toast = useStore((s) => s.toast);
  const tracks = useMemo(() => sheetTracks(project).map((t) => ({ t, parts: partsOf(project, t) })), [project]);
  const [trackId, setTrackId] = useState(() => (tracks.find((x) => x.t.id === picked && x.parts.notes) ?? tracks.find((x) => x.t.id === leadTrackOf(project)?.id && x.parts.notes) ?? tracks.find((x) => x.parts.notes) ?? tracks[0])?.t.id ?? '');
  const [choice, setChoice] = useState(lastChoice);
  const [script, setScript] = useState<Script>(settings.script);
  const [variants, setVariants] = useState(settings.showVariant);
  const [title, setTitle] = useState(project.name);
  const [credit, setCredit] = useState('');
  const [zoom, setZoom] = useState(0);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);

  const now = tracks.find((x) => x.t.id === trackId), track = now?.t, parts = now?.parts, printable = !!parts?.notes;
  const set = (c: Partial<Choice>): void => setChoice((o) => { const n = { ...o, ...c }; try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* not kept */ } return n; });
  const options = useMemo((): SheetOptions => ({ ...choice, track: trackId, script, variants, title, credit }), [choice, trackId, script, variants, title, credit]);

  useEffect(() => {
    if (!printable) return;
    let current = true;
    // a moment after the last change, so that typing a title stays quick
    const t = setTimeout(async () => {
      const own = project.tracks.find((x) => x.id === options.track);
      await loadLetters([options.title, options.credit, SCRIPTS.find((s) => s.id === options.script)?.sample ?? '', own?.name ?? '', ...project.markers.map((m) => m.name), ...(own?.regions ?? []).flatMap((r) => (r.notes ?? []).map((n) => n.ly ?? ''))]);
      if (current) setSheet(sheetOf(project, options, canvasLettering));
    }, 60);
    return () => { current = false; clearTimeout(t); };
  }, [project, options, printable]);
  const pages = useMemo(() => (sheet && printable ? sheet.pages.map((ops, i) => svgOf(sheet, ops, `sheet${i}`)) : []), [sheet, printable]);

  const save = async (): Promise<void> => {
    if (!track) return;
    setBusy(true);
    try {
      const name = `${title.trim() || project.name} - ${track.name}`.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
      const bytes = await pdfOf(sheetOf(project, options, canvasLettering), { title: title.trim() || project.name, date: new Date() }, canvasLettering);
      toast(await saveBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${name}.pdf`), 'ok');
    } catch (e) { toast((e as Error).message, 'error'); }
    setBusy(false);
  };
  const tick = (key: 'swaras' | 'words' | 'chords' | 'gamakas' | 'sections', label: string, hint: string) => <label className="st-check" title={hint}><input type="checkbox" checked={choice[key]} onChange={(e) => set({ [key]: e.target.checked })} /> {label}</label>;

  return (
    <Modal title="Score" look="studio st-dialogs" onClose={onClose}>
      <div className="st-sheet">
        <div className="st-sheet-side">
          <label className="st-sheet-field">Track
            <select value={trackId} onChange={(e) => setTrackId(e.target.value)}>
              {tracks.map(({ t, parts: q }) => <option key={t.id} value={t.id}>{t.name}{q.notes ? '' : ' (no notes)'}</option>)}
            </select>
          </label>
          <div className="st-sheet-kinds" role="radiogroup" aria-label="Kind of score">
            {KINDS.map((k) => (
              <button key={k.id} type="button" role="radio" aria-checked={choice.kind === k.id} className={`st-sheet-kind${choice.kind === k.id ? ' on' : ''}`} onClick={() => set({ kind: k.id })}><b>{k.label}</b><span>{k.plain}</span></button>
            ))}
          </div>
          <fieldset className="st-sheet-ticks">
            <legend>Print</legend>
            {choice.kind === 'staff' && tick('swaras', 'Swaras under the notes', 'The name of each note in the raga, with a dot for the octave')}
            {parts?.words && tick('words', 'Words', 'The syllables under the notes they are sung on')}
            {parts?.chords && tick('chords', 'Chord names', 'The chords of the song over the music')}
            {parts?.gamakas && <span className="st-sheet-row">{tick('gamakas', 'Gamaka signs', 'A sign over every note with a slide, shake or flick; the last page says what they mean')}<Term k="gamaka">?</Term></span>}
            {parts?.sections && tick('sections', 'Section names', 'Pallavi, charanam, interlude and so on, where they begin')}
            {(choice.kind === 'swara' || choice.swaras) && <label className="st-check" title="R1 or R2 and so on, where the raga has both or the note is from outside it"><input type="checkbox" checked={variants} onChange={(e) => setVariants(e.target.checked)} /> Numbers on swaras, where needed</label>}
          </fieldset>
          <div className="st-sheet-two">
            <label className="st-sheet-field">Swaras in
              <select value={script} disabled={choice.kind === 'staff' && !choice.swaras} onChange={(e) => setScript(e.target.value as Script)}>{SCRIPTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
            </label>
            <label className="st-sheet-field">Music
              <select value={choice.size} onChange={(e) => set({ size: e.target.value as MusicSize })}>{SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
            </label>
            <label className="st-sheet-field">Paper
              <select value={choice.page} onChange={(e) => set({ page: e.target.value as PageSize })}>{Object.entries(PAGES).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}</select>
            </label>
          </div>
          <label className="st-sheet-field">Title<input type="text" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="st-sheet-field">Words and music by<input type="text" value={credit} maxLength={160} placeholder="Nothing is printed when this is empty" onChange={(e) => setCredit(e.target.value)} /></label>
          <div className="st-row-btns">
            <button className="btn primary small" disabled={!printable || busy} onClick={() => void save()}><Download size={15} /> Save PDF</button>
            <span className="muted" role="status">{!printable ? '' : !sheet ? 'Setting the music' : `${sheet.pages.length} ${sheet.pages.length === 1 ? 'page' : 'pages'}`}</span>
          </div>
        </div>
        <div className="st-sheet-main">
          <div className="st-sheet-zoom" role="group" aria-label="Size of the pages on the screen">
            <button className="st-mini" aria-label="Show the pages smaller" title="Smaller" disabled={!zoom} onClick={() => setZoom(zoom - 1)}><ZoomOut size={14} /></button>
            <button className="st-mini" aria-label="Show the pages larger" title="Larger" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}><ZoomIn size={14} /></button>
          </div>
          <div className="st-sheet-pages" tabIndex={0} aria-label="Pages of the score">
            {printable ? pages.map((svg, i) => <div key={i} className="st-sheet-page" role="img" aria-label={`Page ${i + 1} of ${pages.length}`} style={{ width: `${ZOOMS[zoom] * 100}%`, aspectRatio: `${sheet!.w} / ${sheet!.h}` }} dangerouslySetInnerHTML={{ __html: svg }} />)
              : <p className="st-sheet-none">{track ? <>“{track.name}” has no notes yet, so there is nothing to print. {tracks.some((x) => x.parts.notes) ? 'Pick another track.' : 'Draw or record some, or write parts in Generate.'}</> : 'This song has no track with pitched notes. Drums and recordings cannot be printed as a score.'}</p>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
