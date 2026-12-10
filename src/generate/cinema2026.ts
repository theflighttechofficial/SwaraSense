// In-app brief: what South Indian film songs around 2025–26 tend to sound like, and how to get each
// trait in SwaraSense. These are general, widely heard traits written from listening knowledge up to
// mid-2026. They are not a chart analysis, and they name no artists or songs.
import type { StyleId } from './styles';

export interface BriefPoint { title: string; text: string; how: string }

export const CINEMA_2026_INTRO =
  'Film songs right now mix three worlds: folk and Carnatic sounds, hip-hop and EDM production, and a short catchy hook built to travel as a 15–30 second clip. Here is what that usually means, and where each part lives in SwaraSense.';

export const CINEMA_2026_POINTS: BriefPoint[] = [
  {
    title: 'Hook first, and short',
    text: 'The catchy part arrives early, often within the first 20–30 seconds, and is short enough to loop as a reel. Many songs run about 2½–3½ minutes.',
    how: 'Tick “Catchy repeated hook” in Create, or use the Hook lab in Tamil 2020s. Short and Loop lengths suit reels.',
  },
  {
    title: 'Folk drums on a modern low end',
    text: 'Parai, thavil, dappu or dholak grooves sit on an 808 sub bass, trap hi-hats or a four-on-the-floor kick, and break into a drop.',
    how: 'Cinema 2026 → Bounce dance number or Chant anthem; Tamil 2020s → Kuthu anthem 2.0. Add a Drop block in Tamil 2020s.',
  },
  {
    title: 'Chant hooks for mass songs',
    text: 'Hero songs lean on a two-to-four-word chant the audience can shout, answered by brass stabs and big drum hits.',
    how: 'Cinema 2026 → Chant anthem uses the Stadium chant melody feel. The lyric helper’s Mass theme writes short chantable lines.',
  },
  {
    title: 'Minimal melodies',
    text: 'Love songs are often bare: a close, soft vocal, electric piano or guitar, a deep soft 808 and lots of space. The chorus lifts by adding layers, not by getting busy.',
    how: 'Cinema 2026 → Minimal melody. In Studio, mute the arp in verse sections and bring it back for the chorus.',
  },
  {
    title: 'Rap inside the film song',
    text: 'A rap verse (often Tanglish) sits between sung hooks, over trap or boom-bap drums.',
    how: 'Cinema 2026 → Rap + sung hook, or Tamil 2020s → add a Rap block. The lyric helper writes Tanglish lines.',
  },
  {
    title: 'Retro callbacks',
    text: 'Melodies and sounds from 80s–90s films come back over modern beats.',
    how: 'Tamil 2020s → Retro remix, or Melody feel “Lyrical film melody” over a modern sound.',
  },
  {
    title: 'Polished vocals',
    text: 'Vocals are tightly pitch-corrected, doubled in the chorus and decorated with short ad-libs; chopped vocal phrases often act as a hook.',
    how: 'Studio → record or import a vocal, then Auto-tune on the clip. Drop blocks turn the hook into short chops.',
  },
  {
    title: 'Loud, bass-heavy, but not crushed',
    text: 'Masters are bass-heavy and loud, but streaming services turn loud songs down, so heavy limiting buys nothing.',
    how: 'Studio → Export → Loudness: Streaming (−14 LUFS) for most uses, Loud club master (−9 LUFS) only for DJ sets.',
  },
];

/** A starting recipe for each Cinema 2026 sound. */
export const CINEMA_2026_RECIPES: { style: StyleId; ragas: string[]; tip: string }[] = [
  { style: 'c26Anthem', ragas: ['shanmukhapriya', 'harikambhoji', 'natabhairavi'], tip: 'Keep the hook to 2–4 words. Use the Drop block for the chant.' },
  { style: 'c26Melody', ragas: ['kalyani', 'charukesi', 'abheri'], tip: 'Fewer notes is the point. Keep density low and let the vocal breathe.' },
  { style: 'c26Bounce', ragas: ['mohanam', 'harikambhoji', 'kapi'], tip: 'Let the whistle or nadaswaram answer the vocal hook.' },
  { style: 'c26Bgm', ragas: ['kalyani', 'nattai', 'hemavati'], tip: 'Loop the theme under a scene; add a tihai ending for a hit point.' },
  { style: 'c26Sad', ragas: ['shivaranjani', 'simhendramadhyamam', 'kharaharapriya'], tip: 'Keep verse one bare. Bring strings in only for the last chorus.' },
  { style: 'c26RapHook', ragas: ['natabhairavi', 'kharaharapriya', 'hindolam'], tip: 'Write the rap in Tanglish; keep the sung hook in Tamil.' },
];
