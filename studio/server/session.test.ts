import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RunAgent } from './agent';
import { AttachmentStore } from './attachments';
import { Session, type ServerMsg } from './session';

let repo: string;
let proj: string;
const git = (...a: string[]) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim();
const manifest = (ids: string[]) => ({
  id: 'p', title: 'P', compositionId: 'C', fps: 30, width: 10, height: 10, durationInFrames: 30,
  scenes: [{ id: 's', label: 'S', start: 0, end: 1 }],
  parts: ids.map((id) => ({ id, label: id, group: 'g' })),
  scripts: { render: 'r', still: 's', typecheck: 't' },
});

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'sess-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 't');
  git('config', 'user.email', 't@t');
  proj = path.join(repo, 'proj');
  mkdirSync(path.join(proj, 'src'), { recursive: true });
  writeFileSync(path.join(proj, 'studio.json'), JSON.stringify(manifest(['a', 'b'])));
  writeFileSync(path.join(proj, 'src/x.ts'), 'v1\n');
  git('add', '.');
  git('commit', '-qm', 'init');
});

const setup = (agent: RunAgent) => {
  const out: ServerMsg[] = [];
  const attachments = new AttachmentStore();
  const s = new Session({ repoDir: repo, projectDir: proj, runAgent: agent, send: (m) => out.push(m), attachments });
  return { s, out, attachments };
};

