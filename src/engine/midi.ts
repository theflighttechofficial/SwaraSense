// Standard MIDI File (format 1) export, with optional pitch-bend gamakas, for GarageBand and other DAWs.
import type { Song } from '../generate/types';
import { gamakaCurve, CURVE_RATE } from '../generate/gamaka';
import { getInstrument } from './voices';
import { TALAS } from '../generate/rhythm';

export const PPQ = 480;

export function vlq(n: number): number[] {
  let v = Math.max(0, Math.round(n));
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

export type MEv = { tick: number; data: number[]; order: number };

export function trackChunk(events: MEv[], name: string): number[] {
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body: number[] = [];
  const nameBytes = Array.from(new TextEncoder().encode(name));
  body.push(0, 0xff, 0x03, ...vlq(nameBytes.length), ...nameBytes);
  let last = 0;
  for (const e of events) {
    body.push(...vlq(e.tick - last), ...e.data);
    last = e.tick;
  }
  body.push(0, 0xff, 0x2f, 0);
  return [0x4d, 0x54, 0x72, 0x6b, (body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255, ...body];
}

export const DRUM_MAP: Record<string, number[]> = {
  thom: [36], gumki: [64], tha: [37], ka: [37], ke: [37], nam: [62], dhi: [63], chapu: [60], dhin: [36, 62],
  gha: [76], gha_low: [77], kanjira: [54], na: [62], tin: [63], tun: [61], ge: [35], ge_bend: [64],
  dha: [35, 62], dhinT: [35, 63], thavil_bass: [36], thavil_stick: [37], parai: [65], parai_low: [66],
  kick: [36], sub808: [35], snap: [39], boom: [41], taiko: [43], snare: [38], clap: [39], hat: [42], ohat: [46], shaker: [82], rim: [37], tom: [45], tom_hi: [48],
  crash: [49], tamb: [54], impact: [36, 49], manjira: [81], manjira_closed: [80], bell: [53],
};

export function songToMidi(song: Song, opts: { pitchBend?: boolean } = {}): Blob {
  const spb = 60 / song.bpm;
  const tick = (beats: number) => Math.round(beats * PPQ);
  const tala = TALAS[song.tala];
  const num = tala ? tala.bar : 4;
  const tempo = Math.round(60000000 / song.bpm);
  const conductor: MEv[] = [
    { tick: 0, data: [0xff, 0x51, 0x03, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255], order: 0 },
    { tick: 0, data: [0xff, 0x58, 0x04, num, 2, 24, 8], order: 1 },
  ];
  for (const s of song.sections) {
    const b = Array.from(new TextEncoder().encode(s.name));
    conductor.push({ tick: tick(s.start), data: [0xff, 0x06, ...vlq(b.length), ...b], order: 2 });
  }
  const chunks: number[][] = [trackChunk(conductor, `${song.title}`)];

  song.tracks.forEach((tr, ti) => {
    if (!tr.notes.length || song.mix[tr.id]?.mute) return;
    const ch = ti;
    const inst = getInstrument(tr.instrument);
    const ev: MEv[] = [
      { tick: 0, data: [0xc0 | ch, inst.gm & 127], order: 0 },
      // pitch-bend range = 2 semitones (RPN 0)
      { tick: 0, data: [0xb0 | ch, 101, 0], order: 1 },
      { tick: 0, data: [0xb0 | ch, 100, 0], order: 1 },
      { tick: 0, data: [0xb0 | ch, 6, 2], order: 1 },
      { tick: 0, data: [0xb0 | ch, 38, 0], order: 1 },
    ];
    for (const n of tr.notes) {
      const key = Math.max(0, Math.min(127, song.tonicMidi + n.p + inst.octave));
      const vel = Math.max(1, Math.min(127, Math.round(20 + n.v * 100)));
      const on = tick(n.t);
      const off = Math.max(on + 1, tick(n.t + n.d) - 1);
      ev.push({ tick: on, data: [0x90 | ch, key, vel], order: 3 }, { tick: off, data: [0x80 | ch, key, 0], order: 2 });
      if (opts.pitchBend && (tr.id === 'lead' || tr.id === 'counter') && n.g) {
        const curve = gamakaCurve(n, n.d * spb);
        if (curve) {
          const stepTicks = PPQ / 16;
          for (let k = on; k < off; k += stepTicks) {
            const idx = Math.min(curve.length - 1, Math.round(((k - on) / PPQ) * spb * CURVE_RATE));
            const bend = Math.max(0, Math.min(16383, Math.round(8192 + (curve[idx] / 200) * 8191)));
            ev.push({ tick: k, data: [0xe0 | ch, bend & 127, (bend >> 7) & 127], order: 3 });
          }
          ev.push({ tick: off, data: [0xe0 | ch, 0, 64], order: 1 });
        }
      }
    }
    chunks.push(trackChunk(ev, `${tr.id} (${inst.name})`));
  });

  if (song.drone.length && !song.mix.drone.mute) {
    const ch = 5;
    const ev: MEv[] = [{ tick: 0, data: [0xc0 | ch, 104], order: 0 }];
    for (const d of song.drone) {
      const key = song.tonicMidi - 12 + d.p;
      ev.push({ tick: tick(d.t), data: [0x90 | ch, key, 70], order: 3 }, { tick: tick(d.t) + tick(3 / spb), data: [0x80 | ch, key, 0], order: 2 });
    }
    chunks.push(trackChunk(ev, 'Tanpura'));
  }
  if (song.hits.length && !song.mix.perc.mute) {
    const ev: MEv[] = [];
    for (const h of song.hits) {
      const keys = DRUM_MAP[h.s];
      if (!keys) continue;
      for (const k of keys) {
        const on = tick(h.t);
        ev.push({ tick: on, data: [0x99, k, Math.max(1, Math.min(127, Math.round(20 + h.v * 100)))], order: 3 }, { tick: on + PPQ / 8, data: [0x89, k, 0], order: 2 });
      }
    }
    chunks.push(trackChunk(ev, 'Percussion'));
  }

  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, (chunks.length >> 8) & 255, chunks.length & 255, (PPQ >> 8) & 255, PPQ & 255];
  const total = header.length + chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total);
  out.set(header, 0);
  let o = header.length;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return new Blob([out], { type: 'audio/midi' });
}
