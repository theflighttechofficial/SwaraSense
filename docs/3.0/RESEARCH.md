# SwaraSense 3.0 research notes

Research for the plan that takes SwaraSense from 2.0.0-preview.4 toward a Logic Pro level composing studio, with Tamil, Telugu and Malayalam music first and world music after.

- **Collected:** 13 December 2026.
- **Markings:** Every finding has its source and the date the source gives. **[unverified]** marks anything I could not confirm from a primary page.
- **Code claims:** Claims about SwaraSense itself come from the v2.0.0-preview.4 README that Varun attached, or from the public repo `theflighttechofficial/swarasense` at commit `65390a9` (10 Dec 2026). The source is named each time.

---

## 1. Where SwaraSense stands (from the README and the repo)

| Fact | Source |
|---|---|
| Version 2.0.0-preview.4; phases 1–5 of 11 done, plus a preview.4 slice between phases 5 and 6 | README; `docs/STUDIO_2_ROADMAP.md` "Phase plan" |
| Stack: TypeScript, React 19, Zustand 5, Vite 8, Vitest; Electron (Windows), Capacitor (Android), PWA | `package.json`; README |
| 100% offline; no audio leaves the device | README intro |
| 137 ragas (72 melakartas + 65 janyas), 164 film-song attributions across 57 ragas | README "Raga Library" |
| 32 styles in 6 groups, 23 melody feels, 6 talas, 18 percussion kits (Create) | README "Create" |
| Studio: 162 presets in 19 categories on 8 sound engines, 16 drum kits (170 pads), amp + 11-unit pedalboard, articulations, sampler, sound packs, tempo/meter map | README "Studio" |
| Generator pipeline `generateSong` in `src/generate/arrange.ts` (546 lines): raga grammar, motifs, gamakas, harmony, bass, arps, percussion, sections, hooks, drops, rap | `docs/STUDIO.md` Phase 1 audit table; repo |
| Song model has 5 fixed tracks `lead/counter/pad/bass/arp` + `hits` + `drone`; times in beats, pitch in semitones from Sa | `src/generate/types.ts` |
| Gamaka kinds today: `plain, slide, kampita, nokku, vibrato`; Sa and Pa stay steady | `src/generate/types.ts`, `src/generate/gamaka.ts` |
| Studio engine uses native Web Audio nodes, **no AudioWorklet**; one graph serves playback and offline render | `docs/STUDIO.md` "Architecture decisions" 2–3 |
| Assistant is a deterministic keyword parser with no model and no network | `docs/STUDIO.md` decision 7; `src/studio/assistant.ts` (177 lines) |
| Project JSON is versioned; `migrateProject()` upgrades and refuses newer files; `schemaFor()` writes the lowest schema needed | `src/studio/model.ts`; `docs/STUDIO.md` decision 1 |
| Undo keeps up to 120 immutable snapshots | `docs/STUDIO.md` decision 5 |
| Seeded RNG (`src/generate/rng.ts`); old songs keep the original melody writer so version numbers give the same tune | repo; README "Melody Feels" |
| Known limits: no singing voice, auto-tune for one voice, no buses/sends, keyword search only, strums/arps not in MIDI export, sampler has no time-stretch, CC lanes and drum patterns modelled but not played | README and roadmap limitation lists |
| Offline render of the 1.4 fixture (119 s, 7 tracks) took 85–105 s in headless Edge in phase 2, and 28–38 s in phase 3's runs (varies with machine load) | `docs/STUDIO_2_ROADMAP.md` progress log, lines ~246 and ~368 |

## 2. Logic Pro: what "Logic Pro level" means in December 2026

