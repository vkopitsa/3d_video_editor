import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { validateManifest, type SceneDef, type StudioManifest } from '@studio/contract/src/manifest';
import { storyWarnings } from '@studio/contract/src/story';

const FIELDS = ['role', 'purpose', 'energy'] as const;

/**
 * Sets the story fields (role, purpose, energy) of scenes in <projectDir>/studio.json. `story` is a list of
 * `{ id, role?, purpose?, energy? }`: a field left out is kept, null or '' removes it. Only those three fields can
 * change: ids, labels and timings are never touched, and an unknown scene id is refused. studio.json is read as data.
 */
export async function setSceneStory(projectDir: string, story: unknown): Promise<{ ok: true; scenes: SceneDef[]; warnings: string[] } | { ok: false; error: string }> {
  if (!Array.isArray(story)) return { ok: false, error: 'story must be a list of { id, role, purpose, energy }' };
  const file = path.join(projectDir, 'studio.json');
  let raw: string; let m: StudioManifest;
  try { raw = await readFile(file, 'utf8'); m = JSON.parse(raw); }
  catch (e) { return { ok: false, error: `studio.json is unreadable: ${e instanceof Error ? e.message : e}` }; }
  if (!Array.isArray(m.scenes)) return { ok: false, error: 'studio.json has no scenes' };
  const patches = new Map<string, Record<string, unknown>>();
  for (const entry of story) {
    if (typeof entry !== 'object' || entry === null || typeof (entry as { id?: unknown }).id !== 'string') return { ok: false, error: 'every story entry needs a scene id' };
    const id = (entry as { id: string }).id;
    if (!m.scenes.some((s) => s.id === id)) return { ok: false, error: `unknown scene "${id}"` };
    if (patches.has(id)) return { ok: false, error: `scene "${id}" is listed twice` };
    patches.set(id, entry as Record<string, unknown>);
  }
  const scenes = m.scenes.map((s) => {
    const patch = patches.get(s.id);
    if (!patch) return s;
    const next: Record<string, unknown> = { ...s };
    for (const f of FIELDS) {
      if (!(f in patch) || patch[f] === undefined) continue;
      const v = typeof patch[f] === 'string' ? (patch[f] as string).trim() : patch[f];
      if (v === null || v === '') delete next[f];
      else next[f] = v;
    }
    return next as SceneDef;
  });
  const next: StudioManifest = { ...m, scenes };
  const errors = validateManifest(next);
  if (errors.length) return { ok: false, error: `studio.json is invalid: ${errors.join('; ')}` };
  await writeFile(file, JSON.stringify(next, null, 2) + (raw.endsWith('\n') ? '\n' : ''));
  return { ok: true, scenes, warnings: storyWarnings(scenes) };
}
