// Apply Flex-Pitch edits to a clip: one pitch track from the mono mix, the edit curve, and TD-PSOLA per channel (the
// shifter auto-tune uses). PSOLA changes pitch per pitch period and keeps a voice's formants, which a per-note,
// per-frame edit of a single voice needs; Signalsmith Stretch does the whole-clip shifts and tempo follow.
import { detectPitch, psola } from '../tune';
import { flexCurve, type FlexEdit } from './flex';

type Yield = () => Promise<void>;

export async function applyFlexNotes(channels: Float32Array[], sr: number, edits: FlexEdit[], yieldFn: Yield = async () => {}): Promise<Float32Array[]> {
  const n = channels[0]?.length ?? 0;
  const mono = new Float32Array(n);
  for (const c of channels) for (let i = 0; i < n; i++) mono[i] += c[i] / channels.length;
  const track = await detectPitch(mono, sr, yieldFn);
  const semis = flexCurve(track, edits);
  const out: Float32Array[] = [];
  for (const c of channels) out.push(await psola(c, sr, track, semis, yieldFn));
  return out;
}
