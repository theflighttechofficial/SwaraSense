// Raga database: 72 melakartas (generated) + popular janya ragas used in South Indian film music.
import { DEFAULT_LABELS, parseDefToken, swaraText, type Script } from './swaras';
import { SCALE_SPECS } from './scales';
import { SONGS, type FilmSong } from './songs';

export interface Raga {
  id: string;
  name: string;
  aliases: string[];
  mela: number; // parent melakarta number (own number for melakartas)
  isMela: boolean;
  chakra?: string;
  aro: number[]; // ascending path in semitones, ends at 12
  avaro: number[]; // descending path in semitones, starts at 12
  aroTokens: string[];
  avaroTokens: string[];
  labels: Record<number, string>; // pitch class -> swara token used by this raga
  notes: number[]; // union of pitch classes, sorted
  vakra: boolean;
  bhashanga: boolean;
  hindustani?: string;
  mood: string[];
  time?: string;
  common: boolean;
  nyasa: number[]; // resting notes (pitch classes)
  nyasaKnown: boolean; // true when the resting notes are stored for this raga (else nyasa is the Sa-Pa default)
  gamakaNotes: number[]; // notes that usually carry oscillation
  phrases: string[]; // characteristic phrases (SwaraSense notation)
  songs: FilmSong[];
  about?: string;
  klass: string; // e.g. audava-sampoorna
  /** 3.0 (Phase 15): cents from equal temperament per semitone above Sa. Only world scales have them. */
  cents?: Readonly<Record<number, number>>;
  /** 3.0 (Phase 15): the tradition of a world scale ("Arabic maqam", "Gamelan"); absent for ragas */
  system?: string;
}

export const MELA_NAMES = [
  'Kanakangi', 'Ratnangi', 'Ganamurti', 'Vanaspati', 'Manavati', 'Tanarupi',
  'Senavati', 'Hanumatodi', 'Dhenuka', 'Natakapriya', 'Kokilapriya', 'Rupavati',
  'Gayakapriya', 'Vakulabharanam', 'Mayamalavagowla', 'Chakravakam', 'Suryakantam', 'Hatakambari',
  'Jhankaradhvani', 'Natabhairavi', 'Keeravani', 'Kharaharapriya', 'Gourimanohari', 'Varunapriya',
  'Mararanjani', 'Charukesi', 'Sarasangi', 'Harikambhoji', 'Dheerasankarabharanam', 'Naganandini',
  'Yagapriya', 'Ragavardhini', 'Gangeyabhushani', 'Vagadheeswari', 'Shulini', 'Chalanata',
  'Salagam', 'Jalarnavam', 'Jhalavarali', 'Navaneetam', 'Pavani', 'Raghupriya',
  'Gavambhodi', 'Bhavapriya', 'Shubhapantuvarali', 'Shadvidamargini', 'Suvarnangi', 'Divyamani',
  'Dhavalambari', 'Namanarayani', 'Kamavardhini', 'Ramapriya', 'Gamanashrama', 'Vishwambari',
  'Shamalangi', 'Shanmukhapriya', 'Simhendramadhyamam', 'Hemavati', 'Dharmavati', 'Neetimati',
  'Kantamani', 'Rishabhapriya', 'Latangi', 'Vachaspati', 'Mechakalyani', 'Chitrambari',
  'Sucharitra', 'Jyotiswarupini', 'Dhatuvardhani', 'Nasikabhushani', 'Kosalam', 'Rasikapriya',
];
export const CHAKRAS = ['Indu', 'Netra', 'Agni', 'Veda', 'Bana', 'Rutu', 'Rishi', 'Vasu', 'Brahma', 'Disi', 'Rudra', 'Aditya'];
const RG = [['R1', 'G1'], ['R1', 'G2'], ['R1', 'G3'], ['R2', 'G2'], ['R2', 'G3'], ['R3', 'G3']];
const DN = [['D1', 'N1'], ['D1', 'N2'], ['D1', 'N3'], ['D2', 'N2'], ['D2', 'N3'], ['D3', 'N3']];

export function melaTokens(n: number): string[] {
  const i = n - 1;
  const m = i < 36 ? 'M1' : 'M2';
  const j = i % 36;
  const [r, g] = RG[Math.floor(j / 6)];
  const [d, nn] = DN[j % 6];
  return ['S', r, g, m, 'P', d, nn];
}

