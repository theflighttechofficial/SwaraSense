// Assistant (Phase 13, FEATURES.md F13.3, F13.4): type what you want changed, in English or in Tamil, Telugu or
// Malayalam words in Latin letters. What was understood is shown before anything happens, "Preview changes" lists what
// would be different, and "Do it" is one undo step. Below it, the arrangement check: suggestions from the scorers,
// each with a one-tap fix. Offline: a word table and rules, no model and no network.
import { useMemo, useState } from 'react';
import { Check, ListChecks, MessageSquareText, Undo2, Wand2 } from 'lucide-react';
import { useStore } from '../../state/store';
import { applyActions, describeAction, diffProjects } from '../actions';
import { parseCommand } from '../command';
import { critique, type Suggestion } from '../critic';
import { studioEngine } from '../engine';
import { songFromText } from '../makeSong';
import type { Project } from '../model';
import { useMyStyle } from '../personal';
import { useStudio } from '../store';

const EXAMPLES = [
  'make the charanam sadder', 'add a flute answer after every hook line', 'double the tempo in the drop', 'drums quieter and bass louder',
  'repeat the pallavi at the end', 'change the lead to violin', 'add a guide vocal', 'charanathai sogama maathu', 'pallavi lo violin pettu', 'drums kurakkuka',
];

export function AssistantPanel() {
  const project = useStudio((s) => s.project);
  const past = useStudio((s) => s.past);
  const { edit, load, undo, select } = useStudio();
  const toast = useStore((s) => s.toast);
  const [text, setText] = useState('');
  const parsed = useMemo(() => (text.trim() ? parseCommand(text, project) : null), [text, project]);
  /** the result of the last preview, for the project and sentence it was made from */
  const [preview, setPreview] = useState<{ of: Project; text: string; diff: string[] } | null>(null);
  const [done, setDone] = useState<{ label: string; diff: string[]; before: Project; after: Project } | null>(null);
  const [check, setCheck] = useState<{ of: Project; list: Suggestion[] } | null>(null);
  const personal = useMyStyle((s) => s.model);
  const canDo = !!parsed && parsed.actions.length > 0;

  const showDiff = () => { if (parsed) setPreview({ of: project, text, diff: diffProjects(project, applyActions(project, parsed.actions, { personal })) }); };
  const run = () => {
    if (!parsed || !canDo) return;
    if (parsed.create !== undefined) {
      const made = songFromText(parsed.create, project);
      if (!made) { toast('I did not recognise a style, raga, tempo or instrument in that. Try “make a fast kuthu song in mohanam with nadaswaram”.', 'info'); return; }
      studioEngine.stop();
      load(made.project, 'Assistant: new song');
      setDone({ label: text, diff: made.understood.map((u) => `${u.label}: ${u.value}`), before: project, after: useStudio.getState().project });
      setText('');
      return;
    }
    const next = applyActions(project, parsed.actions, { personal });
    const diff = diffProjects(project, next);
    if (!diff.length) { toast('That would change nothing: the song is already like that.', 'info'); return; }
    edit(`Assistant: ${text.length > 40 ? `${text.slice(0, 38)}…` : text}`, () => next);
    setDone({ label: text, diff, before: project, after: useStudio.getState().project });
    setPreview(null);
    setCheck(null);
    setText('');
  };
  const runCheck = () => setCheck({ of: project, list: critique(project, { personal }) });
  const fix = (s: Suggestion) => {
    edit(`Fix: ${s.fix.label.length > 40 ? `${s.fix.label.slice(0, 38)}…` : s.fix.label}`, (p) => applyActions(p, s.fix.actions, { personal }));
    const now = useStudio.getState().project;
    setCheck({ of: now, list: critique(now, { personal }) });
    toast(`${s.fix.label}. ${s.measure}: ${Math.round(s.score * 100)} to ${Math.round(s.fixed * 100)}`, 'ok');
  };
  const show = (s: Suggestion) => {
    if (s.span) { studioEngine.seek(s.span.from); }
    if (s.trackId) { const t = project.tracks.find((x) => x.id === s.trackId); const r = t?.regions.find((x) => !s.span || (x.start < s.span.to && x.start + x.length > s.span.from)); if (t) select(t.id, r?.id ?? null); }
  };
  // Undo belongs to the edit just made: it goes once the project has moved on
  const undoable = done && done.after === project && past[past.length - 1] === done.before;
  const fresh = check && check.of === project ? check.list : null;

  return (
    <div className="st-gen st-assist">
      <section className="st-card">
        <h3><MessageSquareText size={16} /> Tell the Studio what to do</h3>
        <p className="muted">English, or Tamil, Telugu and Malayalam words in Latin letters. Works offline with rules, not a language model: it shows what it understood before it changes anything.</p>
        <textarea rows={2} value={text} aria-label="Assistant request" placeholder="e.g. make the charanam sadder" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); run(); } }} />
        <div className="st-examples">{EXAMPLES.map((x) => <button key={x} className="st-chipbtn" onClick={() => setText(x)}>{x}</button>)}</div>
        {parsed && (
          <ul className="st-plan" aria-label="What will happen">
            {parsed.actions.map((a, i) => <li key={i}><Wand2 size={13} /> {describeAction(project, a)}</li>)}
            {parsed.notes.map((n, i) => <li key={`n${i}`} className="st-err">{n}</li>)}
          </ul>
        )}
        {preview && preview.of === project && preview.text === text && (
          <ul className="st-diff" aria-label="What would change">{preview.diff.length ? preview.diff.map((d) => <li key={d}>{d}</li>) : <li>Nothing: the song is already like that.</li>}</ul>
        )}
        <div className="st-row-btns">
          <button className="btn primary small" disabled={!canDo} onClick={run}><Check size={15} /> Do it</button>
          <button className="btn small" disabled={!canDo || parsed?.create !== undefined} onClick={showDiff}>Preview changes</button>
        </div>
        {done && (
          <div className="st-done" role="status">
            <b>{undoable ? 'Done' : 'Last request'}: {done.label}</b>
            <ul className="st-diff" aria-label="What changed">{done.diff.map((d) => <li key={d}>{d}</li>)}</ul>
            {undoable && <button className="btn small" onClick={() => { undo(); setDone(null); }}><Undo2 size={14} /> Undo this</button>}
          </div>
        )}
      </section>

      <section className="st-card">
        <h3><ListChecks size={16} /> Arrangement check</h3>
        <p className="muted">Listens with the same scorers the players use: raga, resting notes, breath, clashes in the low register, chords, groove, the hook's return and the song's shape. Every fix has been tried first and raises its score.</p>
        <div className="st-row-btns"><button className="btn small" onClick={runCheck}><ListChecks size={15} /> {check ? 'Check again' : 'Check the arrangement'}</button></div>
        {check && !fresh && <p className="muted">The song has changed since the last check.</p>}
        {fresh && (fresh.length ? (
          <ul className="st-critic" aria-label="Suggestions">
            {fresh.map((s) => (
              <li key={s.id} data-rule={s.rule}>
                <span>{s.text}</span>
                <span className="muted">{s.measure} {Math.round(s.score * 100)}, {Math.round(s.fixed * 100)} after the fix · {s.fix.label}</span>
                <span className="st-row-btns">
                  <button className="st-mini on" onClick={() => fix(s)}><Wand2 size={12} /> Fix</button>
                  {(s.span || s.trackId) && <button className="st-mini" onClick={() => show(s)}>Show me</button>}
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="fit-good">Nothing to suggest: every check passes.</p>)}
      </section>
    </div>
  );
}
