// Factory instrument library. Every preset is a set of synthesis parameters for one of the 2.0 engines; no two presets
// share the same engine and parameters, and tests render every preset to check it is audible and differs from its
// neighbours. All sounds are synthesised or physically modelled at run time: there are no recorded samples, so
// nothing here is subject to third-party sample licences.
import type { Patch, ParamValue } from '../model';
import { KITS } from './kits';

export type PresetCategory =
  | 'Piano' | 'Electric piano' | 'Keys' | 'Organ' | 'Mallets'
  | 'Synth lead' | 'Synth pad' | 'Synth bass' | 'Synth pluck' | 'Synth FX'
  | 'Guitar' | 'Bass' | 'Strings' | 'Brass' | 'Woodwind' | 'Choir' | 'Indian' | 'World' | 'Drums';

export const PRESET_CATEGORIES: PresetCategory[] = [
  'Piano', 'Electric piano', 'Keys', 'Organ', 'Mallets', 'Synth lead', 'Synth pad', 'Synth bass', 'Synth pluck', 'Synth FX',
  'Guitar', 'Bass', 'Strings', 'Brass', 'Woodwind', 'Choir', 'Indian', 'World', 'Drums',
];

export interface Preset {
  id: string;
  name: string;
  category: PresetCategory;
  engine: string;
  params: Record<string, ParamValue>;
  /** arrangement roles the preset suits (lead, counter, chords, pad, bass, arp, drums, perc, drone) */
  roles: string[];
  tags: string[];
  /** comfortable written range (MIDI), used by the composer and the virtual keyboard */
  range: [number, number];
  description: string;
}

type P = Record<string, ParamValue>;
const presets: Preset[] = [];
const add = (category: PresetCategory, id: string, name: string, engine: string, params: P, roles: string[], range: [number, number], description: string, tags: string[] = []) =>
  presets.push({ id, name, category, engine, params, roles, range, description, tags });

// ------------------------------------------------------------------------------------------------ pianos
add('Piano', 'piano.concert', 'Concert Grand', 'piano', {}, ['chords', 'lead'], [21, 108], 'Balanced grand: two-string unisons, stretched partials, felt hammer.', ['acoustic']);
add('Piano', 'piano.pop', 'Bright Pop Grand', 'piano', { bright: 0.85, hammer: 0.2, tone: 0.25, decay: 0.9 }, ['chords'], [21, 108], 'Harder hammers and a lifted top end that cuts through a mix.', ['acoustic', 'bright']);
add('Piano', 'piano.ballad', 'Soft Ballad Grand', 'piano', { bright: 0.45, decay: 1.2, body: 0.7, hammer: 0.08, tone: -0.15 }, ['chords', 'lead'], [21, 108], 'Warm, long sustain for slow songs.', ['acoustic', 'warm']);
add('Piano', 'piano.felt', 'Felt Piano', 'piano', { felt: 0.85, bright: 0.3, noise: 0.5, tone: -0.3, hammer: 0.05 }, ['chords', 'lead'], [21, 108], 'Felt strip between hammer and string: soft, intimate, audible mechanism.', ['soft', 'cinematic']);
add('Piano', 'piano.upright', 'Honky Upright', 'piano', { detune: 9, strings: 3, bright: 0.7, body: 0.3, decay: 0.7 }, ['chords'], [21, 108], 'Three detuned strings per note and a small body: saloon and old film-song colour.', ['vintage']);
add('Piano', 'piano.lofi', 'Lo-fi Tape Piano', 'piano', { wobble: 0.6, tone: -0.4, bright: 0.4, noise: 0.45 }, ['chords'], [21, 108], 'Pitch wobble and a dull top, like a worn cassette.', ['lofi']);
add('Piano', 'piano.prepared', 'Prepared Piano', 'piano', { prepared: 0.8, decay: 0.6 }, ['perc', 'arp'], [36, 96], 'Objects on the strings: buzzing, muted, percussive tones.', ['experimental', 'inharmonic']);
add('Piano', 'piano.chamber', 'Dark Chamber Piano', 'piano', { bright: 0.35, inharm: 1.4, decay: 1.3, tone: -0.35, body: 0.8 }, ['chords'], [21, 108], 'Dark, heavy strings in a resonant room.', ['dark']);
// 2.0 keyboard studio: sympathetic resonance, stereo spread by pitch, velocity curves and an automatic sustain pedal
add('Piano', 'piano.studio', 'Studio Grand', 'piano', { bright: 0.72, hammer: 0.16, body: 0.25, noise: 0.15, tone: 0.1, decay: 0.85, res: 0.3, spread: 0.7, velcurve: 'hard' }, ['chords', 'lead'], [21, 108], 'Close-miked grand for records: tight low end, clear top, a little string resonance and a wide stereo image.', ['acoustic', 'modern']);
add('Piano', 'piano.parlour', 'Parlour Upright', 'piano', { strings: 2, detune: 1.5, body: 0.3, decay: 0.65, bright: 0.55, inharm: 1.8, hammer: 0.14, spread: 0.3 }, ['chords'], [21, 108], 'A well-tuned home upright: shorter strings, a smaller soundboard and a boxier, more intimate sound.', ['acoustic', 'vintage']);
add('Piano', 'piano.digital', 'Digital Stage Piano', 'piano', { inharm: 0.35, noise: 0, body: 0.15, detune: 0.6, bright: 0.66, hammer: 0.13, decay: 0.8, spread: 0.5, velcurve: 'soft' }, ['chords', 'lead'], [21, 108], 'The even, clean character of a stage piano: almost harmonic strings, no mechanism noise, a soft velocity curve.', ['modern', 'pop']);
add('Piano', 'piano.ambient', 'Ambient Piano', 'piano', { felt: 0.5, decay: 1.6, bright: 0.4, res: 0.8, tone: -0.2, hammer: 0.07, spread: 1, pedal: 'hold', release: 1.5, 'fx.chorus.on': 1, 'fx.chorus.rate': 0.3, 'fx.chorus.depth': 0.35, 'fx.chorus.mix': 0.3, 'fx.reverb.on': 1, 'fx.reverb.type': 'hall', 'fx.reverb.decay': 4, 'fx.reverb.mix': 0.45 }, ['chords', 'pad'], [21, 108], 'Half-felted hammers, pedal held down and strings ringing in sympathy, in a long hall with slow chorus.', ['ambient', 'cinematic']);
add('Piano', 'piano.cinematic', 'Cinematic Piano', 'piano', { felt: 0.3, hammer: 0.06, inharm: 1.2, decay: 1.9, bright: 0.3, body: 0.9, tone: -0.45, res: 1, spread: 0.8, pedal: 'bar', 'fx.reverb.on': 1, 'fx.reverb.type': 'hall', 'fx.reverb.decay': 4.5, 'fx.reverb.predelay': 0.04, 'fx.reverb.mix': 0.4 }, ['chords', 'lead'], [21, 96], 'Dark, heavy and huge: soft hammers, full sympathetic resonance, re-pedalled every bar in a big hall.', ['cinematic', 'dark']);

// ------------------------------------------------------------------------------------------------ electric pianos
add('Electric piano', 'ep.tine', 'Tine EP', 'epiano', { model: 'rhodes', bell: 0.5, bark: 0.2 }, ['chords'], [28, 103], 'Tine and tone-bar electric piano.', ['soul']);
add('Electric piano', 'ep.bark', 'Tine EP Bark', 'epiano', { model: 'rhodes', bell: 0.65, bark: 0.75, tone: 0.2 }, ['chords', 'lead'], [28, 103], 'Played hard: the pickup growls on loud notes.', ['funk']);
add('Electric piano', 'ep.mellow', 'Mellow Tine', 'epiano', { model: 'rhodes', bell: 0.2, bark: 0, tone: -0.4, decay: 1.3 }, ['chords', 'pad'], [28, 103], 'Soft bell, long decay, for ballads and lo-fi.', ['soft']);
add('Electric piano', 'ep.reed', 'Reed EP', 'epiano', { model: 'wurli', bark: 0.5 }, ['chords'], [33, 96], 'Struck steel reed with a nasal edge.', ['vintage']);
add('Electric piano', 'ep.fm', 'FM EP', 'epiano', { model: 'fm', bell: 0.7 }, ['chords'], [28, 103], 'Glassy two-operator FM electric piano of 80s ballads.', ['80s']);
add('Electric piano', 'ep.dyno', 'Bright Dyno EP', 'epiano', { model: 'dyno', bell: 0.9, tone: 0.3 }, ['chords'], [28, 103], 'Tine piano with a boosted bell band.', ['bright']);
add('Electric piano', 'ep.suitcase', 'Suitcase Tine (auto-pan)', 'epiano', { model: 'rhodes', bell: 0.35, bark: 0.45, tone: -0.15, decay: 1.1, pedal: 'legato', 'fx.trem.on': 1, 'fx.trem.stereo': 1, 'fx.trem.rate': 4, 'fx.trem.depth': 0.6 }, ['chords'], [28, 103], 'Tine piano through the stereo vibrato of a suitcase amp: the sound swings between the speakers.', ['soul', 'rnb']);
add('Electric piano', 'ep.reedtrem', 'Reed EP Tremolo', 'epiano', { model: 'wurli', bark: 0.75, tone: 0.15, decay: 0.85, 'fx.trem.on': 1, 'fx.trem.rate': 5.5, 'fx.trem.depth': 0.5 }, ['chords'], [33, 96], 'Struck-reed piano played hard through its built-in amplitude tremolo.', ['vintage', 'pop']);

