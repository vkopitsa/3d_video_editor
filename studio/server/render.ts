import { spawn, type ChildProcess } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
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
};

export type StartResult = { ok: true } | { ok: false; busy: string };
export type StillResult = { ok: true; file: string } | { ok: false; busy?: string; error?: string };

const SCRIPT_NAME = /^[A-Za-z0-9:_.-]+$/;
const FRAMES = /^\d+-\d+$/;
const TAIL_BYTES = 4000;

export const stillRelPath = (frame: number) => `out/studio-still-${frame}.png`;

/** Resolves a user-supplied still path to a file inside <projectDir>/out, or null. */
export function resolveStillFile(projectDir: string, p: unknown): string | null {
  if (typeof p !== 'string' || p.includes('\0')) return null;
  const outDir = path.resolve(projectDir, 'out');
  const file = path.resolve(projectDir, p);
  if (path.dirname(file) !== outDir || !/^studio-still-\d+\.png$/.test(path.basename(file))) return null;
  return file;
}

type Job = { kind: 'render' | 'still'; child: ChildProcess; cancelled: boolean; stderr: string; startedAt: number };
type Outcome = { done?: string; failed?: string; code: number | null; stderr: string; cancelled: boolean };

export class RenderManager {
  private job: Job | null = null;
  private progress = { done: 0, total: 0 };

  constructor(private o: RenderOptions) {}

  /** Why a new agent turn must wait, or null. */
  busyReason(): string | null {
    if (!this.job) return null;
    return this.job.kind === 'render' ? 'A render is running. Wait for it to finish or cancel it.' : 'A final still is rendering. Try again in a moment.';
  }

  state(): RenderMsg {
    return { type: 'render-state', running: this.job?.kind ?? null, ...this.progress, startedAt: this.job?.startedAt };
  }

  private async scriptName(kind: 'render' | 'still'): Promise<string> {
    const m = JSON.parse(await readFile(path.join(this.o.projectDir, 'studio.json'), 'utf8'));
    const name = m.scripts?.[kind];
    if (typeof name !== 'string' || !SCRIPT_NAME.test(name)) throw new Error(`studio.json has no valid "${kind}" script.`);
    return name;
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

  async startRender(opts: { frames?: string; quality?: 'final' | 'draft' } = {}): Promise<StartResult> {
    const busy = this.job ? this.busyReason() : this.o.externalBusy?.() ?? null;
    if (busy) return { ok: false, busy };
    const args = [`--quality=${opts.quality === 'draft' ? 'draft' : 'final'}`];
    if (opts.frames !== undefined) {
      if (!FRAMES.test(opts.frames)) throw new Error('Frames must look like 0-299.');
      args.push(`--frames=${opts.frames}`);
    }
    const script = await this.scriptName('render');
    this.progress = { done: 0, total: 0 };
    const p = this.exec('render', script, args, (done, total) => {
      this.progress = { done, total };
      this.o.send({ type: 'render-progress', done, total });
    });
    this.o.send(this.state());
    void p.then((r) => {
      if (r.cancelled) this.o.send({ type: 'render-cancelled' });
      else if (r.code === 0 && r.done && r.failed === undefined) this.o.send({ type: 'render-done', path: r.done });
      else this.o.send({ type: 'render-failed', reason: r.failed ?? (r.code === 0 ? 'The render ended without reporting an output file.' : `The render stopped unexpectedly (exit ${r.code}).`), stderrTail: r.stderr });
      this.o.send(this.state());
    });
    return { ok: true };
  }

  async runStill(frame: number): Promise<StillResult> {
    const busy = this.job ? this.busyReason() : this.o.externalBusy?.() ?? null;
    if (busy) return { ok: false, busy };
    if (!Number.isInteger(frame) || frame < 0) return { ok: false, error: 'Invalid frame.' };
    let script: string;
    try { script = await this.scriptName('still'); } catch (e) { return { ok: false, error: (e as Error).message }; }
    await mkdir(path.join(this.o.projectDir, 'out'), { recursive: true });
    const rel = stillRelPath(frame);
    const p = this.exec('still', script, [`--frame=${frame}`, '--quality=final', `--out=${rel}`]);
    this.o.send(this.state());
    const r = await p;
    this.o.send(this.state());
    if (r.code === 0 && r.done && r.failed === undefined) return { ok: true, file: rel };
    return { ok: false, error: `${r.failed ?? `The still failed (exit ${r.code}).`}${r.stderr ? `\n${r.stderr}` : ''}` };
  }

  /** Kills only the process group this manager spawned. */
  cancel(): void {
    const j = this.job;
    if (!j || j.cancelled || j.child.pid === undefined) return;
    j.cancelled = true;
    const pid = j.child.pid;
    const kill = (sig: NodeJS.Signals) => { try { process.kill(-pid, sig); } catch { /* already gone */ } };
    kill('SIGTERM');
    setTimeout(() => { if (this.job === j) kill('SIGKILL'); }, 5000).unref();
  }
}
