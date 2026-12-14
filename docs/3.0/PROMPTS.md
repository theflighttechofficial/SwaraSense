# PROMPTS.md: Claude Code prompts, one per phase

How to use this file:

1. Copy `CLAUDE.md`, `FEATURES.md` and `RESEARCH.md` into the repo root (or into `docs/3.0/`) and commit them.
2. Start a fresh Claude Code session for each phase.
3. Paste that phase's prompt.

Each prompt says what to read, the method, the files to touch, the tests, and when it's done. Run the phases in order. Phases 6 and 7 come first because everything else builds on them.

**Model and effort:** use your strongest model with high effort for phases 6, 7, 8 and 13. Lower effort is fine for the docs and packaging parts of phase 11.

**Between phases:**
- Have Claude Code run the full check list (CLAUDE.md §4), then review the diff yourself.
- Tag a preview release before starting the next phase: `v3.0.0-preview.N`.

---

## Phase 0: Baseline and guardrails (do this once, before Phase 6)

```text
Read CLAUDE.md, FEATURES.md, RESEARCH.md, docs/STUDIO.md and docs/STUDIO_2_ROADMAP.md fully before changing anything.

Goal: put guardrails in place for SwaraSense 3.0 without changing any behaviour.

Do this:
1. Run the full check list in CLAUDE.md §4 and record the current numbers (Vitest count, audio checks, UI checks, render time of tests/fixtures/project-1.4.0.swarastudio.json, bundle size) in a new "3.0 baseline" entry in docs/STUDIO_2_ROADMAP.md.
2. Add an import-boundary test (tests/boundaries.test.ts) that fails if any file in src/generate/** or src/compose/** imports from src/engine/**, src/studio/engine.ts, react, or uses window/document/AudioContext. src/compose/ doesn't exist yet: make the test handle a missing folder.
3. Add a determinism helper tests/util/hashParts.ts that hashes a list of notes (t, d, p, v, gamaka) into a stable string, and use it in one new test that runs generateSong twice with the same seed and settings and compares hashes.
4. Add a performance harness script tools/bench.ts (run with `npx tsx tools/bench.ts`, or the repo's existing runner) that times generateSong for 20 seeds and prints min/median/max. Don't add a dependency for it. If tsx isn't present, ask me before adding it.
5. Extend the roadmap phase table with phases 12-17 from FEATURES.md (one line each) and mark them "planned (3.0)".

Don't change any app behaviour. Done when all checks pass and the baseline numbers are written in the roadmap.
```

---

## Phase 6: MusicalContext, Chord Track, Session-Player composers, scorers

Split this into four sessions (6a–6d). Each ends in a green build.

### 6a: MusicalContext

```text
Read CLAUDE.md, FEATURES.md (F6.1), src/generate/types.ts, src/generate/arrange.ts, src/studio/fromSong.ts, src/studio/model.ts, src/studio/tempo.ts and src/theory/ragas.ts.

Goal: build the shared MusicalContext that every new composer will read (F6.1).

Method:
- Create src/compose/context.ts with the MusicalContext type and pure builders:
  contextFromSong(song, settings), contextFromProject(project), and validateContext(ctx). All of them are pure and worker-safe.
- Sections carry energy 0-1, density and a register plan. Derive defaults from the existing section kinds (intro, pallavi, anupallavi, charanam, interlude, drop, rap, outro).
- Tala uses the existing tala data. Expose angas and nadai and a helper beatInfo(ctx, beat) → {cycle, anga, isSama, strength}.
- Add an optional `context` block to the project. Raise SCHEMA to 4 in src/studio/model.ts only for projects that have it: extend schemaFor() and migrateProject(). Ask me before raising the schema, and show me the diff of model.ts first.
- Add tests/fixtures/project-4.swarastudio.json.

Tests:
- Round-trip JSON.
- A context built from a v2 Song for 20 seeds has the same raga, Sa, tala and sections as the song.
- beatInfo marks sama correctly for all 6 talas × 4 nadais.
- A schema 3 project without context still saves as schema 3.
- The boundary test from phase 0 covers src/compose.

Done when the CLAUDE.md §4 checks pass and the roadmap log has a "Phase 6a" entry.
```

### 6b: Chord Track, harmoniser and Chord ID from MIDI

