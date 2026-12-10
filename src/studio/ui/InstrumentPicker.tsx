// Track-header instrument chooser: factory presets grouped by category, the user's own presets and installed sound
// packs, then the classic 1.4 voices. An edited sound shows "(edited)" next to the preset it came from.
import { getPreset, PRESET_CATEGORIES, PRESETS } from '../instruments/presets';
import { CLASSIC_VOICES, pickerValue, soundEdited } from '../instruments/pick';
import { useLibrary } from '../library/library';
import type { Track } from '../model';
import { useUserLookup } from './sounds';

const GROUPS = PRESET_CATEGORIES.map((c) => ({ c, list: PRESETS.filter((p) => p.category === c) })).filter((g) => g.list.length);

export function InstrumentPicker({ track, onPick }: { track: Track; onPick: (value: string) => void }) {
  const drums = track.kind === 'drums';
  const lookup = useUserLookup();
  const presets = useLibrary((s) => s.presets);
  const packs = useLibrary((s) => s.packs);
  const value = pickerValue(track, lookup);
  const edited = soundEdited(track, lookup);
  const preset = track.patch ? getPreset(track.patch.id) : undefined;
  const user = track.patch && !preset ? presets.find((p) => p.id === track.patch!.id) : undefined;
  const label = (id: string, name: string) => (edited && track.patch?.id === id ? `${name} (edited)` : name);
  const title = preset ? `${preset.name}${edited ? ' (edited)' : ''}: ${preset.description}`
    : user ? `${user.name}${edited ? ' (edited)' : ''}${user.description ? `: ${user.description}` : ''}`
    : track.patch ? `${track.patch.name} (not in this library)` : drums ? 'Classic percussion (1.4)' : 'Classic voice (1.4)';
  const mine = presets.filter((p) => !p.pack && (p.kind === 'drums') === drums);
  const fromPacks = packs.map((k) => ({ k, list: presets.filter((p) => p.pack === k.id && (p.kind === 'drums') === drums) })).filter((g) => g.list.length);
  return (
    <select className="st-inst" value={value} aria-label={drums ? 'Drum kit' : 'Instrument'} title={title} onChange={(e) => onPick(e.target.value)}>
      {value === 'x:' && <option value="x:">{track.patch?.name || 'Custom sound'}</option>}
      {GROUPS.filter((g) => (g.c === 'Drums') === drums).map((g) => (
        <optgroup key={g.c} label={drums ? 'Drum kits' : g.c}>
          {g.list.map((p) => <option key={p.id} value={`p:${p.id}`}>{label(p.id, p.name)}</option>)}
        </optgroup>
      ))}
      {mine.length > 0 && (
        <optgroup label="My sounds">
          {mine.map((p) => <option key={p.id} value={`u:${p.id}`}>{label(p.id, p.name)}</option>)}
        </optgroup>
      )}
      {fromPacks.map(({ k, list }) => (
        <optgroup key={k.id} label={`Pack: ${k.name}`}>
          {list.map((p) => <option key={p.id} value={`u:${p.id}`}>{label(p.id, p.name)}</option>)}
        </optgroup>
      ))}
      <optgroup label="Classic (1.4)">
        {drums
          ? <option value="c:">Classic percussion</option>
          : CLASSIC_VOICES.map((v) => <option key={v.id} value={`c:${v.id}`}>{v.name}</option>)}
      </optgroup>
    </select>
  );
}