interface Opts {
  name?: string;
  aliases?: string[];
  hindustani?: string;
  mood?: string[];
  time?: string;
  phrases?: string[];
  nyasa?: string[];
  gamaka?: string[];
  common?: boolean;
  about?: string;
  bhashanga?: boolean;
}

// Melakartas that are popular in their own right (display names + extras).
const MELA_EXTRA: Record<number, Opts> = {
  1: { mood: ['pathos'], common: false },
  8: {
    name: 'Todi', aliases: ['Hanumatodi'], hindustani: 'Bhairavi (thaat)', mood: ['devotional', 'pathos'], time: 'morning',
    phrases: ["G M D N S'", "S' N D P M G R S", "D N S' R' S' N D", "G M G R S N. D. S"], gamaka: ['G', 'D', 'R', 'N'], nyasa: ['S', 'G', 'D'], common: true,
    about: 'Heavy, gamaka-rich morning raga; Ga and Dha are almost never sung plain.',
  },
  14: { hindustani: 'Basant Mukhari (close)', mood: ['pathos', 'devotional'], common: true },
  15: {
    hindustani: 'Bhairav', mood: ['devotional', 'serene'], time: 'morning',
    phrases: ["S R G M P D N S'", "S' N D P M G R S", "R G M P D N S'", "G M P D P M G R S"], gamaka: ['R', 'D'], common: true,
    about: 'The first raga taught to Carnatic beginners (Sarali varisai).',
  },
  16: { hindustani: 'Ahir Bhairav', mood: ['devotional', 'longing'], time: 'morning', phrases: ["S R G M P D N S'", "N D P M G R S"], common: true },
  20: { hindustani: 'Asavari / Jaunpuri (thaat)', mood: ['pathos', 'romantic'], phrases: ["S R G M P D N S'", "N D P M G R S", "P D N S' R' S' N D P"], gamaka: ['G', 'N'], common: true },
  21: { hindustani: 'Kirwani', mood: ['pathos', 'romantic'], phrases: ["S R G M P D N S'", "N D P M G R S", "G M P D N S' R' S'"], gamaka: ['G', 'D'], common: true },
  22: {
    hindustani: 'Kafi (thaat)', mood: ['pathos', 'devotional', 'romantic'],
    phrases: ["S R G M P D N S'", "N D P M G R S", "R G M P D P M G R", "P D N S' R' S' N D P"], gamaka: ['R', 'G', 'D', 'N'], common: true,
    about: 'Expansive sampoorna raga; its many janyas (Abheri, Sriranjani, Madhyamavati) dominate film music.',
  },
  23: { hindustani: 'Patdeep (close)', mood: ['romantic', 'joyful'], common: true },
  26: { mood: ['pathos', 'romantic'], phrases: ["S R G M P D N S'", "N D P M G R S", "M P D N D P M G R"], gamaka: ['G', 'D'], common: true },
  27: { hindustani: 'Nat Bhairav', mood: ['joyful'], common: true },
  28: { hindustani: 'Khamaj (thaat)', mood: ['romantic', 'joyful'], phrases: ["S R G M P D N S'", "N D P M G R S"], gamaka: ['G', 'N'], common: true },
  29: {
    name: 'Shankarabharanam', aliases: ['Dheerasankarabharanam'], hindustani: 'Bilawal (thaat)', mood: ['joyful', 'majestic'],
    phrases: ["S R G M P D N S'", "S' N D P M G R S", "G M P D N S' R' S'", "P D N S' N D P M G"], gamaka: ['G', 'N', 'R'], common: true,
    about: 'Same notes as the Western major scale, sung with Carnatic gamakas.',
  },
  36: { mood: ['heroic'], common: true },
  45: { hindustani: 'Todi (Hindustani)', mood: ['pathos', 'devotional'], gamaka: ['G'], common: true },
  51: { name: 'Pantuvarali', aliases: ['Kamavardhini'], hindustani: 'Purvi (thaat)', mood: ['devotional', 'pathos'], gamaka: ['G'], common: true },
  53: { mood: ['devotional'], common: false },
  56: { mood: ['heroic', 'devotional'], phrases: ["S R G M P D N S'", "N D P M G R S", "M P D N S' N D P M G R"], gamaka: ['G', 'D'], common: true },
  57: { mood: ['romantic', 'pathos'], phrases: ["S R G M P D N S'", "N D P M G R S"], common: true },
  58: { mood: ['heroic'], common: true },
  59: { hindustani: 'Madhuvanti (close)', mood: ['romantic', 'longing'], common: true },
  63: { mood: ['romantic'], common: true },
  64: { mood: ['romantic', 'joyful'], common: true },
  65: {
    name: 'Kalyani', aliases: ['Mechakalyani', 'Yaman'], hindustani: 'Yaman / Kalyan', mood: ['auspicious', 'romantic', 'majestic'], time: 'evening',
    phrases: ["N. R G M P", "G M P D N S'", "S' N D P M G R S", "M D N S' R' S' N D P", "P M G R S N. D. N. R S"], gamaka: ['G', 'M', 'N'], nyasa: ['S', 'G', 'P'], common: true,
    about: 'Bright, auspicious raga with the raised Ma (Prati Madhyamam); a wedding favourite.',
  },
  72: { common: false },
};

