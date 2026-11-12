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
import { toContentBlocks, type AttachmentStore } from './attachments';
import { isModelId } from '../shared/models';
import { enabledSkillsText } from './skills';
import { loadServers, toSdkConfig, trustedNames } from './mcp';
import { approvalDetail, type ApprovalDetail } from './approvalDetail';

const run = promisify(execFile);

export type ClientMsg =
  | { type: 'ask'; text: string; tags: Tag[]; attachments?: string[]; model?: string }
  | { type: 'approve'; id: string; allow: boolean }
  | { type: 'cancel' }
  | { type: 'undo'; commit: string }
  | { type: 'undo-last' };

export type ServerMsg =
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string; summary: string }
  | ({ type: 'approval' } & PendingApproval)
  | { type: 'resolved'; id: string; allow: boolean }
  | { type: 'state'; working: boolean; pendingApprovals: PendingApproval[]; turnStartedAt?: number }
  | { type: 'done'; commit: string | null; ok: boolean; seconds: number; files: number }
  | { type: 'error'; message: string }
  | { type: 'notice'; message: string; reverted?: string[]; undone?: string }
  | { type: 'busy'; message: string; working: boolean }
  | { type: 'project-changed'; name: string | null };

export type PendingApproval = { id: string; tool: string; summary: string; detail: ApprovalDetail };

export type SessionOptions = {
  repoDir: string;
  projectDir: string;
  runAgent: RunAgent;
  /** Shared per Studio process; ids are consumed by the next ask. */
  attachments: AttachmentStore;
  send: (m: ServerMsg) => void;
  /** Returns a reason when something else (e.g. a render) holds the project; asks are rejected then. */
  externalBusy?: () => string | null;
  /** Unanswered approvals are denied after this long (default 10 minutes). */
  approvalTimeoutMs?: number;
};

const KNOWN = new Set(['ask', 'approve', 'cancel', 'undo', 'undo-last']);
const SHA = /^[0-9a-f]{7,40}$/;
const APPROVAL_TIMEOUT_MS = 10 * 60 * 1000;

/** One-line label for the card header (the full content is in `detail`). */
function describe(input: Record<string, unknown>): string {
  const v = input.command ?? input.file_path ?? input.path ?? input.url;
  return typeof v === 'string' ? v : JSON.stringify(input);
}

export class Session {
  private working = false;
  private pending = new Map<string, { info: PendingApproval; resolve: (allow: boolean) => void }>();
  private turn: AbortController | null = null;
  private turnStartedAt: number | undefined;
  private git: GitUndo;

  constructor(private o: SessionOptions) {
    this.git = new GitUndo(o.repoDir, o.projectDir);
  }

  get busy(): boolean {
    return this.working;
  }

  /** Snapshot for clients that connect (or reconnect) mid-turn. */
  state(): ServerMsg {
    return {
      type: 'state',
      working: this.working,
      pendingApprovals: [...this.pending.values()].map((p) => p.info),
      turnStartedAt: this.turnStartedAt,
    };
  }

  private settle(id: string, allow: boolean): void {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    p.resolve(allow);
    this.o.send({ type: 'resolved', id, allow });
  }

  /** `reply` answers only the requesting client (used for `busy`); everything else is broadcast. */
  async handle(msg: ClientMsg, reply: (m: ServerMsg) => void = this.o.send): Promise<void> {
    if (!msg || typeof msg !== 'object' || !KNOWN.has((msg as { type?: string }).type ?? '')) return;
    if (msg.type === 'approve') {
      this.settle(msg.id, msg.allow === true);
      return;
    }
    if (msg.type === 'cancel') {
      this.turn?.abort();
      for (const id of [...this.pending.keys()]) this.settle(id, false);
      return;
    }
    const reason = this.working ? 'Claude is still working on the previous request.' : this.o.externalBusy?.() ?? null;
    if (reason) return reply({ type: 'busy', message: reason, working: this.working });
    this.working = true;
    this.turnStartedAt = Date.now();
    try {
      if (msg.type === 'ask') await this.ask(msg.text, msg.tags ?? [], msg.attachments ?? [], msg.model);
      else if (msg.type === 'undo') await this.undo(msg.commit);
      else if (msg.type === 'undo-last') await this.undoLast();
    } catch (e) {
      this.o.send({ type: 'error', message: e instanceof Error ? e.message : String(e) });
    } finally {
      this.working = false;
      this.turnStartedAt = undefined;
      this.turn = null;
    }
  }

