// Theme engine card (FEATURES.md F7.6): take a 3-8 note theme from a track, hear its variations (augmented,
// diminished, inverted, in a related raga, scored for a mood) and lay them out on the film-scene timeline that the
// project's markers make, as theme tracks.
import { useMemo, useState } from 'react';
import { Play, Clapperboard } from 'lucide-react';
import {
  contour, MOOD_SCORING, relatedRagas, sceneNotes, scenesFromMarkers, THEME_MOODS, themeFromNotes, variationName, vary,
  type Scene, type ThemeMood, type Variation, type VariationKind,
} from '../../compose/themes';
import { getRaga } from '../../theory/ragas';
import { useStore } from '../../state/store';
import { studioEngine } from '../engine';
import { getPreset, presetPatch } from '../instruments/presets';
import { leadTrackOf } from '../chordtrack';
import { newTrack, uid, type Project, type StudioNote, type Track } from '../model';
import { useStudio } from '../store';
import { partOf, playerOf } from '../players';

const KINDS: VariationKind[] = ['theme', 'augment', 'diminish', 'invert', 'raga'];
const ARROW: Record<number, string> = { 1: '↑', 0: '→', [-1]: '↓' };

/** The notes of a track as song-time notes in semitones from Sa. */
function trackNotes(p: Project, t: Track) {
  const s = playerOf(p, t) ?? { composer: 'melody' as const, style: '', complexity: 0.5, intensity: 0.5, follow: true, seed: 1, version: 3, level: 'musical' as const };
  return partOf(p, t, s).notes;
}

