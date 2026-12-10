// Root-note detection for imported samples: YIN over several frames of the sustain, median of the confident ones.
// Used to suggest a sample's root note when neither its file name nor its WAV metadata gives one.
import { Yin } from '../../analysis/yin';

export interface RootGuess {
  /** nearest MIDI note */
  midi: number;
  /** how far the sample is from that note, in cents (-50..50) */
  cents: number;
  hz: number;
  /** share of analysed frames that agreed (0..1) */
  confidence: number;
}

/**
 * Detect the pitch of a (mostly monophonic, pitched) sample. Skips the attack, looks at up to 16 frames of the first
 * two seconds after it, and returns null for unpitched or too-quiet material (drums, noise, silence).
 */
export function detectRoot(ch: Float32Array, sampleRate: number): RootGuess | null {
  const size = sampleRate > 60000 ? 8192 : 4096;
  if (ch.length < size) return null;
  const yin = new Yin(sampleRate, size, 30, 2200);
  const start = Math.min(ch.length - size, Math.max(Math.round(0.05 * sampleRate), Math.round(ch.length * 0.1)));
  const stop = Math.min(ch.length - size, start + 2 * sampleRate);
  const hop = Math.max(size >> 1, Math.floor((stop - start) / 16));
  const found: number[] = [];
  let frames = 0;
  for (let at = start; at <= stop; at += hop) {
    frames++;
    const f = yin.detect(ch.subarray(at, at + size), 0.15);
    if (f.hz > 0 && f.clarity > 0.75) found.push(f.hz);
  }
  if (!found.length || found.length < frames * 0.4) return null;
  // median in log-frequency, then keep the frames within a semitone of it
  const logs = found.map((hz) => Math.log2(hz)).sort((a, b) => a - b);
  const med = logs[logs.length >> 1];
  const near = logs.filter((l) => Math.abs(l - med) < 1 / 12);
  const mean = near.reduce((a, b) => a + b, 0) / near.length;
  const hz = 2 ** mean;
  const exact = 69 + 12 * Math.log2(hz / 440);
  const midi = Math.round(exact);
  if (midi < 0 || midi > 127) return null;
  return { midi, cents: Math.round((exact - midi) * 100), hz, confidence: near.length / frames };
}
