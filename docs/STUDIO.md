# SwaraSense Studio: architecture, status and limitations

This document covers the multitrack DAW workspace (the **Studio** tab) added in v1.4.0 on top of the existing
SwaraSense app. Everything listed as done below is implemented and was checked as described in
[Verification](#verification). Anything not listed as done is not implemented.

The existing Identify, Ragas, Create, Compose, Tamil 2020s, Live and Practice screens are unchanged, except for two
additions: songs from those screens can be opened in the Studio (player menu **Edit in Studio**), and the style
library gained a Telugu group.

Since 2.0.0-preview.1 the Studio also has the 2.0 instrument engine (133 factory presets at the time, 16 drum kits, the guitar
strum and voicing engine) and tempo and meter maps. 2.0.0-preview.2 adds the sound browser with user presets, the instrument
editor, a sampler for your own samples, and sound packs. 2.0.0-preview.3 adds an amp and pedalboard on every 2.0 instrument,
per-note articulations, guitar finger-picking, power chords and voice leading, a sustain pedal and sympathetic resonance for
keyboards, a synth arpeggiator and step sequencer, and 29 presets (162 in all). 2.0.0-preview.4 adds auto-tune for recorded vocals, one-click vocal
sound presets, a Quick mix that balances all tracks from measured loudness, and melody feels in the Studio generator. The 2.0 work, its tests and its limitations are
documented in [STUDIO_2_ROADMAP.md](STUDIO_2_ROADMAP.md); rows below that 2.0 changed are marked "2.0".

## Phase 1: audit of the existing app (v1.3.0)

| Area | What existed | How the Studio reuses it |
|---|---|---|
| UI shell | React 19 + Vite 8 + TS strict, one Zustand store (`src/state/store.ts`) persisted to localStorage, tabs rendered by `App.tsx` | New `studio` tab with its own Zustand store, so the DAW does not bloat the main store |
| Song model | `Song` (`src/generate/types.ts`): 5 fixed tracks (`lead/counter/pad/bass/arp`) + percussion `hits` + tanpura `drone`, times in beats, pitches in semitones from Sa | Converted into a Studio project (`fromSong.ts`), so every generated part becomes an editable track |
| Generator | `generateSong` (`src/generate/arrange.ts`): raga grammar, motifs, gamakas, harmony, bass, arps, percussion, section plans, hooks, drops, rap sections; deterministic seeds; 3.0 (7b): **Build with players** makes a whole project from one of 11 South Indian film styles, every track written by a player | Used unchanged by the Studio generator and by per-track regeneration |
| Instruments | 21 Web Audio voices (`src/engine/voices.ts`) | Played through Studio channel strips. **All are synthesised; there are no sampled instruments** |
| Percussion | 40+ synthesised strokes (`src/engine/drums.ts`), 18 kits (`src/generate/rhythm.ts`) | Drum tracks and the drum step grid |
| Engine | `Player` (`src/engine/player.ts`): look-ahead scheduler over a sorted event list; `createGraph` builds 7 fixed channels + reverb + master compressor; same graph renders offline | Scheduler design kept; the graph is generalised into per-track channel strips (`src/studio/engine.ts`) |
| Export | 16-bit WAV, MIDI type 1 with pitch-bend gamakas, zip, platform save for web/Electron/Android | MIDI chunk writer reused; new 16/24-bit WAV writer with loudness analysis |

Limitations found in the audit: the fixed 5+2 channel layout cannot hold arbitrary tracks; there were no audio
tracks, recording to a timeline, effects beyond one reverb and a master compressor, automation, or undo history.

## Architecture decisions

1. **Project model** (`src/studio/model.ts`): versioned plain JSON (`schema: 1`) validated and upgraded by
   `migrateProject()`, which also rejects files from newer versions. Tracks are `instrument`, `drums` or `audio`, and
   each holds regions. Notes store the **absolute written MIDI pitch**; an instrument's octave offset (bansuri sounds an
   octave up, for example) is added at playback, like a transposing instrument. Gamaka targets are absolute pitches too.
2. **Engine** (`src/studio/engine.ts`): the same look-ahead scheduler idea as the song player (25 ms tick, 250 ms
   horizon). Each track gets a channel strip: 3-band EQ, waveshaper drive, compressor, pan, fader, meter, and post-fader
   reverb and delay sends. The master chain is EQ, glue compressor, limiter, gain and meter. **One graph builder serves
   live playback and offline rendering**, so exports sound like playback.
3. **No AudioWorklet.** All DSP uses native Web Audio nodes, which already run on the audio thread. A worklet is only
   needed for custom DSP (true-peak limiter). 3.0 time-stretch runs offline: it is baked into a new clip, not streamed.
4. **No new dependencies.** Everything is Web Audio, IndexedDB and TypeScript.
5. **Undo/redo** keeps immutable project snapshots (up to 120 steps) in `src/studio/store.ts`. Continuous gestures
   (dragging a region, moving a fader) merge into one undo step through a merge key.
6. **Persistence**: the open project autosaves to localStorage (debounced). Recorded and imported audio is stored in
   IndexedDB (`swarasense-studio` database, `clips` store) by clip id; the project only holds references and waveform
   peaks. Project files are `.swarastudio.json`; **Save project + audio** embeds the audio (base64) so a project can
   move to another computer.