```text
Read CLAUDE.md, FEATURES.md (F6.2), src/generate/harmony.ts, src/theory/ragas.ts and src/compose/context.ts.

Goal: a global Chord Track that composers follow, with a raga-aware harmoniser and Chord ID from MIDI (F6.2).

Method:
- src/compose/chords/model.ts: the ChordEvent type, with naming in both Western symbols and swara names (use the swara naming already in src/theory/swaras.ts).
- src/compose/chords/candidates.ts: build chord candidates from raga notes (triads, sus2/sus4, 7ths, add9, power, drone Sa-Pa). Flag any non-raga chord tone as anya.
- src/compose/chords/harmonise.ts: dynamic programming (Viterbi) over half-bar slots. Cost = melody notes on strong beats outside the chord + bass leap size + cadence mismatch at section ends + repeated-chord penalty per style. Ties break with Rng only. Modes: drone, modal, film, pop, cinematic.
- src/compose/chords/detect.ts: Chord ID from notes. Per-beat pitch-class histogram weighted by duration and beat strength → template match → DP smoothing with a change penalty.
- Studio UI: a chord lane above the timeline (src/studio/ui/), with edit, resize, "Suggest progression" (5 variants) and audition.
- Don't change generator v1 or v2 output. The new harmoniser is used only by the new composers (6c) and the chord lane.

Tests:
- modal mode uses only raga notes for 50 seeds × 10 common ragas.
- detect() recovers the harmoniser's own chords on ≥ 90% of beats for 50 seeds.
- Deterministic hashes.
- Chord names are right for a table of 40 hand-checked chords.
- UI test: add, resize and delete a chord.

Done when the checks pass and the roadmap log has a "Phase 6b" entry.
```

### 6c: Session-Player-style composers and four intelligence levels

```text
Read CLAUDE.md, FEATURES.md (F6.3, F6.4, F6.6), src/generate/{melody,phrasing,rhythm,styles,gamaka}.ts, src/compose/context.ts and src/compose/chords/*.

Goal: separate composers that follow the context and chord track, each with complexity and intensity, plus four intelligence levels and range regeneration.

Method:
- src/compose/composers/{melody,hook,counter,bass,keys,guitar,strings,drums,perc,fills}.ts, each with the signature (ctx, params, rng) → TrackPart.
- Build each one in layers: rhythm skeleton (groove template + tala) → pitch choice (chord tones on strong beats, raga passing notes on weak beats) → technique (bass slides, dead notes, pickups; guitar using the existing strum engine; strings with swells, tremolo, divisi; keys voicings plus the existing sustain pedal) → seeded humanise.
- Complexity sets vocabulary size and intensity sets velocity, density and register, as FEATURES.md F6.3 describes.
- Port the existing bass styles (root, walking, syncopated, pulse, kuthu) as "classic" players and prove they match generator v2 output by hash.
- src/compose/groove.ts: groove templates, the fill generator, and the tihai builder (solve 3p + 2g = remaining beats).
- Intelligence levels (F6.4): Simple = fixed pattern; Musical = rules; Expert = best of K candidates by the scorer (from 6d; until 6d lands, use a placeholder scorer interface); Creative = Expert + novelty bonus. Candidate seeds are hash(seed, i).
- Range regeneration: lock notes outside the bars, constrain the boundary notes.
- Studio UI: a Player panel in the track inspector with style, a complexity/intensity XY pad, Follow chord track, Regenerate, Lock, and the level selector.
- Composition runs in a Web Worker (src/compose/worker.ts) so the UI never blocks.
- Per track, store player: {composer, style, complexity, intensity, follow, seed, version} in the project (schema 4 field). Ask me before raising the schema further.

Tests:
- Property tests from CLAUDE.md §5 over 200 seeds per composer.
- Bass root on chord change ≥ 95% at complexity ≤ 0.5.
- Intensity changes velocity and density monotonically.
- Every tihai lands on sama for all talas × nadais.
- Range regeneration leaves the hashes of the other bars unchanged.
- Generate a new fingerprint set (composer v3) and freeze it.
- Benchmark: a full song in ≤ 300 ms in a worker on desktop (log the figure).

Done when the checks pass and the roadmap log has a "Phase 6c" entry.
```

### 6d: Scorers and best-of-N

