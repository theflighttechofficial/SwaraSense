// Shared AudioContext. Created lazily on the first tap (browsers require a user gesture).
let ctx: AudioContext | null = null;

export function audioContext(): AudioContext {
  if (!ctx) {
    const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
    // iPhone: play through the speaker even when the ring/silent switch is on
    try {
      const nav = navigator as any;
      if (nav.audioSession) nav.audioSession.type = 'playback';
    } catch { /* not supported */ }
  }
  return ctx;
}

export async function unlockAudio(): Promise<AudioContext> {
  const c = audioContext();
  if (c.state !== 'running') {
    try { await c.resume(); } catch { /* ignore */ }
  }
  return c;
}
