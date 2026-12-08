// In-place iterative radix-2 complex FFT, plus a helper that transforms two real frames at once.

export class FFT {
  readonly n: number;
  private cos: Float64Array;
  private sin: Float64Array;
  private rev: Uint32Array;
  private re: Float64Array;
  private im: Float64Array;

  constructor(n: number) {
    if ((n & (n - 1)) !== 0) throw new Error('FFT size must be a power of two');
    this.n = n;
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let k = 0; k < n / 2; k++) {
      this.cos[k] = Math.cos((2 * Math.PI * k) / n);
      this.sin[k] = Math.sin((2 * Math.PI * k) / n);
    }
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.re = new Float64Array(n);
    this.im = new Float64Array(n);
  }

  transform(re: Float64Array, im: Float64Array): void {
    const n = this.n;
    const rev = this.rev;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const c = this.cos[k];
          const s = this.sin[k];
          const tre = re[l] * c + im[l] * s;
          const tim = im[l] * c - re[l] * s;
          re[l] = re[j] - tre;
          im[l] = im[j] - tim;
          re[j] += tre;
          im[j] += tim;
        }
      }
    }
  }

  /**
   * Magnitude spectra (bins 0..n/2) of two real, already-windowed frames a and b
   * (each length <= n, zero padded) using a single complex FFT.
   */
  magPair(a: Float64Array, b: Float64Array | null, outA: Float64Array, outB: Float64Array | null): void {
    const n = this.n;
    const re = this.re;
    const im = this.im;
    re.fill(0);
    im.fill(0);
    re.set(a.length > n ? a.subarray(0, n) : a);
    if (b) im.set(b.length > n ? b.subarray(0, n) : b);
    this.transform(re, im);
    const h = n >> 1;
    for (let k = 0; k <= h; k++) {
      const nk = (n - k) & (n - 1);
      const zr = re[k], zi = im[k], wr = re[nk], wi = im[nk];
      const ar = (zr + wr) * 0.5, ai = (zi - wi) * 0.5;
      outA[k] = Math.sqrt(ar * ar + ai * ai);
      if (b && outB) {
        const br = (zi + wi) * 0.5, bi = (wr - zr) * 0.5;
        outB[k] = Math.sqrt(br * br + bi * bi);
      }
    }
  }
}

export function hann(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  return w;
}
