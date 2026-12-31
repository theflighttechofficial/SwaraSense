// Offline, rule-based composition assistant. It reads a plain-language request ("slow romantic melody in
// mohanam with flute and veena, 90 bpm, no drums") and turns it into generator settings. No network, no model:
// keyword tables only, and it reports exactly what it understood so the user can correct it.
import { paramsForStyle, type GenParams } from '../generate/arrange';
import { STYLES, type StyleId } from '../generate/styles';
import { RAGAS, WORLD_SCALES } from '../theory/ragas';
import { TALAS, type Kit } from '../generate/rhythm';
import { INSTRUMENTS } from '../engine/voices';
import { NOTE_NAMES } from '../theory/swaras';

export interface Understood { label: string; value: string }
export interface AssistantResult { params: GenParams; understood: Understood[]; unknown: string[] }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

// most specific phrases first
const STYLE_WORDS: [RegExp, StyleId][] = [
  [/\b(telugu|tollywood)\s+mass\b|\bmass\s+(telugu|tollywood)\b/, 'teMass'],
  [/\b(telugu|tollywood)\s+folk\b|\bjanapadam?\b/, 'teFolk'],
  [/\b(chant\s*anthem|stadium|crowd\s*chant)\b/, 'c26Anthem'],
  [/\b(minimal\s*melody|minimal)\b/, 'c26Melody'],
  [/\b(bounce|afro)\b/, 'c26Bounce'],
  [/\b(hero\s*theme|bgm\s*theme)\b/, 'c26Bgm'],
  [/\b2026\b.*\b(sad|breakup|soup)\b|\b(sad|breakup|soup)\b.*\b2026\b/, 'c26Sad'],
  [/\b2026\b.*\b(melody|love|romantic)\b|\b(melody|love|romantic)\b.*\b2026\b/, 'c26Melody'],
  [/\b2026\b.*\b(dance|kuthu|party)\b|\b(dance|kuthu|party)\b.*\b2026\b/, 'c26Bounce'],
  [/\b2026\b.*\b(bgm|hero)\b|\b(bgm|hero)\b.*\b2026\b/, 'c26Bgm'],
  [/\b2026\b.*\brap\b|\brap\b.*\b2026\b/, 'c26RapHook'],
  [/\b(2026|cinema\s*2026|new\s*cinema)\b/, 'c26Anthem'],
  [/\b(rap\s*(with|and|\+)\s*(a\s*)?(sung\s*)?hook)\b/, 'c26RapHook'],
  [/\b(telugu|tollywood)\b/, 'teMelody'],
  [/\b(gaana|chennai\s*gaana|kuppam)\b/, 'tGaana'],
  [/\b(tamil\s*rap|rap|hip\s*hop|hiphop)\b/, 'tRap'],
  [/\b(mass|hero\s*intro|bgm|theme\s*music)\b/, 'tMass'],
  [/\b(soup|breakup|sad\s*song|love\s*failure)\b/, 'tSoup'],
  [/\b(kuthu|dappankuthu|dance\s*number|folk\s*dance|party)\b/, 'tKuthu'],
  [/\b(folk|naattupura|village|nattupura)\b/, 'tFolk'],
  [/\b(retro|80s|eighties|ilaiyaraaja\s*style|old\s*film)\b/, 'film80s'],
  [/\b(90s|nineties|synth\s*90)\b/, 'synth90s'],
  [/\b(indie|acoustic|unplugged)\b/, 'tIndie'],
  [/\b(melody|romantic|love\s*song|duet)\b/, 'tMelody'],
  [/\b(devotional|bhakti|bhajan|temple|kirtan)\b/, 'devotional'],
  [/\b(lo-?fi|chill|study)\b/, 'lofi'],
  [/\b(meditation|ambient|calm|sleep)\b/, 'meditation'],
  [/\b(edm|electronic|club)\b/, 'edm'],
  [/\b(trap|808)\b/, 'trap'],
  [/\b(cinematic|epic|orchestral|trailer)\b/, 'cinematic'],
  [/\b(r&b|rnb)\b/, 'rnb'],
  [/\b(pop)\b/, 'modernPop'],
  [/\b(classical|carnatic|kriti|krithi|varnam)\b/, 'classical'],
];

const MOOD_RAGA: [RegExp, string, string][] = [
  [/\b(sad|melancholy|pathos|longing|soup)\b/, 'sindhu-bhairavi', 'sad / longing'],
  [/\b(happy|bright|joyful|celebrat\w*|festive)\b/, 'mohanam', 'bright / happy'],
  [/\b(romantic|love|tender)\b/, 'kalyani', 'romantic'],
  [/\b(devotional|peaceful|serene|morning)\b/, 'mayamalavagowla', 'devotional / calm'],
  [/\b(heroic|mass|powerful|energetic)\b/, 'harikambhoji', 'heroic / energetic'],
  [/\b(mysterious|dark|intense)\b/, 'kharaharapriya', 'dark / intense'],
];

