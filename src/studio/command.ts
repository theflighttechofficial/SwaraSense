// Assistant 2 (FEATURES.md F13.4): sentences to edits, offline. "make the charanam sadder", "add a flute answer after
// every hook line", "double the tempo in the drop", and the same in transliterated Tamil, Telugu and Malayalam
// ("charanathai sogama maathu", "pallavi lo flute pettu", "drums kurakkuka"). No model and no network: a word table
// turns the sentence into tokens (verbs, sections, instruments, moods, amounts), each clause is read by a short list
// of rules, and the result is a list of typed actions (actions.ts) that the user sees before anything changes.
// A sentence that asks for a whole new song goes to the 2.0 keyword parser (assistant.ts).
import { parsePlayer, type ComposerId } from '../compose/part';
import type { HarmonyMode } from '../compose/chords/harmonise';
import type { ContextSection } from '../compose/context';
import type { SectionKind } from '../generate/types';
import { RAGAS, WORLD_SCALES } from '../theory/ragas';
import { applyAction, type Action, type Mood, type Span } from './actions';
import { leadTrackOf } from './chordtrack';
import { isSinger } from './instruments/sing';
import { isGuide, type Project, type Track } from './model';
import { playerOf } from './players';
import { sectionsOf } from './sections';

type Verb = 'add' | 'remove' | 'mute' | 'unmute' | 'solo' | 'more' | 'less' | 'change' | 'repeat' | 'move' | 'double' | 'halve' | 'rewrite' | 'loop' | 'create' | 'shorten' | 'extend' | 'use' | 'instead' | 'tighten' | 'loosen';
type Param = 'tempo' | 'volume' | 'reverb' | 'echo' | 'raga' | 'key' | 'gamaka' | 'swing' | 'chords' | 'density' | 'harmony' | 'octave' | 'answer' | 'song' | 'track' | 'timing' | 'left' | 'right' | 'centre' | 'drone';
type Place = 'in' | 'before' | 'after' | 'to' | 'with' | 'by';

type Tok =
  | { k: 'verb'; v: Verb; w: string }
  | { k: 'param'; v: Param; w: string }
  | { k: 'place'; v: Place; w: string }
  | { k: 'sec'; v: SectionKind | 'hook'; w: string }
  | { k: 'ord'; v: number; w: string } // 1.. from the start, -1 = last, 0 = every
  | { k: 'mood'; v: Mood; w: string }
  | { k: 'inst'; v: string; w: string }
  | { k: 'num'; v: number; unit?: 'bpm' | '%' | 'db' | 'semis' | 'bars' | 'beats' | 'times'; w: string }
  | { k: 'raga'; v: string; w: string }
  | { k: 'amount'; v: number; w: string } // 0.5 a little, 2 a lot
  | { k: 'fast'; v: 1 | -1; w: string }
  | { k: 'busy'; v: 1 | -1; w: string }
  | { k: 'mode'; v: HarmonyMode; w: string }
  | { k: 'style'; v: string; w: string }
  | { k: 'and'; w: string }
  | { k: 'word'; w: string };

// ------------------------------------------------------------------------------------------------ words

/** An instrument the assistant knows: how to find it among the project's tracks and what to add when it is not there. */
interface Inst { match: RegExp; preset: string; name: string; composer: ComposerId; style: string }
const I = (match: RegExp, preset: string, name: string, composer: ComposerId, style = ''): Inst => ({ match, preset, name, composer, style });
export const INSTRUMENT_TABLE: Readonly<Record<string, Inst>> = {
  flute: I(/flute|bansuri|panflute|piccolo/, 'ind.bansuri', 'Flute', 'counter', 'answer'),
  violin: I(/violin|fiddle/, 'ind.violin', 'Violin', 'counter', 'line'),
  veena: I(/veena/, 'ind.veena', 'Veena', 'counter', 'answer'),
  nadaswaram: I(/nadaswaram/, 'ind.nadaswaram', 'Nadaswaram', 'counter', 'answer'),
  shehnai: I(/shehnai/, 'ind.shehnai', 'Shehnai', 'counter', 'answer'),
  sitar: I(/sitar/, 'ind.sitar', 'Sitar', 'counter', 'answer'),
  santoor: I(/santoor/, 'ind.santoor', 'Santoor', 'counter', 'answer'),
  sarangi: I(/sarangi/, 'ind.sarangi', 'Sarangi', 'counter', 'line'),
  harmonium: I(/harmonium/, 'ind.harmonium', 'Harmonium', 'keys', 'pad'),
  strings: I(/string|str\.(section|chamber|tremolo|spiccato|pizz)/, 'str.section', 'Strings', 'strings', 'section'),
  cello: I(/cello/, 'str.cellosolo', 'Cello', 'counter', 'line'),
  piano: I(/piano|ep\./, 'piano.pop', 'Piano', 'keys', 'player'),
  guitar: I(/guitar|gtr\./, 'gtr.steel', 'Guitar', 'guitar', 'strum'),
  bass: I(/bass|808/, 'ebass.finger', 'Bass', 'bass', 'player'),
  pad: I(/pad/, 'pad.analog', 'Pad', 'keys', 'pad'),
  choir: I(/choir|voice/, 'choir.aah', 'Choir', 'keys', 'pad'),
  brass: I(/brass|trumpet|trombone|horn/, 'brass.section', 'Brass', 'strings', 'section'),
  sax: I(/sax/, 'ww.sax', 'Saxophone', 'counter', 'answer'),
  whistle: I(/whistle/, 'lead.whistle', 'Whistle', 'counter', 'answer'),
  synth: I(/synth|lead\./, 'lead.saw', 'Synth lead', 'counter', 'answer'),
  organ: I(/organ/, 'organ.mellow', 'Organ', 'keys', 'pad'),
  bells: I(/bell|glock|celesta|musicbox/, 'mallet.glock', 'Bells', 'counter', 'answer'),
  marimba: I(/marimba|kalimba|xylophone/, 'mallet.marimba', 'Marimba', 'keys', 'player'),
  harp: I(/harp/, 'str.harp', 'Harp', 'keys', 'player'),
  mridangam: I(/mridangam|carnatic ensemble|kit\.carnatic/, 'kit.carnatic', 'Mridangam', 'perc', 'mridangam'),
  tabla: I(/tabla|kit\.hindustani/, 'kit.hindustani', 'Tabla', 'perc', 'tabla'),
  parai: I(/parai|thavil|kuthu|kit\.tamilfolk/, 'kit.tamilfolk', 'Parai and thavil', 'perc', 'folk'),
  chenda: I(/chenda|melam|kit\.kerala/, 'kit.kerala', 'Chenda melam', 'perc', 'melam'),
  // Phase 15: the world packs
  oud: I(/\boud\b/, 'world.oud', 'Oud', 'counter', 'answer'),
  ney: I(/\bney\b/, 'world.ney', 'Ney', 'counter', 'answer'),
  qanun: I(/qanun/, 'world.qanun', 'Qanun', 'counter', 'answer'),
  darbuka: I(/darbuka|arabic percussion|kit\.arabic/, 'kit.arabic', 'Darbuka', 'perc', 'iqa'),
  bonang: I(/bonang/, 'world.bonang', 'Bonang', 'keys', 'bonang'),
  kendang: I(/kendang|gamelan drums|kit\.gamelan/, 'kit.gamelan', 'Kendang', 'perc', 'kendang'),
  drums: I(/drum|kit\./, 'kit.studio', 'Drums', 'drums', 'pop'),
};

