// Open a song from Create, Tamil 2020s or Compose in the Studio as editable tracks.
import type { Song } from '../generate/types';
import { useStore } from '../state/store';
import { player } from '../engine/player';
import { studioEngine } from './engine';
import { projectFromSong } from './fromSong';
import { useStudio } from './store';

export function openSongInStudio(song: Song): void {
  const s = useStore.getState();
  // keep the generator settings when they produced this song, so single tracks can be re-generated faithfully
  const params = song.style === s.gen.style && song.seed === s.gen.seed ? s.gen : undefined;
  player.pause();
  studioEngine.stop();
  const p = projectFromSong(song, params);
  useStudio.getState().load(p, 'Import song');
  s.setTab('studio');
  s.toast(`“${song.title}” is now ${p.tracks.length} editable tracks. Undo in the Studio returns to the previous project.`, 'ok');
}
