import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import type { StudioManifest } from '@studio/contract';
import type { ContextUsage } from '../shared/contextUsage';
import type { Tag } from '../shared/tags';
import type { RunAgent, ToolVerdict } from './agent';
import { GitUndo } from './git';
import { autoApproves, decideTool, toApproveMode, type ApproveMode } from './permissions';
import { diffParts, resolvePartSource } from './parts';
import { buildPrompt, buildSystemAppend } from './prompt';
import { ChatStore, type ChatEvent, type ChatInfo } from './chats';
import { readProjectInstructions } from './projectInstructions';
import { toContentBlocks, type AttachmentStore } from './attachments';
import { isModelId } from '../shared/models';
import { enabledSkillsText } from './skills';
import { loadServers, toSdkConfig, trustedNames } from './mcp';
import { bearerTokens } from './mcpOAuth';
import { contextLabel } from './agentContext';
import { studioToolServer, STUDIO_SERVER, VIEW_FRAME_TOOL, GET_CONTEXT_TOOL, type ViewFrame } from './agentTools';
import { approvalDetail, type ApprovalDetail } from './approvalDetail';

const run = promisify(execFile);

export type ClientMsg =
  | { type: 'ask'; text: string; tags: Tag[]; attachments?: string[]; model?: string; approveMode?: ApproveMode }
  | { type: 'approve'; id: string; allow: boolean }
  | { type: 'cancel' }
  | { type: 'undo'; commit: string }
  | { type: 'undo-last' }
  | { type: 'new-chat' }
  | { type: 'open-chat'; id: string }
  | { type: 'delete-chat'; id: string };

export type ServerMsg =
  | { type: 'user'; text: string; tags: Tag[]; attachments?: { name: string; kind: string }[] }
  | { type: 'chats'; chats: ChatInfo[]; current: string | null }
  | { type: 'history'; chatId: string | null; events: ChatEvent[] }
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string; summary: string }
  | { type: 'context'; usage: ContextUsage }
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
  /** Renders one still for the agent's `view_frame` tool; the tool is only offered when this is set. */
  viewFrame?: ViewFrame;
  /** Unanswered approvals are denied after this long (default 10 minutes). */
  approvalTimeoutMs?: number;
};

const KNOWN = new Set(['ask', 'approve', 'cancel', 'undo', 'undo-last', 'new-chat', 'open-chat', 'delete-chat']);
/** Events kept in the chat history (not state / busy / chat bookkeeping). */
const RECORDED = new Set(['user', 'text', 'tool', 'approval', 'resolved', 'done', 'error', 'notice', 'context']);
const SHA = /^[0-9a-f]{7,40}$/;
const APPROVAL_TIMEOUT_MS = 10 * 60 * 1000;

/** One-line label for the card header (the full content is in `detail`). */
function describe(input: Record<string, unknown>, tool = ''): string {
  if (tool === VIEW_FRAME_TOOL) return `Render frame ${input.frame} (${input.quality ?? 'draft'}, ${input.width ?? 768}px)`;
  if (tool === GET_CONTEXT_TOOL) return `Read project context: ${contextLabel(input)}`;
  const v = input.command ?? input.file_path ?? input.path ?? input.url;
  return typeof v === 'string' ? v : JSON.stringify(input);
}

export class Session {
  private working = false;
  private pending = new Map<string, { info: PendingApproval; resolve: (allow: boolean) => void }>();
  private turn: AbortController | null = null;
  private turnStartedAt: number | undefined;
  private git: GitUndo;
  private store: ChatStore;
  private curId: string | null = null;

  constructor(private o: SessionOptions) {
    this.git = new GitUndo(o.repoDir, o.projectDir);
    this.store = new ChatStore(o.projectDir);
  }

  /** Sends to all tabs and records history events in the current chat. */
  private emit(m: ServerMsg): void {
    this.o.send(m);
    if (!RECORDED.has(m.type)) return;
    this.curId ??= this.store.currentId();
    if (this.curId) this.store.append(this.curId, m as ChatEvent);
  }

  private chatsMsg(): ServerMsg {
    this.curId = this.store.currentId();
    return { type: 'chats', chats: this.store.list(), current: this.curId };
  }

