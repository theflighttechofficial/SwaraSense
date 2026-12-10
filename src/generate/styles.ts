// Style presets: each one sets tempo, tala, instruments, percussion, harmony and melodic character.
import type { Kit } from './rhythm';

export type StyleId = 'classical' | 'film80s' | 'synth90s' | 'kuthu' | 'romantic' | 'devotional' | 'lofi' | 'meditation' | 'modernPop' | 'edm' | 'trap' | 'indie' | 'cinematic' | 'rnb'
  | 'tKuthu' | 'tGaana' | 'tMelody' | 'tMass' | 'tRap' | 'tIndie' | 'tSoup' | 'tFolk' | 'tRetro'
  | 'teMass' | 'teFolk' | 'teMelody'
  | 'c26Anthem' | 'c26Melody' | 'c26Bounce' | 'c26Bgm' | 'c26Sad' | 'c26RapHook';
export type StyleGroup = 'cinema26' | 'tamil' | 'telugu' | 'modern' | 'retro' | 'traditional';

export const STYLE_GROUPS: { id: StyleGroup; name: string; blurb: string }[] = [
  { id: 'cinema26', name: 'Cinema 2026', blurb: 'Current South Indian film sounds: chant anthems, minimal melodies, bounce dance numbers, hero BGM, sad songs and rap with a sung hook' },
  { id: 'tamil', name: 'Tamil 2020s', blurb: 'Kuthu anthems, gaana, soft melodies, mass BGM, Tamil rap and indie' },
  { id: 'telugu', name: 'Telugu', blurb: 'Mass beats, janapadam folk with dappu, and soft Telugu film melodies' },
  { id: 'modern', name: 'Modern (2010s – today)', blurb: 'Current film pop, EDM, trap, indie and cinematic sounds' },
  { id: 'retro', name: 'Retro film', blurb: 'The 80s and 90s film-song sound, folk dance and 6/8 romance' },
  { id: 'traditional', name: 'Traditional & calm', blurb: 'Carnatic concert, devotional and meditation' },
];
export type Harmony = 'none' | 'drone' | 'chords';
export type BassStyle = 'none' | 'root' | 'walking' | 'syncopated' | 'pulse' | 'kuthu';
export type CounterStyle = 'none' | 'shadow' | 'fills' | 'response';
export type Structure = 'short' | 'full' | 'loop' | 'classical' | 'ambient';
export type GamakaStyle = 'carnatic' | 'film' | 'western';
export type Register = 'low' | 'mid' | 'high';

export interface Style {
  id: StyleId;
  name: string;
  blurb: string;
  group: StyleGroup;
  /** One plain-language line: what it sounds like / where you would hear it. */
  feel: string;
  bpm: [number, number, number];
  tala: string;
  kit: Kit;
  density: number;
  gamaka: number;
  gamakaStyle: GamakaStyle;
  harmony: Harmony;
  bass: BassStyle;
  arp: boolean;
  counter: CounterStyle;
  instruments: { lead: string; counter: string; pad: string; bass: string; arp: string };
  drone: boolean;
  structure: Structure;
  reverb: number;
  swing: number;
  register: Register;
  bells?: boolean;
}

