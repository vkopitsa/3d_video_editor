// Helpers for render.mjs: per-output work/bundle dirs and the single-render lock.
// Lock format (shared with Studio): renders/.render.lock = JSON {pid, out, startedAt}.
import { closeSync, existsSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const stem = (out) => basename(out).replace(/\.mp4$/i, "");
export const workDirFor = (out) => resolve(dirname(out), `.work-${stem(out)}`);
export const bundleDirFor = (out) => resolve(dirname(out), `.bundle-${stem(out)}`);
export const lockPathFor = (rendersDir) => resolve(rendersDir, ".render.lock");

export const pidAlive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === "EPERM"; }
};

const readLock = (path) => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; } };

/** Returns { ok: true } after taking the lock, or { ok: false, holder } if a live process holds it. Stale locks are taken over. */
export function acquireLock(path, out, pid = process.pid) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = openSync(path, "wx");
      writeSync(fd, JSON.stringify({ pid, out, startedAt: new Date().toISOString() }));
      closeSync(fd);
      return { ok: true };
    } catch (e) {
      if (e?.code !== "EEXIST") throw e;
    }
    const holder = readLock(path);
    if (holder && pidAlive(holder.pid) && holder.pid !== pid) return { ok: false, holder };
    try { unlinkSync(path); } catch {} // stale, unreadable or our own leftover: take over
  }
  return { ok: false, holder: readLock(path) };
}

/** Removes the lock only if this pid owns it. */
export function releaseLock(path, pid = process.pid) {
  if (!existsSync(path)) return;
  const holder = readLock(path);
  if (holder && holder.pid !== pid) return;
  try { unlinkSync(path); } catch {}
}
