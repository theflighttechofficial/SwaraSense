// Projects written by older SwaraSense builds must still open and play the same way. Fixtures:
// - project-1.4.0.swarastudio.json: written by 1.4.0 (classic voices, an audio clip reference);
// - project-2.0-preview.2.swarastudio.json and project-2.0-preview.2-sampler.swarastudio.json: written by 2.0.0-preview.2
//   itself (scripts/make-compat-fixtures.mjs drove that build in Edge): a generated arrangement on six 2.0 engines with
//   one edited sound (schema 2), and the same project with a sampler track saved with its samples (schema 3).
// Playback features added later (effects, articulations, pedal, arpeggiator, voice leading, power chords, step
// modulation) are all opt-in, so they must leave these projects exactly as they were.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { migrateProject, projectFile, type Project } from '../src/studio/model';
import { compileEvents } from '../src/studio/compile';
import { withDefaultArt, withSlides } from '../src/studio/instruments/artic';
import { arpNotes, arpSettings } from '../src/studio/instruments/arp';
import { pedalMode, pedalNotes } from '../src/studio/instruments/pedal';
import { guitarSettings } from '../src/studio/instruments/guitar';
import { fxActive } from '../src/studio/fx/specs';

const read = (name: string) => JSON.parse(readFileSync(`tests/fixtures/${name}`, 'utf8'));
const FILES = ['project-1.4.0.swarastudio.json', 'project-2.0-preview.2.swarastudio.json', 'project-2.0-preview.2-sampler.swarastudio.json'];
const events = (p: { tracks: { regions: { notes?: unknown[]; hits?: unknown[] }[] }[] }) =>
  p.tracks.reduce((a, t) => a + t.regions.reduce((b, r) => b + (r.notes?.length ?? 0) + (r.hits?.length ?? 0), 0), 0);

describe('projects from earlier versions', () => {
  it('a 2.0.0-preview.2 project opens with every track, sound, edit and note', () => {
    const raw = read('project-2.0-preview.2.swarastudio.json');
    expect(raw.schema).toBe(2);
    const p = migrateProject(raw);
    expect(p.tracks.map((t) => t.patch?.engine)).toEqual(['bowed', 'wind', 'pluck', 'synth', 'piano', 'drumkit']);
    expect(p.tracks.map((t) => t.patch?.id)).toEqual(['ind.violin', 'ww.flute', 'gtr.steel', 'bass.analog', 'piano.concert', 'kit.carnatic']);
    p.tracks.forEach((t, i) => expect(t.patch?.params).toEqual(raw.project.tracks[i].patch.params));
    expect(p.tracks[0].patch?.params.volume).toBe(1.05); // the edit made in preview.2
    expect(events(p)).toBe(events(raw.project));
    expect(events(p)).toBe(871);
  });

  it('a 2.0.0-preview.2 sampler project opens with its zones, and its samples are in the file', () => {
    const raw = read('project-2.0-preview.2-sampler.swarastudio.json');
    expect(raw.schema).toBe(3);
    const p = migrateProject(raw);
    expect(p.tracks).toHaveLength(7);
    const zones = p.tracks.find((t) => t.patch?.engine === 'sampler')?.patch?.zones ?? [];
    expect(zones.map((z) => z.name)).toEqual(['Tone_C4.wav', 'Tone_G4.wav']);
    expect(zones.map((z) => z.root)).toEqual([60, 67]);
    expect(new Set(zones.map((z) => z.sample))).toEqual(new Set(Object.keys(raw.samples)));
  });

  it('a 1.4.0 project opens with its seven tracks and classic voices', () => {
    const p = migrateProject(read('project-1.4.0.swarastudio.json'));
    expect(p.tracks).toHaveLength(7);
    expect(p.tracks.filter((t) => t.kind !== 'audio').every((t) => !t.patch || t.patch.engine === 'classic' || t.patch.engine === 'classic-drums')).toBe(true);
  });

  it('later playback features leave them as they were', () => {
    for (const f of FILES) {
      const p: Project = migrateProject(read(f));
      for (const t of p.tracks) {
        expect(fxActive(t.patch?.params ?? {}), `${f} ${t.name}`).toEqual([]);
        expect(pedalMode(t)).toBe('off');
        expect(arpSettings(t)).toBeNull();
        const G = guitarSettings(t);
        if (G) { expect(G.lead).toBe(false); expect(G.power).toBe(false); }
        for (const r of t.regions) {
          if (!r.notes) continue;
          expect(r.notes.some((n) => n.a)).toBe(false);
          expect(withDefaultArt(t, r)).toBe(r);
          expect(withSlides(r)).toBe(r);
          expect(arpNotes(t, r, r.notes)).toBe(r.notes);
          expect(pedalNotes(t, r, r.notes, (b) => Math.floor(b / 4) * 4 + 4)).toBe(r.notes);
        }
      }
    }
  });

  it('they compile to events and save back in the schema they came in', () => {
    for (const f of FILES) {
      const raw = read(f);
      const p = migrateProject(raw);
      expect(compileEvents(p).length, f).toBeGreaterThan(100);
      const again = JSON.parse(projectFile(p));
      if (raw.schema >= 2) expect(again.schema, f).toBe(raw.schema);
      expect(migrateProject(again)).toEqual(p);
    }
  });
});
