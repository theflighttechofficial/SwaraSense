// Phase 17 (FEATURES.md F17.1): live loops. Where launches fall in the tala, what a lane plays, and above all that the
// song written afterwards is exactly what was heard while it was built up launch by launch.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contextFromProject, validateContext } from '../src/compose/context';
import { PROFILE_BY_ID } from '../src/compose/styles';
import { Rng } from '../src/generate/rng';
import { TALAS } from '../src/generate/rhythm';
import { compileEvents, projectEnd, type StudioEv } from '../src/studio/compile';
import { newPattern } from '../src/studio/drummachine';
import { projectFromProfile } from '../src/studio/fromProfile';
import { followTune, withGuideVocal } from '../src/studio/guideVocal';
import { boundary, cutsAfter, cycleOf, hasContent, heardUntil, launch, launchAt, launchScene, liveProject, liveSounds, loopBeats, playedSections, queuedAt, stopAll, tapCell, tapScene, unlaunch, writtenSet, type LiveCell, type LiveSet, type Quantise } from '../src/studio/live';
import { blankProject, migrateProject, newTrack, projectForFile, type Project, type Region } from '../src/studio/model';
import { sectionsOf } from '../src/studio/sections';

const song = projectFromProfile(PROFILE_BY_ID.folkOrchestral80s, { raga: 'mohanam', seed: 5 });
const old = migrateProject(JSON.parse(readFileSync('tests/fixtures/project-1.4.0.swarastudio.json', 'utf8')));
const span = (p: Project, i: number) => { const s = sectionsOf(p)[i]; return { from: s.start, to: s.end }; };
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
/** An event as heard: what it is, where it starts and how long it sounds. */
const say = (e: StudioEv, shift = 0) => {
  if (e.kind === 'note') return `${r6(e.t + shift)} ${e.track} n${e.n.p} v${r6(e.n.v)} d${r6(e.d)}`;
  if (e.kind === 'hit') return `${r6(e.t + shift)} ${e.track} h${e.h.s} v${r6(e.h.v)}`;
  return `${r6(e.t + shift)} ${e.kind === 'audio' ? `${e.track} a${r6(e.d)}` : 'click'}`;
};
const heard = (p: Project, from: number, to: number, shift = 0) => compileEvents(p).filter((e) => e.t >= from - 1e-6 && e.t < to - 1e-6).map((e) => say(e, shift)).sort();

describe('where a launch falls', () => {
  it('waits for the sama, the anga, the bar or the beat of every tala', () => {
    for (const t of Object.values(TALAS)) {
      const p = { ...blankProject(), tala: t.id, timeSig: { num: t.bar, den: 4 } };
      const starts = new Set<number>();
      let at = 0;
      for (const g of t.groups) { starts.add(at); at += g; }
      for (let after = 0; after < 3 * t.beats; after += 0.25) {
        const got = (q: Quantise) => boundary(p, q, after);
        for (const q of ['sama', 'anga', 'bar', 'beat'] as const) { expect(got(q)).toBeGreaterThanOrEqual(after); expect(boundary(p, q, got(q))).toBe(got(q)); }
        expect(got('sama')).toBe(Math.ceil(after / t.beats) * t.beats);
        expect(got('bar')).toBe(Math.ceil(after / t.bar) * t.bar);
        expect(got('beat')).toBe(Math.ceil(after));
        expect(starts.has(got('anga') % t.beats)).toBe(true);
        // no anga starts between the beat asked for and the one that was given
        for (let b = Math.ceil(after); b < got('anga'); b++) expect(starts.has(b % t.beats)).toBe(false);
      }
    }
    expect([0, 0.1, 4, 4.5, 6.2, 8].map((x) => boundary({ ...blankProject(), tala: 'adi' }, 'anga', x))).toEqual([0, 4, 4, 6, 8, 8]);
  });

  it('counts bars where the meter does not fit the tala', () => {
    const p = { ...blankProject(), tala: 'adi', timeSig: { num: 3, den: 4 } };
    expect(cycleOf(p)).toEqual({ beats: 3, groups: [3], angas: ['clap', '-', '-'] });
    expect(boundary(p, 'sama', 4)).toBe(6);
    expect(cycleOf({ ...p, tala: 'misra_chapu', timeSig: { num: 7, den: 8 } }).beats).toBe(7);
  });

  it('can wait for the end of the section that plays', () => {
    const p = blankProject();
    const ids = p.tracks.map((t) => t.id);
    // a section of 12 beats from beat 0, and one of 16 from beat 4: the longer one decides
    let s: LiveSet = launch({}, ids[0], 0, { from: 0, to: 12 });
    expect([1, 11.9, 12, 12.1].map((x) => boundary(p, 'round', x, s))).toEqual([12, 12, 12, 24]);
    s = launch(s, ids[1], 4, { from: 16, to: 32 });
    expect([1, 5, 20.5].map((x) => boundary(p, 'round', x, s))).toEqual([12, 20, 36]);
    // a pattern has no end to wait for, and neither has silence: the sama then
    expect(boundary(p, 'round', 5, launch({}, ids[2], 0, { pattern: 'x' }))).toBe(8);
    expect(boundary(p, 'round', 5)).toBe(8);
  });
});

