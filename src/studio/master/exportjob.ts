// 3.0 (Phase 11): what happens to a rendered mix before it becomes a file: mastering (the assistant) or the plain
// loudness match, measurement before and after, and encoding. Pure and DOM-free: it runs in the export worker, and in
// Vitest under Node.
import { CHARACTERS, loudnessOf, masterBuffer, segmentEnergy, suggest, truePeakDb, type AssistantSettings, type Character } from './dsp';
import { encodeMp3, encodeWav, type WavBits } from './encode';

export type ExportFormat = { kind: 'wav'; bits: WavBits } | { kind: 'mp3'; kbps: number };

export interface ExportJob {
  channels: Float32Array[];
  sampleRate: number;
  /** mastering assistant settings when it is on (it then sets the loudness) */
  master: AssistantSettings | null;
  /** without the assistant: integrated loudness target (null = leave the level) and the true-peak ceiling */
  target: number | null;
  ceiling: number;
  format: ExportFormat;
}

export interface Measure { lufs: number; shortMax: number; range: number; truePeak: number; peak: number }

export interface ExportReport {
  before: Measure;
  after: Measure;
  /** level change applied without the assistant, dB */
  gainDb: number;
  /** mastering character used, or null */
  mastered: Character | null;
  seconds: number;
  sampleRate: number;
  format: string;
  bytes: number;
  /** 'ok', or why the loudness target was missed */
  note: string;
}

export function measure(ch: Float32Array[], sr: number): Measure {
  const l = loudnessOf(segmentEnergy(ch, sr));
  let peak = 0;
  for (const c of ch) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > peak) peak = a; }
  return { lufs: l.lufs, shortMax: l.shortMax, range: l.range, truePeak: truePeakDb(ch), peak: peak > 0 ? 20 * Math.log10(peak) : -120 };
}

export const formatLabel = (f: ExportFormat, sr: number) => (f.kind === 'mp3' ? `MP3 ${f.kbps} kbps` : `WAV ${f.bits === 32 ? '32-bit float' : `${f.bits}-bit`}`) + `, ${sr / 1000} kHz`;

export async function runExport(job: ExportJob, progress: (what: string, f: number) => void = () => {}, cancelled: () => boolean = () => false): Promise<{ bytes: Uint8Array<ArrayBuffer>; report: ExportReport }> {
  const sr = job.sampleRate;
  progress('Measuring', 0);
  const before = measure(job.channels, sr);
  let out = job.channels;
  let gainDb = 0;
  let note = 'ok';
  if (job.master?.on) {
    progress(`Mastering (${CHARACTERS.find((c) => c.id === job.master!.character)?.name ?? ''})`, 0.1);
    out = masterBuffer(job.channels, sr, job.master).out;
  } else {
    let g = 0;
    if (job.target !== null && before.lufs > -69) g = Math.min(job.target - before.lufs, job.ceiling - before.truePeak);
    else if (before.truePeak > 0) g = -0.3 - before.truePeak; // never write a clipped file
    if (g !== 0) {
      const k = Math.pow(10, g / 20);
      out = job.channels.map((c) => { const o = new Float32Array(c.length); for (let i = 0; i < c.length; i++) o[i] = c[i] * k; return o; });
    }
    gainDb = g;
  }
  if (cancelled()) throw new Error('Cancelled');
  progress('Measuring', 0.5);
  const after = measure(out, sr);
  const target = job.master?.on ? job.master.target : job.target;
  if (target !== null && after.lufs < target - 0.5) note = job.master?.on ? 'The target was not reached under the ceiling.' : 'The target was not reached without passing the peak ceiling. Turn on the mastering assistant (its limiter can reach it).';
  progress('Encoding', 0.6);
  let bytes: Uint8Array<ArrayBuffer>;
  if (job.format.kind === 'mp3') bytes = await encodeMp3(out, sr, job.format.kbps, (f) => progress('Encoding MP3', 0.6 + 0.4 * f), cancelled);
  else bytes = encodeWav(out, sr, job.format.bits);
  if (cancelled()) throw new Error('Cancelled');
  progress('Done', 1);
  return { bytes, report: { before, after, gainDb, mastered: job.master?.on ? job.master.character : null, seconds: (out[0]?.length ?? 0) / sr, sampleRate: sr, format: formatLabel(job.format, sr), bytes: bytes.length, note } };
}

export interface SuggestJob { channels: Float32Array[]; sampleRate: number; character: Character; target: number; ceiling: number; profile: string }

export function runSuggest(job: SuggestJob): AssistantSettings {
  return suggest(job.channels, job.sampleRate, { character: job.character, target: job.target, ceiling: job.ceiling }, job.profile).settings;
}