```text
Read CLAUDE.md and FEATURES.md (F6.5, F7.5).

Goal: deterministic quality scorers that pick candidates and test composers.

Method:
- src/compose/eval/{ragaFit,hookStrength,singability,chordMelodyFit,grooveFit,arrangementBalance,novelty}.ts. Each returns {score 0-1, reasons: string[]} in plain English, for example "ends phrases on Ga, which Kalyani likes".
- ragaFit uses the raga's arohanam/avarohanam (vakra order), its characteristic phrases (prayogams) from src/theory/ragas.ts, and nyasa notes. Where the data is missing for a raga, score only the note membership and say so in the reasons.
- novelty compares only against other candidates and the user's own recent songs, stored locally. Never against film songs.
- src/compose/eval/index.ts: weighted total, with weights from the style profile (default weights until Phase 7).
- Wire Expert and Creative to use it.
- Batch API src/compose/batch.ts: generate N ideas, score them, filter for diversity (reject if 4-note n-gram overlap > 50% with an already-picked idea), and return them ranked with reasons.

Tests:
- Hand-made good and bad examples for each scorer (at least 5 each).
- Expert ≥ Musical on 90 of 100 seeds.
- Batch of 12 meets the diversity rule.
- Deterministic.
- Benchmark: 12 ideas ≤ 2 s on desktop.

Done when the checks pass, the roadmap log has "Phase 6d", and the README's Studio section explains the composers and levels in plain words.
```

---

## Phase 7: Style profiles, South Indian and world composers, wizard, themes

### 7a: Style profiles as data

```text
Read CLAUDE.md, FEATURES.md (F7.1) and src/generate/styles.ts.

Goal: every style is a JSON StyleProfile, and the 32 existing styles keep their exact output.

Method:
- src/compose/styles/schema.ts: the StyleProfile type and a hand-written validator (no dependency).
- src/compose/styles/profiles/*.json: convert all 32 styles. Old songs keep using the old generator versions, so this conversion must not change v1 or v2 output.
- A profile maps to the composers from Phase 6 (players, complexity/intensity ranges, chord mode, gamaka style, melody feel, hook type, scorer weights, form templates with energy curves).

Tests:
- All profiles validate.
- Existing fingerprints are unchanged.
- A new "profile → composer v3" fingerprint set.

Done when the checks pass and the roadmap log has "Phase 7a".
```

### 7b: South Indian film style set

```text
Read CLAUDE.md (invariant 9: no copied melodies and no composer names in presets), FEATURES.md (F7.2, F6.6) and RESEARCH.md §4.

Goal: add the South Indian profiles in FEATURES.md F7.2 as data plus any small composer additions they need.

Method:
- For each profile in the F7.2 table, write the JSON profile and any missing pieces:
  - hook types `chant` and `loop4`
  - a 6/8 kuthu groove with layered parai/urumee/thavil
  - panchari-style halving tempo stages ending in a muri
  - a kriti form with sangati variations and a kalpanaswaram ending in a tihai
  - call-and-response interludes
  - a wordless choir layer using the formant choir presets
  - "pause for cheers" rests before drops
- Instrument choices use existing presets (13 Indian instruments exist). List any preset that's missing as a TODO in the roadmap rather than inventing samples.
- Profile names describe the sound ("Mass hook anthem", "Folk-orchestral 80s"), never a person.

Tests:
- Property tests for every profile.
- 6/8 grooves align to the tala grid.
- Panchari stage lengths are 96/48/24/12/6 beats.
- Kriti form contains pallavi → anupallavi → charanam and ends on sama.
- Render each profile once in the headless Edge audio check (not silent, no clipping).

Also produce tools/listen-pack.ts, which renders 10 WAVs per profile into a local folder for my listening test. Don't commit the WAVs.

Done when the checks pass and the roadmap log has "Phase 7b" with the list of profiles.
```

### 7c: Wizard, idea batches and theme engine

```text
Read CLAUDE.md and FEATURES.md (F7.4, F7.5, F7.6). Also read the existing Song Wizard code (search src/ui for the wizard).

Goal: the full-song production wizard, the idea batch view, and the theme engine.

Method:
- Wizard steps per F7.4. Reuse the raga colour meters and Quick mix. Defaults must reach a mixed song in ≤ 8 taps.
- Idea batch view: 6-12 ideas from src/compose/batch.ts, each card showing its score reasons, play/star, and "use melody from A, groove from B" (extend the existing compare-3 feature, don't duplicate it).
- src/compose/themes.ts: theme transforms (augment, diminish, invert within raga, transpose to a related raga, re-orchestrate by mood), and a BGM scene timeline using markers.

Tests:
- Each theme transform keeps or mirrors the contour as specified.
- UI test for the wizard at default settings.
- The batch view renders 12 ideas without a main-thread task > 50 ms.

Done when the checks pass and the roadmap log has "Phase 7c".
```

