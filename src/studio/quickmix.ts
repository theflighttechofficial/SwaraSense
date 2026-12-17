// Quick mix measuring, shared by the Mixer's Quick mix and the song wizard: each track's loudness from an offline
// stem render (every track unmuted at its own fader), then a mix style applied by role (src/studio/mixpresets.ts).
import { renderProject } from './engine';
import { bufferChannels, measureLoudness } from './exporter';
import { applyMixStyle, MIX_STYLES, type Measured, type MixStyle } from './mixpresets';
import type { Project } from './model';

/** LUFS of every track's stem. `onTrack` is told which track is being measured. */
export async function measureTracks(project: Project, onTrack?: (name: string, i: number, n: number) => void): Promise<Measured> {
  const measured: Measured = {};
  const probe: Project = { ...project, tracks: project.tracks.map((t) => ({ ...t, mix: { ...t.mix, mute: false, solo: false } })) };
  for (let i = 0; i < probe.tracks.length; i++) {
    const t = probe.tracks[i];
    onTrack?.(t.name, i, probe.tracks.length);
    const buf = await renderProject(probe, { onlyTrack: t.id, sampleRate: 22050, tail: 1 });
    measured[t.id] = measureLoudness(bufferChannels(buf), buf.sampleRate).lufs;
  }
  return measured;
}

/** Measure, then apply the style. */
export async function quickMix(project: Project, style: MixStyle, onTrack?: (name: string, i: number, n: number) => void): Promise<Project> {
  return applyMixStyle(project, style, await measureTracks(project, onTrack));
}

/** The Quick mix style that suits a style profile's sound: dance and mass numbers lead with bass and beat, themes and
 * BGM go wide, lo-fi stays lo-fi, melody-led songs put the tune up front. */
export function mixStyleFor(p: { id: string; melody: { feel: string }; chords: { mode: string } }): MixStyle {
  const id = (x: string) => MIX_STYLES.find((m) => m.id === x) ?? MIX_STYLES[0];
  const f = p.melody.feel;
  if (/lofi/i.test(p.id) || f === 'minimal') return id('lofi');
  if (['dance', 'gaana', 'stadium', 'bounce', 'riff', 'boombap'].includes(f)) return id('club');
  if (f === 'heroic' || p.chords.mode === 'cinematic') return id('cinematic');
  if (['lyrical', 'ballad', 'kriti', 'calm', 'chant', 'airy', 'smooth', 'folk', 'acoustic'].includes(f)) return id('vocal');
  return id('balanced');
}
