// Web MIDI input for step recording (Phase 8). Chrome and Electron have Web MIDI; Android WebView does not, so the
// feature is detected at run time and the UI hides it where it is missing. Nothing leaves the device.

export const midiInputSupported = (): boolean =>
  typeof navigator !== 'undefined' && typeof (navigator as Navigator & { requestMIDIAccess?: unknown }).requestMIDIAccess === 'function';

export interface MidiNoteIn { p: number; v: number; on: boolean; at: number }

/** Listen to note on/off from every MIDI input; returns a function that stops listening. */
export async function listenMidiNotes(cb: (n: MidiNoteIn) => void): Promise<() => void> {
  if (!midiInputSupported()) throw new Error('This device has no Web MIDI.');
  const access = await navigator.requestMIDIAccess();
  const handler = (e: Event) => {
    const d = (e as MIDIMessageEvent).data;
    if (!d || d.length < 3) return;
    const kind = d[0] & 0xf0;
    if (kind === 0x90 && d[2] > 0) cb({ p: d[1], v: d[2] / 127, on: true, at: e.timeStamp });
    else if (kind === 0x80 || (kind === 0x90 && d[2] === 0)) cb({ p: d[1], v: 0, on: false, at: e.timeStamp });
  };
  const inputs: MIDIInput[] = [];
  access.inputs.forEach((i) => { inputs.push(i); i.addEventListener('midimessage', handler); });
  return () => { for (const i of inputs) i.removeEventListener('midimessage', handler); };
}

/**
 * Step recording: each key press writes a note at the cursor, one grid step long; keys pressed together (within
 * `chordMs`) land on the same step as a chord. The cursor moves on by one step for the next press.
 */
export class StepRecorder {
  cursor: number;
  private lastAt = -Infinity;
  private chordAt = 0;
  private readonly step: number;
  private readonly chordMs: number;
  constructor(start: number, step: number, chordMs = 60) { this.cursor = start; this.step = step; this.chordMs = chordMs; }
  press(p: number, v: number, at: number): { t: number; d: number; p: number; v: number } {
    if (at - this.lastAt > this.chordMs) { this.chordAt = this.cursor; this.cursor += this.step; }
    this.lastAt = at;
    return { t: this.chordAt, d: this.step, p, v: Math.max(0.05, v) };
  }
  /** a rest: move on one step without writing */
  rest(): void { this.cursor += this.step; this.lastAt = -Infinity; }
}