describe('launching', () => {
  const a: LiveCell = { from: 0, to: 16 }, b: LiveCell = { from: 16, to: 32 };
  it('replaces what a track was waiting for, and can be taken back', () => {
    let s: LiveSet = launch({}, 't', 0, a);
    s = launch(s, 't', 16, b);
    s = launch(s, 't', 8, null);
    expect(s.t).toEqual([{ at: 0, cell: a }, { at: 8, cell: null }]);
    expect(launchAt(s, 't', 7.9)?.cell).toBe(a);
    expect(queuedAt(s, 't', 7.9)).toEqual({ at: 8, cell: null });
    expect(cutsAfter(s, 3)).toEqual([{ track: 't', beat: 8 }]);
    s = unlaunch(s, 't', 5);
    expect(s.t).toEqual([{ at: 0, cell: a }]);
    expect(queuedAt(s, 't', 5)).toBeUndefined();
    // a silent track has nothing to stop
    expect(launch({}, 'u', 4, null).u).toEqual([]);
    expect(launch(launch(s, 't', 8, null), 't', 16, null).t.length).toBe(2);
  });

  it('a tap starts a cell, stops the one that plays, and takes back what waits', () => {
    const p = { ...blankProject(), bpm: 120 }, t = p.tracks[0].id; // 0.3 s are 0.6 beats
    let s: LiveSet = launch({}, t, 0, a);
    s = tapCell(p, s, 'sama', 3, t, b);
    expect(s[t]).toEqual([{ at: 0, cell: a }, { at: 8, cell: b }]);
    expect(tapCell(p, s, 'sama', 4, t, b)[t]).toEqual([{ at: 0, cell: a }]); // the one that waits
    expect(tapCell(p, s, 'sama', 4, t, a)[t]).toEqual([{ at: 0, cell: a }]); // the one that plays: stay with it
    expect(tapCell(p, s, 'beat', 4, t, null)[t]).toEqual([{ at: 0, cell: a }, { at: 5, cell: null }]); // instead of it
    // too late for this sama: it changes, and the tap counts for the next
    expect(tapCell(p, s, 'sama', 7.5, t, a)[t]).toEqual([{ at: 0, cell: a }, { at: 8, cell: b }, { at: 16, cell: a }]);
    s = tapCell(p, s, 'bar', 9, t, b);
    expect(s[t].slice(2)).toEqual([{ at: 12, cell: null }]); // the one that plays by then: stop
    expect(tapCell(p, s, 'bar', 10, t, null)[t].length).toBe(2); // a stop that waits is taken back too
    // a section again from its beginning, in place of whatever waited
    const all = tapScene(song, tapCell(song, launchScene(song, {}, 0, span(song, 0)), 'beat', 1, song.tracks[0].id, null), 'sama', 1.2, span(song, 0));
    expect(song.tracks.filter((x) => hasContent(x, 0, span(song, 0).to)).every((x) => all[x.id].length === 2 && all[x.id][1].at === 8 && !!all[x.id][1].cell)).toBe(true);
    expect(Object.values(tapScene(song, all, 'bar', 9, null)).every((lane) => !lane.length || !lane[lane.length - 1].cell)).toBe(true);
  });

  it('a performance ends where its last track stopped', () => {
    const s = launch(launch({}, 't', 0, a), 'u', 4, b);
    expect(heardUntil(s, 21)).toBe(21);
    expect(heardUntil(launch(launch(s, 't', 8, null), 'u', 12, null), 21)).toBe(12);
    expect(heardUntil({}, 21)).toBe(0);
  });

  it('a scene starts what the section has and silences the rest', () => {
    const [i0, i1] = [0, 1].map((i) => span(song, i));
    let s = launchScene(song, {}, 0, i0);
    s = launchScene(song, s, 16, i1);
    for (const t of song.tracks) {
      expect(!!launchAt(s, t.id, 0)?.cell).toBe(hasContent(t, i0.from, i0.to));
      expect(!!launchAt(s, t.id, 16)?.cell).toBe(hasContent(t, i1.from, i1.to));
    }
    s = stopAll(song, s, 32);
    expect(song.tracks.every((t) => !launchAt(s, t.id, 32)?.cell)).toBe(true);
  });
});

