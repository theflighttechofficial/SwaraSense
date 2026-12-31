// The shipped style profiles, in the order the app lists them. Data only: this module has no logic, so the 2.0
// generator (src/generate/styles.ts) can read its frozen settings from here without loading the composers.
// File names are kebab-case (t-rap.json, not tRap.json) so ids that differ only by case never clash on disk.
import type { StyleProfile } from '../schema';
import classical from './classical.json';
import film80s from './film80s.json';
import synth90s from './synth90s.json';
import kuthu from './kuthu.json';
import romantic from './romantic.json';
import devotional from './devotional.json';
import lofi from './lofi.json';
import meditation from './meditation.json';
import modernPop from './modern-pop.json';
import edm from './edm.json';
import trap from './trap.json';
import indie from './indie.json';
import cinematic from './cinematic.json';
import rnb from './rnb.json';
import tKuthu from './t-kuthu.json';
import tGaana from './t-gaana.json';
import tMelody from './t-melody.json';
import tMass from './t-mass.json';
import tRap from './t-rap.json';
import tIndie from './t-indie.json';
import tSoup from './t-soup.json';
import tFolk from './t-folk.json';
import tRetro from './t-retro.json';
import teMass from './te-mass.json';
import teFolk from './te-folk.json';
import teMelody from './te-melody.json';
import c26Anthem from './c26-anthem.json';
import c26Melody from './c26-melody.json';
import c26Bounce from './c26-bounce.json';
import c26Bgm from './c26-bgm.json';
import c26Sad from './c26-sad.json';
import c26RapHook from './c26-rap-hook.json';
// Phase 7b: the South Indian film set (FEATURES.md F7.2). No legacy block, so the 2.0 generator does not list them.
import folkOrchestral80s from './folk-orchestral80s.json';
import layeredFusion from './layered-fusion.json';
import massHookAnthem from './mass-hook-anthem.json';
import teluguMassDance from './telugu-mass-dance.json';
import dappankuthu from './dappankuthu.json';
import keralaMelam from './kerala-melam.json';
import malayalamMelody from './malayalam-melody.json';
import malayalamRap from './malayalam-rap.json';
import devotionalBhajan from './devotional-bhajan.json';
import carnaticKriti from './carnatic-kriti.json';
import heroOrchestral from './hero-orchestral.json';
// Phase 7d: Kannada and Hindi film, and the first world packs (src/compose/styles/packs.ts). Player-built, no legacy.
import kannadaMelody from './kannada-melody.json';
import kannadaMass from './kannada-mass.json';
import kannadaFolk from './kannada-folk.json';
import hindiRomantic from './hindi-romantic.json';
import hindiDholDance from './hindi-dhol-dance.json';
import hindiGhazalLight from './hindi-ghazal-light.json';
import amapianoLogDrum from './amapiano-log-drum.json';
import amapianoJazzy from './amapiano-jazzy.json';
import amapianoVocal from './amapiano-vocal.json';
import kpopDance from './kpop-dance.json';
import kpopBallad from './kpop-ballad.json';
import kpopHipHop from './kpop-hip-hop.json';
import hindustaniAlapJorJhala from './hindustani-alap-jor-jhala.json';
import hindustaniKhayal from './hindustani-khayal.json';
import hindustaniLight from './hindustani-light.json';
// Phase 15: the maqam and gamelan packs, on scales with their own cents (src/theory/scales.ts).
import maqamTarab from './maqam-tarab.json';
import maqamDance from './maqam-dance.json';
import maqamSamai from './maqam-samai.json';
import gamelanLancaran from './gamelan-lancaran.json';
import gamelanKetawang from './gamelan-ketawang.json';
import gamelanFilm from './gamelan-film.json';

/** Every shipped profile (validated by tests/styles.test.ts). */
export const PROFILES: readonly StyleProfile[] = [
  classical, film80s, synth90s, kuthu, romantic, devotional, lofi, meditation,
  modernPop, edm, trap, indie, cinematic, rnb, tKuthu, tGaana,
  tMelody, tMass, tRap, tIndie, tSoup, tFolk, tRetro, teMass,
  teFolk, teMelody, c26Anthem, c26Melody, c26Bounce, c26Bgm, c26Sad, c26RapHook,
  folkOrchestral80s, layeredFusion, massHookAnthem, teluguMassDance, dappankuthu, keralaMelam, malayalamMelody,
  malayalamRap, devotionalBhajan, carnaticKriti, heroOrchestral,
  kannadaMelody, kannadaMass, kannadaFolk, hindiRomantic, hindiDholDance, hindiGhazalLight,
  amapianoLogDrum, amapianoJazzy, amapianoVocal, kpopDance, kpopBallad, kpopHipHop, hindustaniAlapJorJhala, hindustaniKhayal, hindustaniLight,
  maqamTarab, maqamDance, maqamSamai, gamelanLancaran, gamelanKetawang, gamelanFilm,
] as StyleProfile[];