// ------------------------------------------------------------------------------------------------ keys
add('Keys', 'keys.harpsichord', 'Harpsichord 8+4', 'pluck', { body: 'harpsichord', octave: 0.7, bright: 0.8, pick: 0.9, decay: 0.9 }, ['chords', 'arp'], [29, 89], 'Quill-plucked strings with the 4-foot octave register.', ['baroque']);
add('Keys', 'keys.clav', 'Funky Clav', 'pluck', { body: 'clav', pickup: 0.12, bright: 0.9, pick: 0.9, mute: 0.2 }, ['chords', 'arp'], [29, 89], 'Hammered string with a bridge pickup, short and percussive.', ['funk']);
add('Keys', 'keys.clavmute', 'Clav Muted', 'pluck', { body: 'clav', mute: 0.6, pickup: 0.3, bright: 0.6, level: 1.6 }, ['chords'], [29, 89], 'Damped clav for tight rhythmic parts.', ['funk']);
add('Keys', 'keys.synthpiano', 'Synth Piano', 'synth', { 'osc1.wave': 'pianoish', 'osc2.wave': 'triangle', 'osc2.oct': 1, 'osc2.level': 0.25, 'filter.type': 'lp12', 'filter.cutoff': 1400, 'filter.env': 2.5, 'env2.d': 0.6, 'env2.s': 0.1, 'env1.a': 0.002, 'env1.d': 1.6, 'env1.s': 0, 'env1.r': 0.4, 'amp.vel': 0.8, poly: 16, level: 0.32, 'fx.chorus.on': 1, 'fx.chorus.mix': 0.35 }, ['chords', 'arp'], [28, 103], 'A piano-like decaying synth tone with a velocity-sensitive filter, the 80s and 90s synth piano.', ['80s', 'pop']);

// ------------------------------------------------------------------------------------------------ organs (drawbars 16', 5 1/3', 8', 4', 2 2/3', 2', 1 3/5', 1 1/3', 1')
const bars = (s: string): P => Object.fromEntries([...s].map((c, i) => [`db${i + 1}`, Number(c)]));
add('Organ', 'organ.jazz', 'Jazz Organ 888', 'organ', { ...bars('888000000'), perc: 3, 'perc.decay': 0.2, click: 0.4, vib: 0.5 }, ['chords', 'lead'], [36, 96], 'First three drawbars with third-harmonic percussion and key click.', ['jazz']);
add('Organ', 'organ.full', 'Full Drawbars', 'organ', { ...bars('888888888'), click: 0.5, vib: 0.4, level: 0.15 }, ['chords'], [36, 96], 'All drawbars out: the loudest tonewheel registration.', ['rock']);
add('Organ', 'organ.gospel', 'Gospel Organ', 'organ', { ...bars('868000008'), perc: 2, 'perc.decay': 0.35, click: 0.6, vib: 0.7 }, ['chords'], [36, 96], 'Bright top drawbar over the foundation, second-harmonic percussion.', ['gospel']);
add('Organ', 'organ.mellow', 'Mellow Flute Organ', 'organ', { ...bars('008600000'), click: 0.15, vib: 0.3 }, ['chords', 'pad'], [36, 96], 'Soft 8-foot and 4-foot flutes.', ['soft']);
add('Organ', 'organ.rock', 'Rock Organ', 'organ', { ...bars('888864000'), perc: 2, 'perc.decay': 0.15, click: 0.8, vib: 0.2 }, ['chords'], [36, 96], 'Aggressive click and upper harmonics.', ['rock']);
add('Organ', 'organ.pipe', 'Church Pipe Organ', 'organ', { ...bars('848606004'), chiff: 0.5, click: 0, attack: 0.06, release: 0.5 }, ['chords', 'pad'], [24, 96], 'Principal chorus with pipe chiff and a slow release.', ['classical']);
add('Organ', 'organ.rotary', 'Rotary Drawbar Organ', 'organ', { ...bars('888600000'), perc: 3, 'perc.decay': 0.25, click: 0.5, vib: 0.2, 'fx.drive.on': 1, 'fx.drive.gain': 0.25, 'fx.drive.tone': 0.4, 'fx.rotary.on': 1, 'fx.rotary.speed': 'fast' }, ['chords', 'lead'], [36, 96], 'Tonewheel organ through a slightly overdriven rotating-speaker cabinet on its fast setting.', ['rock', 'gospel']);

// ------------------------------------------------------------------------------------------------ mallets
add('Mallets', 'mallet.marimba', 'Marimba', 'mallet', { model: 'marimba' }, ['arp', 'lead'], [45, 96], 'Rosewood bars with tuned resonators.', ['wood']);
add('Mallets', 'mallet.softmarimba', 'Soft Marimba', 'mallet', { model: 'marimba', hard: 0.2, tone: -0.3 }, ['arp', 'chords'], [45, 96], 'Yarn mallets: round and dark.', ['soft']);
add('Mallets', 'mallet.xylophone', 'Xylophone', 'mallet', { model: 'xylophone', hard: 0.8 }, ['lead', 'arp'], [65, 108], 'Hard mallets on short bars.', ['bright']);
add('Mallets', 'mallet.vibes', 'Vibraphone', 'mallet', { model: 'vibes', release: 0.5, level: 0.55 }, ['chords', 'lead'], [53, 89], 'Aluminium bars with motor tremolo; damped on release.', ['jazz']);
add('Mallets', 'mallet.glock', 'Glockenspiel', 'mallet', { model: 'glock' }, ['lead', 'arp'], [79, 108], 'Steel bars, bell-like and piercing.', ['bright', 'inharmonic']);
add('Mallets', 'mallet.celesta', 'Celesta', 'mallet', { model: 'celesta' }, ['arp', 'lead'], [60, 108], 'Hammered steel plates over wooden resonators.', ['magical']);
add('Mallets', 'mallet.kalimba', 'Kalimba', 'mallet', { model: 'kalimba' }, ['arp'], [55, 91], 'Plucked metal tines on a box.', ['world']);
add('Mallets', 'mallet.musicbox', 'Music Box', 'mallet', { model: 'musicbox' }, ['arp', 'lead'], [60, 100], 'Comb teeth plucked by a pinned cylinder.', ['magical']);
add('Mallets', 'mallet.steelpan', 'Steel Pan', 'mallet', { model: 'steelpan' }, ['lead', 'arp'], [55, 89], 'Hammered oil-drum notes with beating partials.', ['world']);
add('Mallets', 'mallet.tubular', 'Tubular Bells', 'mallet', { model: 'tubular' }, ['lead'], [60, 77], 'Long brass tubes struck with rawhide hammers.', ['orchestral', 'inharmonic']);
add('Mallets', 'mallet.bell', 'Temple Bell', 'mallet', { model: 'bell' }, ['perc', 'lead'], [48, 84], 'Cast bronze bell with its hum, prime and tierce partials.', ['indian', 'temple', 'inharmonic']);
add('Mallets', 'mallet.bowl', 'Singing Bowl', 'mallet', { model: 'bowl', hard: 0.3, level: 0.45 }, ['drone', 'perc'], [48, 79], 'Struck metal bowl with slow beating.', ['ambient', 'inharmonic']);

