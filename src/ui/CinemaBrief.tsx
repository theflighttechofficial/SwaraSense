// In-app brief on the 2026 South Indian film sound, with one-click starting recipes.
import { Clapperboard } from 'lucide-react';
import { CINEMA_2026_INTRO, CINEMA_2026_POINTS, CINEMA_2026_RECIPES } from '../generate/cinema2026';
import { STYLES, type StyleId } from '../generate/styles';
import { getRaga } from '../theory/ragas';
import { ragaFeel } from '../theory/feel';

export function CinemaBrief({ onRecipe, open = false }: { onRecipe: (style: StyleId, ragaId: string) => void; open?: boolean }) {
  return (
    <details className="adv cinema-brief" open={open}>
      <summary><Clapperboard size={16} /> What makes a 2026 film song?</summary>
      <div className="body stack">
        <p>{CINEMA_2026_INTRO}</p>
        <div className="brief-points">
          {CINEMA_2026_POINTS.map((p) => (
            <div key={p.title} className="brief-point">
              <b>{p.title}</b>
              <span>{p.text}</span>
              <span className="muted small"><b>In SwaraSense:</b> {p.how}</span>
            </div>
          ))}
        </div>
        <div className="section-title"><h3>Start from a recipe</h3><span className="muted small">sets the sound and raga, then press Generate</span></div>
        <div className="brief-recipes">
          {CINEMA_2026_RECIPES.map((r) => (
            <div key={r.style} className="brief-point">
              <b>{STYLES[r.style].name}</b>
              <span className="muted small">{r.tip}</span>
              <div className="row">
                {r.ragas.map((id) => (
                  <button key={id} className="chip plain" title={ragaFeel(getRaga(id)).tagline} onClick={() => onRecipe(r.style, id)}>{getRaga(id).name}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="muted small">These are general traits heard across recent Tamil, Telugu and Malayalam film songs, written from listening up to mid-2026. Tastes move fast, so treat them as a starting point, not rules.</p>
      </div>
    </details>
  );
}
