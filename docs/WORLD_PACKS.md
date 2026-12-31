# World packs

A world pack teaches SwaraSense one more musical tradition: its scales, its rhythm cycles, the sounds it is played on,
and at least three styles that use them. This page is for people who add a pack or check one. It has the recipe, the
tuning system the packs stand on, and the list of musical facts that still need a musician's eye.

Packs so far:

| Pack | Group in the style list | Scales | Rhythms | Styles |
|---|---|---|---|---|
| Kannada film, Hindi film | Kannada film, Hindi film | Carnatic ragas | adi, keherwa, dadra | 3 and 3 |
| Amapiano, K-pop, Hindustani basics | World: … | ragas, thaats | keherwa, teentaal, rupak | 3 each |
| Arabic maqam | World: Arabic maqam | Rast, Bayati, Hijaz | maqsum, baladi, sa'idi, sama'i | 3 |
| Javanese gamelan | World: Gamelan | slendro, pelog, pelog (five notes) | lancaran, ketawang | 3 |

## The recipe

Each step names the file it goes in. A pack that only needs ragas and talas the app already has can skip steps 1 to 4.

1. **Scale**, in `src/theory/scales.ts` (`SCALE_SPECS`). Write it on the nearest semitones as swaras, going up and
   coming down, then give each swara that is not on a piano key its distance in cents (at most 50 either way). Name the
   resting notes. World scales are kept apart from the 137 ragas, so Identify and the raga library do not change.
2. **Rhythm cycle**, in `src/generate/rhythm.ts` (`TALAS`): the number of counts, how they group and which are strong.
3. **Sounds**. Presets go in `src/studio/instruments/presets.ts` under the category World, kits in `kits.ts`. Build
   them from the eight engines; an engine is only extended when a new body or partial set is really needed. Every new
   kit stroke needs a line in `LEGACY_FALLBACK`, so older sounds can stand in.
4. **Players**, only when the music moves in a way the existing players cannot. Add a style to a player in
   `src/compose/composers/world.ts`. The styles that already shipped are frozen: never change what they write.
5. **Styles**, at least three, as JSON in `src/compose/styles/profiles/` and registered in its `index.ts`. `scales`
   lists the scales the style is written for. Leave out `legacy`. Write every fact that has no source in `notes`.
6. **Pack entry** in `src/compose/styles/packs.ts`: scales, rhythms, tempo range, the sounds that make it recognisable,
   and what is assumed or missing.
7. **Words**. Each term a user will meet gets an entry in `src/theory/glossary.ts`, in plain language.
8. **Tests**. `tests/packs.test.ts` checks every pack: at least three styles, the talas and tempo range agree, the
   sounds exist and are used, twenty songs hold to the scale. Add the scale's cents and the rhythm's strokes to
   `tests/world15.test.ts`, and take fingerprints of any new player style.

No pack copies a melody, a recording or a named performer's style. Profiles describe general traits only.

## Tuning

A note is always a whole MIDI number. What a tuning changes is how far from equal temperament each swara sounds, in
cents, counted from Sa (`src/theory/tuning.ts`). A project has one of four tunings, picked by clicking the raga name in
the Studio toolbar:

| Tuning | What it does |
|---|---|
| Equal | 12 equal steps. Every Carnatic raga plays this way unless you change it. |
| Just | Each swara goes to one of the 22 shrutis: the set that gives the raga the most pure fifths, fourths, thirds and sixths, counting those with Sa and Pa double. |
| Scale's own | The cents in the scale's entry. World scales start here. |
| My own | A value per swara, up to 50 cents either way. |

All eight sound engines, the piano roll preview, bounces, stems and frozen tracks use the tuning. Auto-tune, Flex-Pitch
and harmony voices aim at the tuned notes. Drums and recorded audio are left alone.

**MIDI.** Other programs know nothing of these tunings, so notes leave as pitch bend. A single line stays on one
channel. A chord whose notes need different bends is spread over MPE member channels, one per offset. Reading such a
file back into an empty project recovers the tuning. MTS-ESP is not supported: it needs a native plugin.

**MusicXML** can only write quarter tones, so a note 35 cents or more from its key gets a quarter-tone sign.

