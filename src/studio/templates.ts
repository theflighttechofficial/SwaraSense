// Project templates (Phase 17, FEATURES.md F17.4): a place to start from, by film situation and style. A template sets
// the tracks with their players and sounds, the sections with their energy, tempo, raga, chords and a rough mix, and has
// no notes of its own (only a tanpura drone, where the style has one); the players can write the parts at once. The user
// can keep any project as a template of their own, on this device only.
// The situations and their song forms are this app's own; the ragas are chosen from the moods in src/theory/ragas.ts.
import { create } from 'zustand';
import { PROFILE_BY_ID, type FormSection, type StyleProfile } from '../compose/styles';
import type { ComposerId } from '../compose/part';
import { getRaga } from '../theory/ragas';
import { buildProjectFromProfile, droneTrack, emptyFromProfile, type ProfileProjectOptions } from './fromProfile';
import { libraryKV } from './library/kv';
import { applyMixStyle, applyVocalChain, MIX_STYLES, VOCAL_PRESETS } from './mixpresets';
import { blankProject, defaultMix, migrateProject, newTrack, projectForFile, uid, type Project, type Track } from './model';

export const TEMPLATE_GROUPS = ['Film songs', 'Dance', 'Background score', 'Classical and devotional', 'World', 'Recording'] as const;
export type TemplateGroup = (typeof TEMPLATE_GROUPS)[number];

export interface Template {
  id: string;
  /** the film situation, or what it is for */
  name: string;
  group: TemplateGroup;
  /** one plain line: what you get */
  plain: string;
  /** style profile it is played in; absent for recording templates */
  profile?: string;
  /** a song form of its own, or the id of one of the profile's forms (absent = the profile's first) */
  form?: FormSection[] | string;
  raga: string;
  bpm?: number;
  /** quick mix (mixpresets.ts MIX_STYLES) the project starts with */
  mix: string;
  /** recording templates: audio tracks instead of players */
  record?: 'voice' | 'band';
}

const sec = (name: string, kind: FormSection['kind'], lines: number, energy: number, players?: ComposerId[], rest?: number): FormSection =>
  ({ kind, name, lines, energy, ...(players ? { players } : {}), ...(rest ? { rest } : {}) });

