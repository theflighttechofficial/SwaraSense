// WAV reader for the sampler. Decodes PCM (8, 16, 24, 32-bit) and IEEE float (32, 64-bit) files, plain or
// WAVE_FORMAT_EXTENSIBLE, at their own sample rate (the browser's decoder would resample to the context rate), and reads
// the "smpl" chunk that sample editors write: the MIDI root note, its fine tuning and the sustain loop.

export interface WavData {
  sampleRate: number;
  channels: Float32Array[];
  frames: number;
  bits: number;
  float: boolean;
  /** "smpl" chunk: MIDI unity note, fine tuning in cents, first sustain loop in frames (end exclusive) */
  root?: number;
  fine?: number;
  loop?: { start: number; end: number };
}

const tag = (dv: DataView, at: number) => String.fromCharCode(dv.getUint8(at), dv.getUint8(at + 1), dv.getUint8(at + 2), dv.getUint8(at + 3));

/** True when the bytes start like a RIFF/WAVE file. */
export function isWav(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return tag(dv, 0) === 'RIFF' && tag(dv, 8) === 'WAVE';
}

/** Decode a WAV file. Throws with a readable message for files it cannot read. */
export function parseWav(bytes: Uint8Array): WavData {
  if (!isWav(bytes)) throw new Error('Not a WAV file.');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fmt: { format: number; channels: number; rate: number; align: number; bits: number } | null = null;
  let data: { at: number; len: number } | null = null;
  let smpl: { root: number; fine: number; loop?: { start: number; end: number } } | null = null;
  let at = 12;
  while (at + 8 <= bytes.length) {
    const id = tag(dv, at);
    const len = dv.getUint32(at + 4, true);
    const body = at + 8;
    const end = Math.min(bytes.length, body + len);
    if (id === 'fmt ' && len >= 16) {
      let format = dv.getUint16(body, true);
      // WAVE_FORMAT_EXTENSIBLE: the real format code is the first two bytes of the sub-format GUID
      if (format === 0xfffe && len >= 26) format = dv.getUint16(body + 24, true);
      fmt = { format, channels: dv.getUint16(body + 2, true), rate: dv.getUint32(body + 4, true), align: dv.getUint16(body + 12, true), bits: dv.getUint16(body + 14, true) };
    } else if (id === 'data') {
      data = { at: body, len: end - body };
    } else if (id === 'smpl' && len >= 36) {
      const root = dv.getUint32(body + 12, true);
      const fraction = dv.getUint32(body + 16, true);
      const loops = dv.getUint32(body + 28, true);
      smpl = { root: Math.min(127, root), fine: Math.round((fraction / 0x100000000) * 100) };
      if (loops > 0 && len >= 36 + 24) {
        const s = dv.getUint32(body + 36 + 8, true), e = dv.getUint32(body + 36 + 12, true);
        if (e > s) smpl.loop = { start: s, end: e + 1 }; // the chunk stores the last frame of the loop
      }
    }
    at = body + len + (len & 1); // chunks are padded to an even length
  }
  if (!fmt) throw new Error('This WAV file has no format chunk.');
  if (!data) throw new Error('This WAV file has no audio data.');
  const { format, channels: nch, rate, bits } = fmt;
  const float = format === 3;
  if (format !== 1 && format !== 3) throw new Error(`Unsupported WAV encoding (format ${format}); use PCM or float WAV.`);
  if (!nch || !rate) throw new Error('This WAV file has no channels or no sample rate.');
  const bps = bits / 8;
  if (float ? bits !== 32 && bits !== 64 : ![8, 16, 24, 32].includes(bits)) throw new Error(`Unsupported WAV bit depth (${bits}).`);
  const align = fmt.align || nch * bps;
  const frames = Math.floor(data.len / align);
  const channels = Array.from({ length: nch }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    const base = data.at + i * align;
    for (let c = 0; c < nch; c++) {
      const o = base + c * bps;
      let v: number;
      if (float) v = bits === 32 ? dv.getFloat32(o, true) : dv.getFloat64(o, true);
      else if (bits === 8) v = (dv.getUint8(o) - 128) / 128;
      else if (bits === 16) v = dv.getInt16(o, true) / 32768;
      else if (bits === 24) { const x = dv.getUint8(o) | (dv.getUint8(o + 1) << 8) | (dv.getInt8(o + 2) << 16); v = x / 8388608; }
      else v = dv.getInt32(o, true) / 2147483648;
      channels[c][i] = v;
    }
  }
  const out: WavData = { sampleRate: rate, channels, frames, bits, float };
  if (smpl) {
    out.root = smpl.root;
    if (smpl.fine) out.fine = smpl.fine;
    if (smpl.loop && smpl.loop.end <= frames) out.loop = smpl.loop;
  }
  return out;
}

/** A minimal 16-bit or float WAV writer with an optional "smpl" chunk (tests, sample packs and the sample editor's export). */
export function writeWav(channels: Float32Array[], sampleRate: number, opts: { float?: boolean; root?: number; loop?: { start: number; end: number } } = {}): Uint8Array {
  const nch = channels.length, frames = channels[0]?.length ?? 0;
  const bits = opts.float ? 32 : 16, bps = bits / 8;
  const dataLen = frames * nch * bps;
  const smplLen = opts.root !== undefined || opts.loop ? 36 + (opts.loop ? 24 : 0) : 0;
  const total = 12 + 24 + 8 + dataLen + (dataLen & 1) + (smplLen ? 8 + smplLen : 0);
  const buf = new Uint8Array(total);
  const dv = new DataView(buf.buffer);
  const put = (at: number, s: string) => { for (let i = 0; i < 4; i++) dv.setUint8(at + i, s.charCodeAt(i)); };
  put(0, 'RIFF'); dv.setUint32(4, total - 8, true); put(8, 'WAVE');
  put(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, opts.float ? 3 : 1, true); dv.setUint16(22, nch, true);
  dv.setUint32(24, sampleRate, true); dv.setUint32(28, sampleRate * nch * bps, true); dv.setUint16(32, nch * bps, true); dv.setUint16(34, bits, true);
  put(36, 'data'); dv.setUint32(40, dataLen, true);
  let o = 44;
  for (let i = 0; i < frames; i++) for (let c = 0; c < nch; c++) {
    const v = Math.max(-1, Math.min(1, channels[c][i]));
    if (opts.float) dv.setFloat32(o, channels[c][i], true); else dv.setInt16(o, Math.round(v < 0 ? v * 32768 : v * 32767), true);
    o += bps;
  }
  o += dataLen & 1;
  if (smplLen) {
    put(o, 'smpl'); dv.setUint32(o + 4, smplLen, true);
    const b = o + 8;
    dv.setUint32(b + 8, Math.round(1e9 / sampleRate), true);
    dv.setUint32(b + 12, opts.root ?? 60, true);
    dv.setUint32(b + 28, opts.loop ? 1 : 0, true);
    if (opts.loop) { dv.setUint32(b + 36 + 8, opts.loop.start, true); dv.setUint32(b + 36 + 12, opts.loop.end - 1, true); }
  }
  return buf;
}
