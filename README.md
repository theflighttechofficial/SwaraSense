<div align="center">

<img src="build/icon.png" alt="SwaraSense logo" width="96" height="96" />

# SwaraSense

**Identify the Carnatic raga of any South Indian film song, then generate, compose, and export full multi-track arrangements — 100% offline on Web, Windows, and Android.**

![Version](https://img.shields.io/badge/version-1.4.0-8c1d18?style=flat-square)
![Platforms](https://img.shields.io/badge/platforms-Web%20PWA%20%C2%B7%20Windows%20%C2%B7%20Android-0c7c7a?style=flat-square)
![Ragas](https://img.shields.io/badge/ragas-137%20(72%20Melakartas%20%2B%2065%20Janyas)-a87200?style=flat-square)
![Privacy](https://img.shields.io/badge/processing-100%25%20On--Device-2f9e44?style=flat-square)
![Audio Engine](https://img.shields.io/badge/export-WAV%20%C2%B7%20MIDI%20(Gamakas)%20%C2%B7%20JSON-63534f?style=flat-square)

[Features](#what-swarasense-does) · [Screen-by-Screen Tour](#screen-by-screen-tour) · [How Identification Works](#how-raga-identification-works) · [Generation & Synthesis](#generation-and-synthesis-engine) · [Swara Notation](#swara-notation-reference-compose) · [Run & Build](#run-locally-and-deploy)

<br />

<img src="docs/images/create-studio.png" alt="SwaraSense Create Studio showing Kalyani raga arrangement, multi-track piano-roll timeline, tala cycle indicators, and audio transport" width="100%" />

</div>

---

## Overview

**SwaraSense** (v1.4.0, formerly *RagaLens*) is an on-device music intelligence and composition studio built for Carnatic and South Indian film music. Every stage of audio processing—from FFT harmonic-salience pitch tracking and tonic (`Sa`) detection to raga-grammar melody generation, gamaka pitch-curve synthesis, and 16-bit WAV / pitch-bend MIDI rendering—executes locally inside the browser, Electron shell, or Android WebView. **No audio files or microphone recordings ever leave your device.**

Whether you want to reverse-engineer the raga behind a favourite Ilaiyaraaja, A. R. Rahman, or modern Tamil film track, prototype a 2020s Kuthu or Rap arrangement with syllable-checked lyrics, write classical swara notation in Tamil/Telugu/Kannada/Malayalam/Hindi, or practise pitch accuracy with a live YIN tuner and tanpura drone, SwaraSense connects discovery, theory, creation, and ear training in one unified workflow.

<div align="center">
  <img src="docs/images/architecture-pipeline.svg" alt="SwaraSense 100% On-Device System Architecture and Cross-Feature Feedback Loop" width="100%" />
</div>

---

## What SwaraSense Does

| Screen / Tool | Shortcut | Core Capabilities |
| :--- | :---: | :--- |
| **Identify** | `1` | Load MP3, M4A/AAC, WAV, OGG, FLAC, or video files, record from the mic (up to 90s), or test with a synthetic **Try a demo** clip. Scrub/select the clearest vocal/flute phrase on the waveform, infer `Sa` and tempo, rank **137 ragas**, inspect the Kolam pitch-profile wheel, 12-bin histogram, melody contour, rough swara sketch, and matching film songs—then jump straight into **Create** or **Compose**. |
| **Create** | `2` | Auto-generate complete deterministic (`Version #` seed) multi-track songs across **26 styles** (Tamil 2020s, Telugu, Modern, Retro film and Traditional). Customize tempo (`40–220 BPM`), **6 talas**, **18 percussion kits**, groove, swing, drum fills, song forms, note density, gamaka depth/style, register, raga chords, bass lines, counter-melodies, and a **7-bus mixer** with mute/solo. |
| **Compose** | `3` | Write or tap melodies in Carnatic swara notation across **7 scripts** (English `S R G`, `Sa Ri Ga`, Tamil, Telugu, Kannada, Malayalam, Hindi) using raga-constrained note keys. Generate a full *Pallavi / Anupallavi / Charanam* starter with one tap, extend lines with **Continue with AI**, and audition with a full backing band. |
| **Tamil 2020s** | `4` | A dedicated 4-step studio for modern South Indian production: pick from **9 modern Tamil vibes** (Kuthu 2.0, Gaana, Soft melody, Mass BGM, Tamil rap, Indie/lo-fi, Love-failure "soup", Folk fusion, Retro remix), generate catchy hooks, stack modular song blocks (`Hook`, `Drop`, `Rap`, `BGM break`…), and check lyric syllable fit in **Tamil script, Tanglish, or English**. |
| **Studio** | `5` | An offline multitrack DAW: timeline with regions, markers, loop and snap; piano roll with raga snap, swara labels, swara typing, quantize/swing/humanize, raga chords, ghost notes and a velocity lane; drum step grid; audio recording (count-in, latency offset) and import; mixer with 3-band EQ, compressor, drive, reverb/delay sends, pan and meters; volume/pan automation; mastering presets and a loudness meter; export to 16/24-bit WAV, stems (.zip), MIDI type 1 and reopenable project files. A rule-based assistant turns a sentence ("fast kuthu in mohanam with nadaswaram, 130 bpm") into a full arrangement. Details: [docs/STUDIO.md](docs/STUDIO.md). |
| **Ragas** | `6` / `/` | Browse **137 ragas** (**72 Melakartas** + **65 Janyas**) and **164 film-song examples** with plain-language mood descriptions, Western scale equivalents, playable *arohanam*/*avarohanam* & characteristic phrases, **Kolam swara wheels**, *graha bhedam* modal shifts, janya/parent links, similar ragas, Favourites, and Raga of the Day. |
| **Live** | `7` | Sing, hum, or play into the microphone with a real-time **YIN pitch detector**, cent-deviation tuner needle, Sa-locked **tanpura drone**, live Kolam swara highlight, 10-second pitch trail, and rolling 1-second raga guessing. |
| **Practice** | `8` | **Tala metronome** (*Mridangam*, *Tabla*, *Wood block*, *Click* with 4 *nadai* speeds and tap tempo), **Ear trainer** (*Name the swara* & *Name the raga* quizzes with streak tracking), and a **Practice timer** with daily goals and a 7-day progress chart. |
| **Settings** | `9` | Light/Dark/System themes, animation toggle, compact sidebar, 7 swara scripts, `C D E` / `Kattai` pitch labels, `A4` reference calibration (`427–453 Hz`), WAV sample rate (`44.1 / 22.05 kHz`), MIDI pitch-bend gamakas, analysis depth, and full JSON device backup/restore. |
| **Song Wizard** | `N` | A 4-step guided flow (*Feeling → Raga → Sound → Length/Speed/Voice Range*) that arranges a complete song on first launch with zero theory background required. |

---

## Screen-by-Screen Tour

### 1. Identify — Reverse-Engineer Any Song's Raga

Drop an audio or video file, capture audio through your microphone, or click **Try a demo** to synthesize an unknown clip and test the analyzer live. Dragging across the waveform restricts analysis to a clean vocal or flute passage, while optional overrides let you lock a known tonic (`Sa`), adjust analysis depth (**Fast** 60s · **Balanced** 2.5 min · **Thorough** 7 min), or include rare melakartas.

The results panel displays:
- **Kolam Swara Wheel Overlay**: Gold outer loops show the raga's *arohanam*, peacock-teal inner loops show the *avarohanam*, and rose radial spokes show how strongly each pitch class was heard in your recording.
- **Top 6 Raga Candidates & Graha Bhedam Awareness**: Confidence bars indicate joint `(raga, Sa)` likelihood—flagging when alternate candidates share the exact same scale rotated to a different home note (*graha bhedam*).
- **12-Bin Pitch-Class Histogram & Melody Contour**: Visualizes which swaras dominated the recording and plots the tracked pitch trajectory over time against the raga's reference grid.
- **Rough Swara Sketch & Instant Hand-off**: Turns segmented melody notes into editable swara notation you can push directly into **Compose**, or launch **Create a similar song** pre-configured with the detected raga, tonic `Sa`, and tempo.

<p align="center">
  <img src="docs/images/identify-results.png" alt="Identify results showing Abhogi and Valaji graha bhedam candidates, Kolam pitch overlay, and confidence bars" width="49%" />
  <img src="docs/images/identify-charts.png" alt="Identify pitch-class histogram, 48-second melody contour plot, and rough swara transcription" width="49%" />
</p>

---

### 2. Tamil 2020s Studio — Modern Hook, Block & Lyric Workflow

Built specifically around contemporary South Indian film and independent production, **Tamil 2020s Studio** guides you through four focused steps:

1. **Pick a Vibe (9 Modern Sounds)**: *Kuthu anthem 2.0*, *Gaana street*, *Soft melody (2020s love)*, *Mass hero BGM*, *Tamil rap / hip-hop*, *Tamil indie / lo-fi*, *Love-failure (soup) song*, *Folk fusion*, and *Retro remix*.
2. **Raga & Hook Lab**: Recommends ragas suited to the chosen vibe, provides one-tap **Male (`Sa C#`)**, **Female (`Sa G#`)**, or **Instrumental** vocal ranges, and displays the generated hook's swaras inside a live looping **Hook Lab**. Toggling **Catchy hook** shapes the melody into an `A – A – A' – resolve` earworm motif.
3. **Modular Song Structure**: Choose from 6 templates (*Hook-first hit*, *Kuthu banger*, *Melody song*, *Rap song*, *Mass BGM*, *Reel / short 30s*) or assemble up to 16 blocks (*Intro*, *Hook*, *Verse*, *Pre-hook*, *Drop*, *Rap*, *Bridge*, *BGM break*, *Outro*) with per-block line counts (`1–8` lines).
4. **Live Lyric Syllable-Fit Checker**: Write lyrics under `[Hook]`, `[Verse 1]`, or `[Rap]` headers in **Tamil script (`தமிழ்`)**, **Tanglish**, or **English**. SwaraSense counts Tamil vowel/pulli-free syllables (`src/theory/syllables.ts`) and Latin vowel clusters against the actual notes generated for each bar—displaying live `Fits`, `Hold notes`, `Cut ~N`, or rap syllable target badges.

<p align="center">
  <img src="docs/images/tamil-studio-top.png" alt="Tamil 2020s Studio hero banner and 9 modern Tamil production vibes" width="49%" />
  <img src="docs/images/tamil-studio-structure.png" alt="Tamil 2020s Studio Hook Lab, templates, and color-coded block structure editor" width="49%" />
</p>
<p align="center">
  <img src="docs/images/tamil-studio-lyrics.png" alt="Tamil 2020s Studio Tanglish lyric editor with real-time per-line syllable fit checker" width="72%" />
  <img src="docs/images/mobile-tamil.png" alt="SwaraSense responsive mobile and Android layout on Tamil 2020s Studio" width="24%" />
</p>

---

### 3. Create Studio, Song Wizard & Dark Mode

For first-time users, pressing **Make a song** (`N`) launches a **4-step guided wizard**—pick a mood (*Happy*, *Romantic*, *Sad*, *Devotional*, *Calm*, *Energetic*, *Epic*, *Mysterious*), audition suggested ragas, select a band style, and choose length, speed, and voice range to produce a complete arranged song immediately.

Inside **Create**, every parameter updates the multi-track arrangement live while preserving reproducibility through the numeric **Version `#` seed**:
- **4 Style Groups (23 Styles Total)**: *Tamil 2020s* (9), *Modern (2010s – today)* (7), *Retro film* (4), and *Traditional & calm* (3).
- **Color-Coded Piano-Roll Timeline & Tala Strip**: Click any section chip (*Intro*, *Pallavi*, *Interlude*, *Charanam*, *Drop*, *Outro*) to loop it seamlessly during playback, and follow the live *anga* clap/finger/wave markers underneath.
- **Full Light & Warm Dark Themes**: Press `T` anywhere to cross-fade between the daylight *Kanchipuram parchment* surface and the night *dark terracotta & zari gold* theme.

<p align="center">
  <img src="docs/images/song-wizard.png" alt="4-step Make a song wizard showing 8 mood cards" width="49%" />
  <img src="docs/images/create-dark-mode.png" alt="SwaraSense Create Studio in Dark Mode with Soft melody (2020s love) timeline" width="49%" />
</p>

---

### 4. Compose — Multi-Script Swara Editor & Raga Keyboard

**Compose** lets you type Carnatic swara notation directly or tap the on-screen **Note Keys** pad, which automatically filters itself to only the active raga's valid swaras across **Low**, **Middle**, and **High** octaves (`Short`, `Normal`, `Long` durations).

- **Write a Whole Song for Me**: Generates a complete multi-section *Pallavi → Anupallavi → Charanam → Pallavi* swara score adhering to the active raga's grammar, ready for line-by-line editing.
- **Continue with AI**: Appends a context-aware melodic phrase starting smoothly from your last written note.
- **Anya Swara Detection**: Explicitly entering an accidental outside the chosen raga (e.g., `M2` inside *Kharaharapriya*) is highlighted as an *anya swara* count rather than blocked.

<div align="center">
  <img src="docs/images/compose-studio.png" alt="Compose Studio with generated Pallavi and Anupallavi swara notation and raga-locked Note Keys pad" width="88%" />
</div>

---

### 5. Raga Library & Kolam Swara Wheel

SwaraSense includes a curated database of **137 ragas** (all **72 Melakartas** plus **65 popular Janya ragas**) and **164 film-song attributions** across Tamil, Telugu, Kannada, and Malayalam cinema.

- **Kolam Swara Wheel**: Each raga renders an animated SVG kolam around 12 *pulli* dots (`S` at 12 o'clock). Ascending *arohanam* paths loop outward in gold; descending *avarohanam* paths loop inward in peacock teal, visibly highlighting *vakra* (zig-zag) turns.
- **Plain-Language Theory**: Every raga displays a concise mood tagline (e.g., *"Bright, grand & auspicious"*), plain-English explanation, Western mode match when exact (Lydian, Dorian, Phrygian Dominant, Pentatonic, etc.), playable characteristic *prayogams* (phrases), **Graha Bhedam** modal-shift links, parent/child *Melakarta–Janya* relations, and similar ragas.

<p align="center">
  <img src="docs/images/ragas-library.png" alt="Raga library showing Raga of the day (Jog), mood filter chips, and Kolam raga cards" width="49%" />
  <img src="docs/images/raga-detail-modal.png" alt="Kalyani raga detail modal with Kolam wheel, Arohanam/Avarohanam, Western Lydian comparison, and playable phrases" width="49%" />
</p>

---

### 6. Live Tuner & Practice Room

- **Sing Live**: Uses a real-time **YIN pitch detector** (`src/analysis/yin.ts`, `65–1100 Hz`, clarity > `0.86`, parabolic sub-sample interpolation) to display your active swara in your chosen script, cent deviation (`±12¢` teal lock vs rose sharp/flat), a Sa-locked **tanpura drone**, live Kolam dot tracking, a 10-second pitch contour, and an auto-updating raga guess every second.
- **Practice Room**:
  - **Tala Metronome**: `30–240 BPM` slider & tap tempo across all 6 talas, **4 percussion voices** (*Mridangam*, *Tabla*, *Wood block*, *Click*), and **4 nadai speeds** (*1st*, *2nd ×2*, *Tisra ×3*, *3rd ×4*) with real-time visual *anga* dots (`●` Sam, clap, finger counts, wave).
  - **Practice Timer**: Tracks active session duration, daily minute goal (`5–120 min`), 7-day bar chart, and multi-day streak locally.
  - **Ear Trainer**: Two interactive quiz modes—**Name the swara** (plays Sa + a target note in your chosen raga or all 12 chromatic pitches) and **Name the raga** (plays an *arohanam/avarohanam* scale)—tracking accuracy and all-time best streak.

<p align="center">
  <img src="docs/images/live-tuner.png" alt="Sing Live view with swara tuner needle, Sa calibration, tanpura drone toggle, and Kolam wheel" width="32%" />
  <img src="docs/images/practice-top.png" alt="Practice room showing Adi tala metronome with Mridangam voice and 7-day practice streak timer" width="32%" />
  <img src="docs/images/practice-ear-trainer.png" alt="Ear trainer quiz showing swara cards with full Carnatic names in Kalyani" width="32%" />
</p>

---

## How Raga Identification Works

SwaraSense runs a custom multi-stage polyphonic DSP and probabilistic matching engine inside a dedicated Web Worker (`src/analysis/worker.ts`), keeping the UI responsive at 60 fps.

<div align="center">
  <img src="docs/images/identification-dsp.svg" alt="On-Device Raga Identification DSP Pipeline from Audio FFT to Joint Raga and Sa Ranking" width="100%" />
</div>

### Signal Processing & Feature Extraction (`src/analysis/features.ts`)

1. **Resampling & Analysis Window**: Incoming audio is mixed down to mono and resampled via `OfflineAudioContext` (targeting `16 kHz`). Depending on depth (**Fast**: `32 ms` hop / up to `60s`, **Balanced**: `20 ms` / `150s`, **Thorough**: `12 ms` / `420s`), SwaraSense extracts a user-selected waveform span or centers on the song's core.
2. **Dual-Frame FFT & Spectral Flux**: Real-valued audio frames are Hann-windowed and evaluated in pairs using a radix-2 Cooley–Tukey FFT (`src/analysis/fft.ts`), simultaneously accumulating half-wave rectified spectral flux for tempo estimation (`50–220 BPM` lag autocorrelation).
3. **Harmonic-Summation Salience**: Over a 600-bin logarithmic grid (`55 Hz` A1 across 5 octaves at `10¢` per bin), each candidate pitch accumulates weighted energy across `H = 8` harmonics (`α = 0.8`) using a precomputed `cos²` kernel, with sub-harmonic suppression (`sub-octave < 0.85 × fundamental`) to extract the predominant vocal/lead melody over dense backing orchestration. A separate `55–220 Hz` bass salience track captures harmonic anchor evidence.
4. **Voicing, Octave Repair & Segmentation**: Unvoiced/quiet frames are gated via 95th-percentile RMS and salience thresholds. A `±0.3s` (`0.6s`) running-median pass repairs octave flips (`> 850¢`), followed by 3-point median smoothing. Contiguous quantized frames form discrete `NoteEvent` objects, producing weighted **held-note (`≥ 0.45s`)**, **stable**, **ending (final 15%)**, and **stepwise ascent/descent (`≤ 5` semitones)** histograms.
5. **Circular Tuning Offset**: The circular mean of stable melody pitch deviations (notes steady within `±25¢` across `±40 ms`) calibrates the tuning grid offset in `(-50, +50]` cents relative to `A440`, making identification immune to slightly flat/sharp recordings or non-standard studio pitch.

### Joint `(Raga × Sa)` Probabilistic Ranking (`src/analysis/match.ts`)

Rather than guessing `Sa` in isolation and locking in errors early, SwaraSense scores all `137 × 12` `(raga, tonicPc)` hypotheses jointly:

$$\text{score}(r, t) = \text{fit}(P_t, r) + w_{\text{dir}} \cdot \text{dirFit}(\text{asc}_t, \text{desc}_t, r) + w_{\text{tonic}} \cdot \ln(0.015 + \text{saEv}_t + \text{drone}_{r,t}) + w_{\text{prior}} \cdot \ln \pi_r$$

- **`fit`**: Cross-entropy match between the recording's pitch-class profile (`pcdMel` + `pcdStable`) and the raga template (`1.0` for notes in both *arohanam* and *avarohanam*, `0.55` for single-direction notes, with mild emphasis on `S` and `P`).
- **`dirFit`**: Rewards notes arriving via upward steps matching *arohanam* and downward steps matching *avarohanam* (scaled up as directional evidence accumulates).
- **`tonicFit`**: Combines polyphonic pitch presence (`pcdPoly`), bass salience (`pcdBass`), held notes ≥ 0.45s (`pcdLong`), phrase endings (`pcdEnd`), and expected Pa/Ma drone support.
- **Calibration**: Softmax normalization (`T = 0.07`) turns log-scores into calibrated candidate probabilities aggregated across tonics per raga.

### Measured Benchmarks (`tests/`)

| Benchmark Suite | Scope | Top-1 Raga | Top-3 Raga | Exact `Sa` | Command |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Synthetic Polyphonic Mixes** (`tests/analysis.test.ts`) | 26 popular ragas, varied octaves & `±20¢` random detuning (30s mixes) | **25 / 26 (96.2%)** | **26 / 26 (100%)** | **26 / 26 (100%)** | `npm test` |
| **Multi-Style Generator Clips** (`tests/demo-accuracy.test.ts`) | 48s clips across *80s film*, *Carnatic kriti*, *Bhajan*, *90s synth* | **77%** | **94%** | **96%** | `BENCH=1 STRUCT=short DRONE=1 npx vitest run tests/demo-accuracy.test.ts` |

> **Practical Tip for Film Songs**: Commercial mixes frequently introduce *anya swaras* (borrowed chromatic ornaments), modulate ragas between *pallavi* and *charanam*, or bury the lead vocal behind loud percussion. Use the waveform region selector on a clear vocal/flute passage, compare the top 3 candidates, and set `Sa` manually whenever you know the song's scale.

---

## Generation and Synthesis Engine

### Raga Grammar, Melody & Gamakas (`src/generate/`)

- **Directional Path Grammar (`grammar.ts`)**: Expands each raga's *arohanam* and *avarohanam* across multiple octaves (`aroSeq`, `avSeq`), resolving stepwise and *vakra* (zig-zag) detours accurately. Automated verification across random walks (`tests/generate.test.ts`) achieves **97.1% legal transitions (`72,168 / 74,299`)** and builds every raga in every tala error-free.
- **Raga-Consistent Harmony (`harmony.ts`)**: Chord progressions (`0–4–7`, `0–3–7`, `0–2–7`, `0–5–7`, dyads) are filtered strictly to pitch classes belonging to the active raga, voice-led smoothly around `madhya Sa`, and paired with 6 bass styles (`none`, `root`, `walking`, `syncopated`, `pulse`, `kuthu`) and 4 counter-melody styles (`none`, `shadow`, `fills`, `response`).
- **120 Hz Gamaka Curves (`gamaka.ts`)**: Assigns *kampita* (oscillation toward upper neighbour), *slide* (ease-out glide from previous note), *nokku* (upper flick), and *vibrato* curves sampled at `120` control points/sec, leaving *achala swaras* (`S` and `P`) steady while ornamenting each raga's characteristic *gamakaNotes*.

### 21 Synthesised Instruments, 18 Percussion Kits & Offline Export (`src/engine/`)

Every voice is built from scratch using Web Audio oscillators, custom `PeriodicWave` harmonic tables, waveshapers, formant filters, and convolution reverb—requiring **zero external sample packs**.

<details>
<summary><strong>Full Catalog: 21 Synthesised Instruments (plus Tanpura & Percussion)</strong></summary>

| ID | Instrument Name | Roles | Octave Shift | GM Program |
| :--- | :--- | :--- | :---: | :---: |
| `flute` | Bansuri flute | Lead, Counter | `+12` | `73` |
| `veena` | Veena | Lead, Counter, Arp | `0` | `107` |
| `violin` | Violin | Lead, Counter | `0` | `40` |
| `strings` | String section | Counter, Pad | `0` | `48` |
| `nadaswaram` | Nadaswaram | Lead, Counter | `0` | `111` |
| `sitar` | Sitar | Lead, Counter, Arp | `0` | `104` |
| `santoor` | Santoor | Lead, Counter, Arp | `+12` | `15` |
| `epiano` | Electric piano | Lead, Counter, Pad, Arp | `0` | `4` |
| `harmonium` | Harmonium | Lead, Counter, Pad | `0` | `20` |
| `synthLead` | Synth lead | Lead, Counter | `0` | `81` |
| `whistle` | Whistle | Lead, Counter | `+12` | `78` |
| `brass` | Brass section | Lead, Counter, Pad | `0` | `61` |
| `synthPad` | Synth pad | Pad | `0` | `89` |
| `warmPad` | Warm pad | Pad | `0` | `89` |
| `choir` | Choir "aah" | Pad, Counter | `0` | `52` |
| `voice` | Vocal "aa" | Lead, Counter | `0` | `53` |
| `guitar` | Nylon guitar | Arp, Lead, Counter | `0` | `24` |
| `harp` | Harp | Arp, Counter | `0` | `46` |
| `pluck` | Synth pluck | Arp, Counter | `0` | `45` |
| `bass` | Finger bass | Bass | `0` | `33` |
| `synthBass` | Synth bass | Bass | `0` | `38` |
| *Drone* | Tanpura (`tanpura.ts`) | Drone (32-harmonic *jawari* sweep) | `-12` | `104` |

</details>

<details>
<summary><strong>6 Talas & 18 Percussion Kits</strong></summary>

- **Talas (`src/generate/rhythm.ts`)**: `Adi` (8 beats · 4+2+2), `Rupakam` (6 · 2+4), `Misra Chapu` (7 · 3+2+2), `Khanda Chapu` (5 · 2+3), `Dadra (6/8)` (6 · 3+3), `Keherwa (4/4)` (8 · 4+4).
- **Percussion Kits (18)**: `Mridangam + ghatam`, `Tabla`, `Drum kit`, `Kuthu (parai + thavil)`, `Electronic + tabla`, `Lo-fi`, `Bhajan (tabla + manjira)`, `Soft (shaker + rim)`, `Modern pop (808 + claps)`, `EDM / house (4 on the floor)`, `Trap (rolling hats + 808)`, `Cinematic (big drums)`, `Kuthu × EDM (parai + 4-on-floor + 808)`, `Gaana (dholak, claps, tambourine)`, `Mass BGM (taiko, 808, snare)`, `Boom-bap hip-hop`, `Soft 2020s melody (snaps + soft 808)`, and `None`. Right-head drum pitches (*mridangam*, *tabla*, *808 sub*) automatically tune to your chosen `Sa`.

</details>

- **Export Formats**:
  - **Audio (`.wav`)**: Normalized 16-bit stereo PCM rendered offline at `44.1 kHz` or `22.05 kHz` (`src/engine/wav.ts`).
  - **DAW-Ready MIDI (`.mid`)**: Standard MIDI File Format 1 (`480 PPQ`) with section markers, General MIDI program changes, channel 10 percussion mapping, and **RPN 0 (±2 semitone) pitch-bend streams** preserving Carnatic gamakas for GarageBand, FL Studio, Logic Pro, or Ableton Live (`src/engine/midi.ts`).
  - **Project & Backup (`.json`)**: Reopenable `.swarasense.json` song projects (backward-compatible with legacy `RagaLens` files) plus single-file JSON device backups containing settings, favourites, history, and practice logs.

---

## Swara Notation Reference (Compose)

SwaraSense's parser (`src/generate/notation.ts`) resolves bare letters automatically to the active raga's *swarasthanas* (selecting between two variants of the same swara in *bhashanga* ragas by melodic direction) and supports 7 scripts:

| Syntax | Meaning | Example |
| :--- | :--- | :--- |
| `S R G M P D N` | Base swaras (English or `Sa Ri Ga` / Tamil / Telugu / Kannada / Malayalam / Hindi) | `S R G M P D N` or `ஸ ரி க ம` |
| `R1`, `G2`, `M2`, `N3` | Explicit swarasthana variant (overrides raga default) | `S R1 G3 M1 P D1 N3` |
| `'` / `.` | Upper octave (*tara*) / Lower octave (*mandra*, prefix `.N` or suffix `N.`) | `S' R'`, `.N .D` or `N. D.` |
| `,` / `;` / `_` | Hold 1 unit / Hold 2 units / Rest 1 unit (`-` also extends) | `P , ; _` |
| `( ... )` / `[ ... ]` | Double speed inside brackets (nestable for 4× speed) | `(S R G M) ((P D N S'))` |
| `~` / `/` / `\` / `^` / `!` | *Kampita* oscillation / Slide up / Slide down / *Nokku* flick / Accent | `G~ /M \R N^ P!` |
| `# Name` / `\|` | Section header / Visual bar line | `# Charanam` / `S R G M \| P D N S' \|\|` |

---

## Run Locally and Deploy

### Prerequisites

- **Node.js `22+`** for web development, unit tests, and Windows Electron packaging (`Node 24+` recommended for Capacitor Android sync).

### Quick Start

```bash
git clone https://github.com/theflighttechofficial/swarasense.git
cd swarasense
npm install

npm run dev          # Start local dev server at http://localhost:5173
npm test             # Run Vitest unit & accuracy suite (21 tests across 5 active files)
npm run build:web    # Type-check (tsc -b) and emit production static build into dist/
npm run preview      # Preview the production dist/ bundle locally
```

### Web & Offline PWA (Vercel)

Because SwaraSense compiles to a static bundle (`base: './'` in `vite.config.ts`) with a service worker (`public/sw.js`) and web manifest (`public/manifest.webmanifest`), it works offline after first visit and installs as a PWA on desktop, Android, and iOS.

- **Vercel**: Import the repository in Vercel—`vercel.json` preconfigures `installCommand`, `buildCommand`, `outputDirectory: "dist"`, caching headers, and `Permissions-Policy: microphone=(self)`. Or deploy directly with `npx vercel --prod`.

### Windows Desktop App (Electron)

The Electron shell (`electron/main.cjs`) serves `dist/` from a secure custom `app://` protocol, persists window bounds & maximized state, enforces single-instance focus, restricts permissions strictly to microphone audio, adapts native title-bar overlays to Light/Dark theme, and uses native Save dialogs.

```bash
npm run electron:dev   # Build web bundle and launch Electron locally
npm run dist:win       # Build NSIS installer & single-file portable .exe in release/
npm run dist:win:zip   # Build portable zip distribution in release/
```

> **Note on Unsigned Builds**: Locally built or CI-built Windows `.exe` files are not code-signed, so Windows SmartScreen may show a prompt on first launch (*More info → Run anyway*).

### Android App (Capacitor 9)

The `android/` folder is a ready Capacitor project (`com.theflighttech.swarasense`) with microphone permission configured and native **Share Sheet / Documents fallback** exports (`src/platform/platform.ts`).

```bash
npm run android:sync   # Build dist/ and sync assets into android/
npm run android:apk    # Build dist/, sync, and assemble debug APK via Gradle
```

Or open `android/` directly in **Android Studio** after `npm run android:sync`.

### Automated CI/CD (`.github/workflows/build.yml`)

Every push or pull request triggers automated **Test + Web Build**, **Android APK** (`SwaraSense-android-apk` artifact), and **Windows Installer + Portable** (`SwaraSense-windows` artifact) jobs. Pushing a version tag such as `v1.4.0` automatically publishes a GitHub Release attaching the `.apk` and `.exe` binaries.

---

## Keyboard Shortcuts

| Key | Action | Key | Action |
| :---: | :--- | :---: | :--- |
| `Space` | Play / Pause active track | `/` | Focus Raga Library search |
| `1` – `9` | Switch screens (*Identify → Settings*) | `N` | Open **Make a song** wizard |
| `R` | Open a random popular raga | `T` | Toggle Light / Dark theme |
| `H` | Open **Help & music words** glossary | `M` | Mute / Unmute master audio |
| `?` | Show keyboard shortcuts modal | `Esc` | Close active dialog |
| `F11` | Toggle full screen *(Windows app)* | `Ctrl` `+`/`-`/`0` | Zoom in / out / reset *(Windows app)* |

**In the Studio** the letter shortcuts above are replaced by DAW keys: `Space` play/pause · `Enter` go to start · `R` record · `C` metronome · `L` loop · `S` split region at playhead · `Ctrl+D` duplicate region · `Del` delete region or notes · `Ctrl+Z` / `Ctrl+Y` undo / redo · `Ctrl+S` save project · `+` / `-` zoom · arrow keys move or transpose selected notes (`Shift` = octave).

---

## Project Layout

```text
SwaraSense/
├── src/
│   ├── theory/       137 ragas (ragas.ts), 164 film songs (songs.ts), plain-language moods (feel.ts),
│   │                 7 swara scripts & kattai (swaras.ts), Tamil/Tanglish syllable counter, 32-term glossary
│   ├── analysis/     Cooley-Tukey FFT (fft.ts), harmonic-summation salience & feature extraction (features.ts),
│   │                 joint (raga × Sa) scoring (match.ts), live YIN detector (yin.ts), Web Worker bridge
│   ├── generate/     Aro/avaro grammar walker (grammar.ts), melody/alapana/kalpanaswaram/tihai (melody.ts),
│   │                 120 Hz gamakas (gamaka.ts), raga chords (harmony.ts), 26 styles (styles.ts),
│   │                 Tamil 2020s blocks (tamil.ts), 6 talas & 18 kits (rhythm.ts), multi-script parser (notation.ts)
│   ├── engine/       21 synthesised instruments (voices.ts), Sa-tuned percussion (drums.ts), tanpura (tanpura.ts),
│   │                 7-bus Web Audio mixer & reverb (graph.ts), player, offline renderer, 16-bit WAV & Format-1 MIDI
│   ├── studio/       Multitrack DAW: project model & migration, event compiler, channel-strip engine & offline
│   │                 renderer, IndexedDB audio clips, WAV 16/24 + loudness + MIDI import/export, rule-based
│   │                 assistant, note-editing ops, undo store, and the Studio UI (ui/)
│   ├── state/        Zustand store with localStorage persistence & RagaLens backward migration (store.ts)
│   ├── platform/     Web download, Electron IPC save, Capacitor Filesystem/Share, ZIP utility (platform.ts, zip.ts)
│   └── ui/           8 React 19 views, SongWizard, Kolam SVG wheel, charts, Transport bar, Help & Shortcuts
├── electron/         Windows Electron main process (app:// scheme, window state, IPC) & preload bridge
├── android/          Capacitor 9 native Android project (com.theflighttech.swarasense)
├── tests/            Vitest suite (analysis accuracy, generator grammar, Tamil studio, DAW studio, YIN pitch, ZIP)
├── public/           App icons (SVG/PNG), PWA webmanifest, offline service worker (sw.js)
├── docs/images/      Screenshots and vector architecture / DSP pipeline diagrams
└── .github/workflows CI/CD pipeline for Web, Windows .exe, Android .apk, and tagged GitHub Releases
```

---

## Credits & License Notes

- **Film-Song Attributions**: Compiled from community sources—[Raaga of some Tamil Film songs (IIT Madras page)](https://ed.iitm.ac.in/~raman/music1.html), [Wikipedia: List of film songs based on ragas](https://en.wikipedia.org/wiki/List_of_film_songs_based_on_ragas), and [Citizen Matters: Ragas in Kannada movie songs](https://citizenmatters.in/kannada-movie-songs-and-the-raga-connection/). Because film music often adapts ragas loosely, attributions serve as listening references rather than strict musicological claims.
- **Typography & Icons**: *Baloo Thambi 2* and *Hind Madurai* (SIL Open Font License), *Lucide* icons. All instrument, tanpura, and percussion sounds are synthesized in code.
- **Author**: Built by **S. Varun Vaibhav** · *The Flight Tech Labs*.
