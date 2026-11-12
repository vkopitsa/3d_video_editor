import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { validateManifest, type StudioManifest } from '@studio/contract/src/manifest';
import { validateSize } from '@studio/contract/src/format';

/** Sets width/height in <projectDir>/studio.json, preserving every other field. studio.json is read as data only. */
export async function setProjectFormat(projectDir: string, width: unknown, height: unknown): Promise<{ ok: true; width: number; height: number } | { ok: false; error: string }> {
  const bad = validateSize(width, height);
  if (bad) return { ok: false, error: bad };
  const file = path.join(projectDir, 'studio.json');
  let raw: string; let m: StudioManifest;
  try { raw = await readFile(file, 'utf8'); m = JSON.parse(raw); }
  catch (e) { return { ok: false, error: `studio.json is unreadable: ${e instanceof Error ? e.message : e}` }; }
  const next = { ...m, width: width as number, height: height as number };
  const errors = validateManifest(next);
  if (errors.length) return { ok: false, error: `studio.json is invalid: ${errors.join('; ')}` };
  await writeFile(file, JSON.stringify(next, null, 2) + (raw.endsWith('\n') ? '\n' : ''));
  return { ok: true, width: next.width, height: next.height };
}
