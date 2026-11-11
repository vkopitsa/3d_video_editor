import { lstat } from 'node:fs/promises';
import path from 'node:path';
import type { Session } from './session';
import type { RenderManager } from './render';
import { readManifestFile } from './projectFiles';
import { PROJECT_NAME, anyLiveRenderLock } from './projects';

export type ProjectContext = { name: string; dir: string; session: Session; render: RenderManager };

export type HostDeps = {
  repoDir: string;
  projectsDir: string;
  makeContext(dir: string): Promise<ProjectContext>;
  disposeContext(c: ProjectContext): Promise<void>;
  startPreview(dir: string): Promise<void>;
  stopPreview(): Promise<void>;
  broadcast(m: unknown): void;
};

type Result = { ok: true } | { ok: false; error: string };

const LOCK_POLL_MS = 2000;
const lockMessage = (name: string) => `A render is running in projects/${name}. Wait for it to finish, then try again.`;

/**
 * Owns the open project. Routes and the WebSocket get the project ONLY through `current()`; switching is refused
 * while anything (agent turn, render, a live render lock in any project) uses it, so nothing is left half-switched.
 */
export class ProjectHost {
  private ctx: ProjectContext | null = null;
  private switching = false;
  /** Cached "live render lock in some project" for the synchronous `externalBusy` checks of Session/RenderManager. */
  private lockedBy: string | null = null;
  private timer: ReturnType<typeof setInterval>;

  constructor(private d: HostDeps) {
    this.timer = setInterval(() => { void this.refreshLock(); }, LOCK_POLL_MS);
    this.timer.unref();
    void this.refreshLock();
  }

  current(): ProjectContext | null {
    return this.ctx;
  }

  private async refreshLock(): Promise<string | null> {
    this.lockedBy = await anyLiveRenderLock(this.d.projectsDir).catch(() => null);
    return this.lockedBy;
  }

  /** Synchronous: a project switch in progress, or the cached live render lock. For Session/RenderManager `externalBusy`. */
  externalBusy(): string | null {
    if (this.switching) return 'Studio is switching projects. Try again in a moment.';
    return this.lockedBy ? lockMessage(this.lockedBy) : null;
  }

  /** Why the project cannot be switched or closed now (fresh lock check), else null. */
  async busyReason(): Promise<string | null> {
    const c = this.ctx;
    if (c?.session.busy) return 'Claude is still working on a request. Wait for it to finish or stop it.';
    const r = c?.render.busyReason();
    if (r) return r;
    const locked = await this.refreshLock();
    return locked ? lockMessage(locked) : null;
  }

  /** Runs `fn` as the only switch; new turns/renders are refused (externalBusy) from here on. */
  private async exclusive(fn: () => Promise<Result>): Promise<Result> {
    if (this.switching) return { ok: false, error: 'Studio is already switching projects. Try again in a moment.' };
    this.switching = true;
    try {
      const busy = await this.busyReason();
      if (busy) return { ok: false, error: busy };
      return await fn();
    } finally {
      this.switching = false;
    }
  }

  private async unload(): Promise<void> {
    const old = this.ctx;
    this.ctx = null;
    if (old) await this.d.disposeContext(old);
    await this.d.stopPreview();
  }

  async open(name: string): Promise<Result> {
    if (typeof name !== 'string' || !PROJECT_NAME.test(name)) return { ok: false, error: 'Invalid project name.' };
    const dir = path.join(this.d.projectsDir, name);
    const st = await lstat(dir).catch(() => null);
    if (!st?.isDirectory()) return { ok: false, error: `There is no project "${name}".` };
    if (this.ctx?.name === name && !this.switching) return { ok: true };
    return this.exclusive(async () => {
      try { await readManifestFile(dir); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
      await this.unload();
      try {
        this.ctx = await this.d.makeContext(dir);
        await this.d.startPreview(dir);
      } catch (e) {
        await this.unload().catch(() => {});
        this.d.broadcast({ type: 'project-changed', name: null });
        return { ok: false, error: `Could not open "${name}": ${e instanceof Error ? e.message : e}` };
      }
      this.d.broadcast({ type: 'project-changed', name });
      return { ok: true };
    });
  }

  async close(): Promise<Result> {
    return this.exclusive(async () => {
      await this.unload();
      this.d.broadcast({ type: 'project-changed', name: null });
      return { ok: true };
    });
  }

  /** Stops the lock poll (shutdown). */
  dispose(): void {
    clearInterval(this.timer);
  }
}
