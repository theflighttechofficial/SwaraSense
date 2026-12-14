// Determinism of the generator, measured with the shared note hash (CLAUDE.md §5).
import { describe, expect, it } from 'vitest';
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import type { Song } from '../src/generate/types';
import { hashNotes, hashParts } from './util/hashParts';

const partsOf = (s: Song) => {
  const parts: Record<string, Song['tracks'][number]['notes']> = {};
  for (const t of s.tracks) parts[t.id] = t.notes;
  return parts;
};

describe('note hash helper', () => {
  it('is stable, order-sensitive and ignores gamaka key order', () => {
    const a = [{ t: 0, d: 1, p: 4, v: 0.8, g: { kind: 'slide', ref: 2 } }, { t: 1, d: 0.5, p: 7, v: 0.6 }];
    const b = [{ t: 0, d: 1, p: 4, v: 0.8, g: { ref: 2, kind: 'slide' } }, { t: 1, d: 0.5, p: 7, v: 0.6 }];
    expect(hashNotes(a)).toBe(hashNotes(b));
    expect(hashNotes(a)).not.toBe(hashNotes([a[1], a[0]]));
    expect(hashNotes(a)).not.toBe(hashNotes([{ ...a[0], v: 0.8000001 }, a[1]]));
    expect(hashParts({ x: a, y: [] })).toBe(hashParts({ y: [], x: a }));
  });
});

describe('generateSong determinism', () => {
  it('gives identical note hashes for the same seed and settings', () => {
    for (const style of ['film80s', 'kuthu', 'classical'] as const) {
      const p = paramsForStyle(style, { ragaId: 'kalyani', seed: 1234 });
      const a = generateSong(p), b = generateSong(p);
      expect(hashParts(partsOf(a)), style).toBe(hashParts(partsOf(b)));
      expect(JSON.stringify(a.hits)).toBe(JSON.stringify(b.hits));
    }
  });

  it('gives a different lead for a different seed', () => {
    const p = paramsForStyle('film80s', { ragaId: 'kalyani', seed: 1234 });
    const lead = (s: Song) => s.tracks.find((t) => t.id === 'lead')!.notes;
    expect(hashNotes(lead(generateSong(p)))).not.toBe(hashNotes(lead(generateSong({ ...p, seed: 1235 }))));
  });
});