// ------------------------------------------------------------------------------------------------ synth leads
add('Synth lead', 'lead.saw', 'Saw Lead', 'synth', { 'osc1.wave': 'saw', 'osc2.wave': 'saw', 'osc2.fine': 8, 'osc2.level': 0.8, 'filter.type': 'lp24', 'filter.cutoff': 3500, 'filter.res': 2, 'filter.env': 0.8, 'env2.d': 0.3, 'env2.s': 0.3, glide: 0.03, mono: 1, level: 0.22 }, ['lead'], [48, 96], 'Two detuned saws through a resonant four-pole filter, mono with glide.', ['edm', 'pop']);
add('Synth lead', 'lead.square', 'Square Lead', 'synth', { 'osc1.wave': 'square', 'osc2.wave': 'off', 'filter.type': 'lp12', 'filter.cutoff': 2800, 'filter.res': 1, 'm1.src': 'lfo1', 'm1.dst': 'pitch', 'm1.amt': 0.12, 'lfo1.rate': 5.5, 'lfo1.delay': 0.3, mono: 1, level: 0.2 }, ['lead'], [48, 96], 'Hollow square wave with delayed vibrato.', ['retro']);
add('Synth lead', 'lead.pulse', 'Pulse Lead', 'synth', { 'osc1.wave': 'pulse25', 'osc2.wave': 'pulse12', 'osc2.oct': 1, 'osc2.level': 0.4, 'filter.type': 'lp24', 'filter.cutoff': 4000, 'filter.res': 1.5, mono: 1, glide: 0.02, level: 0.28 }, ['lead'], [48, 96], 'Narrow pulses an octave apart: nasal and bright.', ['retro']);
add('Synth lead', 'lead.supersaw', 'Supersaw Lead', 'synth', { 'osc1.wave': 'saw', 'osc1.uni': 7, 'osc1.det': 18, 'osc1.spread': 0.8, 'osc2.wave': 'off', 'filter.type': 'lp24', 'filter.cutoff': 5000, 'filter.res': 0.8, poly: 8, level: 0.3 }, ['lead', 'chords'], [48, 96], 'Seven-voice unison saw spread across the stereo field.', ['edm', 'trance']);
add('Synth lead', 'lead.whistle', 'Sine Whistle Lead', 'synth', { 'osc1.wave': 'sine', 'osc2.wave': 'triangle', 'osc2.oct': 1, 'osc2.level': 0.3, 'filter.type': 'off', 'env1.a': 0.02, 'm1.src': 'lfo1', 'm1.dst': 'pitch', 'm1.amt': 0.15, 'lfo1.rate': 5.2, 'lfo1.delay': 0.4, mono: 1, glide: 0.05, level: 0.26 }, ['lead'], [60, 100], 'Pure tone with a sung-style vibrato, good for melody lines with gamaka.', ['soft']);
add('Synth lead', 'lead.fmbell', 'FM Bell Lead', 'synth', { 'osc1.wave': 'sine', 'osc2.wave': 'off', 'fm.ratio': 3.5, 'fm.index': 2.5, 'fm.decay': 0.4, 'filter.type': 'off', 'env1.d': 0.9, 'env1.s': 0.4, level: 0.24 }, ['lead', 'arp'], [55, 100], 'Inharmonic FM ratio: struck metallic attack settling into a soft tone.', ['digital', 'inharmonic']);
add('Synth lead', 'lead.vocal', 'Wavetable Vocal Lead', 'synth', { 'osc1.wave': 'wt:vocal', 'wt.pos': 0.3, 'osc2.wave': 'off', 'm1.src': 'lfo1', 'm1.dst': 'wt', 'm1.amt': 0.35, 'lfo1.rate': 0.6, 'filter.type': 'lp24', 'filter.cutoff': 4500, mono: 1, glide: 0.04, level: 0.24 }, ['lead'], [52, 91], 'Formant wavetable sweeping between vowels (a synthetic timbre, not singing).', ['vocal', 'modern']);
add('Synth lead', 'lead.acid', 'Acid Lead', 'synth', { 'osc1.wave': 'saw', 'osc2.wave': 'off', 'filter.type': 'lp24', 'filter.cutoff': 600, 'filter.res': 9, 'filter.env': 3.2, 'env2.d': 0.18, 'env2.s': 0, drive: 0.4, mono: 1, glide: 0.06, level: 0.2 }, ['lead', 'bass'], [36, 84], 'Squelchy resonant filter with envelope and slide.', ['techno']);
add('Synth lead', 'lead.brass', 'Synth Brass', 'synth', { 'osc1.wave': 'saw', 'osc1.uni': 3, 'osc1.det': 9, 'osc2.wave': 'saw', 'osc2.fine': -7, 'osc2.level': 0.7, 'filter.type': 'lp24', 'filter.cutoff': 900, 'filter.res': 1.2, 'filter.env': 2.2, 'env2.a': 0.06, 'env2.d': 0.5, 'env2.s': 0.45, 'env1.a': 0.03, 'env1.s': 0.85, 'env1.r': 0.3, poly: 8, level: 0.2, 'fx.chorus.on': 1, 'fx.chorus.mix': 0.25 }, ['chords', 'counter'], [41, 89], 'Detuned saws with a filter that swells open on every note, the classic polysynth brass section.', ['80s', 'pop', 'film']);