describe('what a lane plays', () => {
  it('a section sounds as in the song, over and over', () => {
    for (const p of [song, old]) {
      sectionsOf(p).forEach((sec, i) => {
        const c = span(p, i), len = loopBeats(p, c);
        expect(len % 4).toBe(0);
        const q = liveProject(p, launchScene(p, {}, 0, c), 0, 2 * len + 1);
        const once = heard(q, 0, len);
        expect(heard(q, len, 2 * len, -len)).toEqual(once);
        // every note of the section is there (its length may be cut at the end of the section)
        const plain = compileEvents(p).filter((e) => e.t >= c.from - 1e-6 && e.t < c.to - 1e-6 && e.kind !== 'audio');
        const starts = (list: string[]) => list.map((x) => x.replace(/ d[\d.]+$/, '')).sort();
        expect(starts(once.filter((x) => !/ a[\d.]+$/.test(x))), sec.name).toEqual(starts(plain.map((e) => say(e, -c.from))));
      });
    }
  });

  it('nothing of the old cell is left after a change, and the transport has something ahead', () => {
    const t = song.tracks.find((x) => x.regions.some((r) => r.notes?.length))!;
    const s = launch(launch({}, t.id, 0, span(song, 1)), t.id, 6, null);
    const q = liveProject(song, s, 0, 64);
    const evs = compileEvents(q).filter((e) => e.kind === 'note');
    expect(evs.length).toBeGreaterThan(0);
    for (const e of evs) expect(e.t + (e.kind === 'note' ? e.d : 0)).toBeLessThanOrEqual(6 + 1e-6);
    expect(projectEnd(q)).toBeGreaterThan(64);
    expect(q.tracks.every((x) => !x.freeze)).toBe(true);
    expect(q.tempoMap).toBeUndefined();
  });

  it('a note longer than what is built ahead keeps its length', () => {
    const p = blankProject();
    p.tracks[0].regions = [{ id: 'long', name: '', start: 0, length: 64, notes: [{ t: 0, d: 64, p: 61, v: 0.8 }] }];
    const q = liveProject(p, launch({}, p.tracks[0].id, 0, { from: 0, to: 64 }), 0, 16);
    expect(compileEvents(q)).toMatchObject([{ t: 0, d: 64 }]);
  });

  it('a section that is not a whole number of bars waits for the bar before it repeats', () => {
    const p = blankProject();
    p.tracks[0].regions = [{ id: 'r', name: '', start: 0, length: 6, notes: [0, 5].map((t) => ({ t, d: 1, p: 61, v: 0.8 })) }];
    const q = liveProject(p, launch({}, p.tracks[0].id, 0, { from: 0, to: 6 }), 0, 24);
    expect(compileEvents(q).map((e) => e.t)).toEqual([0, 5, 8, 13, 16, 21]);
  });

  it('leaves out what is over, and plays the same from there on', () => {
    const rng = new Rng(9);
    const s = randomSet(song, rng, 200);
    for (const from of [20, 77, 150]) expect(heard(liveProject(song, s, from, 220), from, 200)).toEqual(heard(liveProject(song, s, 0, 220), from, 200));
  });

  it('automation goes along with the section, and a track that waits keeps its first value', () => {
    const p = blankProject();
    p.lengthBeats = 32;
    p.markers = [{ t: 0, name: 'Intro', color: '#888' }, { t: 16, name: 'Pallavi', color: '#888' }];
    p.tracks[0].automation = { ...p.tracks[0].automation, volume: [{ t: 0, v: 0.2 }, { t: 16, v: 0.8 }], width: [{ t: 0, v: 1.5 }] };
    p.tracks[0].regions = [{ id: 'r', name: '', start: 0, length: 32, notes: [{ t: 0, d: 32, p: 61, v: 0.8 }] }];
    const id = p.tracks[0].id;
    const q = liveProject(p, launch(launch({}, id, 0, { from: 16, to: 32 }), id, 8, { from: 0, to: 16 }), 0, 24);
    expect(q.tracks[0].automation.volume).toEqual([{ t: 0, v: 0.8 }, { t: 8, v: 0.8 }, { t: 8, v: 0.2 }, { t: 24, v: 0.8 }]);
    // the engine rebuilds its graph when a width lane comes or goes: it is there from the start
    expect(liveProject(p, {}, 0, 16).tracks[0].automation.width).toEqual([{ t: 0, v: 1.5 }]);
  });

  it('a drum pattern goes on through the bars, and its sounds are prepared beforehand', () => {
    const p = blankProject();
    const drums = p.tracks[2];
    const pat = newPattern('Beat', ['kick', 'snare'], 4, 4);
    pat.lanes[1].steps[6] = { v: 0.7, p: 0.5 };
    drums.patterns = [pat];
    const s = launch(launch({}, drums.id, 0, { pattern: pat.id }), drums.id, 10, null);
    const a = heard(liveProject(p, s, 0, 40), 0, 40);
    expect(a.filter((x) => x.includes('hkick')).length).toBe(10);
    // the chances of its steps are the same however much of it has been built
    expect(heard(liveProject(p, launch({}, drums.id, 0, { pattern: pat.id }), 0, 6), 0, 6)).toEqual(heard(liveProject(p, s, 0, 40), 0, 6));
    expect(liveSounds(p).tracks[2].regions.map((r) => r.pattern)).toEqual([pat.id]);
  });
});

