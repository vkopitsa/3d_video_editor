import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';

export type AssetKind = 'audio' | 'image' | 'other';
export type AssetInfo = { path: string; kind: AssetKind; size: number };
export const MAX_ASSET_BYTES = 200 * 1024 * 1024;
export const tooLargeMessage = (maxBytes: number) => `File is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`;
type Result = { ok: true; path: string } | { ok: false; error: string; tooLarge?: boolean };

const AUDIO = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac']);
const IMAGE = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg']);
const extOf = (name: string) => path.extname(name).slice(1).toLowerCase();

export function classifyAsset(name: string): AssetKind {
  const e = extOf(name);
  return AUDIO.has(e) ? 'audio' : IMAGE.has(e) ? 'image' : 'other';
}

/** Basename only, lowercased, `[^a-z0-9._-]` becomes `-`; null unless it keeps an allowed extension. */
export function sanitizeAssetName(name: string): string | null {
  const base = name.replace(/\\/g, '/').split('/').pop() ?? '';
  const clean = base.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
  return classifyAsset(clean) === 'other' ? null : clean;
}

const publicDir = (projectDir: string) => path.join(projectDir, 'public');
const folderOf = (kind: AssetKind) => (kind === 'audio' ? 'audio' : 'images');
const fail = (error: string): Result => ({ ok: false, error });
const BAD_EXT = 'Unsupported file type. Allowed: mp3 wav ogg m4a aac flac png jpg jpeg webp gif svg.';

export async function listAssets(projectDir: string): Promise<AssetInfo[]> {
  const root = publicDir(projectDir);
  const out: AssetInfo[] = [];
  const walk = async (rel: string): Promise<void> => {
    let entries;
    try { entries = await fs.readdir(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(r);
      else if (e.isFile()) {
        try { out.push({ path: r, kind: classifyAsset(e.name), size: (await fs.stat(path.join(root, r))).size }); } catch { /* vanished: skip */ }
      }
    }
  };
  await walk('');
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Absolute real path of `<project>/public/<rel>` if it exists and stays under public/, else null. */
export async function resolveAsset(projectDir: string, rel: unknown): Promise<string | null> {
  if (typeof rel !== 'string' || rel === '' || rel.includes('\0') || path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) return null;
  if (rel.split(/[\\/]/).includes('..')) return null;
  try {
    const root = await fs.realpath(publicDir(projectDir));
    const real = await fs.realpath(path.join(root, rel));
    if (!real.startsWith(root + path.sep)) return null;
    if (!(await fs.stat(real)).isFile()) return null;
    return real;
  } catch { return null; }
}

/** Moves/links `src` to `dir/name`, adding -2, -3… on collision; never overwrites. Returns the final file name. */
async function placeUnique(src: string, dir: string, name: string, move: boolean): Promise<string> {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : `${stem}-${n}${ext}`;
    try {
      await fs.link(src, path.join(dir, candidate));
      if (move) {
        try { await fs.unlink(src); }
        catch (e) { await fs.rm(path.join(dir, candidate), { force: true }); throw e; } // don't orphan the linked copy
      }
      return candidate;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
}

export async function addAsset(
  projectDir: string, name: string, body: NodeJS.ReadableStream, maxBytes = MAX_ASSET_BYTES,
): Promise<Result> {
  const clean = sanitizeAssetName(name);
  if (!clean) return fail(BAD_EXT);
  const folder = folderOf(classifyAsset(clean));
  const dir = path.join(publicDir(projectDir), folder);
  await fs.mkdir(dir, { recursive: true });
  try {
    const realProject = await fs.realpath(projectDir);
    const realPublic = await fs.realpath(publicDir(projectDir));
    const realDir = await fs.realpath(dir);
    if (!realPublic.startsWith(realProject + path.sep) || !realDir.startsWith(realPublic + path.sep)) return fail('Asset folder is outside the project.');
  } catch { return fail('Asset folder is not usable.'); }
  const tmp = path.join(dir, `.upload-${randomBytes(6).toString('hex')}`);
  const out = createWriteStream(tmp, { flags: 'wx' });
  try {
    await new Promise<void>((resolve, reject) => {
      let size = 0;
      let done = false;
      const end = (err?: Error) => { if (done) return; done = true; if (err) { out.destroy(); reject(err); } else resolve(); };
      let over = false;
      body.on('data', (chunk: Buffer | string) => {
        if (over) return; // draining: discard
        size += chunk.length;
        if (size > maxBytes) { over = true; end(new TooLarge(tooLargeMessage(maxBytes))); body.resume(); return; }
        if (!out.write(chunk)) { body.pause(); out.once('drain', () => body.resume()); }
      });
      body.on('end', () => out.end(() => end()));
      body.on('error', (e) => end(e));
      body.on('close', () => { if (!(body as { readableEnded?: boolean }).readableEnded && !over) end(new Error('Upload was interrupted.')); });
      out.on('error', (e) => end(e));
    });
    if ((await fs.stat(tmp)).size === 0) { await fs.rm(tmp, { force: true }); return fail('The file is empty.'); }
    const final = await placeUnique(tmp, dir, clean, true);
    return { ok: true, path: `${folder}/${final}` };
  } catch (e) {
    out.destroy();
    await fs.rm(tmp, { force: true });
    return e instanceof TooLarge ? { ok: false, error: e.message, tooLarge: true } : fail(e instanceof Error ? e.message : String(e));
  }
}

class TooLarge extends Error {}

export async function renameAsset(projectDir: string, rel: string, newName: string): Promise<Result> {
  const abs = await resolveAsset(projectDir, rel);
  if (!abs) return fail('No such asset.');
  const clean = sanitizeAssetName(newName);
  if (!clean) return fail(BAD_EXT);
  const dir = path.dirname(abs);
  if (clean === path.basename(abs)) return { ok: true, path: path.relative(await fs.realpath(publicDir(projectDir)), abs).split(path.sep).join('/') };
  // Case-only rename on a case-insensitive FS: the target name resolves to the file itself, so go through a temp name.
  let from = abs;
  const ino = (await fs.stat(abs)).ino;
  const same = await fs.stat(path.join(dir, clean)).then((t) => t.ino === ino, () => false);
  if (same) {
    from = path.join(dir, `.rename-${randomUUID()}`);
    await fs.rename(abs, from);
  }
  let final: string;
  try { final = await placeUnique(from, dir, clean, true); }
  catch (e) { if (from !== abs) await fs.rename(from, abs).catch(() => {}); throw e; }
  return { ok: true, path: path.relative(await fs.realpath(publicDir(projectDir)), path.join(dir, final)).split(path.sep).join('/') };
}

export async function deleteAsset(projectDir: string, rel: string): Promise<Result> {
  const abs = await resolveAsset(projectDir, rel);
  if (!abs) return fail('No such asset.');
  await fs.unlink(abs);
  return { ok: true, path: rel };
}
