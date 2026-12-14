// Import boundaries for composition code (CLAUDE.md invariant 6).
//
// src/generate/** and src/compose/** must run in a Web Worker and under Node, so neither they nor anything they
// import (followed through the whole import graph) may reach the audio engine, React or the DOM. Composers must
// also stay reproducible from their seed, so src/compose/** may not read clocks or Math.random (invariant 2).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const SRC = join(ROOT, 'src');
const ROOTS = ['src/generate', 'src/compose'];

/** Packages that need a browser page or React. */
const FORBIDDEN_PACKAGES = ['react', 'react-dom', 'lucide-react', 'zustand', '@capacitor/'];
/** Source paths (relative to the repo, forward slashes) that use Web Audio, the DOM or React. */
const FORBIDDEN_PATHS = [/^src\/engine\//, /^src\/studio\/engine\.ts$/, /^src\/studio\/ui\//, /^src\/ui\//, /^src\/state\//, /^src\/platform\//, /\.tsx$/];
/** Globals that only exist in a browser page or on the audio side. */
const DOM_GLOBALS = /\b(window|document|navigator|localStorage|sessionStorage|indexedDB|AudioContext|OfflineAudioContext|webkitAudioContext|AudioWorkletNode|AudioBuffer|requestAnimationFrame)\b/;
/** Non-reproducible sources, banned in src/compose (composers take an Rng). */
const CLOCKS = /\b(Math\.random|Date\.now|performance\.now|crypto\.getRandomValues)\b|\bnew Date\(\s*\)/;
/**
 * Known uses in src/generate that are not composer code, kept as they are because changing them would change
 * app behaviour (Phase 0 is guardrails only). Each entry is `file: reason`.
 */
const GENERATE_CLOCK_ALLOW: Record<string, string> = {
  'src/generate/rng.ts': 'randomSeed() picks a fresh seed for the UI; composers receive the seed, never call this',
  'src/generate/tamil.ts': 'newBlock() makes a unique id for a Tamil-studio UI block, not musical output',
};

const rel = (abs: string) => relative(ROOT, abs).split('\\').join('/');

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

/** Removes comments and string/template contents so the global and clock scans only see code. */
function codeOnly(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1')
    .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g, '""');
}

function specifiers(src: string): string[] {
  const out: string[] = [];
  const res = [
    /\b(?:import|export)\s+(?:type\s+)?[^'";]*?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bnew\s+URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g,
  ];
  for (const re of res) for (const m of src.matchAll(re)) out.push(m[1]);
  return out;
}

function resolveLocal(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec.replace(/\?.*$/, ''));
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

interface Problem { file: string; via: string[]; what: string }

/** Follows the import graph from `start`, reporting forbidden packages, paths and unresolved local imports. */
function scanGraph(start: string[]): { files: Set<string>; problems: Problem[] } {
  const files = new Set<string>();
  const problems: Problem[] = [];
  const queue: { file: string; via: string[] }[] = start.map((f) => ({ file: f, via: [] }));
  while (queue.length) {
    const { file, via } = queue.shift()!;
    if (files.has(file)) continue;
    files.add(file);
    const r = rel(file);
    if (FORBIDDEN_PATHS.some((re) => re.test(r))) { problems.push({ file: r, via, what: 'forbidden module' }); continue; }
    for (const spec of specifiers(readFileSync(file, 'utf8'))) {
      if (spec.startsWith('.') || spec.startsWith('/')) {
        const target = resolveLocal(file, spec);
        if (!target) { problems.push({ file: r, via, what: `unresolved import ${spec}` }); continue; }
        if (!target.startsWith(SRC)) continue; // JSON data outside src is fine
        queue.push({ file: target, via: [...via, r] });
      } else if (FORBIDDEN_PACKAGES.some((p) => spec === p || spec.startsWith(p.endsWith('/') ? p : `${p}/`))) {
        problems.push({ file: r, via, what: `imports package ${spec}` });
      }
    }
  }
  return { files, problems };
}

const show = (ps: Problem[]) => ps.map((p) => `${p.file}: ${p.what}${p.via.length ? ` (via ${p.via.join(' -> ')})` : ''}`);

describe('composition import boundaries', () => {
  const entry = ROOTS.flatMap((d) => walk(join(ROOT, d)));
  const graph = scanGraph(entry);

  it('finds the generator (and src/compose once it exists)', () => {
    expect(entry.some((f) => rel(f) === 'src/generate/arrange.ts')).toBe(true);
    // a missing src/compose folder is fine: walk() returns nothing for it
    expect(walk(join(ROOT, 'src/compose-does-not-exist'))).toEqual([]);
  });

  it('never reaches the audio engine, the UI, React or the DOM through any import', () => {
    expect(show(graph.problems)).toEqual([]);
  });

  it('uses no browser-only globals anywhere in that import graph', () => {
    const bad: string[] = [];
    for (const f of [...graph.files].sort()) {
      const lines = codeOnly(readFileSync(f, 'utf8')).split('\n');
      lines.forEach((l, i) => { const m = DOM_GLOBALS.exec(l); if (m) bad.push(`${rel(f)}:${i + 1} uses ${m[1]}`); });
    }
    expect(bad).toEqual([]);
  });

  it('reads no clock or Math.random in composer code', () => {
    const bad: string[] = [];
    for (const f of entry) {
      const r = rel(f);
      if (r.startsWith('src/generate/') && GENERATE_CLOCK_ALLOW[r]) continue;
      const lines = codeOnly(readFileSync(f, 'utf8')).split('\n');
      lines.forEach((l, i) => { const m = CLOCKS.exec(l); if (m) bad.push(`${r}:${i + 1} uses ${m[0]}`); });
    }
    expect(bad).toEqual([]);
  });

  it('keeps the src/generate clock allow-list honest (every entry still needs its exemption)', () => {
    for (const r of Object.keys(GENERATE_CLOCK_ALLOW)) {
      const p = join(ROOT, r);
      expect(existsSync(p), r).toBe(true);
      expect(CLOCKS.test(codeOnly(readFileSync(p, 'utf8'))), r).toBe(true);
    }
  });

  it('catches a forbidden import when one is planted (self-check of the scanner)', () => {
    expect(specifiers(`import { a } from '../engine/voices';\nimport type { B } from "react";\nconst w = import('./x');`))
      .toEqual(['../engine/voices', 'react', './x']);
    expect(FORBIDDEN_PATHS.some((re) => re.test('src/studio/engine.ts'))).toBe(true);
    expect(FORBIDDEN_PATHS.some((re) => re.test('src/studio/tempo.ts'))).toBe(false);
    expect(DOM_GLOBALS.test(codeOnly('// window is mentioned in a comment\nconst s = "document";'))).toBe(false);
    expect(DOM_GLOBALS.test(codeOnly('const ctx = new AudioContext();'))).toBe(true);
    expect(CLOCKS.test(codeOnly('const r = Math.random();'))).toBe(true);
  });
});
