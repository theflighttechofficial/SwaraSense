// UI-level audio actions: play a scale or phrase, export WAV / MIDI, save and open projects.
import { getRaga } from '../theory/ragas';
import { Grammar } from '../generate/grammar';
import { defaultMix, type NoteEv, type Song } from '../generate/types';
import { droneEvents } from '../generate/arrange';
import { parseNotation } from '../generate/notation';
import { player } from '../engine/player';
import { renderSong } from '../engine/render';
import { encodeWav } from '../engine/wav';
import { songToMidi } from '../engine/midi';
import { saveBlob } from '../platform/platform';
import { useStore, persistedSnapshot, dayKey } from '../state/store';

function miniSong(ragaId: string, tonicMidi: number, notes: NoteEv[], instrument: string, bpm = 96, drone = true): Song {
  const r = getRaga(ragaId);
  const g = new Grammar(r, -24, 36);
  const len = Math.ceil(notes.reduce((m, n) => Math.max(m, n.t + n.d), 0)) + 2;
  const mix = defaultMix();
  return {
    title: `${r.name} scale`, ragaId, tonicMidi, bpm, tala: 'adi', beatsPerCycle: 8, lengthBeats: len,
    sections: [{ name: r.name, kind: 'composed', start: 0, end: len }],
    tracks: [{ id: 'lead', instrument, notes }, { id: 'counter', instrument, notes: [] }, { id: 'pad', instrument: 'strings', notes: [] }, { id: 'bass', instrument: 'bass', notes: [] }, { id: 'arp', instrument: 'guitar', notes: [] }],
    hits: [], drone: drone ? droneEvents(g, len, bpm) : [], droneInstrument: 'tanpura', style: 'classical', seed: 1, reverbSize: 1.8, mix,
  };
}

export function playScale(ragaId: string, which: 'aro' | 'avaro' | 'both' = 'both') {
  const s = useStore.getState();
  const r = getRaga(ragaId);
  const seq = which === 'aro' ? r.aro : which === 'avaro' ? r.avaro : [...r.aro, ...r.avaro.slice(1)];
  const notes: NoteEv[] = seq.map((p, i) => ({ t: i * 0.5, d: i === seq.length - 1 ? 1.5 : 0.5, p, v: 0.8 }));
  const song = miniSong(ragaId, 12 * (s.tonicOctave + 1) + s.tonicPc, notes, s.gen.instruments.lead === 'synthLead' ? 'flute' : s.gen.instruments.lead);
  player.load(song);
  void player.play(0);
}

export function playPhrase(ragaId: string, phrase: string) {
  const s = useStore.getState();
  const r = getRaga(ragaId);
  const g = new Grammar(r, -24, 36);
  const res = parseNotation(phrase, g, 0.5);
  if (res.notes.length) res.notes[res.notes.length - 1].d = 1.5;
  const song = miniSong(ragaId, 12 * (s.tonicOctave + 1) + s.tonicPc, res.notes, s.gen.instruments.lead === 'synthLead' ? 'flute' : s.gen.instruments.lead);
  player.load(song);
  void player.play(0);
}

/** Play a short list of pitches (semitones from Sa), one per beat. Used by the ear trainer. */
export function playPitches(ragaId: string, pitches: number[], opts: { drone?: boolean; beat?: number } = {}) {
  const s = useStore.getState();
  const d = opts.beat ?? 1;
  const notes: NoteEv[] = pitches.map((p, i) => ({ t: i * d, d: i === pitches.length - 1 ? d * 1.6 : d * 0.95, p, v: 0.85 }));
  const song = miniSong(ragaId, 12 * (s.tonicOctave + 1) + s.tonicPc, notes, s.gen.instruments.lead === 'synthLead' ? 'flute' : s.gen.instruments.lead, 80, opts.drone ?? false);
  player.load(song);
  void player.play(0);
}

