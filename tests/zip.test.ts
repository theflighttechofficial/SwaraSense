import { expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipFiles } from '../src/platform/zip';

// Python's zipfile module is the independent validator; works with python3 (Linux/macOS) or python (Windows).
function python(): string | null {
  for (const cmd of ['python3', 'python']) {
    try { execFileSync(cmd, ['--version'], { stdio: 'ignore' }); return cmd; } catch { /* try next */ }
  }
  return null;
}
const py = python();

it.skipIf(!py)('writes a valid zip', async () => {
  const z = await zipFiles([{ name: 'a.wav', data: new Blob([new Uint8Array([1, 2, 3, 4, 5])]) }, { name: 'தமிழ்.mid', data: new Blob(['hello']) }]);
  const file = join(tmpdir(), `swarasense-test-${process.pid}.zip`);
  writeFileSync(file, new Uint8Array(await z.arrayBuffer()));
  const script = 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip());print([ (i.filename,i.file_size) for i in z.infolist()])';
  const out = execFileSync(py!, ['-c', script, file], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }).toString('utf8');
  expect(out).toContain('None');
  expect(out).toContain("('a.wav', 5)");
});
