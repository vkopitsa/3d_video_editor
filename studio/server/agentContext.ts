import { storyWarnings } from '@studio/contract/src/story';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

/** Compact, token-cheap project facts for the agent's `get_context` tool. Pure formatters + a file reader (never imports project code). */

export const CONTEXT_TOPICS = ['overview', 'scenes', 'camera', 'captions', 'audio', 'parts', 'settings'] as const;
export type ContextTopic = (typeof CONTEXT_TOPICS)[number];

export type ContextQuery = { topic: ContextTopic; from?: number; to?: number; lang?: string; query?: string };

export const MAX_CHARS = 6000;

export type Manifest = {
  id?: string;
  title?: string;
  compositionId?: string;
  fps?: number;
  width?: number;
  height?: number;
  durationInFrames?: number;
  captions?: { languages?: string[]; burnIn?: boolean; active?: string };
  scripts?: Record<string, string>;
  scenes?: { id: string; label?: string; start: number; end: number; role?: string; purpose?: string; energy?: string }[];
  parts?: { id: string; label?: string; group?: string; instanceLabel?: string }[];
  camera?: { keys?: { frame: number; distance?: number; heightOffset?: number; fov?: number }[] };
};

export type AudioTracks = {
  tracks?: { id: string; name?: string; muted?: boolean; volume?: number; clips?: { id: string; src: string; from: number; duration: number }[] }[];
};

export type Cue = { start: number; end: number; text: string };

