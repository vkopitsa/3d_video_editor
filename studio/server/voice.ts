import path from 'node:path';
import { parseSrt } from '@studio/contract/src/captions';
import { parseVoiceClipId, voiceClipId, voiceTrackId } from '@studio/contract/src/voiceTrack';
import type { AudioClip, AudioTracksData } from '@studio/contract/src/audioTracks';
import { addAsset, deleteAsset, sanitizeAssetName } from './assets';
import { readAudioTracks, saveAudioTracks } from './audioTracks';
import { readCaption } from './captions';
import { readManifestFile } from './projectFiles';
import { generateCueVoice, type TtsDeps, type TtsSettings } from './tts';

export type VoiceItem = { cueIndex: number; src: string; start: number; seconds: number };

/**
 * Pure. Ensures track `voice-<lang>` and upserts one clip (id `voice-<lang>-<cue>`) per item, starting at the cue start.
 * A clip is replaced in whichever track it currently lives in (the user may have moved it). Items that would start at or
 * past the end of the video are skipped. `replaced` lists the old sources that are no longer referenced by the clip.
 */
export function upsertVoiceClips(data: AudioTracksData, lang: string, items: VoiceItem[], fps: number, durationInFrames: number): { data: AudioTracksData; replaced: string[]; skipped: number[] } {
  const tid = voiceTrackId(lang);
  let tracks = data.tracks.map((t) => ({ ...t, clips: [...t.clips] }));
  if (!tracks.some((t) => t.id === tid)) tracks.push({ id: tid, name: `Voice (${lang})`, muted: false, volume: 1, clips: [] });
  const replaced: string[] = [];
  const skipped: number[] = [];
  for (const it of items) {
    const from = Math.round(it.start * fps);
    const duration = Math.min(Math.round(it.seconds * fps), durationInFrames - from);
    if (from < 0 || duration < 1) { skipped.push(it.cueIndex); continue; }
    const id = voiceClipId(lang, it.cueIndex);
    const clip: AudioClip = { id, src: it.src, from, trimStart: 0, duration, volume: 1 };
    const owner = tracks.find((t) => t.clips.some((c) => c.id === id)) ?? tracks.find((t) => t.id === tid)!;
    const old = owner.clips.find((c) => c.id === id);
    if (old && old.src !== it.src) replaced.push(old.src);
    owner.clips = [...owner.clips.filter((c) => c.id !== id), clip];
  }
  tracks = tracks.map((t) => ({ ...t, clips: t.clips.sort((a, b) => a.from - b.from) }));
  return { data: { ...data, tracks }, replaced, skipped };
}

/**
 * Pure. Removes every voice clip of `lang` (id `voice-<lang>-<cue>`) from whichever track holds it. The tracks themselves
 * (with their mute/volume) are kept. `removed` lists the sources of the removed clips.
 */
export function removeVoiceClips(data: AudioTracksData, lang: string): { data: AudioTracksData; removed: string[] } {
  const removed: string[] = [];
  const tracks = data.tracks.map((t) => ({
    ...t,
    clips: t.clips.filter((c) => {
      const isVoice = parseVoiceClipId(c.id)?.lang === lang;
      if (isVoice) removed.push(c.src);
      return !isVoice;
    }),
  }));
  return { data: { ...data, tracks }, removed };
}

/** Deletes replaced generated files, but never one still referenced or not named like a voice file. */
async function dropReplaced(projectDir: string, lang: string, replaced: string[], data: AudioTracksData): Promise<void> {
  const used = new Set(data.tracks.flatMap((t) => t.clips.map((c) => c.src)));
  for (const src of new Set(replaced)) {
    if (used.has(src) || !path.posix.basename(src).startsWith(`voice-${lang}-`)) continue;
    await deleteAsset(projectDir, src).catch(() => {});
  }
}

type Fail = { ok: false; error: string; status?: number };
const fail = (error: string, status = 400): Fail => ({ ok: false, error, status });

async function context(projectDir: string, lang: string) {
  const c = await readCaption(projectDir, lang);
  if (!c.ok) return fail(c.error, c.status ?? 400);
  const m = await readManifestFile(projectDir);
  return { ok: true as const, cues: parseSrt(c.text), fps: m.fps, frames: m.durationInFrames };
}

