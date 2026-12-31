// Scales from other traditions, on the raga model (Phase 15, FEATURES.md F15.1, F15.2): Arabic maqamat with quarter
// tones and Javanese gamelan tunings, as data. ragas.ts builds them into Ragas whose swaras carry their own cents, so
// everything that knows ragas (players, piano roll, scorers, tuning) knows these too. They are kept apart from RAGAS:
// Identify, the raga library and its counts stay Carnatic.
//
// None of these scales is in RESEARCH.md. The intervals are common textbook values and are listed as assumptions to
// check in docs/WORLD_PACKS.md: maqam intonation varies by region and player, and every gamelan has a tuning of its own.

export interface ScaleSpec {
  id: string;
  name: string;
  /** other names people type */
  aliases: string[];
  /** the tradition, for lists */
  system: string;
  /** the melakarta with the nearest notes (for screens that show a parent scale) */
  mela: number;
  /** ascending and descending, in swara tokens, like a raga */
  aro: string;
  avaro: string;
  /** cents from equal temperament per semitone above Sa */
  cents: Record<number, number>;
  /** resting notes, as swara letters */
  nyasa: string[];
  mood: string[];
  about: string;
}

export const SCALE_SPECS: readonly ScaleSpec[] = [
  {
    id: 'maqam-rast', name: 'Maqam Rast', aliases: ['Rast'], system: 'Arabic maqam', mela: 29,
    aro: "S R2 G3 M1 P D2 N3 S'", avaro: "S' N2 D2 P M1 G3 R2 S", cents: { 4: -50, 11: -50 },
    nyasa: ['S', 'P'], mood: ['majestic', 'serene'],
    about: 'The first maqam taught. Its third and seventh sit a quarter tone low, between the minor and the major; coming down the seventh is flat.',
  },
  {
    id: 'maqam-bayati', name: 'Maqam Bayati', aliases: ['Bayati', 'Bayyati'], system: 'Arabic maqam', mela: 20,
    aro: "S R2 G2 M1 P D1 N2 S'", avaro: "S' N2 D1 P M1 G2 R2 S", cents: { 2: -50 },
    nyasa: ['S', 'M'], mood: ['devotional', 'longing'],
    about: 'Warm and vocal, the most common maqam in song. The second sits a quarter tone low; phrases lean on the fourth.',
  },
  {
    id: 'maqam-hijaz', name: 'Maqam Hijaz', aliases: ['Hijaz'], system: 'Arabic maqam', mela: 14,
    aro: "S R1 G3 M1 P D2 N2 S'", avaro: "S' N2 D1 P M1 G3 R1 S", cents: { 9: -50 },
    nyasa: ['S', 'M'], mood: ['longing', 'devotional'],
    about: 'A low second and a high third with a wide step between them, close to Vakulabharanam. Going up, the sixth is a quarter tone low; coming down it is flat.',
  },
  {
    id: 'gamelan-slendro', name: 'Slendro', aliases: ['Salendro'], system: 'Gamelan', mela: 22,
    aro: "S R2 M1 P N2 S'", avaro: "S' N2 P M1 R2 S", cents: { 2: 40, 5: -20, 7: 20, 10: -40 },
    nyasa: ['S', 'P'], mood: ['serene', 'festive'],
    about: 'Five nearly equal steps of about 240 cents to the octave, one of the two tunings of a Javanese gamelan.',
  },
  {
    id: 'gamelan-pelog', name: 'Pelog', aliases: [], system: 'Gamelan', mela: 8,
    aro: "S R1 G2 M1 P D1 N1 S'", avaro: "S' N1 D1 P M1 G2 R1 S", cents: { 1: 20, 3: -42, 5: 39, 7: -25, 8: -15, 9: 43 },
    nyasa: ['S', 'P'], mood: ['meditative', 'majestic'],
    about: 'Seven unequal steps, small and wide, the other tuning of a Javanese gamelan. Pieces mostly use five of the seven.',
  },
  {
    id: 'gamelan-pelog-lima', name: 'Pelog (five notes, 1 2 3 5 6)', aliases: ['Pelog lima', 'Pelog nem'], system: 'Gamelan', mela: 8,
    aro: "S R1 G2 P D1 S'", avaro: "S' D1 P G2 R1 S", cents: { 1: 20, 3: -42, 7: -25, 8: -15 },
    nyasa: ['S', 'P'], mood: ['meditative', 'serene'],
    about: 'The five notes of pelog that pieces in the lima and nem modes are built on.',
  },
];
