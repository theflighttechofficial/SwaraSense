// Hindustani thaats (parent scales) mapped onto the raga model: each of the ten thaats has the same seven notes as a
// melakarta, so a Hindustani pack can use the existing ragas (scales, swara names, scorers) without a second model.
// Assumption to check (RESEARCH.md has no Hindustani source): this is the standard textbook mapping.

export interface Thaat {
  id: string;
  name: string;
  /** pitch classes from Sa */
  notes: number[];
  /** the raga in src/theory/ragas.ts with the same notes */
  raga: string;
  /** a well-known Hindustani raga of this thaat, for the user's orientation */
  example: string;
}

export const THAATS: readonly Thaat[] = [
  { id: 'bilaval', name: 'Bilaval', notes: [0, 2, 4, 5, 7, 9, 11], raga: 'shankarabharanam', example: 'Alhaiya Bilaval' },
  { id: 'khamaj', name: 'Khamaj', notes: [0, 2, 4, 5, 7, 9, 10], raga: 'harikambhoji', example: 'Khamaj' },
  { id: 'kafi', name: 'Kafi', notes: [0, 2, 3, 5, 7, 9, 10], raga: 'kharaharapriya', example: 'Kafi' },
  { id: 'asavari', name: 'Asavari', notes: [0, 2, 3, 5, 7, 8, 10], raga: 'natabhairavi', example: 'Jaunpuri' },
  { id: 'bhairavi', name: 'Bhairavi', notes: [0, 1, 3, 5, 7, 8, 10], raga: 'todi', example: 'Bhairavi' },
  { id: 'bhairav', name: 'Bhairav', notes: [0, 1, 4, 5, 7, 8, 11], raga: 'mayamalavagowla', example: 'Bhairav' },
  { id: 'kalyan', name: 'Kalyan', notes: [0, 2, 4, 6, 7, 9, 11], raga: 'kalyani', example: 'Yaman' },
  { id: 'marwa', name: 'Marwa', notes: [0, 1, 4, 6, 7, 9, 11], raga: 'gamanashrama', example: 'Marwa' },
  { id: 'purvi', name: 'Purvi', notes: [0, 1, 4, 6, 7, 8, 11], raga: 'pantuvarali', example: 'Puriya Dhanashri' },
  { id: 'todi', name: 'Todi', notes: [0, 1, 3, 6, 7, 8, 11], raga: 'shubhapantuvarali', example: 'Miyan ki Todi' },
];

export const THAAT_BY_ID: Record<string, Thaat> = Object.fromEntries(THAATS.map((t) => [t.id, t]));
