// Phase 13: Assistant 2 (FEATURES.md F13.4). Sentences in English and transliterated Tamil, Telugu and Malayalam parse
// into the expected actions (PROMPTS.md Phase 13 asks for 50), and every action is a pure project transform.
import { describe, expect, it } from 'vitest';
import { contextFromProject, validateContext } from '../src/compose/context';
import { singPhrases } from '../src/compose/lyricfit';
import { PROFILE_BY_ID } from '../src/compose/styles';
import { getRaga } from '../src/theory/ragas';
import { applyAction, applyActions, describeAction, diffProjects, laneIn, MOODS, tunesOf, type Action } from '../src/studio/actions';
import { chordsOf, leadTrackOf, melodyOf } from '../src/studio/chordtrack';
import { parseCommand, tracksFor } from '../src/studio/command';
import { autoValue, compileEvents } from '../src/studio/compile';
import { projectFromProfile } from '../src/studio/fromProfile';
import { migrateProject, projectForFile, type Project } from '../src/studio/model';
import { playerOf } from '../src/studio/players';
import { sectionsOf } from '../src/studio/sections';
import { tempoOf } from '../src/studio/tempo';
import { check } from './util/check';

// Drum intro 0-16, Pallavi 16-48, Build 48-64, Drop 64-96, Charanam 96-128, Build 2 128-144, Drop 2 144-176, Pallavi 176-208, Outro 208-216
const p = projectFromProfile(PROFILE_BY_ID.massHookAnthem, { raga: 'mohanam', seed: 5 });
const secs = sectionsOf(p);
const nameOf = (id: string) => p.tracks.find((t) => t.id === id)!.name.split('·')[0].trim();
/** An action as one short line: its kind, then what matters about it. */
function brief(a: Action): string {
  const sp = 'spans' in a && a.spans ? ` @${a.spans.map((s) => secs.findIndex((x) => x.start === s.from)).join('+')}` : '';
  const tr = 'tracks' in a ? ` ${a.tracks.map(nameOf).join('+')}` : 'track' in a ? ` ${nameOf(a.track)}` : '';
  switch (a.do) {
    case 'tempo': return `tempo ${a.bpm ? `=${a.bpm}` : `x${a.factor}`}${sp}`;
    case 'key': return `key ${a.semis}`;
    case 'raga': return `raga ${a.raga}`;
    case 'mood': return `mood ${a.mood}${sp}`;
    case 'rewrite': return `rewrite${tr} ${a.fresh ? 'fresh' : a.complexity! > 0 ? 'busier' : 'simpler'}${sp}`;
    case 'add': return `add ${a.composer} ${a.preset}${a.answers ? ' answers' : ''}${sp}`;
    case 'harmony': return `harmony${tr} ${a.steps}${sp}`;
    case 'sound': return `sound${tr} ${a.preset}`;
    case 'level': return `level${tr} ${a.db}${sp}`;
    case 'pan': return `pan${tr} ${a.pan}`;
    case 'send': return `send${tr} ${a.to} ${a.by}`;
    case 'mute': case 'solo': return `${a.do}${tr} ${a.on}`;
    case 'silence': case 'remove': return `${a.do}${tr}${sp}`;
    case 'octave': return `octave${tr} ${a.octaves}${sp}`;
    case 'gamaka': return `gamaka${tr} ${a.more ? 'more' : 'none'}${sp}`;
    case 'timing': return `timing${tr} ${a.how}${sp}`;
    case 'chords': return `chords ${a.mode}${sp}`;
    case 'section': return `section ${a.op} ${a.index}${a.before !== undefined ? ` before ${a.before}` : ''}${a.kind ? ` ${a.kind}` : ''}${a.op === 'shorten' ? ` ${a.beats}` : ''}`;
    case 'loop': return `loop ${a.span.from}-${a.span.to}`;
    case 'drone': return `drone ${a.on}`;
    default: return a.do;
  }
}
const DR = 'Drums+Indian percussion+Transitions';