type Janya = [string, number, string, string, Opts?];

// Janya ragas: [name, parent mela, arohanam, avarohanam, extras]
const JANYAS: Janya[] = [
  ['Mohanam', 28, "S R2 G3 P D2 S'", "S' D2 P G3 R2 S", {
    hindustani: 'Bhoop / Bhupali', mood: ['joyful', 'romantic'],
    phrases: ["S R G P D S'", "G P D S' R' S' D P", "P D S' D P G R S", "R G P G R S D. S"], gamaka: ['G', 'D'], nyasa: ['S', 'G', 'P'],
    about: 'Pentatonic and gentle; one of the first ragas taught to children.',
  }],
  ['Hindolam', 20, "S G2 M1 D1 N2 S'", "S' N2 D1 M1 G2 S", {
    hindustani: 'Malkauns', mood: ['serene', 'devotional'], time: 'night',
    phrases: ["S G M D N S'", "N D M G S", "M D N S' N D M G", "G M G S N. D. N. S"], gamaka: ['G', 'D', 'N'], nyasa: ['S', 'M', 'D'],
    about: 'Pentatonic with no Ri and no Pa; meditative and deep.',
  }],
  ['Hamsadhwani', 29, "S R2 G3 P N3 S'", "S' N3 P G3 R2 S", {
    hindustani: 'Hamsadhwani', mood: ['auspicious', 'joyful'],
    phrases: ["S R G P N S'", "N P G R S", "G P N S' R' S' N P G R"], nyasa: ['S', 'G', 'P'],
    about: 'Bright pentatonic often used to open concerts (Vatapi Ganapatim).',
  }],
  ['Madhyamavati', 22, "S R2 M1 P N2 S'", "S' N2 P M1 R2 S", {
    hindustani: 'Madhumad Sarang', mood: ['auspicious', 'serene'],
    phrases: ["S R M P N S'", "N P M R S", "R M P N P M R S", "P N S' R' S' N P"], gamaka: ['R', 'N'], nyasa: ['S', 'R', 'P'],
    about: 'Traditionally sung at the end of a concert for auspiciousness.',
  }],
  ['Shuddha Saveri', 29, "S R2 M1 P D2 S'", "S' D2 P M1 R2 S", { hindustani: 'Durga', mood: ['devotional', 'joyful'], phrases: ["S R M P D S'", "D P M R S", "M P D S' R' S' D P"] }],
  ['Shuddha Dhanyasi', 22, "S G2 M1 P N2 S'", "S' N2 P M1 G2 S", {
    aliases: ['Udayaravichandrika'], hindustani: 'Dhani', mood: ['joyful', 'romantic'],
    phrases: ["S G M P N S'", "N P M G S", "G M P N P M G S"], gamaka: ['G', 'N'],
  }],
  ['Abhogi', 22, "S R2 G2 M1 D2 S'", "S' D2 M1 G2 R2 S", { hindustani: 'Abhogi Kanada', mood: ['devotional', 'romantic'], phrases: ["S R G M D S'", "S' D M G R S", "G M D S' R' S' D M G R S"] }],
  ['Sriranjani', 22, "S R2 G2 M1 D2 N2 S'", "S' N2 D2 M1 G2 R2 S", { mood: ['devotional', 'longing'], phrases: ["S R G M D N S'", "S' N D M G R S", "G M D N S' N D M G R"] }],
  ['Shivaranjani', 22, "S R2 G2 P D2 S'", "S' D2 P G2 R2 S", {
    hindustani: 'Shivranjani', mood: ['pathos', 'longing'],
    phrases: ["S R G P D S'", "D P G R S", "G R S D. S", "P D S' D P G R G"], gamaka: ['G'], nyasa: ['S', 'G', 'P'],
    about: 'Pentatonic raga of longing; a film-music favourite for sad songs.',
  }],
  ['Revati', 2, "S R1 M1 P N2 S'", "S' N2 P M1 R1 S", { hindustani: 'Bairagi', mood: ['meditative', 'devotional'], phrases: ["S R M P N S'", "N P M R S", "R M P N S' R' S' N P M R S"] }],
  ['Amritavarshini', 66, "S G3 M2 P N3 S'", "S' N3 P M2 G3 S", { mood: ['joyful', 'rain'], phrases: ["S G M P N S'", "N P M G S", "G M P N S' N P M G"], about: 'Legend links it to rain: Dikshitar is said to have brought rain with it.' }],
  ['Bilahari', 29, "S R2 G3 P D2 S'", "S' N3 D2 P M1 G3 R2 S", { mood: ['joyful'], time: 'morning', phrases: ["S R G P D S'", "S' N D P M G R S", "P D S' N D P M G R S"] }],
  ['Kambhoji', 28, "S R2 G3 M1 P D2 S'", "S' N2 D2 P M1 G3 R2 S", { mood: ['majestic', 'devotional'], phrases: ["S R G M P D S'", "S' N D P M G R S"], gamaka: ['G', 'M'] }],
  ['Kedaragowla', 28, "S R2 M1 P N2 S'", "S' N2 D2 P M1 G3 R2 S", { mood: ['serene', 'devotional'], phrases: ["S R M P N S'", "S' N D P M G R S"] }],
  ['Yadukula Kambhoji', 28, "S R2 M1 P D2 S'", "S' N2 D2 P M1 G3 R2 S", { mood: ['pathos', 'devotional'] }],
  ['Natakurinji', 28, "S R2 G3 M1 N2 D2 N2 P D2 N2 S'", "S' N2 D2 M1 G3 S", { mood: ['romantic', 'devotional'] }],
  ['Sahana', 28, "S R2 G3 M1 P M1 D2 N2 S'", "S' N2 S' D2 N2 D2 P M1 G3 M1 R2 G3 R2 S", { mood: ['pathos', 'romantic'], phrases: ["S R G M P M D N S'", "S' N S' D N D P M G M R G R S"] }],
  ['Anandabhairavi', 20, "S G2 R2 G2 M1 P D2 P S'", "S' N2 D2 P M1 G2 R2 S", { mood: ['joyful', 'devotional'], bhashanga: true, phrases: ["S G R G M P D P S'", "S' N D P M G R S"] }],
  ['Reetigowla', 22, "S G2 R2 G2 M1 N2 D2 M1 N2 S'", "S' N2 D2 M1 G2 M1 P M1 G2 R2 S", { mood: ['romantic', 'devotional'], phrases: ["S G R G M N D M N S'", "S' N D M G M P M G R S"], gamaka: ['G', 'N'] }],
  ['Kapi', 22, "S R2 M1 P N3 S'", "S' N2 D2 N2 P M1 G2 R2 S", { hindustani: 'Pilu / Kafi', mood: ['romantic', 'playful'], bhashanga: true, phrases: ["S R M P N S'", "S' N D N P M G R S", "R M P N S' N D N P"] }],
  ['Sindhu Bhairavi', 20, "S R2 G2 M1 P D1 N2 S'", "S' N2 D1 P M1 G2 R1 S", {
    hindustani: 'Sindhu Bhairavi', mood: ['pathos', 'devotional'], bhashanga: true,
    phrases: ["S R G M P D N S'", "S' N D P M G R S", "G M P D N D P M G R S"], gamaka: ['G', 'D'],
    about: 'Freely uses outside notes; loved for light classical and film songs.',
  }],
  ['Behag', 29, "S G3 M1 P N3 D2 N3 S'", "S' N3 D2 P M2 G3 M1 G3 R2 S", { hindustani: 'Bihag', mood: ['romantic'], bhashanga: true, phrases: ["S G M P N D N S'", "S' N D P M G M G R S"] }],
  ['Desh', 28, "S R2 M1 P N3 S'", "S' N2 D2 P M1 G3 R2 S", { hindustani: 'Desh', mood: ['romantic', 'patriotic'], bhashanga: true, phrases: ["S R M P N S'", "S' N D P M G R S", "R M P N S' R' N D P"] }],
  ['Hamsanandi', 53, "S R1 G3 M2 D2 N3 S'", "S' N3 D2 M2 G3 R1 S", { hindustani: 'Sohni', mood: ['devotional', 'pathos'], time: 'night', phrases: ["S R G M D N S'", "N D M G R S", "G M D N S' N D M G R"] }],
  ['Vasantha', 17, "S M1 G3 M1 D2 N3 S'", "S' N3 D2 M1 G3 R1 S", { mood: ['joyful'], phrases: ["S M G M D N S'", "S' N D M G R S"] }],
  ['Kalyana Vasantham', 21, "S G2 M1 D1 N3 S'", "S' N3 D1 P M1 G2 R2 S", { mood: ['romantic', 'longing'], phrases: ["S G M D N S'", "S' N D P M G R S"] }],
  ['Valaji', 28, "S G3 P D2 N2 S'", "S' N2 D2 P G3 S", { hindustani: 'Kalavati', mood: ['majestic', 'joyful'], phrases: ["S G P D N S'", "S' N D P G S"] }],
  ['Nalinakanti', 27, "S G3 R2 M1 P N3 S'", "S' N3 P M1 G3 R2 S", { mood: ['joyful', 'romantic'] }],
  ['Kadanakuthuhalam', 29, "S R2 M1 D2 N3 G3 P S'", "S' N3 D2 P M1 G3 R2 S", { mood: ['playful', 'festive'] }],
  ['Saramati', 20, "S R2 G2 M1 P D1 N2 S'", "S' N2 D1 M1 G2 S", { mood: ['pathos'], phrases: ["S R G M P D N S'", "S' N D M G S"] }],
  ['Abheri', 22, "S G2 M1 P N2 S'", "S' N2 D2 P M1 G2 R2 S", {
    hindustani: 'Bhimpalasi', mood: ['romantic', 'longing'],
    phrases: ["S G M P N S'", "S' N D P M G R S", "G M P N D P M G R S"], gamaka: ['G', 'N'],
    about: 'Skips Ri and Dha going up; very popular in Telugu and Tamil film songs.',
  }],
  ['Begada', 29, "S G3 R2 G3 M1 P D2 P S'", "S' N3 D2 P M1 G3 R2 S", { mood: ['joyful', 'festive'], phrases: ["S G R G M P D P S'", "S' N D P M G R S"] }],
  ['Atana', 29, "S R2 M1 P N3 S'", "S' N3 D2 P M1 P G3 R2 S", { mood: ['heroic'] }],
  ['Darbar', 22, "S R2 M1 P D2 N2 S'", "S' N2 D2 P M1 R2 G2 R2 S", { mood: ['majestic'] }],
  ['Kanada', 22, "S R2 G2 M1 D2 N2 S'", "S' N2 P M1 G2 M1 R2 S", { mood: ['romantic', 'majestic'], phrases: ["S R G M D N S'", "S' N P M G M R S"] }],
  ['Darbari Kanada', 20, "S R2 G2 M1 P D1 N2 S'", "S' D1 N2 P M1 P G2 M1 R2 S", { hindustani: 'Darbari', mood: ['majestic', 'pathos'], time: 'night', phrases: ["S R G M P D N S'", "S' D N P M P G M R S"], gamaka: ['G', 'D'] }],
  ['Surutti', 28, "S R2 M1 P N2 D2 N2 S'", "S' N2 D2 P M1 G3 P M1 R2 S", { mood: ['auspicious'] }],
  ['Arabhi', 29, "S R2 M1 P D2 S'", "S' N3 D2 P M1 G3 R2 S", { mood: ['heroic', 'joyful'] }],
  ['Nattai', 36, "S R3 G3 M1 P D3 N3 S'", "S' N3 P M1 R3 S", { mood: ['heroic', 'auspicious'] }],
  ['Gowla', 15, "S R1 M1 P N3 S'", "S' N3 P M1 R1 G3 M1 R1 S", { mood: ['devotional'], time: 'morning' }],
  ['Saveri', 15, "S R1 M1 P D1 S'", "S' N3 D1 P M1 G3 R1 S", { mood: ['devotional', 'pathos'], time: 'morning' }],
  ['Bowli', 15, "S R1 G3 P D1 S'", "S' N3 D1 P G3 R1 S", { mood: ['devotional'], time: 'morning' }],
  ['Bhupalam', 8, "S R1 G2 P D1 S'", "S' D1 P G2 R1 S", { hindustani: 'Bhupal Todi', mood: ['devotional'], time: 'morning' }],
  ['Malahari', 15, "S R1 M1 P D1 S'", "S' D1 P M1 G3 R1 S", { mood: ['devotional'], time: 'morning', about: 'Raga of the first geethams taught to beginners.' }],
  ['Lalitha', 15, "S R1 G3 M1 D1 N3 S'", "S' N3 D1 M1 G3 R1 S", { mood: ['devotional'], time: 'morning' }],
  ['Mukhari', 22, "S R2 M1 P N2 D2 S'", "S' N2 D1 P M1 G2 R2 S", { mood: ['pathos'], bhashanga: true }],
  ['Huseni', 22, "S R2 G2 M1 P N2 D2 N2 S'", "S' N2 D2 P M1 G2 R2 S", { mood: ['romantic', 'pathos'], common: false }],
  ['Brindavana Saranga', 22, "S R2 M1 P N3 S'", "S' N2 P M1 R2 G2 S", { hindustani: 'Brindavani Sarang', mood: ['joyful', 'serene'], bhashanga: true }],
  ['Bageshri', 22, "S G2 M1 D2 N2 S'", "S' N2 D2 M1 P D2 G2 M1 R2 S", { hindustani: 'Bageshri', mood: ['romantic', 'longing'], time: 'night', phrases: ["S G M D N S'", "S' N D M P D G M R S"] }],
  ['Jog', 28, "S G3 M1 P N2 S'", "S' N2 P M1 G3 M1 G2 S", { hindustani: 'Jog', mood: ['romantic', 'longing'], bhashanga: true }],
  ['Ranjani', 59, "S R2 G2 M2 D2 S'", "S' N3 D2 M2 G2 S", { mood: ['devotional', 'longing'] }],
  ['Neelambari', 29, "S R2 G3 M1 P D2 P S'", "S' N3 P M1 G3 R2 G3 S", { mood: ['lullaby', 'serene'], about: 'The classic lullaby (thalattu) raga.' }],
  ['Sumanesaranjani', 58, "S G2 M2 P N2 S'", "S' N2 P M2 G2 S", { hindustani: 'Madhukauns', mood: ['romantic'] }],
  ['Malayamarutham', 16, "S R1 G3 P D2 N2 S'", "S' N2 D2 P G3 R1 S", { mood: ['serene'], time: 'morning' }],
  ['Gambhiranata', 36, "S G3 M1 P N3 S'", "S' N3 P M1 G3 S", { mood: ['heroic', 'auspicious'] }],
  ['Kedaram', 29, "S M1 G3 M1 P N3 S'", "S' N3 P M1 G3 R2 S", { mood: ['serene'] }],
  ['Manirangu', 22, "S R2 M1 P N2 S'", "S' N2 P M1 G2 R2 S", { mood: ['joyful', 'devotional'] }],
  ['Hamsanadam', 60, "S R2 M2 P D3 N3 S'", "S' N3 D3 P M2 R2 S", { mood: ['romantic', 'serene'] }],
  ['Chandrakauns', 21, "S G2 M1 D1 N3 S'", "S' N3 D1 M1 G2 S", { hindustani: 'Chandrakauns', mood: ['longing'], time: 'night' }],
  ['Madhuvanti', 59, "S G2 M2 P N3 S'", "S' N3 D2 P M2 G2 R2 S", { hindustani: 'Madhuvanti', mood: ['romantic'], time: 'evening' }],
  ['Sunadavinodini', 65, "S G3 M2 D2 N3 S'", "S' N3 D2 M2 G3 S", { hindustani: 'Hindol', mood: ['serene'] }],
  ['Poorvikalyani', 53, "S R1 G3 M2 P D2 P S'", "S' N3 D2 P M2 G3 R1 S", { mood: ['pathos', 'devotional'] }],
  ['Kuntalavarali', 28, "S M1 P D2 N2 D2 S'", "S' N2 D2 P M1 S", { mood: ['playful'] }],
  ['Varali', 39, "S G1 R1 G1 M2 P D1 N3 S'", "S' N3 D1 P M2 G1 R1 S", { mood: ['pathos', 'devotional'] }],
  ['Mohanakalyani', 65, "S R2 G3 P D2 S'", "S' N3 D2 P M2 G3 R2 S", { mood: ['joyful', 'romantic'] }],
];

