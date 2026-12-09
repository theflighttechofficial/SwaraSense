# SwaraSense 2.0 Professional Studio: audit, architecture and progress

This is the working document for the 2.0 upgrade of the Studio tab. It records what was found in 1.4.0,
the architecture chosen for 2.0, and what each phase actually delivered, including tests run and what is still missing.
A feature appears under "Implemented" only after it has been built and exercised. Everything else is listed under
"Remaining".

---

## Phase 1: audit of SwaraSense 1.4.0

### 1.1 Working modules

| Area | Files | State in 1.4.0 |
|---|---|---|
| App shell | `src/App.tsx`, `src/state/store.ts`, `src/ui/*` | Identify, Create, Compose, Tamil 2020s, Studio, Ragas, Live, Practice and Settings tabs. One Zustand store persisted to localStorage. |
| Raga theory | `src/theory/ragas.ts`, `swaras.ts`, `feel.ts`, `songs.ts` | 137 ragas (72 melakartas plus janyas) with arohanam/avarohanam, vakra flags, nyasa notes, gamaka notes, phrases, moods and graha bhedam. Seven swara scripts. |
| Song generator | `src/generate/*` | Raga grammar walker (`grammar.ts`), contour-based melody, sangati variation, alapana, kalpanaswaram, tihai (`melody.ts`), raga-only chords (`harmony.ts`), tala-aware percussion for 18 kits (`rhythm.ts`), 26 style presets (`styles.ts`), section planning and drops/rap sections (`arrange.ts`), gamaka assignment and pitch curves (`gamaka.ts`). One algorithm parameterised by style. |
| Synth voices | `src/engine/voices.ts`, `drums.ts`, `tanpura.ts` | 21 melodic instruments and about 50 percussion strokes, all built from oscillators, noise and filters. Each note creates its own node graph. No samples. |
| Song player | `src/engine/graph.ts`, `player.ts`, `render.ts` | Five fixed tracks plus percussion and drone, used by Create/Compose/Tamil. |
| Studio model | `src/studio/model.ts` | Schema 1: tracks (instrument/drums/audio), regions with notes, hits or one audio clip, per-track mix, volume/pan automation, markers, loop, master EQ/comp/limiter. |
| Studio engine | `src/studio/engine.ts`, `compile.ts` | Look-ahead scheduler (25 ms tick, 250 ms horizon), one graph builder for playback and offline export, fixed reverb and delay aux, metering, recording through MediaRecorder with count-in and latency offset. |
| Editing | `src/studio/edit.ts`, `store.ts`, `ui/PianoRoll.tsx`, `ui/Timeline.tsx` | Undo/redo snapshots, region move/trim/split/duplicate, piano roll with raga snap, quantize, humanize, chords, swara typing, drum step grid, audio clip gain/fades/offset. |
| Export | `src/studio/exporter.ts`, `ui/ExportPanel.tsx` | WAV 16/24-bit with BS.1770 loudness measurement, stems zip, MIDI type 1 export and import, project files with embedded audio. |
| Assistant | `src/studio/assistant.ts` | Regular-expression keyword tables that map a sentence to generator settings. |

### 1.2 Reusable systems

- Raga grammar (`Grammar`, `Walker`), phrase parsing (`parseNotation`), gamaka curves (`gamakaCurve`), raga chord candidates (`chordCandidates`): reused by the 2.0 composers for raga-aware melody and harmony.
- Tala definitions and the Carnatic/film percussion patterns (`TALAS`, `percCycle`): reused by the drum composer for South Indian kits.
- `Rng` (seeded mulberry32): every 2.0 composer is deterministic from a seed.
- Look-ahead scheduler and the "one graph for live and offline" design: kept; the graph builder is extended rather than replaced.
- BS.1770 loudness, WAV encoder, MIDI writer/reader, zip writer, IndexedDB clip store, undo store: kept and extended.
- Legacy voices and strokes: kept as the "Classic" engine so 1.4.0 projects sound the same after the upgrade.

### 1.3 The eight known limitations, checked against the source