  /** Current chat's events; approvals nobody can answer any more (e.g. after a restart) are shown as denied. */
  private historyMsg(): ServerMsg {
    const chat = this.curId ? this.store.load(this.curId) : null;
    const events = [...(chat?.events ?? [])];
    const answered = new Set(events.filter((e) => e.type === 'resolved').map((e) => e.id));
    for (const e of chat?.events ?? []) {
      if (e.type === 'approval' && !answered.has(e.id) && !this.pending.has(e.id as string)) events.push({ type: 'resolved', id: e.id, allow: false });
    }
    return { type: 'history', chatId: chat?.id ?? null, events };
  }

  /** What a client that (re)connects needs besides `state`: the chat list and the current chat's history. */
  hello(): ServerMsg[] {
    return [this.chatsMsg(), this.historyMsg()];
  }

  private chatOp(msg: ClientMsg): void {
    if (msg.type === 'new-chat') this.store.create();
    else if (msg.type === 'open-chat') { if (typeof msg.id !== 'string' || !this.store.setCurrent(msg.id)) return; }
    else if (msg.type === 'delete-chat') this.store.delete(String((msg as { id?: unknown }).id));
    for (const m of this.hello()) this.o.send(m);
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
    this.emit({ type: 'resolved', id, allow });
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
    if (msg.type === 'new-chat' || msg.type === 'open-chat' || msg.type === 'delete-chat') {
      if (this.working) return reply({ type: 'busy', message: 'Claude is still working on the previous request.', working: true });
      return this.chatOp(msg);
    }
    const reason = this.working ? 'Claude is still working on the previous request.' : this.o.externalBusy?.() ?? null;
    if (reason) return reply({ type: 'busy', message: reason, working: this.working });
    this.working = true;
    this.turnStartedAt = Date.now();
    try {
      if (msg.type === 'ask') await this.ask(msg.text, msg.tags ?? [], msg.attachments ?? [], msg.model, toApproveMode(msg.approveMode));
      else if (msg.type === 'undo') await this.undo(msg.commit);
      else if (msg.type === 'undo-last') await this.undoLast();
    } catch (e) {
      this.emit({ type: 'error', message: e instanceof Error ? e.message : String(e) });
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

  private async ask(text: string, tags: Tag[], attachmentIds: string[], model?: string, mode: ApproveMode = 'ask'): Promise<void> {
    if (model !== undefined && !isModelId(model)) {
      this.emit({ type: 'error', message: `Unknown model: ${String(model).slice(0, 80)}` });
      return;
    }
    let atts: ReturnType<AttachmentStore['take']> = [];
    try {
      atts = this.o.attachments.take(attachmentIds);
    } catch (e) {
      this.emit({ type: 'error', message: e instanceof Error ? e.message : String(e) });
      return;
    }
    const chat = this.store.ensureCurrent();
    this.curId = chat.id;
    this.emit({ type: 'user', text, tags, ...(atts.length ? { attachments: atts.map((a) => ({ name: a.name, kind: a.kind })) } : {}) });
    const started = Date.now();
    await this.git.checkpointUserEdits();
    const before = await this.readManifest();
    const sources: Record<string, { file: string; line: number } | null> = {};
    for (const t of tags) if (t.kind === 'part') sources[t.partId] = await resolvePartSource(this.o.projectDir, t.partId);
    const skills = await enabledSkillsText(this.o.projectDir, this.o.repoDir).catch(() => '');
    const systemAppend = buildSystemAppend(skills, await readProjectInstructions(this.o.projectDir), !!this.o.viewFrame);
    const built = buildPrompt(text, tags, before, sources);
    const prompt = atts.length ? toContentBlocks(built, atts) : built;

    const abort = new AbortController();
    this.turn = abort;
    const sdkServers = { [STUDIO_SERVER]: studioToolServer({ ...(this.o.viewFrame ? { viewFrame: this.o.viewFrame } : {}), projectDir: this.o.projectDir, repoDir: this.o.repoDir }) };
    // Our in-process `studio` server must not be shadowed by (or inherit trust from) a user server of that name.
    const servers = (await loadServers(this.o.repoDir).catch(() => [])).filter((s) => s.name !== STUDIO_SERVER);
    const trusted = trustedNames(servers);
    const decide = (tool: string, input: Record<string, unknown>) => decideTool(tool, input, this.o.projectDir, trusted);
    const canUseTool = async (tool: string, input: Record<string, unknown>): Promise<ToolVerdict> => {
      const d = decide(tool, input);
      if (d === 'allow') return { allow: true };
      if (d === 'deny') return { allow: false, message: `${tool} is not allowed (outside the project folder, or inside .git / .studio).` };
      if (autoApproves(mode, tool)) {
        this.emit({ type: 'tool', name: tool, summary: `auto-approved: ${describe(input, tool)}` });
        return { allow: true };
      }
      const id = randomUUID();
      const info: PendingApproval = { id, tool, summary: describe(input, tool), detail: approvalDetail(tool, input, this.o.projectDir) };
      let timer: ReturnType<typeof setTimeout> | undefined;
      const answer = new Promise<boolean>((resolve) => {
        this.pending.set(id, { info, resolve });
        timer = setTimeout(() => this.settle(id, false), this.o.approvalTimeoutMs ?? APPROVAL_TIMEOUT_MS);
      });
      this.emit({ type: 'approval', ...info });
      const allow = await answer;
      clearTimeout(timer);
      return allow ? { allow: true } : { allow: false, message: 'The user denied this action (or it timed out).' };
    };

    let ok = true;
    try {
      const runOnce = async (resume?: string) => {
        let produced = false;
        const r = await this.o.runAgent({ prompt, cwd: this.o.projectDir, canUseTool, decide, mcpServers: toSdkConfig(servers, await bearerTokens(this.o.repoDir, servers)), signal: abort.signal, systemAppend, sdkServers, ...(resume ? { resume } : {}), ...(model ? { model } : {}) }, (e) => { produced = true; this.emit(e); });
        return { r, produced };
      };
      let { r, produced } = await runOnce(chat.sdkSessionId);
      if (!r.ok && chat.sdkSessionId && !produced && !abort.signal.aborted) {
        this.store.setSession(chat.id, undefined); // e.g. the SDK session no longer exists: start fresh once
        ({ r } = await runOnce());
      }
      if (r.sessionId && r.sessionId !== chat.sdkSessionId) this.store.setSession(chat.id, r.sessionId);
      ok = r.ok;
      if (!r.ok) this.emit({ type: 'error', message: abort.signal.aborted ? 'Stopped by you.' : r.error ?? 'The agent failed.' });
    } catch (e) {
      ok = false;
      this.emit({ type: 'error', message: e instanceof Error ? e.message : String(e) });
    }
    for (const id of [...this.pending.keys()]) this.settle(id, false);

    // Partial edits from a failed turn are still committed so they can be undone.
    const commit = await this.git.commitAgentTurn(text);
    try {
      const { removed } = diffParts(before.parts, (await this.readManifest()).parts);
      if (removed.length) this.emit({ type: 'notice', message: `Part ids removed by this change: ${removed.join(', ')}` });
    } catch (e) {
      this.emit({ type: 'error', message: `studio.json is unreadable after the change: ${e instanceof Error ? e.message : e}` });
    }
    this.emit({
      type: 'done',
      commit,
      ok,
      seconds: Math.round((Date.now() - started) / 1000),
      files: commit ? await this.filesIn(commit) : 0,
    });
  }

  private async undoLast(): Promise<void> {
    const sha = await this.git.lastUndoableTurn();
    if (!sha) return this.emit({ type: 'notice', message: 'There is no Claude change to undo.' });
    await this.undo(sha);
  }

  private async undo(commit: string): Promise<void> {
    if (typeof commit !== 'string' || !SHA.test(commit)) throw new Error('Invalid commit id.');
    const r = await this.git.revertTo(commit);
    if (r.ok) this.emit({ type: 'notice', message: 'Went back to before that change.', reverted: r.reverted, undone: commit });
    else if ('alreadyUndone' in r) this.emit({ type: 'error', message: 'That change was already undone.' });
    else if ('notUndoable' in r) this.emit({ type: 'error', message: 'That change cannot be undone here.' });
    else this.emit({ type: 'error', message: `Could not undo: your edits conflict in ${r.conflict.join(', ')}. Nothing was changed.` });
  }
}
