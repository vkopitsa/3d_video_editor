import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import type { StudioManifest } from '@studio/contract';
import type { Tag } from '../shared/tags';
import type { RunAgent, ToolVerdict } from './agent';
import { GitUndo } from './git';
import { decideTool } from './permissions';
import { diffParts, resolvePartSource } from './parts';
import { buildPrompt } from './prompt';

const run = promisify(execFile);

export type ClientMsg =
  | { type: 'ask'; text: string; tags: Tag[] }
  | { type: 'approve'; id: string; allow: boolean }
  | { type: 'undo'; commit: string };

export type ServerMsg =
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string; summary: string }
  | { type: 'approval'; id: string; tool: string; summary: string }
  | { type: 'done'; commit: string | null; ok: boolean; seconds: number; files: number }
  | { type: 'error'; message: string }
  | { type: 'notice'; message: string; reverted?: string[] }
  | { type: 'busy'; message: string };

export type SessionOptions = {
  repoDir: string;
  projectDir: string;
  runAgent: RunAgent;
  send: (m: ServerMsg) => void;
  /** Returns a reason when something else (e.g. a render) holds the project; asks are rejected then. */
  externalBusy?: () => string | null;
};

export class Session {
  private working = false;
  private pending = new Map<string, (allow: boolean) => void>();
  private git: GitUndo;

  constructor(private o: SessionOptions) {
    this.git = new GitUndo(o.repoDir, o.projectDir);
  }

  get busy(): boolean {
    return this.working;
  }

  async handle(msg: ClientMsg): Promise<void> {
    if (msg.type === 'approve') {
      this.pending.get(msg.id)?.(msg.allow);
      return;
    }
    const reason = this.working ? 'Claude is still working on the previous request.' : this.o.externalBusy?.() ?? null;
    if (reason) return this.o.send({ type: 'busy', message: reason });
    this.working = true;
    try {
      if (msg.type === 'ask') await this.ask(msg.text, msg.tags ?? []);
      else if (msg.type === 'undo') await this.undo(msg.commit);
    } catch (e) {
      this.o.send({ type: 'error', message: e instanceof Error ? e.message : String(e) });
    } finally {
      this.working = false;
    }
  }

  private async readManifest(): Promise<StudioManifest> {
    return JSON.parse(await readFile(path.join(this.o.projectDir, 'studio.json'), 'utf8'));
  }

  private async filesIn(commit: string): Promise<number> {
    const { stdout } = await run('git', ['show', '--name-only', '--format=', commit], { cwd: this.o.repoDir });
    return stdout.split('\n').filter(Boolean).length;
  }

  private async ask(text: string, tags: Tag[]): Promise<void> {
    const started = Date.now();
    await this.git.checkpointUserEdits();
    const before = await this.readManifest();
    const sources: Record<string, { file: string; line: number } | null> = {};
    for (const t of tags) if (t.kind === 'part') sources[t.partId] = await resolvePartSource(this.o.projectDir, t.partId);
    const prompt = buildPrompt(text, tags, before, sources);

    const canUseTool = async (tool: string, input: Record<string, unknown>): Promise<ToolVerdict> => {
      const d = decideTool(tool, input, this.o.projectDir);
      if (d === 'allow') return { allow: true };
      if (d === 'deny') return { allow: false, message: `${tool} is not allowed outside the project folder.` };
      const id = randomUUID();
      const summary = String(input.command ?? input.file_path ?? input.path ?? '');
      this.o.send({ type: 'approval', id, tool, summary });
      const allow = await new Promise<boolean>((resolve) => this.pending.set(id, resolve));
      this.pending.delete(id);
      return allow ? { allow: true } : { allow: false, message: 'The user denied this action.' };
    };

    let ok = true;
    try {
      const r = await this.o.runAgent({ prompt, cwd: this.o.projectDir, canUseTool }, (e) => this.o.send(e));
      ok = r.ok;
      if (!r.ok) this.o.send({ type: 'error', message: r.error ?? 'The agent failed.' });
    } catch (e) {
      ok = false;
      this.o.send({ type: 'error', message: e instanceof Error ? e.message : String(e) });
    }
    for (const resolve of this.pending.values()) resolve(false);
    this.pending.clear();

    // Partial edits from a failed turn are still committed so they can be undone.
    const commit = await this.git.commitAgentTurn(text);
    try {
      const { removed } = diffParts(before.parts, (await this.readManifest()).parts);
      if (removed.length) this.o.send({ type: 'notice', message: `Part ids removed by this change: ${removed.join(', ')}` });
    } catch (e) {
      this.o.send({ type: 'error', message: `studio.json is unreadable after the change: ${e instanceof Error ? e.message : e}` });
    }
    this.o.send({
      type: 'done',
      commit,
      ok,
      seconds: Math.round((Date.now() - started) / 1000),
      files: commit ? await this.filesIn(commit) : 0,
    });
  }

  private async undo(commit: string): Promise<void> {
    const r = await this.git.revertTo(commit);
    if (r.ok) this.o.send({ type: 'notice', message: 'Went back to before that change.', reverted: r.reverted });
    else this.o.send({ type: 'error', message: `Could not undo: your edits conflict in ${r.conflict.join(', ')}. Nothing was changed.` });
  }
}
