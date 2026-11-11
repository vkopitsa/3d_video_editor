import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { validateManifest, type StudioManifest } from '@studio/contract/src/manifest';

/**
 * studio.json and the SRT are read as plain files. Studio never evaluates project modules in its own Node
 * process (agent-edited code must only run in the sandboxed preview or in user-approved commands).
 */
export async function readManifestFile(projectDir: string): Promise<StudioManifest> {
  let m: StudioManifest;
  try {
    m = JSON.parse(await readFile(path.join(projectDir, 'studio.json'), 'utf8'));
  } catch (e) {
    throw new Error(`studio.json is unreadable: ${e instanceof Error ? e.message : e}`);
  }
  const shapeOk = m && typeof m === 'object' && Array.isArray(m.scenes) && Array.isArray(m.parts)
    && [m.fps, m.width, m.height, m.durationInFrames].every((n) => Number.isFinite(n) && n > 0);
  if (!shapeOk) throw new Error('studio.json is invalid: expected fps, width, height, durationInFrames, scenes and parts.');
  const errors = validateManifest(m);
  if (errors.length) throw new Error(`studio.json is invalid: ${errors.join('; ')}`);
  return m;
}

/** The subtitle file named by the manifest, or null when there is none / it is not a regular file inside the project. */
export async function readSubtitlesFile(projectDir: string): Promise<string | null> {
  let m: StudioManifest;
  try { m = await readManifestFile(projectDir); } catch { return null; }
  if (!m.subtitles || typeof m.subtitles !== 'string') return null;
  try {
    const root = await realpath(projectDir);
    const file = await realpath(path.resolve(projectDir, m.subtitles));
    if (!file.startsWith(root + path.sep)) return null;
    return await readFile(file, 'utf8');
  } catch { return null; }
}