### 7d: Kannada, Bollywood and first world packs

```text
Read CLAUDE.md, FEATURES.md (F7.3, F15.2) and RESEARCH.md §5.

Goal: Kannada and Hindi film profiles, plus the first world packs that don't need microtones: Amapiano, a K-pop structure profile, and Hindustani basics. Maqam waits for Phase 15 tuning.

Method:
- Follow the F15.2 pack template.
- New presets needed (for example the amapiano log drum) are built from the existing synth engine.
- Where a fact about a genre isn't in RESEARCH.md, write it as an assumption in the profile's notes field and list it in the roadmap for me to check.

Tests: the scale and rhythm tests for each pack, and property tests.

Done when the checks pass and the roadmap log has "Phase 7d".
```

---

## Phase 8: Piano roll, gamaka editor, drum machine

```text
Read CLAUDE.md, FEATURES.md (F8.1-F8.6), the piano roll and step grid code in src/studio/ui, src/generate/gamaka.ts, src/engine/midi.ts and src/studio/exporter.ts.

Goal: a pro piano roll, the gamaka editor (SwaraSense's flagship), and a playing drum machine.

Do it in this order, committing after each:
1. CC lanes and pitch bend now play (they're modelled but not played). Wire them to the scheduler; live and offline must match.
2. Note probability (seeded per note), tuplets including khanda/misra nadai, chord stamp tool, raga fold view, velocity curves, legato tool, MIDI input with step recording (Web MIDI; Electron and Chrome have it, and Android WebView support must be checked and hidden if missing).
3. Gamaka editor: the new curve representation {t, cents}[] with spline interpolation. Old GamakaKind values map to preset curves and must render exactly as before (fingerprint). Add a named gamaka library with tooltips from glossary.ts. Apply the tempo rule (depth falls as tempo rises). Synth engines get detune automation, samples get playback-rate automation, and MIDI export writes pitch bend with an RPN bend range.
4. Drum machine: patterns now play; per-lane length/rate/swing/probability, flams, rolls, ratchets, Euclidean, fill generator, pattern chaining.
5. Swara score view in the Studio (reuse Compose's notation code), kept in sync both ways.
6. MIDI export bakes strums and arps into notes (fixes a README limitation).

Tests:
- CC/pitch-bend MIDI round trip.
- A gamaka curve rendered and tracked with YIN follows within ±20 cents.
- Euclidean matches the reference for all k ≤ n ≤ 32.
- Polymetric lanes realign at sama.
- Old fixtures are unchanged.
- UI tests for drawing a gamaka and a drum pattern.

Done when the checks pass and the roadmap log has "Phase 8".
```

---

## Phase 9: Audio editing and recording

```text
Read CLAUDE.md, FEATURES.md (F9.1-F9.4), src/studio/tune.ts (auto-tune), src/analysis/yin.ts and the audio region code.

Goal: time-stretch, pitch-shift, Flex-Pitch-style note editing, slicing, warping, and multi-take recording with comping.

Method:
- Time-stretch and pitch-shift: use Signalsmith Stretch (MIT). It is a new dependency, so ask me first and show its size. Run it in an AudioWorklet. Offline render uses the same code.
- Sampler loops and audio regions can follow tempo.
- Note editing on monophonic audio: YIN pitch track → note segments with swara labels → drag to re-pitch through the shifter with crossfades → keep the gamaka shape (only shift the centre) unless "flatten" is chosen. Reuse auto-tune's raga snapping.
- Transients by spectral flux; slice to sampler pads; warp markers; quantise audio to grid or tala; crossfade shapes.
- Recording: multiple inputs, arm, punch, loop recording into take folders, swipe comping, MIDI "capture last played". On Android, store latency per device and warn above 80 ms round trip.

Tests:
- Stretch onset error < 10 ms.
- Pitch shift ±12 with no clicks (check for discontinuities).
- A −40 cent vocal is corrected to ±10 cents with gamaka shape kept.
- Comping output equals the chosen take segments.
- Live/offline match.

Done when the checks pass and the roadmap log has "Phase 9".
```

