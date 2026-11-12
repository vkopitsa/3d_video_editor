import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { validateManifest, type StudioManifest } from '@studio/contract/src/manifest';
import { validateCamera, type CameraSettings } from '@studio/contract/src/camera';

/**
 * Sets `camera` (static values and animation `keys`; keys are checked against durationInFrames by validateManifest) in <projectDir>/studio.json, preserving every other field. An empty/null camera removes the key
 * (defaults). studio.json is read as data only.
 */
export async function setProjectCamera(projectDir: string, camera: unknown): Promise<{ ok: true; camera: CameraSettings | null } | { ok: false; error: string }> {
  // An empty `keys` list is dropped; an object left with nothing resets the camera.
  const isObj = typeof camera === 'object' && camera !== null && !Array.isArray(camera);
  const cleaned = isObj && Array.isArray((camera as { keys?: unknown }).keys) && (camera as { keys: unknown[] }).keys.length === 0
    ? Object.fromEntries(Object.entries(camera as object).filter(([k]) => k !== 'keys')) : camera;
  const value = cleaned === null || (typeof cleaned === 'object' && !Array.isArray(cleaned) && Object.keys(cleaned as object).length === 0) ? undefined : cleaned;
  const bad = validateCamera(value);
  if (bad) return { ok: false, error: bad };
  const file = path.join(projectDir, 'studio.json');
  let raw: string; let m: StudioManifest;
  try { raw = await readFile(file, 'utf8'); m = JSON.parse(raw); }
  catch (e) { return { ok: false, error: `studio.json is unreadable: ${e instanceof Error ? e.message : e}` }; }
  const { camera: _old, ...rest } = m;
  const next: StudioManifest = value === undefined ? rest : { ...rest, camera: value as CameraSettings };
  const errors = validateManifest(next);
  if (errors.length) return { ok: false, error: `studio.json is invalid: ${errors.join('; ')}` };
  await writeFile(file, JSON.stringify(next, null, 2) + (raw.endsWith('\n') ? '\n' : ''));
  return { ok: true, camera: next.camera ?? null };
}