const TEMPO_WORDS: [RegExp, number, string][] = [
  [/\b(very\s*slow|really\s*slow)\b/, 0.7, 'very slow'],
  [/\b(slow|gentle|relaxed|laid\s*back)\b/, 0.82, 'slow'],
  [/\b(very\s*fast|really\s*fast|frantic)\b/, 1.3, 'very fast'],
  [/\b(fast|upbeat|quick|energetic|high\s*energy)\b/, 1.15, 'fast'],
];

const INSTRUMENT_WORDS: Record<string, string> = {
  flute: 'flute', bansuri: 'flute', kuzhal: 'flute', veena: 'veena', vina: 'veena', violin: 'violin', fiddle: 'violin',
  strings: 'strings', orchestra: 'strings', nadaswaram: 'nadaswaram', nagaswaram: 'nadaswaram', shehnai: 'nadaswaram',
  sitar: 'sitar', santoor: 'santoor', piano: 'epiano', keys: 'epiano', rhodes: 'epiano', harmonium: 'harmonium',
  synth: 'synthLead', lead: 'synthLead', whistle: 'whistle', brass: 'brass', trumpet: 'brass', horns: 'brass',
  pad: 'warmPad', choir: 'choir', voice: 'voice', vocal: 'voice', guitar: 'guitar', harp: 'harp', pluck: 'pluck',
  bass: 'bass', '808bass': 'synthBass', synthbass: 'synthBass',
};

const KIT_WORDS: [RegExp, Kit, string][] = [
  [/\b(no|without)\s+(drums|percussion|beats|rhythm)\b/, 'none', 'no drums'],
  [/\bmridangam\b/, 'mridangam', 'mridangam'],
  [/\btabla\b/, 'tabla', 'tabla'],
  [/\b(parai|thappu)\b/, 'kuthuEdm', 'parai + EDM'],
  [/\bdappu\b/, 'kuthu', 'dappu frame drum'],
  [/\b(boom\s*bap)\b/, 'boombap', 'boom-bap'],
  [/\b(acoustic\s*drums|drum\s*kit|live\s*drums)\b/, 'kit', 'drum kit'],
];

function findRaga(text: string): { id: string; name: string } | null {
  // compare raga names against runs of 1-3 consecutive words, so "sindhu bhairavi" and "sindhubhairavi" both match
  // but letters across unrelated words never do
  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const runs = new Set<string>();
  for (let i = 0; i < words.length; i++) for (let k = 1; k <= 3 && i + k <= words.length; k++) runs.add(words.slice(i, i + k).join(''));
  let best: { id: string; name: string; len: number } | null = null;
  for (const r of [...RAGAS, ...WORLD_SCALES]) {
    for (const n of [r.id, r.name, ...r.aliases]) {
      const k = norm(n);
      if (k.length < 4 || !runs.has(k)) continue;
      if (!best || k.length > best.len) best = { id: r.id, name: r.name, len: k.length };
    }
  }
  return best;
}