## Facts to check

`docs/3.0/RESEARCH.md` has no source for the material below. It is common textbook knowledge written from memory, so
each line is an assumption until someone who knows the tradition has checked it.

### The 22 shrutis

Sa and Pa have one position, every other swara two. Ratios to Sa:

| Swara | Lower | Higher |
|---|---|---|
| Ri1 | 256/243 (90 cents) | 16/15 (112) |
| Ri2 | 10/9 (182) | 9/8 (204) |
| Ga2 | 32/27 (294) | 6/5 (316) |
| Ga3 | 5/4 (386) | 81/64 (408) |
| Ma1 | 4/3 (498) | 27/20 (520) |
| Ma2 | 45/32 (590) | 729/512 (612) |
| Da1 | 128/81 (792) | 8/5 (814) |
| Da2 | 5/3 (884) | 27/16 (906) |
| Ni2 | 16/9 (996) | 9/5 (1018) |
| Ni3 | 15/8 (1088) | 243/128 (1110) |

Scholars disagree about the table and about whether performers use it. Choosing the shrutis by counting pure intervals
is this program's own rule, not a traditional one.

### Maqam

| Scale | Assumed intervals from the tonic, in cents (going up) | Coming down |
|---|---|---|
| Rast | 0, 200, 350, 500, 700, 900, 1050 | the seventh becomes 1000 |
| Bayati | 0, 150, 300, 500, 700, 800, 1000 | the same |
| Hijaz | 0, 100, 400, 500, 700, 850, 1000 | the sixth becomes 800 |

- Quarter tones are written as exactly 50 cents. Real players place them differently by region, maqam and phrase: the
  third of Rast is often said to be higher in Turkey and Syria than in Egypt.
- The second and third of Hijaz are often played closer together than here.
- Resting notes: tonic and fifth for Rast, tonic and fourth for Bayati and Hijaz.
- The melody player opens low, climbs through the middle to the octave and comes home. That is a simplified sayr
  (path); each maqam has its own.
- The refrain is one tune that returns unchanged: a phrase left open on the middle resting note, then the same phrase
  closed on the tonic.
- The second and third instruments play the tune itself, each its own way (heterophony), rather than a counter-melody
  or chords. The same player gives the flute of the soft gamelan style its line.

Strokes, counting from 1 (D = dum, T = tak, a dot is a rest):

| Iqa' | Counts | Strokes |
|---|---|---|
| Maqsum | 4 | D T · T D · T · (eighths) |
| Baladi | 4 | D D · T D · T · (eighths) |
| Sa'idi | 4 | D T · D D · T · (eighths) |
| Sama'i | 10 | D · · T · D D T · · (counts) |

- A sama'i has four parts, each followed by the same refrain. The change of metre usual in the fourth part is not
  modelled.
- The shehnai stands in for the mizmar.

### Gamelan

| Tuning | Assumed cents from the first note |
|---|---|
| Slendro | 0, 240, 480, 720, 960 |
| Pelog | 0, 120, 258, 539, 675, 785, 943 |

- Every gamelan is tuned on its own, and octaves are often stretched. Here they are pure.
- The five-note pelog uses notes 1, 2, 3, 5 and 6.
- **Lancaran:** 16 counts; the gong closes the cycle, kenong on 4, 8, 12 and 16, kempul on 6, 10 and 14.
- **Ketawang:** 16 counts; the gong closes the cycle, kenong on 8 and 16, kempul on 12.
- Gamelan musicians count toward the gong, so the gong is count 16. The app puts it on the first beat of the bar, the
  same moment written the other way round.
- The skeleton melody, the bonang's paired notes and the drum strokes follow simple rules of this program.
- The partials of the saron, gender, bonang and gong are estimates, tuned by ear against the general description of
  such instruments, not measured from any gamelan.
- The bansuri stands in for the suling.

### Not done

- Changing maqam or pathet inside a song: a project has one scale.
- Irama, the tempo levels at which the inner gamelan parts double their speed.
- Latin, flamenco, West African, Celtic and Chinese packs from the "Later" list in FEATURES.md F7.3.
