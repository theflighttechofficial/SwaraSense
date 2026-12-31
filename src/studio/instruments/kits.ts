// Factory drum kits for the 2.0 drum engine. Every pad is one or more drum models from dsp.ts with its own tuning,
// decay and tone, so kits differ in their synthesis settings, not only in name. Pad ids reuse the 1.4.0 stroke names
// where the meaning matches (kick, snare, hat, nam, dhi, thavil_bass...), so patterns written by the 1.4.0 generator
// play on any kit; strokes a kit does not have fall back through LEGACY_FALLBACK to the closest pad it does have.
import type { DrumModel, DrumParams } from './dsp';

export interface PadLayer {
  model: DrumModel;
  params: DrumParams;
  /** linear gain of this layer inside the pad (1 when absent) */
  gain?: number;
  /** seconds this layer starts after the pad is struck */
  delay?: number;
}

export type PadFamily = 'kick' | 'snare' | 'hat' | 'cymbal' | 'tom' | 'hand' | 'perc' | 'fx';

export interface PadDef {
  /** stored in StudioHit.s */
  id: string;
  name: string;
  family: PadFamily;
  layers: PadLayer[];
  /** pads with the same choke group cut each other off (closed hi-hat stops the open one) */
  choke?: string;
  pan?: number;
  /** linear gain (1 when absent) */
  level?: number;
  /** MIDI note: General MIDI where one exists, 72+ for Indian strokes (not part of GM) */
  note: number;
}

export interface KitDef {
  id: string;
  name: string;
  group: string;
  pads: PadDef[];
  /** default kit-bus compression (0..1) and drive (0..1) */
  bus: { comp: number; drive: number };
}

const pad = (id: string, name: string, family: PadFamily, note: number, model: DrumModel, params: DrumParams = {}, extra: Partial<PadDef> = {}): PadDef =>
  ({ id, name, family, note, layers: [{ model, params }], ...extra });

const combo = (id: string, name: string, family: PadFamily, note: number, layers: PadLayer[], extra: Partial<PadDef> = {}): PadDef =>
  ({ id, name, family, note, layers, ...extra });

