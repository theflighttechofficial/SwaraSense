# CLAUDE.md: SwaraSense 3.0 build rules

Put this file at the repo root, next to `docs/STUDIO_2_ROADMAP.md`. If a `CLAUDE.md` already exists, merge this one into it. Claude Code reads it at the start of every session.

The master plan (Claude Doc) explains the *why*. In this repo the three companion files live in `docs/3.0/`. **PROMPTS.md** has one prompt per phase. **FEATURES.md** has the spec for every feature. **RESEARCH.md** has the sources.

---

## 1. What SwaraSense is

An offline composition studio for Carnatic and South Indian film music (Tamil, Telugu, Malayalam first, then Kannada and Hindi), growing toward world music. It runs on Web (PWA), Windows (Electron) and Android (Capacitor).

The goal is Logic Pro level composing and production, with raga, tala and gamaka intelligence that no other DAW has.

## 2. Invariants: never break these

1. **Offline only.**
   - No network call at runtime, no telemetry and no cloud model.
   - Optional large assets (ML models, sound packs) come in as files the user imports (`.swarapack`, `.swaramodel`). Each is SHA-256 checked, stored in IndexedDB, and can be removed.
   - The app must work fully without them.
2. **Seed reproducibility.**
   - Every composer is a pure function: `(MusicalContext, params, seed, generatorVersion) → result`.
   - Use only `Rng` from `src/generate/rng.ts`. Never call `Math.random()`, `Date.now()` or `performance.now()` inside a composer.
   - Iterate over objects in a fixed order: sort keys, never rely on insertion order across code paths.
3. **Frozen generator versions.**
   - Once a generator version ships, its output for a given seed never changes.
   - To improve a composer, add a new version (`v3`, `v4`…) and keep the old code path. New projects default to the newest version; old projects keep the one saved in them.
   - The existing fingerprint tests (generator v1 is frozen by 104 fingerprints) are the model. Add fingerprint tests for every new version.
4. **Projects store results, not just seeds.**
   - Generated notes are written into the project, so a project plays the same even if a generator changes or an optional ML model is missing.
   - Seeds are stored too, so the user can "regenerate with the same seed".
5. **Backward-compatible project schema.**
   - Bump `SCHEMA` in `src/studio/model.ts` only when a new field is needed. Extend `schemaFor()` so a project that doesn't use the new feature is still saved at the lowest schema.
   - `migrateProject()` stays idempotent and still refuses newer files with a clear message.
   - Add a fixture for each new schema in `tests/fixtures/`. Keep the test that opens `project-1.4.0.swarastudio.json`.
6. **Composition never touches Web Audio.**
   - `src/compose/**` (new) and `src/generate/**` import nothing from `src/engine/**`, `src/studio/engine.ts`, the DOM or React.
   - They must run in a Web Worker and in Vitest under Node.
7. **Audio always comes from SwaraSense's own engines or the user's own samples.**
   - No generative audio models.
   - ML may *analyse* audio (stems, transcription) and *suggest notes*. It never renders the final sound.
8. **One graph for playback and offline render.** Any new DSP (AudioWorklet kernels included) must give the same result live and offline, within the documented tolerance.
9. **No copyrighted melodies.**
   - Never hard-code, sample or train on melodies, lyrics or recordings of film songs.
   - Style profiles describe general traits (tempo range, metre, instrumentation, hook shape). They are never "make it sound like song X".
   - Presets do not use real composers' names. Use descriptive names like "Folk-orchestral 80s", not a person's name.
10. **Licences.**
    - SwaraSense's own code is licensed AGPL-3.0 (see `LICENSE`). No *third-party* GPL/AGPL code in the bundle: dependencies stay permissive (MIT, BSD, Apache-2.0, ISC, OFL) so the project can keep choosing its own licence terms.
    - LGPL only loaded on demand (as already planned for `@breezystack/lamejs`).
    - CC BY-NC data (for example Saraga) only for local evaluation scripts in `tools/`. It is never shipped and never used to train shipped weights.
    - Record every new dependency, model or dataset in the roadmap's licence table.
11. **Dependencies.** The runtime dependency list stays small. A new runtime dependency needs a line in the roadmap saying why, its licence and its size. Prefer writing focused code.

## 3. Code layout (target)

