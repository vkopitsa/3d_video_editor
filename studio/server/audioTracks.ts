import { randomBytes } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { EMPTY_AUDIO_TRACKS, validateAudioTracks, type AudioTracksData } from '@studio/contract/src/audioTracks';
import { readManifestFile } from './projectFiles';
import { resolveAsset } from './assets';

export const AUDIO_TRACKS_FILE = 'audio-tracks.json';

/** audio-tracks.json as data (missing = no tracks). Never evaluated as a module. */
export async function readAudioTracks(projectDir: string): Promise<AudioTracksData> {
  let raw: string;
  try { raw = await readFile(path.join(projectDir, AUDIO_TRACKS_FILE), 'utf8'); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY_AUDIO_TRACKS; throw e; }
  try { return JSON.parse(raw); } catch { throw new Error(`${AUDIO_TRACKS_FILE} is not valid JSON.`); }
}

/** Validates (schema, video length, every src exists under public/) and writes atomically. */
export async function saveAudioTracks(projectDir: string, data: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  let frames: number;
  try { frames = (await readManifestFile(projectDir)).durationInFrames; }
  catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
  const errors = validateAudioTracks(data, frames);
  if (errors.length) return { ok: false, error: errors.join('; ') };
  for (const t of (data as AudioTracksData).tracks) {
    for (const c of t.clips) {
      if (!(await resolveAsset(projectDir, c.src))) return { ok: false, error: `Audio file not found: ${c.src}` };
    }
  }
  const file = path.join(projectDir, AUDIO_TRACKS_FILE);
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
    await rename(tmp, file);
  } catch (e) {
    await rm(tmp, { force: true });
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  return { ok: true };
}
