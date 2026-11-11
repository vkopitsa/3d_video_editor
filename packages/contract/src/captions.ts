/** A caption cue; times are in seconds. */
export type Cue = { start: number; end: number; text: string };

/** BCP-47-ish language code, e.g. "uk", "en", "pt-BR". Also the file name stem in public/captions/. */
const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
export const isLangCode = (s: unknown): s is string => typeof s === 'string' && s.length <= 20 && LANG.test(s);

const TIME = /(\d+):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d+):(\d{2}):(\d{2})[,.](\d{1,3})/;
const VTT_SHORT = /^(\d+):(\d{2})[.,](\d{1,3})\s*-->\s*(\d+):(\d{2})[.,](\d{1,3})/;
const sec = (h: string, m: string, s: string, ms: string) =>
  Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;

function parseBlocks(text: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const ti = lines.findIndex((l) => TIME.test(l) || VTT_SHORT.test(l));
    if (ti < 0) continue;
    const full = TIME.exec(lines[ti]);
    const short = full ? null : VTT_SHORT.exec(lines[ti])!;
    const start = full ? sec(full[1], full[2], full[3], full[4]) : sec('0', short![1], short![2], short![3]);
    const end = full ? sec(full[5], full[6], full[7], full[8]) : sec('0', short![4], short![5], short![6]);
    cues.push({ start, end, text: lines.slice(ti + 1).join(' ').trim() });
  }
  return cues;
}

/** Parses SRT text into cues. Malformed blocks are skipped. */
export const parseSrt = (text: string): Cue[] => parseBlocks(text);

/** Parses WebVTT text into cues (header, NOTE and STYLE blocks are skipped; cue settings are ignored). */
export const parseVtt = (text: string): Cue[] => parseBlocks(text.replace(/^﻿?WEBVTT[^\n]*\n/, ''));

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
function stamp(t: number, sep: ',' | '.'): string {
  const ms = Math.max(0, Math.round(t * 1000));
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${sep}${pad(ms % 1000, 3)}`;
}

export const toSrt = (cues: Cue[]): string =>
  cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`).join('\n');

export const toVtt = (cues: Cue[]): string =>
  'WEBVTT\n\n' + cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`).join('\n');

/** The cue showing at time `t` seconds (start inclusive, end exclusive), or null. */
export const cueAt = (cues: Cue[], t: number): Cue | null => cues.find((c) => t >= c.start && t < c.end) ?? null;

/** Formats seconds as HH:MM:SS,mmm. */
export const formatTime = (t: number): string => stamp(t, ',');

/** Parses "HH:MM:SS,mmm", "MM:SS.mmm" or plain seconds; null when invalid. */
export function parseTime(s: string): number | null {
  const t = s.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[,.](\d{1,3}))?$/.exec(t);
  return m ? sec(m[1] ?? '0', m[2], m[3], m[4] ?? '0') : null;
}
