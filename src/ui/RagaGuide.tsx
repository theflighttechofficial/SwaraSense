// "New to ragas?" guide: find a raga by feeling, see plain colour meters, hear each raga in a short
// song, and hear the same tune played in several ragas one after another.
import { useState } from 'react';
import { Play, Square, Music2, Plus, X, Ear } from 'lucide-react';
import { useStore } from '../state/store';
import { RAGAS, getRaga, type Raga } from '../theory/ragas';
import { WIZARD_MOODS } from '../theory/feel';
import { ragaFeel } from '../theory/feel';
import { ragaMeters, ragasForFeeling, styleForRaga, tasteTestSong, TASTE_BEATS } from '../theory/guide';
import { generateSong, paramsForStyle } from '../generate/arrange';
import { STYLES } from '../generate/styles';
import { player } from '../engine/player';
import { playScale } from './actions';
import { usePlayhead } from './charts';

export function MeterBars({ raga, compact = false }: { raga: Raga; compact?: boolean }) {
  return (
    <div className={`meters${compact ? ' compact' : ''}`}>
      {ragaMeters(raga).map((m) => (
        <div key={m.id} className="meter" title={m.say}>
          <span className="m-end">{m.left}</span>
          <span className="m-bar" role="meter" aria-label={`${m.label}: ${m.say}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(m.value * 100)}><i style={{ left: `${m.value * 100}%` }} /></span>
          <span className="m-end">{m.right}</span>
          {!compact && <span className="m-say muted small">{m.say}</span>}
        </div>
      ))}
    </div>
  );
}

/** Play a raga as a short catchy hook in a style that suits its mood. */
export function playRagaHook(r: Raga) {
  const s = useStore.getState();
  const style = styleForRaga(r);
  const p = { ...paramsForStyle(style, { ragaId: r.id, tonicPc: s.tonicPc, tonicOctave: s.tonicOctave, seed: 2026 }), plan: [{ kind: 'pallavi' as const, name: 'Hook', lines: 2, intensity: 0.8 }], catchy: true, title: `${r.name} as a ${STYLES[style].name} hook` };
  const song = generateSong(p);
  player.load(song);
  void player.play(0);
}

function leadInstrument(): string {
  const lead = useStore.getState().gen.instruments.lead;
  return lead === 'synthLead' ? 'flute' : lead;
}

export function RagaGuide() {
  const open = useStore((s) => s.openRaga);
  const tonicPc = useStore((s) => s.tonicPc);
  const tonicOctave = useStore((s) => s.tonicOctave);
  const [mood, setMood] = useState<string | null>(null);
  const [compare, setCompare] = useState<string[]>(['shankarabharanam', 'natabhairavi', 'mayamalavagowla', 'kalyani']);
  const [adding, setAdding] = useState('');
  const pos = usePlayhead();
  const loaded = player.loaded;
  const tasting = !!loaded && loaded.title.startsWith('Same tune in') && player.playing;
  const nowRaga = tasting ? loaded!.sections.find((s) => pos >= s.start && pos < s.end)?.name : null;
  const picks = mood ? ragasForFeeling(mood) : [];

  const taste = (ids: string[]) => {
    if (!ids.length) return;
    const song = tasteTestSong(ids, 12 * (tonicOctave + 1) + tonicPc, leadInstrument());
    player.load(song);
    void player.play(0);
  };

  return (
    <details className="adv raga-guide" open>
      <summary><Ear size={16} /> New to ragas? Start here</summary>
      <div className="body stack">
        <p>
          A <b>raga</b> is a set of notes plus the way you move between them. Each raga gives a tune a mood, like
          a colour filter on a photo. You do not need theory to use one: pick a feeling, listen, keep the one you like.
        </p>

        <div className="section-title"><h3>1. Pick a feeling</h3></div>
        <div className="feel-tiles" role="group" aria-label="Feeling">
          {WIZARD_MOODS.map((m) => (
            <button key={m.id} className="feel-tile" aria-pressed={mood === m.id} onClick={() => setMood(mood === m.id ? null : m.id)}>
              <b>{m.name}</b><span>{m.hint}</span>
            </button>
          ))}
        </div>

        {mood && (
          <>
            <div className="section-title">
              <h3>2. Listen</h3>
              <span className="muted small">“Hear a tune” plays a short hook in a style that suits the raga. “Scale” plays its notes up and down.</span>
            </div>
            <div className="guide-cards">
              {picks.map((r) => (
                <div key={r.id} className="guide-card">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <b>{r.name}</b>
                    <span className="feel">{ragaFeel(r).tagline}</span>
                  </div>
                  <MeterBars raga={r} compact />
                  <div className="row">
                    <button className="btn small primary" onClick={() => playRagaHook(r)}><Music2 size={14} /> Hear a tune</button>
                    <button className="btn small" onClick={() => playScale(r.id, 'both')}><Play size={14} /> Scale</button>
                    <button className="btn small ghost" onClick={() => open(r.id)}>Details</button>
                  </div>
                </div>
              ))}
            </div>
            <button className="btn" onClick={() => taste(picks.slice(0, 4).map((r) => r.id))}><Ear size={16} /> Hear the first four one after another, same tune</button>
          </>
        )}

        <div className="section-title">
          <h3>{mood ? '3.' : '2.'} Same tune, different raga</h3>
          <span className="muted small">The same {TASTE_BEATS}-beat tune, played in each raga in turn. Only the notes change, so you hear exactly what the raga does.</span>
        </div>
        <div className="row">
          {compare.map((id, i) => (
            <span key={id} className={`chip ${nowRaga === getRaga(id).name ? 'gold' : ''}`}>
              {i + 1}. {getRaga(id).name}
              <button className="chip-x" aria-label={`Remove ${getRaga(id).name}`} onClick={() => setCompare(compare.filter((x) => x !== id))}><X size={12} /></button>
            </span>
          ))}
          {compare.length < 6 && (
            <span className="row" style={{ gap: 4 }}>
              <select aria-label="Add a raga to compare" value={adding} onChange={(e) => setAdding(e.target.value)}>
                <option value="">Add a raga…</option>
                {RAGAS.filter((r) => r.common && !compare.includes(r.id)).map((r) => <option key={r.id} value={r.id}>{r.name} — {ragaFeel(r).tagline}</option>)}
              </select>
              <button className="btn small" disabled={!adding} onClick={() => { setCompare([...compare, adding]); setAdding(''); }}><Plus size={14} /> Add</button>
            </span>
          )}
        </div>
        <div className="row">
          {tasting
            ? <button className="btn" onClick={() => player.stop()}><Square size={16} /> Stop</button>
            : <button className="btn primary" disabled={!compare.length} onClick={() => taste(compare)}><Play size={16} /> Play the same tune in {compare.length} raga{compare.length === 1 ? '' : 's'}</button>}
          {nowRaga && <span className="feel">Now: {nowRaga} — {ragaFeel(getRaga(compare.find((id) => getRaga(id).name === nowRaga) ?? compare[0])).tagline}</span>}
        </div>
        <p className="muted small">
          The colour meters are rules of thumb worked out from which notes a raga uses: raised notes sound brighter,
          lowered ones darker. How a raga is sung (its slides, favourite phrases and speed) also changes its mood, so trust your ears.
        </p>
      </div>
    </details>
  );
}
