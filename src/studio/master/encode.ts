// 3.0 (Phase 11): file encoders for export, free of Web Audio and the DOM so they run in the export worker.
// WAV: 16-bit (TPDF dither), 24-bit PCM, or 32-bit float. MP3: LAME (the LGPL @breezystack/lamejs port), loaded on
// demand as its own chunk the first time someone exports an MP3.

export type WavBits = 16 | 24 | 32;

/** Encode up to two channels as WAV: PCM for 16/24-bit, IEEE float (format 3, with a fact chunk) for 32-bit. */
export function encodeWav(channels: Float32Array[], sampleRate: number, bits: WavBits = 24, gain = 1): Uint8Array<ArrayBuffer> {
  const ch = Math.max(1, Math.min(2, channels.length));
  const len = channels[0]?.length ?? 0;
  const float = bits === 32;
  const bps = bits / 8;
  const dataBytes = len * ch * bps;
  const fmtSize = float ? 18 : 16;
  const header = 12 + 8 + fmtSize + (float ? 12 : 0) + 8;
  const ab = new ArrayBuffer(header + dataBytes);
  const v = new DataView(ab);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  let o = 0;
  str(o, 'RIFF'); v.setUint32(o + 4, header - 8 + dataBytes, true); str(o + 8, 'WAVE'); o += 12;
  str(o, 'fmt '); v.setUint32(o + 4, fmtSize, true); o += 8;
  v.setUint16(o, float ? 3 : 1, true); v.setUint16(o + 2, ch, true); v.setUint32(o + 4, sampleRate, true);
  v.setUint32(o + 8, sampleRate * ch * bps, true); v.setUint16(o + 12, ch * bps, true); v.setUint16(o + 14, bits, true);
  if (float) v.setUint16(o + 16, 0, true);
  o += fmtSize;
  if (float) { str(o, 'fact'); v.setUint32(o + 4, 4, true); v.setUint32(o + 8, len, true); o += 12; }
  str(o, 'data'); v.setUint32(o + 4, dataBytes, true); o += 8;
  if (float) {
    // the data starts at byte 58, not a multiple of 4, so the samples go through the DataView
    for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) { v.setFloat32(o, channels[c][i] * gain, true); o += 4; }
    return new Uint8Array(ab);
  }
  const max = bits === 24 ? 8388607 : 32767;
  const lsb = 1 / max;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < ch; c++) {
      let s = channels[c][i] * gain;
      if (bits === 16) s += (Math.random() - Math.random()) * lsb;
      s = s > 1 ? 1 : s < -1 ? -1 : s;
      const q = Math.round(s * max);
      if (bits === 24) { v.setUint8(o, q & 255); v.setUint8(o + 1, (q >> 8) & 255); v.setUint8(o + 2, (q >> 16) & 255); }
      else v.setInt16(o, q, true);
      o += bps;
    }
  }
  return new Uint8Array(ab);
}

/** Sample rates an MP3 (MPEG-1 layer III) can carry at full bandwidth. */
export const MP3_RATES = [32000, 44100, 48000];
export const MP3_KBPS = [128, 192, 256, 320] as const;

/**
 * Encode to MP3 with LAME, in 1152-sample frames. `onProgress` gets 0..1; `cancelled` is polled between chunks.
 * The decoded file is longer than the input by LAME's encoder delay and frame padding (under 2,500 samples).
 */
export async function encodeMp3(channels: Float32Array[], sampleRate: number, kbps: number, onProgress?: (f: number) => void, cancelled?: () => boolean): Promise<Uint8Array<ArrayBuffer>> {
  if (!MP3_RATES.includes(sampleRate)) throw new Error(`MP3 needs a 32, 44.1 or 48 kHz sample rate (this export is ${sampleRate / 1000} kHz).`);
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const ch = Math.max(1, Math.min(2, channels.length));
  const enc = new Mp3Encoder(ch, sampleRate, kbps);
  const len = channels[0]?.length ?? 0;
  const parts: Uint8Array[] = [];
  const toI16 = (src: Float32Array, a: number, b: number) => {
    const o = new Int16Array(b - a);
    for (let i = a; i < b; i++) {
      // TPDF dither to 16-bit, as for 16-bit WAV
      let s = src[i] + (Math.random() - Math.random()) / 32767;
      s = s > 1 ? 1 : s < -1 ? -1 : s;
      o[i - a] = Math.round(s * 32767);
    }
    return o;
  };
  const block = 1152 * 64;
  for (let a = 0; a < len; a += block) {
    if (cancelled?.()) throw new Error('Cancelled');
    const b = Math.min(len, a + block);
    const l = toI16(channels[0], a, b);
    const out = ch === 2 ? enc.encodeBuffer(l, toI16(channels[1], a, b)) : enc.encodeBuffer(l);
    if (out.length) parts.push(out.slice());
    onProgress?.(b / len);
  }
  const tail = enc.flush();
  if (tail.length) parts.push(tail.slice());
  const total = parts.reduce((n, p) => n + p.length, 0);
  const res = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { res.set(p, o); o += p.length; }
  return res;
}