export function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function classOf(n: number): string {
  return n <= 4 ? 'svarantara' : n === 5 ? 'audava' : n === 6 ? 'shadava' : 'sampoorna';
}

function letterToPcs(letters: string[] | undefined, labels: Record<number, string>): number[] {
  if (!letters) return [];
  const out: number[] = [];
  for (const L of letters) {
    for (const [pc, tok] of Object.entries(labels)) if (tok[0] === L) out.push(Number(pc));
  }
  return out;
}

function build(name: string, mela: number, isMela: boolean, aroStr: string, avaroStr: string, o: Opts = {}): Raga {
  const aroTokens = aroStr.split(/\s+/);
  const avaroTokens = avaroStr.split(/\s+/);
  const aroP = aroTokens.map((t) => parseDefToken(t));
  const avP = avaroTokens.map((t) => parseDefToken(t));
  const labels: Record<number, string> = {};
  for (const p of [...aroP, ...avP]) labels[((p.semis % 12) + 12) % 12] = p.base;
  const aro = aroP.map((p) => p.semis);
  const avaro = avP.map((p) => p.semis);
  const notes = Object.keys(labels).map(Number).sort((a, b) => a - b);
  const isMono = (arr: number[], dir: 1 | -1) => arr.every((v, i) => i === 0 || (v - arr[i - 1]) * dir > 0);
  const vakra = !isMono(aro, 1) || !isMono(avaro, -1);
  const aroCount = new Set(aro.map((x) => ((x % 12) + 12) % 12)).size;
  const avCount = new Set(avaro.map((x) => ((x % 12) + 12) % 12)).size;
  const displayName = o.name ?? name;
  const id = slug(displayName);
  const nyasa = o.nyasa ? letterToPcs(o.nyasa, labels) : [0, ...(labels[7] ? [7] : labels[5] ? [5] : [])];
  return {
    id,
    name: displayName,
    aliases: o.aliases ?? (o.name && o.name !== name ? [name] : []),
    mela,
    isMela,
    chakra: isMela ? CHAKRAS[Math.floor((mela - 1) / 6)] : undefined,
    aro,
    avaro,
    aroTokens,
    avaroTokens,
    labels,
    notes,
    vakra,
    bhashanga: !!o.bhashanga,
    hindustani: o.hindustani,
    mood: o.mood ?? [],
    time: o.time,
    common: o.common ?? !isMela,
    nyasa,
    nyasaKnown: !!o.nyasa,
    gamakaNotes: letterToPcs(o.gamaka, labels),
    phrases: o.phrases ?? [],
    songs: SONGS[id] ?? [],
    about: o.about,
    klass: `${classOf(aroCount)}-${classOf(avCount)}`,
  };
}