/** m:ss for a frame count. */
export function mmss(frame: number, fps: number): string {
  const s = Math.max(0, Math.floor(frame / fps + 1e-9));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Parses SRT text (LF or CRLF, multi-line cues) into cues with frame timing. */
export function parseSrt(src: string, fps: number): Cue[] {
  const cues: Cue[] = [];
  for (const block of src.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const m = /(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/.exec(lines[i]);
    if (!m) continue;
    const sec = (h: string, mi: string, s: string, ms: string) => +h * 3600 + +mi * 60 + +s + +ms.padEnd(3, '0').slice(0, 3) / 1000;
    const text = lines.slice(i + 1).map((l) => l.trim()).join(' ');
    cues.push({ start: Math.round(sec(m[1], m[2], m[3], m[4]) * fps), end: Math.round(sec(m[5], m[6], m[7], m[8]) * fps), text });
  }
  return cues;
}

/** Joins lines, cutting at `max` chars and appending a "narrow" hint with the number of omitted lines. */
export function capLines(lines: string[], max = MAX_CHARS): string {
  let used = 0;
  let n = 0;
  for (const l of lines) {
    const next = used + l.length + 1;
    if (next > max) break;
    used = next;
    n++;
  }
  if (n === lines.length) return lines.join('\n');
  return [...lines.slice(0, n), `… ${lines.length - n} more (narrow with from/to/query)`].join('\n');
}

const overlaps = (s: number, e: number, q: ContextQuery) => (q.from === undefined || e >= q.from) && (q.to === undefined || s <= q.to);
const has = (q: ContextQuery, ...fields: (string | undefined)[]) => {
  if (!q.query) return true;
  const n = q.query.toLowerCase();
  return fields.some((f) => f?.toLowerCase().includes(n));
};
const fpsOf = (m: Manifest) => (m.fps && m.fps > 0 ? m.fps : 30);

export function formatOverview(m: Manifest, audio: AudioTracks | null): string {
  const fps = fpsOf(m);
  const tracks = audio?.tracks ?? [];
  const clips = tracks.reduce((n, t) => n + (t.clips?.length ?? 0), 0);
  const dur = m.durationInFrames;
  return [
    `${m.title ?? m.id ?? 'untitled'}${m.compositionId ? ` (composition ${m.compositionId})` : ''}`,
    `fps ${fps}, ${m.width ?? '?'}x${m.height ?? '?'}`,
    `duration ${dur ?? '?'} frames${dur ? ` (${mmss(dur, fps)})` : ''}`,
    `scenes ${m.scenes?.length ?? 0}, parts ${m.parts?.length ?? 0}, camera keys ${m.camera?.keys?.length ?? 0}`,
    `caption langs ${m.captions?.languages?.join(',') || 'none'}${m.captions?.active ? ` (active ${m.captions.active})` : ''}`,
    audio ? `audio tracks ${tracks.length}, clips ${clips}` : 'no audio-tracks.json',
    'topics: ' + CONTEXT_TOPICS.join(', '),
  ].join('\n');
}

export function formatScenes(m: Manifest, q: ContextQuery): string {
  const fps = fpsOf(m);
  // studio.json scene start/end are seconds.
  const rows = (m.scenes ?? []).map((s) => ({ s, a: Math.round(s.start * fps), b: Math.round(s.end * fps) })).filter((r) => overlaps(r.a, r.b, q));
  if (!rows.length) return 'no scenes';
  // Story skeleton (role, energy, purpose) follows the label when a scene has it.
  const story = (s: NonNullable<Manifest['scenes']>[number]) => [s.role && `[${[s.role, s.energy].filter(Boolean).join(' ')}]`, s.purpose && `why: ${s.purpose}`].filter(Boolean).join(' ');
  const lines = rows.map(({ s, a, b }) => `${s.id} f${a}-${b} ${mmss(a, fps)}-${mmss(b, fps)} ${s.label ?? ''} ${story(s)}`.replace(/ +/g, ' ').trimEnd());
  // The whole-video structure check only makes sense unfiltered.
  if (q.from !== undefined || q.to !== undefined || q.query) return capLines(lines);
  const warnings = storyWarnings((m.scenes ?? []) as Parameters<typeof storyWarnings>[0]);
  const check = warnings.length ? ['story check:', ...warnings.map((w) => `- ${w}`)] : ['story check: ok'];
  return capLines(lines, MAX_CHARS - check.join('\n').length - 1) + '\n' + check.join('\n');
}

export function formatCamera(m: Manifest, q: ContextQuery): string {
  const fps = fpsOf(m);
  const keys = (m.camera?.keys ?? []).filter((k) => overlaps(k.frame, k.frame, q));
  const lines = keys.map((k) => {
    const f = [k.distance !== undefined && `distance=${k.distance}`, k.heightOffset !== undefined && `heightOffset=${k.heightOffset}`, k.fov !== undefined && `fov=${k.fov}`].filter(Boolean);
    return `f${k.frame} ${mmss(k.frame, fps)} ${f.join(' ')}`.trimEnd();
  });
  const note = 'note: shot composition (position, look-at, dolly) lives in src/timeline.ts; these keys only scale it';
  return capLines(keys.length ? lines : ['no camera keys in range'], MAX_CHARS - note.length - 1) + '\n' + note;
}

export function formatCaptions(cues: Cue[], fps: number, q: ContextQuery): string {
  const rows = cues.filter((c) => overlaps(c.start, c.end, q) && has(q, c.text));
  if (!rows.length) return 'no captions match';
  return capLines(rows.map((c) => `f${c.start}-${c.end} ${mmss(c.start, fps)} ${c.text}`));
}

export function formatParts(m: Manifest, q: ContextQuery): string {
  const groups = new Map<string, string[]>();
  for (const p of m.parts ?? []) {
    if (!has(q, p.id, p.label, p.group, p.instanceLabel)) continue;
    const g = p.group ?? 'Other';
    const item = p.label && p.label !== p.id ? `${p.id}(${p.label})` : p.id;
    groups.set(g, [...(groups.get(g) ?? []), item]);
  }
  if (!groups.size) return 'no parts match';
  return capLines([...groups].map(([g, items]) => `${g}: ${items.join(', ')}`));
}

export function formatAudio(a: AudioTracks, fps: number, q: ContextQuery): string {
  const lines: string[] = [];
  for (const t of a.tracks ?? []) {
    const clips = (t.clips ?? []).filter((c) => overlaps(c.from, c.from + c.duration, q) && has(q, c.id, c.src, t.id, t.name));
    if (!clips.length && (q.query || q.from !== undefined || q.to !== undefined)) continue;
    lines.push(`${t.id} "${t.name ?? ''}" vol ${t.volume ?? 1}${t.muted ? ' muted' : ''}`);
    for (const c of clips) lines.push(`${c.id} ${c.from}+${c.duration} ${mmss(c.from, fps)} ${c.src}`);
  }
  return lines.length ? capLines(lines) : 'no audio matches';
}

export function formatSettings(m: Manifest, files: string[]): string {
  const c = m.captions;
  const lines = [
    `captions: languages ${c?.languages?.join(',') || 'none'}, active ${c?.active ?? 'none'}, burnIn ${c?.burnIn ? 'on' : 'off'}`,
    `scripts: ${Object.entries(m.scripts ?? {}).map(([k, v]) => `${k}=${v}`).join(' ') || 'none'}`,
    `files: ${files.join(' ') || 'none'}`,
  ];
  return lines.join('\n');
}

const MAIN_FILES = ['src/timeline.ts', 'src/Video.tsx', 'src/look/', 'SCRIPT.md', 'CLAUDE.md'];

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** Reads the needed project files and returns the compact text. Never throws. */
export async function getContext(projectDir: string, q: ContextQuery): Promise<string> {
  try {
    const m = await readJson<Manifest>(path.join(projectDir, 'studio.json'));
    const audioFile = async () => readJson<AudioTracks>(path.join(projectDir, 'audio-tracks.json'));
    if (q.topic === 'audio') {
      const a = await audioFile();
      return a ? formatAudio(a, m ? fpsOf(m) : 30, q) : 'no audio-tracks.json';
    }
    if (!m) return 'no studio.json';
    switch (q.topic) {
      case 'overview':
        return formatOverview(m, await audioFile());
      case 'scenes':
        return formatScenes(m, q);
      case 'camera':
        return formatCamera(m, q);
      case 'parts':
        return formatParts(m, q);
      case 'captions': {
        const dir = path.join(projectDir, 'public', 'captions');
        let lang = q.lang ?? m.captions?.active;
        if (!lang) lang = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.srt')).sort()[0]?.replace(/\.srt$/, '');
        if (!lang || !/^[\w-]+$/.test(lang)) return 'no captions';
        const src = await readFile(path.join(dir, `${lang}.srt`), 'utf8').catch(() => null);
        return src === null ? `no captions/${lang}.srt` : formatCaptions(parseSrt(src, fpsOf(m)), fpsOf(m), q);
      }
      case 'settings': {
        const present: string[] = [];
        for (const f of MAIN_FILES) if (await stat(path.join(projectDir, f)).then(() => true, () => false)) present.push(f);
        return formatSettings(m, present);
      }
    }
  } catch (e) {
    return `could not read context: ${(e as Error).message}`;
  }
}

/** Short label for approval cards / event summaries, e.g. `captions f300-600`. */
export function contextLabel(input: Record<string, unknown>): string {
  const range = input.from !== undefined || input.to !== undefined ? ` f${input.from ?? 0}-${input.to ?? ''}` : '';
  return `${input.topic ?? '?'}${range}${typeof input.query === 'string' && input.query ? ` "${input.query}"` : ''}`;
}