export const TEMPLATES: readonly Template[] = [
  { id: 'love-duet', name: 'Love duet', group: 'Film songs', profile: 'tMelody', raga: 'abheri', mix: 'vocal', plain: 'A sung-style lead with flute answers, guitar and a soft beat, in two verses.' },
  { id: 'first-meeting', name: 'First meeting', group: 'Film songs', profile: 'c26Melody', raga: 'mohanam', mix: 'vocal', plain: 'A light, sparse melody of today that opens up at the refrain.' },
  { id: 'hero-entry', name: 'Hero entry', group: 'Film songs', profile: 'heroOrchestral', raga: 'nattai', mix: 'cinematic', plain: 'A pulse, a brass and string theme that keeps adding layers, a short pause and the climax.' },
  { id: 'heartbreak', name: 'Heartbreak', group: 'Film songs', profile: 'tSoup', raga: 'shivaranjani', mix: 'vocal', plain: 'A slow violin tune with flute answers that leaves room for the words.' },
  { id: 'friends', name: 'Friends on the road', group: 'Film songs', profile: 'tIndie', raga: 'hamsadhwani', mix: 'balanced', plain: 'A guitar tune, whistle answers and an easy, swung beat.' },
  { id: 'village-song', name: 'Village song', group: 'Film songs', profile: 'folkOrchestral80s', raga: 'shuddha-saveri', mix: 'balanced', plain: 'Flute and strings over a moving bass, with folk drums under them.' },
  { id: 'rap-hook', name: 'Rap with a sung hook', group: 'Film songs', profile: 'tRap', raga: 'shubhapantuvarali', mix: 'club', plain: 'A veena loop over a boom-bap beat and a hook that comes back; the rap goes over the verses.' },
  {
    id: 'lullaby', name: 'Lullaby', group: 'Film songs', profile: 'malayalamMelody', raga: 'neelambari', bpm: 68, mix: 'vocal', plain: 'A violin tune over guitar and strings in the lullaby raga, quiet from start to end.',
    form: [sec('Rocking', 'intro', 2, 0.15, ['guitar']), sec('Thalattu', 'pallavi', 4, 0.3, ['melody', 'guitar', 'strings']), sec('Hum', 'interlude', 2, 0.3, ['counter', 'guitar', 'strings']),
      sec('Second verse', 'charanam', 4, 0.35, ['melody', 'guitar', 'strings', 'bass']), sec('Thalattu', 'pallavi', 4, 0.3, ['melody', 'guitar', 'strings', 'bass']), sec('Asleep', 'outro', 2, 0.1, ['guitar', 'strings'])],
  },

  { id: 'street-dance', name: 'Street dance (kuthu)', group: 'Dance', profile: 'tKuthu', raga: 'mohanam', mix: 'club', plain: 'A nadaswaram hook over parai and a dance kick.' },
  { id: 'mass-anthem', name: 'Mass anthem', group: 'Dance', profile: 'massHookAnthem', raga: 'gambhiranata', mix: 'club', plain: 'Drums first, a pause for the cheers, then the drop with a short chant hook.' },
  { id: 'wedding-dance', name: 'Wedding dance', group: 'Dance', profile: 'hindiDholDance', raga: 'hamsadhwani', mix: 'club', plain: 'Dhol with a dance kit, a shehnai hook and harmonium.' },
  { id: 'remix', name: 'Retro remix', group: 'Dance', profile: 'tRetro', raga: 'keeravani', mix: 'club', plain: 'A flute and string tune over a modern house beat.' },
  {
    id: 'reel-hook', name: 'Reel hook, 30 seconds', group: 'Dance', profile: 'massHookAnthem', raga: 'mohanam', mix: 'club', plain: 'Only the hook, long enough for a short video.',
    form: [sec('Count in', 'intro', 1, 0.5, ['drums', 'perc', 'bass']), sec('Hook', 'drop', 4, 1), sec('Answer', 'pallavi', 2, 0.8), sec('Hook', 'drop', 2, 1)],
  },

  {
    id: 'title-theme', name: 'Title theme', group: 'Background score', profile: 'cinematic', raga: 'kalyani', mix: 'cinematic', plain: 'A minute and a half: harp and strings, a violin theme, a choir answer, then everyone.',
    form: [sec('First light', 'intro', 2, 0.2, ['keys', 'strings']), sec('Theme', 'pallavi', 4, 0.5, ['melody', 'keys', 'strings', 'bass']), sec('Answer', 'interlude', 2, 0.55, ['counter', 'keys', 'strings', 'bass']),
      sec('Theme, fuller', 'pallavi', 4, 0.8, undefined, 1), sec('Theme, all in', 'drop', 4, 1), sec('Fade', 'outro', 1, 0.3, ['keys', 'strings'])],
  },
  {
    id: 'emotional-scene', name: 'Emotional scene', group: 'Background score', profile: 'cinematic', raga: 'sahana', bpm: 72, mix: 'cinematic', plain: 'Harp alone, a violin tune, strings under it, one swell and a quiet end.',
    form: [sec('Alone', 'intro', 2, 0.15, ['keys']), sec('The tune', 'pallavi', 4, 0.35, ['melody', 'keys']), sec('Strings join', 'pallavi', 4, 0.55, ['melody', 'keys', 'strings', 'bass']),
      sec('Swell', 'interlude', 2, 0.75, ['counter', 'keys', 'strings', 'bass']), sec('Let go', 'outro', 2, 0.2, ['keys', 'strings'])],
  },
  {
    id: 'suspense', name: 'Suspense', group: 'Background score', profile: 'cinematic', raga: 'todi', bpm: 72, mix: 'cinematic', plain: 'Strings that close in, a held breath, and the reveal.',
    form: [sec('Alone', 'intro', 1, 0.15, ['strings']), sec('Something moves', 'interlude', 3, 0.35, ['strings', 'bass', 'keys']), sec('Closer', 'interlude', 3, 0.6, ['strings', 'bass', 'keys', 'drums']),
      sec('Held breath', 'interlude', 1, 0.2, ['strings'], 4), sec('Reveal', 'drop', 2, 1), sec('After', 'outro', 1, 0.25, ['strings', 'keys'])],
  },
  {
    id: 'chase', name: 'Chase', group: 'Background score', profile: 'c26Anthem', raga: 'atana', bpm: 150, mix: 'cinematic', plain: 'A minute of drums and bass that never lets go, with one stop before the last run.',
    form: [sec('Pulse', 'intro', 2, 0.4, ['bass', 'drums']), sec('Run', 'pallavi', 4, 0.75), sec('Corner', 'interlude', 2, 0.6, ['strings', 'drums', 'perc', 'bass']), sec('Run, higher', 'pallavi', 4, 0.9),
      sec('Stop', 'interlude', 1, 0.4, ['strings'], 2), sec('Last run', 'drop', 4, 1), sec('Hit', 'outro', 1, 0.6)],
  },
  {
    id: 'montage', name: 'Montage', group: 'Background score', profile: 'indie', raga: 'bilahari', bpm: 100, mix: 'balanced', plain: 'A guitar pattern that gathers players, for time passing on screen.',
    form: [sec('Morning', 'intro', 2, 0.25, ['guitar']), sec('Moving', 'pallavi', 4, 0.5, ['melody', 'guitar', 'bass', 'drums']), sec('More', 'pallavi', 4, 0.7), sec('Turn', 'interlude', 2, 0.6, ['counter', 'guitar', 'strings', 'bass'], 1),
      sec('Everything', 'drop', 4, 0.95), sec('Evening', 'outro', 2, 0.3, ['guitar', 'strings'])],
  },
  { id: 'gamelan-cue', name: 'Gamelan film cue', group: 'Background score', profile: 'gamelanFilm', raga: 'gamelan-slendro', mix: 'cinematic', plain: 'Metals alone, gongs and strings, drums, then the full cue.' },

  { id: 'kriti', name: 'Carnatic kriti', group: 'Classical and devotional', profile: 'carnaticKriti', raga: 'kalyani', mix: 'balanced', plain: 'Alapana, pallavi, anupallavi, charanam, swaras and a closing tihai, on violin with mridangam and tanpura.' },
  { id: 'prayer', name: 'Prayer song', group: 'Classical and devotional', profile: 'devotionalBhajan', raga: 'sindhu-bhairavi', mix: 'vocal', plain: 'A bhajan that a group can sing back, with harmonium and tabla; it speeds up at the end.' },
  { id: 'temple-festival', name: 'Temple festival', group: 'Classical and devotional', profile: 'keralaMelam', raga: 'madhyamavati', mix: 'balanced', plain: 'Chenda and ilathalam that build in stages, with horn calls and a double-reed tune.' },
  { id: 'khayal', name: 'Hindustani khayal', group: 'Classical and devotional', profile: 'hindustaniKhayal', raga: 'behag', mix: 'balanced', plain: 'A slow opening on sarangi, the composition, then fast taans over teentaal.' },
  { id: 'meditation', name: 'Meditation', group: 'Classical and devotional', profile: 'meditation', raga: 'revati', mix: 'cinematic', plain: 'A flute in no hurry over a tanpura and a soft choir. No drums.' },

  { id: 'ghazal', name: 'Ghazal evening', group: 'World', profile: 'hindiGhazalLight', raga: 'bageshri', mix: 'vocal', plain: 'Slow couplets on sarangi, with santoor answers, harmonium and tabla.' },
  { id: 'tarab', name: 'Arabic song', group: 'World', profile: 'maqamTarab', raga: 'maqam-bayati', mix: 'balanced', plain: 'Oud and ney take turns over qanun, strings and darbuka, in maqam Bayati.' },
  { id: 'kpop-dance', name: 'K-pop dance', group: 'World', profile: 'kpopDance', raga: 'keeravani', mix: 'club', plain: 'Verse, pre-chorus, chorus and a dance break over a four-on-the-floor beat.' },
  { id: 'amapiano', name: 'Amapiano', group: 'World', profile: 'amapianoLogDrum', raga: 'mohanam', mix: 'club', plain: 'A house groove around a log-drum bass and electric piano chords.' },

  { id: 'sing-tanpura', name: 'Sing over a tanpura', group: 'Recording', record: 'voice', raga: 'mohanam', bpm: 72, mix: 'balanced', plain: 'A tanpura, a lead voice track with a vocal chain, and one for a second voice.' },
  { id: 'record-band', name: 'Record a band', group: 'Recording', record: 'band', raga: 'kalyani', bpm: 96, mix: 'balanced', plain: 'Five audio tracks (two voices, guitar, keys, drums), a click and a count-in.' },
];