function buildAll(): Raga[] {
  const list: Raga[] = [];
  for (let n = 1; n <= 72; n++) {
    const t = melaTokens(n);
    const aro = [...t, "S'"].join(' ');
    const avaro = ["S'", ...t.slice().reverse()].join(' ');
    list.push(build(MELA_NAMES[n - 1], n, true, aro, avaro, MELA_EXTRA[n] ?? { common: false }));
  }
  for (const [name, mela, aro, avaro, o] of JANYAS) list.push(build(name, mela, false, aro, avaro, o));
  return list;
}

export const RAGAS: Raga[] = buildAll();
export const RAGA_BY_ID: Record<string, Raga> = Object.fromEntries(RAGAS.map((r) => [r.id, r]));

/** Scales of other traditions (src/theory/scales.ts), built like ragas but not part of RAGAS. */
export const WORLD_SCALES: readonly Raga[] = SCALE_SPECS.map((s) => ({
  ...build(s.name, s.mela, false, s.aro, s.avaro, { aliases: s.aliases, nyasa: s.nyasa, mood: s.mood, about: s.about, common: false }),
  id: s.id, cents: s.cents, system: s.system, songs: [],
}));
const SCALE_BY_ID: Record<string, Raga> = Object.fromEntries(WORLD_SCALES.map((r) => [r.id, r]));