  private async readManifest(): Promise<StudioManifest> {
    return JSON.parse(await readFile(path.join(this.o.projectDir, 'studio.json'), 'utf8'));
  }

  private async filesIn(commit: string): Promise<number> {
    const { stdout } = await run('git', ['show', '--name-only', '--format=', commit], { cwd: this.o.repoDir });
    return stdout.split('\n').filter(Boolean).length;
  }

  private async ask(text: string, tags: Tag[], attachmentIds: string[], model?: string): Promise<void> {
    if (model !== undefined && !isModelId(model)) {
      this.o.send({ type: 'error', message: `Unknown model: ${String(model).slice(0, 80)}` });
      return;
    }
    let atts: ReturnType<AttachmentStore['take']> = [];
    try {
      atts = this.o.attachments.take(attachmentIds);
    } catch (e) {
      this.o.send({ type: 'error', message: e instanceof Error ? e.message : String(e) });
      return;
    }
    const started = Date.now();
    await this.git.checkpointUserEdits();
    const before = await this.readManifest();
    const sources: Record<string, { file: string; line: number } | null> = {};
    for (const t of tags) if (t.kind === 'part') sources[t.partId] = await resolvePartSource(this.o.projectDir, t.partId);
    const skills = await enabledSkillsText(this.o.projectDir).catch(() => '');
    const built = buildPrompt(text, tags, before, sources) + (skills ? `\n\n${skills}` : '');
    const prompt = atts.length ? toContentBlocks(built, atts) : built;

    const abort = new AbortController();
    this.turn = abort;
    const servers = await loadServers(this.o.projectDir).catch(() => []);
    const trusted = trustedNames(servers);
    const decide = (tool: string, input: Record<string, unknown>) => decideTool(tool, input, this.o.projectDir, trusted);
    const canUseTool = async (tool: string, input: Record<string, unknown>): Promise<ToolVerdict> => {
      const d = decide(tool, input);
      if (d === 'allow') return { allow: true };
      if (d === 'deny') return { allow: false, message: `${tool} is not allowed (outside the project folder, or inside .git / .studio).` };
      const id = randomUUID();
      const info: PendingApproval = { id, tool, summary: describe(input), detail: approvalDetail(tool, input, this.o.projectDir) };
      let timer: ReturnType<typeof setTimeout> | undefined;
      const answer = new Promise<boolean>((resolve) => {
        this.pending.set(id, { info, resolve });
        timer = setTimeout(() => this.settle(id, false), this.o.approvalTimeoutMs ?? APPROVAL_TIMEOUT_MS);
      });
      this.o.send({ type: 'approval', ...info });
      const allow = await answer;
      clearTimeout(timer);
      return allow ? { allow: true } : { allow: false, message: 'The user denied this action (or it timed out).' };
    };

    let ok = true;
    try {
      const r = await this.o.runAgent({ prompt, cwd: this.o.projectDir, canUseTool, decide, mcpServers: toSdkConfig(servers), signal: abort.signal, ...(model ? { model } : {}) }, (e) => this.o.send(e));
      ok = r.ok;
      if (!r.ok) this.o.send({ type: 'error', message: abort.signal.aborted ? 'Stopped by you.' : r.error ?? 'The agent failed.' });
    } catch (e) {
      ok = false;
      this.o.send({ type: 'error', message: e instanceof Error ? e.message : String(e) });
    }
    for (const id of [...this.pending.keys()]) this.settle(id, false);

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

  private async undoLast(): Promise<void> {
    const sha = await this.git.lastUndoableTurn();
    if (!sha) return this.o.send({ type: 'notice', message: 'There is no Claude change to undo.' });
    await this.undo(sha);
  }

  private async undo(commit: string): Promise<void> {
    if (typeof commit !== 'string' || !SHA.test(commit)) throw new Error('Invalid commit id.');
    const r = await this.git.revertTo(commit);
    if (r.ok) this.o.send({ type: 'notice', message: 'Went back to before that change.', reverted: r.reverted, undone: commit });
    else if ('alreadyUndone' in r) this.o.send({ type: 'error', message: 'That change was already undone.' });
    else if ('notUndoable' in r) this.o.send({ type: 'error', message: 'That change cannot be undone here.' });
    else this.o.send({ type: 'error', message: `Could not undo: your edits conflict in ${r.conflict.join(', ')}. Nothing was changed.` });
  }
}