export const templateFor = (id: string): Template | undefined => TEMPLATES.find((t) => t.id === id);

/** The style of a template, with the template's own song form in it when it has one and only the players that form uses. */
export function templateProfile(t: Template): StyleProfile | null {
  const p = t.profile ? PROFILE_BY_ID[t.profile] : undefined;
  if (!p) return null;
  if (!Array.isArray(t.form)) return p;
  const everyone = t.form.some((s) => !s.players), used = new Set(t.form.flatMap((s) => s.players ?? []));
  const players = everyone ? p.players : Object.fromEntries(Object.entries(p.players).filter(([id]) => used.has(id as ComposerId)));
  return { ...p, players, forms: [{ id: t.id, name: t.name, sections: t.form }] };
}

export type TemplateOptions = Pick<ProfileProjectOptions, 'raga' | 'sa' | 'bpm' | 'seed'>;

function optionsFor(t: Template, p: StyleProfile, o: TemplateOptions): ProfileProjectOptions {
  const raga = o.raga ?? t.raga;
  return {
    raga, seed: o.seed ?? 1, bpm: o.bpm ?? t.bpm ?? p.tempo.default, name: `${t.name} in ${getRaga(raga).name}`,
    form: typeof t.form === 'string' ? Math.max(0, p.forms.findIndex((f) => f.id === t.form)) : 0,
    ...(o.sa !== undefined ? { sa: o.sa } : {}),
  };
}