describe('Session', () => {
  it('rejects an unknown model without running a turn, and passes a valid one through', async () => {
    let called = 0;
    let model: string | undefined;
    const { s, out } = setup(async (o) => { called++; model = o.model; return { ok: true }; });
    await s.handle({ type: 'ask', text: 'x', tags: [], model: 'gpt-9' });
    expect(called).toBe(0);
    expect(out.some((m) => m.type === 'error')).toBe(true);
    await s.handle({ type: 'ask', text: 'x', tags: [], model: 'claude-opus-5-5' });
    expect(model).toBe('claude-opus-5-5');
  });

  it('lists enabled skills (name + description, no body) and CLAUDE.md in the system append, not disabled ones', async () => {
    const { addSkill, setEnabled } = await import('./skills');
    await addSkill(proj, 'on', '---\nname: on\ndescription: Use on\n---\nUSE-ME');
    await addSkill(proj, 'off', 'HIDE-ME');
    await setEnabled(proj, 'off', false);
    writeFileSync(path.join(proj, 'CLAUDE.md'), 'PROJECT-RULE');
    let prompt = '';
    let user = '';
    const { s } = setup(async (o) => { prompt = o.systemAppend ?? ''; user = o.prompt as string; return { ok: true }; });
    await s.handle({ type: 'ask', text: 'x', tags: [] });
    expect(user).toBe('x');
    expect(prompt).toContain('PROJECT-RULE');
    expect(prompt).toContain('mcp__studio__load_skill');
    expect(prompt).toContain('- on: Use on');
    expect(prompt).not.toContain('USE-ME');
    expect(prompt).not.toContain('- off');
  });

  it('passes attachments to the agent as a content-block prompt', async () => {
    let prompt: unknown;
    const { s, attachments } = setup(async (o) => { prompt = o.prompt; return { ok: true }; });
    const r = attachments.put('n.txt', Buffer.from('body'));
    if (!r.ok) throw new Error('put');
    await s.handle({ type: 'ask', text: 'look', tags: [], attachments: [r.id] });
    expect(Array.isArray(prompt)).toBe(true);
    expect((prompt as Array<{ type: string }>).map((b) => b.type)).toEqual(['text', 'text']);
  });

  it('reports an unknown attachment id and never runs the agent', async () => {
    let called = false;
    const { s, out } = setup(async () => { called = true; return { ok: true }; });
    await s.handle({ type: 'ask', text: 'look', tags: [], attachments: ['nope'] });
    expect(called).toBe(false);
    expect(out.some((m) => m.type === 'error')).toBe(true);
  });

  it('checkpoints user edits, runs the agent, commits, and reports the sha', async () => {
    let sawCheckpoint = false;
    const agent: RunAgent = async ({ cwd }, onEvent) => {
      sawCheckpoint = git('log', '-1', '--format=%s') === 'checkpoint: user edits';
      writeFileSync(path.join(cwd, 'src/x.ts'), 'v2\n');
      onEvent({ type: 'text', text: 'hi' });
      return { ok: true };
    };
    const { s, out } = setup(agent);
    writeFileSync(path.join(proj, 'src/x.ts'), 'user\n');
    await s.handle({ type: 'ask', text: 'make it v2', tags: [] });
    expect(sawCheckpoint).toBe(true);
    const done = out.find((m) => m.type === 'done') as Extract<ServerMsg, { type: 'done' }>;
    expect(done.commit).toBe(git('rev-parse', 'HEAD'));
    expect(git('log', '-1', '--format=%s')).toBe('studio: make it v2');
    expect(done.files).toBe(1);
    expect(out.some((m) => m.type === 'text')).toBe(true);
  });

  it('rejects a second ask while a turn is running', async () => {
    let release!: () => void;
    const agent: RunAgent = () => new Promise((r) => { release = () => r({ ok: true }); });
    const { s, out } = setup(agent);
    const first = s.handle({ type: 'ask', text: 'one', tags: [] });
    // Wait until the agent has actually started (the turn first does async setup, e.g. MCP token lookup).
    for (let i = 0; i < 200 && !release; i++) await new Promise((r) => setTimeout(r, 10));
    await s.handle({ type: 'ask', text: 'two', tags: [] });
    expect(out.filter((m) => m.type === 'busy')).toHaveLength(1);
    release();
    await first;
    expect(out.filter((m) => m.type === 'done')).toHaveLength(1);
  });

  it('rejects asks while an external job (render) is running', async () => {
    const out: ServerMsg[] = [];
    const s = new Session({ repoDir: repo, projectDir: proj, runAgent: async () => ({ ok: true }), send: (m) => out.push(m), attachments: new AttachmentStore(), externalBusy: () => 'A render is running.' });
    await s.handle({ type: 'ask', text: 'x', tags: [] });
    expect(out).toEqual([{ type: 'busy', message: 'A render is running.', working: false }]);
  });

  it('emits a notice when a part id was removed', async () => {
    const agent: RunAgent = async ({ cwd }) => {
      writeFileSync(path.join(cwd, 'studio.json'), JSON.stringify(manifest(['a'])));
      return { ok: true };
    };
    const { s, out } = setup(agent);
    await s.handle({ type: 'ask', text: 'drop b', tags: [] });
    expect(out.find((m) => m.type === 'notice')).toMatchObject({ message: expect.stringContaining('b') });
  });

  it('relays an ask-decision as an approval and honours the answer', async () => {
    const results: boolean[] = [];
    const agent: RunAgent = async ({ canUseTool }) => {
      results.push((await canUseTool('Bash', { command: 'rm -rf x' })).allow);
      return { ok: true };
    };
    const { s, out } = setup(agent);
    const turn = s.handle({ type: 'ask', text: 'go', tags: [] });
    await new Promise((r) => setTimeout(r, 50));
    const ap = out.find((m) => m.type === 'approval') as Extract<ServerMsg, { type: 'approval' }>;
    await s.handle({ type: 'approve', id: ap.id, allow: false });
    await turn;
    expect(results).toEqual([false]);
  });

  it('sends the full content of what will run, not a truncated summary', async () => {
    const command = `npm install ${'y'.repeat(900)}`;
    const agent: RunAgent = async ({ canUseTool }) => {
      void canUseTool('Bash', { command });
      void canUseTool('Edit', { file_path: 'package.json', old_string: 'a', new_string: 'b' });
      await new Promise((r) => setTimeout(r, 200));
      return { ok: true };
    };
    const { s, out } = setup(agent);
    const turn = s.handle({ type: 'ask', text: 'go', tags: [] });
    await new Promise((r) => setTimeout(r, 60));
    const aps = out.filter((m) => m.type === 'approval') as Extract<ServerMsg, { type: 'approval' }>[];
    expect(aps[0].summary).toBe(command);
    expect(aps[0].detail).toEqual({ kind: 'bash', command, sensitive: false });
    expect(aps[1].detail).toMatchObject({ kind: 'edit', file: 'package.json', sensitive: true });
    expect((s.state() as Extract<ServerMsg, { type: 'state' }>).pendingApprovals[0].detail).toEqual(aps[0].detail);
    await s.handle({ type: 'cancel' });
    await turn;
  });

  it('undoes a turn, and reports a conflict as an error', async () => {
    const agent: RunAgent = async ({ cwd }) => { writeFileSync(path.join(cwd, 'src/x.ts'), 'v2\n'); return { ok: true }; };
    const { s, out } = setup(agent);
    await s.handle({ type: 'ask', text: 'v2', tags: [] });
    const sha = (out.find((m) => m.type === 'done') as Extract<ServerMsg, { type: 'done' }>).commit!;
    writeFileSync(path.join(proj, 'src/x.ts'), 'hand edit\n');
    await s.handle({ type: 'undo', commit: sha });
    expect(out.at(-1)).toMatchObject({ type: 'error', message: expect.stringContaining('src/x.ts') });
    expect(readFileSync(path.join(proj, 'src/x.ts'), 'utf8')).toBe('hand edit\n');
    writeFileSync(path.join(proj, 'src/x.ts'), 'v2\n');
    await s.handle({ type: 'undo', commit: sha });
    expect(out.at(-1)).toMatchObject({ type: 'notice' });
    expect(readFileSync(path.join(proj, 'src/x.ts'), 'utf8')).toBe('v1\n');
  });

  it('undo-last undoes the newest turn, then reports nothing left', async () => {
    const agent: RunAgent = async ({ cwd }) => { writeFileSync(path.join(cwd, 'src/x.ts'), 'v2\n'); return { ok: true }; };
    const { s, out } = setup(agent);
    await s.handle({ type: 'ask', text: 'v2', tags: [] });
    await s.handle({ type: 'undo-last' });
    expect(out.at(-1)).toMatchObject({ type: 'notice', message: 'Went back to before that change.' });
    expect(readFileSync(path.join(proj, 'src/x.ts'), 'utf8')).toBe('v1\n');
    await s.handle({ type: 'undo-last' });
    expect(out.at(-1)).toEqual({ type: 'notice', message: 'There is no Claude change to undo.' });
  });

  const until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 10)); };
  const waitsForApproval: RunAgent = async ({ canUseTool, cwd }) => {
    const v = await canUseTool('Bash', { command: 'npm install x' });
    writeFileSync(path.join(cwd, 'src/x.ts'), v.allow ? 'allowed\n' : 'denied\n');
    return { ok: true };
  };

  it('auto-denies an unanswered approval after the timeout and finishes the turn', async () => {
    const out: ServerMsg[] = [];
    const s = new Session({ repoDir: repo, projectDir: proj, runAgent: waitsForApproval, send: (m) => out.push(m), attachments: new AttachmentStore(), approvalTimeoutMs: 30 });
    await s.handle({ type: 'ask', text: 'x', tags: [] });
    expect(out.find((m) => m.type === 'resolved')).toMatchObject({ allow: false });
    expect(out.some((m) => m.type === 'done')).toBe(true);
    expect(readFileSync(path.join(proj, 'src/x.ts'), 'utf8')).toBe('denied\n');
    expect(s.busy).toBe(false);
  });

  it('cancel aborts the running turn, commits partial edits, and frees the session', async () => {
    let started = false;
    const agent: RunAgent = ({ cwd, signal }) => new Promise((resolve) => {
      started = true;
      writeFileSync(path.join(cwd, 'src/x.ts'), 'partial\n');
      signal!.addEventListener('abort', () => resolve({ ok: false, error: 'Cancelled.' }));
    });
    const { s, out } = setup(agent);
    const turn = s.handle({ type: 'ask', text: 'long', tags: [] });
    await until(() => started);
    await s.handle({ type: 'cancel' });
    await turn;
    expect(out.find((m) => m.type === 'error')).toMatchObject({ message: 'Stopped by you.' });
    const done = out.find((m) => m.type === 'done') as Extract<ServerMsg, { type: 'done' }>;
    expect(done.ok).toBe(false);
    expect(done.commit).toBe(git('rev-parse', 'HEAD'));
    expect(s.busy).toBe(false);
  });

  it('cancel also releases a turn that is waiting on an approval', async () => {
    const agent: RunAgent = async (o) => { const r = await waitsForApproval(o, () => {}); return r; };
    const { s, out } = setup(agent);
    const turn = s.handle({ type: 'ask', text: 'x', tags: [] });
    await until(() => out.some((m) => m.type === 'approval'));
    await s.handle({ type: 'cancel' });
    await turn;
    expect(s.busy).toBe(false);
    expect(out.some((m) => m.type === 'done')).toBe(true);
  });

  it('reports state (working + pending approvals) for a client that connects mid-turn', async () => {
    const { s, out } = setup(waitsForApproval);
    expect(s.state()).toMatchObject({ working: false, pendingApprovals: [] });
    const turn = s.handle({ type: 'ask', text: 'x', tags: [] });
    await until(() => out.some((m) => m.type === 'approval'));
    const st = s.state() as Extract<ServerMsg, { type: 'state' }>;
    expect(st.working).toBe(true);
    expect(st.pendingApprovals).toHaveLength(1);
    expect(st.pendingApprovals[0]).toMatchObject({ tool: 'Bash', summary: 'npm install x' });
    expect(st.turnStartedAt).toBeTypeOf('number');
    await s.handle({ type: 'approve', id: st.pendingApprovals[0].id, allow: true });
    await turn;
    expect(readFileSync(path.join(proj, 'src/x.ts'), 'utf8')).toBe('allowed\n');
  });

  it('sends busy only to the requesting client, with the server working flag', async () => {
    let release: (() => void) | undefined;
    const { s, out } = setup(() => new Promise((r) => { release = () => r({ ok: true }); }));
    const first = s.handle({ type: 'ask', text: 'one', tags: [] });
    await until(() => release !== undefined);
    const replies: ServerMsg[] = [];
    await s.handle({ type: 'ask', text: 'two', tags: [] }, (m) => replies.push(m));
    expect(replies).toEqual([{ type: 'busy', message: expect.any(String), working: true }]);
    expect(out.some((m) => m.type === 'busy')).toBe(false);
    release!();
    await first;
  });

  it('ignores malformed messages and invalid commit ids', async () => {
    const { s, out } = setup(async () => ({ ok: true }));
    await s.handle(null as never);
    await s.handle({ type: 'bogus' } as never);
    await s.handle({ type: 'undo', commit: '--help' });
    expect(out).toEqual([{ type: 'error', message: 'Invalid commit id.' }]);
  });

  describe('approve modes', () => {
    const verdicts = async (mode: 'ask' | 'edits' | 'auto' | undefined, calls: [string, Record<string, unknown>][]) => {
      const got: boolean[] = [];
      const agent: RunAgent = async ({ canUseTool }) => {
        for (const [t, i] of calls) got.push((await canUseTool(t, i)).allow);
        return { ok: true };
      };
      const { s, out } = setup(agent);
      const turn = s.handle({ type: 'ask', text: 'go', tags: [], ...(mode ? { approveMode: mode } : {}) });
      await until(() => out.some((m) => m.type === 'approval') || out.some((m) => m.type === 'done'));
      for (const a of out.filter((m) => m.type === 'approval') as Extract<ServerMsg, { type: 'approval' }>[]) await s.handle({ type: 'approve', id: a.id, allow: false });
      await turn;
      return { got, out };
    };
    const pkg: [string, Record<string, unknown>] = ['Edit', { file_path: 'package.json', old_string: 'a', new_string: 'b' }];
    const bash: [string, Record<string, unknown>] = ['Bash', { command: 'npm install x' }];

    it('ask (default and unknown values) prompts for everything', async () => {
      for (const m of [undefined, 'yolo' as 'ask']) {
        const { got, out } = await verdicts(m, [pkg]);
        expect(got).toEqual([false]);
        expect(out.some((x) => x.type === 'approval')).toBe(true);
      }
    });
    it('edits auto-approves file edits only, and says so in the chat', async () => {
      const { got, out } = await verdicts('edits', [pkg, bash]);
      expect(got).toEqual([true, false]);
      expect(out.filter((m) => m.type === 'approval')).toHaveLength(1);
      expect(out).toContainEqual({ type: 'tool', name: 'Edit', summary: 'auto-approved: package.json' });
    });
    it('auto approves every ask, but deny decisions stay denied', async () => {
      const { got, out } = await verdicts('auto', [pkg, bash, ['Edit', { file_path: '.git/config' }], ['Write', { file_path: '/etc/x' }], ['Read', { file_path: '.studio/mcp.json' }]]);
      expect(got).toEqual([true, true, false, false, false]);
      expect(out.some((m) => m.type === 'approval')).toBe(false);
    });
  });

  describe('chats', () => {
    it('records a user event (broadcast) and the turn, and replays it as history', async () => {
      const { s, out } = setup(async (_o, on) => { on({ type: 'text', text: 'he' }); on({ type: 'text', text: 'llo' }); return { ok: true }; });
      await s.handle({ type: 'ask', text: 'hi', tags: [] });
      expect(out.find((m) => m.type === 'user')).toMatchObject({ text: 'hi' });
      const [chats, hist] = s.hello() as [Extract<ServerMsg, { type: 'chats' }>, Extract<ServerMsg, { type: 'history' }>];
      expect(chats.chats).toMatchObject([{ title: 'hi' }]);
      expect(hist.chatId).toBe(chats.current);
      expect(hist.events.map((e) => e.type)).toEqual(['user', 'text', 'done']);
      expect(hist.events[1].text).toBe('hello');
    });
    it('keeps the SDK session per chat, resumes it, and starts fresh in a new chat', async () => {
      const resumes: (string | undefined)[] = [];
      const { s, out } = setup(async (o) => { resumes.push(o.resume); return { ok: true, sessionId: 'sdk-1' }; });
      await s.handle({ type: 'ask', text: 'one', tags: [] });
      await s.handle({ type: 'ask', text: 'two', tags: [] });
      await s.handle({ type: 'new-chat' });
      await s.handle({ type: 'ask', text: 'three', tags: [] });
      expect(resumes).toEqual([undefined, 'sdk-1', undefined]);
      const chats = s.hello()[0] as Extract<ServerMsg, { type: 'chats' }>;
      expect(chats.chats.map((c) => c.title)).toEqual(['three', 'one']);
    });
    it('retries once without resume when a resumed run fails before any output', async () => {
      let n = 0;
      const resumes: (string | undefined)[] = [];
      const { s, out } = setup(async (o) => {
        resumes.push(o.resume);
        if (n++ === 0) return { ok: true, sessionId: 'old' };
        if (o.resume === 'old') return { ok: false, error: 'no such session' };
        return { ok: true, sessionId: 'new' };
      });
      await s.handle({ type: 'ask', text: 'one', tags: [] });
      await s.handle({ type: 'ask', text: 'two', tags: [] });
      expect(resumes).toEqual([undefined, 'old', undefined]);
      expect(out.some((m) => m.type === 'error')).toBe(false);
      await s.handle({ type: 'ask', text: 'three', tags: [] });
      expect(resumes.at(-1)).toBe('new');
    });
    it('opens, switches and deletes chats; refuses while working', async () => {
      let release!: () => void;
      let first = true;
      const { s, out } = setup(() => first ? Promise.resolve({ ok: true }) : new Promise((r) => { release = () => r({ ok: true }); }));
      await s.handle({ type: 'ask', text: 'one', tags: [] });
      const a = (s.hello()[0] as Extract<ServerMsg, { type: 'chats' }>).current!;
      await s.handle({ type: 'new-chat' });
      const b = (out.filter((m) => m.type === 'chats').at(-1) as Extract<ServerMsg, { type: 'chats' }>).current!;
      expect(b).not.toBe(a);
      expect((out.at(-1) as Extract<ServerMsg, { type: 'history' }>).events).toEqual([]);
      await s.handle({ type: 'open-chat', id: a });
      expect((out.at(-1) as Extract<ServerMsg, { type: 'history' }>).events.map((e) => e.type)).toEqual(['user', 'done']);
      first = false;
      const turn = s.handle({ type: 'ask', text: 'two', tags: [] });
      await until(() => release !== undefined);
      const replies: ServerMsg[] = [];
      await s.handle({ type: 'delete-chat', id: a }, (m) => replies.push(m));
      await s.handle({ type: 'new-chat' }, (m) => replies.push(m));
      expect(replies.map((m) => m.type)).toEqual(['busy', 'busy']);
      release();
      await turn;
      await s.handle({ type: 'delete-chat', id: a });
      expect((out.filter((m) => m.type === 'chats').at(-1) as Extract<ServerMsg, { type: 'chats' }>).chats.map((c) => c.id)).toEqual([b]);
    });
    it('never commits chat files', async () => {
      const { s } = setup(async ({ cwd }) => { writeFileSync(path.join(cwd, 'src/x.ts'), 'v2\n'); return { ok: true }; });
      await s.handle({ type: 'ask', text: 'one', tags: [] });
      expect(git('ls-files', '--', '.studio')).toBe('');
      expect(git('status', '--porcelain')).toBe('');
    });
  });
});