// ------------------------------------------------------------------------------------------------ synth pads
add('Synth pad', 'pad.analog', 'Warm Analog Pad', 'synth', { 'osc1.wave': 'saw', 'osc1.uni': 3, 'osc1.det': 10, 'osc2.wave': 'saw', 'osc2.oct': -1, 'osc2.level': 0.4, 'filter.type': 'lp24', 'filter.cutoff': 1800, 'filter.res': 0.8, 'env1.a': 0.8, 'env1.s': 0.9, 'env1.r': 1.2, 'm1.src': 'lfo1', 'm1.dst': 'cutoff', 'm1.amt': 0.25, 'lfo1.rate': 0.2, level: 0.16 }, ['pad', 'chords'], [36, 84], 'Slow-breathing filtered saws.', ['warm']);
add('Synth pad', 'pad.strings', 'String Machine', 'synth', { 'osc1.wave': 'saw', 'osc1.uni': 5, 'osc1.det': 14, 'osc1.spread': 0.7, 'osc2.wave': 'off', 'filter.type': 'lp12', 'filter.cutoff': 3500, 'env1.a': 0.3, 'env1.s': 0.95, 'env1.r': 0.8, 'm1.src': 'lfo1', 'm1.dst': 'pitch', 'm1.amt': 0.08, 'lfo1.rate': 5, level: 0.22 }, ['pad', 'chords'], [36, 91], 'Divide-down string ensemble with chorus-like unison.', ['vintage']);
add('Synth pad', 'pad.glass', 'Glass Pad', 'synth', { 'osc1.wave': 'wt:glass', 'wt.pos': 0.2, 'osc2.wave': 'off', 'm1.src': 'lfo1', 'm1.dst': 'wt', 'm1.amt': 0.5, 'lfo1.rate': 0.15, 'env1.a': 1.2, 'env1.s': 0.9, 'env1.r': 2, 'filter.type': 'lp12', 'filter.cutoff': 7000, level: 0.18 }, ['pad'], [48, 96], 'Bell-like wavetable slowly changing colour.', ['ambient']);
add('Synth pad', 'pad.choir', 'Choir Pad', 'synth', { 'osc1.wave': 'wt:choir', 'osc1.uni': 3, 'osc1.det': 8, 'wt.pos': 0.5, 'osc2.wave': 'off', 'filter.type': 'lp24', 'filter.cutoff': 3000, 'env1.a': 0.9, 'env1.s': 0.9, 'env1.r': 1.4, level: 0.17 }, ['pad'], [43, 84], 'Vowel-formant wavetable ensemble (synthetic, not a sung choir).', ['vocal']);
add('Synth pad', 'pad.drone', 'Dark Drone Pad', 'synth', { 'osc1.wave': 'saw', 'osc2.wave': 'square', 'osc2.oct': -1, 'osc2.level': 0.7, 'filter.type': 'lp24', 'filter.cutoff': 700, 'filter.res': 2, 'm1.src': 'lfo1', 'm1.dst': 'cutoff', 'm1.amt': 0.6, 'lfo1.rate': 0.08, 'env1.a': 2, 'env1.s': 1, 'env1.r': 3, level: 0.17 }, ['pad', 'drone'], [24, 72], 'Low, slowly opening filter for tension and film cues.', ['cinematic', 'dark']);
add('Synth pad', 'pad.pwm', 'PWM Pad', 'synth', { 'osc1.wave': 'wt:pwm', 'osc2.wave': 'off', 'm1.src': 'lfo1', 'm1.dst': 'wt', 'm1.amt': 0.45, 'lfo1.rate': 0.4, 'filter.type': 'lp24', 'filter.cutoff': 2500, 'env1.a': 0.5, 'env1.s': 0.9, 'env1.r': 1, level: 0.17 }, ['pad', 'chords'], [36, 91], 'Pulse-width modulation shimmer.', ['80s']);
add('Synth pad', 'pad.shimmer', 'Digital Shimmer', 'synth', { 'osc1.wave': 'wt:digital', 'osc2.wave': 'sine', 'osc2.oct': 2, 'osc2.level': 0.3, 'm1.src': 'lfo2', 'm1.dst': 'wt', 'm1.amt': 0.4, 'lfo2.rate': 0.25, 'filter.type': 'hp12', 'filter.cutoff': 300, 'env1.a': 1, 'env1.s': 0.85, 'env1.r': 1.6, level: 0.24 }, ['pad'], [48, 96], 'Thin, sparkling digital tones with a high octave.', ['ambient']);
add('Synth pad', 'pad.growl', 'Evolving Growl Pad', 'synth', { 'osc1.wave': 'wt:growl', 'osc2.wave': 'off', 'm1.src': 'env2', 'm1.dst': 'wt', 'm1.amt': 0.8, 'env2.a': 3, 'env2.s': 1, 'filter.type': 'lp24', 'filter.cutoff': 2000, 'env1.a': 1.5, 'env1.s': 1, 'env1.r': 2, level: 0.25 }, ['pad'], [36, 84], 'Formant peak travelling upward over three seconds.', ['cinematic']);
add('Synth pad', 'pad.texture', 'Ambient Texture', 'synth', { 'osc1.wave': 'wt:glass', 'osc2.wave': 'wt:choir', 'osc2.oct': 1, 'osc2.level': 0.35, 'm1.src': 'lfo1', 'm1.dst': 'wt', 'm1.amt': 0.5, 'lfo1.rate': 0.09, 'm2.src': 'lfo2', 'm2.dst': 'pan', 'm2.amt': 0.4, 'lfo2.rate': 0.13, 'filter.type': 'lp12', 'filter.cutoff': 3200, 'env1.a': 2.5, 'env1.s': 1, 'env1.r': 3, level: 0.2, 'fx.delay.on': 1, 'fx.delay.mode': 'pingpong', 'fx.delay.sync': 0.75, 'fx.delay.feedback': 0.5, 'fx.delay.mix': 0.3, 'fx.reverb.on': 1, 'fx.reverb.type': 'hall', 'fx.reverb.decay': 6, 'fx.reverb.mix': 0.5 }, ['pad', 'drone'], [36, 84], 'Slowly morphing glass and choir wavetables drifting across the stereo field into ping-pong echoes and a long hall.', ['ambient', 'cinematic']);
add('Synth pad', 'pad.stepmod', 'Step-Mod Pad', 'synth', { 'osc1.wave': 'saw', 'osc1.uni': 3, 'osc1.det': 12, 'osc2.wave': 'square', 'osc2.oct': -1, 'osc2.level': 0.4, 'filter.type': 'lp24', 'filter.cutoff': 700, 'filter.res': 4, 'm1.src': 'seq', 'm1.dst': 'cutoff', 'm1.amt': 2.2, 'seq.rate': 0.25, 'seq.glide': 0.25, 'seq.1': 1, 'seq.2': 0.2, 'seq.3': 0.6, 'seq.4': -0.3, 'seq.5': 0.9, 'seq.6': 0, 'seq.7': 0.5, 'seq.8': -0.6, 'env1.a': 0.15, 'env1.s': 0.9, 'env1.r': 0.6, level: 0.17 }, ['pad', 'chords'], [36, 84], 'A held chord whose filter steps through an eight-step pattern in sixteenths, locked to the song tempo.', ['edm', 'retro']);

// ------------------------------------------------------------------------------------------------ synth basses
add('Synth bass', 'bass.sub', 'Sub Bass', 'synth', { 'osc1.wave': 'sine', 'osc2.wave': 'off', 'filter.type': 'off', 'env1.a': 0.005, 'env1.d': 0.3, 'env1.s': 1, 'env1.r': 0.15, mono: 1, level: 0.34 }, ['bass'], [24, 55], 'Pure low sine for modern pop and film.', ['sub']);
add('Synth bass', 'bass.analog', 'Analog Bass', 'synth', { 'osc1.wave': 'saw', 'osc2.wave': 'square', 'osc2.oct': -1, 'osc2.level': 0.5, 'filter.type': 'lp24', 'filter.cutoff': 900, 'filter.res': 2, 'filter.env': 1.5, 'env2.d': 0.25, 'env2.s': 0.2, mono: 1, level: 0.24 }, ['bass'], [28, 60], 'Saw and sub-octave square with a plucky filter envelope.', ['funk']);
add('Synth bass', 'bass.reese', 'Reese Bass', 'synth', { 'osc1.wave': 'saw', 'osc1.uni': 2, 'osc1.det': 25, 'osc2.wave': 'saw', 'osc2.fine': -15, 'osc2.level': 0.7, 'filter.type': 'lp24', 'filter.cutoff': 1200, drive: 0.3, mono: 1, level: 0.2 }, ['bass'], [24, 55], 'Wide detuned saws that phase against each other.', ['dnb']);
add('Synth bass', 'bass.pluck', 'Pluck Bass', 'synth', { 'osc1.wave': 'square', 'osc2.wave': 'off', 'filter.type': 'lp24', 'filter.cutoff': 500, 'filter.res': 3, 'filter.env': 2.5, 'env2.d': 0.12, 'env2.s': 0, 'env1.d': 0.4, 'env1.s': 0.4, mono: 1, level: 0.26 }, ['bass'], [28, 60], 'Short filter blip on a square wave.', ['pop']);
add('Synth bass', 'bass.808', '808 Glide Bass', 'synth', { 'osc1.wave': 'sine', 'osc2.wave': 'off', 'filter.type': 'off', drive: 0.6, glide: 0.08, mono: 1, 'env1.d': 1.2, 'env1.s': 0.6, 'env1.r': 0.3, level: 0.3 }, ['bass'], [24, 55], 'Driven sine with long decay and slides, for trap and modern Tamil beats.', ['trap']);
add('Synth bass', 'bass.fm', 'FM Bass', 'synth', { 'osc1.wave': 'sine', 'osc2.wave': 'off', 'fm.ratio': 1, 'fm.index': 3, 'fm.decay': 0.25, 'fm.sustain': 0.2, 'filter.type': 'off', mono: 1, level: 0.26 }, ['bass'], [28, 60], 'Two-operator bass with a bright attack.', ['80s']);
add('Synth bass', 'bass.logdrum', 'Log Drum Bass', 'synth', { 'osc1.wave': 'sine', 'osc2.wave': 'off', 'fm.ratio': 1.5, 'fm.index': 2.2, 'fm.decay': 0.05, 'fm.sustain': 0, 'filter.type': 'lp12', 'filter.cutoff': 1600, drive: 0.35, mono: 1, 'env1.a': 0.001, 'env1.d': 0.42, 'env1.s': 0, 'env1.r': 0.12, level: 0.3 }, ['bass'], [28, 60], 'A pitched, woody knock with a short boom: the amapiano log drum.', ['house']);
add('Synth bass', 'bass.wobble', 'Wobble Bass', 'synth', { 'osc1.wave': 'saw', 'osc2.wave': 'square', 'osc2.level': 0.6, 'filter.type': 'lp24', 'filter.cutoff': 400, 'filter.res': 6, 'm1.src': 'lfo1', 'm1.dst': 'cutoff', 'm1.amt': 2.5, 'lfo1.sync': 0.5, mono: 1, level: 0.2 }, ['bass'], [24, 55], 'Filter swept by a tempo-synced LFO (eighth notes).', ['dubstep']);

