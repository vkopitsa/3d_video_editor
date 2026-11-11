export type Cue = { index: number; start: number; end: number; text: string };

const TIME = /(\d+):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d+):(\d{2}):(\d{2})[,.](\d{1,3})/;
const sec = (h: string, m: string, s: string, ms: string) =>
  Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;

/** Parses SRT text into cues (times in seconds). Malformed blocks are skipped. */
export function parseSrt(text: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const ti = lines.findIndex((l) => TIME.test(l));
    if (ti < 0) continue;
    const m = TIME.exec(lines[ti])!;
    const index = ti > 0 && /^\d+$/.test(lines[ti - 1].trim()) ? Number(lines[ti - 1]) : cues.length + 1;
    cues.push({
      index,
      start: sec(m[1], m[2], m[3], m[4]),
      end: sec(m[5], m[6], m[7], m[8]),
      text: lines.slice(ti + 1).join(' ').trim(),
    });
  }
  return cues;
}
