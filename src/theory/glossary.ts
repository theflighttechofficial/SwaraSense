// Plain-language meanings of the music words used in the app.

export interface GlossaryEntry { term: string; key: string; plain: string; more?: string }

export const GLOSSARY: GlossaryEntry[] = [
  { key: 'raga', term: 'Raga', plain: 'A set of notes plus rules for moving between them. Each raga has its own mood — like a flavour for a tune.', more: 'Mohanam sounds cheerful; Shivaranjani sounds sad. Most South Indian film songs are built on a raga.' },
  { key: 'swara', term: 'Swara', plain: 'A note. The seven swaras are Sa Ri Ga Ma Pa Da Ni — like Do Re Mi Fa Sol La Ti.' },
  { key: 'sa', term: 'Sa (tonic)', plain: 'The home note that every other note is measured from. Choosing Sa is like choosing the key of a song.', more: 'Men usually sing with a lower Sa, women with a higher one. Change it so the music fits your voice.' },
  { key: 'kattai', term: 'Kattai', plain: 'The traditional way to name Sa by harmonium key number: 1 kattai = C, 5 kattai = G, and so on.' },
  { key: 'arohanam', term: 'Arohanam', plain: 'The notes of a raga going up, from low Sa to high Sa.' },
  { key: 'avarohanam', term: 'Avarohanam', plain: 'The notes of a raga coming down, from high Sa back to Sa.' },
  { key: 'gamaka', term: 'Gamaka', plain: 'The slides, shakes and bends around a note. They are what make Indian melodies sound Indian.' },
  { key: 'tala', term: 'Tala', plain: 'The rhythm cycle — how many beats repeat, and how they are grouped. Adi tala has 8 beats (4+2+2).' },
  { key: 'sam', term: 'Sam', plain: 'Beat 1 of the tala cycle, where phrases start and land. Shown with ● in the app.' },
  { key: 'nadai', term: 'Nadai (speed)', plain: 'How many notes fit in each beat: 1st speed = 1, 2nd = 2, tisra = 3, 3rd speed = 4.' },
  { key: 'melakarta', term: 'Melakarta', plain: 'One of 72 "parent" ragas that use all seven notes. Every other raga comes from one of them.' },
  { key: 'janya', term: 'Janya', plain: 'A "child" raga made from a melakarta by skipping notes or moving in a zig-zag.' },
  { key: 'vakra', term: 'Vakra', plain: 'A zig-zag raga: its melody steps back before moving on instead of going straight up or down.' },
  { key: 'pallavi', term: 'Pallavi', plain: 'The main tune of a song, which comes back again and again — like the chorus.' },
  { key: 'anupallavi', term: 'Anupallavi', plain: 'The second part of a song, usually higher, that leads back to the pallavi — like a pre-chorus.' },
  { key: 'charanam', term: 'Charanam', plain: 'A verse. Film songs usually have two charanams, each followed by the pallavi.' },
  { key: 'interlude', term: 'Interlude', plain: 'An instrumental part between the sung sections.' },
  { key: 'alapana', term: 'Alapana', plain: 'A slow, free opening without rhythm, where the raga is explored note by note.' },
  { key: 'kalpanaswaram', term: 'Kalpanaswaram', plain: 'Fast improvised swara passages sung in rhythm, usually near the end of a classical piece.' },
  { key: 'tihai', term: 'Tihai', plain: 'A phrase played three times so that it lands exactly on beat 1 — a dramatic ending.' },
  { key: 'tanpura', term: 'Tanpura (drone)', plain: 'A steady background hum of Sa and Pa that keeps everyone in tune.' },
  { key: 'bpm', term: 'BPM (tempo)', plain: 'Beats per minute: how fast the music goes. 60 is slow, 100 is medium, 130+ is fast.' },
  { key: 'mandra', term: 'Mandra / Madhya / Tara', plain: 'Low, middle and high octave. A dot below a swara means low (N.), a dash or dot above means high (S\').' },
  { key: 'anya', term: 'Anya swara', plain: 'A note from outside the raga, borrowed for colour. Common in film songs.' },
  { key: 'chord-track', term: 'Chord track', plain: 'The row of chords above the tracks. It is the song\'s harmony plan: parts that follow it play notes that fit these chords.', more: 'Each chord shows its Western name (like Am7) and its swaras (like Da-Sa-Ga). Chords marked with a star use a note from outside the raga.' },
  { key: 'pedal', term: 'Pedal note', plain: 'A bass note held while the chords above it change, often Sa. Written after a slash, like G/C.' },
  { key: 'harmony-mode', term: 'Harmony style', plain: 'How chords are chosen. Drone: only Sa and Pa. Modal: simple chords from the raga. Film: richer chords, inversions and pedal notes. Pop: a loop of four chords. Cinematic: slow, open chords.' },
  { key: 'graha', term: 'Graha bhedam', plain: 'Playing the same notes but treating a different note as Sa — this turns one raga into another.' },
  { key: 'midi', term: 'MIDI', plain: 'A file of notes (not sound) that music apps like GarageBand, FL Studio or Ableton can open and play with their own instruments.' },
  { key: 'wav', term: 'WAV', plain: 'A normal audio file you can play anywhere or send to friends.' },
  { key: 'hook', term: 'Hook', plain: 'The short, catchy part of a song that people remember and sing back. In Tamil film songs it is usually the pallavi.' },
  { key: 'drop', term: 'Drop', plain: 'The moment after a build-up and a short silence when the full beat crashes back in. Common in kuthu and EDM tracks.' },
  { key: 'kuthu', term: 'Kuthu', plain: 'Fast Tamil folk dance music driven by the parai and thavil drums, with a bouncy 3+3+2 beat.' },
  { key: 'gaana', term: 'Gaana', plain: 'Chennai street-song style: chatty, funny or heartfelt lyrics over dholak, claps and keyboard.' },
  { key: '808', term: '808 bass', plain: 'A deep, booming electronic bass drum used in hip-hop and modern pop. Here it is tuned to your Sa.' },
];

export const GLOSSARY_BY_KEY: Record<string, GlossaryEntry> = Object.fromEntries(GLOSSARY.map((g) => [g.key, g]));