// ------------------------------------------------------------------------------------------------ synth plucks and arps
add('Synth pluck', 'pluck.bright', 'Bright Pluck', 'synth', { 'osc1.wave': 'saw', 'osc2.wave': 'square', 'osc2.semi': 12, 'osc2.level': 0.3, 'filter.type': 'lp24', 'filter.cutoff': 1200, 'filter.env': 3, 'env2.d': 0.2, 'env2.s': 0, 'env1.d': 0.35, 'env1.s': 0, 'env1.r': 0.2, level: 0.6 }, ['arp', 'chords'], [48, 96], 'Snappy filter pluck for arpeggios.', ['edm']);
add('Synth pluck', 'pluck.bell', 'Bell Pluck', 'synth', { 'osc1.wave': 'sine', 'osc2.wave': 'off', 'fm.ratio': 4, 'fm.index': 4, 'fm.decay': 0.15, 'filter.type': 'off', 'env1.d': 0.8, 'env1.s': 0, 'env1.r': 0.4, level: 0.24 }, ['arp'], [55, 100], 'Short FM bell.', ['digital']);
add('Synth pluck', 'pluck.muted', 'Muted Pluck', 'synth', { 'osc1.wave': 'triangle', 'osc2.wave': 'off', 'filter.type': 'lp12', 'filter.cutoff': 900, 'filter.env': 1.5, 'env2.d': 0.1, 'env2.s': 0, 'env1.d': 0.2, 'env1.s': 0, 'env1.r': 0.1, level: 0.8 }, ['arp'], [48, 91], 'Soft, dead pluck for busy patterns.', ['lofi']);
add('Synth pluck', 'pluck.stab', 'Supersaw Stab', 'synth', { 'osc1.wave': 'saw', 'osc1.uni': 7, 'osc1.det': 22, 'osc1.spread': 0.6, 'osc2.wave': 'off', 'filter.type': 'lp24', 'filter.cutoff': 3000, 'filter.env': 1.5, 'env2.d': 0.25, 'env2.s': 0.3, 'env1.d': 0.3, 'env1.s': 0.4, 'env1.r': 0.15, poly: 12, level: 0.32 }, ['chords'], [48, 91], 'Big chord stabs for drops and kuthu-EDM hooks.', ['edm']);
add('Synth pluck', 'pluck.chip', 'Chiptune Arp', 'synth', { 'osc1.wave': 'pulse12', 'osc2.wave': 'off', 'filter.type': 'off', 'env1.a': 0.001, 'env1.d': 0.08, 'env1.s': 0.6, 'env1.r': 0.05, level: 0.45 }, ['arp', 'lead'], [48, 96], 'Narrow pulse with no filter, like old game consoles.', ['retro']);
add('Synth pluck', 'pluck.arp', 'Arp Pluck', 'synth', { 'osc1.wave': 'square', 'osc2.wave': 'saw', 'osc2.fine': 10, 'osc2.level': 0.5, 'filter.type': 'lp24', 'filter.cutoff': 1600, 'filter.res': 2.5, 'filter.env': 2.5, 'env2.d': 0.15, 'env2.s': 0, 'env1.d': 0.25, 'env1.s': 0.1, 'env1.r': 0.15, level: 0.4, 'arp.mode': 'updown', 'arp.rate': 0.25, 'arp.oct': 2, 'arp.gate': 0.6, 'fx.delay.on': 1, 'fx.delay.sync': 0.75, 'fx.delay.feedback': 0.35, 'fx.delay.mix': 0.25 }, ['arp', 'chords'], [48, 84], 'Hold a chord and it plays itself: up and down over two octaves in sixteenths, with dotted-eighth echoes.', ['edm', 'pop']);

// ------------------------------------------------------------------------------------------------ synth FX
add('Synth FX', 'fx.sweep', 'Rising Noise Sweep', 'synth', { 'osc1.wave': 'off', 'osc2.wave': 'off', 'noise.level': 1, 'noise.color': 12000, 'filter.type': 'bp', 'filter.cutoff': 400, 'filter.res': 4, 'm1.src': 'env2', 'm1.dst': 'cutoff', 'm1.amt': 4, 'env2.a': 4, 'env2.s': 1, 'env1.a': 2, 'env1.s': 1, 'env1.r': 0.5, level: 0.55 }, ['fx'], [48, 72], 'Band-passed noise rising over four seconds into a section change.', ['transition']);
add('Synth FX', 'fx.space', 'Space Drone', 'synth', { 'osc1.wave': 'wt:glass', 'osc2.wave': 'wt:digital', 'osc2.oct': -1, 'osc2.level': 0.6, 'm1.src': 'lfo1', 'm1.dst': 'pitch', 'm1.amt': 0.3, 'lfo1.rate': 0.1, 'm2.src': 'lfo2', 'm2.dst': 'wt', 'm2.amt': 0.6, 'lfo2.rate': 0.07, 'env1.a': 3, 'env1.s': 1, 'env1.r': 4, 'filter.type': 'lp12', 'filter.cutoff': 5000, level: 0.15 }, ['drone', 'fx'], [36, 72], 'Slowly drifting pitch and colour.', ['ambient']);
add('Synth FX', 'fx.wash', 'Noise Wash', 'synth', { 'osc1.wave': 'off', 'osc2.wave': 'off', 'noise.level': 0.7, 'noise.color': 3000, 'filter.type': 'lp12', 'filter.cutoff': 2500, 'm1.src': 'lfo1', 'm1.dst': 'cutoff', 'm1.amt': 0.8, 'lfo1.rate': 0.1, 'env1.a': 2, 'env1.s': 1, 'env1.r': 3, level: 0.3 }, ['fx'], [48, 72], 'Wind-like filtered noise bed.', ['ambient']);
add('Synth FX', 'fx.impact', 'Cinematic Impact', 'synth', { 'osc1.wave': 'sine', 'osc1.oct': -1, 'osc2.wave': 'off', 'noise.level': 0.6, 'noise.color': 6000, 'filter.type': 'lp12', 'filter.cutoff': 9000, 'filter.env': -3, 'env2.a': 0.001, 'env2.d': 0.8, 'env2.s': 0, 'm1.src': 'env2', 'm1.dst': 'pitch', 'm1.amt': 8, 'env1.a': 0.001, 'env1.d': 2.5, 'env1.s': 0, 'env1.r': 1.5, drive: 0.4, level: 0.3, 'fx.reverb.on': 1, 'fx.reverb.type': 'hall', 'fx.reverb.decay': 5, 'fx.reverb.mix': 0.4 }, ['fx'], [24, 60], 'A low boom with a noise crack and a pitch drop, in a big hall: hits for trailers and section changes.', ['cinematic', 'inharmonic']);
add('Synth FX', 'fx.downlifter', 'Downlifter', 'synth', { 'osc1.wave': 'off', 'osc2.wave': 'off', 'noise.level': 1, 'noise.color': 14000, 'filter.type': 'bp', 'filter.cutoff': 300, 'filter.res': 3, 'filter.key': 0, 'filter.vel': 0, 'filter.env': 4.5, 'env2.a': 0.005, 'env2.d': 3, 'env2.s': 0, 'env1.a': 0.01, 'env1.d': 3.5, 'env1.s': 0, 'env1.r': 0.5, level: 0.9, 'fx.reverb.on': 1, 'fx.reverb.type': 'plate', 'fx.reverb.decay': 3, 'fx.reverb.mix': 0.35 }, ['fx'], [48, 72], 'Band-passed noise falling over three seconds: the transition out of a build-up or drop.', ['edm', 'cinematic']);