| # | Limitation | Evidence in 1.4.0 source |
|---|---|---|
| 1 | Synthesised instruments only | `voices.ts` builds every voice from `OscillatorNode`/noise; `decodeAudioData` is only used for recorded clips and analysis. |
| 2 | Default input only | `StudioView.tsx:100` calls `startRecording` without a `deviceId`; no device list exists. |
| 3 | No gamaka editing | `PianoRoll.tsx` only displays `n.g` (a "~" badge); gamakas come from the generator. |
| 4 | Automation is volume and pan only | `model.ts:70` `automation: { volume; pan }`. |
| 5 | No groups or extra buses | `engine.ts` has one fixed reverb return and one delay return; no bus model. |
| 6 | No tempo or meter changes | `Project.bpm` and `Project.timeSig` are single values; all timing is `beat * 60 / bpm`. |
| 7 | No time-stretch or pitch-shift | The audio editor only has gain, fades, offset and normalise. |
| 8 | No MP3 export | No encoder in the code base. |

Also missing: Web MIDI input (no `requestMIDIAccess`), AudioWorklet DSP (none), MIDI CC/pitch bend data, sample import.

### 1.4 Performance bottlenecks

- Every synthesised note builds 3 to 10 nodes (oscillators, filters, envelopes, vibrato LFO). Dense arrangements create thousands of short-lived nodes per minute, which is the main CPU cost. There is no polyphony limit.
- `scheduleStudioEvent` looks the track up with `Array.find` for every event.
- `levels()` allocates a new buffer on every animation frame.
- The piano roll draws one DOM element per note.
- Stems are rendered one track at a time with a full graph each; memory grows with track count.

### 1.5 Architectural changes required

1. A patch-based instrument layer (engine plus parameters) between the scheduler and the sound generators.
2. Physically modelled and synthesised instruments rendered into sample buffers, played by a real sampler (zones, velocity layers, round robin), so factory instruments, imported samples and sample packs share one playback path. Note on/off becomes one buffer source and one envelope, which also removes the node-churn bottleneck.
3. A tempo map and meter map used by every beat/second conversion (scheduler, recording, export, MIDI).
4. A routing model: insert racks, aux and group buses, sends, sidechain, freezing.
5. A parameter registry so any automatable parameter can be automated, recorded and played back.
6. AudioWorklet processors for DSP that built-in nodes cannot do correctly (gates, sidechain compression, look-ahead limiting, bit crushing, frequency shifting).
7. A composition engine with a shared musical context and specialised composers, separate from the 1.4.0 generator, which stays in place for Create, Compose and Tamil 2020s.
8. Schema 2 with a migration from schema 1, tested against a real 1.4.0 project file (`tests/fixtures/project-1.4.0.swarastudio.json`).

### 1.6 Dependencies and licensing

| Need | Decision | Licence and reasoning |
|---|---|---|
| MP3 encoding | `@breezystack/lamejs` (LAME port), loaded on demand as a separate chunk | LGPL-3.0. Writing a correct MP3 encoder (psychoacoustic model, Huffman tables, bit reservoir) is out of scope. Every open-source MP3 encoder derives from LAME or shine (both LGPL). The library stays a separately loaded, replaceable file and its licence is shipped with the app. MP3 patents expired in 2017. |
| Time-stretch and pitch-shift | Own phase vocoder with phase locking and transient handling (`src/studio/audio/stretch.ts`) | No dependency. Rubber Band is GPL/commercial and SoundTouch is LGPL; Signalsmith Stretch (MIT) is a possible future upgrade. |
| Sample libraries | None shipped | No licensed sample set is available offline, and unlicensed commercial samples are not allowed. Factory instruments are original physical models and syntheses rendered at run time. Users can import their own samples. |
| Browser audio tests | `playwright-core` (already a dev dependency, Apache-2.0) driving the installed Microsoft Edge | Dev-only; no browser download. |

### 1.7 Compatibility risks

- Schema 2 projects cannot be opened by 1.4.0 (it already refuses newer schemas with a clear message).
- 1.4.0 projects must open unchanged: tracks without a patch keep the Classic engine, legacy reverb/delay sends map onto default aux buses with the same gains, volume/pan automation keeps its keys.
- The IndexedDB database gets new object stores; the upgrade path only adds stores and never deletes `clips`.
- Electron only grants the `media` permission; Web MIDI needs `midi` (no SysEx).
- AudioWorklet must be loaded into every `AudioContext` and `OfflineAudioContext`; it is available in Chromium/Electron and Android WebView (Chrome 66+).
- Rendered-sample caches use memory; they are capped and evicted least-recently-used.