const SENTENCES: [string, string | string[]][] = [
  // English
  ['make the charanam sadder', 'mood sad @4'],
  ['add a flute answer after every hook line', 'add counter ind.bansuri answers @1+3+6+7'],
  ['double the tempo in the drop', 'tempo x2 @3+6'],
  ['make it faster', 'tempo x1.1'],
  ['a little slower in the intro', 'tempo x0.95 @0'],
  ['set the tempo to 120 bpm', 'tempo =120'],
  ['play the outro 15% slower', 'tempo x0.85 @8'],
  ['mute the drums', `mute ${DR} true`],
  ['bring back the drums', `mute ${DR} false`],
  ['take out the drums in the intro', `silence ${DR} @0`],
  ['solo the bass', 'solo Bass true'],
  ['make the drums louder', `level ${DR} 3`],
  ['turn down the bass 2 dB', 'level Bass -2'],
  ['turn the strings up a little in the last pallavi', 'level Strings 1.5 @7'],
  ['more reverb on the lead', 'send Melody reverb 0.2'],
  ['less echo on the melody', 'send Melody echo -0.2'],
  ['pan the guitar left', 'pan Guitar -0.6'],
  ['change the lead to violin', 'sound Melody ind.violin'],
  ['use veena instead of the melody', 'sound Melody ind.veena'],
  ['add strings in the pallavi', 'add strings str.section @1+7'],
  ['add tabla', 'add perc kit.hindustani'],
  ['remove the bass', 'remove Bass'],
  ['make the drums busier in the second drop', `rewrite ${DR} busier @6`],
  ['simpler bass', 'rewrite Bass simpler'],
  ['new melody for the charanam', 'rewrite Melody fresh @4'],
  ['rewrite the guitar', 'rewrite Guitar fresh'],
  ['repeat the pallavi after the interlude', 'section repeat 1 before 3'],
  ['play the charanam again at the end', 'section repeat 4'],
  ['delete the outro', 'section delete 8'],
  ['move the drop before the intro', 'section move 3 before 0'],
  ['shorten the first pallavi to 4 bars', 'section shorten 1 16'],
  ['add a drop before the last pallavi', 'section insert 7 drop'],
  ['loop the charanam', 'loop 96-128'],
  ['change the raga to kalyani', 'raga kalyani'],
  ['raise the key by 2 semitones', 'key 2'],
  ['change key to D', 'key 1'],
  ['more gamakas in the melody', 'gamaka Melody more'],
  ['melody an octave higher in the last pallavi', 'octave Melody 1 @7'],
  ['jazzier chords in the charanam', 'chords film @4'],
  ['tighten the drums', `timing ${DR} quantize`],
  ['add a harmony to the lead in the pallavi', 'harmony Melody 2 @1+7'],
  ['turn on the drone', 'drone true'],
  // several things at once
  ['make the whole song happier and a bit faster', ['mood happy', 'tempo x1.05']],
  ['drums quieter and bass louder', [`level ${DR} -3`, 'level Bass 3']],
  ['make the verse calmer, then add bells in the outro', ['mood calm @4', 'add counter mallet.glock @8']],
  ['add flute and violin in the charanam', ['add counter ind.bansuri @4', 'add counter ind.violin @4']],
  // Tamil (transliterated)
  ['charanathai sogama maathu', 'mood sad @4'],
  ['pallavi la flute serthu', 'add counter ind.bansuri @1+7'],
  ['drums konjam kammi pannu', `level ${DR} -1.5`],
  ['paattu vegama', 'tempo x1.1'],
  ['drums vendam', `remove ${DR}`],
  ['kadaisi pallavi romba santhoshama', 'mood happy @7'],
  // Telugu
  ['charanam lo violin pettu', 'add counter ind.violin @4'],
  ['paata santoshamga cheyi', 'mood happy'],
  ['bass penchu', 'level Bass 3'],
  ['pallavi malli', 'section repeat 1'],
  ['drums tagginchu', `level ${DR} -3`],
  // Malayalam
  ['charanathil veena cherkku', 'add counter ind.veena @4'],
  ['paattu pathukke aakku', 'tempo x0.9'],
  ['drums kurakkuka', `level ${DR} -3`],
  ['interlude il chenda cherkkuka', 'add perc kit.kerala @2+5'],
  ['ragam kalyani maattuka', 'raga kalyani'],
];

