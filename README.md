<div align="center">

<img src="build/icon.png" alt="SwaraSense logo" width="96" height="96" />

# SwaraSense

**A pro-level, open-source alternative to Logic Pro, built for Indian music.**

Compose, record, edit, mix, master and export full songs in a multitrack studio that understands raga, tala and gamaka. It runs entirely on your device: Web (PWA), Windows and Android.

![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-8c1d18?style=flat-square)
![Platforms](https://img.shields.io/badge/platforms-Web%20PWA%20%C2%B7%20Windows%20%C2%B7%20Android-0c7c7a?style=flat-square)
![Offline](https://img.shields.io/badge/runs-100%25%20offline-2f9e44?style=flat-square)
![Ragas](https://img.shields.io/badge/ragas-137-a87200?style=flat-square)
![Status](https://img.shields.io/badge/3.0-one%20phase%20left-63534f?style=flat-square)

[Why SwaraSense](#why-swarasense) · [Feature map](#feature-map) · [Tour](#a-tour-of-the-studio) · [Indian music intelligence](#indian-music-intelligence) · [Run and build](#run-and-build) · [Quality](#how-it-is-tested) · [Roadmap](#roadmap) · [License](#license)

<br />

<img src="docs/images/studio-daw.png" alt="The SwaraSense Studio: a song in Shanmukhapriya with chord lane, sections and melody tracks in the arrange view, and the mixer with output routing, inserts and quick-mix styles below" width="100%" />

<sub>SwaraSense is an independent open-source project. It is not affiliated with, endorsed by or connected to Apple Inc. Logic Pro is a trademark of Apple Inc., used here only to describe what kind of tool SwaraSense is.</sub>

</div>

---

## Why SwaraSense

Professional DAWs are built around Western equal-tempered music. You can make Indian film music in them, but the DAW does not know what a raga is, cannot tell a kampita from a wrong note, and has no idea that a tihai should land on the sama.

SwaraSense starts from the other end. Every part of the studio knows the song's raga, Sa, tala and sections:

- the piano roll shades the rows outside the raga and labels every row with its swara;
- session players write bass, keys, guitar, strings, drums, mridangam and fills that stay in the raga and keep the tala;
- Flex-Pitch shows a singer's notes as swaras with cents, and fixes drift *to the raga*, keeping the gamakas;
- harmony voices move each sung note a number of raga notes, so a harmony in Mohanam stays in Mohanam;
- the chord lane suggests chords made only from the raga's notes;
- live loops change on the next sama or anga of the tala, not only on the next bar;
- the play surface has the raga's notes and no others, and a slide of the finger is written as a gamaka;
- a track prints as staff notation or as swara notation along the counts of the tala;
- every instrument can play the raga in just intonation, worked out from the 22 shrutis.

Around that sits the kind of studio you would expect from a desktop DAW: multitrack recording with takes and comping, time-stretch and pitch-shift, an effects rack on every channel, buses, track stacks, VCA faders, sidechains, automation of any parameter, track freeze, and a mastering assistant that delivers a streaming-ready MP3 or WAV.

It is free, open source (AGPL-3.0), and fully offline. No account, no cloud, no telemetry. Audio you record or import never leaves your device.

---

## Feature map

A Logic Pro user will recognise most of this. The right-hand column is honest about what is there today.

| Area | In SwaraSense | Status |
| :--- | :--- | :--- |
| **Arrange view** | Tracks, regions, markers, loop, snap, zoom, tempo and meter maps with ramps, a chord lane, and an arranger lane that moves, copies, splits and joins whole sections with everything in them | Done |
| **Templates** | 30 starting points by film situation and style, from a hero entry to a kriti, each with its players, sounds, sections and mix. Any project can be kept as a template of your own | Done |
| **Live loops** | Every track by every section as a grid you play by hand. Changes wait for the next sama, anga, bar or beat. What you played can be written to the timeline | Done |
| **Play surface** | Pads, keys or glide strips with the raga's notes only, for several fingers, a mouse or the letters of your keyboard. Slides become gamakas. Record into the song, or keep what you just played | Done |
| **Score on paper** | Any instrument track as a PDF: staff notation, or swara notation with the claps and waves of the tala; with words, chord names, sections and gamaka signs, in seven scripts | Done |
| **Session players** | Ten players (melody, hook, counter-melody, bass, keys, guitar, strings, drums, percussion, transitions) with styles, a complexity and intensity pad, four levels, and reasons for each choice | Done |
| **Song wizard** | Scene, language, raga, one of 64 styles, form, voice, 12 ideas to compare, then a mixed song in the Studio | Done |
| **Assistant** | Type what you want changed ("make the charanam sadder", "add a flute answer after every hook line"), in English or in Tamil, Telugu or Malayalam words in Latin letters. It shows its plan and what would change first; one undo takes it back. Rules and a word table, no model, no network | Done |
| **Arrangement check** | Suggestions in plain words (a clash in the low register, a hook that never returns, no room to breathe), each with a one-tap fix that has been tried and raises its score | Done |
| **Lyrics to melody** | Tamil, Telugu and Malayalam lines (script or Latin letters) set on the tune: long vowels on long notes, stress on strong beats; keep the tune, re-time it, or split the line. Words show on the notes and go into MusicXML and MIDI | Done |
| **Guide vocal** | A synthetic voice sings the tune with its words, on a vowel or in swara names, so a singer can learn it. It follows the tune when the tune changes, and saves as a WAV of its own | Done |
| **My style** | Learns your steps, rhythms and chord moves from songs you choose, on your device, and lets them shape new parts by a slider | Done |
| **Tuning** | Equal temperament, just intonation for the raga, a scale's own tuning, or your own cents for each swara, on every instrument, in auto-tune and in MIDI | Done |
| **World packs** | Arabic maqam and Javanese gamelan with their own scales, rhythm cycles, instruments and players, next to amapiano, K-pop and Hindustani basics | Done |
| **Piano roll** | Raga snap, swara labels and typing, controller lanes, note chance, tuplets including khanda and misra, chord stamp, velocity curves, step input from MIDI | Done |
| **Gamaka editor** | Draw a note's pitch curve or start from kampita, jaru, nokku, odukkal and others; exported to MIDI as pitch bend | Done |
| **Drum machine** | Per-lane length, rate and swing; flams, rolls, chance; Euclidean fills; 18 kits from studio kit to Kerala melam, darbuka and gamelan drums | Done |
| **Instruments** | 174 presets on 8 engines (physical-model piano, plucked strings and mallets; real-time synth, organ, bowed strings, winds), a sampler for your own samples, sound packs, amp and pedalboard | Done |
| **Recording** | Several inputs at once, punch in, loop recording into takes, swipe comping, MIDI capture, latency per device | Done |
| **Flex and time** | Follow the song tempo with warp markers, pitch shift with formants kept, Flex-Pitch on sung notes, transient detection, audio quantise, slicing to a sampler | Done (Flex timing not yet) |
| **Mixer and routing** | Inserts on every track, bus and the master; aux buses with pre or post-fader sends; track stacks; VCA faders; output routing; sidechain; routing loops refused with a clear message | Done |
| **Effects** | 8-band parametric EQ, compressor with sidechain, multiband compressor, de-esser, gate, transient shaper, convolution reverb, tempo-synced echo, saturation, stereo imager, plus 11 amp and pedal units | Done |
| **Automation** | A lane for any parameter (mixer, sends, insert effects, synth macros); freehand drawing, ramps, Touch and Latch writing | Done |
| **Vocal tools** | Auto-tune in the raga, a full vocal chain in one click, harmony tracks in the raga, vocal sound presets | Done |
| **Mastering** | Mastering assistant: analyses loudness, true peak, tone against the style's target and stereo width, then sets EQ (±6 dB at three points), multiband glue, width and a true-peak limiter. Four characters (Transparent, Warm, Punchy, Clean), loudness-matched A/B, mono check | Done |
| **Export** | WAV 16/24-bit and 32-bit float, MP3 128 to 320 kbps, 44.1/48/96 kHz; the whole song, the loop or the selected region; cancel at any time; a report of loudness and peaks before and after. Stems, MIDI type 1, scores as MusicXML and PDF, project files with audio | Done. DAWproject later |
| **Performance** | Track freeze; exports render groups of tracks in parallel; mastering and encoding run off the main thread | Done |
| **Stem separation, audio to MIDI** | Optional on-device model packs | Not started (Phase 12) |
| **Plug-ins** | Audio Units and VST do not run in a browser or WebView | Not planned |

Beyond the studio, SwaraSense has an **Identify** screen that finds the raga and Sa of a recording, a raga library with a beginner's guide, a swara notation editor in seven scripts, a Tamil 2020s production page with a lyric helper, a live tuner and a practice room.

---

## A tour of the studio

### Mixer: inserts, buses, stacks and VCAs

<img src="docs/images/studio-mixer.png" alt="The mixer with the 8-band parametric EQ open on the lead track; below it, channel strips with output and VCA selects and insert slots, a drum stack bus with a compressor, a plate aux bus with a convolution reverb, a VCA fader named Melodies, and the master" width="100%" />

Every channel strip has an output (the master or any bus), insert slots you can add, reorder, bypass and remove, the channel EQ and compressor, sends, pan, fader and meter. Click an insert to open its editor.

- **Aux buses** are fed by sends from any track, before or after its fader. A plate reverb or a throw delay lives on one bus and serves every track.
- **Track stacks** (group buses) take the tracks routed to them through one set of inserts and one fader. A stack folds to a single row in the arrange view.
- **VCA faders** move a set of track faders together and keep their balance. Nothing is summed, so each track still goes to its own output.
- **Sidechain**: the compressor and the gate can listen to another track or bus. The **Bass and beat** Quick mix uses this to duck the bass under the drums.
- A change that would make a routing loop is refused, and the message names the loop: *"Routing loop: Plate → Drum stack → Plate."*
- **Quick mix** measures each track's loudness from a render and sets faders, pan, EQ, compression and sends by role. It also stacks the drums on a bus with a glue compressor.

Old projects sound exactly as they did: the old reverb and delay sends now feed two built-in returns, and a reference test holds every older project to within 0.1 dB of the previous engine.

### Automation of any parameter

<img src="docs/images/studio-automation.png" alt="The arrange view with automation lanes open: a lead track automating band 6 gain of its parametric EQ, and a counter-melody volume lane, with the Draw tool next to the Automation button" width="100%" />

Open a lane under any track and pick what it controls: volume, pan, any send, the channel EQ and compressor, stereo width, a synth's cutoff or resonance, or any parameter of any insert effect.

- Click to add a point, drag to move it, double-click to delete it.
- **Draw** for freehand curves. **Shift-drag** draws a straight ramp.
- **Touch** and **Latch**: move a mixer control while the song plays and SwaraSense writes it. Touch returns to the lane when you let go; Latch holds the last value until you stop.

Automation plays the same live and in exports; the test suite renders the same filter sweep both ways and compares them.

### Vocals: Flex-Pitch, auto-tune, harmony, vocal chain

<img src="docs/images/studio-vocal.png" alt="The audio editor on a sung line: time and pitch controls, Flex-Pitch showing eight notes labelled with swaras and cents, transients, auto-tune presets, and the vocal chain and harmony buttons" width="100%" />

- **Flex-Pitch** finds the sung notes and labels each with its swara and how many cents off it is. Drag a note to the nearest raga note, flatten a gamaka, or fix the drift of a whole take to the raga. The gamaka keeps its shape.
- **Auto-tune** pulls a voice to the song's raga (or all 12 notes), with retune speed, amount and humanize. One button tunes every vocal track.
- **Harmony** copies a vocal track and moves every note two or four raga notes up, or two down. Each harmony note is a note of the raga, whatever its shape (pentatonic, vakra or full).
- **Full vocal chain** adds an 8-band EQ, a de-esser and a compressor, sends to a plate reverb bus and a throw delay bus, and writes delay throws on the last beat of each phrase. One undo takes it all back.

All of this is non-destructive: the original recording is kept, and every change is rendered from it.

### Mastering, freeze and export

<img src="docs/images/studio-mastering.png" alt="The Master and export tab: the mastering assistant set to Warm with its analysis table (mix and mastered loudness, true peak, stereo), a tone chart against the target curve, EQ, width and warmth sliders, A/B and mono check buttons; below, the export options with MP3 256 kbps chosen and the export report" width="100%" />

**Mastering assistant.** Choose a character and a loudness, then press **Analyse and master**. SwaraSense renders the mix and measures it the way streaming services do (ITU-R BS.1770 loudness, 4x oversampled true peak). It compares the tone with a target curve for the song's style and checks stereo width and phase. Then it sets:

- a gentle corrective EQ, at most ±6 dB at three points;
- three-band glue compression;
- width and warmth;
- a look-ahead true-peak limiter at −1 dBTP, with the gain that meets the loudness target.

Every value stays editable. **A: original** plays the unmastered mix turned to the same loudness, so you hear the difference in tone and punch rather than just level. **Mono check** sums left and right. The same processing runs in playback (an AudioWorklet) and in the export; the test suite holds them to within −120 dB of each other.

**Export** writes WAV (16-bit dithered, 24-bit or 32-bit float) or MP3 (128 to 320 kbps) at 44.1, 48 or 96 kHz. Export the whole song, the loop or the selected region. Cancel at any time and nothing half-written is saved. Afterwards a report lists loudness, the loudest three seconds, sample and true peak, and loudness range, before and after mastering. Scores go out as MusicXML for MuseScore, Dorico or Sibelius, or [straight to paper](#scores-on-paper).

**Freeze** (the snowflake on a track) renders a track's instrument and inserts to a file. Fader, pan and sends stay live. If you edit a frozen track, it plays live again until you refreeze it. On the test laptop, 32 tracks with three inserts each dropped out in live playback before freezing; frozen, they play without a single dropout.

### Song wizard and ideas

<img src="docs/images/song-wizard.png" alt="The song wizard showing twelve idea cards to compare, each with a score, three plain reasons, and tune and groove choices" width="100%" />

**Make a song** (`N`) walks through the situation (hero intro, romance, sad, folk celebration, devotional…), language, raga, style, form and voice. It then writes 12 tunes and 12 grooves, each scored for raga fit, singability, hook strength and groove, with three plain reasons on every card. Take the tune from one idea and the groove from another, and the song opens in the Studio, arranged and mixed. On the default choices that is eight taps. All 64 styles are there, from Cinema 2026 and Tamil 2020s to Kerala melam, Hindi ghazal, maqam and K-pop.

### Templates and the arranger lane

<img src="docs/images/studio-templates.png" alt="The template chooser: cards for film songs, dance and background score; on the right the Hero entry template with its sections drawn by their energy, its raga, Sa and tempo, its tracks, and the button that starts with it" width="100%" />

**New from a template** opens one of 30 starting points, chosen by situation: a love duet, a hero entry, a lullaby, a kuthu number, a chase, a kriti, a temple festival, a ghazal evening, a tanpura to sing over. A template brings tracks with their players and sounds, sections with their energy, and a mix. Start with empty tracks and fill them one by one, or have every part written at once. Any project of yours can be kept as a template too.

The **arranger lane** above the chords shows the song's sections as blocks. Drag a block to move that section with everything in it: every track, the chords, the automation, the tempo. `Ctrl`-drag plays it a second time in the new place. Pull an edge to move the border between two sections, or click a block to rename, split, join, loop or delete it.

### Live loops

<img src="docs/images/studio-live.png" alt="The Live loops tab: tracks down the side, the song's sections across the top as cells, some playing with progress bars and some waiting with a countdown, the counts of the tala above, and buttons to stop all and finish" width="100%" />

The same song as a grid you can play. Press a cell and that track plays that section over and over; press the name of a section and every track goes there. A change waits for the tala: the next sama, anga, bar or beat, or the end of the section that is playing. Drum patterns have cells of their own. The number keys start sections and `0` stops every track.

When you are done, **Write to timeline** turns the performance into an ordinary arrangement with sections, chords and regions, and it sounds as it did when you played it. The test suite records a performance and compares it with the arrangement written from it. One undo brings the old arrangement back.

### Play surface

<img src="docs/images/studio-surface.png" alt="The Play surface tab: three rows of pads, one for each octave, with the swaras of the raga, Sa and Pa in their own colours; the Pa pad is pressed, with the trail of a slide that came from Ga; above the pads the track, the choice of pads, keys or glide, the octave, and the buttons Record and Keep what I played" width="100%" />

Play the selected track with your fingers, a mouse or the letter rows of your keyboard. The pads hold the raga's notes and no others, so you cannot hit a wrong one. **Keys** looks like a piano without the keys the raga does not use. **Glide** is a string: the pitch follows your finger, and a magnet sets how firmly each swara holds it. Drum kits show their own pads.

Slide to the next swara and the note bends there, as on a veena or a violin. Move up and down for vibrato. **Record** starts the song and writes what you play into the track: the slide becomes the gamaka of the note, and the notes start where you played them or on a grid you choose. Did you play something good without recording it? **Keep what I played** writes your last phrase anyway. On a phone, turn it on its side and the surface fills the screen.

### Scores on paper

<img src="docs/images/studio-score.png" alt="The Score dialog: on the left the track, staff or swara notation, what to print, script, size and paper; on the right the page as it will be printed, a tune in Kalyani in swara notation, with the claps and waves of the tala and the chord names above each line and Tamil words below" width="100%" />

**Score (PDF)** in the Master & export tab prints any instrument track on A4 or Letter. Choose staff notation, with the swaras under the notes if you like, or swara notation the way Carnatic songs are printed: one cycle of the tala to a line, claps, waves and finger counts above it, commas for held notes and dots for the octaves. Words, chord names, section names and gamaka signs can be printed or left out. The last page explains the signs that were used.

The preview is the page you will get. Swaras can be in English, Tamil, Telugu, Kannada, Malayalam or Hindi letters. Both notations follow general practice; if you read them for a living, please tell us what looks wrong.

### An assistant that edits, and a second pair of ears

<img src="docs/images/studio-assistant.png" alt="The Assistant tab: a request to make the charanam sadder and add flute answers, the plan it understood, the list of what would change, and the arrangement check with a suggestion, its scores and the Fix button" width="100%" />

Type a request and SwaraSense shows what it understood before it touches anything. **Preview changes** lists what would be different, and **Do it** is one undo step. It works on your song's own sections and tracks:

- *make the charanam sadder* slows that section a little, softens and joins the tune (its notes stay the same), adds gamaka and thins the drums and bass;
- *add a flute answer after every hook line* writes a new flute track with a short answer after each phrase of the hook;
- *double the tempo in the drop*, *drums quieter and bass louder*, *change the lead to violin*, *repeat the pallavi at the end*, *change the raga to Kalyani*;
- *charanathai sogama maathu*, *pallavi lo violin pettu*, *drums kurakkuka*: Tamil, Telugu and Malayalam words in Latin letters work too.

There is no language model behind it and nothing leaves your device. It is a word table and a set of rules, so it says plainly when it does not understand.

**Arrangement check** reads the song with the same scorers the players use and tells you what it finds: *"Guitar and Strings clash in the low register in Pallavi (bars 5-12)."* Each suggestion has a **Fix** that has already been tried on a copy of the song and raises its score.

### Lyrics on the tune

<img src="docs/images/studio-lyrics.png" alt="The Lyrics fit card: Tamil lines split into syllables with the long vowels underlined, each with its phrase, how many long vowels are held and the choices to keep the tune, fit the tune or split the line; next to it the My style card with a learned song" width="100%" />

Type a line for each phrase, in Tamil, Telugu or Malayalam script or in Latin letters. SwaraSense splits it into syllables, marks the long vowels (nedil, deergha) and finds each word's stress. Then it sets the words: long vowels on notes of a beat or more, stress on strong beats, the line ending on one. Keep the tune as it is, let the phrase be re-timed for the words, or split a long line over two phrases. On the 90 test lines, every long vowel is held for a beat or more.

**My style** learns from songs you choose: how your tunes step, the rhythms you use, which chord follows which. Turn up the slider in a melody, hook or counter-melody player and those habits shape the part, inside the raga and over the chords. At zero, the player writes exactly what it wrote before.

### A guide vocal for your singer

<img src="docs/images/studio-guide.png" alt="The Lyrics and guide vocal card: a guide vocal track under the melody, the choice of a higher or lower voice and of words, vowel or swara names, and buttons to hear it and to save it as a WAV" width="100%" />

**Add guide vocal** sings a tune with its words, on one vowel or in swara names, gamakas included, so a singer can learn it. It sits on a track of its own, in the octave where the voice is comfortable, and follows the tune when you change it. **Save as WAV** writes the guide alone. The voice is made by the app from formants and noise. It is a guide and does not try to be a singer.

### Tuning, maqam and gamelan

<img src="docs/images/studio-tuning.png" alt="The tuning panel on a song in Maqam Rast: scale's own, equal, just or my own tuning, a slider in cents for each swara with G3 and N3 at minus 50, and buttons to hear the scale and to compare it with equal temperament" width="100%" />

Click the raga's name in the toolbar to choose how the song is tuned: equal temperament, just intonation for the raga (chosen from the 22 shrutis), the scale's own tuning, or your own cents for each swara. Every instrument follows it, and so do auto-tune, Flex-Pitch and the stems. MIDI files carry it as pitch bend.

Two packs go beyond the ragas. **Arabic maqam** has Rast, Bayati and Hijaz with their quarter tones, four rhythms, and oud, ney, qanun and darbuka. **Javanese gamelan** has slendro and pelog, the lancaran and ketawang cycles, and saron, bonang, gender and gongs. The musical facts behind both are listed in [docs/WORLD_PACKS.md](docs/WORLD_PACKS.md) and still need a musician's check. If you play this music, please tell us what is wrong.

### Chord lane, sections and players

<img src="docs/images/studio-chords.png" alt="The Studio with the chord lane named in both Western chords and swaras, section markers, and the Generate tab" width="100%" />

The chord lane names every chord two ways (D6 and Sa-Ga-Pa-Da). Double-click a bar for the chord that best fits the melody in the raga, or press **Suggest** for five whole-song progressions in a harmony style (drone, modal, film, pop loop, cinematic). Players follow the chords, the sections and an energy curve. The same seed always writes the same part.

A new song comes with a progression of its own, made only from the raga's notes. In a film song the refrain asks, answers and closes at home, the verse sets out from another chord and leads back, and the intro may hold Sa under the chords. Another seed usually brings another progression. A classical or folk style that lives over a drone keeps its drone.

### More of the studio

<p align="center">
  <img src="docs/images/studio-sounds.png" alt="The Sounds tab with categories, genre and mood chips, favourites and previews" width="49%" />
  <img src="docs/images/studio-instrument.png" alt="The Instrument tab editing a veena preset" width="49%" />
</p>
<p align="center">
  <img src="docs/images/studio-pedalboard.png" alt="The amp and pedalboard on a 2.0 instrument" width="49%" />
  <img src="docs/images/studio-sampler.png" alt="The sampler with samples mapped across the keyboard and a waveform with loop markers" width="49%" />
</p>

---

## Beyond the studio

<p align="center">
  <img src="docs/images/create-studio.png" alt="The Create screen with a Cinema 2026 song: style cards, the multi-track arrangement and the transport" width="49%" />
  <img src="docs/images/identify-results.png" alt="Identify results for the demo clip: ranked raga candidates with confidence bars and the swara wheel" width="49%" />
</p>
<p align="center">
  <img src="docs/images/tamil-studio-top.png" alt="The Tamil 2020s page with nine modern Tamil production vibes" width="49%" />
  <img src="docs/images/ragas-guide.png" alt="The beginner raga guide: find a raga by feeling, with colour meters" width="49%" />
</p>
<p align="center">
  <img src="docs/images/compose-studio.png" alt="The Compose screen for writing swara notation" width="49%" />
  <img src="docs/images/practice-top.png" alt="The practice room with the tala metronome and ear trainer" width="34%" />
  <img src="docs/images/mobile-tamil.png" alt="SwaraSense on a phone" width="14%" />
</p>

| Screen | What it does |
| :--- | :--- |
| **Identify** (`1`) | Load an audio or video file, record from the microphone, or try a demo. SwaraSense finds Sa and ranks 137 ragas by how well the recording fits them, flags *graha bhedam* look-alikes, and turns the melody into a rough swara sketch you can open in Compose or the Studio. |
| **Create** (`2`) | Make a full arrangement from a style, raga, tala and seed in one step, in 32 styles from Cinema 2026 and Tamil 2020s to the 80s film sound and the Carnatic concert. Compare ideas, restyle a tune, get lyric suggestions. |
| **Compose** (`3`) | Write swara notation in English, Tamil, Telugu, Kannada, Malayalam or Hindi script with raga-locked note keys; continue a line; hear it with a backing band. |
| **Tamil 2020s** (`4`) | Vibes from kuthu to lo-fi, a hook lab, block-based song structure, and a lyric helper in Tanglish, Tamil script or English that checks syllables against the notes. |
| **Studio** (`5`) | Everything in the tour above. |
| **Ragas** (`6`) | 137 ragas (72 melakartas, 65 janyas) and 164 film-song references, with plain-language moods, playable arohanam and avarohanam, swara wheels, and a beginner's guide. |
| **Live** (`7`) | A real-time tuner with a tanpura drone and a rolling raga guess. |
| **Practice** (`8`) | Tala metronome with nadai, ear trainer, and a practice timer. |

---

## Indian music intelligence

- **Raga grammar.** Melodies walk the raga's arohanam and avarohanam across octaves, including vakra (zig-zag) ragas. Players rest on the raga's favourite notes and end phrases where the raga likes to end them.
- **Tala.** Adi, Rupakam, Misra Chapu, Khanda Chapu and others, with nadai. Percussion players write tihais that land on the sama.
- **Gamaka.** Notes carry pitch curves (kampita, jaru, nokku and more) at 120 points a second. They get shallower at fast tempos, play on every instrument and export to MIDI as pitch bend.
- **Tuning.** The 22 shrutis give a just tuning for each raga, picked by how many pure fifths, fourths, thirds and sixths it makes between the raga's notes. The notes themselves are not changed: the cents are added when they sound, so you can try another tuning at any time.
- **Swaras everywhere.** Piano-roll rows, Flex-Pitch notes, chord names and the score view use swara names, in seven scripts.
- **Tunes that breathe.** A phrase has a direction and a resting note to arrive at, and it ends early enough for a singer to take a breath.
- **Scorers you can read.** Raga fit, chord-melody fit, singability, hook strength, groove and room for other parts are deterministic scorers. When the studio picks a version, it tells you why in plain words.
- **No copied melodies.** Styles describe general traits (tempo range, metre, instruments, hook shape). SwaraSense never includes, samples or learns from the melodies, lyrics or recordings of film songs, and presets do not use real composers' names.

---

## Offline and private by design

- No network calls at runtime, no telemetry, no account.
- All instruments are synthesised or physically modelled in code, or come from samples you import. No third-party sample libraries are bundled.
- Composition is reproducible: a seed, the musical context and a generator version always give the same notes. Generator versions are frozen once shipped, so a saved song regenerates the same way years later.
- Projects store the notes themselves, not only seeds, so a project plays the same even if a generator improves.
- Optional large add-ons (planned model packs) will be files you import, checked by SHA-256 and removable.
- Mastering, MP3 encoding and analysis run on your device, in a background worker.

---

## Run and build

**Prerequisites:** Node.js 22 or newer (24 recommended for Android sync). Microsoft Edge or Google Chrome for the browser-based audio and UI checks.

```bash
git clone https://github.com/theflighttechofficial/SwaraSense.git
cd SwaraSense
npm install

npm run dev          # dev server at http://localhost:5173
npm run build:web    # type-check and build the static app into dist/
npm run preview      # serve dist/ locally
```

**Web / PWA.** The build is a static bundle with a service worker, so it works offline after the first visit and installs as an app. `vercel.json` is ready for Vercel.

**Windows (Electron).**

```bash
npm run electron:dev   # build and launch
npm run dist:win       # NSIS installer and portable .exe in release/
```

Local and CI builds are not code-signed, so Windows SmartScreen may ask once (*More info → Run anyway*).

**Android (Capacitor).**

```bash
npm run android:sync   # build and copy into android/
npm run android:apk    # build a debug APK with Gradle
```

CI (`.github/workflows/build.yml`) builds the web app, an Android APK and the Windows installer on every push, and attaches them to a GitHub Release for version tags.

### Keyboard shortcuts in the Studio

`Space` play/pause · `Enter` go to start · `R` record · `C` metronome · `L` loop · `S` split at playhead · `Ctrl+D` duplicate · `Del` delete · `Ctrl+Z` / `Ctrl+Y` undo / redo · `Ctrl+S` save · `+` / `-` zoom · arrows move or transpose notes (`Shift` = octave). While Live loops is open, `1`–`9` start sections and `0` stops every track. On the play surface the letter rows play swaras when you switch that on. Outside the Studio, `1`–`9` switch screens, `N` opens the song wizard and `?` lists every shortcut.

---

## How it is tested

Every phase has to pass all of these before it is called done:

```bash
npx vitest run             # unit, determinism, fingerprint, property and migration tests
npx tsc -b                 # type check
npx oxlint                 # lint
npm run test:audio         # real-engine audio checks in headless Edge
npm run test:ui            # the real UI driven end to end in headless Edge
node scripts/screenshots.mjs   # refresh the screenshots in this README
```

At Phase 17: 749 unit tests pass (one skipped: it needs Python), the audio suite passes all 204 checks, and the UI suite passes all 269. Audio checks include:

- renders that are not silent and have no NaN, and live playback and offline export matching within a set tolerance;
- every older project still within 0.1 dB of its reference render;
- sidechain ducking, EQ and multiband flatness, gate depth, and a harmony line that stays in the raga;
- a mastered export of the 1.4 project at −14 LUFS (±0.5 LU) and under −1 dBTP;
- gamakas measured on every engine, each note against its drawn curve, and slides recorded from the play surface against the path of the finger;
- a live-loops performance and the arrangement written from it, which have to sound the same;
- an MP3 that decodes back to the right length;
- parallel and frozen renders that match the normal render to within −90 dB.

Generator version 1 is frozen by 104 fingerprints, version 3 of the session players by fingerprints of every player and style, and versions 4 and 5 by fingerprints of what they changed, version 5 on a whole song in each of the 64 styles. A song keeps the version it was written with.

Progress, measured figures and known limitations for every phase are logged in [docs/STUDIO_2_ROADMAP.md](docs/STUDIO_2_ROADMAP.md). The Studio's architecture and module map are in [docs/STUDIO.md](docs/STUDIO.md).

---

## Roadmap

SwaraSense 3.0 is built in phases. Each one ships with its tests and a log entry.

| Phase | Scope | Status |
| :---: | :--- | :--- |
| 0–5 | Studio foundations, instrument engine, sound browser, sampler, pedalboard | Done |
| 6 | Musical context, chord track, session players, scorers | Done |
| 7 | Style profiles, South Indian and world styles, production wizard, themes | Done |
| 8 | Piano roll, gamaka editor, drum machine | Done |
| 9 | Audio editing and recording: stretch, Flex-Pitch, transients, takes and comping | Done |
| 10 | Buses, routing, effects rack, sidechain, automation of any parameter, vocal tools | Done |
| 11 | Mastering assistant, true-peak limiter, MP3 and float WAV, range export and report, MusicXML, track freeze, parallel rendering | Done |
| 12 | Optional audio intelligence: stem separation, audio to MIDI, chords from audio | Not started |
| 13 | Composition intelligence: learning from your songs, lyrics-to-melody fitting, arrangement check, an assistant that edits | Done |
| 15 | Tuning systems and world music: just intonation, custom tunings, Arabic maqam and Javanese gamelan | Done |
| 16 | Guide vocal: a synthetic voice that sings the tune with its words | Done |
| 17 | Workflow: arranger lane, project templates, live loops, PDF scores, play surface | Done |

Known limitations right now include: many tracks with heavy inserts still need freezing to play live on a mid-range laptop; Flex edits pitch but not timing; there is no DAWproject export yet; and apart from the play surface the Studio is designed for a mouse and keyboard, so editing is cramped on a phone.

---

## Contributing

Issues and pull requests are welcome. Please read [CLAUDE.md](CLAUDE.md) first: it lists the rules every change follows (offline only, seeded composers, frozen generator versions, backward-compatible projects, no copied melodies, permissive dependencies only). Run the checks above before you open a pull request.

---

## License

SwaraSense is free software, licensed under the **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)). You may use, study, change and share it. If you share it or a changed version of it, or let other people use a changed version over a network, you must offer them the source code under the same licence.

Third-party parts keep their own licences: React, Zustand, Signalsmith Stretch and Capacitor (MIT), Lucide icons (ISC), and the Baloo Thambi 2 and Hind Madurai fonts (SIL Open Font License). The MP3 encoder, [@breezystack/lamejs](https://github.com/shijinyu/lamejs) (LGPL-3.0), loads only when you export an MP3, as a separate, replaceable file.

Film-song raga references come from community sources ([IIT Madras list](https://ed.iitm.ac.in/~raman/music1.html), [Wikipedia](https://en.wikipedia.org/wiki/List_of_film_songs_based_on_ragas), [Citizen Matters](https://citizenmatters.in/kannada-movie-songs-and-the-raga-connection/)). They are listening references, not strict musicological claims.

Built by **S. Varun Vaibhav** · *The Flight Tech Labs*.

<sub>Logic Pro is a trademark of Apple Inc. SwaraSense is not affiliated with or endorsed by Apple.</sub>