### 1.8 The intermittent Vitest failure

Symptom recorded in 1.4.0 runs: every test file fails within one second ("Cannot read properties of undefined (reading 'config')",
"Vitest failed to find the current suite", "no tests"), with worker start-up taking 96% of the run. Single-file runs and immediate re-runs pass.
Investigation for 2.0:

- Ten full runs in a row: all passed.
- Two concurrent full runs: both passed.
- Running while `vite preview` holds its `node_modules/.vite/lock` registry: passed.
- Running from a lower-cased path (`/c/users/dell/...`): passed; Vitest normalises the root.
- Running from the parent folder with `npx`: passed.
- Editing a source file immediately before a run: passed.

The failure only ever happened in multi-worker runs, always for all files at once, and always before any test file was imported, so it is a
worker bootstrap failure rather than a test bug. It could not be reproduced after 1.4.0. Mitigation in 2.0: an explicit `test` block in
`vite.config.ts` that limits discovery to `tests/**/*.test.ts` (so `release/`, `android/` and `dist/` are never scanned) and pins the
`forks` pool. If the symptom returns, run `npx vitest run --pool=forks --no-file-parallelism` to confirm it is a worker-concurrency issue.

---

## 2.0 architecture

```
src/studio/
  model.ts         schema 2: patches, buses, inserts, sends, automation map, tempo/meter maps, CC data, drum patterns, takes, freeze
  tempo.ts         tempo map (steps and linear ramps) and meter map; every beat <-> second conversion
  compile.ts       events: notes, hits, audio, CC lanes, sustain pedal, arpeggiator, drum patterns with probability
  engine.ts        live and offline graph: instrument hosts, channel strips, buses, inserts, sends, sidechain, automation
  instruments/     patch model, pure DSP renderers, rendered-sample cache, synth/organ/sampler voices, drum kits, guitar engine, factory library
  fx/              effect registry, node-based effects, AudioWorklet kernels and loader, reverb impulse generators
  audio/           time-stretch, pitch-shift, transient detection, slicing, clip operations
  master/          offline true-peak limiter and loudness targeting, MP3 wrapper
  library/         user presets, favourites, recents, sample import and verification
  project/         templates, backups, archives
  midi/            Web MIDI input and computer-keyboard input
src/compose/       musical context, scales and chords, style profiles, pattern library, specialised composers, arranger, lyrics, sentence interpreter
```

Separation: composition logic (`src/compose`) never touches Web Audio; MIDI-level processing lives in `compile.ts` and
`instruments/guitar.ts`; sound generation in `instruments/`; DSP in `fx/` and `audio/`; mixing and routing in `engine.ts`;
UI state in `store.ts`. Pure DSP (renderers, kernels, stretch, limiter) is plain TypeScript on `Float32Array`s and is tested in Node.
Web Audio wiring is tested in Edge through `npm run test:audio`.

---

## Phase plan

| Phase | Scope |
|---|---|
| 1 | Audit and architecture (this document), test fixture, Vitest configuration |
| 2 | Instrument engine, sample playback, tempo map, schema 2 |
| 3 | Keyboards, synthesisers, guitars, basses, drums, orchestral and Indian instruments |
| 4 | Sound library browser, presets, sample import and management |
| 5 | Composition engine with shared context and specialised composers; international styles |
| 6 | Tamil, Telugu, Malayalam, Kannada, Bollywood and pan-Indian composers |
| 7 | Piano roll (CC, pitch bend, tuplets, tools, arpeggiator, MIDI input, gamaka editor) and drum machine |
| 8 | Recording (devices, meters, takes, loop recording) and audio editing (stretch, pitch, slicing) |
| 9 | Effects, buses, groups, sidechain, meters, automation of any parameter |
| 10 | Mastering and export (float WAV, MP3, selections, archives, limiter), project management |
| 11 | Interface integration, performance, regression and audio tests, release |

---

## Progress log

### Phase 1: audit and architecture (done)

- Audit above, written after reading the engine, generator, model, UI and Electron sources.
- `tests/fixtures/project-1.4.0.swarastudio.json`: a project saved by the unmodified 1.4.0 code (generated arrangement, automation, mute,
  compressor and EQ settings, markers, loop and an audio track), used by the compatibility tests.