const mixed = (t: Template, p: Project): Project => {
  const style = MIX_STYLES.find((m) => m.id === t.mix);
  return style ? applyMixStyle(p, style) : p;
};

/** Audio tracks ready to record: named, panned, with a vocal chain on the lead voice and the lead armed. */
function recordingProject(t: Template, o: TemplateOptions): Project {
  const sa = o.sa ?? 61, raga = o.raga ?? t.raga, beats = 64;
  const preset = (id: string) => VOCAL_PRESETS.find((v) => v.id === id)?.mix ?? {};
  const audio = (name: string, i: number, mix: Partial<Track['mix']> = {}): Track => { const x = newTrack('audio', name, i); return { ...x, mix: defaultMix({ reverb: 0.15, ...mix }) }; };
  const tracks: Track[] = t.record === 'voice'
    ? [audio('Lead voice', 0), audio('Second voice', 1, preset('double')), droneTrack([{ name: 'Tanpura', start: 0, end: beats }], sa, 2)]
    : [audio('Lead voice', 0), audio('Second voice', 1, preset('double')), audio('Guitar', 2, { pan: -0.35 }), audio('Keys', 3, { pan: 0.35 }), audio('Drums', 4, { reverb: 0.08 })];
  tracks[0].armed = true;
  const p: Project = {
    ...blankProject(`${t.name} in ${getRaga(raga).name}`), bpm: o.bpm ?? t.bpm ?? 96, ragaId: raga, tonicMidi: sa, lengthBeats: beats, tracks,
    metronome: { on: t.record === 'band', countIn: true },
  };
  return applyVocalChain(p, tracks[0].id);
}

/** The project a template makes, before its parts are written. Ids and times apart, the same settings give the same project. */
export function projectFromTemplate(t: Template, o: TemplateOptions = {}): Project {
  const p = templateProfile(t);
  return p ? mixed(t, emptyFromProfile(p, optionsFor(t, p, o))) : recordingProject(t, o);
}

/** The same project with every part written by its player, with pauses so that the UI never stalls for long. */
export async function writtenFromTemplate(t: Template, o: TemplateOptions = {}): Promise<Project> {
  const p = templateProfile(t);
  return p ? mixed(t, await buildProjectFromProfile(p, optionsFor(t, p, o))) : recordingProject(t, o);
}

// ------------------------------------------------------------------------------------------------ the user's own

export interface OwnTemplate { id: string; name: string; savedAt: number; /** it keeps the notes and recordings */ notes: boolean; project: Project }

/** Templates kept at most. */
export const MAX_OWN = 40;
const KEY = 'templates.v1';

/** A project as a template: everything but the notes, hits and recordings, or everything. */
export function templateOf(p: Project, name: string, notes: boolean): OwnTemplate {
  const file = projectForFile(p);
  const tracks = notes ? file.tracks : file.tracks.map((t) => { const { freeze: _render, ...rest } = t; return { ...rest, regions: t.role === 'drone' ? t.regions : [] }; });
  return { id: uid('tpl'), name: name.trim() || p.name, savedAt: Date.now(), notes, project: { ...file, tracks } };
}

/** A new project from one of the user's templates. */
export function projectFromOwn(t: OwnTemplate): Project {
  const now = Date.now();
  return { ...migrateProject(JSON.parse(JSON.stringify(t.project))), id: uid('prj'), name: t.name, createdAt: now, updatedAt: now };
}

export interface OwnTemplates {
  ready: boolean;
  list: OwnTemplate[];
  load: () => Promise<void>;
  /** Keeps a project as a template; one with the same name is replaced. */
  save: (p: Project, name: string, notes: boolean) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

const isOwn = (x: unknown): x is OwnTemplate => { const t = x as OwnTemplate; return !!t && typeof t.id === 'string' && typeof t.name === 'string' && !!t.project && Array.isArray(t.project.tracks); };

export const useTemplates = create<OwnTemplates>((set, get) => ({
  ready: false,
  list: [],
  load: async () => {
    if (get().ready) return;
    try {
      const raw = await libraryKV().get<unknown>('kv', KEY);
      set({ ready: true, list: Array.isArray(raw) ? raw.filter(isOwn) : [] });
    } catch {
      set({ ready: true }); // no storage (private window): templates last for this session
    }
  },
  save: async (p, name, notes) => {
    await get().load();
    const t = templateOf(p, name, notes);
    const rest = get().list.filter((x) => x.name.toLowerCase() !== t.name.toLowerCase());
    if (rest.length >= MAX_OWN) throw new Error(`There is room for ${MAX_OWN} templates of your own. Delete one first.`);
    const list = [t, ...rest];
    await libraryKV().put('kv', KEY, list);
    set({ list });
  },
  remove: async (id) => {
    const list = get().list.filter((x) => x.id !== id);
    await libraryKV().put('kv', KEY, list);
    set({ list });
  },
}));