---

## Phase 10: Buses, routing, effects, automation

```text
Read CLAUDE.md, FEATURES.md (F10.1-F10.4), src/studio/engine.ts, src/studio/fx/ and src/studio/mixpresets.ts.

Goal: buses, sends, folders, groups, sidechain, an effects rack, automation of any parameter, and a vocal chain.

Method:
- Build an AudioGraphPlan (pure data) from the project, sort it topologically (reject cycles with a clear message), and build both live and offline graphs from it.
- Old per-track reverb/delay sends migrate to sends into two default return buses and must sound the same within 0.1 dB (measured in the audio check).
- Parameter registry: a stable id for every parameter of every engine and effect. Automation lanes for any id; draw, ramp, latch/touch recording.
- Effects rack: the existing pedalboard units become rack effects. Add an 8-band parametric EQ, multiband compressor, de-esser, gate, transient shaper, convolution reverb (impulse responses we make or that are CC0; list their licence in the roadmap), saturation and a stereo imager. Use AudioWorklet only where native nodes can't do it.
- Sidechain input for compressor and gate. A VCA group fader.
- Vocal chain preset; raga-aware harmony voices from a recorded vocal; auto-tune for several voices.
- Quick mix (exists) learns to use buses.

Tests:
- Old fixtures render within 0.1 dB of before.
- Cycle detection.
- Sidechain ducking measured.
- Automation live/offline match.
- Harmony voices stay in the raga.
- Performance: 32 tracks with inserts play without dropouts on desktop (log the CPU figure).

Done when the checks pass and the roadmap log has "Phase 10".
```

---

## Phase 11: Mastering assistant, export, performance

```text
Read CLAUDE.md, FEATURES.md (F11.1-F11.3) and the existing mastering presets and loudness meter.

Goal: a mastering assistant, complete export, and meeting the performance budgets.

Method:
- Mastering assistant: analyse the whole song or a range (LUFS-I and short-term per ITU-R BS.1770, 4× oversampled true peak, spectrum against the style profile's target curve, correlation and width). Apply corrective EQ (3 points, ±6 dB max), glue, width, and a true-peak limiter in an AudioWorklet. Characters: Transparent, Warm, Punchy, Clean. Loudness-matched A/B and a mono check.
- Export: MP3 via lamejs loaded on demand only (LGPL, already planned), float 32-bit WAV, 44.1/48/96 kHz, selection/loop export, cancel, and an export report. MusicXML for scores. DAWproject: ask me first, and check the format's licence.
- Performance: parallel per-track offline rendering then mixdown, track freeze, composition in a worker (already from 6c), virtualised lists. Measure every budget in CLAUDE.md §6 and log the figures.

Tests:
- Loudness within ±0.5 LU of target.
- True peak ≤ −1 dBTP.
- MP3 decodes back with the right length.
- Cancel leaves no partial file.
- 1.4 fixture render ≤ 30 s on desktop.

Done when the checks pass, the roadmap log has "Phase 11", and the README is updated for 3.0.0.
```

---

## Phase 12: Optional audio intelligence (model packs, stems, transcription)

```text
Read CLAUDE.md (invariants 1 and 7), FEATURES.md (F12.1-F12.4) and RESEARCH.md §6.

Before you write code, ask me to approve onnxruntime-web as an on-demand dependency, and confirm the licence of the Demucs weights and of Basic Pitch.

Goal: an optional .swaramodel pack system, on-device stem separation, audio→MIDI, and Chord ID from audio.

Method:
- .swaramodel import works like .swarapack: manifest, SHA-256 check, IndexedDB storage, remove. The app works fully without packs.
- Runtime detection: WebGPU if present, else WASM-CPU with a time estimate. Hide stems on devices with < 6 GB RAM or no WebGPU on Android.
- Stems: htdemucs web ONNX (4 stems), run in a worker, with chunking and overlap-add.
- Transcription: Basic Pitch on a chosen stem → notes + pitch bends → new MIDI track (bends become gamaka curves).
- Chord ID from audio = transcription → the 6b Chord ID → chord track.
- Identify upgrade: optionally run on the vocal stem; add a phrase-match score against each raga's prayogams.

Tests:
- Pack checksum rejects a corrupted file.
- The app runs with no pack.
- Chord ID on rendered SwaraSense songs ≥ 75% of beats.
- Separation runs on a 30 s clip on desktop and its time is logged.

Done when the checks pass and the roadmap log has "Phase 12".
```