// ------------------------------------------------------------------------------------------------ guitars
add('Guitar', 'gtr.steel', 'Steel Acoustic', 'pluck', { body: 'steel', pos: 0.18, pick: 0.6, voicing: 'standard', strum: 'auto', 'strum.speed': 28 }, ['chords', 'arp'], [40, 88], 'Flat-top steel-string guitar played with a pick.', ['acoustic']);
add('Guitar', 'gtr.finger', 'Fingerstyle Steel', 'pluck', { body: 'steel', pick: 0.3, pos: 0.25, bright: 0.5, noise: 0.3, voicing: 'standard', strum: 'down', 'strum.speed': 14 }, ['arp', 'chords'], [40, 88], 'Fingertips: softer attack, more body.', ['acoustic']);
add('Guitar', 'gtr.12', '12-String', 'pluck', { body: 'steel', octave: 0.8, strings: 2, detune: 4, pick: 0.65, voicing: 'standard', strum: 'auto', 'strum.speed': 34 }, ['chords'], [40, 88], 'Paired courses with octave strings: shimmering strums.', ['acoustic', 'folk']);
add('Guitar', 'gtr.nylon', 'Nylon Classical', 'pluck', { body: 'nylon', pick: 0.35, bright: 0.45, pos: 0.22, voicing: 'standard', strum: 'down', 'strum.speed': 24 }, ['arp', 'lead', 'chords'], [40, 84], 'Gut/nylon strings and a cedar-top body.', ['classical']);
add('Guitar', 'gtr.clean', 'Clean Electric', 'pluck', { body: 'electric', pickup: 0.15, bright: 0.65, voicing: 'standard', strum: 'auto', 'strum.speed': 22 }, ['chords', 'arp', 'lead'], [40, 88], 'Single-coil bridge pickup, clean amp.', ['pop']);
add('Guitar', 'gtr.jazz', 'Jazz Archtop', 'pluck', { body: 'jazz', pickup: 0.3, bright: 0.4, pick: 0.45, strum: 'down', 'strum.speed': 14 }, ['chords', 'lead'], [40, 84], 'Neck humbucker on a hollow body: warm and round.', ['jazz']);
add('Guitar', 'gtr.muted', 'Muted Electric', 'pluck', { body: 'electric', mute: 0.55, pickup: 0.2, voicing: 'standard', strum: 'auto', 'strum.speed': 16 }, ['arp'], [40, 76], 'Palm-muted single notes for rhythmic riffs.', ['funk', 'rock']);
add('Guitar', 'gtr.banjo', 'Banjo', 'pluck', { body: 'banjo', bright: 0.8, pick: 0.9, level: 1.6, voicing: 'banjo', strum: 'auto', 'strum.speed': 20 }, ['arp'], [48, 84], 'Drum-head body: bright, quick decay.', ['folk']);
// 2.0 guitar studio: amp and pedalboard, power chords, picking patterns, voice leading
add('Guitar', 'gtr.crunch', 'Crunch Electric', 'pluck', { body: 'electric', pickup: 0.1, bright: 0.72, pick: 0.8, voicing: 'standard', strum: 'auto', 'strum.speed': 18, 'voice.lead': 1, 'fx.amp.on': 1, 'fx.amp.model': 'crunch', 'fx.amp.gain': 0.55, 'fx.cab.on': 1, 'fx.cab.type': '2x12', 'fx.reverb.on': 1, 'fx.reverb.type': 'spring', 'fx.reverb.decay': 1.5, 'fx.reverb.mix': 0.15 }, ['chords', 'lead'], [40, 88], 'Bridge pickup into an amp on the edge of breakup, with spring reverb: classic rock and indie rhythm.', ['rock', 'indie']);
add('Guitar', 'gtr.rhythm', 'Distorted Power Chords', 'pluck', { body: 'electric', pickup: 0.07, bright: 0.78, pick: 1, decay: 1.2, voicing: 'standard', 'chord.style': 'power', strum: 'down', 'strum.speed': 10, 'fx.drive.on': 1, 'fx.drive.type': 'distortion', 'fx.drive.gain': 0.55, 'fx.amp.on': 1, 'fx.amp.model': 'lead', 'fx.amp.gain': 0.45, 'fx.amp.mid': 0.35, 'fx.cab.on': 1, 'fx.cab.type': '4x12' }, ['chords'], [40, 76], 'Chords become root-fifth-octave power chords on the low strings, through distortion and a 4x12: rock and metal rhythm.', ['rock']);
add('Guitar', 'gtr.lead', 'Lead Electric', 'pluck', { body: 'electric', pickup: 0.33, bright: 0.58, decay: 1.6, pick: 0.7, 'fx.comp.on': 1, 'fx.comp.sustain': 0.6, 'fx.drive.on': 1, 'fx.drive.gain': 0.6, 'fx.amp.on': 1, 'fx.amp.model': 'lead', 'fx.amp.gain': 0.6, 'fx.cab.on': 1, 'fx.cab.type': '4x12', 'fx.delay.on': 1, 'fx.delay.sync': 0.75, 'fx.delay.feedback': 0.35, 'fx.delay.mix': 0.22, 'fx.reverb.on': 1, 'fx.reverb.type': 'plate', 'fx.reverb.mix': 0.18 }, ['lead'], [52, 91], 'Neck pickup, compressor and overdrive into a lead amp, with dotted-eighth delay and plate: singing solo lines.', ['rock', 'film']);
add('Guitar', 'gtr.funk', 'Funk Wah Guitar', 'pluck', { body: 'electric', pickup: 0.12, bright: 0.82, mute: 0.3, pick: 0.85, voicing: 'standard', strum: 'auto', 'strum.speed': 8, 'fx.comp.on': 1, 'fx.comp.sustain': 0.6, 'fx.wah.on': 1, 'fx.wah.sens': 0.7, 'fx.wah.q': 6, 'fx.amp.on': 1, 'fx.amp.model': 'clean', 'fx.amp.gain': 0.35, 'fx.cab.on': 1, 'fx.cab.type': '1x12' }, ['chords', 'arp'], [40, 88], 'Half-muted strums through a compressor and an auto-wah that opens with every stroke.', ['funk', 'rnb']);
add('Guitar', 'gtr.ambient', 'Ambient Swell Guitar', 'pluck', { body: 'electric', pickup: 0.42, bright: 0.35, pick: 0.25, decay: 1.9, noise: 0.05, 'fx.comp.on': 1, 'fx.comp.attack': 0.06, 'fx.chorus.on': 1, 'fx.chorus.depth': 0.4, 'fx.chorus.mix': 0.35, 'fx.delay.on': 1, 'fx.delay.mode': 'pingpong', 'fx.delay.sync': 0.75, 'fx.delay.feedback': 0.55, 'fx.delay.mix': 0.35, 'fx.reverb.on': 1, 'fx.reverb.type': 'hall', 'fx.reverb.decay': 5, 'fx.reverb.mix': 0.45 }, ['pad', 'lead', 'arp'], [40, 88], 'Soft neck-pickup notes washed in chorus, long ping-pong echoes and a big hall, for atmospheric parts.', ['ambient', 'cinematic']);
add('Guitar', 'gtr.fingerpick', 'Fingerpicked Acoustic', 'pluck', { body: 'steel', pick: 0.15, pos: 0.38, bright: 0.38, noise: 0.5, decay: 1.25, voicing: 'standard', strum: 'travis', 'pick.div': 0.5, 'voice.lead': 1 }, ['arp', 'chords'], [40, 88], 'Chords are finger-picked as a Travis pattern (alternating thumb bass, fingers on top), with smooth chord changes.', ['acoustic', 'folk']);
add('Guitar', 'gtr.slide', 'Slide Guitar (open G)', 'pluck', { body: 'steel', bright: 0.85, pos: 0.1, pick: 0.75, decay: 1.3, buzz: 0.08, voicing: 'openg', strum: 'down', 'strum.speed': 20, art: 'slide' }, ['lead', 'counter'], [38, 86], 'Bright steel strings in open G, the slide players\' tuning: every note slides in from the one before.', ['blues', 'folk']);

// ------------------------------------------------------------------------------------------------ basses
add('Bass', 'ebass.finger', 'Finger Bass', 'pluck', { body: 'bass', pick: 0.4, pickup: 0.25, bright: 0.45 }, ['bass'], [28, 60], 'Electric bass played with the fingers.', ['pop', 'funk']);
add('Bass', 'ebass.pick', 'Pick Bass', 'pluck', { body: 'bass', pick: 0.9, bright: 0.7, pickup: 0.15, noise: 0.35 }, ['bass'], [28, 60], 'Played with a pick near the bridge: defined attack.', ['rock']);
add('Bass', 'ebass.muted', 'Muted Bass', 'pluck', { body: 'bass', mute: 0.6, bright: 0.4 }, ['bass'], [28, 60], 'Palm-muted, short and thumpy.', ['soul']);
add('Bass', 'ebass.upright', 'Upright Bass', 'pluck', { body: 'upright', pick: 0.3, bright: 0.35 }, ['bass'], [28, 55], 'Plucked double bass with its woody thump.', ['jazz']);
add('Bass', 'ebass.slap', 'Slap Bass', 'pluck', { body: 'bass', bright: 0.85, pick: 1, noise: 0.6, pickup: 0.14, art: 'slap', 'fx.comp.on': 1, 'fx.comp.sustain': 0.6 }, ['bass'], [28, 64], 'Every note thumb-slapped (mark notes otherwise to change that), through a compressor.', ['funk', 'pop']);
add('Bass', 'ebass.fretless', 'Fretless Bass', 'pluck', { body: 'fretless', bright: 0.5, pick: 0.5, pickup: 0.25, 'fx.comp.on': 1, 'fx.comp.sustain': 0.4, 'fx.chorus.on': 1, 'fx.chorus.depth': 0.3, 'fx.chorus.mix': 0.25 }, ['bass', 'counter'], [28, 64], 'Fingertip-stopped strings with the vocal "mwah" and long sustain, with a touch of chorus; slides suit it.', ['jazz', 'film']);
add('Bass', 'ebass.funk', 'Funk Bass', 'pluck', { body: 'bass', pickup: 0.08, bright: 0.75, pick: 0.85, mute: 0.12, 'fx.comp.on': 1, 'fx.comp.sustain': 0.7, 'fx.amp.on': 1, 'fx.amp.model': 'bass', 'fx.amp.gain': 0.35, 'fx.cab.on': 1, 'fx.cab.type': 'bass410' }, ['bass'], [28, 60], 'Bridge pickup, a little damping and a squashed attack through a bass amp and 4x10: tight sixteenth-note lines.', ['funk', 'rnb']);
add('Bass', 'ebass.modern', 'Modern Pop Bass', 'pluck', { body: 'bass', bright: 0.6, pickup: 0.19, decay: 1.25, pick: 0.6, noise: 0.1, 'fx.comp.on': 1, 'fx.comp.sustain': 0.65, 'fx.amp.on': 1, 'fx.amp.model': 'bass', 'fx.amp.gain': 0.2, 'fx.amp.bass': 0.6, 'fx.cab.on': 1, 'fx.cab.type': 'bass410' }, ['bass'], [28, 60], 'Even, round and controlled: evenly compressed with a full low end for modern pop and film songs.', ['pop', 'film']);

