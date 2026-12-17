// Plain-language descriptions of what each raga sounds like, for people who are new to Indian music.
import type { Raga } from './ragas';

export interface RagaFeel {
  /** 2–5 words, shown next to the raga name everywhere. */
  tagline: string;
  /** One or two plain sentences. */
  describe: string;
  /** Kinds of songs or scenes it suits. */
  goodFor: string[];
  /** Closest Western scale, when the notes match one exactly. */
  western?: string;
}

// Hand-written for the ragas people meet most often. [tagline, good for]
const HAND: Record<string, [string, string[]]> = {
  kalyani: ['Bright, grand & auspicious', ['weddings', 'grand love songs', 'celebrations']],
  mohanam: ['Cheerful, simple 5-note tune', ['happy love songs', "children's songs", 'folk tunes']],
  hindolam: ['Mysterious, calm & deep', ['night scenes', 'meditation', 'devotional songs']],
  hamsadhwani: ['Bright & festive', ['celebrations', 'festival songs', 'opening a show']],
  shankarabharanam: ['Happy & majestic', ['happy songs', 'grand themes', 'school songs']],
  kharaharapriya: ['Soulful & warm', ['emotional songs', 'slow love songs']],
  natabhairavi: ['Sad & dramatic', ['sad songs', 'dramatic scenes']],
  keeravani: ['Intense & passionate', ['passionate love songs', 'dramatic scenes']],
  charukesi: ['Bittersweet & tender', ['love with longing', 'emotional ballads']],
  shivaranjani: ['Sad, full of longing', ['sad songs', 'separation songs']],
  mayamalavagowla: ['Devotional morning mood', ['prayers', 'morning songs', 'first lessons']],
  todi: ['Deep, serious & devotional', ['devotional songs', 'serious moods']],
  simhendramadhyamam: ['Romantic with a sad edge', ['romantic-sad songs', 'longing']],
  shanmukhapriya: ['Bold, powerful & devotional', ['heroic scenes', 'devotional songs']],
  madhyamavati: ['Peaceful & auspicious', ['happy endings', 'devotional songs']],
  abheri: ['Yearning & romantic', ['romantic longing', 'evening songs']],
  'sindhu-bhairavi': ['Emotional & folk-touched', ['emotional film songs', 'light classical']],
  kapi: ['Playful & romantic', ['playful love songs', 'teasing songs']],
  revati: ['Meditative & ancient-sounding', ['meditation', 'chants']],
  amritavarshini: ['Fresh & joyful (rain raga)', ['rain songs', 'joyful songs']],
  bilahari: ['Sunny & joyful', ['morning songs', 'happy songs']],
  kambhoji: ['Majestic & devotional', ['temple songs', 'grand themes']],
  abhogi: ['Sweet & gentle', ['devotional songs', 'gentle love songs']],
  sriranjani: ['Gentle longing', ['devotional longing', 'soft love songs']],
  hamsanandi: ['Twilight, pensive & devotional', ['evening prayers', 'reflective scenes']],
  neelambari: ['Soothing lullaby', ['lullabies', 'bedtime songs']],
  behag: ['Romantic & lyrical', ['love songs', 'night scenes']],
  desh: ['Romantic & patriotic', ['patriotic songs', 'rain and love songs']],
  vasantha: ['Spring-like & joyful', ['spring and festival songs']],
  pantuvarali: ['Melancholic & devotional', ['devotional songs', 'sad scenes']],
  shubhapantuvarali: ['Deeply sorrowful', ['tragic scenes', 'mourning']],
  dharmavati: ['Romantic with a bright twist', ['romantic longing', 'elegant melodies']],
  latangi: ['Romantic & exotic', ['love songs', 'dance numbers']],
  harikambhoji: ['Happy & folk-like', ['folk songs', 'cheerful love songs']],
  gourimanohari: ['Romantic & graceful', ['love songs', 'graceful melodies']],
  anandabhairavi: ['Gentle joy & devotion', ['devotional songs', 'gentle happy songs']],
  begada: ['Festive & lively', ['festive songs', 'lively scenes']],
  arabhi: ['Bold & joyful', ['celebrations', 'brisk songs']],
  nattai: ['Heroic & auspicious', ['heroic themes', 'opening a show']],
  kanada: ['Romantic & stately', ['romantic songs', 'royal scenes']],
  mukhari: ['Sad, crying mood', ['sad songs', 'pathos']],
  malayamarutham: ['Calm dawn mood', ['morning songs', 'calm scenes']],
  valaji: ['Majestic & bright', ['grand entries', 'happy songs']],
  saveri: ['Devotional & plaintive', ['prayers', 'quiet sadness']],
  'yadukula-kambhoji': ['Sad & devotional', ['devotional sadness']],
  bageshri: ['Night-time romance & longing', ['night love songs']],
  jog: ['Romantic yearning', ['romantic songs', 'longing']],
  mohanakalyani: ['Bright & cheerful', ['happy songs', 'celebration']],
  vachaspati: ['Romantic & bright', ['love songs', 'dreamy scenes']],
  hemavati: ['Bold & serious', ['heroic themes', 'serious scenes']],
  chakravakam: ['Devotional longing', ['devotional songs', 'longing']],
  vakulabharanam: ['Exotic & emotional', ['dramatic scenes', 'exotic flavours']],
  'darbari-kanada': ['Grand & sombre', ['royal scenes', 'serious moods']],
  'kalyana-vasantham': ['Romantic longing', ['love songs', 'yearning']],
  reetigowla: ['Romantic & devotional', ['love songs', 'devotional songs']],
  sahana: ['Tender & sad-romantic', ['tender love songs']],
  'brindavana-saranga': ['Light & joyful', ['playful songs', 'afternoon moods']],
  kedaragowla: ['Calm & devotional', ['devotional songs', 'calm scenes']],
  natakurinji: ['Romantic & devotional', ['love songs', 'devotional songs']],
  'shuddha-saveri': ['Pure & uplifting', ['devotional songs', 'happy songs']],
  'shuddha-dhanyasi': ['Joyful & romantic', ['happy love songs']],
  nalinakanti: ['Sweet & joyful', ['happy love songs']],
  kadanakuthuhalam: ['Playful & festive', ['fun songs', 'fast pieces']],
  'kuntalavarali': ['Playful & light', ['playful songs']],
  poorvikalyani: ['Devotional with pathos', ['devotional songs', 'sad scenes']],
  varali: ['Serious & sorrowful', ['tragic scenes', 'devotional songs']],
  madhuvanti: ['Romantic evening mood', ['love songs', 'evening scenes']],
  ranjani: ['Devotional longing', ['devotional songs']],
  hamsanadam: ['Romantic & dreamy', ['dreamy love songs']],
  chandrakauns: ['Mysterious longing', ['night scenes', 'longing']],
  gambhiranata: ['Heroic & grand', ['grand entries', 'heroic themes']],
};

