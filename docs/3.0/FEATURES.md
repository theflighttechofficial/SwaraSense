# SwaraSense 3.0 feature specs

One entry per feature, grouped by phase. Phases 6–11 keep the numbering of `docs/STUDIO_2_ROADMAP.md`; phases 12–17 are new.

Each entry gives:

- **What:** what the user gets.
- **Why:** the Logic or DAW feature it matches, or the gap it fills.
- **Method:** how to build it.
- **Data:** model and schema changes.
- **UI:** where it shows.
- **Done when:** acceptance tests.

**Value and effort** are scored 1–5 (5 = most valuable, or most work). The ranked list is in the master plan.

The rules in CLAUDE.md (offline, seeds, frozen versions, schema, no copyrighted melodies) apply to every entry.

---

## Phase 6: Musical context, chord track and composition engines

### F6.1 MusicalContext (value 5, effort 3)
- **What:** One shared description of the song that every composer reads, so all parts fit together.
- **Why:** Logic's Session Players work because they all follow the Chord Track and the song's sections. SwaraSense's `generateSong` builds every part inside one function (`src/generate/arrange.ts`), so a single part can't be redone against the others.
- **Method:**
  - Create `src/compose/context.ts`, with this `MusicalContext`:
    - `sa` (MIDI pitch), `raga` (id from `src/theory/ragas.ts`), `tala` (id + angas + nadai), and `tempoMap` (reuse `src/studio/tempo.ts`).
    - `sections[]`: kind, start, end, energy 0–1, `density`, `registerPlan`.
    - `chordTrack` (F6.2), `melodyGuide?` (the lead line, once written), `grooveTemplate` (F6.6) and `styleProfileId` (F7.1).
    - `seed` and `generatorVersion`.
  - Build it from today's `Song` (`fromSong.ts`) and from the Studio project, so existing songs can use the new composers.
  - Composers return `TrackPart` objects (notes + articulations + CC). They never touch the store.
- **Data:** Schema 4 adds an optional `context` block to the project. `schemaFor()` writes schema 4 only when the block is present.
- **UI:** A slim "Song context" header in the Studio showing raga, Sa, tala, tempo and sections, each editable.
- **Done when:**
  - A context round-trips through JSON.
  - A context built from a v2 `Song` gives the same sections and raga.
  - `src/compose/**` imports nothing from the engine, the DOM or React (enforced by a lint rule or a test that scans imports).

### F6.2 Chord Track with raga-aware harmony (value 5, effort 3)
- **What:**
  - A global track of chords that all composers follow. The user can edit it, ask for it to be generated, or detect it from MIDI.
  - Chords are labelled two ways: Western names (Am7) and swara names (Ri-Ma-Dha).
- **Why:** Logic's Chord Track and Chord ID (12.3) are the backbone of Session Players. Today SwaraSense's harmony (`src/generate/harmony.ts`, 168 lines) is internal to the generator.
- **Method:**
  - Model: `ChordEvent { t, d, root (semitones from Sa), quality, extensions[], bass?, function?, ragaSafe: boolean }`.
  - **Harmoniser:**
    - Build chord candidates only from the raga's notes, with optional "borrowed" chords flagged as anya.
    - Score each candidate per melody segment: it contains the strong-beat melody notes, smooth bass motion, and the cadence fits the section end.
    - Use Viterbi/dynamic programming over candidates per half-bar. All choices are deterministic for a seed: the Rng breaks ties only.
  - **Modes:**
    - `drone`: Sa–Pa only, classical.
    - `modal`: raga triads and sus chords.
    - `film`: Ilaiyaraaja-style counterpoint-friendly harmony, with inversions and pedal points.
    - `pop`: four-chord loops inside the raga.
    - `cinematic`: slow, wide voicings.
  - **Chord ID from MIDI:**
    - Window the notes by beat.
    - Pitch-class histogram weighted by duration and beat strength.
    - Match against chord templates, then smooth with dynamic programming (penalty for changing chords).
    - Chord ID from audio comes in Phase 12 (F12.3).
- **Data:** `project.chordTrack: ChordEvent[]` (schema 4).
- **UI:**
  - A chord lane above the timeline. Click a chord to pick from raga-safe options; drag edges to resize.
  - A "Suggest progression" menu offering 5 variants, each auditioned through the Keys player.
