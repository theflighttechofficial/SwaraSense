// Style packs (FEATURES.md F7.3 and the F15.2 template): a pack groups style profiles with the scales, rhythm cycles,
// tempo range and sounds they rely on, and lists what is still an assumption. Data only, worker-safe. A pack needs
// no new code beyond its profiles, any new presets and the tests in tests/packs.test.ts.

export interface StylePack {
  id: string;
  name: string;
  /** the profiles' `group` */
  group: string;
  blurb: string;
  /** scales the pack uses, as raga ids (Hindustani thaats map to melakartas: src/theory/thaats.ts) */
  ragas: string[];
  /** rhythm cycles (ids in TALAS) */
  talas: string[];
  /** the tempo range every profile of the pack stays inside */
  tempo: [number, number];
  /** Studio presets and kits the pack needs (new ones are built on the existing engines) */
  sounds: string[];
  /** what is taken from RESEARCH.md, and what is an assumption still to check */
  notes: string[];
}

export const PACKS: readonly StylePack[] = [
  {
    id: 'kannada', name: 'Kannada film', group: 'Kannada film',
    blurb: 'Sandalwood melodies, mass numbers and janapada folk songs on the South Indian film players.',
    ragas: ['mohanam', 'kalyani', 'shankarabharanam', 'kharaharapriya', 'hindolam', 'madhyamavati'],
    talas: ['adi', 'keherwa', 'dadra'], tempo: [80, 156],
    sounds: ['ind.bansuri', 'ind.nadaswaram', 'ind.shehnai', 'ind.harmonium', 'kit.tamilfolk', 'kit.hindustani'],
    notes: ['Assumption to check: Kannada film songs share the South Indian film form and grooves; RESEARCH.md has no Kannada source.', 'No dollu (Karnataka folk drum) preset: the Tamil folk kit stands in.'],
  },
  {
    id: 'hindi', name: 'Hindi film', group: 'Hindi film',
    blurb: 'Mukhda-antara songs with dholak, dhol and a harmonium option, from romantic numbers to dance floors.',
    ragas: ['kalyani', 'kharaharapriya', 'natabhairavi', 'shankarabharanam', 'bageshri', 'desh'],
    talas: ['keherwa', 'dadra'], tempo: [66, 118],
    sounds: ['kit.bollywood', 'ind.harmonium', 'ind.sarangi', 'ind.santoor', 'ind.shehnai'],
    notes: ['Mukhda-antara form, dholak/dhol and harmonium are from FEATURES.md F7.3.', 'Assumption to check: the tempo ranges of the three profiles.'],
  },
  {
    id: 'amapiano', name: 'Amapiano', group: 'World: Amapiano',
    blurb: 'South African house: log-drum bass, jazzy chords, offbeat shakers and hats at 110-115 BPM.',
    ragas: ['kharaharapriya', 'natabhairavi', 'shankarabharanam'],
    talas: ['keherwa'], tempo: [110, 115],
    sounds: ['bass.logdrum', 'kit.house', 'ep.mellow', 'piano.studio', 'organ.mellow'],
    notes: ['From RESEARCH.md §5: 110-115 BPM, the log drum layered with a sub, jazzy chords, an offbeat timekeeper.', 'Assumption to check: minor and dorian scales (Natabhairavi, Kharaharapriya) suit the style.'],
  },
  {
    id: 'kpop', name: 'K-pop structure', group: 'World: K-pop',
    blurb: 'Verse, pre-chorus, chorus, a dance break and a bridge, as dance-pop, ballad and hip-hop crossover.',
    ragas: ['shankarabharanam', 'natabhairavi', 'kharaharapriya', 'harikambhoji'],
    talas: ['keherwa'], tempo: [66, 128],
    sounds: ['lead.vocal', 'lead.supersaw', 'pluck.stab', 'kit.dance', 'kit.trap', 'piano.ballad'],
    notes: ['Assumption to check: the structure itself (RESEARCH.md marks it unverified).', 'Not done: the key lift before the last chorus (a section cannot change key yet).'],
  },
  {
    id: 'hindustani', name: 'Hindustani basics', group: 'World: Hindustani',
    blurb: 'Thaats on the raga model, teentaal, rupak and keherwa, and alap, jor and jhala as tempo stages.',
    ragas: ['kalyani', 'shankarabharanam', 'harikambhoji', 'kharaharapriya', 'natabhairavi', 'todi', 'mayamalavagowla', 'gamanashrama', 'pantuvarali', 'shubhapantuvarali'],
    talas: ['teentaal', 'rupak', 'keherwa'], tempo: [60, 100],
    sounds: ['ind.sitar', 'ind.sarangi', 'ind.bansuri', 'ind.santoor', 'ind.harmonium', 'kit.hindustani'],
    notes: ['Assumption to check: the thaat-to-melakarta mapping, the teentaal and rupak shapes; RESEARCH.md has no Hindustani source.', 'Meend (Hindustani glides) use the Carnatic gamaka style for now.'],
  },
  // Phase 15: scales with their own cents (src/theory/scales.ts)
  {
    id: 'maqam', name: 'Arabic maqam', group: 'World: Arabic maqam',
    blurb: "Rast, Bayati and Hijaz with their quarter tones, the maqsum, baladi, sa'idi and sama'i rhythms, and oud, ney, qanun and darbuka.",
    ragas: ['maqam-bayati', 'maqam-hijaz', 'maqam-rast'],
    talas: ['maqsum', 'baladi', 'saidi', 'samai'], tempo: [84, 140],
    sounds: ['world.oud', 'world.ney', 'world.qanun', 'kit.arabic'],
    notes: ["Assumption to check: the maqam intervals and the iqa' strokes (docs/WORLD_PACKS.md); RESEARCH.md has no source for them.", 'Not done: moving to a related maqam in the middle of a piece (a section cannot change scale yet).'],
  },
  {
    id: 'gamelan', name: 'Javanese gamelan', group: 'World: Gamelan',
    blurb: 'Slendro and pelog in cents, the lancaran and ketawang gong cycles, and saron, gender, bonang, gong and kendang.',
    ragas: ['gamelan-slendro', 'gamelan-pelog-lima', 'gamelan-pelog'],
    talas: ['lancaran', 'ketawang', 'keherwa'], tempo: [50, 132],
    sounds: ['world.saron', 'world.gender', 'world.bonang', 'world.gong', 'kit.gamelan'],
    notes: ['Assumption to check: the tunings in cents and the gong cycles (docs/WORLD_PACKS.md); every gamelan has a tuning of its own.', 'Not done: irama (the tempo levels at which the inner parts double).'],
  },
];

export const PACK_BY_ID: Record<string, StylePack> = Object.fromEntries(PACKS.map((p) => [p.id, p]));