// ------------------------------------------------------------------------------------------------ strings
add('Strings', 'str.violin', 'Solo Violin', 'bowed', { model: 'violin', vib: 16, mono: 1 }, ['lead', 'counter'], [55, 100], 'Bowed solo violin with delayed vibrato and legato glide.', ['orchestral']);
add('Strings', 'str.viola', 'Solo Viola', 'bowed', { model: 'viola', vib: 14, mono: 1 }, ['counter'], [48, 88], 'Darker alto voice of the string family.', ['orchestral']);
add('Strings', 'str.cello', 'Solo Cello', 'bowed', { model: 'cello', vib: 12, mono: 1 }, ['counter', 'bass'], [36, 76], 'Singing tenor and bass register.', ['orchestral']);
add('Strings', 'str.contrabass', 'Contrabass', 'bowed', { model: 'bass', vib: 8, mono: 1, attack: 0.12 }, ['bass'], [28, 60], 'Bowed double bass.', ['orchestral']);
add('Strings', 'str.section', 'String Section', 'bowed', { model: 'section', ensemble: 5, detune: 10, attack: 0.25 }, ['pad', 'chords'], [36, 96], 'Five players per note, slightly out of step: a film string section.', ['orchestral', 'cinematic']);
add('Strings', 'str.chamber', 'Chamber Strings', 'bowed', { model: 'section', ensemble: 3, detune: 6, attack: 0.15, bright: 0.6 }, ['pad', 'chords', 'counter'], [36, 96], 'Smaller, brighter ensemble.', ['orchestral']);
add('Strings', 'str.pizz', 'Pizzicato Strings', 'bowed', { model: 'section', ensemble: 3, pizz: 1 }, ['arp', 'chords'], [36, 91], 'Plucked string section.', ['orchestral']);
add('Strings', 'str.tremolo', 'Tremolo Strings', 'bowed', { model: 'section', ensemble: 5, detune: 9, attack: 0.1, stroke: 'tremolo', 'trem.rate': 12 }, ['pad', 'chords'], [36, 96], 'A string section bowing every note as fast tremolo: suspense and excitement.', ['orchestral', 'cinematic']);
add('Strings', 'str.spiccato', 'Spiccato Strings', 'bowed', { model: 'section', ensemble: 4, detune: 7, bright: 0.6, stroke: 'spiccato', level: 0.3 }, ['arp', 'chords'], [36, 96], 'Bouncing-bow section: every note short and crisp, for driving ostinatos.', ['orchestral', 'cinematic']);
add('Strings', 'str.cellosolo', 'Expressive Solo Cello', 'bowed', { model: 'cello', vib: 18, 'vib.delay': 0.4, swell: 0.7, mono: 1, portamento: 0.08 }, ['lead', 'counter'], [36, 76], 'Solo cello leaning into held notes with a bow swell and late, wide vibrato.', ['orchestral', 'film']);
add('Strings', 'str.harp', 'Concert Harp', 'pluck', { body: 'harp', pick: 0.35, bright: 0.55, pos: 0.3, strum: 'down', 'strum.speed': 70 }, ['arp', 'chords'], [24, 103], 'Pedal harp: soft plucks and long ring; chords are rolled from the bottom up.', ['orchestral']);

// ------------------------------------------------------------------------------------------------ brass
add('Brass', 'brass.trumpet', 'Trumpet', 'wind', { model: 'trumpet', mono: 1 }, ['lead', 'counter'], [55, 84], 'Solo trumpet with a brassy filter opening on louder notes.', ['orchestral', 'jazz']);
add('Brass', 'brass.trombone', 'Trombone', 'wind', { model: 'trombone', mono: 1 }, ['counter', 'bass'], [40, 72], 'Tenor trombone.', ['orchestral']);
add('Brass', 'brass.horn', 'French Horn', 'wind', { model: 'horn', mono: 1 }, ['counter', 'pad'], [41, 77], 'Round, distant horn.', ['orchestral', 'cinematic']);
add('Brass', 'brass.tuba', 'Tuba', 'wind', { model: 'tuba', mono: 1 }, ['bass'], [28, 58], 'Bass of the brass section.', ['orchestral']);
add('Brass', 'brass.section', 'Brass Section', 'wind', { model: 'trumpet', ensemble: 3, detune: 8, attack: 0.04 }, ['chords', 'counter'], [48, 84], 'Three trumpets per note for stabs and fanfares.', ['pop', 'cinematic']);
add('Brass', 'brass.softhorns', 'Soft Horns', 'wind', { model: 'horn', ensemble: 3, detune: 6, bright: 0.3, attack: 0.15 }, ['pad', 'chords'], [41, 77], 'Horn section playing softly.', ['cinematic']);

// ------------------------------------------------------------------------------------------------ woodwinds
add('Woodwind', 'ww.flute', 'Concert Flute', 'wind', { model: 'flute', mono: 1 }, ['lead', 'counter'], [60, 96], 'Silver flute with breath noise and vibrato.', ['orchestral']);
add('Woodwind', 'ww.piccolo', 'Piccolo', 'wind', { model: 'piccolo', mono: 1 }, ['lead'], [74, 108], 'An octave above the flute.', ['orchestral']);
add('Woodwind', 'ww.panflute', 'Breathy Pan Flute', 'wind', { model: 'flute', breath: 0.8, bright: 0.3, vib: 6, mono: 1 }, ['lead'], [60, 91], 'Mostly air and fundamental.', ['world']);
add('Woodwind', 'ww.clarinet', 'Clarinet', 'wind', { model: 'clarinet', mono: 1 }, ['lead', 'counter'], [50, 89], 'Odd-harmonic reed tone.', ['orchestral']);
add('Woodwind', 'ww.oboe', 'Oboe', 'wind', { model: 'oboe', mono: 1 }, ['lead', 'counter'], [58, 89], 'Double reed with a nasal formant.', ['orchestral']);
add('Woodwind', 'ww.bassoon', 'Bassoon', 'wind', { model: 'bassoon', mono: 1 }, ['bass', 'counter'], [34, 72], 'Low double reed.', ['orchestral']);
add('Woodwind', 'ww.sax', 'Saxophone', 'wind', { model: 'sax', mono: 1 }, ['lead'], [49, 81], 'Alto saxophone with a scooped attack.', ['jazz', 'pop']);