const MOOD_WORDS: Record<string, string> = {
  pathos: 'sad', longing: 'yearning', serene: 'calm', devotional: 'prayerful', joyful: 'happy', romantic: 'romantic',
  majestic: 'grand', heroic: 'bold', auspicious: 'auspicious', playful: 'playful', festive: 'festive', lullaby: 'soothing',
  meditative: 'meditative', rain: 'rainy', patriotic: 'patriotic',
};

const MOOD_USE: Record<string, string> = {
  pathos: 'sad songs', longing: 'songs of longing', serene: 'calm scenes', devotional: 'devotional songs', joyful: 'happy songs',
  romantic: 'love songs', majestic: 'grand themes', heroic: 'heroic scenes', auspicious: 'celebrations', playful: 'playful songs',
  festive: 'festival songs', lullaby: 'lullabies', meditative: 'meditation', rain: 'rain songs', patriotic: 'patriotic songs',
};

const WESTERN: [string, number[]][] = [
  ['the major scale (Ionian)', [0, 2, 4, 5, 7, 9, 11]],
  ['the natural minor scale (Aeolian)', [0, 2, 3, 5, 7, 8, 10]],
  ['the harmonic minor scale', [0, 2, 3, 5, 7, 8, 11]],
  ['the melodic minor scale', [0, 2, 3, 5, 7, 9, 11]],
  ['the Dorian mode', [0, 2, 3, 5, 7, 9, 10]],
  ['the Mixolydian mode', [0, 2, 4, 5, 7, 9, 10]],
  ['the Lydian mode', [0, 2, 4, 6, 7, 9, 11]],
  ['the Phrygian mode', [0, 1, 3, 5, 7, 8, 10]],
  ['the Phrygian dominant scale (Middle-Eastern sound)', [0, 1, 4, 5, 7, 8, 10]],
  ['the double harmonic scale (Arabic / Byzantine sound)', [0, 1, 4, 5, 7, 8, 11]],
  ['the major pentatonic scale', [0, 2, 4, 7, 9]],
  ['the minor pentatonic scale', [0, 3, 5, 7, 10]],
];

