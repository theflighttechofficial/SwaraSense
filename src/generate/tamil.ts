// Tamil 2020s studio: vibes, song building blocks, ready-made structures and the plan they produce.
import type { PlanItem } from './arrange';
import type { SectionKind } from './types';
import type { StyleId } from './styles';

export type BlockType = 'intro' | 'hook' | 'verse' | 'prehook' | 'drop' | 'rap' | 'bridge' | 'bgm' | 'outro';

export interface BlockDef {
  type: BlockType;
  name: string;
  kind: SectionKind;
  lines: number;
  intensity: number;
  hint: string;
  color: string;
}

export const BLOCKS: Record<BlockType, BlockDef> = {
  intro: { type: 'intro', name: 'Intro', kind: 'intro', lines: 2, intensity: 0.4, hint: 'Sets the mood. Often a quiet teaser of the hook.', color: '#0e7a7a' },
  hook: { type: 'hook', name: 'Hook', kind: 'pallavi', lines: 4, intensity: 0.8, hint: 'The catchy chorus everyone sings back. Same tune every time.', color: '#b8401f' },
  verse: { type: 'verse', name: 'Verse', kind: 'charanam', lines: 4, intensity: 0.62, hint: 'Tells the story. Calmer and lower than the hook.', color: '#c2185b' },
  prehook: { type: 'prehook', name: 'Pre-hook', kind: 'anupallavi', lines: 2, intensity: 0.72, hint: 'Climbs higher and builds tension so the hook lands harder.', color: '#7a3fa0' },
  drop: { type: 'drop', name: 'Drop', kind: 'drop', lines: 4, intensity: 1, hint: 'Build-up, a breath of silence, then the beat hits with the hook on top.', color: '#e03a8c' },
  rap: { type: 'rap', name: 'Rap', kind: 'rap', lines: 4, intensity: 0.85, hint: 'Beat and a looping riff with no lead tune: room for a rap verse.', color: '#3b5bdb' },
  bridge: { type: 'bridge', name: 'Bridge', kind: 'anupallavi', lines: 2, intensity: 0.5, hint: 'A change of scenery before the final hook. Drums ease off.', color: '#6d4c41' },
  bgm: { type: 'bgm', name: 'BGM break', kind: 'interlude', lines: 2, intensity: 0.9, hint: 'Instrumental showcase: call and answer between two instruments.', color: '#d4930d' },
  outro: { type: 'outro', name: 'Outro', kind: 'outro', lines: 1, intensity: 0.4, hint: 'Lands the song on Sa.', color: '#0e7a7a' },
};

export const BLOCK_ORDER: BlockType[] = ['intro', 'hook', 'verse', 'prehook', 'drop', 'rap', 'bridge', 'bgm', 'outro'];

export interface Template { id: string; name: string; blurb: string; blocks: BlockType[] }

export const TEMPLATES: Template[] = [
  { id: 'hookfirst', name: 'Hook-first hit', blurb: 'Opens on the hook so it sticks in the first 15 seconds. The usual streaming-era shape.', blocks: ['hook', 'verse', 'prehook', 'hook', 'bgm', 'verse', 'prehook', 'hook', 'outro'] },
  { id: 'banger', name: 'Kuthu banger', blurb: 'Short intro, hook, then a drop. Repeat. Built for dancing.', blocks: ['intro', 'hook', 'drop', 'verse', 'prehook', 'hook', 'drop', 'outro'] },
  { id: 'melody', name: 'Melody song', blurb: 'Classic film shape: intro, pallavi-style hook, BGM, two verses.', blocks: ['intro', 'hook', 'bgm', 'verse', 'hook', 'bgm', 'verse', 'hook', 'outro'] },
  { id: 'rap', name: 'Rap song', blurb: 'Sung hook between rap verses, a bridge, then the last hook.', blocks: ['intro', 'hook', 'rap', 'hook', 'rap', 'bridge', 'hook', 'outro'] },
  { id: 'bgm', name: 'Mass BGM', blurb: 'No verses: a teaser, a massive drop, an instrumental break and a second drop.', blocks: ['intro', 'drop', 'bgm', 'drop', 'outro'] },
  { id: 'reel', name: 'Reel / short (30 s)', blurb: 'Just the hook and a drop: the bit people use in short videos.', blocks: ['hook', 'drop'] },
];

export interface Vibe {
  style: StyleId;
  short: string;
  color: string;
  template: string;
  ragas: string[];
  tips: string[];
}

