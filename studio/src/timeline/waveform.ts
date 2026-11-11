import { api } from '../session';
import { assetUrl } from '../assets/assetsApi';

export type Peaks = { duration: number; perSecond: number; peaks: Float32Array };
const PER_SECOND = 50;
const cache = new Map<string, Promise<Peaks>>();
const durations = new Map<string, number>();
/** Length in seconds of an already decoded file, else undefined. */
export const knownDuration = (src: string) => durations.get(src);

/** Decoded once per src (peaks + length); decoding failures are not cached. */
export function loadPeaks(src: string): Promise<Peaks> {
  let p = cache.get(src);
  if (!p) {
    p = decode(src);
    cache.set(src, p);
    p.catch(() => cache.delete(src));
  }
  return p;
}

export function forgetPeaks(src?: string) { if (src) cache.delete(src); else cache.clear(); }

async function decode(src: string): Promise<Peaks> {
  const r = await api(assetUrl(src));
  if (!r.ok) throw new Error(`Could not load ${src}.`);
  const buf = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await r.arrayBuffer());
  const n = Math.max(1, Math.ceil(buf.duration * PER_SECOND));
  const peaks = new Float32Array(n);
  const size = buf.length / n;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) {
      let max = 0;
      const end = Math.min(data.length, Math.floor((i + 1) * size));
      for (let j = Math.floor(i * size); j < end; j++) { const v = Math.abs(data[j]); if (v > max) max = v; }
      if (max > peaks[i]) peaks[i] = max;
    }
  }
  durations.set(src, buf.duration);
  return { duration: buf.duration, perSecond: PER_SECOND, peaks };
}

/** Draws the part [startSec, startSec+lenSec) of the peaks as mirrored bars. */
export function drawPeaks(canvas: HTMLCanvasElement, pk: Peaks, startSec: number, lenSec: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  for (let x = 0; x < w; x++) {
    const a = Math.floor((startSec + (x / w) * lenSec) * pk.perSecond);
    const b = Math.max(a + 1, Math.floor((startSec + ((x + 1) / w) * lenSec) * pk.perSecond));
    let m = 0;
    for (let i = a; i < b && i < pk.peaks.length; i++) if (pk.peaks[i] > m) m = pk.peaks[i];
    const bar = Math.max(1, m * h);
    ctx.fillRect(x, (h - bar) / 2, 1, bar);
  }
}