function westernMatch(notes: number[]): string | undefined {
  const key = notes.join(',');
  return WESTERN.find(([, n]) => n.join(',') === key)?.[0];
}

function scaleColour(r: Raga): string {
  const n = new Set(r.notes);
  const parts: string[] = [];
  if (r.notes.length === 5) parts.push('a simple 5-note tune that is easy to hum');
  else if (r.notes.length === 6) parts.push('a 6-note tune');
  if (n.has(3) && !n.has(4)) parts.push('minor-sounding (darker)');
  else if (n.has(4) && !n.has(3)) parts.push('major-sounding (brighter)');
  if (n.has(1)) parts.push('with an exotic, Eastern tinge from the low Ri');
  if (n.has(6)) parts.push('with a dreamy shine from the raised Ma');
  if (r.vakra) parts.push('its melody zig-zags instead of going straight up and down');
  return parts.join(', ');
}

const cache = new Map<string, RagaFeel>();

export function ragaFeel(r: Raga): RagaFeel {
  const hit = cache.get(r.id);
  if (hit) return hit;
  const moods = r.mood.map((m) => MOOD_WORDS[m] ?? m);
  const hand = HAND[r.id];
  let tagline: string;
  if (hand) tagline = hand[0];
  else if (moods.length >= 2) tagline = `${cap(moods[0])} & ${moods[1]}`;
  else if (moods.length === 1) tagline = cap(moods[0]);
  else {
    const n = new Set(r.notes);
    tagline = n.has(3) && !n.has(4) ? 'Dark, minor colour' : n.has(4) && !n.has(3) ? 'Bright, major colour' : 'Unusual colour';
    if (n.has(1)) tagline += ', exotic';
  }
  const goodFor = hand ? hand[1] : r.mood.map((m) => MOOD_USE[m]).filter(Boolean).slice(0, 3);
  const western = westernMatch(r.notes);
  const colour = scaleColour(r);
  const sentences = [
    `Sounds ${moods.length ? moods.slice(0, 3).join(', ') : tagline.toLowerCase()}${colour ? ` — ${colour}` : ''}.`,
  ];
  if (western) sentences.push(`Uses the same notes as ${western}.`);
  if (goodFor.length) sentences.push(`Good for ${goodFor.join(', ')}.`);
  const f: RagaFeel = { tagline, describe: sentences.join(' '), goodFor, western };
  cache.set(r.id, f);
  return f;
}

function cap(s: string) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Moods offered in the song wizard, mapped to raga moods, suggested styles and a tempo feel. */
export interface WizardMood { id: string; name: string; hint: string; ragaMoods: string[]; styles: string[]; picks: string[] }