/** Phrases to tokens, most specific first inside each list. Transliterations keep to spoken, common spellings. */
const t = (k: Tok['k'], v: unknown, re: string): [RegExp, (w: string) => Tok] => [new RegExp(`^(?:${re})(?![a-z])`), (w) => ({ k, v, w } as Tok)];
const LEX: [RegExp, (w: string) => Tok][] = [
  // section words before anything that shares letters with them
  t('sec', 'anupallavi', 'anu ?pallavi(?:yai|yil|ni|lo|yile|ku|kku|ye)?|pre[- ]?chorus|pre[- ]?hook'),
  t('sec', 'pallavi', 'pallavis?(?:yai|yil|ni|lo|yile|ku|kku|yude|ye)?|chorus(?:es)?|mukhda|refrains?'),
  t('sec', 'charanam', '(?:ch|s)aran(?:am|ams|athai|athil|athula|athile|athinu|athukku|am ?lo|amlo|amni|aththai|aththil|athe)|verses?|antaras?'),
  t('sec', 'interlude', 'interludes?(?:ai|il|la|lo|ni)?|instrumental (?:part|bit|section)s?|bridges?|music bits?'),
  t('sec', 'intro', 'intros?(?:vai|vil|la|lo|ni)?|introduction|openings?|thodakk(?:am|athil|athula)|thudakk(?:am|athil)|aarambam|arambam|modalu'),
  t('sec', 'outro', 'outros?(?:vai|vil|la|lo|ni)?|endings?|coda|mudiv(?:u|il|ula)|mugimpu|avasaanam'),
  t('sec', 'drop', 'drops?(?:ai|il|la|lo|ni)?(?= |$)'),
  t('sec', 'rap', 'raps?(?:la|lo|il)?(?: part| section)?'),
  t('sec', 'alapana', 'alapanas?|alaap|alap|aalap'),
  t('sec', 'kalpanaswaram', 'kalpana ?swarams?|swaram section'),
  t('sec', 'tihai', 'tihais?|theermanam|thirmanam'),
  // amounts
  t('amount', 0.5, 'a (?:little|bit|touch|tad)(?: bit)?|slightly|konjam|konjum|koncham|konchem|kurachu(?: koodi)?|kurach|oru pidi|thoda|kaasa'),
  t('amount', 2, '(?:a lot|much|way|far|really|very|totally)|romba|rumba|chaala|chala|valare|nalla'),
  // moods
  t('mood', 'sad', 'sad(?:der|ly)?|melanchol(?:y|ic)|sorrowful|heartbroken|sog(?:am|ama|amaa|amaga|amaana|a)|sok(?:am|ama|amga)|vishaad(?:am|amga|amaayi)|vishad(?:am|amga|amayi)|baadha(?:ga)?|badha(?:ga)?|dukh(?:am|amga|amaayi|athode)|sankad(?:am|amaayi|athode)'),
  t('mood', 'happy', 'happ(?:y|ier|ily)|cheerful|joyful|sunnier|bright(?:er)?|san(?:th|dh)osh(?:am|ama|amaa|amaga|amga|amaayi|athode|amaana)|santosh(?:am|amga)|aanandam(?:ga)?|anandam(?:ga|aayi)?|ullasam(?:ga)?|jolly(?:a|yaa|ga)?|magizhchi(?:ya|yaga)?'),
  t('mood', 'heroic', 'hero(?:ic)?|epic|powerful|bigger|grander|mass(?:a|aa|ga|aana)?|veer(?:am|ama|amga)|gambee?r(?:am|ama|amga|amaayi)|gambheer(?:am|amga|amaayi)'),
  t('mood', 'tense', 'tense|tenser|suspense(?:ful)?|scar(?:y|ier)|mysterious|dark(?:er)?|bhaya(?:m|mga|ma)|baya(?:m|ma|maa)|pedi(?:yode)?|thrill(?:er|ing)?'),
  t('mood', 'calm', 'calm(?:er|ly)?|peaceful|gentle|gentler|relaxed|amai(?:dh|th)i(?:ya|yaga|yaa)?|pra?shaantham(?:ga)?|prashantham(?:ga)?|sh?aantham(?:aayi|a|ga)?|shantham(?:aayi)?'),
  t('mood', 'romantic', 'romantic|loving|tender|kaa?dh?al(?:oda|aaga)?|prema(?:m|ga|mga|poorvam)?|pranayam(?:aayi)?'),
  // tempo words
  t('fast', 1, 'faster|quicker|speed(?: it)? up|speed(?:a|aa|ga)|fast(?:a|aa|ga)?|veg(?:am|ama|amaa|amaga|amga|athil)|vekam|vegathil|twaraga'),
  t('fast', -1, 'slower|slow(?: it)? down|slow(?:a|ga)?|me(?:dh|th|d)uv(?:a|aa|aaga)|nemmadi(?:ga)?|mella(?:ga|ma)?|melle|pathukke|pathuke'),
  // verbs of more than one word first
  t('verb', 'remove', 'take (?:out|away|off)|get rid of|cut out|strip out'),
  t('verb', 'unmute', 'un ?mute|turn (?:back )?on|bring back|switch on'),
  t('verb', 'mute', 'mute|silence|turn off|switch off|shut off'),
  t('verb', 'more', 'turn up|bring up|push up|crank up'),
  t('verb', 'less', 'turn down|bring down|pull down|tone down|pull back'),
  t('verb', 'add', 'bring in|put in|layer in'),
  t('verb', 'repeat', '(?:play|do|sing|use)(?= .*\\bagain\\b)'),
  t('verb', 'rewrite', 're ?write|re ?compose|re ?generate|re ?do|(?:new|another|(?:a )?different)(?= (?:melody|tune|idea|bass|drum|beat|part|line|groove|chords?|hook|strings|guitar|piano|keys|percussion))|(?:pudhu|puthu|puthiya|kotha|kottha|puthiyoru)'),
  t('verb', 'instead', 'instead of|in place of|rather than|(?:ku|kku) ?badhila|badulu|pakaram'),
  t('verb', 'solo', 'solo|only|just(?= the)|mattum|maathram|maatram|mathram'),
  t('verb', 'shorten', 'shorten|shorter|cut short|trim|half as long|chinnadhaa|chinnaga|churukk(?:u|uka)'),
  t('verb', 'extend', 'extend|lengthen|longer|twice as long|perusa'),
  t('verb', 'tighten', 'tighten|quanti[sz]e|tighter|line up'),
  t('verb', 'loosen', 'humani[sz]e|loosen|looser|more human'),
  t('verb', 'double', 'double|twice|rendu madangu|rettai|rettimpu|irattiyaakku|irattippu'),
  t('verb', 'halve', 'halve|half(?:[- ]time)?|paadhi|sagam|pakuthi'),
  t('verb', 'move', 'move|shift|transpose|raise(?= the (?:key|pitch|song))|lower(?= the (?:key|pitch|song))'),
  t('verb', 'loop', 'loop|cycle'),
  t('verb', 'add', 'add|put|include|insert|give|layer|place|serthu|serththu|ser(?:kka|u)|podu|poduu|kodu|cherchu|cherchandi|cherch|pettu|pettandi|veyi|vey|jodinchu|kalupu|cherkk?u(?:ka)?|cherthu|idu|vekku|kodukku'),
  t('verb', 'remove', 'remove|delete|cut|drop(?= the)|without|no(?= )|lose|eduth(?:udu|u ?vidu)|edu|neekk?u(?:vom)?|neekkam|vend(?:aam|am|a)|venaam|teese(?:y|yi|ey|yandi)|theesey(?:i)?|tolaginchu|vaddu|vodd?u|kalay(?:u|uka)|ozhivaakk(?:u|uka)|vendaa?'),
  t('verb', 'repeat', 'repeat|again|once more|one more time|(?:marubadi|marupadi)(?:yum)?|thirumba(?:vum)?|innoru (?:murai|thadava)|inkosaari|malli|mallee|marala|veendum|onnu ?koodi|pinneyum'),
  t('verb', 'more', 'more|increase|raise|louder|loud(?:a|ga)?|boost|up|extra|fuller|adh?igam(?:a|aa|aaga)?|athigam(?:a|aa)?|adhigappaduthu|koott?u(?:ka)?|innum|ekkuva(?:ga)?|penchu|penchandi|inka|kooduthal(?:aayi)?|koodu(?:thal)?|kooti'),
  t('verb', 'less', 'less|decrease|reduce|lower|quieter|quiet|softer|down|back off|fewer|kammi(?:ya|yaa|yaakku)?|kurai(?:kka|vaa|ththu)?|korai|koranju|korachu|takkuva(?:ga)?|thakkuva(?:ga)?|tagginchu|thagginchu|taggi|kurakk?(?:u|uka)|kurav(?:u|aayi)?'),
  t('verb', 'use', 'use|play(?= )'),
  t('verb', 'create', 'create|compose|generate|write me|make me|give me|uruvaakku|srishtinchu|undaakk(?:u|uka)'),
  t('verb', 'change', 'change|make|turn|switch|set|swap|replace|convert|maath(?:u|udu|i)|maatr(?:u|avum)|maaththu|pannu|aakk(?:u|uka)|maarchu|marchu|marchandi|cheyi|cheyyi|cheyandi|cheyyuka|maatt(?:u|uka)|write'),
  // the guide vocal (Phase 16)
  t('inst', '@guide', '(?:guide|scratch|demo)(?: (?:vocals?|voice|track|singer|melody|tune))|guide|sing(?:s|ing|ers?)?|paad(?:u|uka|andi|ikk?uka|ikk?u|inchu|inchandi|a ?v(?:ei|ai))'),
  // things that can be edited
  t('param', 'answer', 'answers?|repl(?:y|ies)|response|responses|call and response|badhil|bathil|javaabu|jawabu|marupadi|utharam'),
  t('param', 'harmony', 'harmon(?:y|ies)|second voice|double(?:d)? in thirds|thirds'),
  t('param', 'tempo', 'tempo|speed|bpm'),
  t('param', 'volume', 'volume|level|loudness|gain|sa(?:th|ththa|dd|tth)am|sath(?:th)?am|oli|dhwani|sabdam|shabdam'),
  t('param', 'reverb', 'reverb|room|space|spacious|roomier|wetter'),
  t('param', 'echo', 'echo|delay'),
  t('param', 'octave', 'octaves?|8va|sthayi|sthaayi'),
  t('param', 'gamaka', 'gamakas?(?:am|ams)?|ornaments?|gamakam|gamakalu|asaivu'),
  t('param', 'swing', 'swing|swung|shuffle'),
  t('param', 'chords', 'chords?|progression|harmonisation|harmonization'),
  t('param', 'raga', 'r(?:aa?g)(?:a|am|aa|athai|athil|amlo|amni|athe)'),
  t('param', 'key', 'key|sa(?= )|shruti|sruthi|suruthi|scale|pitch|tonic'),
  t('param', 'timing', 'timing|groove'),
  t('param', 'density', 'notes|hits|busyness|activity'),
  t('busy', 1, 'busier|busy|denser|complex|more complex|complicated|livelier|fill(?:ed)? out'),
  t('busy', -1, 'simpler|simple|sparser|sparse|thinner|thin(?: out)?|minimal|emptier|easier|simple(?:a|ga)|lagu(?:vaa|vaga)'),
  t('param', 'drone', 'drone|tanpura|tambura|thambura|shruti box'),
  t('param', 'left', 'left'), t('param', 'right', 'right'), t('param', 'centre', 'cent(?:re|er)|middle'),
  t('param', 'song', 'songs?|whole (?:song|thing)|entire (?:song|thing)|everything|paattu|paattai|paadal|paata(?:ni|lo)?|pattu|gaanam|ellam|ellaame|antha|muzhuvan|full song'),
  // instruments
  t('inst', 'flute', 'flutes?(?:ai|a|ni)?|bansuri|(?:pullaan?|pullan|oda|odak)?ku?zhal(?:ai)?|odakkuzhal|pullaanguzhal|pullanguzhal|pullankuzhal|venu(?:vu)?|murali|pillana ?grovi'),
  t('inst', 'violin', 'violins?(?:ai|a|ni)?|fiddle|vayalin'),
  t('inst', 'veena', 'veena(?:i|iyai|ni)?|veenai|vina'),
  t('inst', 'nadaswaram', 'n(?:a|aa)(?:dh?a|ga)swaram|nadhaswaram|nayanam'),
  t('inst', 'shehnai', 'shehnai|sannayi|sannai'),
  t('inst', 'sitar', 'sitar'), t('inst', 'santoor', 'santoor'), t('inst', 'sarangi', 'sarangi'),
  t('inst', 'harmonium', 'h?armonium'),
  t('inst', 'strings', 'strings?(?: section)?|orchestra'),
  t('inst', 'cello', 'cello'), t('inst', 'piano', 'pianos?(?:vai|ni)?|rhodes|electric piano'),
  t('inst', 'guitar', '(?:guitar|gitar|gittar)s?(?:ai|a|ni)?'),
  t('inst', 'bass', '(?:808s?|sub ?bass|bass(?: ?line| guitar)?)(?:ai|a|ni|inu)?'),
  t('inst', 'pad', 'pads?'), t('inst', 'choir', 'choir|chants?|chorus voices|crowd'),
  t('inst', 'brass', 'brass|trumpets?|horns?'), t('inst', 'sax', 'sax(?:ophone)?'),
  t('inst', 'whistle', 'whistles?|visil|veelai|eela'), t('inst', 'synth', 'synths?(?: lead)?'),
  t('inst', 'organ', 'organ'), t('inst', 'bells', 'bells?|mani|gantalu'), t('inst', 'marimba', 'marimba|kalimba'), t('inst', 'harp', 'harp'),
  t('inst', 'mridangam', 'm(?:ri|iru|ru)dh?angam'), t('inst', 'tabla', 'tabla'),
  t('inst', 'parai', 'parai|thappu|thappattai|dappu(?:lu)?|thavil|dholu'), t('inst', 'chenda', 'chenda(?: ?melam)?|melam'),
  t('inst', 'oud', 'oud'), t('inst', 'ney', 'ney'), t('inst', 'qanun', 'qanun|kanun'), t('inst', 'bonang', 'bonang'), t('inst', 'kendang', 'kendang'),
  t('inst', 'darbuka', 'darbuka|darbouka|doumbek|tabla baladi'),
  t('inst', 'drums', 'drums?(?:ai|a|ni|inu)?|drum ?kit|beats?(?! )|the beat|percussion|rhythm section|thaalam|taalam'),
  // the parts of the song by their job
  t('inst', '@lead', '(?:lead|main) (?:melody|tune|voice|vocal|line)|melod(?:y|ies)|tunes?|lead|vocals?|voice|mettu|meetu|raagam tune|eenam|paattu line|kural'),
  t('inst', '@hook', 'hook(?: line| melody| tune)?s?'),
  t('inst', '@counter', 'counter(?:[- ]?melody)?'),
  t('inst', '@keys', 'keys|keyboards?'),
  // harmony styles
  t('mode', 'film', 'film(?: style)?|jazz(?:y|ier)?|rich(?:er)?|colou?rful'), t('mode', 'pop', 'pop(?: style)?|four chords?|loop chords'), t('mode', 'modal', 'modal|plain(?:er)?|raga[- ]only'), t('mode', 'cinematic', 'cinematic|open(?: chords)?'), t('mode', 'drone', 'drone chords'),
  // ordinals
  t('ord', 1, 'first|1st|mu(?:dh|th)al(?:aavadhu)?|modhal|mothal|modati|aadyathe|onnaam(?:athe)?'),
  t('ord', 2, 'second|2nd|rend(?:aa|a)vadh?u|irandaa?vadh?u|rendo|rendava|randaam(?:athe)?|randamathe'),
  t('ord', 3, 'third|3rd|moonaa?vadh?u|moondraavadhu|moodo|moodava|moonnaam(?:athe)?'),
  t('ord', 4, 'fourth|4th'),
  t('ord', -1, 'last|final|kadai?si|kadasi|chivari|avasaanathe|avasana'),
  t('ord', 0, 'every|each|all(?: of)?(?: the)?|both|ell?a|ovvoru|anni|prathi|oro'),
  // places
  t('place', 'before', 'before|(?:ku|kku) ?munnadi|munnaadi|munnadi|mundu|munpu|munp'),
  t('place', 'after', 'after|following|(?:ku|kku) ?appuram|appuram|apparam|pinnaadi|tharuvatha|tarvata|kazhinj(?:u)?|sesham|shesham'),
  t('place', 'in', 'in|inside|during|on|for|over|of|la|lo|il'),
  t('place', 'to', 'to|into|as'), t('place', 'with', 'with|using'), t('place', 'by', 'by'),
  t('and', '', 'and|then|also|plus|but|um|mariyu|pinne|appram|matrum|kooda'),
];

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10, twelve: 12, sixteen: 16, oru: 1, rendu: 2, moonu: 3, naalu: 4, ettu: 8 };
const KEYS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const RAGA_NAMES: [string, string][] = [...RAGAS, ...WORLD_SCALES].flatMap((r) => [r.id, r.name, ...r.aliases].map((n): [string, string] => [norm(n), r.id])).filter(([n]) => n.length >= 4).sort((a, b) => b[0].length - a[0].length);
const RAGA_BY_KEY = new Map(RAGA_NAMES.slice().reverse());

