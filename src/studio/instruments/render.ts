// Render specifications for the sample-based engines (piano, electric piano, plucked strings, mallets, drums).
// A spec fully describes one rendered sample, so its key can be cached and the render can run in a worker.
// Pure: no Web Audio, so it runs in workers, on the main thread and in unit tests.
import { normalizePeak, PIANO_DEFAULTS, PLUCK_DEFAULTS, RENDER_SR, renderDrum, renderEPiano, renderMallet, renderPiano, renderPluck, velLevel, type DrumModel, type DrumParams } from './dsp';

export type RenderedEngine = 'piano' | 'epiano' | 'pluck' | 'mallet';
export const RENDERED_ENGINES: RenderedEngine[] = ['piano', 'epiano', 'pluck', 'mallet'];

export interface NoteSpec {
  kind: RenderedEngine;
  midi: number;
  vel: number;
  params: Record<string, number | string>;
  seed: number;
  art?: string;
}

export interface DrumSpec {
  kind: 'drum';
  layers: { model: DrumModel; params: DrumParams; gain: number; delay: number }[];
  vel: number;
  rr: number;
  /** Sa in Hz, for drums tuned to the tonic (mridangam, tabla, morsing) */
  tonic: number;
}

export type RenderSpec = NoteSpec | DrumSpec;

/** Velocity layers rendered per note (soft, medium, hard). */
export const LAYERS = [0.3, 0.62, 0.95];
export const layerOf = (v: number) => (v < 0.46 ? 0 : v < 0.79 ? 1 : 2);
/** Gain that keeps dynamics continuous inside a layer (the timbre changes only between layers). */
export const layerGain = (v: number, layer: number) => velLevel(Math.max(0.02, v)) / velLevel(LAYERS[layer]);

/** Semitones between rendered pitches: other notes replay the group root a little higher. */
export const PITCH_STEP: Record<RenderedEngine, number> = { piano: 2, epiano: 2, pluck: 1, mallet: 2 };
/** Round-robin variations rendered for repeated notes. */
export const ROUND_ROBIN: Record<RenderedEngine | 'drum', number> = { piano: 2, epiano: 2, pluck: 3, mallet: 2, drum: 4 };

const ENGINE_KEYS: Record<RenderedEngine, string[]> = {
  piano: Object.keys(PIANO_DEFAULTS),
  epiano: ['model', 'bell', 'bark', 'decay', 'tone'],
  pluck: Object.keys(PLUCK_DEFAULTS),
  mallet: ['model', 'hard', 'decay', 'tone'],
};

/** The patch parameters that change the rendered sound of this engine (others do not invalidate the cache). */
export function renderParams(kind: RenderedEngine, P: Record<string, number | string>): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const k of ENGINE_KEYS[kind]) if (P[k] !== undefined) out[k] = P[k];
  return out;
}

const stable = (o: Record<string, number | string>) => Object.keys(o).sort().map((k) => `${k}=${typeof o[k] === 'number' ? +(o[k] as number).toFixed(4) : o[k]}`).join(',');

export function specKey(s: RenderSpec): string {
  if (s.kind === 'drum') {
    return `drum|${s.layers.map((l) => `${l.model}{${stable(l.params)}}*${l.gain}@${l.delay}`).join('+')}|v${s.vel}|r${s.rr}|t${s.tonic.toFixed(2)}`;
  }
  return `${s.kind}|${s.midi}|v${s.vel}|s${s.seed}|${s.art ?? ''}|${stable(s.params)}`;
}

/** Root pitch rendered for `midi` and the shift (in semitones) the player applies. */
export function pitchGroup(kind: RenderedEngine, midi: number): { root: number; shift: number } {
  const step = PITCH_STEP[kind];
  const m = Math.round(midi);
  const root = m - (((m % step) + step) % step);
  return { root, shift: midi - root };
}

export function renderSpec(s: RenderSpec, sr = RENDER_SR): Float32Array {
  switch (s.kind) {
    case 'piano': return renderPiano(s.midi, s.vel, s.params as never, sr, s.seed);
    case 'epiano': return renderEPiano(s.midi, s.vel, s.params as never, sr, s.seed);
    case 'pluck': return renderPluck(s.midi, s.vel, s.params as never, sr, s.seed, s.art ?? '');
    case 'mallet': return renderMallet(s.midi, s.vel, s.params as never, sr, s.seed);
    case 'drum': {
      if (s.layers.length === 1 && !s.layers[0].delay) {
        const l = s.layers[0];
        const out = renderDrum(l.model, l.params, s.vel, sr, s.rr, s.tonic);
        if (l.gain !== 1) for (let i = 0; i < out.length; i++) out[i] *= l.gain;
        return out;
      }
      const parts = s.layers.map((l) => ({ buf: renderDrum(l.model, l.params, s.vel, sr, s.rr, s.tonic), off: Math.round(l.delay * sr), gain: l.gain }));
      const len = Math.max(...parts.map((p) => p.buf.length + p.off));
      const out = new Float32Array(len);
      for (const p of parts) for (let i = 0; i < p.buf.length; i++) out[i + p.off] += p.buf[i] * p.gain;
      return normalizePeak(out, velLevel(s.vel));
    }
  }
}
