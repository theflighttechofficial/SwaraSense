// Phase 16 (FEATURES.md F16.1): the guide vocal track: a tune copied to where a voice is comfortable, kept in step with
// the tune, and asked for in the Assistant. What the voice sings is in guide16.test.ts, how it sounds in selftestVoice.ts.
import { describe, expect, it } from 'vitest';
import { PROFILES, PROFILE_BY_ID } from '../src/compose/styles';
import { applyActions, describeAction, diffProjects, tunesOf, type Action } from '../src/studio/actions';
import { leadTrackOf, melodyOf } from '../src/studio/chordtrack';
import { parseCommand } from '../src/studio/command';
import { compileEvents } from '../src/studio/compile';
import { critique } from '../src/studio/critic';
import { projectFromProfile } from '../src/studio/fromProfile';
import { fitVoice, followTune, GUIDE_VOICES, guideFor, octavesOf, strain, voiceOf, withGuideVocal } from '../src/studio/guideVocal';
import { applyLyrics, planLyrics } from '../src/studio/lyrics';
import { roleOf } from '../src/studio/mixpresets';
import { defaultMix, migrateProject, newTrack, projectForFile, type Project, type StudioNote, type Track } from '../src/studio/model';
import { playerOf } from '../src/studio/players';
import { sectionsOf } from '../src/studio/sections';
import { check } from './util/check';

const song = projectFromProfile(PROFILE_BY_ID.massHookAnthem, { raga: 'mohanam', seed: 5 });
const lead = leadTrackOf(song)!;
const notesOf = (t: Track): StudioNote[] => t.regions.flatMap((r) => (r.notes ?? []).map((n) => ({ ...n, t: n.t + r.start })));
const withNotes = (p: Project, id: string, notes: StudioNote[]): Project => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, regions: [{ id: 'r1', name: 'A', start: 0, length: 16, notes }] } : t)) });