7. **Assistant** (`src/studio/assistant.ts`): a deterministic keyword parser that maps a sentence to generator
   settings and lists what it understood. No model and no network. It never produces audio; audio always comes from
   the synthesis engine.
8. **Song player and Studio never play at once**: each pauses the other (`src/studio/ui/hooks.ts`).
9. **Styling**: the Studio is a dark, dense surface scoped under `.studio`. It re-points the app's design tokens
   inside that scope, so shared classes (`.btn`, `.chip`) follow the Studio palette without touching other screens.

### Module map

| File | Responsibility |
|---|---|
| `src/studio/model.ts` | Types, defaults, blank project, migration, project file format |
| `src/studio/compile.ts` | Project to sorted event list; region bounds; metronome; mute/solo; automation interpolation |
| `src/studio/engine.ts` | Channel strips, master chain, live scheduler, loop, seek, automation scheduling, recording, monitoring, offline render |
| `src/studio/clips.ts` | IndexedDB audio storage, decoded-buffer cache, waveform peaks |
| `src/studio/exporter.ts` | WAV writer (16/24-bit PCM with TPDF dither for 16-bit, 32-bit float), BS.1770 loudness, true peak (from `master/dsp.ts`), MIDI export and import |
| `src/studio/fromSong.ts` | Song to project, per-track regeneration |
| `src/studio/assistant.ts` | Rule-based request parser |
| `src/studio/edit.ts` | Quantize, swing, humanize, transpose, raga snap, raga chords, legato, box selection; 3.0: velocity curves, glue, note chance, chord stamp, raga fold |
| `src/studio/cc.ts` | 3.0: controller lanes (pitch bend, mod wheel, expression, sustain, aftertouch): defaults, bend range, absolute lane points, sustain pedal holding notes |
| `src/studio/midiIn.ts` | 3.0: Web MIDI note input and the step recorder (keys within 60 ms make a chord) |
| `src/studio/drummachine.ts` | 3.0: drum patterns: Euclidean rhythms, the hits a pattern plays over a region (polymetric lanes realigned at the sama, rate, swing, chance, flams, rolls), new patterns and fills |
| `src/studio/score.ts` | 3.0: a region as swara notation with tala lines, and edited notation back into notes |
| `src/studio/audio/warp.ts` | 3.0: an audio region's clip tempo, warp markers and pitch settings; source-to-output time maps through the tempo map; the bake recipe key |
| `src/studio/audio/stretch.ts` | 3.0: renders a stretch or pitch shift with Signalsmith Stretch (loaded on demand) in an OfflineAudioContext |
| `src/studio/audio/process.ts` | 3.0: which regions need a bake, and the bake itself (tune, then Flex notes, then stretch) from the kept original |
| `src/studio/audio/flex.ts`, `flexapply.ts` | 3.0: Flex-Pitch notes from the pitch track, drift fixing, flatten, and re-pitching with TD-PSOLA |
| `src/studio/audio/onsets.ts` | 3.0: spectral-flux transients, quantising markers to a grid or nadai, slices for the sampler |
| `src/studio/audio/fades.ts` | 3.0: fade shapes and their gain curves |
| `src/studio/recording.ts` | 3.0: punch and loop take plans, swipe comping, comp rendering, latency per input device |
| `src/studio/capture.ts` | 3.0: the MIDI capture buffer (the last phrase played, as notes) |
| `src/studio/ui/baker.ts`, `AudioEdit.tsx`, `flexEdit.ts` | 3.0: the background baker, and the audio editor's time and pitch, Flex, transients and takes panels |
| `src/theory/gamakas.ts` | 3.0: the named gamaka library (shapes for drawn curve gamakas) |
| `src/studio/store.ts` | Studio state, undo/redo, autosave, region helpers (split, duplicate, snap) |
| `src/studio/open.ts` | Open a song from another screen in the Studio |
| `src/studio/ui/*` | Studio view, timeline, region editors, mixer, dial control, generator, master and export panels, styles |
| `src/compose/context.ts` | 3.0: the MusicalContext every composer reads (Sa, raga, tala and nadai, tempo, sections with energy, density and register plans, chord track); built from a generated song or a project, stored in the project's `compose.context` (schema 2) |
| `src/compose/chords/` | 3.0: chord model with Western, swara and Roman-numeral names; raga chord candidates (anya flagged); the Viterbi harmoniser (drone, modal, film, pop, cinematic) and progression suggestions; Chord ID from notes; block voicing; `progression.ts` (Phase 17, composer version 5) writes the chords of a song that has no tune yet: loops of four chords for the refrain, the verse and the other sections, priced by textbook rules and drawn by the seed |
| `src/studio/chordtrack.ts` | The chord track in a project (stored in `compose.context.chordTrack`), the project's melody, suggestions, choices for a span and audition notes |
| `src/studio/ui/ChordLane.tsx` | The chord lane above the timeline: add, change, resize, delete, hear, and Suggest (5 progressions) |
| `src/compose/part.ts` | 3.0: what a player writes (`TrackPart`), player settings and their parsing, child seeds, and the version of the composers (5 since Phase 17; a part keeps the version it was written with, and versions 3 and 4 are frozen) |
| `src/compose/groove.ts` | 3.0: groove templates (straight, swing, laid back, pushed, tisra to sankeerna), seeded humanising, fill strokes, the tihai solver and planner |
| `src/compose/composers/` | 3.0: the ten players (melody, hook, counter-melody, bass, keys, guitar, strings, drums, percussion, transitions), shared helpers and the registry; `slow.ts` writes the phrases of slow tunes since version 5 (Phase 17). Version 5 also ends every phrase half a beat early so that the tune can breathe, and its bass plays the note under a slash chord |
| `src/compose/eval/` | 3.0: the scorers (raga fit, hook strength, singability, chord-melody fit, groove fit, arrangement balance, novelty), each 0-1 with plain-English reasons, and the weighted total per player (`EVAL_VERSION`) |
| `src/compose/styles/` | 3.0: style profiles as data: the `StyleProfile` type and hand-written validator (`schema.ts`), the 64 shipped profiles (32 from 2.0, the 11 South Indian film styles of Phase 7b and 21 in the packs) (`profiles/*.json`, which also hold the 2.0 generator's frozen settings), a context from a profile's song form and the players it gives each role (`index.ts`) |
| `src/compose/styles/packs.ts` | 3.0 (7d): style packs (Kannada film, Hindi film, amapiano, K-pop structure, Hindustani basics; Phase 15: Arabic maqam, Javanese gamelan): their profiles' group, scales, talas, tempo range, sounds and the assumptions still to check |
| `src/theory/thaats.ts` | 3.0 (7d): the ten Hindustani thaats and the melakartas with the same notes |
| `src/compose/arrange/` | 3.0: arrangement by section: which players play in a section and rests at its end (`quietSpans`, `arrangePart`) |
| `src/studio/fromProfile.ts` | 3.0: a Studio project from a style profile: a track per player on the profile's presets, a drone track, markers, tempo map and the stored context, the players' parts written in |
| `tools/listen-pack.ts` | Renders N songs per style profile to WAV (headless Edge, Studio engine) with a rating sheet, for listening tests; output is git-ignored |
| `src/compose/batch.ts` | 3.0: idea batches: N ideas from child seeds, scored, a diversity filter (at most 50% shared 4-note figures), ranked with reasons; `runBatches` runs several batches (in the compose worker) |
| `src/compose/themes.ts` | 3.0 (7c): the theme engine: a 3-8 note theme in a raga, augmentation, diminution, inversion within the raga, the theme in a related raga (graha bhedam rotations and similar ragas), re-scoring by mood (heroic, sad, tense, triumphant), and scenes from markers with one variation each |
| `src/studio/ideas.ts` | 3.0 (7c): idea batches for a project: the tune slot (melody or hook player) and the groove slot (drums or percussion), the worker jobs, merging and ranking, using "tune from A, groove from B" (the other parts can follow) and audition excerpts |
| `src/studio/quickmix.ts` | 3.0 (7c): Quick mix outside the Mixer: measure each track, apply a mix style, and the mix style that suits a style profile |
| `src/ui/IdeasPanel.tsx` | The compare-3 ideas of 2.0 and, in 3.0, `IdeaBatchPanel`: 12 idea cards with scores, reasons, audition, stars, combine (used by the wizard and by Generate) |
| `src/studio/ui/ThemePanel.tsx` | 3.0 (7c): the theme engine in the Generate tab: pick a theme from a track, audition variations, set a variation and mood per scene, write the theme on the scenes |
| `src/ui/SongWizard.tsx` | 3.0 (7c): the 8-step production wizard (situation, language, raga, style, form, voice, ideas, mix) |
| `src/studio/recentMelodies.ts` | The lead lines of the user's last 10 songs, kept on the device, for the novelty score |
| `src/compose/levels.ts` | 3.0: the four levels (Simple, Musical, Expert, Creative) |
| `src/compose/regen.ts` | 3.0: rewriting one bar range of a part while keeping the rest |
| `src/compose/song.ts`, `src/compose/worker.ts` | 3.0: running a batch of player jobs (melody first) and the Web Worker that runs them |
| `src/studio/players.ts` | A track's player settings (`Track.player`), default players by role, the context a player hears, writing a part into a track |
| `src/studio/composeClient.ts` | Sends player jobs to the worker, with a main-thread fallback |
| `src/studio/ui/PlayerPanel.tsx` | The Player tab: player, style, level, complexity/intensity pad, Write part, New idea (also in the loop range), Write all parts, and the Song context editor |
| `src/studio/mix/plan.ts` | 3.0 (Phase 10): the AudioGraphPlan (pure data): tracks, aux, group and VCA buses, the Room and Echo returns the old sends feed, sends, sidechains, mute/solo through buses, a topological order; a routing loop is refused with a message that names it |
| `src/studio/mix/rackspecs.ts`, `rack.ts` | 3.0 (Phase 10): the effects rack: 21 insert effects (8-band EQ, compressor with sidechain, multiband compressor, de-esser, gate, transient shaper, convolution reverb, echo, saturation, stereo imager, and the 11 pedal units), built from native Web Audio nodes so live and offline match; latency and tail per rack |
| `src/studio/mix/registry.ts` | 3.0 (Phase 10): a stable id for every automatable parameter of a track, bus or the master (volume, pan, sends, EQ, compressor threshold, width, synth macros, every rack parameter) with its range and default |
| `src/studio/mix/ops.ts` | 3.0 (Phase 10): pure mixer edits: buses, outputs, sends, VCA, track stacks, inserts (add, move, toggle, remove, set), each checked for routing loops |
| `src/studio/mix/autorec.ts`, `src/studio/ui/autowrite.ts` | 3.0 (Phase 10): writing automation: freehand strokes, ramps, and Touch and Latch writing from mixer controls while playing |
| `src/studio/audio/harmony.ts` | 3.0 (Phase 10): harmony tracks from a sung line (each note moved a number of raga notes), auto-tune on several vocal tracks at once |
| `src/engine/seeded.ts` | 3.0 (Phase 10): seeded noise for the engines, so a render repeats exactly |
| `src/studio/master/dsp.ts` | 3.0 (Phase 11): the mastering assistant's DSP, pure and DOM-free: BS.1770 integrated and short-term loudness, a 4x polyphase FIR true-peak detector, octave-band analysis, correlation and width, target curves by style family, the chain (corrective EQ, three-band glue, warmth, width, look-ahead true-peak limiter), the loudness fit and `suggest()` |
| `src/studio/master/worklet.ts`, `node.ts` | 3.0 (Phase 11): the chain as an AudioWorklet (the same kernel as the export), loaded once per audio context; settings arrive with the node so an offline render has them from its first sample |
| `src/studio/master/encode.ts`, `exportjob.ts`, `export.worker.ts`, `exportClient.ts` | 3.0 (Phase 11): WAV (16/24/32-bit float) and MP3 (LAME via `@breezystack/lamejs`, loaded on demand) encoders; the export job (master or loudness match, measure, encode, report) and mastering analysis in a worker; cancelling terminates the worker |
| `src/studio/mix/partition.ts` | 3.0 (Phase 11): groups of tracks that can render in separate offline contexts and be summed (tracks that meet in a non-linear bus or a sidechain stay together) |
| `src/studio/freeze.ts` | 3.0 (Phase 11): the freeze key (a hash of everything a frozen file depends on), whether a freeze is still valid, and why a track cannot be frozen |
| `src/studio/midi/musicxml.ts` | 3.0 (Phase 11): MusicXML 4.0 export of the pitched tracks (1/24-beat grid, ties across bar lines, chords, meter changes, tempo) |
| `src/studio/ui/MasterAssistant.tsx` | 3.0 (Phase 11): the mastering assistant panel: character, loudness, Analyse and master, A/B at matched loudness, mono check, analysis table, tone chart, EQ, width and warmth |
| `src/studio/selftestMaster.ts` | 3.0 (Phase 11): browser audio checks for mastering, export, parallel rendering and freeze |
| `src/compose/personal.ts` | 3.0 (Phase 13): the user's own style: song samples (step, rhythm and chord sequences), the variable-order n-gram model, and the prior the melody, hook and counter-melody players and the harmoniser can take |
| `src/theory/prosody.ts` | 3.0 (Phase 13): syllables of a Tamil, Telugu, Malayalam or Kannada line (script or Latin letters) with their sounds, vowel length, weight and stress |
| `src/compose/lyricfit.ts` | 3.0 (Phase 13): setting syllables on a phrase by dynamic programming: on its notes as they are, or by re-timing it; phrases of a tune and their windows |
| `src/studio/lyrics.ts` | 3.0 (Phase 13): a lyric sheet on a track's phrases, writing words into notes (`StudioNote.ly`) and reading them back |
| `src/studio/sections.ts` | 3.0 (Phase 13): whole-section edits (move, repeat, delete, trim, insert, rename; Phase 17: split, join, move a border, change the kind) with everything in the section, and tempo scaling of a stretch |
| `src/studio/actions.ts` | 3.0 (Phase 13): typed project edits (`Action`), applied as pure transforms, described in words, and the differences between two versions of a project |
| `src/studio/command.ts` | 3.0 (Phase 13): the assistant's grammar: sentences in English and transliterated Tamil, Telugu and Malayalam to actions |
| `src/studio/critic.ts` | 3.0 (Phase 13): the arrangement critic: rules measured by the scorers, each with a fix that has been tried and raises its measure. Since Phase 17 it leaves a second voice, a gamelan's metal bars and a drone alone where a rule is not meant for them |
| `src/studio/personal.ts`, `makeSong.ts` | 3.0 (Phase 13): the songs learned (kept in IndexedDB) and their model; a new project from a sentence |
| `src/studio/ui/AssistantPanel.tsx`, `LyricsPanel.tsx`, `MyStylePanel.tsx` | 3.0 (Phase 13): the Assistant tab (requests and the arrangement check), the Lyrics and guide vocal card and the My style card of the Generate tab |
| `src/theory/tuning.ts`, `src/theory/scales.ts` | 3.0 (Phase 15): the 22 shrutis, just ratios for a raga, and the world scales with their cents (kept apart from the ragas) |
| `src/studio/tuning.ts`, `src/studio/ui/TuningPanel.tsx` | 3.0 (Phase 15): the tuning of a project (equal, just, the scale's own, custom cents per swara), read by every engine, auto-tune, Flex-Pitch and the exporters; the panel behind the raga name in the toolbar |
| `src/studio/midi/bends.ts` | 3.0 (Phase 15): tuned notes as pitch bend: one channel for a single line, MPE member channels for chords |
| `src/compose/composers/world.ts` | 3.0 (Phase 15): the player styles of the maqam and gamelan packs (the recipe for a pack is in [WORLD_PACKS.md](WORLD_PACKS.md)) |
| `src/studio/instruments/phones.ts`, `sing.ts`, `guide.ts` | 3.0 (Phase 16): the guide voice: the sounds of each syllable as a timeline, what each note of a track sings (words, a vowel, swara names), and the voice itself as Web Audio nodes |
| `src/studio/guideVocal.ts`, `src/studio/ui/GuideVocal.tsx` | 3.0 (Phase 16): a track that sings another track's tune and follows its edits, and its controls |
| `src/studio/ui/ArrangerLane.tsx` | 3.0 (Phase 17): the sections as blocks above the chords: drag to move or copy, resize, split, join, rename, delete |
| `src/studio/templates.ts`, `src/studio/ui/TemplateDialog.tsx` | 3.0 (Phase 17): 30 project templates by film situation and style, and the user's own; the dialog that opens them |
| `src/studio/live.ts` | 3.0 (Phase 17): live loops, pure: where a launch falls in the tala, what each track plays, the project the engine plays while a performance goes on, and the arrangement written from it |
| `src/studio/ui/liveStore.ts`, `LivePanel.tsx` | 3.0 (Phase 17): the performance that is on and the clock that keeps the engine's project ahead of it; the grid of tracks by sections |
| `src/studio/sheet/` | 3.0 (Phase 17): the score of a track, pure except `words.ts`: rhythm as it is written down (`rhythm.ts`), letters, clefs and key signatures (`spelling.ts`), what is printed (`music.ts`), the two layouts (`staff.ts`, `swara.ts`) and the texts they share (`rows.ts`), pages (`sheet.ts`, `page.ts`), notation signs drawn for this app (`glyphs.ts`), the same pages as SVG (`svg.ts`) and as PDF (`pdf.ts`, `fonts.ts`), and words in Indian scripts as images (`words.ts`) |
| `src/studio/ui/ScoreDialog.tsx` | 3.0 (Phase 17): the score dialog: what to print, the preview, Save PDF |
| `src/studio/surface.ts` | 3.0 (Phase 17): the play surface, pure: which swara is where on pads, keys and strips, what fits on a screen, the pitch along a strip, and how touches become notes with gamakas at the place in the song where they were played |
| `src/studio/touch.ts` | 3.0 (Phase 17): the sound of the play surface: fingers on a track's instrument, each with its own pitch and vibrato, through the track's strip while the song plays |
| `src/studio/ui/PlaySurface.tsx`, `hands.ts`, `surfaceStore.ts` | 3.0 (Phase 17): the Play surface tab; fingers, mouse and letters on it, with their light and trails; its settings, recording and "Keep what I played" |
| `src/engine/curve.ts` | 3.0 (Phase 17): starts a pitch or gain curve so that every Chromium plays it: nothing else may be set on the parameter before it |
| `src/studio/selftestTuning.ts`, `selftestVoice.ts`, `selftestLive.ts`, `selftestTouch.ts`, `selftestCapture.ts` | 3.0 (Phases 15 to 17): browser audio checks for tuning, the guide voice, live loops and the play surface; capture of live playback exact to the sample |

## Phases

- [x] Phase 1: audit and plan
- [x] Phase 2: project model, timeline, transport, track system, scheduling
- [x] Phase 3: piano roll, drum editor, instrument selection
- [x] Phase 4: generator to editable multi-track project, per-track regeneration, rule-based assistant, lyric fit
- [x] Phase 5: audio recording and import, mixer, effects, volume and pan automation
- [x] Phase 6: offline render: WAV 16/24-bit, stems, MIDI, project files, loudness report, mastering presets
- [ ] Phase 7: polish and performance (partly done; see Remaining)

## Status by area

| Area | Done | Not done |
|---|---|---|
| Timeline | Regions per section; move (also to another track of the same kind), resize, trim from the left, split at playhead (`S`), duplicate (`Ctrl+D`), delete; snap (bar, beat, 1/2 to 1/16, triplets); zoom (buttons, `+`/`-`, `Ctrl`+wheel); markers (double-click to add, rename, right-click to delete, click to jump); loop range by dragging the ruler strip; playhead follow; region previews (notes, hits, waveform); 2.0: tempo map (jumps and linear ramps) and meter changes; 3.0 (Phase 17): an arranger lane that moves, copies, splits, joins, renames and deletes whole sections with everything in them; 30 project templates by film situation and style, and your own | Multi-region selection, copy/paste, region mute |
| Chords (3.0) | A chord lane above the tracks: double-click a bar to add the best raga chord, click a chord to pick from raga-safe chords (Western and swara names) or hear it, drag its edge to resize, right-click to delete; harmony styles drone, modal, film, pop loop and cinematic; Suggest gives 5 whole-song progressions to hear and use, fitted to the tune, or drawn from the raga and the sections when there is no tune yet; a new song starts with such a progression (Phase 17); stored in the project's context at schema 2 | Parts that rewrite themselves when a chord changes (write the part again); borrowed (anya) chords in the lane; chords from audio (Phase 12) |
| Players (3.0) | A Player tab for each track: ten players (melody, hook, counter-melody, bass, keys, guitar, strings, drums, percussion, transitions) with their styles, a complexity/intensity pad, Follow the chord track, Lock; four levels (Simple, Musical, Expert, Creative); Write part, New idea, New idea in the loop range, Write all parts (one undo step); runs in a worker; the Song context editor (nadai, section kinds, energy and density); settings stored on the track at schema 2; Expert and Creative pick by the scorers and show why; Phase 13: a My style slider on melody, hook and counter-melody players | Automatic rewrite after a chord edit |
| Transport | Play/pause, stop, go to start, record, loop, metronome with accented downbeat, one-bar count-in, bars.beats.sixteenths and min:sec display, BPM, meter, Sa; 3.0: punch and loop recording into takes (Phase 9), tuning (Phase 15) | — |
| Play surface (3.0, Phase 17) | Pads, keys or glide strips with the notes of the raga only, a kit's pads or the 1.4.0 strokes, for several fingers, the mouse and the letters of the computer keyboard; slides become gamakas, moving up and down makes vibrato; Record and Keep what I played write into the track, as played or on a grid; fills the screen | Arpeggiators, guitar strums and the automatic pedal under the fingers; its own layouts |
| Piano roll | Add (click), move, resize, delete (double-click or `Del`), box select, `Shift` multi-select, arrow nudge and transpose; velocity lane; quantize with strength and swing; humanize; transpose and octave; raga snap while drawing; fix-to-raga; legato; raga-safe chords; ghost notes from other tracks; swara labels on the keyboard; out-of-raga rows shaded; type swaras (`S R G , P D S'`) to append notes; 2.0: articulations for the selected notes (staccato, accent, ghost note, slide-in and the instrument's own techniques) with a mark on each note, and on plucked strings the strum, picking, voicing, smooth-changes and chord-style controls ; 3.0 (Phase 8): a gamaka editor, controller lanes, tuplets, note chance, step input from a MIDI keyboard | Strum direction per chord |
| Drums | Step grid that follows Snap; palettes for drum kit, mridangam, tabla, folk and temple; velocity for new hits, soft hits with `Shift`; quantize, humanize, clear; preview by clicking a sound name; 2.0: rows follow the chosen kit's own pads, or a sampled kit's pads ; 3.0 (Phase 8): a drum machine with per-lane length, rate and swing, flams, rolls and chance | Per-hit velocity editing after entry |
| Instruments | 21 synthesised voices plus tanpura, chosen per track; 2.0 and 3.0: 174 factory presets on 8 engines, 18 drum kits, a sound browser with user presets, folders, favourites and packs, an instrument editor for every engine parameter and per-pad kit settings (laid out per studio: keyboard, synthesizer, guitar, bass and others), a sampler for your own samples, an amp and pedalboard of 11 effect units on every 2.0 instrument, a sustain pedal and sympathetic resonance, bow strokes and swell, tonguing and flutter-tongue, an arpeggiator and a step sequencer | A recorded sustain pedal (CC 64) |
| South Indian library | 26 styles, including 9 Tamil 2020s and 3 Telugu (mass, janapadam, melody); 18 kits; parai, thavil, mridangam, tabla, kanjira, ghatam and temple strokes | Audio loop library |
| Generator | Style generator (style, raga, Sa, BPM, length, seed, catchy hook, drone); bring in the current song from Create, Tamil 2020s or Compose; **New take** re-writes one generated track and leaves all others untouched; 2.0 (preview.4): "Melody feel" choice (match the style, any of 23 feels, or the original 1.x melody writer so older takes reproduce) | Generating into a time range of an existing project |
| Assistant and lyrics | Rule-based parser for style (Tamil and Telugu), raga name or mood, tempo, key, tala, drums, instruments, drone, length, hook, density, gamaka; shows what it understood; 3.0 (Phase 13): an Assistant tab that edits the open song from a sentence (25 kinds of edit, English and transliterated Tamil, Telugu and Malayalam, a plan and a list of differences first, one undo step) and an arrangement check with one-tap fixes; lyrics fitted to the tune in Tamil, Telugu and Malayalam (syllables with long vowels marked, words placed on the notes or the phrase re-timed, line split, words shown on the notes and exported to MusicXML and MIDI); Phase 16: a guide vocal that sings the tune with its words, a vowel or the swara names, follows the tune and can be saved alone as a WAV | Free-form conversation; Hindi lyrics; sentences in Tamil, Telugu or Malayalam script |
| Recording and audio | Record from the default microphone onto the armed audio track (an audio track is created if none exists), count-in, timer-jitter correction, manual latency offset, input monitoring; import WAV/MP3/OGG/M4A/FLAC (whatever the platform decoder supports); clip gain, fade in/out, start offset, normalize; split and trim; 2.0 (preview.4): auto-tune on audio regions (natural, pop or hard presets; retune speed, amount, humanize; notes from the song raga or all 12), non-destructive, with Remove to go back to the original recording; one-click vocal sound presets (pop, ballad, rap, phone, double); 3.0: several armed tracks with their own input device and channel, punch and loop takes with swipe comping, MIDI capture, latency per device, time-stretch and tempo follow, pitch shift, Flex-Pitch, transients, quantise and slicing, fade shapes | Flex timing, live (streamed) stretching, destructive editing |
| Mixer and effects | Per track: low shelf, mid peak and high shelf EQ, compressor (threshold, ratio), drive, reverb and delay sends, pan, fader, mute, solo, peak meter. Master: EQ, glue compressor, limiter ceiling, reverb room size (applies live), echo time and feedback, fader, meter; 2.0 (preview.4): Quick mix measures each track's loudness and sets faders, pans, EQ, compression and sends from one of 5 mix styles (balanced, vocal up front, club, cinematic, lo-fi), as one undo step; 3.0 (Phase 10): insert effects on every track, bus and the master (21 effects, an editor for each), aux buses with pre- or post-fader sends, track stacks (group buses) that fold in the arrange view, VCA faders, an output choice per track and bus, sidechain inputs on the compressor and gate, routing loops refused with a message, a full vocal chain in one click, harmony tracks in the raga, auto-tune on every vocal track at once, and Quick mix that stacks the drums on a bus (the club style ducks the bass under them) | Plug-in formats (VST/AU), user-imported impulse responses, surround |
| Automation | 3.0 (Phase 10): a lane for any registered parameter of a track (mixer, sends, insert effects, synth macros): click to add, drag to move, double-click to delete, the Draw tool for freehand strokes, Shift-drag for a straight ramp, clear; Touch and Latch write from the mixer while playing; played back live, across loops and in exports | Automation lanes for buses and the master in the arrange view (the engine plays them; there is no UI to draw them) |
| Mastering and export | 5 master-channel presets; 3.0 (Phase 11): the mastering assistant (analysis of loudness, short-term maximum, true peak, octave-band tone against a style target, correlation and width; corrective EQ at most ±6 dB at three points, three-band glue, warmth, width and a true-peak limiter; characters Transparent, Warm, Punchy and Clean; loudness targets −14, −16, −11, −9 and −23 LUFS; loudness-matched A/B and mono check; the same kernel live (AudioWorklet) and in the export); without the assistant, loudness targets with a true-peak ceiling as before; WAV 16-bit (TPDF dither), 24-bit or 32-bit float, MP3 128 to 320 kbps, 44.1, 48 or 96 kHz (MP3: 44.1 or 48); the whole song, the loop or the selected region; cancel; an export report (integrated and loudest-3-s loudness, sample and true peak, range, before and after; can be saved as text); stems as a .zip of WAVs; MIDI type 1 with the performed strums, arpeggios and patterns (Phase 8); MusicXML scores; 3.0 (Phase 17): a track as a PDF score in staff or swara notation, with words, chords, sections and gamaka signs; project files with or without audio; MIDI import; track freeze; parallel rendering of the mix | DAWproject export |
| UX | Dark studio surface, resizable timeline/editor split (drag or arrow keys), rotary dials with keyboard support, tooltips on every control, undo label, unsaved-changes dot, Studio keyboard shortcuts | Touch-optimised editing on phones (the play surface is made for fingers; the editors work on phones but are designed for a mouse and keyboard) |

### Keyboard shortcuts (Studio tab)

`Space` play/pause · `Enter`/`Home` go to start · `R` record · `C` metronome · `L` loop · `S` split region at playhead ·
`Ctrl+D` duplicate region · `Del` delete selected region (outside the editor) or notes (in the piano roll) ·
`Ctrl+Z` / `Ctrl+Y` undo / redo · `Ctrl+S` save project · `+`/`-` zoom · arrows move notes (`Shift` = octave) ·
`Ctrl+A` select all notes. Number keys `1`–`9` still switch screens, except while **Live loops** is open: there they start a
section, and `0` stops every track. Other app letter shortcuts are off in the Studio. On the **Play surface** the three letter
rows play the swaras while that switch is on (Options), and none of them is a shortcut then. All shortcuts are off while a
dialog is open.

## Verification

Run on Windows 11 for v1.4.0:

- `npx tsc -b`: no errors.
- `npm test`: 42 passed, 1 skipped (the zip test needs Python). `tests/studio.test.ts` covers project save and
  reopen equality, migration of old or partial files, rejection of newer schemas, song-to-project note and hit
  preservation at absolute pitch, single-track regeneration, event compilation and region clipping, metronome accents,
  automation interpolation, solo, undo/redo with merged drags, split and duplicate, quantize/transpose/humanize, raga
  snap and chords, the assistant (Tamil and Telugu, moods, negations, no false key from "in a" or "sad"), WAV 16/24-bit
  headers and sample values, BS.1770 loudness of a 1 kHz sine (-20 LUFS expected), MIDI export and re-import, and a
  Telugu style producing a full project.
- `npm run build`: succeeds.
- Browser smoke test (Microsoft Edge headless with a fake microphone, against the production build; figures are from
  one run, and the generator seed differs per run): generated an
  arrangement from "fast kuthu in mohanam with nadaswaram and whistle, 132 bpm" (6 tracks, 48 regions); playback
  advanced the position; added a note and undid it; opened a drum region (58 hits); played with the mixer open
  (7 strips); added 2 automation points; recorded from the microphone (new audio track and clip); exported MIDI
  (25.7 KB), a 24-bit WAV mix (31.6 MB, -14.6 LUFS integrated against the -14 LUFS target, held back by the -1 dB peak
  ceiling) and stems (221 MB zip); saved the project, cleared autosave, reloaded, reopened the file and confirmed the
  project is identical. No console errors.

Known test-environment quirk: on this machine a whole-suite Vitest run occasionally fails at worker start-up with
"failed to find the current suite" and reports "no tests". Every file passes on its own and a re-run passes; this is
not related to the code under test.

## Remaining and known limitations

Done since 1.4 (see the 2.0 roadmap): tempo and meter maps, sampled instruments from your own samples, editable
instrument parameters, and an effect chain on every 2.0 instrument.

- Time-stretch and pitch shift are baked into a new clip, so a change takes a moment before it is heard. Flex edits
  pitch only, not timing, and sampler loops do not follow the tempo.
- The master channel's own limiter (separate from the mastering assistant) is still a fast compressor, so without the
  assistant peaks can pass its ceiling by a fraction of a dB; the export gain respects the measured true peak. With
  the assistant on, its true-peak limiter holds the ceiling.
- Mastering (Phase 11): target curves are general assumptions per style family, not measured references; the
  assistant analyses the whole song or nothing (a range is exported, not analysed); MP3 encoding is single-threaded
  JavaScript (about 10 s for a two-minute song on the dev laptop, in a worker). There is no DAWproject export.
- Freeze (Phase 11): a frozen file is 32-bit float at the playback sample rate, so a long song costs about 80 MB of
  memory and storage per frozen track; tracks whose inserts listen to a sidechain cannot be frozen; unfreezing keeps
  the file (undo can bring the freeze back).
- Buses, sends, inserts and automation (Phase 10): 32 tracks with three inserts each still drop out when they play
  live unfrozen on the dev laptop; frozen they play without dropouts (Phase 11). The gate, de-esser and
  sidechain detectors have one fixed time constant each. Bus and master automation have no lanes in the arrange
  view. Convolution reverb uses impulse responses generated in code; you cannot import your own yet. A harmony track
  is made from the voice as it sounds when you make it, so it does not follow later changes to the voice.
- Assistant (Phase 13): it knows the words in its table and nothing else; it works on whole sections, not on single bars or
  notes; "remove" takes a track out rather than muting it (undo brings it back). Audio tracks do not follow a key or raga
  change.
- Lyrics (Phase 13): Latin spelling does not show whether e and o are long, so single letters are judged by a short word
  list and word endings; click a syllable to correct it. Re-timing uses the tune's pitches at the new times, so a
  phrase with many short notes loses some of them.
- My style (Phase 13): the model counts figures; it does not know why you chose them, and a song written by the players
  and never changed teaches it the players' habits.
- No MPE input and no konnakol entry yet (Phase 8 deferred F8.5 and F8.6). Chords in a tuning are exported as MPE.
- Tuning (Phase 15): one scale and one tuning per project. Drums and recorded audio are not retuned, and MusicXML can only
  write quarter tones.
- Guide vocal (Phase 16): a synthetic voice with plain vowels, meant for learning a tune. It sings one line (the top note
  of a chord) and reads no Hindi.
- Chords of a new song (Phase 17, `compose/chords/progression.ts`): the prices of chord moves, loops and endings are
  textbook harmony and assumptions of ours, not figures from RESEARCH.md. They were measured and not yet judged by ear. In
  about one fresh song in five the guitar, the cellos and the bass come close to each other in the low register; the
  arrangement check finds the place and moves one of them.
- Live loops (Phase 17): one tempo (the song's first), and no automation of buses and the master while they play or in the
  arrangement written from them. A change can come at the earliest 0.3 s after a tap. When a change is taken back after a
  long note has begun, that note still ends where the change was to come; the written arrangement has it in full. A performance is not saved with the
  project: write it to the timeline or it is gone when the next one starts.
- Score (Phase 17): one track at a time, without drums and recordings. Rhythms are written as simply as they can be, so a
  freely played passage is printed on the nearest sensible note values. Both notations follow general practice and have not
  been checked by a musician.
- Play surface (Phase 17): arpeggiators, guitar strums and the automatic pedal are heard on playback and not under the
  fingers; vibrato by moving works only on sounds with a mod wheel; the 1.4.0 voices hold one pitch for each note, so a slide
  plays the next swara. Its settings belong to the device, not to the project. Recording takes off the delay that the
  browser reports for the touch and the output; what a Bluetooth speaker adds may not be reported.
- Input latency is corrected by a manual offset for each input device (Master & export panel); the device's reported
  output latency is shown as a guide, and there is no loopback measurement.
- Audio clips live in this device's browser storage (IndexedDB). A plain project file reopened on another device has
  no audio; use **Save project + audio** to carry it.
- Long projects use a lot of memory when exporting stems (each stem is rendered in full before it is encoded).
- The Studio is laid out for desktop. It runs on Android, and the play surface is made for a touch screen, but editing is
  cramped on a phone.
