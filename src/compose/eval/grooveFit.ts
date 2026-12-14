// grooveFit (FEATURES.md F6.5): how well a part's hits (or note onsets) sit in the groove and the tala. Onsets on the
// groove template's grid (straight or swung, with its micro-timing), the tala's anga starts and samas covered, and
// louder hits on the strong counts than off them.
import { TALAS } from '../../generate/rhythm';
import { beatInfo, type MusicalContext } from '../context';
import { grooveFor, type GrooveTemplate } from '../groove';
import type { TrackPart } from '../part';
import { blend, EPS, pct, type Score } from './util';

/** Distance (beats) from a time to the nearest place the template puts an onset, straight or swung. */
export function gridDistance(g: GrooveTemplate, t: number): number {
  const beat = Math.floor(t + EPS);
  const x = t - beat;
  let best = Infinity;
  for (let k = 0; k <= g.steps; k++) {
    const straight = k / g.steps;
    const swung = straight + (k % 2 === 1 ? (g.swing * 0.5) / g.steps : 0) + (g.microtiming[k % g.steps] ?? 0);
    best = Math.min(best, Math.abs(x - straight), Math.abs(x - swung));
  }
  return best;
}

export function grooveFit(part: Pick<TrackPart, 'notes' | 'hits'>, ctx: MusicalContext, template?: GrooveTemplate): Score {
  const ev = part.hits.length ? part.hits.map((h) => ({ t: h.t, v: h.v })) : part.notes.map((n) => ({ t: n.t, v: n.v }));
  if (!ev.length) return { score: 0, reasons: ['Nothing to judge.'] };
  ev.sort((a, b) => a.t - b.t);
  const g = template ?? grooveFor(ctx);
  const reasons: string[] = [];
  const talaName = TALAS[ctx.tala.id]?.name ?? ctx.tala.id;

  // on the grid (a little humanising is allowed)
  const tol = 0.035 + g.jitter;
  const on = ev.filter((e) => gridDistance(g, e.t) <= tol).length / ev.length;
  reasons.push(on >= 0.95 ? `Sits on the ${g.label.toLowerCase()} grid.` : `${pct(1 - on)} of the onsets are off the ${g.label.toLowerCase()} grid.`);

  // anga starts and samas, in the bars where the part plays
  const near = (t: number) => {
    let lo = 0, hi = ev.length - 1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (Math.abs(ev[m].t - t) <= 0.06) return true;
      if (ev[m].t < t) lo = m + 1; else hi = m - 1;
    }
    return false;
  };
  const cyc = ctx.tala.beats;
  const playing = new Set(ev.map((e) => Math.floor((e.t + EPS) / cyc)));
  let marks = 0, hit = 0, samas = 0, samaHit = 0;
  const first = ev[0].t, last = ev[ev.length - 1].t;
  for (let b = Math.ceil(first - 0.06); b <= last + 0.06 && b < ctx.length; b++) {
    const bi = beatInfo(ctx, b);
    if (bi.strength < 0.55) continue;
    // count only cycles where the part plays at all (a part resting for a section is not "missing" its angas)
    if (!playing.has(Math.floor(b / cyc))) continue;
    marks++;
    const h = near(b);
    if (h) hit++;
    if (bi.isSama) { samas++; if (h) samaHit++; }
  }
  const anga = marks ? hit / marks : null;
  const sama = samas ? samaHit / samas : null;
  if (sama !== null) reasons.push(sama >= 0.9 ? `Lands on the sama of ${talaName} every cycle.` : `Lands on the sama in ${samaHit} of ${samas} cycles.`);
  if (anga !== null && anga >= 0.8) reasons.push(`Marks the beats of ${talaName} (sama, claps and anga starts).`);

  // accents: louder on the strong counts
  let sv = 0, sn = 0, wv = 0, wn = 0;
  for (const e of ev) {
    if (beatInfo(ctx, Math.round(e.t * 48) / 48).strength >= 0.55) { sv += e.v; sn++; } else { wv += e.v; wn++; }
  }
  const accent = sn && wn ? Math.max(0, Math.min(1, 0.5 + 2.5 * (sv / sn - wv / wn))) : null;
  if (accent !== null && accent >= 0.6) reasons.push('Accents the strong counts.');
  else if (accent !== null && accent < 0.45) reasons.push('Plays the off-beats as loud as the strong counts.');

  return { score: blend([[on, 0.4], [anga, 0.3], [sama, 0.15], [accent, 0.15]]), reasons };
}