/** Generates voice for the chosen cues (indexes into the parsed SRT), `'missing'` (cues with text and no clip) or `'all'`; saves audio-tracks.json. */
export async function generateVoice(projectDir: string, lang: string, which: number[] | 'missing' | 'all', settings: TtsSettings, deps: TtsDeps = {}):
  Promise<{ ok: true; generated: number; error?: string; data: AudioTracksData } | Fail> {
  const ctx = await context(projectDir, lang);
  if (!ctx.ok) return ctx;
  const { cues, fps, frames } = ctx;
  const tracks = await readAudioTracks(projectDir);
  let indexes: number[];
  if (Array.isArray(which)) {
    if (!which.every((i) => Number.isInteger(i) && i >= 0 && i < cues.length)) return fail('Unknown caption cue.');
    indexes = [...new Set(which)];
    if (indexes.some((i) => !cues[i].text.trim())) return fail('This caption cue has no text.');
  } else {
    const have = new Set(tracks.tracks.flatMap((t) => t.clips.map((c) => c.id)));
    indexes = cues.flatMap((c, i) => (c.text.trim() && (which === 'all' || !have.has(voiceClipId(lang, i))) ? [i] : []));
  }
  if (!indexes.length) return { ok: true, generated: 0, data: tracks };
  const items: VoiceItem[] = [];
  let error: string | undefined;
  for (const i of indexes) { // stop at the first failure: a bad key or voice would fail (and cost) every cue
    try {
      const g = await generateCueVoice(projectDir, lang, i, cues[i].text, settings, deps);
      items.push({ cueIndex: i, src: g.path, start: cues[i].start, seconds: g.seconds });
    } catch (e) { error = `Cue ${i + 1}: ${e instanceof Error ? e.message : String(e)}`; break; }
  }
  if (!items.length) return fail(error ?? 'Nothing was generated.', 502);
  const up = upsertVoiceClips(tracks, lang, items, fps, frames);
  const saved = await saveAudioTracks(projectDir, up.data);
  if (!saved.ok) return fail(saved.error);
  await dropReplaced(projectDir, lang, up.replaced, up.data);
  return { ok: true, generated: items.length - up.skipped.length, ...(error ? { error } : {}), data: up.data };
}

/** Removes all voice clips of `lang` and deletes their generated files (only `voice-<lang>-*` files no clip still uses). */
export async function clearVoice(projectDir: string, lang: string): Promise<{ ok: true; removed: number; data: AudioTracksData } | Fail> {
  const c = await readCaption(projectDir, lang);
  if (!c.ok) return fail(c.error, c.status ?? 400);
  const tracks = await readAudioTracks(projectDir);
  const r = removeVoiceClips(tracks, lang);
  if (!r.removed.length) return { ok: true, removed: 0, data: tracks };
  const saved = await saveAudioTracks(projectDir, r.data);
  if (!saved.ok) return fail(saved.error);
  await dropReplaced(projectDir, lang, r.removed, r.data);
  return { ok: true, removed: r.removed.length, data: r.data };
}

/** Attaches a user-provided audio file (raw stream) to a cue; `seconds` is its decoded duration, measured by the client. */
export async function importVoice(projectDir: string, lang: string, cueIndex: number, name: string, seconds: number, body: NodeJS.ReadableStream):
  Promise<{ ok: true; path: string; data: AudioTracksData } | (Fail & { tooLarge?: boolean })> {
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 3600) return fail('The audio duration is missing or invalid.');
  const ctx = await context(projectDir, lang);
  if (!ctx.ok) return ctx;
  const cue = ctx.cues[cueIndex];
  if (!Number.isInteger(cueIndex) || !cue) return fail('Unknown caption cue.');
  const clean = sanitizeAssetName(name);
  const ext = clean ? path.extname(clean) : '';
  if (!clean || !['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac'].includes(ext)) return fail('Choose an audio file (mp3, wav, ogg, m4a, aac or flac).');
  const added = await addAsset(projectDir, `voice-${lang}-${cueIndex}${ext}`, body);
  if (!added.ok) return { ...fail(added.error, added.tooLarge ? 413 : 400), tooLarge: added.tooLarge };
  const tracks = await readAudioTracks(projectDir);
  const up = upsertVoiceClips(tracks, lang, [{ cueIndex, src: added.path, start: cue.start, seconds }], ctx.fps, ctx.frames);
  if (up.skipped.length) { await deleteAsset(projectDir, added.path).catch(() => {}); return fail('This cue starts at the end of the video.'); }
  const saved = await saveAudioTracks(projectDir, up.data);
  if (!saved.ok) { await deleteAsset(projectDir, added.path).catch(() => {}); return fail(saved.error); }
  await dropReplaced(projectDir, lang, up.replaced, up.data);
  return { ok: true, path: added.path, data: up.data };
}
