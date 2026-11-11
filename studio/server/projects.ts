import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { liveRenderLock } from './render';

/** A project folder name directly under `<repo>/projects/`: no path characters, so it can never leave that folder. */
export const PROJECT_NAME = /^[a-z][a-z0-9-]{1,39}$/;

export type ProjectInfo = { name: string; title: string; open: boolean };

/** Valid project folder names directly under `projectsDir` (real directories only, no symlinks). */
async function projectFolders(projectsDir: string): Promise<string[]> {
  let entries;
  try { entries = await readdir(projectsDir, { withFileTypes: true }); } catch { return []; }
  return entries.filter((e) => e.isDirectory() && PROJECT_NAME.test(e.name)).map((e) => e.name).sort();
}

/** Folders with a readable studio.json (read as a file, never evaluated); title from it, else the folder name. */
export async function listProjects(projectsDir: string, openName: string | null): Promise<ProjectInfo[]> {
  const out: ProjectInfo[] = [];
  for (const name of await projectFolders(projectsDir)) {
    let m: unknown;
    try { m = JSON.parse(await readFile(path.join(projectsDir, name, 'studio.json'), 'utf8')); } catch { continue; }
    const title = m && typeof m === 'object' && typeof (m as { title?: unknown }).title === 'string' && (m as { title: string }).title
      ? (m as { title: string }).title : name;
    out.push({ name, title, open: name === openName });
  }
  return out;
}

/** The name of a project whose `renders/.render.lock` belongs to a live process (the GPU is shared), else null. */
export async function anyLiveRenderLock(projectsDir: string): Promise<string | null> {
  for (const name of await projectFolders(projectsDir)) {
    if (await liveRenderLock(path.join(projectsDir, name))) return name;
  }
  return null;
}