export const STYLES: Record<StyleId, Style> = {
  classical: {
    id: 'classical', group: 'traditional', feel: 'Sounds like a Carnatic concert: slow free opening, then the song with violin and mridangam.', name: 'Carnatic kriti', blurb: 'Alapana, kriti, kalpanaswaram and a tihai. Veena, violin, mridangam, tanpura.',
    bpm: [64, 100, 84], tala: 'adi', kit: 'mridangam', density: 0.55, gamaka: 0.9, gamakaStyle: 'carnatic',
    harmony: 'none', bass: 'none', arp: false, counter: 'shadow',
    instruments: { lead: 'veena', counter: 'violin', pad: 'strings', bass: 'bass', arp: 'guitar' },
    drone: true, structure: 'classical', reverb: 0.25, swing: 0, register: 'mid',
  },
  film80s: {
    id: 'film80s', group: 'retro', feel: 'Sounds like a classic 80s film melody: flute, strings and tabla.', name: '80s orchestral melody', blurb: 'Flute lead, string answers, guitar, walking bass and tabla.',
    bpm: [76, 112, 92], tala: 'keherwa', kit: 'tabla', density: 0.5, gamaka: 0.55, gamakaStyle: 'film',
    harmony: 'chords', bass: 'walking', arp: true, counter: 'fills',
    instruments: { lead: 'flute', counter: 'strings', pad: 'strings', bass: 'bass', arp: 'guitar' },
    drone: false, structure: 'full', reverb: 0.35, swing: 0, register: 'mid',
  },
  synth90s: {
    id: 'synth90s', group: 'retro', feel: 'Sounds like 90s synth film songs: keyboards, santoor and electronic beats.', name: '90s synth fusion', blurb: 'Synth lead, santoor replies, pads, synth bass and tabla over electronic drums.',
    bpm: [86, 116, 98], tala: 'keherwa', kit: 'electro', density: 0.55, gamaka: 0.45, gamakaStyle: 'film',
    harmony: 'chords', bass: 'syncopated', arp: true, counter: 'response',
    instruments: { lead: 'synthLead', counter: 'santoor', pad: 'synthPad', bass: 'synthBass', arp: 'pluck' },
    drone: true, structure: 'full', reverb: 0.4, swing: 0, register: 'mid',
  },
  kuthu: {
    id: 'kuthu', group: 'retro', feel: 'Loud folk dance beat for celebration songs; makes people dance.', name: 'Folk kuthu', blurb: 'Nadaswaram hook, parai and thavil groove, punchy bass. Fast and loud.',
    bpm: [118, 152, 134], tala: 'keherwa', kit: 'kuthu', density: 0.7, gamaka: 0.4, gamakaStyle: 'film',
    harmony: 'drone', bass: 'kuthu', arp: false, counter: 'response',
    instruments: { lead: 'nadaswaram', counter: 'synthLead', pad: 'synthPad', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'short', reverb: 0.15, swing: 0, register: 'high',
  },
  romantic: {
    id: 'romantic', group: 'retro', feel: 'Gentle swaying love song in 6/8 with piano and strings.', name: 'Romantic 6/8', blurb: 'Soft keys or flute, violin, strings, guitar and a gentle dadra sway.',
    bpm: [144, 200, 168], tala: 'dadra', kit: 'soft', density: 0.35, gamaka: 0.5, gamakaStyle: 'film',
    harmony: 'chords', bass: 'root', arp: true, counter: 'fills',
    instruments: { lead: 'epiano', counter: 'violin', pad: 'strings', bass: 'bass', arp: 'guitar' },
    drone: false, structure: 'full', reverb: 0.4, swing: 0, register: 'mid',
  },
  devotional: {
    id: 'devotional', group: 'traditional', feel: 'Temple bhajan feel: harmonium, choir, bells and soft tabla.', name: 'Devotional bhajan', blurb: 'Harmonium, flute, choir pad, tabla with manjira, temple bells.',
    bpm: [72, 108, 88], tala: 'keherwa', kit: 'bhajan', density: 0.45, gamaka: 0.6, gamakaStyle: 'carnatic',
    harmony: 'chords', bass: 'root', arp: false, counter: 'fills',
    instruments: { lead: 'harmonium', counter: 'flute', pad: 'choir', bass: 'bass', arp: 'santoor' },
    drone: true, structure: 'short', reverb: 0.45, swing: 0, register: 'mid', bells: true,
  },
  lofi: {
    id: 'lofi', group: 'modern', feel: 'Relaxed study-music beat with a raga melody on sitar.', name: 'Lo-fi raga', blurb: 'Dusty keys, sitar, warm pad, swung lo-fi drums and crackle.',
    bpm: [66, 90, 78], tala: 'keherwa', kit: 'lofi', density: 0.4, gamaka: 0.4, gamakaStyle: 'film',
    harmony: 'chords', bass: 'syncopated', arp: false, counter: 'none',
    instruments: { lead: 'sitar', counter: 'epiano', pad: 'warmPad', bass: 'bass', arp: 'epiano' },
    drone: false, structure: 'loop', reverb: 0.35, swing: 0.5, register: 'mid',
  },
  meditation: {
    id: 'meditation', group: 'traditional', feel: 'Slow, calm flute over a drone. No drums. Good for relaxing.', name: 'Meditation', blurb: 'Slow bansuri alapana over tanpura and a choir pad. No drums.',
    bpm: [50, 72, 60], tala: 'adi', kit: 'none', density: 0.2, gamaka: 0.85, gamakaStyle: 'carnatic',
    harmony: 'drone', bass: 'none', arp: false, counter: 'none',
    instruments: { lead: 'flute', counter: 'violin', pad: 'choir', bass: 'bass', arp: 'harp' },
    drone: true, structure: 'ambient', reverb: 0.7, swing: 0, register: 'mid',
  },
  modernPop: {
    id: 'modernPop', group: 'modern', feel: 'Sounds like a current film hit: punchy beat, synth hook, big chorus.', name: 'Modern film pop',
    blurb: 'Synth hook and flute answers over a tight pop beat with 808 kick, claps and pulsing bass.',
    bpm: [90, 116, 102], tala: 'keherwa', kit: 'pop', density: 0.55, gamaka: 0.35, gamakaStyle: 'film',
    harmony: 'chords', bass: 'pulse', arp: true, counter: 'response',
    instruments: { lead: 'synthLead', counter: 'flute', pad: 'warmPad', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'full', reverb: 0.3, swing: 0, register: 'mid',
  },
  edm: {
    id: 'edm', group: 'modern', feel: 'Festival dance music: four-on-the-floor kick and a raga melody as the drop.', name: 'EDM dance',
    blurb: 'Kick on every beat, off-beat hats, synth pluck arps and a nadaswaram-style lead.',
    bpm: [118, 132, 126], tala: 'keherwa', kit: 'house', density: 0.6, gamaka: 0.3, gamakaStyle: 'film',
    harmony: 'chords', bass: 'pulse', arp: true, counter: 'response',
    instruments: { lead: 'synthLead', counter: 'nadaswaram', pad: 'synthPad', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'full', reverb: 0.3, swing: 0, register: 'high',
  },
  trap: {
    id: 'trap', group: 'modern', feel: 'Hip-hop / trap beat with rolling hi-hats and deep 808 bass under a flute melody.', name: 'Trap / hip-hop',
    blurb: 'Half-time snare, rolling hi-hats and a booming 808 tuned to Sa. Flute and sitar on top.',
    bpm: [130, 160, 140], tala: 'keherwa', kit: 'trap', density: 0.45, gamaka: 0.5, gamakaStyle: 'film',
    harmony: 'chords', bass: 'none', arp: false, counter: 'fills',
    instruments: { lead: 'flute', counter: 'sitar', pad: 'warmPad', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'full', reverb: 0.3, swing: 0, register: 'mid',
  },
  indie: {
    id: 'indie', group: 'modern', feel: 'Warm acoustic indie song: guitar strums, soft beat, vocal-style melody.', name: 'Indie acoustic',
    blurb: 'Nylon guitar patterns, vocal "aa" lead, flute replies, shaker and rim.',
    bpm: [84, 110, 96], tala: 'keherwa', kit: 'soft', density: 0.45, gamaka: 0.4, gamakaStyle: 'film',
    harmony: 'chords', bass: 'root', arp: true, counter: 'fills',
    instruments: { lead: 'voice', counter: 'flute', pad: 'strings', bass: 'bass', arp: 'guitar' },
    drone: false, structure: 'full', reverb: 0.35, swing: 0, register: 'mid',
  },
  cinematic: {
    id: 'cinematic', group: 'modern', feel: 'Big movie-trailer sound: huge drums, strings and choir. Heroic and dramatic.', name: 'Cinematic epic',
    blurb: 'Violin lead, choir, string pad, harp and thundering taiko-style drums.',
    bpm: [72, 100, 86], tala: 'keherwa', kit: 'epic', density: 0.5, gamaka: 0.5, gamakaStyle: 'film',
    harmony: 'chords', bass: 'pulse', arp: true, counter: 'shadow',
    instruments: { lead: 'violin', counter: 'choir', pad: 'strings', bass: 'bass', arp: 'harp' },
    drone: false, structure: 'full', reverb: 0.55, swing: 0, register: 'mid',
  },
  rnb: {
    id: 'rnb', group: 'modern', feel: 'Smooth, late-night R&B groove with electric piano and a laid-back swing.', name: 'Chill R&B',
    blurb: 'Electric piano, warm pad, finger bass, snaps and a lazy swung beat.',
    bpm: [68, 92, 80], tala: 'keherwa', kit: 'pop', density: 0.4, gamaka: 0.45, gamakaStyle: 'film',
    harmony: 'chords', bass: 'syncopated', arp: false, counter: 'fills',
    instruments: { lead: 'epiano', counter: 'voice', pad: 'warmPad', bass: 'bass', arp: 'epiano' },
    drone: false, structure: 'full', reverb: 0.35, swing: 0.35, register: 'mid',
  },
  // ---------------------------------------------------------------- Tamil 2020s
  tKuthu: {
    id: 'tKuthu', group: 'tamil', feel: 'Today\'s dance-floor kuthu: parai and nadaswaram on top of an EDM kick and 808, with big drops.', name: 'Kuthu anthem 2.0',
    blurb: 'Nadaswaram hook, synth answers, parai 3+3+2 over four-on-the-floor kick and Sa-tuned 808.',
    bpm: [124, 140, 132], tala: 'keherwa', kit: 'kuthuEdm', density: 0.65, gamaka: 0.35, gamakaStyle: 'film',
    harmony: 'chords', bass: 'kuthu', arp: true, counter: 'response',
    instruments: { lead: 'nadaswaram', counter: 'synthLead', pad: 'synthPad', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'full', reverb: 0.18, swing: 0, register: 'high',
  },
  tGaana: {
    id: 'tGaana', group: 'tamil', feel: 'Chennai street gaana: bouncing dholak, claps and tambourine with a keyboard tune. Fun and cheeky.', name: 'Gaana street',
    blurb: 'Keyboard and harmonium tune, dholak bounce, claps, tambourine and punchy synth bass.',
    bpm: [104, 124, 114], tala: 'keherwa', kit: 'gaana', density: 0.6, gamaka: 0.35, gamakaStyle: 'film',
    harmony: 'chords', bass: 'syncopated', arp: false, counter: 'response',
    instruments: { lead: 'harmonium', counter: 'synthLead', pad: 'synthPad', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'full', reverb: 0.2, swing: 0.15, register: 'mid',
  },
  tMelody: {
    id: 'tMelody', group: 'tamil', feel: 'Soft modern love melody: airy vocal line, guitar, gentle snaps and a soft 808. Made for late-night playlists.', name: 'Soft melody (2020s love)',
    blurb: 'Vocal "aa" lead, flute and whistle replies, warm pad, guitar, snaps and a soft 808.',
    bpm: [72, 92, 84], tala: 'keherwa', kit: 'melody2k', density: 0.42, gamaka: 0.5, gamakaStyle: 'film',
    harmony: 'chords', bass: 'root', arp: true, counter: 'fills',
    instruments: { lead: 'voice', counter: 'flute', pad: 'warmPad', bass: 'synthBass', arp: 'guitar' },
    drone: false, structure: 'full', reverb: 0.4, swing: 0, register: 'mid',
  },
  tMass: {
    id: 'tMass', group: 'tamil', feel: 'Hero-entry mass BGM: brass stabs, giant taiko, 808 and choir. Goosebumps on the drop.', name: 'Mass hero BGM',
    blurb: 'Brass lead, string and choir power, taiko gallop, cracking snare and booming 808.',
    bpm: [136, 156, 146], tala: 'keherwa', kit: 'mass', density: 0.55, gamaka: 0.3, gamakaStyle: 'film',
    harmony: 'chords', bass: 'pulse', arp: true, counter: 'shadow',
    instruments: { lead: 'brass', counter: 'strings', pad: 'choir', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'full', reverb: 0.35, swing: 0, register: 'mid',
  },
  tRap: {
    id: 'tRap', group: 'tamil', feel: 'Tamil rap / hip-hop: head-nodding boom-bap beat with a looping veena or keys sample. Space to rap over.', name: 'Tamil rap / hip-hop',
    blurb: 'Veena loop, electric piano, warm pad, finger bass and a swung boom-bap beat with vinyl dust.',
    bpm: [84, 98, 90], tala: 'keherwa', kit: 'boombap', density: 0.4, gamaka: 0.45, gamakaStyle: 'film',
    harmony: 'chords', bass: 'syncopated', arp: false, counter: 'fills',
    instruments: { lead: 'veena', counter: 'epiano', pad: 'warmPad', bass: 'bass', arp: 'epiano' },
    drone: false, structure: 'full', reverb: 0.25, swing: 0.3, register: 'mid',
  },
  tIndie: {
    id: 'tIndie', group: 'tamil', feel: 'Tamil indie / lo-fi: guitar, whistle and a dusty, relaxed beat. Feels like a bedroom recording.', name: 'Tamil indie / lo-fi',
    blurb: 'Nylon guitar lead, whistle replies, electric piano, warm pad and swung lo-fi drums.',
    bpm: [76, 96, 86], tala: 'keherwa', kit: 'lofi', density: 0.42, gamaka: 0.4, gamakaStyle: 'film',
    harmony: 'chords', bass: 'syncopated', arp: true, counter: 'fills',
    instruments: { lead: 'guitar', counter: 'whistle', pad: 'warmPad', bass: 'bass', arp: 'epiano' },
    drone: false, structure: 'full', reverb: 0.3, swing: 0.35, register: 'mid',
  },
  tSoup: {
    id: 'tSoup', group: 'tamil', feel: 'Love-failure ("soup") song: slow, aching violin and flute over soft keys. Sad but singable.', name: 'Love-failure (soup) song',
    blurb: 'Violin lead, flute replies, strings, electric piano and a soft, slow beat.',
    bpm: [66, 84, 74], tala: 'keherwa', kit: 'melody2k', density: 0.38, gamaka: 0.6, gamakaStyle: 'film',
    harmony: 'chords', bass: 'root', arp: true, counter: 'fills',
    instruments: { lead: 'violin', counter: 'flute', pad: 'strings', bass: 'bass', arp: 'epiano' },
    drone: false, structure: 'full', reverb: 0.45, swing: 0, register: 'mid',
  },
  tFolk: {
    id: 'tFolk', group: 'tamil', feel: 'Village folk meets modern production: bansuri and nadaswaram over parai and thavil with a fat synth bass.', name: 'Folk fusion',
    blurb: 'Flute lead, nadaswaram answers, santoor, parai and thavil groove, synth bass.',
    bpm: [96, 120, 108], tala: 'keherwa', kit: 'kuthu', density: 0.55, gamaka: 0.45, gamakaStyle: 'film',
    harmony: 'chords', bass: 'kuthu', arp: true, counter: 'response',
    instruments: { lead: 'flute', counter: 'nadaswaram', pad: 'synthPad', bass: 'synthBass', arp: 'santoor' },
    drone: false, structure: 'full', reverb: 0.25, swing: 0, register: 'mid',
  },
  tRetro: {
    id: 'tRetro', group: 'tamil', feel: 'Retro remix: an old-school film melody (flute and strings) rebuilt on a modern house beat.', name: 'Retro remix',
    blurb: 'Flute and string melody, synth pad, pluck arps and a four-on-the-floor house groove.',
    bpm: [116, 126, 122], tala: 'keherwa', kit: 'house', density: 0.5, gamaka: 0.5, gamakaStyle: 'film',
    harmony: 'chords', bass: 'pulse', arp: true, counter: 'fills',
    instruments: { lead: 'flute', counter: 'strings', pad: 'synthPad', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'full', reverb: 0.3, swing: 0, register: 'mid',
  },
  // ---- Telugu
  teMass: {
    id: 'teMass', group: 'telugu', feel: 'Telugu mass number: a brass-and-synth hook over heavy dappu-style drums and a pumping bass, built for a hero entry.', name: 'Telugu mass beat',
    blurb: 'Synth lead hook, brass stabs answering, string pad, hard-hitting mass kit and driving bass.',
    bpm: [128, 150, 140], tala: 'keherwa', kit: 'mass', density: 0.62, gamaka: 0.3, gamakaStyle: 'film',
    harmony: 'chords', bass: 'kuthu', arp: true, counter: 'response',
    instruments: { lead: 'synthLead', counter: 'brass', pad: 'strings', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'full', reverb: 0.2, swing: 0, register: 'high',
  },
  teFolk: {
    id: 'teFolk', group: 'telugu', feel: 'Janapadam (Telugu folk): flute and sannai (shehnai-like nadaswaram) over a dappu frame-drum groove.', name: 'Janapadam folk',
    blurb: 'Flute lead, nadaswaram answers, dappu-style frame drum groove, light synth bass, harmonium pad.',
    bpm: [100, 128, 116], tala: 'keherwa', kit: 'kuthu', density: 0.58, gamaka: 0.45, gamakaStyle: 'film',
    harmony: 'drone', bass: 'root', arp: false, counter: 'response',
    instruments: { lead: 'flute', counter: 'nadaswaram', pad: 'harmonium', bass: 'synthBass', arp: 'santoor' },
    drone: false, structure: 'full', reverb: 0.22, swing: 0.1, register: 'mid',
  },
  teMelody: {
    id: 'teMelody', group: 'telugu', feel: 'Soft Telugu film melody: violin and flute lines over gentle guitar arpeggios and a light groove.', name: 'Telugu melody',
    blurb: 'Violin lead, flute fills, warm pad, nylon guitar arpeggios and a soft modern groove.',
    bpm: [76, 96, 86], tala: 'keherwa', kit: 'melody2k', density: 0.45, gamaka: 0.55, gamakaStyle: 'film',
    harmony: 'chords', bass: 'syncopated', arp: true, counter: 'fills',
    instruments: { lead: 'violin', counter: 'flute', pad: 'warmPad', bass: 'bass', arp: 'guitar' },
    drone: false, structure: 'full', reverb: 0.32, swing: 0, register: 'mid',
  },

  // ---- Cinema 2026: general current film-music traits (see src/generate/cinema2026.ts for the brief) ----
  c26Anthem: {
    id: 'c26Anthem', group: 'cinema26', feel: 'Stadium-size hero anthem: a short chant hook the crowd shouts back, brass and nadaswaram over taiko, 808 and choir.', name: 'Chant anthem',
    blurb: 'Brass lead, nadaswaram answers, choir pad, 808 and big mass drums. Simple, shoutable hook.',
    bpm: [138, 156, 148], tala: 'keherwa', kit: 'mass', density: 0.55, gamaka: 0.3, gamakaStyle: 'film',
    harmony: 'chords', bass: 'pulse', arp: true, counter: 'response',
    instruments: { lead: 'brass', counter: 'nadaswaram', pad: 'choir', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'full', reverb: 0.3, swing: 0, register: 'high',
  },
  c26Melody: {
    id: 'c26Melody', group: 'cinema26', feel: 'Minimal modern love melody: a close, soft vocal line with lots of space, warm keys and a deep soft 808.', name: 'Minimal melody',
    blurb: 'Vocal-style lead, electric piano, warm pad, soft snaps and sub bass. Few notes, lots of air.',
    bpm: [76, 92, 84], tala: 'keherwa', kit: 'melody2k', density: 0.32, gamaka: 0.45, gamakaStyle: 'film',
    harmony: 'chords', bass: 'root', arp: true, counter: 'fills',
    instruments: { lead: 'voice', counter: 'epiano', pad: 'warmPad', bass: 'synthBass', arp: 'epiano' },
    drone: false, structure: 'full', reverb: 0.38, swing: 0, register: 'mid',
  },
  c26Bounce: {
    id: 'c26Bounce', group: 'cinema26', feel: 'Mid-tempo dance number with a swung 3-3-2 bounce: parai and thavil over a four-on-the-floor kick and a rolling bass.', name: 'Bounce dance number',
    blurb: 'Nadaswaram or whistle hook, plucks, syncopated bass, kuthu × EDM drums at a laid-back bounce tempo.',
    bpm: [108, 122, 116], tala: 'keherwa', kit: 'kuthuEdm', density: 0.55, gamaka: 0.3, gamakaStyle: 'film',
    harmony: 'chords', bass: 'syncopated', arp: true, counter: 'fills',
    instruments: { lead: 'whistle', counter: 'nadaswaram', pad: 'synthPad', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'full', reverb: 0.2, swing: 0.2, register: 'mid',
  },
  c26Bgm: {
    id: 'c26Bgm', group: 'cinema26', feel: 'Hero entry BGM: a slow, huge string-and-brass theme with choir, cinematic drums and a deep pulse underneath.', name: 'Hero BGM theme',
    blurb: 'String lead, brass answers, choir, cinematic drums. A short theme you can loop under a scene.',
    bpm: [84, 100, 92], tala: 'keherwa', kit: 'epic', density: 0.45, gamaka: 0.35, gamakaStyle: 'film',
    harmony: 'chords', bass: 'pulse', arp: false, counter: 'response',
    instruments: { lead: 'strings', counter: 'brass', pad: 'choir', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'short', reverb: 0.5, swing: 0, register: 'mid',
  },
  c26Sad: {
    id: 'c26Sad', group: 'cinema26', feel: 'Sad song: an aching vocal-style line, violin answers and soft guitar, slow and bare until the last chorus.', name: 'Sad song',
    blurb: 'Vocal-style lead, violin, warm pad, acoustic bass and guitar with a soft shaker.',
    bpm: [64, 80, 72], tala: 'keherwa', kit: 'soft', density: 0.32, gamaka: 0.6, gamakaStyle: 'film',
    harmony: 'chords', bass: 'root', arp: true, counter: 'shadow',
    instruments: { lead: 'voice', counter: 'violin', pad: 'warmPad', bass: 'bass', arp: 'guitar' },
    drone: false, structure: 'full', reverb: 0.42, swing: 0, register: 'mid',
  },
  c26RapHook: {
    id: 'c26RapHook', group: 'cinema26', feel: 'Rap verses with a sung hook: trap hats and 808 under a sitar loop, with a melodic chorus between the verses.', name: 'Rap + sung hook',
    blurb: 'Vocal-style hook, sitar loop, synth pad, 808 bass and trap drums. Leaves room to rap.',
    bpm: [140, 160, 150], tala: 'keherwa', kit: 'trap', density: 0.45, gamaka: 0.4, gamakaStyle: 'film',
    harmony: 'chords', bass: 'syncopated', arp: true, counter: 'fills',
    instruments: { lead: 'voice', counter: 'sitar', pad: 'synthPad', bass: 'synthBass', arp: 'pluck' },
    drone: false, structure: 'full', reverb: 0.25, swing: 0, register: 'mid',
  },
};

export const STYLE_LIST = Object.values(STYLES);
export const stylesIn = (g: StyleGroup) => STYLE_LIST.filter((s) => s.group === g);