/** A raga name starting at word i (up to three words), with the number of words it took. */
function ragaAt(words: string[], i: number): { id: string; n: number } | null {
  for (let n = Math.min(3, words.length - i); n >= 1; n--) {
    const k = words.slice(i, i + n).join('').replace(/[^a-z0-9]/g, '');
    for (const form of [k, k.replace(/(?:kku|ku|thukku|ththukku|il|ki|lo|la)$/, ''), k.replace(/(?:thukku|ththukku|ththil|thil|thula|thile|thilekku)$/, 'm')]) {
      const id = RAGA_BY_KEY.get(form);
      if (id) return { id, n };
    }
  }
  return null;
}

/** The sentence as tokens. */
export function tokenise(text: string): Tok[] {
  let s = ` ${text.toLowerCase()} `.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[“”"'’!?]/g, ' ').replace(/([,;])/g, ' $1 ').replace(/\.(?!\d)/g, ' ; ').replace(/\s+/g, ' ').trim();
  const out: Tok[] = [];
  while (s.length) {
    if (/^[,;]/.test(s)) { out.push({ k: 'and', w: s[0] }); s = s.slice(1).trim(); continue; }
    const num = /^([+-]?\d+(?:\.\d+)?) ?(bpm|beats per minute|%|percent|db|decibels?|semitones?|steps?|bars?|beats?|x|times)?(?![a-z0-9])/.exec(s);
    if (num) {
      const u = num[2] ?? '';
      const unit = /^b(pm|eats per)/.test(u) ? 'bpm' : /%|percent/.test(u) ? '%' : /^d/.test(u) ? 'db' : /^s/.test(u) ? 'semis' : /^bars?/.test(u) ? 'bars' : /^beats?/.test(u) ? 'beats' : /^(x|times)/.test(u) ? 'times' : undefined;
      out.push({ k: 'num', v: Number(num[1]), ...(unit ? { unit } : {}), w: num[0] } as Tok);
      s = s.slice(num[0].length).trim();
      continue;
    }
    const words = s.split(' ');
    const rg = ragaAt(words, 0);
    if (rg) { out.push({ k: 'raga', v: rg.id, w: words.slice(0, rg.n).join(' ') }); s = words.slice(rg.n).join(' '); continue; }
    const hit = LEX.find(([re]) => re.test(s));
    if (hit) {
      const w = hit[0].exec(s)![0];
      if (w.trim()) { out.push(hit[1](w)); s = s.slice(w.length).trim(); continue; }
    }
    const nw = NUMBER_WORDS[words[0]];
    if (nw !== undefined) {
      const unit = /^semitones?|^steps?/.test(words[1] ?? '') ? 'semis' : /^bars?/.test(words[1] ?? '') ? 'bars' : /^beats?/.test(words[1] ?? '') ? 'beats' : undefined;
      out.push({ k: 'num', v: nw, ...(unit ? { unit } : {}), w: words[0] } as Tok);
      s = words.slice(unit ? 2 : 1).join(' ');
      continue;
    }
    out.push({ k: 'word', w: words[0] });
    s = words.slice(1).join(' ');
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ what words point at

const kinds = (k: SectionKind | 'hook'): SectionKind[] => (k === 'hook' ? ['pallavi', 'drop'] : [k]);

/** Sections a clause names: kinds with their ordinals ("the second charanam", "every pallavi", "the last chorus"). */
function sectionsIn(toks: readonly Tok[], secs: readonly ContextSection[]): { index: number[]; at: number[] } {
  const index: number[] = [], at: number[] = [];
  toks.forEach((tk, i) => {
    if (tk.k !== 'sec') return;
    const of = secs.map((s, j) => (kinds(tk.v).includes(s.kind) ? j : -1)).filter((j) => j >= 0);
    const ord = toks[i - 1]?.k === 'ord' ? (toks[i - 1] as { v: number }).v : toks[i + 1]?.k === 'num' && !(toks[i + 1] as { unit?: string }).unit ? (toks[i + 1] as { v: number }).v : null;
    at.push(i);
    if (!of.length) return;
    if (ord === null || ord === 0) index.push(...of);
    else { const j = ord === -1 ? of[of.length - 1] : of[ord - 1]; if (j !== undefined) index.push(j); }
  });
  return { index: [...new Set(index)].sort((a, b) => a - b), at };
}

const spanOf = (s: ContextSection): Span => ({ from: s.start, to: s.end, name: s.name });

const label = (tr: Track) => `${tr.name} ${tr.patch?.id ?? ''} ${tr.patch?.name ?? ''} ${tr.instrument}`.toLowerCase();

/** Tracks a word means: an instrument by its sound, or a part of the song by its job. */
export function tracksFor(p: Project, word: string): string[] {
  const player = (tr: Track) => parsePlayer(tr.player)?.composer ?? playerOf(p, tr)?.composer;
  if (word === '@lead') { const l = leadTrackOf(p); return l ? [l.id] : []; }
  if (word === '@hook') return p.tracks.filter((x) => player(x) === 'hook').map((x) => x.id);
  if (word === '@counter') return p.tracks.filter((x) => player(x) === 'counter' || x.role === 'counter').map((x) => x.id);
  if (word === '@guide') return p.tracks.filter((x) => isGuide(p, x) || isSinger(x)).map((x) => x.id);
  if (word === '@keys') return p.tracks.filter((x) => player(x) === 'keys').map((x) => x.id);
  if (word === 'drums') return p.tracks.filter((x) => x.kind === 'drums').map((x) => x.id);
  if (word === 'bass') return p.tracks.filter((x) => x.kind === 'instrument' && (player(x) === 'bass' || x.role === 'bass' || /bass/.test(label(x)))).map((x) => x.id);
  const inst = INSTRUMENT_TABLE[word];
  const hit = p.tracks.filter((x) => x.kind !== 'audio' && inst?.match.test(label(x)));
  // by the track's own sound first ("strings" is not every track whose name mentions them)
  const exact = hit.filter((x) => inst.match.test(`${x.patch?.id ?? ''} ${x.patch?.name ?? ''} ${x.patch ? '' : x.instrument}`.toLowerCase()));
  return (exact.length ? exact : hit).map((x) => x.id);
}

export interface ClauseResult { text: string; actions: Action[]; note?: string }
export interface CommandResult {
  /** what was understood, clause by clause */
  clauses: ClauseResult[];
  actions: Action[];
  /** the sentence asks for a whole new song: `text` goes to interpret() in assistant.ts */
  create?: string;
  /** plain-language notes on what could not be done or was not understood */
  notes: string[];
}

const HOW = 'Try “make the charanam sadder”, “add a flute answer after every hook line” or “drums a little quieter”.';

/** One clause to actions. `last` is the clause before it, so "and a little slower" keeps its place. */
function clause(p: Project, toks: Tok[], last: { spans?: Span[]; tracks: string[] }): ClauseResult & { spans?: Span[]; tracks: string[] } {
  const text = toks.map((x) => x.w.trim()).join(' ').replace(/ ([,;])/g, '$1');
  const secs = sectionsOf(p);
  const has = (k: Tok['k'], v?: unknown) => toks.some((x) => x.k === k && (v === undefined || (x as { v?: unknown }).v === v));
  const get = <K extends Tok['k']>(k: K) => toks.find((x): x is Extract<Tok, { k: K }> => x.k === k);
  const all = <K extends Tok['k']>(k: K) => toks.filter((x): x is Extract<Tok, { k: K }> => x.k === k);
  const verb = (v: Verb) => has('verb', v);
  const placeAt = (v: Place) => toks.findIndex((x) => x.k === 'place' && x.v === v);

  const named = sectionsIn(toks, secs);
  // "the vocals" are the guide vocal in a song that has one, and what "add vocals" asks for in one that has none
  const sung = verb('add') || tracksFor(p, '@guide').length > 0;
  const insts = all('inst').map((x) => (sung && x.v === '@lead' && /^(?:vocals?|voice|kural)$/.test(x.w.trim()) ? '@guide' : x.v));
  const amount = get('amount')?.v ?? 1;
  const nums = all('num');
  const db = nums.find((x) => x.unit === 'db');
  const pct = nums.find((x) => x.unit === '%');
  const spans = named.index.length ? named.index.map((i) => spanOf(secs[i])) : undefined;
  const tracks = [...new Set(insts.flatMap((w) => tracksFor(p, w)))];
  const done = (actions: Action[], note?: string) => ({ text, actions, ...(note ? { note } : {}), ...(spans ? { spans } : last.spans && !has('param', 'song') ? {} : {}), tracks: tracks.length ? tracks : last.tracks });
  const no = (note: string) => done([], note);
  if (named.at.length && !named.index.length) return no(`This song has no ${toks[named.at[0]].w.trim()} section${secs.length ? ` (it has ${[...new Set(secs.map((s) => s.name).filter(Boolean))].slice(0, 6).join(', ')})` : ''}.`);
  const nameOf = (w: string) => (w.startsWith('@') ? { '@lead': 'lead melody', '@guide': 'guide vocal', '@hook': 'hook', '@counter': 'counter-melody', '@keys': 'keys' }[w] ?? w : INSTRUMENT_TABLE[w]?.name.toLowerCase() ?? w);
  const missing = insts.filter((w) => !tracksFor(p, w).length);
  const target = () => (tracks.length ? tracks : last.tracks);
  const everyone = p.tracks.filter((x) => x.role !== 'drone' && x.instrument !== 'tanpura').map((x) => x.id);

  // ---- tempo
  const fast = get('fast');
  const bpm = nums.find((x) => x.unit === 'bpm') ?? (has('param', 'tempo') ? nums.find((x) => !x.unit && x.v >= 30) : undefined);
  const tempoWord = has('param', 'tempo') || !!fast || !!bpm;
  if (tempoWord && !insts.length) {
    const place = spans ? { spans } : {};
    if (bpm) return done([{ do: 'tempo', bpm: Math.max(30, Math.min(300, bpm.v)), ...place }]);
    if (verb('double')) return done([{ do: 'tempo', factor: 2, ...place }]);
    if (verb('halve')) return done([{ do: 'tempo', factor: 0.5, ...place }]);
    const down = fast ? fast.v < 0 : verb('less');
    if (fast || verb('more') || verb('less')) {
      const by = pct ? pct.v / 100 : 0.1 * (amount === 2 ? 1.8 : amount);
      return done([{ do: 'tempo', factor: Math.round((down ? 1 - by : 1 + by) * 1000) / 1000, ...place }]);
    }
  }

  // ---- raga and key
  const raga = get('raga');
  if (raga && (has('param', 'raga') || verb('change') || verb('use') || verb('move') || placeAt('to') >= 0 || toks.length <= 2)) return done(raga.v === p.ragaId ? [] : [{ do: 'raga', raga: raga.v }], raga.v === p.ragaId ? 'The song is already in that raga.' : undefined);
  if (has('param', 'key') && !insts.length) {
    const letter = /\b(?:to|=|is|at)\s+([a-g])(#| sharp|b| flat)?(?=\s|$)/.exec(text);
    const semis = nums.find((x) => x.unit === 'semis' || !x.unit);
    const up = !(verb('less') || /\b(?:down|lower)\b/.test(text));
    if (letter) {
      const want = ((KEYS[letter[1]] + (letter[2] ? (/#|sharp/.test(letter[2]) ? 1 : -1) : 0)) % 12 + 12) % 12;
      let d = (((want - p.tonicMidi) % 12) + 12) % 12;
      if (d > 6) d -= 12;
      return done(d ? [{ do: 'key', semis: d }] : [], d ? undefined : 'The song is already in that key.');
    }
    if (semis || verb('more') || verb('less') || verb('move')) return done([{ do: 'key', semis: (up ? 1 : -1) * Math.max(1, Math.min(12, Math.round(semis?.v ?? 1))) }]);
  }

  // ---- drone
  const droneId = has('param', 'drone') ? p.tracks.filter((x) => x.role === 'drone' || x.instrument === 'tanpura').map((x) => x.id) : [];
  if (has('param', 'drone') && !has('param', 'volume') && !verb('more') && !verb('less')) {
    const on = !(verb('remove') || verb('mute'));
    return !on && !droneId.length ? no('There is no tanpura drone in this song.') : done([{ do: 'drone', on }]);
  }

  // ---- a guide vocal: "add a guide vocal", "sing the swaras", "let a man sing the hook"
  if (insts.includes('@guide')) {
    const low = /\b(?:male|man|men|boy|aan|purusha|magavaari)\b|\b(?:low|lower|deep|deeper) (?:voice|vocals?|singer|guide)/.test(text);
    const high = /\b(?:female|woman|women|girl|lady|penn?|sth?ree|aadavaari)\b|\b(?:high|higher) (?:voice|vocals?|singer|guide)/.test(text);
    const sings = /\b(?:sargam|swar(?:a|as|am|ams|alu|angal|angalai)?)\b/.test(text) ? 'swaras' as const : /\b(?:words?|lyrics?|varigal|sahithyam|sahityam|saahityam)\b/.test(text) ? 'words' as const : /\b(?:aa+h?|vowels?|hum(?:ming)?)\b/.test(text) ? 'vowel' as const : undefined;
    const other = (['remove', 'mute', 'unmute', 'solo', 'more', 'less', 'tighten', 'loosen', 'instead', 'repeat', 'loop'] as Verb[]).some(verb) || all('param').some((x) => !['song', 'track', 'key'].includes(x.v)) || (verb('change') && insts.some((w) => INSTRUMENT_TABLE[w]) && placeAt('to') >= 0);
    if (low || high || sings || !other) {
      const of = insts.find((w) => w !== '@guide' && w !== '@lead');
      const source = of ? tracksFor(p, of)[0] : undefined;
      if (of && !source) return no(`There is no ${nameOf(of)} track to sing.`);
      if (!source && !leadTrackOf(p)) return no('There is no tune to sing yet.');
      return done([{ do: 'guide', ...(source ? { track: source } : {}), ...(high && !low ? { voice: 'high' as const } : low && !high ? { voice: 'low' as const } : {}), ...(sings ? { sings } : {}) }]);
    }
  }

  // ---- answers and harmonies
  if (has('param', 'harmony') && !verb('remove')) {
    const lead = tracks[0] ?? tracksFor(p, '@lead')[0];
    if (!lead) return no('There is no melody track to harmonise.');
    return done([{ do: 'harmony', track: lead, steps: /\b(?:below|lower|under|keezhe|kindha|thaazhe)\b/.test(text) ? -2 : 2, ...(spans ? { spans } : {}) }]);
  }
  if (has('param', 'answer') && !verb('remove')) {
    const inst = INSTRUMENT_TABLE[insts.find((w) => !w.startsWith('@')) ?? 'flute'];
    // "after every hook line": the sections the hook lives in
    const hookSecs = insts.includes('@hook') || has('sec', 'hook') ? secs.filter((s) => s.kind === 'pallavi' || s.kind === 'drop').map(spanOf) : undefined;
    const sp = spans ?? (hookSecs?.length ? hookSecs : undefined);
    return done([{ do: 'add', composer: 'counter', style: 'answer', preset: inst.composer === 'drums' || inst.composer === 'perc' ? 'ind.bansuri' : inst.preset, name: `${inst.name} answers`, answers: true, ...(sp ? { spans: sp } : {}) }]);
  }

  // ---- sections: repeat, move, delete, shorten, insert (no instrument named)
  const before = placeAt('before'), after = placeAt('after');
  if (named.at.length && !insts.length && !get('mood') && !get('busy')) {
    const rel = before >= 0 ? before : after;
    const secOf = (from: number, to: number) => sectionsIn(toks.slice(from, to), secs).index;
    const main = rel >= 0 ? secOf(0, rel) : named.index;
    const ref = rel >= 0 ? secOf(rel, toks.length) : [];
    // "after the interlude", when there are several: the one that comes next after the section being moved
    const near = ref.find((r) => main.length > 0 && r > main[0]) ?? ref[before >= 0 ? 0 : ref.length - 1];
    const spot = ref.length ? (before >= 0 ? near : near + 1) : undefined;
    if (verb('loop')) return done([{ do: 'loop', span: spanOf(secs[named.index[0]]) }]);
    if (verb('repeat') && main.length) return done([{ do: 'section', op: 'repeat', index: main[0], ...(spot !== undefined ? { before: spot } : {}) }]);
    if (verb('move') && main.length && spot !== undefined) return done([{ do: 'section', op: 'move', index: main[0], before: spot }]);
    if (verb('remove') && main.length) return done([...main].reverse().map((i): Action => ({ do: 'section', op: 'delete', index: i })));
    if ((verb('shorten') || verb('halve')) && main.length) {
      const bars = nums.find((x) => x.unit === 'bars'), beats = nums.find((x) => x.unit === 'beats');
      const bar = p.timeSig.num * (4 / p.timeSig.den);
      return done(main.map((i): Action => { const len = secs[i].end - secs[i].start; return { do: 'section', op: 'shorten', index: i, beats: bars ? bars.v * bar : beats ? beats.v : Math.max(bar, Math.round(len / 2 / bar) * bar) }; }));
    }
    if ((verb('extend') || verb('double')) && main.length) return done([{ do: 'section', op: 'repeat', index: main[0] }]);
  }
  if (verb('add') && !insts.length) {
    // "add a drop before the last pallavi": the first section word is the new one, even when the song has none yet
    const i = toks.findIndex((x) => x.k === 'sec');
    if (i >= 0) {
      const kind = (toks[i] as { v: SectionKind | 'hook' }).v;
      const rel = before >= 0 ? before : after;
      const ref = rel >= 0 ? sectionsIn(toks.slice(rel), secs).index : [];
      const at = ref.length ? (before >= 0 ? ref[0] : ref[ref.length - 1] + 1) : secs.length;
      const k: SectionKind = kind === 'hook' ? 'pallavi' : kind;
      const same = secs.findIndex((s) => s.kind === k);
      if (same >= 0 && k !== 'drop' && k !== 'interlude') return done([{ do: 'section', op: 'repeat', index: same, before: at }]);
      const bars = nums.find((x) => x.unit === 'bars');
      return done([{ do: 'section', op: 'insert', index: at, kind: k, name: k[0].toUpperCase() + k.slice(1), beats: bars ? bars.v * p.timeSig.num * (4 / p.timeSig.den) : k === 'drop' || k === 'interlude' ? 32 : 16 }]);
    }
  }

  // ---- change an instrument: "violin instead of the flute", "change the lead to violin", "play the melody on veena"
  const instead = toks.findIndex((x) => x.k === 'verb' && x.v === 'instead');
  const instAt = toks.map((x, i) => (x.k === 'inst' ? i : -1)).filter((i) => i >= 0);
  if (instead >= 0 && instAt.length >= 2) {
    const fresh = toks[instAt.find((i) => i < instead) ?? instAt[0]] as { v: string }, old = toks[instAt.find((i) => i > instead) ?? instAt[1]] as { v: string };
    // South Indian word order: "flute badulu violin" names the old sound first
    const postposed = /badulu|badhila|pakaram/.test(toks[instead].w);
    const [from, to] = postposed ? [fresh.v, old.v] : [old.v, fresh.v];
    const id = tracksFor(p, from)[0];
    return id && INSTRUMENT_TABLE[to] ? done([{ do: 'sound', track: id, preset: INSTRUMENT_TABLE[to].preset }]) : no(`There is no ${nameOf(from)} track to change.`);
  }
  const toAt = Math.max(placeAt('to'), placeAt('with'), (verb('use') || verb('change')) ? toks.findIndex((x) => x.k === 'place' && x.w.trim() === 'on') : -1);
  if (instAt.length >= 2 && toAt > instAt[0] && instAt.some((i) => i > toAt) && (verb('change') || verb('use')) && !verb('add')) {
    const from = (toks[instAt[0]] as { v: string }).v, to = (toks[instAt.find((i) => i > toAt)!] as { v: string }).v;
    const id = tracksFor(p, from)[0];
    if (!id) return no(`There is no ${nameOf(from)} track to change.`);
    if (INSTRUMENT_TABLE[to] && (INSTRUMENT_TABLE[to].composer === 'drums' || INSTRUMENT_TABLE[to].composer === 'perc') === (p.tracks.find((x) => x.id === id)!.kind === 'drums')) return done([{ do: 'sound', track: id, preset: INSTRUMENT_TABLE[to].preset }]);
  }

  // ---- mood
  const mood = get('mood');
  if (mood && !insts.length) return done([{ do: 'mood', mood: mood.v, ...(spans ? { spans } : last.spans && !has('param', 'song') ? { spans: last.spans } : {}) }]);

  // ---- tracks: mute, solo, remove, add
  const say = (w: string) => `There is no ${nameOf(w)} track in this song.${INSTRUMENT_TABLE[w] || w === '@guide' ? ` “Add ${nameOf(w)}” makes one.` : ''}`;
  if (verb('unmute') && insts.length) return tracks.length ? done([{ do: 'mute', tracks, on: false }]) : no(say(insts[0]));
  if (verb('mute') && (insts.length || droneId.length)) { const ids = tracks.length ? tracks : droneId; return ids.length ? done([spans ? { do: 'silence', tracks: ids, spans } : { do: 'mute', tracks: ids, on: true }]) : no(say(insts[0])); }
  if (verb('solo') && insts.length && !verb('add')) return tracks.length ? done([{ do: 'solo', tracks, on: true }]) : no(say(insts[0]));
  if (has('param', 'gamaka')) {
    const ids = tracks.length ? tracks : tracksFor(p, '@lead');
    return ids.length ? done([{ do: 'gamaka', tracks: ids, more: !(verb('less') || verb('remove')), ...(spans ? { spans } : {}) }]) : no('There is no melody track for gamakas.');
  }
  if (has('param', 'chords') && (verb('change') || verb('rewrite') || verb('use') || get('mode') || get('mood') || verb('more'))) return done([{ do: 'chords', mode: get('mode')?.v ?? 'film', ...(spans ? { spans } : {}) }]);
  if (verb('remove') && insts.length) return tracks.length ? done([spans ? { do: 'silence', tracks, spans } : { do: 'remove', tracks }]) : no(say(insts[0]));
  if (has('param', 'reverb') || has('param', 'echo')) {
    const ids = tracks.length ? tracks : last.tracks.length ? last.tracks : tracksFor(p, '@lead');
    return done([{ do: 'send', tracks: ids, to: has('param', 'echo') ? 'echo' : 'reverb', by: (verb('less') || verb('remove') ? -1 : 1) * 0.2 * amount }]);
  }
  const side = has('param', 'left') ? -0.6 : has('param', 'right') ? 0.6 : has('param', 'centre') ? 0 : null;
  if (side !== null && insts.length) return tracks.length ? done([{ do: 'pan', tracks, pan: side }]) : no(say(insts[0]));
  if (has('param', 'octave') && insts.length) return tracks.length ? done([{ do: 'octave', tracks, octaves: verb('less') || /\b(?:down|lower|below|keezhe|kindha|thaazhe)\b/.test(text) ? -1 : 1, ...(spans ? { spans } : {}) }]) : no(say(insts[0]));
  if (verb('tighten') || verb('loosen') || has('param', 'swing')) {
    const ids = tracks.length ? tracks : last.tracks.length ? last.tracks : p.tracks.filter((x) => x.kind === 'drums').map((x) => x.id);
    return done([{ do: 'timing', tracks: ids, how: has('param', 'swing') ? 'swing' : verb('loosen') ? 'humanize' : 'quantize', ...(spans ? { spans } : {}) }]);
  }

  // ---- busier, simpler, more or fewer notes, a new idea
  const busy = get('busy');
  const notes = has('param', 'density');
  const ids = tracks.length ? tracks : [];
  const rewritable = (xs: string[]) => xs.filter((id) => { const x = p.tracks.find((y) => y.id === id); return x && x.kind !== 'audio' && playerOf(p, x); });
  if (busy || (notes && (verb('more') || verb('less')))) {
    const up = busy ? busy.v > 0 : verb('more');
    const list = rewritable(ids.length ? ids : last.tracks.length && !spans ? last.tracks : everyone.filter((id) => !tracksFor(p, '@lead').includes(id)));
    if (insts.length && !list.length) return no(say(insts[0]));
    const by = 0.25 * (amount === 2 ? 1.6 : amount);
    return done([{ do: 'rewrite', tracks: list, complexity: up ? by : -by, intensity: up ? by : -by, ...(spans ? { spans } : {}) }]);
  }
  if (verb('rewrite')) {
    const list = rewritable(ids.length ? ids : spans ? everyone : tracksFor(p, '@lead'));
    if (insts.length && !list.length) return no(say(insts[0]));
    if (has('param', 'chords')) return done([{ do: 'chords', mode: 'film', ...(spans ? { spans } : {}) }]);
    return done([{ do: 'rewrite', tracks: list, fresh: true, ...(spans ? { spans } : {}) }]);
  }

  // ---- louder and softer
  const louder = verb('more') || /\bloud/.test(text), softer = verb('less') || /\b(?:soft|quiet)/.test(text);
  if ((louder || softer) && (insts.length || droneId.length || has('param', 'volume') || (last.tracks.length && !spans))) {
    const list = tracks.length ? tracks : droneId.length ? droneId : insts.length ? [] : last.tracks.length ? last.tracks : everyone;
    if (!list.length) return no(say(insts[0]));
    const by = db ? Math.abs(db.v) : 3 * amount;
    return done([{ do: 'level', tracks: list, db: softer && !/\blouder\b/.test(text) ? -by : by, ...(spans ? { spans } : {}) }]);
  }
  if (mood && insts.length && spans) return done([{ do: 'mood', mood: mood.v, spans }]);

  // ---- add an instrument
  if ((verb('add') || placeAt('with') >= 0 || verb('use')) && insts.length) {
    const acts: Action[] = insts.filter((w) => !w.startsWith('@')).map((w): Action => {
      const x = INSTRUMENT_TABLE[w];
      return { do: 'add', composer: x.composer, style: x.style, preset: x.preset, name: x.name, ...(spans ? { spans } : {}) };
    });
    if (insts.includes('@hook')) acts.push({ do: 'add', composer: 'hook', style: 'loop4', preset: 'lead.vocal', name: 'Hook', ...(spans ? { spans } : {}) });
    if (insts.includes('@counter')) acts.push({ do: 'add', composer: 'counter', style: 'line', preset: 'str.violin', name: 'Counter-melody', ...(spans ? { spans } : {}) });
    if (acts.length) return done(acts);
  }
  if (mood) return done([{ do: 'mood', mood: mood.v, ...(spans ? { spans } : {}) }]);
  if (missing.length && target().length === 0) return no(say(missing[0]));
  return no(`I did not understand “${text.trim()}”. ${HOW}`);
}

/** Does the sentence ask for a whole new song? */
function wantsSong(toks: readonly Tok[], text: string): boolean {
  // "make a guide vocal"
  if (toks.some((x) => x.k === 'inst' && x.v === '@guide' && /guide|scratch|demo/.test(x.w))) return false;
  if (toks.some((x) => x.k === 'verb' && x.v === 'create')) return true;
  // "write a new melody for the charanam" is an edit of this song
  if (toks.some((x) => x.k === 'sec' || (x.k === 'verb' && x.v === 'rewrite'))) return false;
  return /^\s*(?:please )?(?:make|write|create|compose|generate|i want)\s+(?:me\s+)?(?:a|an|some)\s+(?!little|bit|lot)(?:[\w'-]+\s+){0,6}(?:song|track|tune|beat|bgm|arrangement|melody|number|theme|piece|instrumental|score|cue|bhajan|kuthu|ballad)\b/.test(text.toLowerCase());
}

const meaningful = (toks: readonly Tok[]) => toks.some((x) => x.k !== 'word' && x.k !== 'place' && x.k !== 'and' && x.k !== 'ord');
/** Can these tokens stand as a clause of their own (an act, not just more names)? */
const acts = (toks: readonly Tok[]) => toks.some((x) => ['verb', 'mood', 'fast', 'busy', 'num'].includes(x.k) || (x.k === 'param' && !['song', 'track'].includes(x.v)));

/** Reads a sentence against the open project: what it would do, clause by clause, without changing anything. */
export function parseCommand(text: string, p: Project): CommandResult {
  const toks = tokenise(text);
  if (!meaningful(toks)) return { clauses: [], actions: [], notes: text.trim() ? [`I did not understand that. ${HOW}`] : [] };
  if (wantsSong(toks, text)) return { clauses: [{ text: text.trim(), actions: [{ do: 'create', text }] }], actions: [{ do: 'create', text }], create: text, notes: [] };
  // clauses: cut at "and", "then" and commas, when what follows says something to do
  const parts: Tok[][] = [[]];
  toks.forEach((x, i) => {
    if (x.k !== 'and') { parts[parts.length - 1].push(x); return; }
    const rest = toks.slice(i + 1);
    const stop = rest.findIndex((y) => y.k === 'and');
    const next = stop < 0 ? rest : rest.slice(0, stop);
    if (acts(next) && acts(parts[parts.length - 1])) parts.push([]);
  });
  let q = p;
  let last: { spans?: Span[]; tracks: string[] } = { tracks: [] };
  const clauses: ClauseResult[] = [];
  for (const part of parts) {
    if (!meaningful(part)) continue;
    const r = clause(q, part, last);
    clauses.push({ text: r.text, actions: r.actions, ...(r.note ? { note: r.note } : {}) });
    last = { spans: r.spans ?? last.spans, tracks: r.tracks };
    // a section edit moves the ones after it: the next clause is read against the song as it will be
    for (const a of r.actions) if (a.do === 'section') q = applyAction(q, a);
  }
  return { clauses, actions: clauses.flatMap((c) => c.actions), notes: clauses.flatMap((c) => (c.note ? [c.note] : [])) };
}