/** Launches at random places: cells, scenes, patterns, stops and second thoughts. */
function randomSet(p: Project, rng: Rng, beats: number, on?: (set: LiveSet, beat: number) => void): LiveSet {
  let set: LiveSet = {}, beat = 0;
  const secs = sectionsOf(p).map((s) => ({ from: s.start, to: s.end }));
  const qs = ['sama', 'anga', 'bar', 'beat'] as const;
  while (beat < beats) {
    const at = boundary(p, rng.pick(qs), beat ? beat + 0.6 : 0);
    const t = rng.pick(p.tracks);
    const k = rng.next();
    if (!beat || k < 0.25) set = launchScene(p, set, at, rng.pick(secs));
    else if (k < 0.7) { const c = rng.pick(secs); set = launch(set, t.id, at, hasContent(t, c.from, c.to) ? c : null); }
    else if (k < 0.8 && t.patterns?.length) set = launch(set, t.id, at, { pattern: rng.pick(t.patterns).id });
    else if (k < 0.9) set = launch(set, t.id, at, null);
    else if (k < 0.96) set = unlaunch(set, t.id, beat + 0.6);
    else set = stopAll(p, set, at);
    on?.(set, beat);
    beat += rng.next() * 9;
  }
  return set;
}

const withDrums = (p: Project): Project => {
  const q = { ...p, tracks: [...p.tracks, { ...newTrack('drums', 'Machine', p.tracks.length), patterns: [newPattern('A', ['kick', 'snare', 'hat'], 4, 4), newPattern('B', ['kick', 'clap'], 7, 2)] }] };
  // notes that play by chance, written out of order
  const t = q.tracks[0], r = t.regions[0];
  const regions: Region[] = [{ ...r, notes: [...(r.notes ?? [])].reverse().map((n, i) => (i % 5 ? n : { ...n, pr: 0.5 })) }, ...t.regions.slice(1)];
  return { ...q, tracks: [{ ...t, regions }, ...q.tracks.slice(1)] };
};