/** Parse a request. `base` supplies defaults (current raga/tonic) the request does not mention. */
export function interpret(text: string, base: Partial<GenParams> = {}): AssistantResult {
  const t = ` ${text.toLowerCase()} `;
  const understood: Understood[] = [];
  const unknown: string[] = [];

  let style: StyleId = (base.style as StyleId) ?? 'tMelody';
  const sm = STYLE_WORDS.find(([re]) => re.test(t));
  if (sm) { style = sm[1]; understood.push({ label: 'Style', value: STYLES[style].name }); }
  const params = paramsForStyle(style, { ragaId: base.ragaId ?? 'kalyani', tonicPc: base.tonicPc ?? 1, tonicOctave: base.tonicOctave ?? 4, seed: base.seed ?? 1 });

  const raga = findRaga(text);
  if (raga) { params.ragaId = raga.id; understood.push({ label: 'Raga', value: raga.name }); }
  else {
    const mood = MOOD_RAGA.find(([re]) => re.test(t));
    if (mood) {
      const r = RAGAS.find((x) => x.id === mood[1]);
      if (r) { params.ragaId = r.id; understood.push({ label: 'Mood → raga', value: `${mood[2]} → ${r.name}` }); }
    }
  }

  const bpm = /(\d{2,3})\s*(bpm|beats)/.exec(t);
  if (bpm) { params.bpm = Math.max(40, Math.min(220, Number(bpm[1]))); understood.push({ label: 'Tempo', value: `${params.bpm} BPM` }); }
  else {
    const tw = TEMPO_WORDS.find(([re]) => re.test(t));
    if (tw) { params.bpm = Math.round(params.bpm * tw[1]); understood.push({ label: 'Tempo', value: `${tw[2]} (${params.bpm} BPM)` }); }
  }

  // "key of D", "sa = C#", "tonic E" (any case) or "in G" / "in F#" (capital letter only, so "in a" is not a key)
  const key = /\b(?:key\s*(?:of\s*)?|sa\s*(?:=|:|is|at)\s*|sa\s+|tonic\s*)([a-g])(#|♯|b|♭|\s*sharp|\s*flat)?(?=[\s,.]|$)/i.exec(text)
    ?? /\bin\s+([A-G])(#|♯|b|♭|\s*sharp|\s*flat)?(?=[\s,.]|$)/.exec(text);
  if (key) {
    const letters: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
    let pc = letters[key[1].toLowerCase()];
    const acc = (key[2] ?? '').trim().toLowerCase();
    if (acc === '#' || acc === '♯' || acc === 'sharp') pc += 1;
    if (acc === 'b' || acc === '♭' || acc === 'flat') pc -= 1;
    params.tonicPc = (pc + 12) % 12;
    understood.push({ label: 'Sa (tonic)', value: NOTE_NAMES[params.tonicPc] });
  }

  for (const [id, tala] of Object.entries(TALAS)) {
    const names = [id.replace(/_/g, ' '), tala.name.toLowerCase()];
    if (names.some((n) => n.length > 3 && t.includes(n))) { params.tala = id; understood.push({ label: 'Tala', value: tala.name }); break; }
  }

  const kit = KIT_WORDS.find(([re]) => re.test(t));
  if (kit) { params.kit = kit[1]; understood.push({ label: 'Drums', value: kit[2] }); }

  // instruments: "with flute and veena" / "flute lead" — first named goes to lead, second to counter
  const found: string[] = [];
  for (const w of t.split(/[^a-z0-9]+/)) { const id = INSTRUMENT_WORDS[w]; if (id && INSTRUMENTS[id] && !found.includes(id)) found.push(id); }
  const bassFound = found.find((x) => x === 'bass' || x === 'synthBass');
  const melodic = found.filter((x) => x !== 'bass' && x !== 'synthBass');
  if (melodic[0]) params.instruments = { ...params.instruments, lead: melodic[0] };
  if (melodic[1]) params.instruments = { ...params.instruments, counter: melodic[1] };
  if (bassFound) params.instruments = { ...params.instruments, bass: bassFound };
  if (found.length) understood.push({ label: 'Instruments', value: found.map((x) => INSTRUMENTS[x].name).join(', ') });

  if (/\b(no|without)\s+(tanpura|drone)\b/.test(t)) { params.drone = false; understood.push({ label: 'Drone', value: 'off' }); }
  else if (/\b(tanpura|drone)\b/.test(t)) { params.drone = true; understood.push({ label: 'Drone', value: 'tanpura on' }); }
  if (/\b(short|quick\s*demo|sketch)\b/.test(t)) { params.structure = 'short'; understood.push({ label: 'Length', value: 'short' }); }
  else if (/\b(full\s*song|full\s*length|complete)\b/.test(t)) { params.structure = 'full'; understood.push({ label: 'Length', value: 'full song' }); }
  else if (/\b(loop|reel|instagram)\b/.test(t)) { params.structure = 'loop'; understood.push({ label: 'Length', value: 'loop' }); }
  if (/\b(catchy|hook|viral)\b/.test(t)) { params.catchy = true; understood.push({ label: 'Hook', value: 'catchy repeated hook' }); }
  if (/\b(busy|dense|lots of notes)\b/.test(t)) { params.density = Math.min(1, params.density + 0.2); understood.push({ label: 'Density', value: 'busier' }); }
  if (/\b(sparse|simple|minimal)\b/.test(t)) { params.density = Math.max(0.1, params.density - 0.2); understood.push({ label: 'Density', value: 'sparser' }); }
  if (/\b(more\s*gamaka|ornament\w*|classical\s*touch)\b/.test(t)) { params.gamaka = Math.min(1, params.gamaka + 0.3); understood.push({ label: 'Gamaka', value: 'more ornaments' }); }
  if (/\b(no\s*gamaka|plain|straight)\b/.test(t)) { params.gamaka = 0; understood.push({ label: 'Gamaka', value: 'none' }); }

  if (!understood.length && text.trim()) unknown.push('I did not recognise a style, raga, tempo or instrument. Try: "fast kuthu in mohanam with nadaswaram, 130 bpm".');
  return { params, understood, unknown };
}
