// Track-header instrument chooser: factory presets grouped by category, then the classic 1.4 voices.
import { getPreset, PRESET_CATEGORIES, PRESETS } from '../instruments/presets';
import { CLASSIC_VOICES, pickerValue } from '../instruments/pick';
import type { Track } from '../model';

const GROUPS = PRESET_CATEGORIES.map((c) => ({ c, list: PRESETS.filter((p) => p.category === c) })).filter((g) => g.list.length);

export function InstrumentPicker({ track, onPick }: { track: Track; onPick: (value: string) => void }) {
  const drums = track.kind === 'drums';
  const value = pickerValue(track);
  const preset = track.patch ? getPreset(track.patch.id) : undefined;
  const title = preset ? `${preset.name}: ${preset.description}` : track.patch ? track.patch.name : drums ? 'Classic percussion (1.4)' : 'Classic voice (1.4)';
  return (
    <select className="st-inst" value={value} aria-label={drums ? 'Drum kit' : 'Instrument'} title={title} onChange={(e) => onPick(e.target.value)}>
      {value === 'x:' && <option value="x:">{track.patch?.name || 'Custom sound'}</option>}
      {GROUPS.filter((g) => (g.c === 'Drums') === drums).map((g) => (
        <optgroup key={g.c} label={drums ? 'Drum kits' : g.c}>
          {g.list.map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}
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