function safeName(s: string) {
  return s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'swarasense';
}

export async function exportWav(song: Song, onProgress: (f: number) => void): Promise<string> {
  const rate = useStore.getState().settings.wavRate;
  const buf = await renderSong(song, { sampleRate: rate, onProgress });
  const blob = encodeWav(buf);
  return saveBlob(blob, `${safeName(song.title)}.wav`);
}

export async function exportMidi(song: Song): Promise<string> {
  const bend = useStore.getState().settings.midiBend;
  return saveBlob(songToMidi(song, { pitchBend: bend }), `${safeName(song.title)}.mid`);
}

export interface ProjectFile {
  app: 'SwaraSense';
  version: 1;
  kind: 'create' | 'compose';
  ragaId: string;
  tonicPc: number;
  tonicOctave: number;
  gen: ReturnType<typeof useStore.getState>['gen'];
  compose: ReturnType<typeof useStore.getState>['compose'];
  mix?: Song['mix'];
}

export async function saveProject(): Promise<string> {
  const s = useStore.getState();
  const file: ProjectFile = { app: 'SwaraSense', version: 1, kind: s.songSource === 'compose' ? 'compose' : 'create', ragaId: s.ragaId, tonicPc: s.tonicPc, tonicOctave: s.tonicOctave, gen: s.gen, compose: s.compose, mix: s.song?.mix };
  const name = s.song ? safeName(s.song.title) : 'swarasense-project';
  return saveBlob(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }), `${name}.swarasense.json`);
}

export async function openProject(file: File): Promise<ProjectFile> {
  const data = JSON.parse(await file.text()) as ProjectFile;
  // 'RagaLens' = project files saved before the app was renamed
  if ((data.app as string) !== 'SwaraSense' && (data.app as string) !== 'RagaLens') throw new Error('This file is not a SwaraSense project.');
  const s = useStore.getState();
  s.setRaga(data.ragaId);
  s.setTonic(data.tonicPc, data.tonicOctave);
  s.setGen({ ...data.gen, ...(data.mix ? { mix: data.mix } : {}) });
  s.setCompose(data.compose);
  return data;
}

/** Everything saved on this device (settings, favourites, history, practice log) as one JSON file. */
export async function exportBackup(): Promise<string> {
  const snap = persistedSnapshot(useStore.getState());
  const file = { app: 'SwaraSense', kind: 'backup', version: 1, savedAt: new Date().toISOString(), data: snap };
  return saveBlob(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }), `swarasense-backup-${dayKey()}.json`);
}

export async function importBackup(file: File): Promise<void> {
  const parsed = JSON.parse(await file.text());
  if (parsed?.app !== 'SwaraSense' || parsed?.kind !== 'backup' || typeof parsed.data !== 'object') throw new Error('This file is not a SwaraSense backup.');
  useStore.getState().restoreBackup(parsed.data);
}

/** Plain-text summary of a raga, for copying into a message or notes app. */
export function ragaSummaryText(ragaId: string): string {
  const r = getRaga(ragaId);
  const lab = (p: number) => {
    const l = r.labels[((p % 12) + 12) % 12] ?? '?';
    return p >= 12 ? `${l}'` : p < 0 ? `${l}.` : l;
  };
  const lines = [
    `${r.name}${r.isMela ? ` (Melakarta ${r.mela})` : ''}`,
    `Arohanam: ${r.aro.map(lab).join(' ')}`,
    `Avarohanam: ${r.avaro.map(lab).join(' ')}`,
  ];
  if (r.mood.length) lines.push(`Mood: ${r.mood.join(', ')}`);
  if (r.hindustani) lines.push(`Hindustani: ${r.hindustani}`);
  if (r.songs.length) lines.push(`Film songs: ${r.songs.slice(0, 5).map((s) => `${s.song} (${s.film})`).join('; ')}`);
  lines.push('— shared from SwaraSense');
  return lines.join('\n');
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