/** Is this the id of a raga or a world scale? */
export const isRagaId = (id: string): boolean => id in RAGA_BY_ID || id in SCALE_BY_ID;

export function getRaga(id: string): Raga {
  return RAGA_BY_ID[id] ?? SCALE_BY_ID[id] ?? RAGA_BY_ID['kalyani'];
}

export function melaOf(r: Raga): Raga {
  return RAGAS.find((x) => x.isMela && x.mela === r.mela)!;
}

export function janyasOf(melaNum: number): Raga[] {
  return RAGAS.filter((r) => !r.isMela && r.mela === melaNum);
}

/** Label for a pitch class in the raga's own vocabulary (falls back to default names). */
export function labelFor(r: Raga | null, pc: number): string {
  const p = ((pc % 12) + 12) % 12;
  return (r && r.labels[p]) || DEFAULT_LABELS[p];
}

/** The letter of a swara in the user's script, with its number where the raga has more than one swara of that letter. */
export function swaraName(raga: Raga | null, pitch: number, { script, showVariant }: { script: Script; showVariant: boolean }): string {
  const label = labelFor(raga, pitch);
  return swaraText(label, script, showVariant && raga ? Object.values(raga.labels).filter((l) => l[0] === label[0]).length > 1 || !raga.labels[((pitch % 12) + 12) % 12] : showVariant);
}