/** Each vibe maps to a style preset plus suggestions. Raga picks are musical fits, not claims about any song. */
export const VIBES: Vibe[] = [
  {
    style: 'tKuthu', short: 'Kuthu 2.0', color: '#e8590c', template: 'banger',
    ragas: ['harikambhoji', 'mohanam', 'shankarabharanam', 'natabhairavi', 'mayamalavagowla', 'kharaharapriya'],
    tips: ['Keep the hook to 2–4 words that a crowd can shout.', 'Put the drop straight after the first hook.', 'A nadaswaram or whistle tag between lines makes it feel festive.'],
  },
  {
    style: 'tGaana', short: 'Gaana', color: '#f08c00', template: 'hookfirst',
    ragas: ['harikambhoji', 'natabhairavi', 'kharaharapriya', 'mohanam', 'mayamalavagowla', 'shankarabharanam'],
    tips: ['Gaana lyrics are conversational: write how friends talk.', 'Use rhyme at the end of every line.', 'Leave gaps in the tune for crowd replies ("hey!", "aama!").'],
  },
  {
    style: 'tMelody', short: 'Soft melody', color: '#d6336c', template: 'melody',
    ragas: ['kalyani', 'keeravani', 'charukesi', 'abheri', 'hindolam', 'sindhu-bhairavi'],
    tips: ['Long vowels on held notes sound most romantic.', 'Let the hook breathe: fewer words, longer notes.', 'A whistle or flute answer after each hook line is a 2020s favourite.'],
  },
  {
    style: 'tMass', short: 'Mass BGM', color: '#c92a2a', template: 'bgm',
    ragas: ['shanmukhapriya', 'natabhairavi', 'mayamalavagowla', 'keeravani', 'simhendramadhyamam', 'kalyani'],
    tips: ['Ragas with a sharp Ma or a minor feel sound most heroic.', 'One-word chants on the drop hit hardest.', 'Raise the speed for a chase; lower it for a slow-motion entry.'],
  },
  {
    style: 'tRap', short: 'Tamil rap', color: '#3b5bdb', template: 'rap',
    ragas: ['natabhairavi', 'keeravani', 'kharaharapriya', 'hindolam', 'charukesi', 'shanmukhapriya'],
    tips: ['At ~90 BPM a rap line holds about 12–24 syllables.', 'Mix Tamil and English freely; rhyme the last word of each pair of lines.', 'Keep the sung hook simple so the verses can be busy.'],
  },
  {
    style: 'tIndie', short: 'Indie / lo-fi', color: '#0c8599', template: 'hookfirst',
    ragas: ['mohanam', 'kalyani', 'abheri', 'madhyamavati', 'harikambhoji', 'hamsadhwani'],
    tips: ['Five-note ragas (Mohanam, Madhyamavati) sound open and modern.', 'Honest, everyday lyrics suit this sound.', 'Lower the speed a little for a cosy, late-night feel.'],
  },
  {
    style: 'tSoup', short: 'Love failure', color: '#5c7cfa', template: 'melody',
    ragas: ['shivaranjani', 'keeravani', 'charukesi', 'natabhairavi', 'sindhu-bhairavi', 'mukhari'],
    tips: ['Shivaranjani and Keeravani carry longing best.', 'A half-funny "soup song" twist works great in the verses.', 'End the hook on a long note and let it ache.'],
  },
  {
    style: 'tFolk', short: 'Folk fusion', color: '#2f9e44', template: 'hookfirst',
    ragas: ['mohanam', 'harikambhoji', 'madhyamavati', 'abheri', 'natabhairavi', 'mayamalavagowla'],
    tips: ['Village words and place names give it soul.', 'Call-and-answer between two singers suits folk.', 'Keep the parai loud and the melody simple.'],
  },
  {
    style: 'tRetro', short: 'Retro remix', color: '#9c36b5', template: 'melody',
    ragas: ['kalyani', 'mohanam', 'kharaharapriya', 'sindhu-bhairavi', 'hindolam', 'abheri'],
    tips: ['An old-school tune over a house beat: keep the melody pure.', 'Add a drop in place of the second BGM for a club version.', 'Ragas from 80s melodies (Kalyani, Kharaharapriya) fit perfectly.'],
  },
];

export const VIBE_BY_STYLE: Record<string, Vibe> = Object.fromEntries(VIBES.map((v) => [v.style, v]));

export interface StudioBlock { id: number; type: BlockType; lines: number }

let nextId = 1;
export function newBlock(type: BlockType, lines?: number): StudioBlock {
  return { id: Date.now() * 10 + (nextId++ % 10), type, lines: lines ?? BLOCKS[type].lines };
}

export function blocksFromTemplate(id: string): StudioBlock[] {
  const t = TEMPLATES.find((x) => x.id === id) ?? TEMPLATES[0];
  return t.blocks.map((b) => newBlock(b));
}

/** Display names with numbers for repeats: Verse 1, Verse 2 … (Hook and Drop stay unnumbered). */
export function blockNames(blocks: StudioBlock[]): string[] {
  const total: Record<string, number> = {};
  for (const b of blocks) total[b.type] = (total[b.type] ?? 0) + 1;
  const seen: Record<string, number> = {};
  return blocks.map((b) => {
    seen[b.type] = (seen[b.type] ?? 0) + 1;
    const numbered = total[b.type] > 1 && (b.type === 'verse' || b.type === 'rap' || b.type === 'bgm');
    return numbered ? `${BLOCKS[b.type].name} ${seen[b.type]}` : BLOCKS[b.type].name;
  });
}

export function planFromBlocks(blocks: StudioBlock[]): PlanItem[] {
  const names = blockNames(blocks);
  return blocks.map((b, i) => {
    const d = BLOCKS[b.type];
    return { kind: d.kind, name: names[i], lines: Math.max(1, Math.min(8, b.lines)), intensity: d.intensity };
  });
}

/** A starting lyric sheet with one header per block (repeats of the hook share its words). */
export function lyricSkeleton(blocks: StudioBlock[]): string {
  const names = blockNames(blocks);
  const done = new Set<string>();
  const out: string[] = [];
  blocks.forEach((b, i) => {
    if (b.type === 'intro' || b.type === 'outro' || b.type === 'bgm' || b.type === 'drop') return;
    if (done.has(names[i])) return;
    done.add(names[i]);
    out.push(`[${names[i]}]`);
    for (let k = 0; k < b.lines; k++) out.push('');
    out.push('');
  });
  return out.join('\n').trim() + '\n';
}
