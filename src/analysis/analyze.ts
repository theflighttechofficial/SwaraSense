// Orchestrates feature extraction + raga ranking into one serialisable result.
import { extractFeatures, type FeatureOptions, type Features } from './features';
import { rankRagas, type MatchOptions, type MatchResult } from './match';

export interface AnalysisResult {
  features: Features;
  match: MatchResult;
  warnings: string[];
}

export type AnalyzeOptions = FeatureOptions & MatchOptions;

export async function analyzeSamples(x: Float32Array, sr: number, opt: AnalyzeOptions = {}): Promise<AnalysisResult> {
  const features = await extractFeatures(x, sr, opt);
  const match = rankRagas(features, opt);
  const warnings: string[] = [];
  if (features.duration < 8) warnings.push('Short clip: 20–60 seconds of melody gives steadier results.');
  if (features.voicedRatio < 0.25) warnings.push('Little clear melody found. Pick a section where the singer or lead instrument is prominent.');
  if (features.notes.length < 25) warnings.push('Few distinct notes detected, so similar ragas are hard to separate.');
  const top = match.candidates[0];
  if (top && top.prob < 0.25) warnings.push('Low confidence: compare the top candidates, or set Sa manually if you know it.');
  return { features, match, warnings };
}

/** Mix down to mono and resample with an OfflineAudioContext (browser only). */
export async function toMono(buffer: AudioBuffer, targetSr = 16000, start = 0, end = buffer.duration): Promise<{ data: Float32Array; sr: number }> {
  const s0 = Math.max(0, Math.floor(start * buffer.sampleRate));
  const s1 = Math.min(buffer.length, Math.ceil(end * buffer.sampleRate));
  const len = Math.max(1, s1 - s0);
  const mono = new Float32Array(len);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < len; i++) mono[i] += ch[s0 + i] / buffer.numberOfChannels;
  }
  const rates = [targetSr, 22050, 44100];
  for (const sr of rates) {
    try {
      const outLen = Math.ceil((len * sr) / buffer.sampleRate);
      const OAC: typeof OfflineAudioContext = (globalThis as any).OfflineAudioContext || (globalThis as any).webkitOfflineAudioContext;
      const ctx = new OAC(1, outLen, sr);
      const src = ctx.createBuffer(1, len, buffer.sampleRate);
      src.copyToChannel(mono, 0);
      const node = ctx.createBufferSource();
      node.buffer = src;
      node.connect(ctx.destination);
      node.start();
      const out = await ctx.startRendering();
      return { data: out.getChannelData(0).slice(), sr };
    } catch {
      /* try next rate */
    }
  }
  return { data: mono, sr: buffer.sampleRate };
}