- Vitest configuration pinned (see 1.8).
- Tests: `npx vitest run` passed 42 tests, 1 skipped (the zip test needs Python), before any 2.0 code was written.

### Phase 2: instrument engine, sample playback, tempo map, schema 2 (done)

**Implemented and exercised**

- *Schema 2 project model* (`src/studio/model.ts`). New optional fields: instrument patch, insert slots, sends, output routing,
  width/mono, freeze, drum-pattern bank, record input, per-region controller lanes, takes, buses, tempo map, meter map and composer metadata.
  `migrateProject` validates every new field and drops malformed data; absent fields stay absent, so a 1.4.0 project reopens with
  identical tracks, regions, mix, automation, markers and loop (checked against the 1.4.0 fixture), and migration is idempotent.
- *Tempo map and meter map* (`src/studio/tempo.ts`). Tempo jumps and linear ramps with exact closed-form beat/second conversion in both
  directions; bar-indexed time-signature changes. Used by live playback (scheduling, playhead, loop wrap), automation, recording
  alignment, offline render and export length, metronome clicks, the ruler and grid, bar snapping, audio-region trimming and splitting,
  MIDI export (tempo and time-signature meta events; ramps written as sixteenth-note steps) and MIDI import (an empty project adopts the
  file's maps). Editor: the gauge button next to BPM opens the tempo map panel (tempo changes with optional ramp, time-signature changes).
  The playhead display shows the current tempo when the map has changes.
- *Instrument host* (`src/studio/instruments/host.ts`). One host per track: dispatches notes and hits to the track's engine, manages
  voices (polyphony limit with oldest-voice stealing, mono glide, same-key retrigger damping, drum choke groups, at most 6 overlapping
  hits per pad), owns per-track modulation sources (pitch bend, mod wheel, aftertouch, expression, four macros) and taps them per voice so
  finished voices are disconnected. Tracks without a patch resolve to the `classic`, `classic-drums` and `tanpura` engines, which call
  the 1.4.0 voices directly with no added nodes in the signal path.
- *Rendered-sample engines*: piano, electric piano (four models), plucked strings (16 bodies, palm mute, harmonics, slap), mallets
  (13 models) and drums (35 models). Physical-model renderers in `instruments/dsp.ts` produce real samples at 44.1 kHz; the host plays
  them with three velocity layers, pitch groups (piano, e-piano and mallets every 2 semitones, plucks every semitone) and round robins
  (2-4 per sound, only as many as a part repeats a note). Gamaka curves and pitch bend are applied to the sample's detune.
- *Real-time engines* (`instruments/realtime.ts`): subtractive / virtual-analogue / wavetable / FM synthesiser with unison, two
  envelopes, two LFOs and a 4-slot modulation matrix; drawbar organ; bowed strings (7 bodies, ensemble, pizzicato, tremolo, accents);
  winds, reeds, brass and formant voices (18 models).
- *Render cache and worker pool* (`instruments/cache.ts`, `render.ts`, `render.worker.ts`). Samples render in up to four Web Workers
  (main-thread fallback renders one sample per macrotask), are cached as AudioBuffers in a 320 MB LRU, and are prepared before playback
  and export (`prepareProject`); the transport shows "Preparing sounds n/m" meanwhile. Notes added while playing request their samples
  and fall back to the nearest ready round robin, layer or neighbouring pitch.
- *Drum kits* (`instruments/kits.ts`): 16 factory kits (studio, rock, jazz, analogue machine, dance machine, trap, lo-fi, house,
  cinematic, orchestral, Latin, Carnatic, Hindustani, Tamil folk, Kerala, Bollywood) built from the drum models with their own tuning,
  decay, tone, pan, choke groups and kit-bus compression/drive. Pad ids reuse the 1.4.0 stroke names; missing strokes fall back through
  a table (a riser on a kit without effects stays silent). Every pad has a MIDI note (General MIDI where one exists).
- *Electron*: Web MIDI permission allowed (no SysEx).

**Files**: new `src/studio/tempo.ts`, `src/studio/selftest.ts`, `src/studio/instruments/{dsp,realtime,host,kits,render,cache,render.worker}.ts`,
`src/studio/ui/TempoMap.tsx`, `scripts/test-audio.mjs`, `tests/instruments.test.ts`, `tests/studio2.test.ts`; changed `model.ts`,
`engine.ts`, `compile.ts`, `exporter.ts`, `store.ts`, `ui/{StudioView,Timeline,PianoRoll,hooks}.tsx`, `ui/studio.css`, `main.tsx`,
`electron/main.cjs`, `package.json` (`test:audio` script).

**Tests**

- `npx vitest run`: 75 passed, 1 skipped. New: DSP renderers (pitch within 20-30 cents across the range, decay, velocity brightness,
  model distinctness, render time), tempo map (jumps, ramps, inversion), meter map (bar lines, clicks, display), project end rounding,
  1.4.0 fixture migration (field-by-field equality, idempotence, engines, unchanged click schedule), schema 2 round trip, every pad of
  every kit renders, kits are pairwise distinct, round-robin and layer planning, tonic-tuned drums, sample keys, MIDI tempo/meter round trip.
- `npm run test:audio` (headless Edge, real engine, OfflineAudioContext): 15 checks pass. Eight engines play in tune (worst 14.5 cents,
  the inharmonic piano), no NaN or clipping; instruments are distinct (closest pair 0.82); tempo jump and tempo ramp timing exact to
  0.01 ms relative to the first hit; open hi-hat choked by the closed hat; velocity changes level; the 1.4.0 fixture renders with exactly
  the 1.4.0 length; samples render in Web Workers.
- `npm run build` succeeds; the render worker is emitted as its own chunk. UI smoke in Edge: tempo map panel adds a tempo change and a
  meter change, the ruler shows the new meter, playback runs, no console errors.

**Limitations (honest)**

- The new instruments are not selectable in the interface yet: patches can only come from code and tests. The factory library and the
  instrument picker are Phase 3/4 work.
- 1.4.0 tracks play through the unchanged 1.4.0 voices. Their output cannot be compared sample-for-sample with 1.4.0 because those voices
  use a freshly randomised noise buffer per graph; equivalence rests on the identical code path and the identical event schedule.
- Audio regions keep their recorded speed when the tempo map changes (no warping until Phase 8).
- MIDI files cannot express ramps; they are exported as sixteenth-note tempo steps.
- The kit-bus compressor (Web Audio DynamicsCompressor) has a fixed 6 ms lookahead; hits are started 6 ms early to compensate, except a
  hit at the very start of an offline render. Every track's channel compressor and the master compressor and limiter add the same fixed
  latency to all tracks (as in 1.4.0).
- Render speed: the 1.4.0 fixture (119 s, 7 tracks) takes about 85-105 s to render offline in headless Edge on this machine; profiling
  shows 7-17 s per legacy instrument track and 2.5 s for the bare mixer graph. Planned: parallel per-track rendering in separate offline
  contexts (Phase 10) and cheaper legacy voices where they can be made cheaper without changing their sound (Phase 11).

**Remaining for later phases**: factory presets and instrument picker (3), guitar strum and voicing engine (3), sampler engine and sample
import (4), CC lane scheduling into the host modulation sources (7), drum-pattern regions in `compile.ts` (7), freeze (9).

### Phase 3: factory instruments, instrument picker, drum kits in the editor, guitar engine (done)

**Implemented and exercised**

- *Factory library* (`src/studio/instruments/presets.ts`): 133 presets in 19 categories: 8 acoustic pianos, 6 electric pianos,
  3 other keyboards, 6 drawbar organs, 12 mallets, 8 synth leads, 8 pads, 7 synth basses, 5 synth plucks, 3 synth effects, 8 guitars,
  4 basses, 8 strings (with harp), 6 brass, 7 woodwinds, 4 formant choirs, 13 Indian instruments, 1 koto and the 16 drum kits. Every
  preset is a parameter set for one of the Phase 2 engines; no two share an engine and parameter signature. Each carries roles, a playable
  range and a description. The choir presets and the vocal wavetables are described as synthetic formant sounds, not singing.
- *Parameter specifications* (`instruments/params.ts`): label, group, default and range for every engine parameter, plus a validator
  (`paramProblems`) that the tests run over every preset.
- *Loudness balance*. Presets are measured at velocity 0.7 in the middle of their range: stereo-power RMS over the 400 ms after the attack
  (EBU R128's momentary window). Three engine faults turned up and were fixed at their source rather than hidden in preset levels:
  1. Equal-power stereo panners lost 3 dB against centred sources. Spread synth unison, bowed ensembles and panned drum pads are now
     compensated, so moving a pad's pan off zero no longer drops it by 3 dB.
  2. The formant-only voices (choir, solo voice) passed little of their sawtooth source through the narrow vowel bands. They now have
     makeup gain.
  3. Peak-normalised tine pianos were about 10 dB louder than acoustic pianos, because of their low crest factor. A calibration factor
     per rendered engine fixes this.
  The remaining outliers were set through their `level` parameter. Result: every preset is within -6.4 to +6.6 dB of the median
  (-20.7 to -20.8 dBFS between runs; the noise sources are random), down from a spread of -15 to +13.5 dB.
- *Instrument picker* (`ui/InstrumentPicker.tsx`, `instruments/pick.ts`). It is in each track header:
  - Instrument tracks list the presets grouped by category, then the 22 classic 1.4 voices.
  - Drum tracks list the 16 kits, then the classic percussion.
  - Choosing a preset stores a copy of its patch and keeps the track's classic `instrument`, so a 1.4 build opening the project still
    plays something sensible.
  - Choosing a classic voice removes the patch, so the track plays exactly as in 1.4.
  - Kits cannot go on instrument tracks, and melodic presets cannot go on drum tracks.
  - Every choice plays a short audition note, inside the instrument's range.
  - The choice can be undone like any other edit.
- *Drum kits in the step editor* (`ui/PianoRoll.tsx`). With a 2.0 kit, the rows are the kit's own pads. A hit the kit lacks is labelled
  with the pad that plays it instead (for example "tom hi → Rack tom"), or "(silent)". The classic percussion keeps its 1.4 palettes and
  labels kit-only pads with the classic stroke that stands in for them.
- *Stroke fallbacks both ways* (`instruments/kits.ts`). `fallbackFor` is one search shared by kit pads and the classic percussion.
  - Every pad of every kit now has a classic stand-in (25 new fallback entries). The one exception is the morsing: no drum resembles
    its twang, so it stays silent rather than playing a wrong sound.
  - A pattern written on the studio kit sounds on every other kit, apart from cymbals and effects on hand-percussion kits. To make this
    hold, the cinematic kit gained a ticking hi-hat pad, the tambourine falls back to the kanjira, and the side stick falls back to the
    closed ilathalam.
  - 1.4 strokes still play themselves.
- *Guitar engine* (`instruments/guitar.ts`). This is MIDI-level processing at compile time (`compile.ts`) and in sample planning
  (`trackSpecs`). The stored notes never change.
  - *Voicing*: a chord of three or more notes is re-voiced for a tuning. The tunings are standard, drop D, DADGAD, open G and five-string
    banjo in open G.
  - *Hard rules*:
    - one note per string;
    - the hand within four frets, with open strings free;
    - at most four fingers, or a barre that stops every string it crosses;
    - no finger crossing;
    - the written bass stays in the bass (the banjo is exempt: its tuning makes inversions natural);
    - every chord tone is kept where possible, and the fifth is dropped first.
  - *Preferences*: more strings, open strings in the first positions, low positions, small stretches, no muted strings in the middle,
    no unisons, and a register close to the written chord.
  - It finds the textbook shapes (C x32010, G 320003, Am x02210, E 022100, D xx0232, Em 022000, F 133211, Bb x13331, B x24442; on the
    banjo, G 00000, C 02012, D x0234). It also finds playable voicings for 7 chord types on all 12 roots in every tuning.
  - *Strum*: off, down, up or auto. Auto follows the rhythm: down on the beat and up in between, with sixteenth, eighth, swung and
    triplet feels told apart.
  - The strum time is in milliseconds, converted at the local tempo, and is faster when played harder. Small repeatable timing jitter
    is added.
  - Velocity falls slightly along the stroke. Up-strokes are softer and miss the lowest strings. All strings stop together.
  - Guitar presets come with suitable settings. The jazz archtop keeps the written voicing. The concert harp rolls its chords
    (70 ms, bottom up).
  - The note editor shows Strum, Strum time and Voicing controls for plucked-string tracks.

**Files**: new `src/studio/instruments/{presets,params,pick,guitar}.ts`, `src/studio/ui/InstrumentPicker.tsx`,
`tests/{presets,picker,guitar}.test.ts`; changed `instruments/{host,realtime,kits,dsp}.ts`, `compile.ts`, `selftest.ts`,
`ui/{Timeline,PianoRoll}.tsx`, `ui/studio.css`.

**Tests**

- `npx vitest run`: 102 passed, 1 skipped (the zip test needs Python). New tests cover:
  - presets: unique ids and signatures, valid parameters, categories and ranges, rendered presets audible and in tune, presets on the
    same engine distinct;
  - the picker: preset and classic round trips, kind rules, custom patches, audition pitch;
  - drum fallbacks: 1.4 strokes map to themselves, every kit pad has a classic stand-in except the morsing, studio patterns sound on
    every kit;
  - the guitar engine: textbook shapes, barre shapes, banjo shapes, a playability property over 5 tunings × 12 roots × 7 chord types,
    strum direction from the rhythm, down-strokes and up-strokes, strum time against tempo, written voicing on jazz guitar, the harp
    roll, untouched single notes, other instruments and 1.4 tracks, repeatability, and compiled events.
- `npm run test:audio` (headless Edge, real engine): 20 checks pass. New checks:
  - all 116 non-drum, non-classic presets render audibly with no NaN and no clipping;
  - pitched presets are within 50 cents, with sub-octave registers accounted for;
  - no two presets have nearly the same spectral fingerprint;
  - loudness is within 9 dB of the median;
  - a strummed guitar chord reaches its loudest point 42 ms later than the same chord unstrummed (strum time 35 ms).
- `npm run build` succeeds.
- The audio harness now runs its dev server without file watching or HMR. One run crashed with "Execution context was destroyed"
  when files changed mid-run and the page reloaded; the rerun passed.
- UI smoke tests in Edge:
  - the picker lists 19 groups;
  - choosing the veena and the Carnatic kit works;
  - the step editor shows the kit's pads;
  - switching back to classic percussion relabels the rows;
  - the strum controls appear for a steel guitar, change the patch and undo;
  - playback runs with no console errors.

**Limitations (honest)**

- Loudness is unweighted RMS on one note per preset. Bass presets read hot (sub and 808 at +6.6 dB) but sound quieter than that, because
  the ear is less sensitive at low frequencies. Chords, register and velocity shift the balance. The electric-piano calibration is a
  single factor for the whole engine.
- The pan-law fix raises spread unison, bowed ensembles and panned drum pads by 3 dB compared with Phase 2. Only 2.0 engines are affected;
  1.4 projects are not.
- Guitar voicings come from rules, not from recorded playing:
  - each chord is voiced on its own, with no voice leading or position continuity between chords;
  - no thumb-over shapes;
  - no jazz drop voicings (the jazz preset keeps the written notes);
  - chords with more pitch classes than strings lose notes.
- Strum direction cannot yet be set per chord (planned with the Phase 7 piano-roll articulations).
- The piano roll and MIDI export show the notes as written, not as strummed and voiced.
- The picker lists factory presets only. User presets, favourites and the sound browser are Phase 4. A preset with edited parameters
  still shows the preset's name.
- Kit pads have parameters in the model (`pad.<id>.tune/decay/tone/level/pan`), but there is no editor for them yet (Phase 7 drum
  machine).
- The mixer does not show the instrument name.
- Offline render time varies with machine load: the 1.4.0 fixture took 28-38 s in this phase's runs, against 85-105 s measured in
  Phase 2. The legacy code path did not change, so this is not an improvement to claim.

**Build**: packaged as `2.0.0-preview.1` (`release/SwaraSense-Setup-2.0.0-preview.1.exe` and the portable exe). This is a preview: phases
4-11 are not done, and 2.0.0 stays reserved for the finished release. The version shown in Settings now comes from `package.json` through
Vite's `define`, so it cannot drift from the installer. Installed over 1.4.0: saved settings and projects in the user-data folder were kept,
with a copy made first in `%APPDATA%\SwaraSense-backup-1.4.0`.

**Remaining for later phases**: sound browser, user presets and sampler with sample import (4); per-pad editing and the drum machine (7);
per-chord strum direction and CC lanes (7); instrument name in the mixer (9).
