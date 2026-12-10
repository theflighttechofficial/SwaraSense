// Minimal ZIP reader for sound packs: stored and deflate entries (deflate through the platform's DecompressionStream),
// CRC-checked so a damaged download is reported instead of installed. ZIP64 archives are refused.
import { crc32 } from './zip';

export interface ZipEntry { name: string; data: Uint8Array }

const MAX_TOTAL = 2 * 1024 * 1024 * 1024;

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('This device cannot unpack compressed archives; use an uncompressed (stored) ZIP.');
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Read every file in a ZIP archive. Throws a readable error for archives it cannot read or that fail their checksums. */
export async function readZip(bytes: Uint8Array): Promise<ZipEntry[]> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a ZIP archive.');
  const count = dv.getUint16(eocd + 10, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new Error('ZIP64 archives are not supported.');
  const out: ZipEntry[] = [];
  const dec = new TextDecoder();
  let at = cdOffset;
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || dv.getUint32(at, true) !== 0x02014b50) throw new Error('The ZIP directory is damaged.');
    const method = dv.getUint16(at + 10, true);
    const crc = dv.getUint32(at + 16, true);
    const csize = dv.getUint32(at + 20, true);
    const usize = dv.getUint32(at + 24, true);
    const nlen = dv.getUint16(at + 28, true), xlen = dv.getUint16(at + 30, true), clen = dv.getUint16(at + 32, true);
    const local = dv.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nlen)).split('\\').join('/');
    at += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    if (local + 30 > bytes.length || dv.getUint32(local, true) !== 0x04034b50) throw new Error(`The ZIP entry ${name} is damaged.`);
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    if (start + csize > bytes.length) throw new Error(`The ZIP entry ${name} is cut short.`);
    total += usize;
    if (total > MAX_TOTAL) throw new Error('The archive is too large to unpack.');
    const raw = bytes.subarray(start, start + csize);
    let data: Uint8Array;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw);
    else throw new Error(`The ZIP entry ${name} uses an unsupported compression method (${method}).`);
    if (data.length !== usize || crc32(data) !== crc) throw new Error(`The ZIP entry ${name} failed its checksum (damaged file).`);
    out.push({ name, data });
  }
  return out;
}