### Logic Pro 11 (May 2024)
Source: [Apple Newsroom, 7 May 2024](https://www.apple.com/newsroom/2024/05/logic-pro-takes-music-making-to-the-next-level-with-new-ai-features/).

- **Session Players:**
  - Drummer, plus a new Bass Player (8 players) and Keyboard Player (4 styles).
  - Complexity and intensity controls.
  - Bass technique: slides, mutes, dead notes, pickups.
  - All of them follow the **Chord Track**.
- **Stem Splitter:** 4 stems, on device.
- **ChromaGlow:** saturation.

### Logic Pro 12 (28 January 2026)
Sources: [MusicRadar](https://www.musicradar.com/music-tech/apple-expands-logic-pros-ai-features-with-a-synth-player-and-a-personal-music-theory-expert-that-can-generate-chord-progressions-from-any-audio-or-midi-recording-that-you-play-it); [Synthtopia, 30 Jan 2026](https://www.synthtopia.com/content/2026/01/30/apple-logic-pro-12-mainstage-4-now-available-heres-whats-new/).

- **Synth Player:**
  - Plays chords and bass, with complexity and intensity controls.
  - Styles: Simple Pad, Modulated Pad, Rhythmic Chords; bass styles 808, Pump, Sequenced.
  - Can drive third-party synths.
- **Chord ID:** detects chords from audio or MIDI and writes them to the Chord Track. It is not real time. Session Players then follow it.
- **Music understanding:** natural-language sound search on iPad.
- **Price:** Creator Studio subscription $12.99/month; Mac purchase $199.99.

### Logic Pro 13 (out in November 2026)
Sources: [MusicRadar](https://www.musicradar.com/music-tech/apple-goes-all-in-on-ai-with-logic-pro-13-introducing-an-intelligent-assistant-that-can-control-your-daw); [Synthanatomy, 5 Nov 2026](https://synthanatomy.com/2026/11/apple-logic-13-ai-powered-assistant-redesigned-sound-browser-and-more.html).

- **Agentic assistant:**
  - A chat assistant that adds tracks, opens plug-ins, sets levels, and sets up a vocal track from one prompt.
  - Uses Apple and OpenAI models.
  - Beta, US English only, Creator Studio only.
  - Needs macOS 27 and an Apple Intelligence Mac.
  - Neither article confirms that it writes MIDI notes.
- **Smart browser:**
  - On-device analysis that tags sounds.
  - Natural-language search and search by dropped audio.
  - Splice integration.
- **Stem Splitter:** now also splits drums into 6 stems (kick, snare, hi-hat, toms, cymbals, other).
- **Other changes:**
  - Sidecar iPad control and a Play Surface with polyphonic glides.
  - Multi-select in the step sequencer.
  - Liquid Glass design.
- **Chord ID:** arrived in 12.3, not 13 (per Synthanatomy).

### Long-standing Logic features (Logic user guide, table of contents)
- Mastering Assistant
- Flex Pitch / Flex Time
- Smart Tempo
- Live Loops
- Step Sequencer
- Score Editor
- Flashback Capture
- Quick Swipe comping
- Alchemy and Sampler
- Track stacks, buses, sends, sidechain, automation of any parameter

### Mastering Assistant
Source: [Apple Support](https://support.apple.com/en-gb/108294), stored copy read 13 Dec 2026.

- **Placement and analysis:** goes last on the stereo out. It analyses the whole project, or only the section between the locators.
- **Character settings:** Transparent (default), Clean, Valve, Punch. The last three need Apple silicon.
- **EQ:** an Auto EQ amount slider, plus 3 manual points of up to ±6 dB.
- **Loudness:** the centre setting is about −14 LUFS-I. Loudness Compensation lets you compare at matched loudness. Excite adds upper-mid saturation.
- **Width:** a Width knob; fully left gives a mono check. A correlation meter goes with it.

## 3. Other DAWs (what the field ships)

| DAW | Composition-relevant features | Source |
|---|---|---|
| **Ableton Live 12** | **MIDI Generators/Transformations:** Seed, Rhythm, Stacks, filter group in 12.2.<br>**Scales:** scale awareness across devices, "Use Current Scale", tuning systems.<br>**Stems:** Stem Separation in 12.3 (25 Nov 2025, Suite, local). | Live 12 release notes |
| **Ableton Live 13** (beta 10 Nov 2026) | **Step Sequencer:** 8–128 steps, per-lane length, rate, direction and swing, per-step probability, Fold to Scale.<br>**Also new:** Drum Synth, ARA 2 (Melodyne Essential), Capture Automation, 32 macros, Round Robin.<br>**AI:** none. | [MusicRadar](https://www.musicradar.com/music-tech/ableton-live-13-is-here-everything-you-need-to-know-about-lives-latest-update) |
| **FL Studio 2025** | **Gopher:** an AI assistant that answers from the manual.<br>**Composition tools:** Loop Starter; Chord Progression tool with a bassline mode. | [CDM](https://cdm.link/fl-studio-2025/) |
| **Cubase 15** (6 Nov 2025) | **Sequencers:** Melodic Pattern Sequencer (custom scales, shape generators, randomise).<br>**Stems:** AI 4-stem split.<br>**Other:** Omnivocal (Yamaha vocal synthesis, beta), DAWproject support. | [MusicRadar](https://www.musicradar.com/music-tech/steinberg-unveils-cubase-15-a-major-leap-forward-for-its-flagship-daw-with-new-instruments-effects-modulators-and-ai-powered-stem-separation) |
| **Studio One Pro 7** | Stem separation, Splice integration. | Search result titles only **[unverified]** |

**What this shows:**
- The common 2026 baseline is chord tracks, players that follow them, scale awareness everywhere, step and pattern sequencers with probability, on-device stem separation, and an assistant.
- **No DAW models ragas, talas, gamakas or South Indian film idioms.** That is SwaraSense's opening.

## 4. South Indian film composition: idioms to model

These are style rules drawn from interviews and journalism. They are not copied melodies.

| Composer or genre | Traits worth turning into style rules | Source |
|---|---|---|
| **Ilaiyaraaja** | **Fusion and harmony:** Carnatic, Western classical and Tamil folk together; ragas under complex harmony.<br>**Instrumentation:** flute and violin openings; parai, tharai and thappattai folk percussion.<br>**Arrangement:** tempo builds; detailed interludes and BGM. | [The News Minute](https://www.thenewsminute.com/tamil-nadu/understanding-ilaiyaraaja-his-music-politics-and-impact-126121) |
| **A. R. Rahman** | **Production:** MIDI and synth layering; choirs drawn from many languages; Sufi colour.<br>**Form:** unconventional structure without a fixed mukhda or antara. | [Outlook](https://www.outlookindia.com/art-entertainment/method-to-magic-ar-rahman-and-his-fantastic-fusions) |
| **Anirudh** | **Hooks:** one-word crowd hooks ("Hukum"); male chants; pauses for cheers; Tanglish.<br>**Production:** electronic rises and heavy bass; rock guitars.<br>**Themes:** instrumental themes with song-like recall. | [Open](https://openthemagazine.com/entertainment/from-kolaveri-di-to-hukum-meet-anirudh-ravichander-the-man-who-makes-superstars-sound-bigger) |
| **Devi Sri Prasad** | **Melody:** a hummable tune even in dance numbers.<br>**Form:** a short loop hook ("Oo Antava" is a four-note line on loop with no antara).<br>**Production:** folk plus electronics, shaped to each star. | [Scroll](https://scroll.in/reel/1014309/pushpa-composer-devi-sri-prasad-keeps-it-simple-even-a-dance-song-needs-a-catchy-tune) |
| **M. M. Keeravani** | **Process:** wrote about 20 tunes for the Naatu Naatu scene and the team voted. This supports a "write many, rank, pick" workflow. | [TheWrap](https://www.thewrap.com/rrr-song-naatu-naatu-composers-interview-oscars) |
| **Sushin Shyam** (Aavesham) | **Style:** upbeat rap songs with featured rappers, in the Anirudh line. | Search results **[secondary]** |
| **Vidyasagar** (Malayalam/Tamil) | **Process:** melody first; the lyric then shapes the tune. | [Onmanorama, 2023](https://www.onmanorama.com/entertainment/interviews/2023/06/05/vidyasagar-music-director-malayalam-movies-interview.html) |
| **Dappankuthu** | **Instruments:** parai, urumee, nadaswaram.<br>**Rhythm:** 6/8 is the most common metre; layered percussion; gaana or kuthu beat. | [Wikipedia](https://en.wikipedia.org/wiki/Dappankuthu) |
| **Panchari melam** (Kerala) | **Tala:** 6-beat (rupakam).<br>**Form:** five stages of 96, 48, 24, 12 and 6 beats, then a 3-beat muri.<br>**Instruments:** chenda, ilathalam, kombu, kuzhal. | [Wikipedia](https://en.wikipedia.org/wiki/Panchari_melam) |
| **Tamil film raga use** (approximate counts) | **Most used:** Mayamalavagowla, Kalyani, Suddhadhanyasi (9 each); Gowrimanohari, Mohanam (6).<br>**Next:** Hamsadhwani, Subhapantuvarali, Hamsanandi (5); Keeravani, Madhyamavati, Suddha Saveri, Charukesi (4). | [IIT Madras page (Raman)](https://ed.iitm.ac.in/~raman/music1.html), undated personal page **[approximate]** |

## 5. World music packs: sources found

| Tradition | Finding | Source |
|---|---|---|
| Arabic maqam | DiArMaqAr (AUB): open archive with an API. Tanghīm plug-in: MTS-ESP, MPE and pitch bend for microtones. | [CDM](https://cdm.link/digital-arabic-maqam-archive-and-open-source-midi-plug-in/) |
| Amapiano | 110–115 BPM; the log drum is essential (layered with sub); jazzy chords; offbeat timekeeper. | [Splice blog](https://splice.com/blog/what-is-amapiano-music/) |
| K-pop structure | Sources found but not opened. | **[unverified]** |
| Hindustani, Latin clave, gamelan, flamenco | Not researched in this round. The pack format in FEATURES.md is generic, so these can follow the same template. | **[to research per pack]** |

## 6. On-device intelligence: models and their limits

| Model / tool | What it does | Size and speed | Licence | Fit for SwaraSense |
|---|---|---|---|---|
| **htdemucs web ONNX** ([monteslu, Hugging Face](https://huggingface.co/monteslu/htdemucs-web-onnx)) | 4-stem separation in the browser (onnxruntime-web, WebGPU) | 126 MB mixed fp16, in 21 chained pieces; about 22× real time back to back (about 8× paced) on a Radeon RX 7600 | MIT (port). **[verify the original Demucs weights' licence before shipping]** | Good as an **optional model pack** on desktop. Too heavy for low-end Android. |
| **Basic Pitch TS** ([Spotify GitHub](https://github.com/spotify/basic-pitch-ts)) | Polyphonic audio→MIDI with pitch bends, any instrument | Small (tf.js) **[size unverified]** | Apache-2.0 | Strong fit. Best on one instrument, so run it on stems. It feeds Chord ID and Identify. |
| **Anticipatory Music Transformer** ([Stanford CRFM, Jun 2023](https://crfm.stanford.edu/2023/06/16/anticipatory-music-transformer.html)) | Symbolic infilling and accompaniment | Small 128M, Medium 360M | Apache-2.0. Trained on Lakh MIDI, with a memorisation caveat. | Only an optional desktop research path. Its training data is Western pop MIDI, so outputs would need raga filtering. |
| **MIDI-RWKV** ([arXiv 2506.13001](https://arxiv.org/html/2506.13001)) | Multitrack bar infilling with density, duration and polyphony controls; state tuning | About 35M parameters, CPU/edge target, not real time | Not named **[unverified]** | The most promising small symbolic model. State tuning could adapt it to the user's own songs. Needs a licence check. |
| **Magenta RealTime 2** ([Magenta, 4 Jun 2026](https://magenta.tensorflow.org/magenta-realtime-2)) | Real-time audio generation with text, audio and MIDI conditioning | 2.4B base / 230M small; 40 ms frames, about 200 ms control latency | Not stated on the page **[unverified]** | No: Apple Silicon Mac only (JAX/MLX). No browser or Android. |
| **TinyMusician** ([arXiv 2509.00914](https://arxiv.org/html/2509.00914v1)) | MusicGen-Small distilled and quantised | 3.2 GB → 1.04 GB; 26.5 s latency on iPhone 16 Pro; FAD 7.05 | **[unverified]** | No: too big and slow, and audio generation conflicts with "audio always comes from the synth engine" (`docs/STUDIO.md` decision 7). |
| **GamakaNet** ([ISMIR 2022 late-breaking demo](https://archives.ismir.net/ismir2022/latebreaking/000019.pdf)) | Auto-encoder that maps a MIDI pitch contour to a gamaka contour, with a per-raga masked latent | Small; trained on 30 recordings (Abhogi, Kalyani) | Paper only | The method supports a learned gamaka layer later. Its finding that gamaka complexity drops as tempo rises becomes a deterministic rule now. |
| **Signalsmith Stretch** ([Qt attribution page](https://doc.qt.io/QT-6/qtmultimedia-attribution-signalsmith-stretch.html)) | Time-stretch and pitch-shift with formant shift; web build has an AudioNode API | Small (C++/WASM) | MIT | Best option for Phase 9 stretch, instead of writing our own phase vocoder. |
| **OpenUtau** ([GitHub](https://github.com/stakira/OpenUtau)) | Singing synthesis editor; supports ENUNU AI singers | Desktop (Windows, macOS, Linux) | MIT (repo); voicebanks are licensed separately | No Tamil, Telugu or Malayalam phonemizer confirmed **[unverified]**. Not suitable for web or Android. |
| Indic singing/TTS (LAPS-Diff arXiv 2507.04966, IndicVoices-R, svara-TTS, IITM Indic TTS) | Research resources | — | **[licences unverified]** | Research track only. See risks. |

### Datasets
- **Saraga Carnatic:**
  - 52.7 h, 249 recordings (168 multitrack), 96 ragas, 10 talas.
  - Annotations: tonic, raga/tala, sections, sama, phrases.
  - Licence: audio and annotations **CC BY-NC 4.0**, code **AGPL-3.0**, read from `LICENSE.md` in the cloned repo.
  - Use: evaluation and offline rule tuning only. Do not ship models trained on it or bundle its code without legal advice, if SwaraSense will ever be sold.

## 7. Platform facts that set the budgets

- **WebGPU** ([web.dev, 25 Nov 2025](https://web.dev/blog/webgpu-supported-major-browsers)):
  - Chrome on Android 121+, on Android 12+ with Qualcomm or ARM GPUs.
  - Safari on iOS 26.
  - Firefox: Windows 141 and macOS 145; Android still in progress.
  - **Android WebView (Capacitor) is not mentioned [unverified].** Treat ML on Android as WASM-CPU first.
- **Audio output latency:** varies a lot across Android devices ([Android NDK latency guide](https://developer.android.com/ndk/guides/audio/audio-latency)). Live input monitoring on Android needs measured latency compensation, which SwaraSense already has as a recording offset (README).

## 8. Legal and copyright context (India)

- **DPIIT working paper Part I** (8 Dec 2025, [Mondaq summary](https://www.mondaq.com/india/copyright/1718746/exploring-the-dpiits-working-paper-on-generative-ai-and-copyright)):
  - A proposal, not law: a mandatory blanket licence plus royalty for training.
  - Output questions are deferred to Part II.
- **Madras High Court, 8 Sep 2025:** an interim injunction barring 3 Ilaiyaraaja songs in *Good Bad Ugly* ([The News Minute](https://www.thenewsminute.com/tamil-nadu/madras-hc-disallows-use-of-three-ilaiyaraaja-songs-in-good-bad-ugly)).
  - Later settlements involving other films appear in search results only **[unverified]**.
- **Takeaway:**
  - Never ship film-song melodies as templates or training data.
  - Model composers' *style traits* as general rules, without names in presets.
  - Keep the 164 film-song attributions as metadata only.
  - **This is not legal advice.**
