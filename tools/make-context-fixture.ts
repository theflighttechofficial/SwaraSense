// Writes tests/fixtures/project-3.0-context.swarastudio.json: a Studio project made from a generated song, carrying a
// MusicalContext in compose.context (schema 2, no sampler). Run once: node tools/run.mjs tools/make-context-fixture.ts
// The fixture is committed; rerunning it gives new random ids, so only rerun it on purpose.
import { writeFileSync } from 'node:fs';
import { generateSong, paramsForStyle } from '../src/generate/arrange';
import { projectFromSong } from '../src/studio/fromSong';
import { projectFile } from '../src/studio/model';

export function main(): void {
  const params = { ...paramsForStyle('kuthu', { ragaId: 'mohanam', seed: 4242, tonicPc: 2 }), structure: 'short' as const };
  const project = projectFromSong(generateSong(params), params);
  project.name = '3.0 context fixture (kuthu in Mohanam)';
  // fixed timestamps so the file does not record when it was made
  project.createdAt = project.updatedAt = 1765670400000;
  const text = projectFile(project).replace(/"savedAt":"[^"]*"/, '"savedAt":"2026-12-14T00:00:00.000Z"');
  writeFileSync('tests/fixtures/project-3.0-context.swarastudio.json', `${JSON.stringify(JSON.parse(text), null, 1)}\n`);
  console.log(`wrote tests/fixtures/project-3.0-context.swarastudio.json (${project.tracks.length} tracks, ${(project.compose?.context as { sections: unknown[] } | undefined)?.sections.length ?? 0} sections)`);
}
