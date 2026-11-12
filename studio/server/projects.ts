import { cp, lstat, mkdir, readdir, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { commitPaths } from './git';
import { liveRenderLock } from './render';
import { PROJECT_NAME } from '../shared/projectName';

export { PROJECT_NAME };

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

/** `bridge-demo` -> `BridgeDemo`. */
const pascal = (name: string) => name.split('-').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('');

const BINARY = /\.(png|jpe?g|gif|webp|ico|mp3|wav|ogg|m4a|aac|flac|mp4|mov|woff2?)$/i;

async function copyTemplate(src: string, dest: string, vars: Record<string, string>): Promise<void> {
  await mkdir(dest, { recursive: true });
  for (const e of await readdir(src, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue;
    const from = path.join(src, e.name);
    const to = path.join(dest, e.name);
    if (e.isDirectory()) await copyTemplate(from, to, vars);
    else if (BINARY.test(e.name)) await cp(from, to);
    else {
      let text = await readFile(from, 'utf8');
      for (const [k, v] of Object.entries(vars)) text = text.split(k).join(v);
      await writeFile(to, text);
    }
  }
}

/** Package names of the root's npm workspaces plus single-folder workspace paths (e.g. `studio`, usable with `-w`). */
async function workspaceNames(repoDir: string): Promise<Set<string>> {
  const names = new Set<string>();
  let patterns: unknown;
  try { patterns = JSON.parse(await readFile(path.join(repoDir, 'package.json'), 'utf8')).workspaces; } catch { return names; }
  if (!Array.isArray(patterns)) return names;
  for (const p of patterns) {
    if (typeof p !== 'string') continue;
    let dirs = [p];
    if (p.endsWith('/*')) {
      const base = p.slice(0, -2);
      dirs = (await readdir(path.join(repoDir, base), { withFileTypes: true }).catch(() => []))
        .filter((e) => e.isDirectory()).map((e) => `${base}/${e.name}`);
    } else names.add(p);
    for (const d of dirs) {
      names.add(path.basename(d)); // folder names also collide (`-w <folder>`)
      try {
        const name = JSON.parse(await readFile(path.join(repoDir, d, 'package.json'), 'utf8')).name;
        if (typeof name === 'string') { names.add(name); names.add(name.replace(/^@[^/]+\//, '')); }
      } catch { /* not a package */ }
    }
  }
  return names;
}

/**
 * Why `name` cannot be a new workspace: it equals a workspace package name or folder, or an installed
 * top-level `node_modules/<name>` (npm would clash on the link and `-w <name>` would be ambiguous). Else null.
 */
async function nameCollision(repoDir: string, name: string): Promise<string | null> {
  const taken = (await workspaceNames(repoDir)).has(name)
    || (await lstat(path.join(repoDir, 'node_modules', name)).then(() => true, () => false));
  return taken ? `The name "${name}" is already used by a package in this repo. Choose another name.` : null;
}

/**
 * Creates `projects/<name>` from the template, runs `install` at the repo root (links the new workspace)
 * and commits the folder plus `package-lock.json` (no Studio-Turn trailer).
 *
 * `install` is needed: the project is a new npm workspace, so `node_modules/<name>` and its lockfile entry
 * only exist after it, and the root `npm run typecheck` (which runs every workspace) needs them. (Verified:
 * see the Task 2 real check; its result is recorded in the task report.)
 */
export async function createProject(o: {
  repoDir: string; projectsDir: string; templateDir: string; name: string; title: string;
  install: (repoDir: string) => Promise<void>;
}): Promise<{ ok: true; commit: string | null } | { ok: false; error: string }> {
  if (typeof o.name !== 'string' || !PROJECT_NAME.test(o.name)) {
    return { ok: false, error: 'Project names are lowercase letters, digits and dashes, starting with a letter (2-40 characters).' };
  }
  const dir = path.join(o.projectsDir, o.name);
  if (await stat(dir).then(() => true, () => false)) return { ok: false, error: `Project "${o.name}" already exists.` };
  const collision = await nameCollision(o.repoDir, o.name);
  if (collision) return { ok: false, error: collision };
  const title = (o.title ?? '').trim() || o.name;
  const lockFile = path.join(o.repoDir, 'package-lock.json');
  const lockBefore = await readFile(lockFile, 'utf8').catch(() => null);
  try {
    await copyTemplate(o.templateDir, dir, { __NAME__: o.name, __TITLE__: JSON.stringify(title).slice(1, -1) /* only used inside studio.json strings */, __COMPOSITION_ID__: pascal(o.name) });
    await o.install(o.repoDir);
    const commit = await commitPaths(o.repoDir, [path.relative(o.repoDir, dir), 'package-lock.json'], `studio: new project ${o.name}`);
    return { ok: true, commit };
  } catch (e) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    // Undo what a half-done install left behind: the lockfile as it was (keeps the user's own uncommitted edits)
    // and the workspace link node_modules/<name> (a symlink to the removed folder; real packages are left alone).
    if (lockBefore !== null) await writeFile(lockFile, lockBefore).catch(() => undefined);
    const link = path.join(o.repoDir, 'node_modules', o.name);
    if ((await lstat(link).catch(() => null))?.isSymbolicLink()) await unlink(link).catch(() => undefined);
    return { ok: false, error: `Could not create the project: ${(e as Error).message}` };
  }
}