export function searchRagas(q: string): Raga[] {
  const s = q.trim().toLowerCase();
  if (!s) return RAGAS;
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
  const ns = norm(s);
  return RAGAS.filter(
    (r) =>
      norm(r.name).includes(ns) ||
      r.aliases.some((a) => norm(a).includes(ns)) ||
      (r.hindustani && norm(r.hindustani).includes(ns)) ||
      String(r.mela) === s ||
      r.mood.some((m) => m.startsWith(s)) ||
      r.songs.some((x) => norm(x.song).includes(ns) || norm(x.film).includes(ns)),
  );
}

/** Ragas whose note set is a rotation (graha bhedam) of this one. */
export function grahaBhedam(r: Raga): { raga: Raga; shift: number }[] {
  const out: { raga: Raga; shift: number }[] = [];
  const set = r.notes;
  for (const shift of set) {
    if (shift === 0) continue;
    const rot = set.map((x) => (x - shift + 12) % 12).sort((a, b) => a - b).join(',');
    for (const other of RAGAS) {
      if (other.id === r.id) continue;
      if (other.notes.join(',') === rot && (other.common || other.isMela)) out.push({ raga: other, shift });
    }
  }
  return out;
}

/** Ragas with similar note sets (Jaccard on pitch classes). */
export function similarRagas(r: Raga, n = 6): { raga: Raga; score: number }[] {
  const a = new Set(r.notes);
  return RAGAS.filter((x) => x.id !== r.id)
    .map((x) => {
      const b = new Set(x.notes);
      let inter = 0;
      for (const v of a) if (b.has(v)) inter++;
      const score = inter / (a.size + b.size - inter);
      return { raga: x, score: score + (x.common ? 0.02 : 0) };
    })
    .sort((p, q) => q.score - p.score)
    .slice(0, n);
}

export const MOODS = ['romantic', 'devotional', 'joyful', 'pathos', 'longing', 'serene', 'majestic', 'heroic', 'auspicious', 'playful', 'festive', 'lullaby', 'meditative', 'rain', 'patriotic'];