- **Done when:**
  - Every chord the harmoniser produces in `modal` mode uses only raga notes.
  - Chord ID on generated parts recovers the chord track at ≥ 90% of beats on 50 seeds.
  - Editing a chord re-voices only the followers that are set to follow.

### F6.3 Session-Player-style composers (value 5, effort 4)
- **What:** Separate composers for melody, hook, counter-melody, bass, keys, guitar, strings, drums and Indian percussion. Each has **Complexity** and **Intensity** controls, a style (player) and "Follow chord track: on/off".
- **Why:**
  - Logic has Drummer, Bass Player, Keyboard Player and Synth Player (12), each with complexity and intensity.
  - SwaraSense's roadmap Phase 6 asks for these engines with four intelligence levels.
- **Method:**
  - One file per composer in `src/compose/composers/`. Signature: `(ctx, params, rng) → TrackPart`.
  - Built in layers:
    1. **Rhythm skeleton:** from the groove template and the tala angas, with density driven by intensity.
    2. **Pitch choice:** chord tones on strong beats, raga passing notes on weak ones. Bass adds approach notes, Keys adds voicings, and so on.
    3. **Technique layer:** bass slides, dead notes and pickups (as Logic's Bass Player has); guitar strums using the existing strum engine; strings in divisi, swells and tremolo; keys with sustain pedal (already exists).
    4. **Humanise:** timing and velocity from the groove template, seeded.
  - Complexity maps to vocabulary size:
    - Bass: root → root+fifth → walking → syncopated with fills.
    - Keys: block → broken → arpeggio → comping with extensions.
  - Intensity maps to velocity, density and register.
  - Port existing parts as "classic" players. Today's bass styles are `root, walking, syncopated, pulse, kuthu` (`src/generate/styles.ts`). The ported players must reproduce them, so old styles still work.
- **Data:** Per track `player: { composer, style, complexity, intensity, follow, seed, version }`.
- **UI:**
  - A "Player" panel in the track inspector: style list, an XY pad for complexity/intensity (the same idea as Logic), and Regenerate and Lock buttons.
- **Done when:**
  - The property tests in CLAUDE.md §5 pass.
  - Bass notes on beat 1 of each chord equal the chord root (or the chosen inversion) in ≥ 95% of cases at complexity ≤ 0.5.
  - Changing intensity changes velocity and density monotonically.

### F6.4 Four intelligence levels and per-track regeneration (value 4, effort 2)
- **What:**
  - **Simple:** fixed patterns.
  - **Musical:** rules.
  - **Expert:** rules + scoring + choosing the best of N candidates.
  - **Creative:** Expert + controlled surprise (a lower score threshold plus a "novelty" bonus).
  - Regenerate any one track, section or bar range without touching the others.
- **Why:** This is in the roadmap's Phase 6. Logic regenerates per region.
- **Method:**
  - Expert and Creative call the composer K times with child seeds `hash(seed, i)`, score each candidate with `src/compose/eval` (F6.5), and keep the best.
  - The result is deterministic because the candidate seeds and the scorer are deterministic.
  - Range regeneration:
    - Lock notes outside the range.
    - Pass the boundary notes as constraints, so the joins are smooth: the first note is within 2 scale steps of the note before.
- **Done when:**
  - Regenerating bars 9–16 leaves the hash of every other bar unchanged.
  - The Expert level scores ≥ the Musical level on the F6.5 scorer for 90% of 100 seeds.

### F6.5 Composition scorers: the evaluation layer (value 5, effort 2)
- **What:** Deterministic measures of musical quality, used to pick candidates and to test the composers.
- **Why:** This is how the composer gets measurably better instead of just different.
- **Method:** Implement these in `src/compose/eval/`, each returning 0–1 with a short reason string.
  - `ragaFit`: share of notes in the raga, with ascent/descent order checked against arohanam/avarohanam for vakra ragas, characteristic phrases (prayogams) present, and the nyasa notes the raga prefers at phrase ends.
  - `hookStrength`: repetition with variation (A A A′ resolve; the README already has this shape), a short span (≤ a 9th), rhythmic identity, and its position in the section.
  - `singability`: range against the voice range, leap sizes, breathing gaps every 2–4 bars, and syllable slots when lyrics exist.
  - `chordMelodyFit`: strong-beat melody notes that are chord tones or deliberate suspensions.
  - `grooveFit`: how well hits align to the groove template and tala angas.
  - `arrangementBalance`: register clashes between parts (masking), density per section against the energy curve.
  - `novelty`: n-gram distance from the other candidates and from the user's last 10 songs (stored locally). Never compared against film songs.
- **Done when:** Each scorer has hand-made good and bad examples in its tests. The total score is a weighted sum, with weights per style profile.

### F6.6 Groove templates and tala-aware drums (value 4, effort 3)
- **What:** Drum and percussion composers that know talas (Adi, Rupaka, Misra Chapu, Khanda Chapu…), nadai (gati), 6/8 kuthu, and Western grids. They write fills before section changes.
- **Method:**
  - A groove template is `{ steps, accents, swing, microtiming[] }`.
  - Fill generator:
    - Density ramps up across the last 1–2 beats of a section.
    - Cymbal or chenda roll on the downbeat of the next section.
  - Mridangam and tabla patterns use solkattu syllable patterns (ta ka di mi, ta ka ju na).
  - Konnakol export comes later in F8.6.
  - Tihai builder: a phrase played 3 times with 2 gaps, landing on sama. Solve `3p + 2g = remaining beats` for whole-number p and g.
- **Done when:**
  - Every tihai lands exactly on sama, tested over all talas × nadais.
  - Fills occur only in the last bar before a section change.

---

## Phase 7: South Indian and world style composers, full-song wizard, themes

### F7.1 Style profiles as data (value 5, effort 2)
- **What:** Every style is a JSON document, not code, so new styles don't need new code.
- **Method:**
  - Schema `StyleProfile`:
    - Tempo range, metre/tala set, swing, and section form templates with energy curves.
    - Per-role players with complexity/intensity ranges, instrumentation (preset ids), and chord mode.
    - Gamaka style and depth; melody feel (reuse the 23 feels); hook type (`chant`, `loop4`, `aaa-resolve`, `call-response`); and scorer weights.
  - Validate profiles with a hand-written validator. No dependency.
  - Ship today's 32 styles converted into profiles. Their output must stay identical: a fingerprint test proves it.
- **Done when:** All 32 existing styles have profiles, and the fingerprint tests pass.

### F7.2 South Indian film style set (value 5, effort 3)

These are style rules taken from RESEARCH.md §4. They carry no composer names and no copied melodies.

| Profile | Key rules |
|---|---|
| **Folk-orchestral 80s (Tamil)** | **Instruments:** flute or violin opening phrase; parai/thappattai folk percussion under strings.<br>**Harmony:** raga melody over moving bass with counterpoint strings; interludes with call-and-response between flute and strings.<br>**Form:** tempo build into the charanam. |
| **Layered fusion (90s–2000s)** | **Instruments:** synth pads and choir layers (wordless "aa" choir via formant choir presets).<br>**Form:** free form without fixed pallavi/anupallavi repetition; a long atmospheric intro; a Sufi-style melisma option. |
| **Mass hook anthem (2020s Tamil)** | **Hook:** 1–2 word chant hook repeated (hook type `chant`), gang vocal chant placeholder, pauses (rests) for crowd cheers before the drop.<br>**Production:** 808 sub bass, rock guitar layer, Tanglish lyric slots. |
| **Telugu mass dance** | **Hook:** a 4-note loop hook (`loop4`) with no anupallavi.<br>**Rhythm and instruments:** folk percussion + EDM kick, nadaswaram/shehnai-like lead, high energy throughout. |
| **Dappankuthu** | **Rhythm:** 6/8 by default; layered parai, urumee and thavil; drum-led intro.<br>**Lead:** nadaswaram.<br>**Hook:** gaana-style talk-sing slot. |
| **Kerala melam** | **Rhythm:** chenda, ilathalam, kombu, kuzhal; tempo stages that halve in length (panchari-style 96→48→24→12→6 beat cycles), ending in a muri.<br>**Use:** for intros and climaxes. |
| **Malayalam melody (indie and film)** | **Melody:** melody-first, lyric-led phrasing; acoustic guitar, flute and strings; gentle gamaka.<br>**Harmony:** sparse chords. |
| **Malayalam rap / new-wave** | **Rhythm:** trap/boom-bap beat.<br>**Hook:** rap sections with a sung hook (the existing rap section kind), plus a Malayalam folk sample slot. |
| **Devotional (bhajan / kriti-light)** | **Rhythm:** tabla or mridangam, harmonium/tanpura drone, call-and-response, accelerando at the end. |
| **Carnatic concert (kriti form)** | **Form:** pallavi → anupallavi → charanam, sangati variations (each repeat adds a gamaka or an ornament), kalpanaswaram ending in a tihai.<br>**Rhythm:** mridangam composer.<br>**Harmony:** drone only. |
| **Hero BGM theme** | **Melody:** a theme motif of 3–5 notes in a high register on brass and strings.<br>**Rhythm:** taiko/chenda hits. Builds by orchestration layers. |

- **Done when:**
  - Each profile passes the property tests.
  - A panel of 3 listeners rates 10 renders per profile at ≥ 3.5/5 for "sounds like the style" (a manual check, logged).

### F7.3 Kannada, Bollywood and world packs (value 4, effort 3 per pack)
- **Kannada and Bollywood:** use the same profile format. Hindi film rules:
  - mukhda/antara form, dholak/dhol, and a harmonium option.
- **World packs** are profile + scale/tuning + groove + instrument presets. The first wave:
  - **Arabic maqam:**
    - Needs microtonal scales in cents (F15.1), with Bayati and Hijaz as starters.
    - Iqa' rhythms (maqsum, baladi), oud/ney presets.
  - **Amapiano:**
    - 110–115 BPM, log-drum bass (a new synth preset), jazzy 7th/9th chords, an offbeat shaker.
  - **K-pop structure:**
    - Verse, pre-chorus, chorus, a dance break and a key-lift bridge **[structure to verify from sources]**.
  - **Hindustani:**
    - Thaats/ragas mapped to the same raga model, teentaal/rupak/keherwa.
    - Alap → jor → jhala tempo stages.
  - **Later:**
    - Latin (clave-based), gamelan (slendro/pelog in cents), flamenco (Phrygian dominant, compás 12-beat), West African (bell patterns), Celtic, Chinese pentatonic.
- **Done when:** Each pack has a test that its scale and tala are right, and at least 3 profiles.

### F7.4 Full-song production wizard (value 5, effort 3)
- **What:** Grows the existing 4-step Song Wizard into a full production flow:
  1. Feeling and situation (the film scene types: hero intro, romance, sad, folk celebration, devotional, BGM).
  2. Language and region.
  3. Raga (suggested with the existing colour meters).
  4. Style profile.
  5. Form and length.
  6. Voice range and lyric language.
  7. A batch of 6–12 ideas to compare (F7.5).
  8. Arrange, mix (Quick mix exists) and master preview.
- **Done when:** A first-time user reaches a mixed song in ≤ 8 taps on default choices. A UI test covers the flow.

### F7.5 Idea batches: write many, compare, combine (value 5, effort 2)
- **What:**
  - Generate 6–12 hook or melody ideas at once, ranked by the scorers with plain-language reasons ("catchy, easy to sing, uses Kalyani's bright Ma").
  - Audition them, star favourites, and combine the best parts. Preview.4 already has "compare three ideas"; this extends it.
- **Why:** Keeravani wrote about 20 tunes for one scene and the team picked (RESEARCH.md §4).
- **Method:** Uses F6.4 child seeds. Diversity filtering: reject a candidate if its n-gram distance to an already-picked one is below a threshold.
- **Done when:** 12 ideas are generated within the budget. No two ideas share more than 50% of their 4-note n-grams.

### F7.6 Theme engine for BGM and leitmotifs (value 4, effort 3)
- **What:**
  - Define a theme of 3–8 notes in a raga.
  - The engine then makes variations: augmentation, diminution, inversion (within the raga), the theme in another raga (graha bhedam or a similar raga), and re-orchestration by mood (heroic, sad, tense, triumphant).
  - Variations can be placed on a film-scene timeline with markers.
- **Why:** Ilaiyaraaja-style BGM and Anirudh-style instrumental themes with recall (RESEARCH.md §4). Logic has no theme development tool.
- **Done when:** Every variation keeps the theme's contour signature (up and down pattern) except inversion, which mirrors it. Tests cover each transform.

---

## Phase 8: Piano roll, gamaka editor, drum machine

### F8.1 Pro piano roll (value 5, effort 4)
- **What:**
  - CC lanes, pitch bend, note probability, tuplets (3, 5, 7, plus khanda and misra nadai), and a chord tool (stamp raga chords).
  - Scale/raga folding (show only raga notes, like Live 13's "Fold to Scale").
  - MIDI input with step recording, an arpeggiator, legato/glue tools, velocity curves, and humanise with a seed.
- **Method:**
  - CC lanes are already modelled but not played (roadmap). Wire them to the engine scheduler with `setValueAtTime`/ramps.
  - MIDI export writes the CC, and the existing strum/arp limitation is fixed by "baking" strums and arps into notes on export.
- **Done when:**
  - CC64/CC1/CC11 and pitch bend play back and round-trip through MIDI export/import.
  - Probability is seeded per note, so a render is reproducible.

### F8.2 Gamaka editor (value 5, effort 3), SwaraSense's flagship differentiator
- **What:**
  - Draw and edit gamakas as pitch curves on any note.
  - A library of named gamakas per raga, each with a short explanation: kampita (oscillation), jaru (slide), nokku (stress from above), odukkal, orikkai, sphuritam, pratyahatam, khandippu.
  - Preview the curve and hear it on the selected instrument.
- **Method:**
  - Add a new gamaka representation: `curve: { t (0–1 of note), cents }[]` with spline interpolation. The existing `GamakaKind` set (`plain, slide, kampita, nokku, vibrato`, `src/generate/types.ts`) maps to preset curves.
  - **Tempo rule:** gamaka complexity drops as tempo rises (RESEARCH.md GamakaNet finding), for example `depthScale = clamp(1.2 − bpm/200)`.
  - **Rendering:**
    - Synth engines get the curve as `detune` automation.
    - Samples get playback-rate automation.
    - MIDI export writes pitch bend (already done for the old kinds), with the pitch bend range set by RPN.
  - Raga rules list which swaras take which gamakas. Start from the existing `raga.gamakaNotes` and extend it per raga. Achala swaras (Sa, Pa) stay plain unless the user overrides.
- **Done when:**
  - A curve round-trips through MIDI.
  - Rendered pitch, tracked with YIN (`src/analysis/yin.ts`), follows the curve within ±20 cents.
  - Old gamaka kinds render as before (fingerprint).

### F8.3 Drum machine and step sequencer (value 4, effort 3)
- **What:**
  - Pattern-based drums: per-lane length and rate, swing, probability, flams, rolls, ratchets, Euclidean fills, groove templates, and a fill generator.
  - Patterns can be chained on the timeline.
- **Why:** Logic's Step Sequencer and Live 13's new Step Sequencer (RESEARCH.md §3).
- **Done when:**
  - Drum patterns now play (they are modelled but not played today).
  - Euclidean(k, n) matches the reference algorithm for all k ≤ n ≤ 32.
  - Polymetric lanes stay in sync on sama.

### F8.4 Swara score view and Carnatic notation editor in the Studio (value 4, effort 2)
- **What:** Bring Compose's 7-script swara notation into the Studio as a view of any MIDI track, with tala lines (`|`, `||`) and speed marks. Edits sync both ways.

### F8.5 MPE and microtonal input (value 3, effort 3)
- **What:** Per-note pitch bend from MPE controllers recorded straight into gamaka curves.

### F8.6 Konnakol and solkattu (value 3, effort 2)
- **What:** Show drum parts as solkattu syllables. Type syllables to make patterns. A konnakol guide track uses formant voice syllables.

---

## Phase 9: Audio editing and recording

### F9.1 Time-stretch and pitch-shift (value 5, effort 3)
- **Method:**
  - Use Signalsmith Stretch (MIT, has a web/AudioNode build) in an AudioWorklet, instead of writing a phase vocoder.
  - Offline render uses the same code path.
- **Gives:** Tempo-follow for audio and sampler loops (the sampler has no time-stretch today), independent pitch shift with formant preservation for vocals, and pitch-shifting a recording into another Sa.
- **Done when:** A 120 BPM loop follows a 100 BPM project with an onset error under 10 ms. Pitch shift is ±12 semitones with no clicks.

### F9.2 Flex-Pitch-style note editing on audio (value 5, effort 4)
- **What:** Monophonic audio (voice, flute, violin) shown as notes with swara labels. Drag pitch, correct drift, flatten or deepen gamakas, and fix timing.
- **Method:**
  - Pitch track with YIN (already present).
  - Segment notes by steady regions and onsets.
  - Edit by re-pitching segments through F9.1's pitch shifter with crossfades.
  - Auto-tune already exists, so reuse its raga snapping.
- **Done when:** A test vocal with a known −40 cent error is corrected to within ±10 cents and its gamakas are preserved.

### F9.3 Slicing, transients, warping, crossfades (value 4, effort 3)
- **What:**
  - Transient detection (spectral flux onset detection).
  - Slice to sampler pads.
  - Warp markers and quantise audio to the grid or to tala.
  - Crossfade shapes on region edges.

### F9.4 Recording: inputs, arming, takes, loop recording, comping (value 4, effort 3)
- **What:**
  - Multiple inputs and meters, record arm, punch in and out.
  - Loop recording creates take folders, with Quick-Swipe-style comping: drag across takes to choose.
  - Flashback-style "capture what I just played" for MIDI input.
- **Android:** Measure and store latency per device (the offset setting exists). Warn when the round trip is above 80 ms.

---

## Phase 10: Mixer routing, effects and automation

### F10.1 Buses, groups, folders, sends, sidechain (value 5, effort 4)
- **What:** Aux buses with any number of sends (pre/post), track stacks (folders and summing groups), sidechain input for compressors and gates, and a VCA-style group gain.
- **Why:** There are no buses or sends today (README limitations). This is a basic pro-mix need.
- **Method:**
  - Move to an `AudioGraphPlan` built from the project.
  - A topological sort prevents cycles.
  - The same plan builds live and offline graphs (invariant 8).
- **Done when:**
  - A send to a reverb bus gives the same level as the old per-track send within 0.1 dB, so old projects sound the same.
  - Sidechain ducking measurably reduces the bass level on kicks.

### F10.2 Parameter registry and automation of any parameter (value 5, effort 3)
- **What:** Every instrument, effect and mixer parameter gets a stable id. Automation lanes for any of them, with draw, ramp and latch/touch recording from the UI.
- **Done when:**
  - Automating a filter cutoff renders identically live and offline (within tolerance).
  - Automation survives save and load.

### F10.3 Effects rack and new effects (value 4, effort 3)
- **What:**
  - Insert rack per track and bus.
  - Add a parametric EQ (8 bands), multiband compressor, de-esser, gate, transient shaper, convolution reverb (impulse responses made in-house or CC0), tape/saturation and a stereo imager.
  - The existing pedalboard units become rack effects.
- **Method:** AudioWorklet kernels only where native nodes can't do the job (true peak, multiband crossovers, de-esser detection).

### F10.4 Vocal chain and harmonies (value 4, effort 3)
- **What:**
  - A vocal preset chain (EQ, de-ess, compressor, plate, delay throw).
  - Harmony voices made from the raga by pitch-shifting a recorded vocal a 3rd or 5th above, staying in the raga.
  - Auto-tune for several voices (currently one).

---

## Phase 11: Mastering, export, performance

### F11.1 Mastering assistant (value 5, effort 3)
- **What:**
  - Analyses the whole song or a selected range: loudness (LUFS-I, short-term), true peak, spectrum against the style profile's target curve, stereo correlation and width.
  - Applies corrective EQ (up to ±6 dB on 3 points, as Logic does), multiband glue, width and a true-peak limiter.
  - Characters: Transparent, Warm, Punchy, Clean.
  - The loudness target defaults to −14 LUFS-I, with a "film/dance loud" option at about −9 **[choose after measuring]**.
  - A/B with matched loudness, and a mono check.
- **Why:** Logic's Mastering Assistant (RESEARCH.md §2). SwaraSense has mastering presets and a loudness meter today (README).
- **Done when:**
  - The output meets its target within ±0.5 LU.
  - True peak stays under −1 dBTP with 4× oversampled measurement.

### F11.2 Export (value 4, effort 2)
- **What:**
  - MP3 via on-demand LGPL lamejs (already planned), float 32-bit WAV, 44.1/48/96 kHz.
  - Export a selection or loop range, cancel an export, and an export report (loudness, peak, length).
  - DAWproject export (an open format other DAWs read; Cubase 15 supports it) **[check the spec licence before building]**.
  - MusicXML for scores; MIDI with baked strums and arps.

### F11.3 Performance work (value 4, effort 3)
- **Method:**
  - Render tracks in parallel `OfflineAudioContext`s, then mix (planned in the roadmap).
  - Freeze tracks.
  - Move composition to a worker.
  - Virtualise long piano-roll lists.
- **Target:** The budgets in CLAUDE.md §6.

---

## Phase 12 (new): Audio intelligence, as an optional model pack

### F12.1 Model packs (value 4, effort 2)
- **What:**
  - `.swaramodel` files, imported like `.swarapack`.
  - A manifest lists name, version, licence, size, SHA-256 and the runtime (`onnx-wasm`, `onnx-webgpu`).
  - Stored in IndexedDB; can be removed.
  - The app works fully without them.
- **Method:** onnxruntime-web loaded on demand. It is a new runtime dependency, so it needs the developer's yes first (CLAUDE.md §8).

### F12.2 Stem separation (value 4, effort 3)
- **What:** Split a song into vocals, drums, bass and other on device.
- **Uses:** Identify the raga from the vocal stem only (better accuracy); make practice tracks; remix the user's own recordings.
- **Method:**
  - The htdemucs web ONNX port (MIT, 126 MB, WebGPU, about 22× real time on a desktop GPU).
  - Fall back to WASM-CPU with a clear time estimate.
  - Hide it on Android devices without WebGPU or with < 6 GB RAM.
- **Done when:** SDR on a small local test set is logged. Identify accuracy on vocal stems beats full mixes on the existing test clips **[measure]**.

### F12.3 Audio→MIDI and Chord ID from audio (value 4, effort 3)
- **Method:**
  - Basic Pitch (Apache-2.0) on a stem gives notes + pitch bends.
  - The F6.2 Chord ID then runs on those notes to fill the chord track.
- **Done when:** On rendered SwaraSense songs (ground truth known), chord accuracy ≥ 75% of beats **[target to tune]**.

### F12.4 Smarter Identify (value 3, effort 3)
- **What:** Use stems + Basic Pitch notes + phrase matching against each raga's characteristic prayogams. This adds a sequence score on top of today's pitch-class histogram ranking.

---

## Phase 13 (new): Composition intelligence 2

### F13.1 Learn from my songs (value 4, effort 3)
- **What:** Learns a personal style from the user's own projects. It changes the composer's choices, all on device.
- **Method:**
  - Variable-order Markov / n-gram models over swara steps, rhythm cells and chord moves, learned from the user's projects only.
  - They blend into the composers as a prior with a weight slider.
  - Deterministic: counting plus seeded sampling.
- **Done when:** With weight 0, output equals the base composer (hash). With weight 1, generated n-grams overlap the user's corpus more than the base does (a measured test).

### F13.2 Lyrics-to-melody fitting for Tamil, Telugu and Malayalam (value 5, effort 4)
- **What:**
  - Type a lyric line (script or Tanglish).
  - The app splits syllables (the existing `src/theory/syllables.ts`), marks long vowels and stress, and fits the melody rhythm.
  - Long vowels go on long notes, and phrase ends land on strong beats.
- **Why:** Vidyasagar's melody-first, lyric-shaped method, and the lyric helper that exists today (RESEARCH.md §4; README).
- **Method:**
  - Prosody rules per language: Tamil short (kuril) and long (nedil) vowels; Malayalam and Telugu vowel length and gemination.
  - Dynamic programming aligns syllables to note slots, with a cost for long vowels on short notes and for a stressed syllable on a weak beat.
- **Done when:** 30 hand-made lines per language have ≥ 90% of long vowels on notes ≥ 1 beat.

### F13.3 Arrangement critic (value 3, effort 2)
- **What:** Plain-language suggestions drawn from the scorers: "the hook doesn't return after the interlude", "bass and tanpura clash in the low register in bars 33–40". Each comes with a one-tap fix.

### F13.4 Assistant 2: sentence to edits (value 4, effort 3)
- **What:**
  - The keyword assistant grows into a command grammar that can edit as well as create: "make the charanam sadder", "add a flute answer after every hook line", "double the tempo in the drop".
  - It maps sentences to actions on the project, showing a preview and an undo.
  - Still no network and no model. This is SwaraSense's offline answer to Logic 13's assistant.
- **Method:** An intent parser (a grammar plus a synonym table in English and transliterated Tamil/Telugu/Malayalam words) produces typed `Action[]`. Each action is a pure project transform.

---

## Phase 14 (new): Optional on-device symbolic ML (research track, desktop first)

### F14.1 Infill and continue with a small symbolic model (value 3, effort 5)
- **What:** "Fill bars 17–24" or "continue this melody", proposed by a small model and then **filtered through the raga grammar and the scorers**.
- **Method:**
  - Candidates:
    - MIDI-RWKV (about 35M parameters, made for edge devices, with infilling controls; licence **[unverified]**).
    - Anticipatory Music Transformer Small (128M, Apache-2.0, Lakh MIDI caveat).
  - Delivered as a `.swaramodel`.
  - CPU WASM decoding with a seeded sampler.
  - **Reproducibility:** WebGPU float results can differ across devices. Mark ML output as "not bit-reproducible across devices", store the resulting notes in the project (invariant 4), and keep the seed for best effort.
- **Gate:** Only proceed if a blind listening test shows ML+filter beats the rule-based Expert level on the scorers and for listeners. Otherwise drop the track.

### F14.2 Learned gamaka layer (value 3, effort 4)
- **What:** A GamakaNet-style model that turns plain notes into gamaka curves per raga.
- **Data:** Only data that SwaraSense can license, or the user's own recordings. Saraga is CC BY-NC (evaluation only).

---

## Phase 15 (new): Tuning and world music depth

### F15.1 Cents-based scales and tuning systems (value 4, effort 3)
- **What:**
  - Scales defined in cents, so 22-shruti variants, maqam quarter tones, gamelan and just intonation all work.
  - A per-raga option for just intonation of fixed swaras.
  - MIDI export uses pitch bend per note or MPE; MTS-ESP is out of scope on the web.
- **Done when:** Rendered pitches match the scale within ±3 cents.

### F15.2 World pack template (value 3, effort 2 per pack)
- **What:** A documented recipe: scale(s), rhythm cycles, a groove library, an instrument preset list, 3+ style profiles, a glossary entry, and tests.

---

## Phase 16 (new): Voice

### F16.1 Guide vocal from formant synthesis (value 4, effort 3)
- **What:**
  - Sing the melody on vowels or lyric syllables with a formant voice (the existing formant choir engine), so the tune can be heard as a song.
  - It is clearly a guide voice, not a real singer.
  - Exports a guide-vocal stem for a real singer to follow.

### F16.2 Singing voice synthesis (research only, value 4, effort 5)
- **What:** Track Indic singing synthesis research (LAPS-Diff, IndicVoices-R, and others).
- **Gate:** Ship only with a voice whose licence allows it, trained on consenting singers, and with a clear "AI voice" label. This is not planned for 3.0.

---

## Phase 17 (new): Workflow parity

- **F17.1 Live Loops / clip launcher** (value 3, effort 4): a scene grid that triggers sections and patterns, quantised to tala.
- **F17.2 Arranger track and markers** (value 4, effort 2): move whole sections (pallavi, interlude) with all tracks.
- **F17.3 Score export** (value 3, effort 3): staff notation and swara PDF export.
- **F17.4 Project templates** (value 3, effort 1): templates by film situation and style.
- **F17.5 Touch performance surface** (value 3, effort 3): a raga-locked pad and keyboard for phones and tablets, with glide strips for gamaka (Logic 13 added a Play Surface).