describe('writing it to the timeline', () => {
  it('what is written is what was heard, launch by launch', () => {
    for (const [p, seeds] of [[withDrums(song), 14], [withDrums(old), 4]] as const) {
      for (let seed = 1; seed <= seeds; seed++) {
        const rng = new Rng(seed);
        const out: string[] = [], cuts = new Map<string, number[]>();
        let now = 0, cur: Project | null = null;
        const upTo = (beat: number) => { if (cur) for (const e of compileEvents(cur)) if (e.t >= now - 1e-6 && e.t < beat - 1e-6) out.push(say(e)); now = beat; };
        const set = randomSet(p, rng, 90, (s, beat) => {
          upTo(beat); // the engine has played this far with what it was given before
          cur = liveProject(p, s, Math.max(0, beat - 4), beat + 40);
          for (const c of cutsAfter(s, beat)) cuts.set(c.track, [...(cuts.get(c.track) ?? []), c.beat]);
        });
        upTo(96);
        const w = writtenSet(p, set, 96);
        // a note or a clip that was already sounding was given its full length; the engine ended it at the change
        const cutAt = (line: string) => {
          const m = /^([\d.]+) (\S+) (n.* d|a)([\d.]+)$/.exec(line);
          if (!m) return line;
          const t = +m[1], stop = (set[m[2]] ?? []).find((l) => l.at > t + 1e-6)?.at ?? 96;
          return `${m[1]} ${m[2]} ${m[3]}${r6(Math.min(+m[4], stop - t))}`;
        };
        expect(out.map(cutAt).sort(), `seed ${seed}`).toEqual(heard(w, 0, 96));
      }
    }
  });

  it('has the sections that were played, their chords, and opens again as it is', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const p = seed % 3 ? song : old;
      const set = randomSet(p, new Rng(100 + seed), 120);
      const w = writtenSet(p, set, 118.5);
      expect(w.lengthBeats).toBe(120);
      const ctx = contextFromProject(w);
      expect(validateContext(ctx)).toEqual([]);
      expect(ctx.sections[0].start).toBe(0);
      expect(ctx.sections[ctx.sections.length - 1].end).toBe(120);
      expect(sectionsOf(w).map((s) => s.name)).toEqual(playedSections(p, set, 120).map((s) => s.section?.name || 'Pause'));
      const file = projectForFile(w);
      expect(projectForFile(migrateProject(JSON.parse(JSON.stringify(file))))).toEqual(JSON.parse(JSON.stringify(file)));
      expect(new Set(w.tracks.flatMap((t) => t.regions.map((r) => r.id))).size).toBe(w.tracks.reduce((a, t) => a + t.regions.length, 0));
    }
    // two rounds of the second section, then the first: its chords come twice
    const c = span(song, 1), len = c.to - c.from;
    const w = writtenSet(song, launchScene(song, launchScene(song, {}, 0, c), 2 * len, span(song, 0)), 2 * len + 8);
    const chords = contextFromProject(song).chordTrack.filter((x) => x.t >= c.from && x.t < c.to);
    const got = contextFromProject(w).chordTrack;
    expect(chords.length).toBeGreaterThan(0);
    expect(got.slice(0, 2 * chords.length).map((x) => [r6(x.t), x.root])).toEqual([0, len].flatMap((d) => chords.map((x) => [r6(x.t - c.from + d), x.root])));
    expect(sectionsOf(w).map((s) => [s.name, s.start, s.end])).toEqual([[sectionsOf(song)[1].name, 0, 2 * len], [sectionsOf(song)[0].name, 2 * len, 2 * len + 8]]);
  });

  it('stopping a little late still means the bar line', () => {
    const s = launchScene(song, {}, 0, span(song, 1));
    expect([15.9, 16, 16.2, 16.4, 0.1].map((end) => writtenSet(song, s, end).lengthBeats)).toEqual([16, 16, 16, 20, 4]);
  });

  it('a pause at the end of a section is cut with the section', () => {
    const p = projectFromProfile(PROFILE_BY_ID.massHookAnthem, { seed: 3 });
    const secs = sectionsOf(p);
    expect(secs.some((s) => s.rest)).toBe(true);
    let set: LiveSet = {};
    secs.forEach((s, i) => { set = launchScene(p, set, 4 * i, { from: s.start, to: s.end }); });
    const w = writtenSet(p, set, 4 * secs.length);
    expect(validateContext(contextFromProject(w))).toEqual([]);
    expect(sectionsOf(w).length).toBeGreaterThan(3);
    expect(contextFromProject(w).chordTrack.length).toBeGreaterThan(0);
  });

  it('a section counts as played when most tracks are in it', () => {
    const [a, b] = [1, 2].map((i) => span(song, i));
    let s = launchScene(song, {}, 0, a);
    const lanes = song.tracks.filter((t) => hasContent(t, b.from, b.to));
    s = launch(s, lanes[0].id, 8, b); // one track goes ahead
    lanes.forEach((t) => { s = launch(s, t.id, 16, b); });
    const secs = sectionsOf(song);
    expect(playedSections(song, s, 32).map((x) => [x.start, x.section?.name])).toEqual([[0, secs[1].name], [16, secs[2].name]]);
    expect(playedSections(song, {}, 8)).toEqual([{ start: 0, end: 8, section: null }]);
  });

  it('a guide vocal follows its tune only where both were started together', () => {
    const p = withGuideVocal(song)!.project;
    const g = p.tracks.find((t) => t.guideOf)!;
    const both = launchScene(p, {}, 0, span(p, 1));
    expect(writtenSet(p, both, 16).tracks.find((t) => t.id === g.id)!.guideOf).toBe(g.guideOf);
    expect(writtenSet(p, launch(both, g.guideOf!, 8, null), 16).tracks.find((t) => t.id === g.id)!.guideOf).toBeUndefined();
    // a tune with notes that play by chance draws them anew in every repeat; its guide sang the ones of the song
    const q = { ...p, tracks: p.tracks.map((t) => (t.id === g.guideOf ? { ...t, regions: t.regions.map((r) => ({ ...r, notes: r.notes?.map((n) => ({ ...n, pr: 0.5 })) })) } : t)) };
    const chance = withGuideVocal(q)!.project;
    const w = writtenSet(chance, launchScene(chance, {}, 0, span(chance, 1)), 32);
    const sung = (x: Project) => heard({ ...x, tracks: x.tracks.filter((t) => t.id === g.id) }, 0, 32);
    expect(sung(followTune(chance, w))).toEqual(sung(w));
  });
});
