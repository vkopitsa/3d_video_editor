import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import path from 'node:path';

export type RenderMsg =
  | { type: 'render-state'; running: 'render' | 'still' | null; done: number; total: number; startedAt?: number }
  | { type: 'render-progress'; done: number; total: number }
  | { type: 'render-done'; path: string }
  | { type: 'render-failed'; reason: string; stderrTail: string }
  | { type: 'render-cancelled' };

export type RenderOptions = {
  projectDir: string;
  send: (m: RenderMsg) => void;
  /** Reason a render/still cannot start now (e.g. an agent turn is running), else null. */
  externalBusy?: () => string | null;
  /** Clock for output names (tests). */
  now?: () => Date;
};

export type StartResult = { ok: true } | { ok: false; busy: string };
export type StillResult = { ok: true; file: string } | { ok: false; busy?: string; error?: string };

const FRAMES = /^\d+-\d+$/;
const TAIL_BYTES = 4000;

/** Fixed npm script names: never read from studio.json, which the agent can edit without approval. */
const SCRIPTS = { render: 'render', still: 'still' } as const;
const LOCK_FILE = 'renders/.render.lock';

type Lock = { pid: number; out?: string; startedAt?: string | number }; // render.mjs writes an ISO string

/** The live process holding the CLI render lock (`renders/.render.lock`, JSON {pid,out,startedAt}), or null if absent/stale/malformed. */
export async function liveRenderLock(projectDir: string): Promise<Lock | null> {
  let l: Lock;
  try { l = JSON.parse(await readFile(path.join(projectDir, LOCK_FILE), 'utf8')); } catch { return null; }
  if (!l || !Number.isInteger(l.pid) || l.pid <= 0) return null;
  try { process.kill(l.pid, 0); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EPERM') return null; }
  return l;
}

/** Every descendant pid of `root` (Chrome etc. may have left the process group). Best effort. */
function descendants(root: number): number[] {
  try {
    const kids = new Map<number, number[]>();
    for (const line of execFileSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' }).split('\n')) {
      const [pid, ppid] = line.trim().split(/\s+/).map(Number);
      if (Number.isInteger(pid) && Number.isInteger(ppid)) kids.set(ppid, [...(kids.get(ppid) ?? []), pid]);
    }
    const out: number[] = [];
    for (const q = [root]; q.length;) for (const k of kids.get(q.pop()!) ?? []) { out.push(k); q.push(k); }
    return out;
  } catch { return []; }
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sigAll = (pid: number, others: number[], sig: NodeJS.Signals) => {
  try { process.kill(-pid, sig); } catch { /* group gone */ }
  for (const o of others) try { process.kill(o, sig); } catch { /* gone */ }
};

export const stillRelPath = (frame: number) => `out/studio-still-${frame}.png`;
export const viewRelPath = (frame: number) => `out/studio-view-${frame}.jpg`;

/** Resolves a user-supplied still path to a file inside <projectDir>/out, or null. */
export function resolveStillFile(projectDir: string, p: unknown): string | null {
  if (typeof p !== 'string' || p.includes('\0')) return null;
  const outDir = path.resolve(projectDir, 'out');
  const file = path.resolve(projectDir, p);
  if (path.dirname(file) !== outDir || !/^studio-still-\d+\.png$/.test(path.basename(file))) return null;
  try {
    // A symlink inside out/ must not lead out of it.
    if (path.dirname(realpathSync(file)) !== realpathSync(outDir)) return null;
  } catch { /* not there yet: sendFile will 404 */ }
  return file;
}

type Job = { kind: 'render' | 'still'; child: ChildProcess; cancelled: boolean; stderr: string; startedAt: number };
type Outcome = { done?: string; failed?: string; code: number | null; stderr: string; cancelled: boolean };

export class RenderManager {
  private job: Job | null = null;
  /** Slot reserved synchronously while a start is awaiting (script lookup, mkdir) so nothing can slip in. */
  private starting = false;
  private progress = { done: 0, total: 0 };

  constructor(private o: RenderOptions) {}

  /** Why a new agent turn must wait, or null. */
  busyReason(): string | null {
    if (!this.job) return this.starting ? 'A render is starting. Try again in a moment.' : null;
    return this.job.kind === 'render' ? 'A render is running. Wait for it to finish or cancel it.' : 'A final still is rendering. Try again in a moment.';
  }

  state(): RenderMsg {
    return { type: 'render-state', running: this.job?.kind ?? null, ...this.progress, startedAt: this.job?.startedAt };
  }

  private exec(kind: 'render' | 'still', script: string, args: string[], onProgress?: (d: number, t: number) => void): Promise<Outcome> {
    const child = spawn('npm', ['run', script, '--', ...args], {
      cwd: this.o.projectDir, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const job: Job = { kind, child, cancelled: false, stderr: '', startedAt: Date.now() };
    this.job = job;
    return new Promise((resolve) => {
      const out: Outcome = { code: null, stderr: '', cancelled: false };
      let buf = '';
      const line = (l: string) => {
        const t = l.trim();
        let m: RegExpMatchArray | null;
        if ((m = t.match(/^PROGRESS (\d+)\/(\d+)$/))) onProgress?.(Number(m[1]), Number(m[2]));
        else if ((m = t.match(/^DONE (.+)$/))) out.done = m[1];
        else if ((m = t.match(/^FAILED (.*)$/))) out.failed = m[1];
      };
      child.stdout!.setEncoding('utf8').on('data', (d: string) => {
        buf += d;
        const parts = buf.split('\n');
        buf = parts.pop() ?? '';
        parts.forEach(line);
      });
      child.stderr!.setEncoding('utf8').on('data', (d: string) => { job.stderr = (job.stderr + d).slice(-TAIL_BYTES); });
      const finish = (code: number | null, err?: Error) => {
        if (buf) line(buf);
        buf = '';
        if (this.job === job) this.job = null;
        out.code = code;
        out.cancelled = job.cancelled;
        out.stderr = (err ? `${err.message}\n` : '') + job.stderr;
        resolve(out);
      };
      child.on('error', (e) => finish(null, e));
      child.on('close', (code) => finish(code));
    });
  }

  /** `hooks` let a caller (Export) follow this render: `onSettled` runs right after the job slot is freed. */
  async startRender(opts: { frames?: string; quality?: 'final' | 'draft' } = {}, hooks: { onProgress?: (done: number, total: number) => void; onSettled?: (r: { done?: string; failed?: string; cancelled: boolean }) => void } = {}): Promise<StartResult> {
    const busy = this.busyReason() ?? this.o.externalBusy?.() ?? null;
    if (busy) return { ok: false, busy };
    this.starting = true; // reserved before any await
    let p: Promise<Outcome>;
    try {
      const args = [`--quality=${opts.quality === 'draft' ? 'draft' : 'final'}`];
      if (opts.frames !== undefined) {
        if (!FRAMES.test(opts.frames)) throw new Error('Frames must look like 0-299.');
        args.push(`--frames=${opts.frames}`);
      }
      const lock = await liveRenderLock(this.o.projectDir);
      if (lock) return { ok: false, busy: `Another render is already rendering${lock.out ? ` to ${lock.out}` : ''} (process ${lock.pid}). Wait for it to finish, or stop it, then try again.` };
      // Studio-only output: the CLI's default output, work dir and bundle stay untouched.
      const stamp = (this.o.now?.() ?? new Date()).toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-');
      const name = opts.frames !== undefined ? `studio-frames-${opts.frames}-${stamp}` : `studio-${stamp}`;
      args.push(`--out=renders/${name}.mp4`);
      this.progress = { done: 0, total: 0 };
      p = this.exec('render', SCRIPTS.render, args, (done, total) => {
        this.progress = { done, total };
        this.o.send({ type: 'render-progress', done, total });
        hooks.onProgress?.(done, total);
      });
    } finally {
      this.starting = false; // exec has set this.job synchronously on success
    }
    this.o.send(this.state());
    void p.then((r) => {
      hooks.onSettled?.({ done: r.code === 0 && r.failed === undefined ? r.done : undefined, failed: r.failed ?? (r.code === 0 ? undefined : `The render stopped unexpectedly (exit ${r.code}).`), cancelled: r.cancelled });
      if (r.cancelled) this.o.send({ type: 'render-cancelled' });
      else if (r.code === 0 && r.done && r.failed === undefined) this.o.send({ type: 'render-done', path: r.done });
      else this.o.send({ type: 'render-failed', reason: r.failed ?? (r.code === 0 ? 'The render ended without reporting an output file.' : `The render stopped unexpectedly (exit ${r.code}).`), stderrTail: r.stderr });
      this.o.send(this.state());
    });
    return { ok: true };
  }

  runStill(frame: number): Promise<StillResult> {
    return this.still(frame, stillRelPath(frame), ['--quality=final'], this.o.externalBusy);
  }

  /**
   * A small JPEG still for the agent. The running agent turn is the busy holder, so `externalBusy` is skipped;
   * another job or a live CLI render still refuses it.
   */
  runAgentStill(frame: number, opts: { quality: 'draft' | 'final'; scale: number }): Promise<StillResult> {
    const scale = Math.min(1, Math.max(0.1, opts.scale));
    return this.still(frame, viewRelPath(frame), [`--quality=${opts.quality === 'final' ? 'final' : 'draft'}`, `--scale=${scale}`], undefined, true);
  }

  private async still(frame: number, rel: string, extra: string[], externalBusy?: () => string | null, checkLock = false): Promise<StillResult> {
    const busy = this.busyReason() ?? externalBusy?.() ?? null;
    if (busy) return { ok: false, busy };
    if (!Number.isInteger(frame) || frame < 0) return { ok: false, error: 'Invalid frame.' };
    this.starting = true; // reserved before any await
    let p: Promise<Outcome>;
    try {
      if (checkLock) {
        const lock = await liveRenderLock(this.o.projectDir);
        if (lock) return { ok: false, busy: `Another render is already rendering (process ${lock.pid}). Wait for it to finish.` };
      }
      await mkdir(path.join(this.o.projectDir, 'out'), { recursive: true });
      p = this.exec('still', SCRIPTS.still, [`--frame=${frame}`, ...extra, `--out=${rel}`]);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    } finally {
      this.starting = false;
    }
    this.o.send(this.state());
    const r = await p;
    this.o.send(this.state());
    if (r.code === 0 && r.done && r.failed === undefined) return { ok: true, file: rel };
    return { ok: false, error: `${r.failed ?? `The still failed (exit ${r.code}).`}${r.stderr ? `\n${r.stderr}` : ''}` };
  }

  /** Kills only the process group this manager spawned (plus any descendants that left it, such as Chrome). */
  cancel(): void {
    const j = this.job;
    if (!j || j.cancelled || j.child.pid === undefined) return;
    j.cancelled = true;
    const pid = j.child.pid;
    const kids = descendants(pid);
    sigAll(pid, kids, 'SIGTERM');
    setTimeout(() => { if (this.job === j) sigAll(pid, [...kids, ...descendants(pid)], 'SIGKILL'); }, 5000).unref();
  }

  /**
   * Shutdown: SIGTERM the job's process group so Remotion can close Chrome itself, wait up to ~8 s for it to
   * end, then SIGKILL the group and every descendant (Chrome runs in its own process group).
   */
  async dispose(): Promise<void> {
    const j = this.job;
    if (!j || j.child.pid === undefined) return;
    j.cancelled = true;
    const pid = j.child.pid;
    const kids = new Set(descendants(pid));
    const closed = new Promise<void>((r) => j.child.once('close', () => r()));
    sigAll(pid, [...kids], 'SIGTERM');
    await Promise.race([closed, new Promise<void>((r) => setTimeout(r, 8000).unref())]);
    // The leader is gone: give its Chrome a moment to exit on its own, then kill what is left.
    for (let i = 0; i < 15 && [...kids].some(alive); i++) await new Promise((r) => setTimeout(r, 100));
    sigAll(pid, [...new Set([...kids, ...descendants(pid)])].filter(alive), 'SIGKILL');
  }

  /** Last-resort synchronous kill for process 'exit'. */
  killNow(): void {
    const pid = this.job?.child.pid;
    if (pid !== undefined) sigAll(pid, descendants(pid), 'SIGKILL');
  }
}