export const WIZARD_MOODS: WizardMood[] = [
  { id: 'happy', name: 'Happy', hint: 'Cheerful, sunny, smiling', ragaMoods: ['joyful', 'auspicious', 'festive'], styles: ['modernPop', 'indie', 'film80s'], picks: ['mohanam', 'hamsadhwani', 'bilahari', 'shankarabharanam', 'harikambhoji', 'mohanakalyani'] },
  { id: 'romantic', name: 'Romantic', hint: 'Love song, tender, sweet', ragaMoods: ['romantic'], styles: ['rnb', 'romantic', 'indie', 'modernPop'], picks: ['kalyani', 'charukesi', 'abheri', 'kapi', 'behag', 'dharmavati'] },
  { id: 'sad', name: 'Sad', hint: 'Heartbreak, missing someone', ragaMoods: ['pathos', 'longing'], styles: ['lofi', 'indie', 'cinematic', 'romantic'], picks: ['shivaranjani', 'natabhairavi', 'simhendramadhyamam', 'keeravani', 'mukhari', 'charukesi'] },
  { id: 'devotional', name: 'Devotional', hint: 'Prayer, temple, peace', ragaMoods: ['devotional'], styles: ['devotional', 'classical', 'meditation'], picks: ['mayamalavagowla', 'madhyamavati', 'todi', 'revati', 'abhogi', 'kambhoji'] },
  { id: 'calm', name: 'Calm', hint: 'Relax, study, sleep', ragaMoods: ['serene', 'meditative', 'lullaby'], styles: ['lofi', 'meditation', 'rnb'], picks: ['hindolam', 'neelambari', 'revati', 'malayamarutham', 'madhyamavati', 'hamsanandi'] },
  { id: 'dance', name: 'Energetic', hint: 'Dance, party, workout', ragaMoods: ['festive', 'joyful', 'playful'], styles: ['edm', 'kuthu', 'trap', 'modernPop'], picks: ['harikambhoji', 'kapi', 'mohanam', 'begada', 'kadanakuthuhalam', 'arabhi'] },
  { id: 'epic', name: 'Epic', hint: 'Heroic, powerful, trailer', ragaMoods: ['heroic', 'majestic'], styles: ['cinematic', 'trap', 'edm'], picks: ['shanmukhapriya', 'nattai', 'kalyani', 'hemavati', 'valaji', 'darbari-kanada'] },
  { id: 'mysterious', name: 'Mysterious', hint: 'Night, suspense, dreamy', ragaMoods: ['serene', 'longing'], styles: ['cinematic', 'lofi', 'trap'], picks: ['hindolam', 'vakulabharanam', 'revati', 'chandrakauns', 'todi', 'pantuvarali'] },
];

/**
 * Film situations for the production wizard (FEATURES.md F7.4 step 1): each maps to a wizard mood (for the raga
 * suggestions) and, per language, the style profiles that suit it, best first ('any' covers the other languages).
 */