export function ThemePanel() {
  const project = useStudio((s) => s.project);
  const { edit, selTrack } = useStudio();
  const toast = useStore((s) => s.toast);
  const raga = getRaga(project.ragaId);
  const source = project.tracks.find((t) => t.id === selTrack && t.kind === 'instrument') ?? leadTrackOf(project);
  const [count, setCount] = useState(5);
  const from = project.loop.on ? project.loop.start : 0;
  const theme = useMemo(() => (source ? themeFromNotes(trackNotes(project, source), project.ragaId, from, count) : null), [project, source, from, count]);
  const related = useMemo(() => relatedRagas(project.ragaId), [project.ragaId]);
  const [target, setTarget] = useState<string>('');
  const otherRaga = target || related[0]?.raga.id || project.ragaId;
  const [mood, setMood] = useState<ThemeMood | ''>('');
  const baseScenes = useMemo(() => scenesFromMarkers(project.markers, project.lengthBeats), [project.markers, project.lengthBeats]);
  const [plan, setPlan] = useState<Record<number, Variation>>({});
  const scenes: Scene[] = baseScenes.map((s, i) => ({ ...s, variation: plan[i] ?? { kind: 'theme' } }));

  if (!source) return <p className="muted">Add an instrument track with a tune first: the theme is taken from it.</p>;
  if (!theme) return <p className="muted">{source.name} has fewer than 3 raga notes{project.loop.on ? ' after the loop start' : ''}; a theme needs 3 to 8.</p>;

  const name = (p: number) => `${raga.labels[((p % 12) + 12) % 12] ?? '?'}${p >= 12 ? '˙' : p < 0 ? '̣' : ''}`;
  const variation = (k: VariationKind): Variation => ({ kind: k, ...(k === 'raga' ? { raga: otherRaga } : {}), ...(mood ? { mood } : {}) });
  const soundFor = (v: Variation): Track => {
    const preset = v.mood ? getPreset(MOOD_SCORING[v.mood].lead) : undefined;
    return preset ? { ...newTrack('instrument', preset.name, 0), patch: presetPatch(preset) } : source;
  };
  const hear = (v: Variation) => {
    const notes: StudioNote[] = vary(theme, v).notes.map((n) => ({ t: n.t * (100 / project.bpm), d: n.d * (100 / project.bpm), p: project.tonicMidi + n.p, v: n.v }));
    void studioEngine.audition(soundFor(v), { notes }, project);
  };
  const write = () => {
    // one track per sound: the source track's sound, or each mood's lead instrument
    const parts = sceneNotes(theme, scenes);
    const bySound = new Map<string, { track: Track; notes: { t: number; d: number; p: number; v: number }[] }>();
    scenes.forEach((s, i) => {
      const key = s.variation.mood ?? '';
      if (!bySound.has(key)) {
        const base = soundFor(s.variation);
        const t = newTrack('instrument', `Theme${key ? ` · ${MOOD_SCORING[key as ThemeMood].label}` : ''}`, project.tracks.length + bySound.size, base.instrument);
        if (base.patch) t.patch = { ...base.patch, params: { ...base.patch.params } };
        bySound.set(key, { track: t, notes: [] });
      }
      bySound.get(key)!.notes.push(...parts[i].notes);
    });
    const tracks = [...bySound.values()].filter((x) => x.notes.length).map(({ track, notes }) => ({
      ...track,
      regions: scenes.map((s) => ({ id: uid('rgn'), name: s.name, start: s.start, length: s.end - s.start, notes: notes.filter((n) => n.t >= s.start && n.t < s.end).map((n) => ({ t: n.t - s.start, d: n.d, p: project.tonicMidi + n.p, v: n.v })) })).filter((r) => r.notes.length),
    }));
    edit('Theme on the scenes', (p) => ({ ...p, tracks: [...p.tracks, ...tracks] }));
    toast(`Added ${tracks.length} theme track${tracks.length === 1 ? '' : 's'} over ${scenes.length} scenes. Undo removes them.`, 'ok');
  };

  return (
    <div className="stack st-themes">
      <p className="muted">
        The theme is the first {theme.notes.length} notes of <b>{source.name}</b>{project.loop.on ? ' from the loop start' : ''}:{' '}
        <b>{theme.notes.map((n) => name(n.p)).join(' ')}</b> <span title="Contour: up, same or down">({contour(theme.notes).map((c) => ARROW[c]).join('')})</span>.
        Select another track, or set the loop, to take it from somewhere else.
      </p>
      <div className="st-form">
        <label>Notes <input type="number" min={3} max={8} value={count} onChange={(e) => setCount(Math.max(3, Math.min(8, Number(e.target.value) || 5)))} /></label>
        <label>Related raga
          <select value={otherRaga} onChange={(e) => setTarget(e.target.value)}>
            {related.map((r) => <option key={r.raga.id} value={r.raga.id}>{r.raga.name} ({r.kind === 'graha-bhedam' ? `graha bhedam: Sa on ${raga.labels[r.shift!] ?? r.shift}` : 'similar'})</option>)}
            {!related.length && <option value={project.ragaId}>none found</option>}
          </select>
        </label>
        <label>Mood
          <select value={mood} onChange={(e) => setMood(e.target.value as ThemeMood | '')}>
            <option value="">As it is</option>
            {THEME_MOODS.map((m) => <option key={m} value={m} title={MOOD_SCORING[m].hint}>{MOOD_SCORING[m].label}</option>)}
          </select>
        </label>
      </div>
      <div className="st-theme-vars">
        {KINDS.map((k) => { const v = variation(k); return (
          <button key={k} className="st-mini" onClick={() => hear(v)} title={contour(vary(theme, v).notes).map((c) => ARROW[c]).join('')}><Play size={12} /> {variationName(v)}</button>
        ); })}
      </div>
      <h4><Clapperboard size={14} /> Scenes (from the markers)</h4>
      <table className="st-fit st-scenes">
        <thead><tr><th>Scene</th><th>Bars</th><th>Variation</th><th>Mood</th></tr></thead>
        <tbody>
          {scenes.map((s, i) => (
            <tr key={i}>
              <td>{s.name || `Scene ${i + 1}`}</td>
              <td>{Math.floor(s.start / project.timeSig.num) + 1}–{Math.ceil(s.end / project.timeSig.num)}</td>
              <td><select aria-label={`Variation for ${s.name || `scene ${i + 1}`}`} value={s.variation.kind} onChange={(e) => setPlan({ ...plan, [i]: { ...s.variation, kind: e.target.value as VariationKind, ...(e.target.value === 'raga' ? { raga: otherRaga } : {}) } })}>
                {KINDS.map((k) => <option key={k} value={k}>{variationName({ kind: k, raga: otherRaga })}</option>)}
              </select></td>
              <td><select aria-label={`Mood for ${s.name || `scene ${i + 1}`}`} value={s.variation.mood ?? ''} onChange={(e) => { const v: Variation = { ...s.variation }; if (e.target.value) v.mood = e.target.value as ThemeMood; else delete v.mood; setPlan({ ...plan, [i]: v }); }}>
                <option value="">As it is</option>
                {THEME_MOODS.map((m) => <option key={m} value={m}>{MOOD_SCORING[m].label}</option>)}
              </select></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="st-row-btns">
        <button className="btn primary small" onClick={write}><Clapperboard size={15} /> Write the theme on the scenes</button>
      </div>
    </div>
  );
}