```
src/
  theory/        ragas, swaras, talas, glossary (exists)
  generate/      v1/v2 generator (exists; frozen versions stay here)
  compose/       NEW (Phase 6+), pure, worker-safe
    context.ts       MusicalContext: key/Sa, raga, tala, tempo map, sections, chord track, energy curve, register plan
    chords/          chord track model, raga-aware harmoniser, voicing, Chord ID from MIDI
    composers/       melody, hook, counter, bass, keys, guitar, strings, drums, perc, fills, transitions
    styles/          style profiles (data) + profile schema + validator
    arrange/         section planner, arranger, energy curve, orchestration
    eval/            deterministic scorers (raga fit, hook strength, singability, chord-melody fit…)
    batch.ts         generate N ideas, score, rank
    ml/              optional model adapters (Phase 12 model packs), behind a feature flag
  studio/
    audio/           worklets, stretch, slicing, comping (Phase 9)
    mix/             buses, sends, sidechain, automation (Phase 10)
    master/          mastering assistant, true-peak limiter, MP3 (Phase 11)
    midi/            MIDI in, MPE, MusicXML (Phases 8, 17)
    ui/              React views
tools/           node scripts: evaluation runs, fixture builders (never bundled)
```

## 4. How to work in this repo

- **Before coding a phase:** read its section in `docs/STUDIO_2_ROADMAP.md`, its prompt in PROMPTS.md, and the matching entries in FEATURES.md.
- **Plan first:** write a short plan into the roadmap's progress log as "Phase N: plan". Then build.
- **Small commits**, one feature at a time, each with its tests. Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`).
- **Before calling a phase done, run every check:**
  1. `npx vitest run` passes (no new skips without a written reason).
  2. `npx tsc --noEmit` and `npx oxlint` are clean.
  3. The headless Edge audio and UI checks pass (the existing `selftest*` suites). Add new checks for the phase.
  4. Fingerprint tests for every frozen generator version still pass.
  5. Old fixtures open and play.
  6. Measure the performance budgets below on the dev machine and write the figures in the progress log.
- **Update the docs** in the same change: README feature list, `docs/STUDIO.md` and the roadmap progress log (what was done, test counts, known limitations).
- **Never claim untested work as done.** If something is partly done, say so in the log.

## 5. Tests every phase must add

| Kind | What it proves |
|---|---|
| Unit (Vitest) | Pure functions: theory, composers, scorers, migrations |
| Determinism | Same seed + context + version → identical output (hash of the note list). Different seed → different output |
| Fingerprint | The frozen output hash for a fixed set of seeds per generator version |
| Property | For 200 random seeds: every melody note is in the raga (or marked as an anya swara on purpose), no note outside the instrument range, no overlapping notes on monophonic tracks, sections cover the song |
| Migration | Every older fixture opens, upgrades, saves at the lowest schema and opens again unchanged |
| Audio (headless Edge) | Renders are not silent, have no NaN, stay under the true-peak ceiling, and live and offline match within tolerance |
| UI (headless Edge) | Main flows click through without console errors |
| Performance | Budgets in section 6, logged rather than gating, unless the prompt says gate |

## 6. Performance budgets

Measure on: a dev laptop (Windows, Electron), and a mid-range Android (Snapdragon 7-series class) when one is available. If none is available, write "Android not measured".

| What | Desktop | Android mid-range |
|---|---|---|
| Compose a full 3–4 min song (all tracks), in a worker | ≤ 300 ms | ≤ 1.5 s |
| Generate and score a batch of 12 ideas | ≤ 2 s | ≤ 8 s |
| Regenerate one track | ≤ 100 ms | ≤ 400 ms |
| UI main thread: no task longer than | 50 ms | 50 ms |
| Live playback: tracks before dropouts | 48 tracks, 32 with inserts | 16 tracks, 8 with inserts |
| Offline render of the 1.4 fixture (119 s) | ≤ 30 s | ≤ 120 s |
| App memory without ML models | ≤ 500 MB | ≤ 300 MB |
| Optional model pack loaded | ≤ +600 MB | not offered on < 6 GB RAM devices |
| Main JS bundle (gzip) | +≤ 150 KB per phase; workers and models load on demand | same |

## 7. Style for user-facing text

Plain words. Explain any raga or theory term in a tooltip from `src/theory/glossary.ts`. The app works in English, and the swara scripts (Tamil, Telugu, Kannada, Malayalam, Hindi) stay as they are.

## 8. Things Claude Code must ask the developer about first

- Adding any runtime dependency, model, dataset or font.
- Raising a project schema number.
- Changing a frozen generator version's output.
- Anything that sends data off the device.
- Deleting or renaming user-visible features.
