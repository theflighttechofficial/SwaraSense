// Runs a TypeScript tool script under Node through Vite's module runner, so tools can import src/ directly
// with no extra dependency (no tsx). Vite is already a dev dependency.
// Usage: node tools/run.mjs tools/bench.ts [args...]
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runnerImport } from 'vite';

const script = process.argv[2];
if (!script) {
  console.error('Usage: node tools/run.mjs <script.ts> [args...]');
  process.exit(2);
}
// the tool sees its own arguments from argv[2] on, as it would when run directly
process.argv.splice(1, 1);
const { module } = await runnerImport(pathToFileURL(resolve(script)).href, { logLevel: 'error', configFile: false });
if (typeof module.main === 'function') await module.main(process.argv.slice(2));