describe('sentences to actions', () => {
  it(`${SENTENCES.length} sentences parse into the expected actions`, () => {
    expect(SENTENCES.length).toBeGreaterThanOrEqual(50);
    for (const [text, want] of SENTENCES) {
      const r = parseCommand(text, p);
      expect(r.actions.map(brief), text).toEqual([want].flat());
      expect(r.notes, text).toEqual([]);
      for (const a of r.actions) expect(describeAction(p, a).length, text).toBeGreaterThan(5);
    }
  });
  it('sends a request for a new song to the song maker', () => {
    for (const s of ['make me a fast kuthu song in hindolam with nadaswaram', 'create a slow romantic melody in kalyani', 'compose a bhajan', 'write a sad song for a breakup scene']) expect(parseCommand(s, p).create, s).toBe(s);
    for (const s of ['make a little faster', 'make the song sadder', 'write a new melody for the charanam']) expect(parseCommand(s, p).create, s).toBeUndefined();
  });
  it('says plainly what it could not do, and changes nothing', () => {
    expect(parseCommand('delete the rap', p).notes[0]).toMatch(/no rap section/);
    expect(parseCommand('make the flute louder', p).notes[0]).toMatch(/no flute track/);
    expect(parseCommand('change the raga to mohanam', p).notes[0]).toMatch(/already/);
    expect(parseCommand('turn off the drone', p).notes[0]).toMatch(/no tanpura drone/);
    expect(parseCommand('qwerty zxcv', p).notes[0]).toMatch(/did not understand/);
    expect(parseCommand('', p)).toEqual({ clauses: [], actions: [], notes: [] });
    const r = parseCommand('mute the kazoo and make the bass louder', p);
    expect(r.actions.map(brief)).toEqual(['level Bass 3']);
  });
  it('reads later clauses against the song as the earlier ones leave it', () => {
    const r = parseCommand('delete the intro and loop the pallavi', p);
    const q = applyActions(p, r.actions);
    expect(q.loop).toMatchObject({ on: true, start: 0, end: 32 });
  });
  it('finds tracks by their sound and by their job', () => {
    expect(tracksFor(p, '@lead')).toEqual([leadTrackOf(p)!.id]);
    expect(tracksFor(p, 'nadaswaram').map(nameOf)).toEqual(['Counter-melody']);
    expect(tracksFor(p, 'flute')).toEqual([]);
  });
});

const events = (q: Project, from = 0, to = Infinity) => compileEvents(q).filter((e) => e.t >= from - 1e-6 && e.t < to - 1e-6);
const inRaga = (q: Project) => { const raga = getRaga(q.ragaId).notes; return q.tracks.filter((t) => t.kind === 'instrument').every((t) => t.regions.every((r) => (r.notes ?? []).every((n) => raga.includes((((n.p - q.tonicMidi) % 12) + 12) % 12)))); };
const run = (text: string, q = p) => applyActions(q, parseCommand(text, q).actions);

