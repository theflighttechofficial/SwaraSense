// Sound-browser metadata for the factory presets: a subcategory, genre tags and mood tags for every preset. The moods
// are the eight feelings the Song Wizard offers, so a mood chosen there finds matching sounds here.
import { PRESETS } from '../instruments/presets';

export const GENRES: Record<string, string> = {
  film: 'Film', carnatic: 'Carnatic', hindustani: 'Hindustani', devotional: 'Devotional', folk: 'Folk', pop: 'Pop', rock: 'Rock',
  jazz: 'Jazz', rnb: 'R&B / soul', hiphop: 'Hip-hop / trap', edm: 'EDM / dance', lofi: 'Lo-fi', cinematic: 'Cinematic',
  ambient: 'Ambient', classical: 'Classical', world: 'World', retro: 'Retro', indie: 'Indie',
};

export const MOODS: Record<string, string> = {
  happy: 'Happy', romantic: 'Romantic', sad: 'Sad', devotional: 'Devotional', calm: 'Calm', energetic: 'Energetic', epic: 'Epic', mysterious: 'Mysterious',
};

export interface SoundMeta { sub: string; genres: string[]; moods: string[] }

// id | subcategory | genres | moods
const TABLE = `
piano.concert|Grand|classical,film,pop|romantic,sad,calm
piano.pop|Grand|pop,film,rock|happy,energetic
piano.ballad|Grand|film,pop|romantic,sad
piano.felt|Character|lofi,ambient,indie|calm,sad
piano.upright|Upright|retro,jazz,folk|happy
piano.lofi|Character|lofi,hiphop|calm,sad
piano.prepared|Character|cinematic,ambient|mysterious
piano.chamber|Grand|cinematic,classical|sad,mysterious
ep.tine|Tine|rnb,pop,jazz|romantic,calm
ep.bark|Tine|rnb,rock,retro|energetic
ep.mellow|Tine|lofi,rnb,jazz|calm,romantic
ep.reed|Reed|retro,rnb,indie|happy
ep.fm|FM|pop,retro,film|romantic,happy
ep.dyno|Tine|pop,rnb|energetic,happy
keys.harpsichord|Harpsichord|classical,film,retro|mysterious,happy
keys.clav|Clavinet|rnb,retro,rock|energetic,happy
keys.clavmute|Clavinet|rnb,pop|energetic
organ.jazz|Drawbar|jazz,rnb,retro|happy
organ.full|Drawbar|rock,retro|energetic
organ.gospel|Drawbar|devotional,rnb|devotional,energetic
organ.mellow|Drawbar|devotional,jazz|calm,devotional
organ.rock|Drawbar|rock,retro|energetic
organ.pipe|Pipe|devotional,classical,cinematic|devotional,epic
mallet.marimba|Wooden bars|world,pop,film|happy
mallet.softmarimba|Wooden bars|ambient,lofi|calm
mallet.xylophone|Wooden bars|film,classical|happy
mallet.vibes|Metal bars|jazz,lofi|calm,romantic
mallet.glock|Metal bars|film,pop,cinematic|happy
mallet.celesta|Metal bars|cinematic,classical|mysterious,calm
mallet.kalimba|Plucked tines|world,lofi,indie|calm,happy
mallet.musicbox|Plucked tines|cinematic,lofi|sad,mysterious
mallet.steelpan|Metal bars|world,pop|happy
mallet.tubular|Bells & bowls|cinematic,classical|epic,devotional
mallet.bell|Bells & bowls|devotional,ambient|devotional,calm
mallet.bowl|Bells & bowls|ambient,devotional|calm,mysterious
lead.saw|Analogue|edm,pop,film|energetic
lead.square|Analogue|retro,pop|happy,energetic
lead.pulse|Analogue|retro,edm|energetic
lead.supersaw|Big|edm,pop|energetic,epic
lead.whistle|Soft|film,pop,retro|romantic,happy
lead.fmbell|Digital|pop,film,retro|happy
lead.vocal|Digital|edm,ambient,film|mysterious
lead.acid|Analogue|edm|energetic
pad.analog|Warm|pop,film,ambient|calm,romantic
pad.strings|Warm|retro,film,pop|romantic,happy
pad.glass|Airy|ambient,pop|calm,mysterious
pad.choir|Airy|cinematic,ambient,devotional|devotional,epic
pad.drone|Dark|cinematic,ambient|mysterious,sad
pad.pwm|Warm|retro,pop|calm
pad.shimmer|Airy|ambient,edm|calm,romantic
pad.growl|Dark|edm,cinematic|mysterious,energetic
bass.sub|Sub & 808|hiphop,edm,film|energetic
bass.analog|Analogue|retro,pop,edm|energetic
bass.reese|Modern|edm,hiphop|mysterious,energetic
bass.pluck|Analogue|pop,edm|happy,energetic
bass.808|Sub & 808|hiphop,film,edm|energetic
bass.logdrum|Sub & 808|edm,hiphop|energetic,happy
bass.fm|Modern|retro,pop,edm|energetic
bass.wobble|Modern|edm|energetic
pluck.bright|Plucks|edm,pop|happy,energetic
pluck.bell|Plucks|pop,ambient,film|happy,calm
pluck.muted|Plucks|lofi,hiphop,pop|calm
pluck.stab|Stabs|edm|energetic
pluck.chip|Retro|retro,pop|happy
fx.sweep|Risers|edm,cinematic,film|energetic,epic
fx.space|Textures|ambient,cinematic|mysterious,calm
fx.wash|Textures|ambient,cinematic|calm,mysterious
gtr.steel|Acoustic|pop,folk,indie,film|happy,romantic
gtr.finger|Acoustic|indie,folk,film|calm,romantic
gtr.12|Acoustic|folk,rock,retro|happy
gtr.nylon|Nylon|film,classical,world|romantic,sad
gtr.clean|Electric|pop,rnb,indie|calm,romantic
gtr.jazz|Electric|jazz,lofi|calm
gtr.muted|Electric|pop,rnb,rock|energetic
gtr.banjo|Banjo|folk,world|happy
ebass.finger|Electric|pop,film,rnb|happy
ebass.pick|Electric|rock,pop|energetic
ebass.muted|Electric|retro,rnb,indie|calm
ebass.upright|Upright|jazz,folk,lofi|calm
str.violin|Solo|classical,film|romantic,sad
str.viola|Solo|classical,cinematic|sad,calm
str.cello|Solo|classical,cinematic,film|sad,romantic
str.contrabass|Solo|classical,cinematic|mysterious
str.section|Ensemble|film,cinematic,classical|romantic,epic
str.chamber|Ensemble|classical,film|calm,romantic
str.pizz|Ensemble|film,classical|happy,mysterious
str.harp|Harp|classical,film,devotional|calm,romantic
brass.trumpet|Solo|jazz,film,world|energetic,happy
brass.trombone|Solo|jazz,film|energetic
brass.horn|Solo|cinematic,classical|epic,romantic
brass.tuba|Solo|classical,cinematic|epic
brass.section|Ensemble|film,cinematic,rnb|energetic,epic
brass.softhorns|Ensemble|cinematic,film|calm,epic
ww.flute|Flutes|classical,film|calm,romantic
ww.piccolo|Flutes|classical,film|happy
ww.panflute|Flutes|world,ambient|calm,mysterious
ww.clarinet|Reeds|classical,jazz|calm
ww.oboe|Reeds|classical,film|sad,romantic
ww.bassoon|Reeds|classical,cinematic|mysterious
ww.sax|Reeds|jazz,rnb,film|romantic
choir.aah|Ensemble|cinematic,devotional|epic,devotional
choir.ooh|Ensemble|cinematic,ambient|calm,mysterious
choir.hum|Ensemble|ambient,film|calm,sad
choir.solo|Solo voice|film,ambient|romantic,mysterious
vox.guide.high|Solo voice|film,carnatic,pop|romantic,calm,happy
vox.guide.low|Solo voice|film,carnatic,pop|romantic,calm,sad
ind.veena|Plucked|carnatic,devotional,film|devotional,calm
ind.sitar|Plucked|hindustani,film,retro|romantic,mysterious
ind.sarod|Plucked|hindustani|mysterious,sad
ind.santoor|Plucked|hindustani,film,devotional|calm,happy
ind.bansuri|Wind|film,carnatic,hindustani,folk|romantic,calm
ind.nadaswaram|Wind|carnatic,folk,film,devotional|devotional,energetic
ind.shehnai|Wind|hindustani,film|happy,devotional
ind.harmonium|Reed & drone|devotional,hindustani|devotional
ind.shruti|Reed & drone|carnatic,devotional|calm,devotional
ind.violin|Bowed|carnatic,film|devotional,romantic
ind.sarangi|Bowed|hindustani,film|sad
ind.jaltarang|Struck|carnatic|happy,calm
ind.tanpura|Reed & drone|carnatic,hindustani,devotional|calm,devotional
world.koto|East Asian|world,ambient|calm,mysterious
world.oud|Arabic|world,film|romantic,mysterious
world.ney|Arabic|world,ambient,film|sad,devotional,calm
world.qanun|Arabic|world,film|happy,romantic
world.saron|Gamelan|world,cinematic|energetic,mysterious
world.gender|Gamelan|world,ambient,cinematic|calm,mysterious
world.bonang|Gamelan|world,cinematic|happy,mysterious
world.gong|Gamelan|world,cinematic,ambient|epic,mysterious
piano.studio|Grand|pop,film,rnb|happy,romantic
piano.parlour|Upright|folk,indie,retro|calm,happy
piano.digital|Digital|pop,rnb,edm|happy,calm
piano.ambient|Character|ambient,cinematic,lofi|calm,mysterious
piano.cinematic|Grand|cinematic,film|epic,sad
ep.suitcase|Tine|rnb,lofi,jazz|calm,romantic
ep.reedtrem|Reed|retro,pop,indie|happy
keys.synthpiano|Synth keys|retro,pop|happy
organ.rotary|Drawbar|rock,devotional,retro|energetic
lead.brass|Analogue|retro,pop,film|energetic,epic
pad.texture|Airy|ambient,cinematic|mysterious,calm
pad.stepmod|Rhythmic|edm,retro|energetic,mysterious
pluck.arp|Plucks|edm,pop|happy,energetic
fx.impact|Impacts|cinematic,film|epic
fx.downlifter|Transitions|edm,cinematic|energetic
gtr.crunch|Electric|rock,indie|energetic
gtr.rhythm|Electric|rock|energetic
gtr.lead|Electric|rock,film|energetic,epic
gtr.funk|Electric|rnb,pop|happy,energetic
gtr.ambient|Electric|ambient,cinematic|calm,mysterious
gtr.fingerpick|Acoustic|folk,indie,film|calm,romantic
gtr.slide|Acoustic|folk,rock,world|sad,energetic
ebass.slap|Electric|rnb,pop|energetic,happy
ebass.fretless|Fretless|jazz,film,world|calm,romantic
ebass.funk|Electric|rnb,pop|energetic
ebass.modern|Electric|pop,film|happy,energetic
str.tremolo|Ensemble|cinematic,film|mysterious,epic
str.spiccato|Ensemble|cinematic,film|energetic,epic
str.cellosolo|Solo|classical,film|sad,romantic
kit.studio|Acoustic|pop,rock,film|energetic
kit.rock|Acoustic|rock|energetic
kit.jazz|Acoustic|jazz|calm
kit.analog|Electronic|retro,edm,hiphop|energetic
kit.dance|Electronic|edm,pop|energetic,happy
kit.trap|Electronic|hiphop|energetic
kit.lofi|Electronic|lofi,hiphop|calm
kit.house|Electronic|edm|energetic,happy
kit.cinematic|Cinematic|cinematic,film|epic
kit.orchestral|Cinematic|classical,cinematic|epic
kit.latin|World|world,pop|happy,energetic
kit.arabic|World|world,folk|energetic,happy
kit.gamelan|World|world,cinematic|mysterious,calm
kit.carnatic|Indian|carnatic,devotional,film|devotional,energetic
kit.hindustani|Indian|hindustani,devotional|devotional,calm
kit.tamilfolk|Indian|folk,film|energetic,happy
kit.kerala|Indian|folk,devotional|energetic,devotional
kit.bollywood|Indian|film,folk,pop|energetic,happy
`;

export const FACTORY_META: Record<string, SoundMeta> = (() => {
  const out: Record<string, SoundMeta> = {};
  for (const line of TABLE.trim().split('\n')) {
    const [id, sub, g, m] = line.split('|');
    out[id] = { sub, genres: g.split(','), moods: m.split(',') };
  }
  return out;
})();

/** Metadata for a factory preset (presets added later without an entry fall back to their category). */
export function metaOf(id: string): SoundMeta {
  const m = FACTORY_META[id];
  if (m) return m;
  const p = PRESETS.find((x) => x.id === id);
  return { sub: p?.category ?? 'Other', genres: [], moods: [] };
}