describe('a guide vocal', () => {
  it('copies the tune as one line, by whole octaves, onto a track after it', () => {
    const r = withGuideVocal(song)!;
    expect(r.made).toBe(true);
    expect(r.source.id).toBe(lead.id);
    expect(r.project.tracks.findIndex((t) => t.id === r.guide.id)).toBe(song.tracks.findIndex((t) => t.id === lead.id) + 1);
    expect(r.guide.name).toBe('Guide vocal');
    const tune = notesOf(lead), sung = notesOf(r.guide);
    expect(sung.length).toBe(new Set(tune.map((n) => n.t)).size);
    for (const n of sung) {
      const of = tune.filter((m) => Math.abs(m.t - n.t) < 1e-6);
      check(of.some((m) => n.p - m.p === 12 * r.octaves), () => `${n.t}: ${n.p}`);
    }
    const s = [...sung].sort((a, b) => a.t - b.t);
    for (let i = 1; i < s.length; i++) check(s[i - 1].t + s[i - 1].d <= s[i].t + 1e-6, () => `notes at ${s[i - 1].t} and ${s[i].t} overlap`);
    // the voice is sung, and nothing else in the project changed
    const evs = compileEvents(r.project, { onlyTrack: r.guide.id });
    expect(evs.length).toBe(sung.length);
    expect(evs.every((e) => e.kind === 'note' && !!e.sing)).toBe(true);
    expect(r.project.tracks.filter((t) => t.id !== r.guide.id)).toEqual(song.tracks);
  });

  it('sits where the voice is comfortable in every style', () => {
    const picked: string[] = [];
    for (const profile of PROFILES) {
      const p = projectFromProfile(profile, { seed: 3 });
      const r = withGuideVocal(p);
      if (!r) continue;
      const voice = voiceOf(r.guide)!;
      picked.push(voice);
      check(strain(notesOf(r.guide), 0, voice) < 1.5, () => `${profile.id}: ${voice}, ${strain(notesOf(r.guide), 0, voice).toFixed(2)} semitones outside`);
      for (const v of ['high', 'low'] as const) {
        const q = withGuideVocal(p, { voice: v })!;
        check(voiceOf(q.guide) === v && strain(notesOf(q.guide), 0, v) < 2.5, () => `${profile.id} as ${v}: ${strain(notesOf(q.guide), 0, v).toFixed(2)}`);
      }
    }
    expect(picked.length).toBe(PROFILES.length);
  });

  it('chooses the octave and the voice by range', () => {
    const at = (lo: number, hi: number) => [lo, Math.round((lo + hi) / 2), hi].map((p) => ({ p, d: 1 }));
    expect(fitVoice(at(60, 74))).toEqual({ voice: 'high', octaves: 0 });
    expect(fitVoice(at(48, 62))).toEqual({ voice: 'low', octaves: 0 });
    expect(fitVoice(at(84, 98))).toEqual({ voice: 'high', octaves: -2 });
    expect(fitVoice(at(60, 74), 'low')).toEqual({ voice: 'low', octaves: -1 });
    expect(fitVoice(at(36, 50), 'high').octaves).toBe(2);
    for (const v of ['high', 'low'] as const) expect(GUIDE_VOICES[v].hi - GUIDE_VOICES[v].lo).toBe(19);
  });

  it('sings the top note of a chord, only notes that play, at the pitch the instrument sounds', () => {
    const p = withNotes(song, lead.id, [
      { t: 0, d: 2, p: 60, v: 0.8, ly: 'kaa-' }, { t: 0, d: 2, p: 67, v: 0.8 }, { t: 1, d: 1, p: 65, v: 0.4, g: { kind: 'kampita', ref: 67 } }, { t: 3, d: 1, p: 64, v: 0.8, pr: 0 }, { t: 4, d: 40, p: 62, v: 0.8, a: 'mute' },
    ]);
    const g = withGuideVocal(p, { octaves: -1 })!.guide;
    expect(g.regions[0].notes!.map((n) => [n.t, n.d, n.p, n.ly, n.g?.ref, n.a])).toEqual([[0, 1, 55, 'kaa-', undefined, undefined], [1, 1, 53, undefined, 55, undefined], [4, 12, 50, undefined, undefined, undefined]]);
    const up: Project = { ...p, tracks: p.tracks.map((t) => (t.id === lead.id ? { ...t, patch: { ...t.patch!, params: { ...t.patch!.params, transpose: 2 } } } : t)) };
    expect(withGuideVocal(up, { octaves: -1 })!.guide.regions[0].notes![0].p).toBe(57);
  });

  it('is not the tune, a part of the arrangement or something a player writes', () => {
    const { project: q, guide } = withGuideVocal(song)!;
    expect(leadTrackOf(q)!.id).toBe(lead.id);
    expect(melodyOf(q)).toEqual(melodyOf(song));
    expect(playerOf(q, guide)).toBeNull();
    expect(tunesOf(q).map((t) => t.id)).toEqual(tunesOf(song).map((t) => t.id));
    expect(roleOf(guide)).toBe('vocal');
    const say = (p: Project) => critique(p).map((s) => `${s.rule} ${s.text} ${s.score.toFixed(4)}`);
    expect(say(q)).toEqual(say(song));
    // busiest-track projects (no roles, no players) keep their lead even when the tune loses notes
    const plain = withNotes({ ...song, tracks: song.tracks.map((t) => ({ ...t, player: undefined, role: undefined })) }, lead.id, [0, 1, 2, 3].map((t) => ({ t, d: 1, p: 60 + t, v: 0.8 })));
    const only: Project = { ...plain, tracks: plain.tracks.filter((t) => t.id === lead.id) };
    const g = withGuideVocal(only)!;
    const fewer = { ...g.project, tracks: g.project.tracks.map((t) => (t.id === lead.id ? { ...t, regions: [{ ...t.regions[0], notes: t.regions[0].notes!.slice(0, 2) }] } : t)) };
    expect(leadTrackOf(fewer)!.id).toBe(lead.id);
    // on its own it is an ordinary track
    const alone: Project = { ...g.project, tracks: [g.guide] };
    expect(leadTrackOf(alone)!.id).toBe(g.guide.id);
    expect(playerOf(alone, g.guide)).not.toBeNull();
    expect(withGuideVocal(alone)).toBeNull();
  });

  it('follows the tune through edits until it is changed by hand', () => {
    // composer version 4 left no breaths between the phrases, so every edit here has something to change
    const old = projectFromProfile(PROFILE_BY_ID.massHookAnthem, { raga: 'mohanam', seed: 5, version: 4 }), tune = leadTrackOf(old)!;
    const { project: q, guide } = withGuideVocal(old)!;
    const k = octavesOf(q, guide)!;
    const secs = sectionsOf(q);
    const now = (p: Project) => octavesOf(p, p.tracks.find((t) => t.id === guide.id)!);
    const edits: Action[] = [
      { do: 'key', semis: 3 }, { do: 'raga', raga: 'hamsadhvani' }, { do: 'mood', mood: 'sad' }, { do: 'rewrite', tracks: [tune.id], fresh: true }, { do: 'section', op: 'repeat', index: 1 }, { do: 'section', op: 'delete', index: 2 },
      { do: 'section', op: 'move', index: 3, before: 1 }, { do: 'gamaka', tracks: [tune.id], more: true }, { do: 'octave', tracks: [tune.id], octaves: 1, spans: [{ from: secs[1].start, to: secs[1].end }] }, { do: 'fit', track: tune.id, how: 'breaths' }, { do: 'tempo', factor: 1.1 },
    ];
    for (const a of edits) {
      const done = applyActions(q, [a]);
      expect(now(done), describeAction(q, a)).toBe(k);
      if (a.do !== 'tempo') expect(diffProjects(q, done).length, a.do).toBeGreaterThan(0);
    }
    // moved by an octave it still follows, in its own octave
    const up = applyActions(q, [{ do: 'octave', tracks: [guide.id], octaves: -1 }]);
    expect(now(up)).toBe(k - 1);
    expect(now(applyActions(up, [{ do: 'rewrite', tracks: [tune.id], fresh: true }]))).toBe(k - 1);
    // changed by hand it stays as it is, until it is updated
    const hand: Project = { ...q, tracks: q.tracks.map((t) => (t.id === guide.id ? { ...t, regions: t.regions.map((r, i) => (i ? r : { ...r, notes: r.notes!.slice(1) })) } : t)) };
    const kept = followTune(q, hand);
    expect(kept).toBe(hand);
    expect(now(kept)).toBeNull();
    const later = applyActions(kept, [{ do: 'rewrite', tracks: [tune.id], fresh: true }]);
    expect(later.tracks.find((t) => t.id === guide.id)!.regions).toEqual(kept.tracks.find((t) => t.id === guide.id)!.regions);
    const r = withGuideVocal(later)!;
    expect(r.made).toBe(false);
    expect(r.guide.id).toBe(guide.id);
    expect(now(r.project)).not.toBeNull();
    // a project without a guide vocal is passed on as it is
    const other = { ...old, bpm: 90 };
    expect(followTune(old, other)).toBe(other);
  });

  it('gets the words when they are put on the tune, and keeps its own settings', () => {
    const made = withGuideVocal(song, { voice: 'low', sings: 'words', lang: 'telugu' })!;
    const tuned: Project = { ...made.project, tracks: made.project.tracks.map((t) => (t.id === made.guide.id ? { ...t, mix: { ...t.mix, pan: 0.4 }, patch: { ...t.patch!, params: { ...t.patch!.params, vib: 3 } } } : t)) };
    const { project: worded, set } = applyLyrics(tuned, lead.id, planLyrics(tuned, tuned.tracks.find((t) => t.id === lead.id)!, 'నీవే నా ప్రాణం\nప్రేమ నీవే', 'telugu'));
    expect(set).toBe(2);
    const g = guideFor(followTune(tuned, worded), lead.id)!;
    expect(notesOf(g).filter((n) => n.ly).map((n) => n.ly)).toEqual(notesOf(worded.tracks.find((t) => t.id === lead.id)!).filter((n) => n.ly).map((n) => n.ly));
    expect(g.mix.pan).toBe(0.4);
    expect(g.patch!.params).toMatchObject({ vib: 3, words: 'words', lang: 'telugu' });
    // another voice brings its own sound but keeps what is sung
    const high = withGuideVocal(worded, { voice: 'high' })!.guide;
    expect(high.patch!.id).toBe('vox.guide.high');
    expect(high.patch!.params).toMatchObject({ words: 'words', lang: 'telugu' });
    // another instrument on the track stays through an update
    const flute: Project = { ...worded, tracks: worded.tracks.map((t) => (t.id === made.guide.id ? { ...t, patch: lead.patch } : t)) };
    expect(withGuideVocal(flute)!.guide.patch).toEqual(lead.patch);
  });

  it('is saved with the project without a newer schema', () => {
    const { project: q, guide } = withGuideVocal(song)!;
    const file = projectForFile(q);
    expect(file.schema).toBe(projectForFile(song).schema);
    const back = migrateProject(JSON.parse(JSON.stringify(file)));
    expect(back.tracks.find((t) => t.id === guide.id)).toEqual(guide);
    expect(octavesOf(back, back.tracks.find((t) => t.id === guide.id)!)).toBe(octavesOf(q, guide));
  });
});