// ------------------------------------------------------------------------------------------------ choir (formant synthesis; not real singing)
add('Choir', 'choir.aah', 'Synth Choir Aah', 'wind', { model: 'choir', ensemble: 4, vowel: 'aa' }, ['pad', 'chords'], [48, 81], 'Formant-filtered ensemble on "aa" (synthetic, not recorded or sung).', ['vocal']);
add('Choir', 'choir.ooh', 'Synth Choir Ooh', 'wind', { model: 'choir', ensemble: 4, vowel: 'oo' }, ['pad'], [48, 81], 'Darker "oo" vowel.', ['vocal']);
add('Choir', 'choir.hum', 'Synth Humming', 'wind', { model: 'choir', ensemble: 3, vowel: 'mm', attack: 0.5 }, ['pad'], [45, 76], 'Closed-mouth hum colour.', ['vocal', 'soft']);
add('Choir', 'choir.solo', 'Formant Solo Voice', 'wind', { model: 'vocal', vowel: 'aa', mono: 1 }, ['lead'], [55, 84], 'A single formant voice for melody guides; it does not sing words.', ['vocal']);
// 3.0 (Phase 16): the guide voice sings the words written on the notes
add('Choir', 'vox.guide.high', 'Guide Voice (higher)', 'wind', { model: 'guide', size: 1.16, mono: 1 }, ['lead'], [55, 81], 'Sings the words written on the notes, or a vowel, or the names of the swaras, so that a singer can learn the tune. A synthetic guide, not a singer.', ['vocal']);
add('Choir', 'vox.guide.low', 'Guide Voice (lower)', 'wind', { model: 'guide', size: 1, vib: 14, 'vib.rate': 5.1, mono: 1 }, ['lead'], [43, 69], 'The guide voice an octave lower, for tunes a man will sing. A synthetic guide, not a singer.', ['vocal']);

// ------------------------------------------------------------------------------------------------ Indian
add('Indian', 'ind.veena', 'Saraswati Veena', 'pluck', { body: 'veena', buzz: 0.35, decay: 1.2, pick: 0.55 }, ['lead', 'counter'], [43, 84], 'Plucked string over a large resonator with jawari buzz; gamakas bend the string.', ['carnatic']);
add('Indian', 'ind.sitar', 'Sitar', 'pluck', { body: 'sitar', buzz: 0.7, strings: 2, detune: 2, pick: 0.8, level: 1.4 }, ['lead'], [48, 84], 'Curved-bridge buzz and a bright gourd body.', ['hindustani']);
add('Indian', 'ind.sarod', 'Sarod', 'pluck', { body: 'sarod', pick: 0.8, bright: 0.7 }, ['lead'], [43, 79], 'Fretless metal fingerboard and skin belly.', ['hindustani']);
add('Indian', 'ind.santoor', 'Santoor', 'pluck', { body: 'santoor', strings: 3, detune: 5, pick: 1, pos: 0.1, level: 1.5 }, ['arp', 'lead'], [55, 91], 'Hammered dulcimer with three strings per note.', ['hindustani']);
add('Indian', 'ind.bansuri', 'Bansuri', 'wind', { model: 'bansuri', mono: 1 }, ['lead', 'counter'], [55, 91], 'Bamboo flute: breathy, with a scooped attack.', ['carnatic', 'hindustani', 'film']);
add('Indian', 'ind.nadaswaram', 'Nadaswaram', 'wind', { model: 'nadaswaram', mono: 1 }, ['lead'], [55, 86], 'Double-reed temple oboe: loud, bright, wide vibrato.', ['carnatic', 'temple']);
add('Indian', 'ind.shehnai', 'Shehnai', 'wind', { model: 'shehnai', mono: 1 }, ['lead'], [58, 86], 'North Indian double reed for weddings and film.', ['hindustani', 'film']);
add('Indian', 'ind.harmonium', 'Harmonium', 'wind', { model: 'harmonium', ensemble: 2, detune: 5 }, ['chords', 'lead', 'drone'], [41, 89], 'Hand-pumped free reeds with bellows pulse.', ['bhajan', 'qawwali']);
add('Indian', 'ind.shruti', 'Shruti Box', 'wind', { model: 'shruti', ensemble: 2, detune: 3 }, ['drone'], [36, 72], 'Reed drone for Sa and Pa.', ['drone']);
add('Indian', 'ind.violin', 'Carnatic Violin', 'bowed', { model: 'carnatic', vib: 4, mono: 1, portamento: 0.08 }, ['lead', 'counter'], [55, 96], 'Violin tuned and played in the Carnatic style: little vibrato, gamakas carry the expression.', ['carnatic']);
add('Indian', 'ind.sarangi', 'Sarangi', 'bowed', { model: 'sarangi', vib: 18, mono: 1, portamento: 0.1 }, ['lead'], [55, 88], 'Bowed with sympathetic-string resonance; very vocal.', ['hindustani']);
add('Indian', 'ind.jaltarang', 'Jaltarang', 'mallet', { model: 'jaltarang' }, ['lead', 'arp'], [60, 91], 'Porcelain bowls tuned with water, struck with sticks.', ['carnatic']);
add('Indian', 'ind.tanpura', 'Tanpura (classic)', 'tanpura', {}, ['drone'], [36, 72], 'The 1.4 tanpura drone voice.', ['drone', 'classic']);

// ------------------------------------------------------------------------------------------------ world
add('World', 'world.koto', 'Koto', 'pluck', { body: 'koto', pick: 0.7, bright: 0.6, pos: 0.15 }, ['lead', 'arp'], [50, 88], 'Thirteen-string zither with moveable bridges.', ['japan']);

// 3.0 (Phase 15): the maqam and gamelan packs (src/compose/styles/packs.ts)
add('World', 'world.oud', 'Oud', 'pluck', { body: 'oud', strings: 2, detune: 4, pick: 0.72, pos: 0.13, bright: 0.52, noise: 0.35, level: 1.25 }, ['lead', 'counter'], [40, 79], 'Fretless short-necked lute with double courses: warm, quick to fade; slides and quarter tones sit naturally on it.', ['arabic', 'maqam']);
add('World', 'world.ney', 'Ney', 'wind', { model: 'ney', mono: 1 }, ['lead', 'counter'], [57, 88], 'End-blown reed flute: breathy, with a slow vibrato.', ['arabic', 'maqam', 'turkish']);
add('World', 'world.qanun', 'Qanun', 'pluck', { body: 'qanun', strings: 3, detune: 3, pick: 0.92, pos: 0.11, bright: 0.72, level: 1.4 }, ['arp', 'lead', 'counter'], [50, 91], 'Plucked zither with three strings to a note and a skin under the bridge.', ['arabic', 'maqam', 'turkish']);
add('World', 'world.saron', 'Saron', 'mallet', { model: 'saron', hard: 0.75, release: 0.12, level: 0.6 }, ['lead'], [48, 91], 'Bronze bars struck with a wooden mallet and damped by hand: the skeleton melody of a gamelan.', ['gamelan', 'inharmonic']);
add('World', 'world.gender', 'Gender', 'mallet', { model: 'gender', hard: 0.3, release: 0.6, level: 0.6 }, ['lead', 'arp'], [48, 91], 'Thin bronze keys over tube resonators, struck softly: long, floating notes.', ['gamelan', 'soft', 'inharmonic']);
add('World', 'world.bonang', 'Bonang', 'mallet', { model: 'bonang', hard: 0.55, release: 0.35, level: 0.55 }, ['arp', 'counter'], [48, 91], 'Two rows of small kettle gongs that run ahead of the melody.', ['gamelan', 'inharmonic']);
add('World', 'world.gong', 'Gong and Kenong', 'mallet', { model: 'gong', hard: 0.4, release: 3, level: 0.72 }, ['bass', 'perc'], [28, 67], 'A great gong with a slow beat in its low notes; higher up, the kempul and kenong that divide the cycle.', ['gamelan', 'inharmonic']);

// ------------------------------------------------------------------------------------------------ drum kits
for (const k of KITS) {
  add('Drums', `kit.${k.id}`, k.name, 'drumkit', { kit: k.id }, ['drums'], [35, 86], `${k.pads.length} pads: ${k.pads.slice(0, 6).map((p) => p.name).join(', ')}${k.pads.length > 6 ? '…' : ''}.`, [k.group.toLowerCase()]);
}

export const PRESETS: readonly Preset[] = presets;
const BY_ID = new Map(presets.map((p) => [p.id, p]));

export function getPreset(id: string): Preset | undefined {
  return BY_ID.get(id);
}

/** A track patch made from a preset (a copy: editing the track never changes the factory preset). */
export function presetPatch(p: Preset): Patch {
  return { id: p.id, engine: p.engine, name: p.name, params: { ...p.params } };
}

/** Presets suitable for a track kind: drum kits for drum tracks, everything else for instrument tracks. */
export function presetsFor(kind: 'instrument' | 'drums'): Preset[] {
  return presets.filter((p) => (kind === 'drums' ? p.category === 'Drums' : p.category !== 'Drums'));
}
