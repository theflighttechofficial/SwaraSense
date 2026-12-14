// ragaFit (FEATURES.md F6.5): how well a line keeps to its raga. Note use (share of notes in the raga), order (moves
// that follow the arohanam going up and the avarohanam coming down, so vakra turns count), the raga's characteristic
// phrases (prayogams) and its resting notes (nyasa) at phrase ends. A raga without stored phrases or resting notes is
// scored on note use and order only, and the reasons say so.
import { parseNotation } from '../../generate/notation';
import type { NoteEv } from '../../generate/types';
import type { Raga } from '../../theory/ragas';
import { pc } from '../chords/model';
import { grammarFor } from '../composers/common';
import type { MusicalContext } from '../context';
import { blend, pct, phrasesOf, ragaOf, swaraName, topLine, type Score } from './util';

const sign = (x: number) => (x > 0 ? '+' : '-');

/** A 3-note figure: pitch classes and the direction of each move (so "Ma Dha Ni" up differs from it coming down). */
function figures(line: readonly number[]): string[] {
  const out: string[] = [];
  const ps = line.filter((p, i) => i === 0 || p !== line[i - 1]);
  for (let i = 0; i + 3 <= ps.length; i++) out.push(`${pc(ps[i])}${sign(ps[i + 1] - ps[i])}${pc(ps[i + 1])}${sign(ps[i + 2] - ps[i + 1])}${pc(ps[i + 2])}`);
  return out;
}

const phraseCache = new Map<string, Map<string, number[]>>();

/** The raga's stored phrases as 3-note figures, each with the pitches it came from (for the reasons). */
function phraseFigures(raga: Raga): Map<string, number[]> {
  let m = phraseCache.get(raga.id);
  if (m) return m;
  m = new Map();
  const g = grammarFor(raga.id);
  for (const ph of raga.phrases) {
    const ps = parseNotation(ph, g).notes.map((n) => n.p).filter((p, i, a) => i === 0 || p !== a[i - 1]);
    figures(ps).forEach((f, i) => { if (!m!.has(f)) m!.set(f, ps.slice(i, i + 3)); });
  }
  phraseCache.set(raga.id, m);
  return m;
}

/**
 * How well notes keep to the context's raga. A line (melody, hook, counter-melody) is judged on note use, order,
 * phrases and resting notes; a chord or bass part (`line: false`) on note use only.
 */
export function ragaFit(notes: readonly NoteEv[], ctx: Pick<MusicalContext, 'raga'>, o: { line?: boolean } = {}): Score {
  const raga = ragaOf(ctx);
  if (!notes.length) return { score: 0, reasons: ['No notes to judge.'] };
  const reasons: string[] = [];
  const outside = notes.filter((n) => !raga.notes.includes(pc(n.p)));
  const member = 1 - outside.length / notes.length;
  if (!outside.length) reasons.push(`Every note is in ${raga.name}.`);
  else {
    const names = [...new Set(outside.map((n) => pc(n.p)))].sort((a, b) => a - b).map((x) => swaraName(raga, x));
    reasons.push(`${outside.length} of ${notes.length} notes are outside ${raga.name} (${names.join(', ')}).`);
  }

  if (o.line === false) return { score: member, reasons };

  // order: each move must walk the arohanam up or the avarohanam down (leaps may skip notes on the way)
  const g = grammarFor(raga.id);
  const line = topLine(notes);
  let moves = 0, legal = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1].p, b = line[i].p;
    if (a === b || !g.isNote(a) || !g.isNote(b)) continue;
    moves++;
    if (Math.abs(b - a) > 12 || g.isLegal(a, b)) legal++;
  }
  const order = moves ? legal / moves : null;
  const shaped = raga.vakra || raga.aro.map(pc).sort().join() !== raga.avaro.map(pc).sort().join();
  if (order !== null && shaped) {
    reasons.push(order >= 0.9
      ? `Follows ${raga.name}'s way up and down (arohanam and avarohanam${raga.vakra ? ', with its zig-zag turns' : ''}).`
      : `${pct(1 - order)} of the moves break ${raga.name}'s way up or down.`);
  }

  // characteristic phrases
  const figs = phraseFigures(raga);
  let phrase: number | null = null;
  if (figs.size) {
    const found = [...new Set(figures(line.map((n) => n.p)).filter((f) => figs.has(f)))];
    phrase = Math.min(1, found.length / 4);
    if (found.length) {
      const ex = figs.get(found[0])!.map((x) => swaraName(raga, x)).join(' ');
      reasons.push(found.length >= 2 ? `Uses ${raga.name}'s characteristic phrases, such as ${ex}.` : `Touches one of ${raga.name}'s characteristic phrases (${ex}).`);
    } else reasons.push(`Does not use ${raga.name}'s characteristic phrases.`);
  }

  // resting notes at phrase ends
  let nyasa: number | null = null;
  if (raga.nyasaKnown) {
    const ends = phrasesOf(line).map((ph) => pc(ph[ph.length - 1].p));
    const good = ends.filter((x) => raga.nyasa.includes(x));
    nyasa = ends.length ? good.length / ends.length : null;
    if (nyasa !== null) {
      if (good.length) {
        const counts = new Map<number, number>();
        for (const x of good) counts.set(x, (counts.get(x) ?? 0) + 1);
        // the most used resting note other than Sa makes the clearer reason
        const best = [...counts.entries()].sort((a, b) => (a[0] === 0 ? 1 : 0) - (b[0] === 0 ? 1 : 0) || b[1] - a[1] || a[0] - b[0])[0][0];
        reasons.push(nyasa >= 0.6 ? `Ends phrases on ${swaraName(raga, best)}, which ${raga.name} likes to rest on.` : `Only ${pct(nyasa)} of phrases end on ${raga.name}'s resting notes.`);
      } else reasons.push(`No phrase ends on ${raga.name}'s resting notes (${raga.nyasa.map((x) => swaraName(raga, x)).join(', ')}).`);
    }
  }
  if (!figs.size || !raga.nyasaKnown) {
    const missing = [!figs.size ? 'phrases' : '', !raga.nyasaKnown ? 'resting notes' : ''].filter(Boolean).join(' or ');
    reasons.push(`No stored ${missing} for ${raga.name}, so ${!figs.size && !raga.nyasaKnown ? 'only note use and order are' : 'those are not'} scored.`);
  }
  return { score: blend([[member, 0.45], [order, 0.25], [phrase, 0.15], [nyasa, 0.15]]), reasons };
}
