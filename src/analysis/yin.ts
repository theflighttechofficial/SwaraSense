// YIN pitch detector for the live microphone mode (monophonic singing / instruments).

export interface PitchFrame { hz: number; clarity: number; rms: number }

export class Yin {
  private d: Float32Array;
  private cm: Float32Array;
  private readonly sr: number;
  private readonly tauMin: number;
  private readonly tauMax: number;

  constructor(sr: number, frameSize = 2048, fmin = 65, fmax = 1100) {
    this.sr = sr;
    const W = frameSize >> 1;
    this.tauMin = Math.max(2, Math.floor(sr / fmax));
    this.tauMax = Math.min(W - 1, Math.ceil(sr / fmin));
    this.d = new Float32Array(this.tauMax + 2);
    this.cm = new Float32Array(this.tauMax + 2);
  }

  detect(buf: Float32Array, threshold = 0.12): PitchFrame {
    const n = buf.length;
    const W = n >> 1;
    let e = 0;
    for (let i = 0; i < n; i++) e += buf[i] * buf[i];
    const rms = Math.sqrt(e / n);
    if (rms < 0.004) return { hz: 0, clarity: 0, rms };
    const d = this.d;
    const cm = this.cm;
    const tMax = Math.min(this.tauMax, W - 1);
    for (let tau = 1; tau <= tMax; tau++) {
      let s = 0;
      for (let i = 0; i < W; i++) {
        const v = buf[i] - buf[i + tau];
        s += v * v;
      }
      d[tau] = s;
    }
    cm[0] = 1;
    let run = 0;
    for (let tau = 1; tau <= tMax; tau++) {
      run += d[tau];
      cm[tau] = run > 0 ? (d[tau] * tau) / run : 1;
    }
    let tauEst = -1;
    for (let tau = this.tauMin; tau <= tMax; tau++) {
      if (cm[tau] < threshold) {
        while (tau + 1 <= tMax && cm[tau + 1] < cm[tau]) tau++;
        tauEst = tau;
        break;
      }
    }
    if (tauEst < 0) {
      // fall back to global minimum if it is reasonably clear
      let best = this.tauMin;
      for (let tau = this.tauMin; tau <= tMax; tau++) if (cm[tau] < cm[best]) best = tau;
      if (cm[best] > 0.35) return { hz: 0, clarity: 1 - cm[best], rms };
      tauEst = best;
    }
    const x0 = tauEst > 1 ? cm[tauEst - 1] : cm[tauEst];
    const x2 = tauEst + 1 <= tMax ? cm[tauEst + 1] : cm[tauEst];
    const x1 = cm[tauEst];
    const den = 2 * (2 * x1 - x2 - x0);
    const better = den !== 0 ? tauEst + (x2 - x0) / den : tauEst;
    return { hz: this.sr / better, clarity: Math.max(0, 1 - x1), rms };
  }
}