export type WizardLanguage = 'tamil' | 'telugu' | 'malayalam' | 'kannada' | 'hindi' | 'instrumental';
export const WIZARD_LANGUAGES: { id: WizardLanguage; name: string; hint: string }[] = [
  { id: 'tamil', name: 'Tamil', hint: 'Kollywood film and indie' },
  { id: 'telugu', name: 'Telugu', hint: 'Tollywood film and folk' },
  { id: 'malayalam', name: 'Malayalam', hint: 'Mollywood film, indie and Kerala sounds' },
  { id: 'kannada', name: 'Kannada', hint: 'Sandalwood film (general South Indian styles)' },
  { id: 'hindi', name: 'Hindi', hint: 'Film and pop (general styles)' },
  { id: 'instrumental', name: 'No words', hint: 'Instrumental, BGM or a theme' },
];
export interface WizardScene { id: string; name: string; hint: string; mood: string; profiles: Partial<Record<WizardLanguage | 'any', string[]>> }
export const WIZARD_SCENES: WizardScene[] = [
  { id: 'hero', name: 'Hero intro', hint: 'Mass entry, slow-motion walk, a crowd chanting', mood: 'epic', profiles: { tamil: ['massHookAnthem', 'c26Anthem', 'tMass', 'heroOrchestral'], telugu: ['teluguMassDance', 'teMass', 'heroOrchestral'], malayalam: ['heroOrchestral', 'keralaMelam', 'massHookAnthem'], kannada: ['kannadaMass', 'heroOrchestral', 'massHookAnthem'], hindi: ['hindiDholDance', 'heroOrchestral', 'massHookAnthem'], any: ['heroOrchestral', 'massHookAnthem', 'cinematic'] } },
  { id: 'romance', name: 'Romance', hint: 'Love song, a duet, first meeting', mood: 'romantic', profiles: { tamil: ['tMelody', 'folkOrchestral80s', 'c26Melody', 'romantic'], telugu: ['teMelody', 'romantic'], malayalam: ['malayalamMelody', 'layeredFusion'], kannada: ['kannadaMelody', 'romantic'], hindi: ['hindiRomantic', 'hindiGhazalLight', 'romantic'], any: ['romantic', 'layeredFusion', 'rnb'] } },
  { id: 'sad', name: 'Sad', hint: 'Heartbreak, loss, missing someone', mood: 'sad', profiles: { tamil: ['c26Sad', 'tSoup', 'tMelody'], telugu: ['teMelody', 'c26Sad'], malayalam: ['malayalamMelody', 'c26Sad'], kannada: ['kannadaMelody', 'c26Sad'], hindi: ['hindiGhazalLight', 'hindiRomantic', 'c26Sad'], any: ['c26Sad', 'lofi', 'layeredFusion'] } },
  { id: 'folk', name: 'Folk celebration', hint: 'Village festival, wedding, street dance', mood: 'dance', profiles: { tamil: ['dappankuthu', 'tKuthu', 'tGaana', 'tFolk'], telugu: ['teluguMassDance', 'teFolk'], malayalam: ['keralaMelam', 'malayalamRap'], kannada: ['kannadaFolk', 'kannadaMass'], hindi: ['hindiDholDance', 'hindiRomantic'], any: ['dappankuthu', 'kuthu', 'teluguMassDance'] } },
  { id: 'devotional', name: 'Devotional', hint: 'Temple, prayer, a festival morning', mood: 'devotional', profiles: { hindi: ['hindustaniKhayal', 'devotionalBhajan', 'hindustaniLight'], instrumental: ['hindustaniAlapJorJhala', 'carnaticKriti', 'hindustaniLight'], any: ['devotionalBhajan', 'carnaticKriti', 'devotional', 'classical'] } },
  { id: 'bgm', name: 'BGM / theme', hint: 'Background score, a character theme, a chase', mood: 'mysterious', profiles: { any: ['heroOrchestral', 'c26Bgm', 'cinematic', 'layeredFusion'] } },
  { id: 'happy', name: 'Happy', hint: 'Friends, a road trip, good news', mood: 'happy', profiles: { tamil: ['c26Bounce', 'tIndie', 'modernPop'], telugu: ['teFolk', 'modernPop'], malayalam: ['malayalamMelody', 'malayalamRap'], kannada: ['kannadaFolk', 'kannadaMelody'], hindi: ['hindiDholDance', 'hindiRomantic'], instrumental: ['amapianoLogDrum', 'kpopDance', 'modernPop'], any: ['modernPop', 'indie', 'c26Bounce'] } },
  { id: 'calm', name: 'Calm', hint: 'Night, rain, study, sleep', mood: 'calm', profiles: { instrumental: ['hindustaniLight', 'amapianoJazzy', 'meditation'], any: ['layeredFusion', 'meditation', 'lofi'] } },
];
/** The profiles a scene suggests for a language, best first. */
export const sceneProfiles = (scene: WizardScene, lang: WizardLanguage): string[] => scene.profiles[lang] ?? scene.profiles.any ?? [];