describe('asking for a guide vocal', () => {
  const hook = song.tracks.find((t) => playerOf(song, t)?.composer === 'hook');
  const said = (text: string, p = song) => parseCommand(text, p);
  it('understands the usual ways to say it', () => {
    const cases: [string, Partial<Extract<Action, { do: 'guide' }>>][] = [
      ['add a guide vocal', {}], ['add guide vocals', {}], ['make a guide vocal', {}], ['create a guide track', {}], ['add a scratch vocal', {}], ['add vocals', {}], ['add a singer', {}], ['sing the melody', {}], ['sing it', {}],
      ['add a guide vocal in a male voice', { voice: 'low' }], ["let a woman's voice sing the tune", { voice: 'high' }], ['guide vocal with a lower voice', { voice: 'low' }], ['add a female guide vocal', { voice: 'high' }],
      ['sing the swaras', { sings: 'swaras' }], ['add a guide vocal that sings the words', { sings: 'words' }], ['guide vocal on aah', { sings: 'vowel' }], ['hum the tune with a guide vocal', { sings: 'vowel' }],
      ['guide vocal podu', {}], ['mettu paadu', {}], ['guide vocal pettu', {}], ['guide vocal cherkku', {}],
    ];
    for (const [text, want] of cases) expect(said(text).actions, text).toEqual([{ do: 'guide', ...want }]);
    if (hook && hook.id !== lead.id) expect(said('sing the hook').actions).toEqual([{ do: 'guide', track: hook.id }]);
    expect(said('make a kuthu song').create).toBeDefined();
  });

  it('then treats it as a track', () => {
    const { project: q, guide } = withGuideVocal(song)!;
    expect(said('mute the guide vocal', q).actions).toEqual([{ do: 'mute', tracks: [guide.id], on: true }]);
    expect(said('guide vocal louder', q).actions).toEqual([{ do: 'level', tracks: [guide.id], db: 3 }]);
    expect(said('vocals a little quieter', q).actions).toEqual([{ do: 'level', tracks: [guide.id], db: -1.5 }]);
    expect(said('remove the guide vocal', q).actions).toEqual([{ do: 'remove', tracks: [guide.id] }]);
    expect(said('more reverb on the guide vocal', q).actions).toEqual([{ do: 'send', tracks: [guide.id], to: 'reverb', by: 0.2 }]);
    expect(said('melody louder', q).actions).toEqual([{ do: 'level', tracks: [lead.id], db: 3 }]);
    expect(said('mute the guide vocal').notes[0]).toMatch(/no guide vocal track.*Add guide vocal/);
  });

  it('says what it will do', () => {
    const tell = (text: string, p = song) => describeAction(p, said(text, p).actions[0]);
    expect(tell('add a guide vocal in a low voice')).toMatch(/^Add a guide vocal that sings .* on "aa", in the lower voice$/);
    expect(tell('sing the swaras')).toMatch(/^Add a guide vocal that sings the swaras of .* by name, in the (higher|lower) voice$/);
    const { project: q } = withGuideVocal(song)!;
    expect(tell('sing the swaras', q)).toMatch(/^Let the guide vocal sing the swaras/);
    const done = applyActions(song, said('sing the swaras').actions);
    expect(done.tracks.length).toBe(song.tracks.length + 1);
    expect(guideFor(done, lead.id)!.patch!.params.words).toBe('swaras');
    const empty: Project = { ...song, tracks: [{ ...newTrack('instrument', 'Flute', 0), mix: defaultMix() }] };
    expect(tell('add a guide vocal', empty)).toMatch(/no tune to sing yet/);
  });
});