export const KITS: KitDef[] = [
  {
    id: 'studio', name: 'Studio Acoustic', group: 'Acoustic', bus: { comp: 0.3, drive: 0.1 },
    pads: [
      pad('kick', 'Kick', 'kick', 36, 'kick', { punch: 0.55, tone: 0.45, click: 0.45 }),
      pad('snare', 'Snare', 'snare', 38, 'snare', { snappy: 0.65, tone: 0.5 }),
      pad('rim', 'Side stick', 'snare', 37, 'rim', { tone: 0.5 }),
      pad('clap', 'Clap', 'snare', 39, 'clap', { tone: 0.5 }),
      pad('hat', 'Hi-hat closed', 'hat', 42, 'hat', { tone: 0.6 }, { choke: 'hh', pan: 0.25 }),
      pad('pedal', 'Hi-hat pedal', 'hat', 44, 'hat', { pedal: 1, tone: 0.55 }, { choke: 'hh', pan: 0.25 }),
      pad('ohat', 'Hi-hat open', 'hat', 46, 'hat', { open: 0.7, tone: 0.6 }, { choke: 'hh', pan: 0.25 }),
      pad('tom_lo', 'Floor tom', 'tom', 41, 'tom', { tune: -7, decay: 1.1 }, { pan: -0.3 }),
      pad('tom', 'Mid tom', 'tom', 45, 'tom', { tune: -2 }, { pan: 0.05 }),
      pad('tom_hi', 'High tom', 'tom', 48, 'tom', { tune: 3, decay: 0.9 }, { pan: 0.2 }),
      pad('crash', 'Crash', 'cymbal', 49, 'cymbal', { size: 1.1, tone: 0.6 }, { pan: -0.35 }),
      pad('ride', 'Ride', 'cymbal', 51, 'cymbal', { size: 0.6, bell: 0.5, tone: 0.45, decay: 1.6 }, { pan: 0.4 }),
      pad('tamb', 'Tambourine', 'perc', 54, 'tamb', {}, { pan: 0.3 }),
      pad('shaker', 'Shaker', 'perc', 70, 'shaker', {}, { pan: -0.2 }),
    ],
  },
  {
    id: 'rock', name: 'Rock Arena', group: 'Acoustic', bus: { comp: 0.55, drive: 0.35 },
    pads: [
      pad('kick', 'Kick', 'kick', 36, 'kick', { punch: 0.8, drive: 0.45, click: 0.7, decay: 1.15, tone: 0.6 }),
      pad('snare', 'Snare', 'snare', 38, 'snare', { snappy: 0.8, rim: 0.45, tone: 0.7, decay: 1.3, tune: -1 }),
      pad('rim', 'Rim click', 'snare', 37, 'rim', { tone: 0.6 }),
      pad('clap', 'Clap', 'snare', 39, 'clap', { decay: 1.2 }),
      pad('hat', 'Hi-hat closed', 'hat', 42, 'hat', { tone: 0.75 }, { choke: 'hh', pan: 0.3 }),
      pad('pedal', 'Hi-hat pedal', 'hat', 44, 'hat', { pedal: 1, tone: 0.7 }, { choke: 'hh', pan: 0.3 }),
      pad('ohat', 'Hi-hat open', 'hat', 46, 'hat', { open: 0.85, tone: 0.75 }, { choke: 'hh', pan: 0.3 }),
      pad('tom_lo', 'Floor tom', 'tom', 41, 'tom', { tune: -9, decay: 1.4 }, { pan: -0.4 }),
      pad('tom', 'Rack tom 2', 'tom', 45, 'tom', { tune: -4, decay: 1.4 }, { pan: 0 }),
      pad('tom_hi', 'Rack tom 1', 'tom', 48, 'tom', { tune: 1, decay: 1.3 }, { pan: 0.25 }),
      pad('crash', 'Crash', 'cymbal', 49, 'cymbal', { size: 1.4, trash: 0.35, tone: 0.75, decay: 1.3 }, { pan: -0.4 }),
      pad('ride', 'Ride', 'cymbal', 51, 'cymbal', { size: 0.8, bell: 0.75, tone: 0.6 }, { pan: 0.45 }),
      pad('tamb', 'Tambourine', 'perc', 54, 'tamb', { tone: 0.7 }, { pan: 0.35 }),
    ],
  },
  {
    id: 'jazz', name: 'Jazz Club', group: 'Acoustic', bus: { comp: 0.15, drive: 0 },
    pads: [
      pad('kick', 'Kick 18"', 'kick', 36, 'kick', { tune: 4, punch: 0.2, click: 0.2, decay: 0.7, tone: 0.35 }),
      pad('snare', 'Snare', 'snare', 38, 'snare', { snappy: 0.35, tone: 0.35, decay: 0.8, tune: 2 }),
      pad('rim', 'Cross stick', 'snare', 37, 'rim', { tone: 0.4 }),
      pad('hat', 'Hi-hat closed', 'hat', 42, 'hat', { tone: 0.35, decay: 0.8 }, { choke: 'hh', pan: 0.3 }),
      pad('pedal', 'Hi-hat foot', 'hat', 44, 'hat', { pedal: 1, tone: 0.3 }, { choke: 'hh', pan: 0.3 }),
      pad('ohat', 'Hi-hat open', 'hat', 46, 'hat', { open: 0.5, tone: 0.35 }, { choke: 'hh', pan: 0.3 }),
      pad('tom_lo', 'Floor tom', 'tom', 41, 'tom', { tune: -2, decay: 0.8, slap: 0.05 }, { pan: -0.3 }),
      pad('tom', 'Mid tom', 'tom', 45, 'tom', { tune: 3, decay: 0.8, slap: 0.05 }),
      pad('tom_hi', 'High tom', 'tom', 48, 'tom', { tune: 8, decay: 0.75, slap: 0.05 }, { pan: 0.25 }),
      pad('crash', 'Crash', 'cymbal', 49, 'cymbal', { size: 0.9, tone: 0.35, decay: 1.4 }, { pan: -0.35 }),
      pad('ride', 'Ride', 'cymbal', 51, 'cymbal', { size: 0.75, bell: 0.25, tone: 0.35, decay: 2.2, trash: 0.15 }, { pan: 0.4 }),
    ],
  },
  {
    id: 'analog', name: 'Analog Machine', group: 'Electronic', bus: { comp: 0.2, drive: 0.2 },
    pads: [
      pad('kick', 'Bass drum', 'kick', 36, 'kick808', { decay: 1, drive: 0.25, click: 0.3 }),
      pad('sub808', 'Long bass', 'kick', 35, 'kick808', { decay: 2, drive: 0.15, click: 0.1 }),
      pad('snare', 'Snare', 'snare', 38, 'snare', { snappy: 0.45, tone: 0.75, tune: 4, decay: 0.8 }),
      pad('clap', 'Hand clap', 'snare', 39, 'clap', { tone: 0.55 }),
      pad('rim', 'Rim shot', 'snare', 37, 'rim', { tone: 0.8 }),
      pad('hat', 'Closed hat', 'hat', 42, 'hat', { tone: 0.95, decay: 0.55 }, { choke: 'hh' }),
      pad('ohat', 'Open hat', 'hat', 46, 'hat', { open: 0.6, tone: 0.95 }, { choke: 'hh' }),
      pad('tom', 'Low tom', 'tom', 45, 'tom', { tune: -3, slap: 0, bend: 0.12, decay: 1.2 }, { pan: -0.2 }),
      pad('tom_hi', 'High tom', 'tom', 50, 'tom', { tune: 4, slap: 0, bend: 0.12 }, { pan: 0.2 }),
      pad('conga', 'Conga', 'hand', 63, 'conga', { tune: 5, slap: 0 }, { pan: 0.3 }),
      pad('cowbell', 'Cowbell', 'perc', 56, 'cowbell', {}, { pan: 0.15 }),
      pad('woodblock', 'Claves', 'perc', 75, 'woodblock', { tune: 7 }, { pan: -0.15 }),
      pad('shaker', 'Maracas', 'perc', 70, 'shaker', { tone: 0.9 }, { pan: -0.25 }),
    ],
  },
  {
    id: 'dance', name: 'Dance Machine', group: 'Electronic', bus: { comp: 0.45, drive: 0.25 },
    pads: [
      pad('kick', 'Kick', 'kick', 36, 'kick', { punch: 0.9, click: 0.85, decay: 0.7, drive: 0.4, tone: 0.7 }),
      pad('snare', 'Snare', 'snare', 38, 'snare', { snappy: 0.75, tone: 0.85, decay: 0.9 }),
      pad('clap', 'Clap', 'snare', 39, 'clap', { tone: 0.7, decay: 1.1 }),
      pad('rim', 'Rim', 'snare', 37, 'rim', { tone: 0.9 }),
      pad('hat', 'Closed hat', 'hat', 42, 'hat', { tone: 1, decay: 0.7 }, { choke: 'hh', pan: 0.2 }),
      pad('ohat', 'Open hat', 'hat', 46, 'hat', { open: 0.75, tone: 1 }, { choke: 'hh', pan: 0.2 }),
      pad('tom', 'Low tom', 'tom', 45, 'tom', { tune: -1, slap: 0.15, decay: 1 }, { pan: -0.2 }),
      pad('tom_hi', 'High tom', 'tom', 50, 'tom', { tune: 5, slap: 0.15 }, { pan: 0.2 }),
      pad('crash', 'Crash', 'cymbal', 49, 'cymbal', { size: 1.2, tone: 0.85 }, { pan: -0.3 }),
      pad('ride', 'Ride', 'cymbal', 51, 'cymbal', { size: 0.55, bell: 0.6, tone: 0.9 }, { pan: 0.35 }),
    ],
  },
  {
    id: 'trap', name: 'Trap', group: 'Electronic', bus: { comp: 0.5, drive: 0.4 },
    pads: [
      pad('kick', 'Kick', 'kick', 36, 'kick808', { decay: 1.6, drive: 0.55, click: 0.5 }),
      pad('sub808', '808 sub', 'kick', 35, 'kick808', { decay: 2.6, drive: 0.3, click: 0.15 }),
      pad('snare', 'Snare', 'snare', 38, 'snare', { snappy: 0.8, tone: 0.95, decay: 0.55, tune: 3 }),
      pad('clap', 'Clap', 'snare', 39, 'clap', { tone: 0.8, decay: 0.9 }),
      pad('snap', 'Finger snap', 'snare', 40, 'snap'),
      pad('rim', 'Rim', 'snare', 37, 'rim', { tone: 0.9 }),
      pad('hat', 'Hat', 'hat', 42, 'hat', { tone: 0.9, decay: 0.35 }, { choke: 'hh', pan: 0.15 }),
      pad('ohat', 'Open hat', 'hat', 46, 'hat', { open: 0.45, tone: 0.9 }, { choke: 'hh', pan: 0.15 }),
      pad('perc', 'Zap', 'fx', 67, 'zap'),
      pad('riser', 'Riser', 'fx', 84, 'riser', { length: 2 }),
      pad('impact', 'Impact', 'fx', 85, 'impact'),
    ],
  },
  {
    id: 'lofi', name: 'Lo-fi Dusty', group: 'Electronic', bus: { comp: 0.35, drive: 0.45 },
    pads: [
      pad('kick', 'Kick', 'kick', 36, 'kick', { punch: 0.3, tone: 0.2, decay: 0.8, click: 0.15 }),
      pad('snare', 'Snare', 'snare', 38, 'snare', { snappy: 0.4, tone: 0.25, decay: 0.9 }),
      pad('rim', 'Rim', 'snare', 37, 'rim', { tone: 0.25 }),
      pad('snap', 'Snap', 'snare', 40, 'snap'),
      pad('hat', 'Hat', 'hat', 42, 'hat', { tone: 0.2, decay: 0.7 }, { choke: 'hh', pan: 0.2 }),
      pad('ohat', 'Open hat', 'hat', 46, 'hat', { open: 0.4, tone: 0.2 }, { choke: 'hh', pan: 0.2 }),
      pad('shaker', 'Shaker', 'perc', 70, 'shaker', { tone: 0.3 }, { pan: -0.2 }),
      pad('crackle', 'Vinyl tick', 'fx', 86, 'noise', { tone: 0.15, decay: 0.3 }),
    ],
  },
  {
    id: 'house', name: 'House', group: 'Electronic', bus: { comp: 0.5, drive: 0.2 },
    pads: [
      pad('kick', 'Kick', 'kick', 36, 'kick', { punch: 0.7, decay: 0.9, click: 0.55, tone: 0.55, drive: 0.3 }),
      pad('clap', 'Clap', 'snare', 39, 'clap', { tone: 0.65 }),
      pad('snare', 'Snare', 'snare', 38, 'snare', { snappy: 0.6, tone: 0.7 }),
      pad('hat', 'Closed hat', 'hat', 42, 'hat', { tone: 0.85 }, { choke: 'hh', pan: 0.2 }),
      pad('ohat', 'Open hat', 'hat', 46, 'hat', { open: 0.8, tone: 0.85 }, { choke: 'hh', pan: 0.2 }),
      pad('ride', 'Ride', 'cymbal', 51, 'cymbal', { size: 0.6, bell: 0.7, tone: 0.8 }, { pan: 0.35 }),
      pad('shaker', 'Shaker', 'perc', 70, 'shaker', {}, { pan: -0.3 }),
      pad('tamb', 'Tambourine', 'perc', 54, 'tamb', {}, { pan: 0.3 }),
      pad('conga', 'Conga', 'hand', 63, 'conga', { tune: 3 }, { pan: -0.15 }),
    ],
  },
  {
    id: 'cinematic', name: 'Cinematic', group: 'Cinematic', bus: { comp: 0.4, drive: 0.15 },
    pads: [
      pad('kick', 'Big drum', 'kick', 36, 'taiko', { tune: -5, decay: 1.6 }),
      pad('boom', 'Boom', 'kick', 35, 'taiko', { tune: -9, decay: 2, slap: 0.05 }),
      pad('taiko', 'Taiko', 'tom', 47, 'taiko'),
      pad('tom', 'Taiko high', 'tom', 45, 'taiko', { tune: 4, decay: 1.1 }, { pan: 0.25 }),
      pad('snare', 'Field snare', 'snare', 38, 'snare', { snappy: 0.9, tone: 0.6, decay: 1.5, tune: -2 }),
      pad('timpani', 'Timpani', 'tom', 43, 'timpani'),
      pad('crash', 'Clash', 'cymbal', 49, 'cymbal', { size: 2, tone: 0.5, decay: 2 }),
      // trailer-style ticking hat, so hi-hat patterns still drive a cue on this kit
      pad('hat', 'Ticking hat', 'hat', 42, 'hat', { tone: 0.9 }, { choke: 'hh', pan: 0.2, level: 0.8 }),
      pad('impact', 'Impact', 'fx', 85, 'impact'),
      pad('riser', 'Riser', 'fx', 84, 'riser', { length: 4 }),
    ],
  },
  {
    id: 'orchestral', name: 'Orchestral Percussion', group: 'Cinematic', bus: { comp: 0.1, drive: 0 },
    pads: [
      pad('kick', 'Bass drum', 'kick', 36, 'kick', { tune: -14, punch: 0.05, click: 0.05, decay: 2.5, tone: 0.15 }),
      pad('snare', 'Concert snare', 'snare', 38, 'snare', { snappy: 0.9, tone: 0.55, tune: 2, decay: 0.8 }),
      pad('timpani', 'Timpani', 'tom', 43, 'timpani'),
      pad('tom', 'Timpani low', 'tom', 41, 'timpani', { tune: -5 }),
      pad('crash', 'Clash cymbals', 'cymbal', 49, 'cymbal', { size: 1.6, tone: 0.55, decay: 1.8 }),
      pad('triangle', 'Triangle', 'perc', 81, 'triangle', {}, { pan: 0.3 }),
      pad('tamb', 'Tambourine', 'perc', 54, 'tamb', { tone: 0.4 }, { pan: -0.3 }),
      pad('woodblock', 'Wood block', 'perc', 76, 'woodblock', {}, { pan: 0.2 }),
    ],
  },
  {
    id: 'latin', name: 'Latin Percussion', group: 'World', bus: { comp: 0.2, drive: 0 },
    pads: [
      pad('conga', 'Conga open', 'hand', 63, 'conga', { slap: 0.1 }, { pan: 0.2 }),
      pad('conga_slap', 'Conga slap', 'hand', 62, 'conga', { slap: 0.9, decay: 0.6 }, { pan: 0.2 }),
      pad('conga_lo', 'Tumba', 'hand', 64, 'conga', { tune: -5 }, { pan: -0.2 }),
      pad('bongo', 'Bongo low', 'hand', 61, 'bongo', {}, { pan: -0.1 }),
      pad('bongo_hi', 'Bongo high', 'hand', 60, 'bongo', { tune: 5 }, { pan: 0.1 }),
      pad('timbale', 'Timbale low', 'hand', 66, 'timbale', {}, { pan: -0.3 }),
      pad('timbale_hi', 'Timbale high', 'hand', 65, 'timbale', { tune: 5 }, { pan: 0.3 }),
      pad('cowbell', 'Cowbell', 'perc', 56, 'cowbell', {}, { pan: 0.25 }),
      pad('woodblock', 'Clave', 'perc', 75, 'woodblock', { tune: 4 }, { pan: -0.25 }),
      pad('shaker', 'Shaker', 'perc', 70, 'shaker', {}, { pan: 0.35 }),
      pad('tamb', 'Pandeiro jingles', 'perc', 54, 'tamb', { tone: 0.6 }, { pan: -0.35 }),
    ],
  },
  {
    id: 'carnatic', name: 'Carnatic Ensemble', group: 'Indian', bus: { comp: 0.2, drive: 0 },
    pads: [
      pad('thom', 'Mridangam thom', 'kick', 72, 'mridangam', { stroke: 2 }),
      pad('nam', 'Mridangam nam', 'hand', 73, 'mridangam', { stroke: 0 }),
      pad('dhi', 'Mridangam dhi', 'hand', 74, 'mridangam', { stroke: 1 }),
      pad('chapu', 'Mridangam chapu', 'hand', 75, 'mridangam', { stroke: 0, tune: 12, decay: 1.2 }),
      pad('tha', 'Mridangam tha', 'snare', 76, 'mridangam', { stroke: 2, decay: 0.25 }),
      pad('ka', 'Mridangam ka', 'snare', 77, 'mridangam', { stroke: 1, decay: 0.4, tone: 0.3 }),
      pad('gumki', 'Mridangam gumki', 'kick', 78, 'tabla', { stroke: 2, decay: 1.5 }),
      combo('dhin', 'Mridangam dhin', 'hand', 79, [{ model: 'mridangam', params: { stroke: 2 }, gain: 0.85 }, { model: 'mridangam', params: { stroke: 0 }, gain: 0.9 }]),
      pad('gha', 'Ghatam', 'perc', 80, 'ghatam', { stroke: 0 }, { pan: 0.3 }),
      pad('gha_low', 'Ghatam gumki', 'perc', 81, 'ghatam', { stroke: 1 }, { pan: 0.3 }),
      pad('kanjira', 'Kanjira', 'perc', 82, 'kanjira', {}, { pan: -0.3 }),
      pad('kanjira_bend', 'Kanjira bend', 'perc', 83, 'kanjira', { bend: 0.6 }, { pan: -0.3 }),
      pad('morsing', 'Morsing', 'perc', 84, 'morsing', {}, { pan: 0.15 }),
    ],
  },
  {
    id: 'hindustani', name: 'Hindustani Tabla', group: 'Indian', bus: { comp: 0.2, drive: 0 },
    pads: [
      pad('na', 'Tabla na', 'hand', 73, 'tabla', { stroke: 0 }),
      pad('tin', 'Tabla tin', 'hand', 74, 'tabla', { stroke: 1 }),
      pad('tun', 'Tabla tun', 'hand', 75, 'tabla', { stroke: 0, tune: -7, decay: 1.6 }),
      pad('ge', 'Bayan ge', 'kick', 72, 'tabla', { stroke: 2, decay: 0.7 }),
      pad('ge_bend', 'Bayan ge (bend)', 'kick', 78, 'tabla', { stroke: 2, decay: 1.8 }),
      pad('ke', 'Bayan ke', 'snare', 76, 'tabla', { stroke: 2, decay: 0.2 }),
      combo('dha', 'Dha', 'hand', 79, [{ model: 'tabla', params: { stroke: 2, decay: 0.7 }, gain: 0.9 }, { model: 'tabla', params: { stroke: 0 } }]),
      combo('dhin', 'Dhin', 'hand', 80, [{ model: 'tabla', params: { stroke: 2, decay: 0.7 }, gain: 0.9 }, { model: 'tabla', params: { stroke: 1 } }]),
      pad('dholak', 'Dholak bass', 'kick', 81, 'dholak', { head: 0 }, { pan: -0.25 }),
      pad('dholak_hi', 'Dholak treble', 'hand', 82, 'dholak', { head: 1 }, { pan: -0.25 }),
      pad('manjira', 'Manjira', 'cymbal', 83, 'cymbal', { size: 0.25, bell: 1, tone: 0.8, decay: 1.2 }, { pan: 0.35 }),
      pad('manjira_closed', 'Manjira closed', 'hat', 84, 'cymbal', { size: 0.25, bell: 1, tone: 0.8, decay: 0.25 }, { pan: 0.35 }),
    ],
  },
  {
    id: 'tamilfolk', name: 'Tamil Folk (Kuthu)', group: 'Indian', bus: { comp: 0.45, drive: 0.3 },
    pads: [
      pad('thavil_bass', 'Thavil valam', 'kick', 72, 'thavil', { head: 0 }),
      pad('thavil_stick', 'Thavil thoppi', 'snare', 73, 'thavil', { head: 1 }, { pan: 0.15 }),
      pad('parai', 'Parai', 'snare', 74, 'frame', { tune: 7, slap: 0.8, decay: 0.5, tone: 0.8 }, { pan: -0.15 }),
      pad('parai_low', 'Parai low', 'tom', 75, 'frame', { slap: 0.4, decay: 0.7 }, { pan: -0.15 }),
      pad('urumi', 'Urumi', 'fx', 76, 'urumi', {}, { pan: 0.3 }),
      pad('kanjira', 'Kanjira', 'perc', 77, 'kanjira', {}, { pan: -0.3 }),
      pad('clap', 'Claps', 'snare', 39, 'clap', { tone: 0.45 }),
      pad('tamb', 'Tambourine', 'perc', 54, 'tamb', {}, { pan: 0.3 }),
    ],
  },
  {
    id: 'kerala', name: 'Kerala Melam', group: 'Indian', bus: { comp: 0.3, drive: 0.1 },
    pads: [
      pad('chenda', 'Chenda edamthala', 'snare', 73, 'chenda', { tone: 0.9 }),
      pad('chenda_low', 'Chenda valamthala', 'kick', 72, 'chenda', { tune: -7, tone: 0.3, decay: 1.3 }),
      pad('maddalam', 'Maddalam bass', 'kick', 74, 'dholak', { head: 0, tune: -3 }, { pan: -0.2 }),
      pad('maddalam_hi', 'Maddalam treble', 'hand', 75, 'dholak', { head: 1, tune: -3 }, { pan: -0.2 }),
      pad('ilathalam', 'Ilathalam', 'cymbal', 76, 'cymbal', { size: 0.3, bell: 0.9, tone: 0.7, decay: 1.4 }, { pan: 0.3 }),
      pad('ilathalam_closed', 'Ilathalam closed', 'hat', 77, 'cymbal', { size: 0.3, bell: 0.9, tone: 0.7, decay: 0.3 }, { pan: 0.3 }),
    ],
  },
  {
    id: 'bollywood', name: 'Bollywood Dhol Kit', group: 'Indian', bus: { comp: 0.4, drive: 0.15 },
    pads: [
      pad('dhol', 'Dhol dagga', 'kick', 72, 'dhol', { head: 0 }),
      pad('dhol_hi', 'Dhol tilli', 'snare', 73, 'dhol', { head: 1 }, { pan: 0.1 }),
      pad('dholak', 'Dholak bass', 'tom', 81, 'dholak', { head: 0 }, { pan: -0.25 }),
      pad('dholak_hi', 'Dholak treble', 'hand', 82, 'dholak', { head: 1 }, { pan: -0.25 }),
      pad('na', 'Tabla na', 'hand', 74, 'tabla', { stroke: 0 }, { pan: 0.25 }),
      pad('ge', 'Bayan ge', 'kick', 75, 'tabla', { stroke: 2, decay: 0.8 }, { pan: 0.25 }),
      pad('kick', 'Kick', 'kick', 36, 'kick', { punch: 0.65, decay: 0.9, tone: 0.5 }),
      pad('snare', 'Snare', 'snare', 38, 'snare', { snappy: 0.6, tone: 0.6 }),
      pad('clap', 'Clap', 'snare', 39, 'clap', { tone: 0.6 }),
      pad('hat', 'Hi-hat', 'hat', 42, 'hat', { tone: 0.7 }, { choke: 'hh', pan: 0.2 }),
      pad('ohat', 'Open hat', 'hat', 46, 'hat', { open: 0.6, tone: 0.7 }, { choke: 'hh', pan: 0.2 }),
      pad('tamb', 'Tambourine', 'perc', 54, 'tamb', {}, { pan: -0.3 }),
      pad('manjira', 'Manjira', 'cymbal', 83, 'cymbal', { size: 0.25, bell: 1, tone: 0.75, decay: 1.1 }, { pan: 0.35 }),
    ],
  },
  // 3.0 (Phase 15): the maqam and gamelan packs
  {
    id: 'arabic', name: 'Arabic Percussion', group: 'World', bus: { comp: 0.25, drive: 0.05 },
    pads: [
      combo('dum', 'Darbuka dum', 'kick', 72, [{ model: 'conga', params: { tune: -9, slap: 0.05, decay: 1.5, tone: 0.3 } }, { model: 'frame', params: { tune: -10, slap: 0.1, decay: 1.2, tone: 0.2 }, gain: 0.5 }]),
      pad('tak', 'Darbuka tek', 'snare', 73, 'bongo', { tune: 9, slap: 0.95, decay: 0.7, tone: 0.95 }),
      pad('ka', 'Darbuka ka', 'snare', 74, 'bongo', { tune: 6.5, slap: 0.7, decay: 0.55, tone: 0.8 }, { level: 0.85 }),
      pad('sak', 'Darbuka slap', 'snare', 75, 'conga', { tune: 6, slap: 1, decay: 0.35, tone: 0.9 }),
      pad('riq', 'Riq jingles', 'perc', 76, 'tamb', { tone: 0.75, decay: 0.8 }, { pan: 0.3 }),
      pad('riq_dum', 'Riq skin', 'tom', 77, 'frame', { tune: 5, slap: 0.3, decay: 0.7 }, { pan: 0.3 }),
      pad('bendir', 'Bendir (frame drum)', 'kick', 78, 'frame', { tune: -8, slap: 0.2, decay: 1.8, tone: 0.35 }, { pan: -0.25 }),
      pad('sagat', 'Finger cymbals', 'cymbal', 79, 'cymbal', { size: 0.22, bell: 1, tone: 0.9, decay: 0.8 }, { pan: -0.35 }),
      pad('clap', 'Claps', 'snare', 39, 'clap', { tone: 0.5 }),
    ],
  },
  {
    id: 'gamelan', name: 'Gamelan Drums', group: 'World', bus: { comp: 0.15, drive: 0 },
    pads: [
      pad('dah', 'Kendang dah (low)', 'kick', 72, 'dholak', { head: 0, tune: -4, decay: 1.4 }),
      pad('tung', 'Kendang tung', 'hand', 73, 'conga', { tune: -2, slap: 0.1, decay: 1.1, tone: 0.45 }),
      pad('tak', 'Kendang tak', 'snare', 74, 'dholak', { head: 1, tune: 3, decay: 0.6 }),
      pad('ket', 'Kendang ket (damped)', 'snare', 75, 'conga', { tune: 5, slap: 0.6, decay: 0.3, tone: 0.5 }, { level: 0.8 }),
      pad('kecrek', 'Kecrek (metal plates)', 'perc', 76, 'cymbal', { size: 0.35, trash: 0.6, bell: 0.3, tone: 0.8, decay: 0.3 }, { pan: 0.3 }),
      pad('ceng', 'Ceng-ceng (cymbals)', 'cymbal', 77, 'cymbal', { size: 0.4, bell: 0.7, tone: 0.75, decay: 1 }, { pan: -0.3 }),
    ],
  },
];

