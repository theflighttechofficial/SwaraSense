// Guide vocal (Phase 16, FEATURES.md F16.1): the tune sung by the synthetic guide voice, on a track of its own, so that
// a singer can learn it. It follows the tune until it is edited by hand; its stem can be saved for the singer.
import { useState } from 'react';
import { Download, MicVocal, Play, RefreshCw } from 'lucide-react';
import type { SungLanguage } from '../../theory/prosody';
import { useStore } from '../../state/store';
import { saveBlob } from '../../platform/platform';
import { Term } from '../../ui/Help';
import { renderProject, studioEngine } from '../engine';
import { bufferChannels, encodeWavPcm } from '../exporter';
import { GUIDE_VOICES, guideFor, octavesOf, voiceOf, withGuideVocal, type GuideOptions, type GuideVoice } from '../guideVocal';
import type { Sings } from '../instruments/sing';
import { hasLyrics } from '../lyrics';
import type { Track } from '../model';
import { useStudio } from '../store';

const SINGS_LABEL: Record<Sings, string> = { words: 'The words on the notes', vowel: 'One vowel (aa)', swaras: 'The names of the swaras' };
const octaveText = (k: number) => (k ? `${Math.abs(k)} octave${Math.abs(k) === 1 ? '' : 's'} ${k < 0 ? 'below' : 'above'}` : 'at the pitch of');

export function GuideVocal({ track, lang }: { track: Track; lang: SungLanguage }) {
  const project = useStudio((s) => s.project);
  const { edit, select } = useStudio();
  const toast = useStore((s) => s.toast);
  const [busy, setBusy] = useState<string | null>(null);
  const [voice, setVoice] = useState<GuideVoice | 'best'>('best');
  const [sings, setSings] = useState<Sings>('words');
  const guide = guideFor(project, track.id);
  const octaves = guide ? octavesOf(project, guide) : null;
  const now = guide ? voiceOf(guide) : null;
  const singing = guide ? (String(guide.patch?.params.words ?? 'words') as Sings) : sings;

  const write = (o: GuideOptions, label: string) => {
    const r = withGuideVocal(project, { source: track.id, lang, ...o });
    if (!r) { toast(`${track.name} has no notes to sing yet`, 'info'); return; }
    edit(label, () => r.project);
    if (r.made) toast(`Guide vocal added, ${octaveText(r.octaves)} ${r.source.name}. Mute ${r.source.name} to hear the voice alone.`, 'ok');
  };
  const hear = () => { if (guide) { const r = guide.regions[0]; const first = r?.notes?.[0]; if (first) studioEngine.seek(r.start + first.t); void studioEngine.play(); } };
  const save = async () => {
    if (!guide) return;
    setBusy('Rendering 0%');
    try {
      const buf = await renderProject(project, { sampleRate: 44100, onlyTrack: guide.id, onProgress: (f) => setBusy(`Rendering ${Math.round(f * 100)}%`) });
      const name = project.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'project';
      toast(await saveBlob(encodeWavPcm(bufferChannels(buf), 44100, { bits: 24 }), `${name}-guide-vocal.wav`), 'ok');
    } catch (e) { toast(`Export failed: ${(e as Error).message}`, 'error'); }
    setBusy(null);
  };

  return (
    <div className="st-guide" role="group" aria-label="Guide vocal">
      <b><MicVocal size={14} /> <Term k="guide-vocal">Guide vocal</Term></b>
      <p className="muted">Hear {track.name} sung, so a singer can learn it. The voice is made by the app: a guide, not a singer.</p>
      <div className="st-form">
        <label>Voice
          <select aria-label="Guide voice" value={guide ? now ?? 'other' : voice} onChange={(e) => { const v = e.target.value as GuideVoice | 'best'; if (guide) write({ voice: v }, 'Guide voice'); else setVoice(v); }}>
            {now === null && guide && <option value="other" disabled>{guide.patch?.name ?? 'Another instrument'}</option>}
            <option value="best">The one that suits the tune</option>
            {(Object.keys(GUIDE_VOICES) as GuideVoice[]).map((v) => <option key={v} value={v}>{GUIDE_VOICES[v].name}</option>)}
          </select>
        </label>
        <label>Sings
          <select aria-label="Guide sings" value={singing} onChange={(e) => { const x = e.target.value as Sings; if (guide) write({ sings: x, ...(octaves !== null ? { octaves } : {}) }, 'Guide vocal sings'); else setSings(x); }}>
            {(Object.keys(SINGS_LABEL) as Sings[]).map((x) => <option key={x} value={x}>{SINGS_LABEL[x]}</option>)}
          </select>
        </label>
      </div>
      {singing === 'words' && !hasLyrics(track) && <p className="muted">{track.name} has no words yet: the guide sings “aa” until you put some on its notes.</p>}
      {guide && <p className={octaves === null ? 'fit-short' : 'muted'} role="status">{octaves === null ? `The guide and ${track.name} have different notes. Update it to sing the tune as it is now.` : `Sings ${octaveText(octaves)} ${track.name}, and follows it when it changes.`}</p>}
      <div className="st-row-btns">
        {!guide && <button className="btn small" onClick={() => write({ voice, sings }, 'Add guide vocal')}><MicVocal size={14} /> Add guide vocal</button>}
        {guide && <button className={`btn small${octaves === null ? ' primary' : ''}`} disabled={octaves !== null} onClick={() => write({}, 'Update guide vocal')}><RefreshCw size={14} /> Update guide vocal</button>}
        {guide && <button className="btn small" title="Play the song from the first sung note" onClick={hear}><Play size={14} /> Hear it</button>}
        {guide && <button className="btn small" disabled={!!busy} title="The guide vocal alone, as a 24-bit WAV that starts with the song" onClick={() => void save()}><Download size={14} /> {busy ?? 'Save as WAV'}</button>}
        {guide && <button className="st-linkbtn" onClick={() => select(guide.id, guide.regions[0]?.id ?? null)}>Show the track</button>}
      </div>
    </div>
  );
}