---

## Phase 13: Composition intelligence 2

```text
Read CLAUDE.md, FEATURES.md (F13.1-F13.4), src/theory/syllables.ts, src/lyrics/* and src/studio/assistant.ts.

Goal: learning from the user's own songs, lyrics-to-melody fitting for Tamil, Telugu and Malayalam, an arrangement critic, and an assistant that edits.

Method:
- Personal style: variable-order n-gram models over swara steps, rhythm cells and chord moves, built only from the user's projects, stored locally, blended as a prior with a weight slider. Weight 0 = identical output to the base composer.
- Lyrics fitting: syllabify (existing), mark long vowels and stress per language (Tamil kuril/nedil; Telugu and Malayalam vowel length and gemination), then DP-align syllables to note slots. Long vowels go on long notes, stress on strong beats, phrase ends on strong beats. When the lyric doesn't fit, offer a melody tweak or a lyric split.
- Critic: turns scorer reasons into suggestions, each with a one-tap fix action.
- Assistant 2: grows the keyword parser into an intent grammar (English + transliterated Tamil/Telugu/Malayalam synonyms) producing typed Action[] that transform the project, with a preview and undo. No model, no network.

Tests:
- 30 hand-made lyric lines per language with ≥ 90% long vowels on notes ≥ 1 beat.
- Personal style weight 0 gives an identical hash.
- 50 assistant sentences parse into the expected actions.
- Every critic fix improves its scorer.

Done when the checks pass and the roadmap log has "Phase 13".
```

---

## Phase 14: Optional symbolic ML (research gate)

```text
Read CLAUDE.md, FEATURES.md (F14.1-F14.2) and RESEARCH.md §6.

This phase is a research spike behind a feature flag. Don't merge it into the main UI unless the gate below passes.

Before code: ask me to confirm the model choice and its licence (MIDI-RWKV's licence is unverified; Anticipatory Music Transformer is Apache-2.0 but trained on Lakh MIDI).

Method:
- Convert the model to ONNX and package it as a .swaramodel.
- Decode on CPU WASM with a seeded sampler.
- Every proposal passes through the raga filter and the scorers; reject or repair notes outside the raga.
- Store the generated notes in the project; mark them "ML, not bit-reproducible across devices".

Gate: a blind test (me plus 2 listeners, 20 pairs) shows ML+filter preferred over the Expert level in ≥ 60% of pairs, and the scorer totals are not lower. Log the result. If it fails, keep the spike on a branch and stop.
```

---

## Phase 15: Tuning and world music depth

```text
Read CLAUDE.md and FEATURES.md (F15.1-F15.2).

Goal: cents-based scales and tuning systems, then the maqam pack and more world packs.

Method:
- The scale model gains optional cents per degree. Existing 12-TET ragas are unchanged (fingerprint).
- Engines play exact cents; MIDI export uses per-note pitch bend (or MPE channels).
- Maqam pack (Bayati, Hijaz, Rast as starters) with iqa' rhythms and oud/ney presets. Gamelan (slendro/pelog). Just-intonation option per raga.
- Facts not in RESEARCH.md go into the pack notes as assumptions for me to check.

Tests: rendered pitches within ±3 cents of the scale; MIDI round trip of microtones.

Done when the checks pass and the roadmap log has "Phase 15".
```

---

## Phase 16: Guide vocal

```text
Read CLAUDE.md and FEATURES.md (F16.1).

Goal: a guide vocal that sings the melody on vowels or lyric syllables with the existing formant voice engine. It is clearly labelled as a guide, not a singer.

Method: syllable → vowel formant targets and consonant noise bursts, pitch from the melody including gamaka curves, plus vibrato and breath. Export it as a stem.

Tests: the rendered pitch follows the melody (YIN ±25 cents); syllable timing matches the note starts.

Singing voice synthesis (F16.2) is not in scope. Don't start it.
```

---

## Phase 17: Workflow parity

```text
Read CLAUDE.md and FEATURES.md (F17.1-F17.5).

Goal: arranger track (move whole sections), project templates by film situation, a clip launcher grid quantised to tala, staff and swara PDF export, and a raga-locked touch surface with glide strips.

Build them in that order, one commit each, with UI tests and a roadmap log entry.
```