describe('actions', () => {
  it('every sentence above gives a valid project, the same one every time, and leaves the old one alone', () => {
    const before = JSON.stringify(p);
    for (const [text] of SENTENCES) {
      const q = run(text), again = run(text);
      expect(JSON.stringify(p), text).toBe(before);
      const ev = (x: Project) => compileEvents(x).map((e) => [e.t, e.kind, e.kind === 'note' ? [e.n.p, e.n.v, e.d] : e.kind === 'hit' ? [e.h.s, e.h.v] : 0]);
      expect(JSON.stringify(ev(q)), text).toBe(JSON.stringify(ev(again)));
      expect(validateContext(contextFromProject(q)), text).toEqual([]);
      expect(projectForFile(q).schema, text).toBe(2);
      expect(JSON.stringify(ev(migrateProject(JSON.parse(JSON.stringify(projectForFile(q)))))), text).toBe(JSON.stringify(ev(q)));
      expect(inRaga(q), text).toBe(true);
      if (!/bring back|less echo/.test(text)) expect(diffProjects(p, q).length, text).toBeGreaterThan(0); // (nothing was muted, and there was no echo)
    }
    expect(diffProjects(p, p)).toEqual([]);
  });
  it('a flute answers every line of the hook', () => {
    const q = run('add a flute answer after every hook line');
    const flute = q.tracks[q.tracks.length - 1];
    expect(flute.name).toBe('Flute answers');
    const hook = q.tracks.find((t) => playerOf(q, t)?.composer === 'hook')!;
    const line = hook.regions.flatMap((r) => (r.notes ?? []).map((n) => ({ t: r.start + n.t, d: n.d, p: n.p - q.tonicMidi, v: n.v })));
    const ans = flute.regions.flatMap((r) => (r.notes ?? []).map((n) => r.start + n.t));
    const phrases = singPhrases(contextFromProject(q), line);
    let answered = 0;
    phrases.forEach((ph, i) => { const next = phrases[i + 1]?.from ?? q.lengthBeats; const last = ph.notes[ph.notes.length - 1]; if (ans.some((t) => t >= last.t - 1e-6 && t < next + 1e-6)) answered++; });
    expect(phrases.length).toBeGreaterThan(4);
    expect(answered / phrases.length).toBeGreaterThanOrEqual(0.9);
    // one player at a time: never two answer notes together
    expect(new Set(ans.map((t) => t.toFixed(4))).size).toBe(ans.length);
  });
  it('a mood changes its section only, and keeps the tune\'s pitches', () => {
    for (const mood of MOODS) {
      const s = secs[4];
      const q = applyAction(p, { do: 'mood', mood, spans: [{ from: s.start, to: s.end, name: s.name }] });
      const pitches = (x: Project) => melodyOf(x).map((n) => [n.t, n.p]);
      expect(pitches(q), mood).toEqual(pitches(p));
      const other = (x: Project) => events(x).filter((e) => e.t < s.start - 1e-6 || e.t >= s.end - 1e-6).map((e) => [e.t, e.kind === 'note' ? [e.n.p, e.n.v] : e.kind === 'hit' ? [e.h.s, e.h.v] : 0]);
      expect(other(q), mood).toEqual(other(p));
      expect(tempoOf(q).bpmAt(s.start + 1), mood).not.toBe(tempoOf(p).bpmAt(s.start + 1));
      expect(tempoOf(q).bpmAt(s.end + 1), mood).toBeCloseTo(tempoOf(p).bpmAt(s.end + 1), 2);
    }
    const loud = (x: Project) => { const es = events(x, 96, 128).filter((e) => e.kind === 'hit'); return es.reduce((a, e) => a + (e.kind === 'hit' ? e.h.v : 0), 0); };
    expect(loud(run('make the charanam sadder'))).toBeLessThan(loud(p) * 0.8);
    expect(loud(run('make the charanam more heroic'))).toBeGreaterThan(loud(p));
  });
  it('a raga change keeps the shape of the tune and rewrites the chords', () => {
    const q = run('change the raga to kalyani');
    expect(q.ragaId).toBe('kalyani');
    const a = melodyOf(p), b = melodyOf(q);
    expect(b.length).toBe(a.length);
    for (let i = 1; i < a.length; i++) check(Math.sign(b[i].p - b[i - 1].p) === Math.sign(a[i].p - a[i - 1].p), () => `the tune turns the other way at note ${i}`);
    expect(chordsOf(q).every((c) => c.ragaSafe)).toBe(true);
    const back = run('change the raga to hindolam', q);
    expect(inRaga(back)).toBe(true);
  });
  it('levels in a section go through automation and come back', () => {
    const q = run('turn the strings down 6 dB in the charanam');
    const t = q.tracks.find((x) => nameOf(x.id) === 'Strings')!, v0 = t.mix.volume;
    expect(autoValue(t.automation.volume, 110, v0)).toBeCloseTo(v0 / 2, 1);
    expect(autoValue(t.automation.volume, 90, v0)).toBeCloseTo(v0, 6);
    expect(autoValue(t.automation.volume, 140, v0)).toBeCloseTo(v0, 6);
    expect(laneIn([], 0.8, [{ from: 0, to: 4 }], (v) => v / 2)[0]).toEqual({ t: 0, v: 0.4 });
  });
  it('a new section gets a part from every player, and only it changes', () => {
    const q = run('add a drop before the last pallavi');
    expect(sectionsOf(q)[7]).toMatchObject({ kind: 'drop', start: 176, end: 208 });
    expect(events(q, 176, 208).length).toBeGreaterThan(40);
    expect(events(q, 0, 176).length).toBe(events(p, 0, 176).length);
  });
  it('tempo words change the right stretch', () => {
    const q = run('double the tempo in the drop'), T = tempoOf(q), O = tempoOf(p);
    expect(T.bpmAt(70)).toBeCloseTo(Math.min(300, 2 * O.bpmAt(70)), 1);
    expect(T.bpmAt(20)).toBeCloseTo(O.bpmAt(20), 6);
    expect(T.bpmAt(100)).toBeCloseTo(O.bpmAt(100), 6);
    expect(tempoOf(run('set the tempo to 100 bpm in the charanam')).bpmAt(100)).toBeCloseTo(100, 1);
  });
  it('fits a tune to its raga, its resting notes and a breath', () => {
    const lead = leadTrackOf(p)!;
    const off = applyAction(p, { do: 'octave', tracks: [lead.id], octaves: 0 });
    const bent: Project = { ...off, tracks: off.tracks.map((t) => (t.id !== lead.id ? t : { ...t, regions: t.regions.map((r) => ({ ...r, notes: r.notes!.map((n, i) => (i % 5 ? n : { ...n, p: n.p + 1 })) })) })) };
    expect(inRaga(bent)).toBe(false);
    expect(inRaga(applyAction(bent, { do: 'fit', track: lead.id, how: 'raga' }))).toBe(true);
    expect(tunesOf(p).map((t) => nameOf(t.id))).toEqual(['Melody', 'Hook', 'Counter-melody']);
  });
});