const BY_ID = new Map(KITS.map((k) => [k.id, k]));

export function getKit(id: string | undefined): KitDef {
  return (id && BY_ID.get(id)) || KITS[0];
}

/** Which pad plays a stroke that a kit does not have, in order of preference. */
export const LEGACY_FALLBACK: Record<string, string[]> = {
  sub808: ['kick'], boom: ['taiko', 'kick'], kick: ['thavil_bass', 'dhol', 'thom', 'ge', 'chenda_low', 'conga_lo', 'taiko', 'dum', 'dah'],
  snare: ['clap', 'parai', 'thavil_stick', 'dhol_hi', 'chenda', 'tha', 'conga_slap', 'tak'], clap: ['snap', 'snare'], snap: ['clap', 'rim'],
  rim: ['woodblock', 'snap', 'ka', 'ilathalam_closed'], hat: ['shaker', 'manjira_closed', 'ilathalam_closed', 'tin', 'riq', 'kecrek'], ohat: ['hat', 'tamb', 'manjira', 'ilathalam'],
  pedal: ['hat'], shaker: ['hat', 'tamb'], tamb: ['shaker', 'kanjira', 'ohat', 'manjira'], crash: ['ride', 'ohat', 'manjira', 'ilathalam'], ride: ['crash', 'ohat'],
  crackle: ['hat', 'shaker'], tom: ['tom_lo', 'tom_hi', 'conga', 'taiko', 'dholak', 'parai_low', 'maddalam'], tom_hi: ['tom', 'bongo_hi', 'conga', 'tung', 'tak'],
  tom_lo: ['tom', 'taiko', 'conga_lo'], taiko: ['boom', 'tom', 'kick'], impact: ['boom', 'crash', 'kick'], riser: [],
  thom: ['ge', 'thavil_bass', 'dhol', 'maddalam', 'kick'], gumki: ['ge_bend', 'thom', 'ge'], tha: ['ke', 'thom', 'snare'], ka: ['ke', 'tin', 'rim'],
  nam: ['na', 'chapu', 'tin', 'maddalam_hi'], dhi: ['tin', 'nam', 'na'], chapu: ['nam', 'na'], dhin: ['dha', 'nam'],
  gha: ['kanjira', 'tin', 'rim'], gha_low: ['ge', 'thom', 'tom'], kanjira: ['tamb', 'gha'],
  na: ['nam', 'tin', 'dhol_hi'], tin: ['dhi', 'na'], tun: ['nam', 'na'], ge: ['thom', 'dhol', 'kick'], ge_bend: ['gumki', 'ge'], ke: ['tha', 'ka'],
  dha: ['dhin', 'ge'], thavil_bass: ['dhol', 'thom', 'kick'], thavil_stick: ['parai', 'chenda', 'snare'], parai: ['thavil_stick', 'chenda', 'snare', 'clap'],
  parai_low: ['thavil_bass', 'tom'], manjira: ['ilathalam', 'ohat', 'tamb', 'crash'], manjira_closed: ['ilathalam_closed', 'hat', 'shaker'],
  bell: ['manjira', 'ilathalam', 'triangle', 'cowbell'], dhinT: ['dhin', 'dha', 'tin'],
  // kit-only pads, so patterns written on a kit still sound with the classic percussion (and on other kits)
  bongo: ['tom_hi', 'kanjira', 'tin'], bongo_hi: ['bongo', 'tom_hi', 'kanjira'], conga: ['tom_hi', 'tom', 'gha'], conga_lo: ['tom', 'gha_low'],
  conga_slap: ['clap', 'ka', 'snap'], timbale: ['tom_hi', 'snare'], timbale_hi: ['timbale', 'tom_hi', 'rim'], cowbell: ['bell', 'rim'],
  woodblock: ['rim', 'ka', 'snap'], triangle: ['bell', 'manjira_closed'], perc: ['rim', 'snap'], timpani: ['taiko', 'boom', 'tom'],
  chenda: ['thavil_stick', 'parai', 'snare'], chenda_low: ['thavil_bass', 'parai_low', 'tom'], dhol: ['thavil_bass', 'ge', 'kick'],
  dhol_hi: ['na', 'tha', 'snare'], dholak: ['ge', 'tom', 'thom'], dholak_hi: ['na', 'tin', 'tha'], ilathalam: ['manjira', 'crash'],
  ilathalam_closed: ['manjira_closed', 'hat'], kanjira_bend: ['kanjira', 'gha', 'gumki'], maddalam: ['thom', 'thavil_bass', 'tom'],
  maddalam_hi: ['nam', 'tha', 'tin'], urumi: ['gumki', 'ge_bend'],
  // 3.0 (Phase 15): darbuka, riq and kendang strokes on other kits, and the other way round through kick, snare and hat
  dum: ['dah', 'ge', 'dholak', 'dhol', 'conga_lo', 'thom', 'kick'], tak: ['na', 'dhol_hi', 'conga_slap', 'tha', 'rim', 'snare'],
  sak: ['conga_slap', 'tak', 'clap'], riq: ['tamb', 'shaker'], riq_dum: ['bendir', 'parai_low', 'tom'], bendir: ['dum', 'parai_low', 'tom_lo', 'tom'],
  sagat: ['manjira', 'triangle', 'tamb'], dah: ['dum', 'dholak', 'ge', 'thom', 'kick'], tung: ['conga', 'dhi', 'tin', 'tom'], ket: ['ka', 'ke', 'tak', 'rim'],
  kecrek: ['tamb', 'ilathalam_closed', 'hat'], ceng: ['ilathalam', 'manjira', 'crash'],
  // the morsing's twang has no stand-in among drums: it stays silent elsewhere rather than playing a wrong sound
  morsing: [],
};

/** First id reachable from stroke `s` (itself first, then up to three steps through LEGACY_FALLBACK) that `has` accepts. */
export function fallbackFor(s: string, has: (id: string) => boolean): string | null {
  if (has(s)) return s;
  const seen = new Set<string>([s]);
  let frontier = LEGACY_FALLBACK[s] ?? [];
  for (let depth = 0; depth < 3 && frontier.length; depth++) {
    const next: string[] = [];
    for (const id of frontier) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (has(id)) return id;
      next.push(...(LEGACY_FALLBACK[id] ?? []));
    }
    frontier = next;
  }
  return null;
}

/** Pad that plays stroke `s` on this kit, or null when the kit has nothing suitable (the hit is then silent). */
export function padFor(kit: KitDef, s: string): PadDef | null {
  const id = fallbackFor(s, (x) => kit.pads.some((p) => p.id === x));
  return id ? kit.pads.find((p) => p.id === id) ?? null : null;
}

/** Pad for a MIDI note (piano-roll notes on a drum track, MIDI input, MIDI import). */
export function padForNote(kit: KitDef, note: number): PadDef | null {
  return kit.pads.find((p) => p.note === note) ?? null;
}
