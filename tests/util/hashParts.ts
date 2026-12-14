// Stable hash of a list of notes, for determinism and fingerprint tests (CLAUDE.md §5).
//
// A note is hashed by its start, length, pitch, velocity and gamaka (`g` in generator notes, `gamaka` if a
// later model names it that). Numbers are written with their shortest round-trip form (`String(n)`), so two
// note lists hash the same only when every value is bit-for-bit equal. Gamaka keys are sorted, so the hash
// does not depend on the order in which an object's keys were created.

export interface HashableNote {
  t: number;
  d: number;
  p: number;
  v: number;
  g?: object;
  gamaka?: object;
}

function canon(x: unknown): string {
  if (x === undefined) return '';
  if (x === null || typeof x !== 'object') return typeof x === 'number' ? String(x) : JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(canon).join(',')}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${k}:${canon(o[k])}`).join(',')}}`;
}

/** cyrb53: a fast 53-bit string hash. Not cryptographic; collisions between test outputs are negligible. */
function cyrb53(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/** The canonical text a note list hashes from (useful when a hash test fails and the difference is wanted). */
export function canonNotes(notes: readonly HashableNote[]): string {
  return notes.map((n) => `${n.t}|${n.d}|${n.p}|${n.v}|${canon(n.g ?? n.gamaka)}`).join(';');
}

/** Hash one note list. Order matters: the same notes in another order are a different part. */
export function hashNotes(notes: readonly HashableNote[]): string {
  return cyrb53(canonNotes(notes));
}

/** Hash several named parts together, in sorted name order. */
export function hashParts(parts: Readonly<Record<string, readonly HashableNote[]>>): string {
  return cyrb53(Object.keys(parts).sort().map((k) => `${k}=${hashNotes(parts[k])}`).join('\n'));
}
