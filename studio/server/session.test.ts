import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RunAgent } from './agent';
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
  const s = new Session({ repoDir: repo, projectDir: proj, runAgent: agent, send: (m) => out.push(m) });
  return { s, out };
};

describe('Session', () => {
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
    await new Promise((r) => setTimeout(r, 50));
    await s.handle({ type: 'ask', text: 'two', tags: [] });
    expect(out.filter((m) => m.type === 'busy')).toHaveLength(1);
    release();
    await first;
    expect(out.filter((m) => m.type === 'done')).toHaveLength(1);
  });

  it('rejects asks while an external job (render) is running', async () => {
    const out: ServerMsg[] = [];
    const s = new Session({ repoDir: repo, projectDir: proj, runAgent: async () => ({ ok: true }), send: (m) => out.push(m), externalBusy: () => 'A render is running.' });
    await s.handle({ type: 'ask', text: 'x', tags: [] });
    expect(out).toEqual([{ type: 'busy', message: 'A render is running.' }]);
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
});
