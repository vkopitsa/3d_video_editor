import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { GitUndo, commitPaths } from './git';

let repo: string;
let file: string;
const git = (...a: string[]) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' });

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'gitundo-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 't');
  git('config', 'user.email', 't@t');
  mkdirSync(path.join(repo, 'proj'));
  file = path.join(repo, 'proj/a.txt');
  writeFileSync(file, 'l1\nl2\nl3\n');
  writeFileSync(path.join(repo, 'outside.txt'), 'o\n');
  git('add', '.');
  git('commit', '-qm', 'init');
});

const make = () => new GitUndo(repo, path.join(repo, 'proj'));

describe('GitUndo', () => {
  it('lastUndoableTurn walks back through turns in scope', async () => {
    const g = make();
    expect(await g.lastUndoableTurn()).toBeNull();
    writeFileSync(path.join(repo, 'proj/b.txt'), 'A\n');
    const A = (await g.commitAgentTurn('A'))!;
    writeFileSync(path.join(repo, 'proj/c.txt'), 'B\n');
    const B = (await g.commitAgentTurn('B'))!;
    expect(await g.lastUndoableTurn()).toBe(B);
    await g.revertTo(B);
    expect(await g.lastUndoableTurn()).toBe(A);
    await g.revertTo(A);
    expect(await g.lastUndoableTurn()).toBeNull();
  });

  it('revertTo leaves later turns in other project folders alone', async () => {
    const g = make();
    writeFileSync(path.join(repo, 'proj/b.txt'), 'A\n');
    const A = (await g.commitAgentTurn('A'))!;
    mkdirSync(path.join(repo, 'other'));
    writeFileSync(path.join(repo, 'other/x.txt'), 'x\n');
    await new GitUndo(repo, path.join(repo, 'other')).commitAgentTurn('C');
    expect(await g.revertTo(A)).toEqual({ ok: true, reverted: [A] });
    expect(readFileSync(path.join(repo, 'other/x.txt'), 'utf8')).toBe('x\n');
  });

  it('revertTo refuses non-turn commits and other projects', async () => {
    const g = make();
    writeFileSync(path.join(repo, 'proj/b.txt'), 'A\n');
    git('add', '.');
    git('commit', '-qm', 'plain');
    expect(await g.revertTo('HEAD')).toEqual({ ok: false, notUndoable: true });
    mkdirSync(path.join(repo, 'other'));
    writeFileSync(path.join(repo, 'other/x.txt'), 'x\n');
    const C = (await new GitUndo(repo, path.join(repo, 'other')).commitAgentTurn('C'))!;
    expect(await g.revertTo(C)).toEqual({ ok: false, notUndoable: true });
    expect(readFileSync(path.join(repo, 'other/x.txt'), 'utf8')).toBe('x\n');
  });

  it('lastUndoableTurn ignores turns in another project folder', async () => {
    mkdirSync(path.join(repo, 'other'));
    writeFileSync(path.join(repo, 'other/x.txt'), 'x\n');
    await new GitUndo(repo, path.join(repo, 'other')).commitAgentTurn('other');
    expect(await make().lastUndoableTurn()).toBeNull();
  });

  it('checkpoint commits dirty scope only, null when clean', async () => {
    const g = make();
    expect(await g.checkpointUserEdits()).toBeNull();
    writeFileSync(file, 'user\n');
    writeFileSync(path.join(repo, 'outside.txt'), 'dev\n');
    const sha = await g.checkpointUserEdits();
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    expect(git('log', '-1', '--format=%s')).toBe('checkpoint: user edits\n');
    expect(git('status', '--porcelain')).toBe(' M outside.txt\n');
  });

  it('commitAgentTurn adds trailer; null when nothing changed', async () => {
    const g = make();
    expect(await g.commitAgentTurn('x')).toBeNull();
    writeFileSync(file, 'agent\n');
    await g.commitAgentTurn('do thing\nmore');
    const msg = git('log', '-1', '--format=%B');
    expect(msg).toMatch(/^studio: do thing\n\nStudio-Turn: [\w-]+/);
    expect(msg).not.toContain('more');
  });

  it('revertTo reverts later agent commits newest first, keeps user checkpoints', async () => {
    const g = make();
    writeFileSync(path.join(repo, 'proj/b.txt'), 'A\n');
    const A = (await g.commitAgentTurn('A'))!;
    writeFileSync(path.join(repo, 'proj/u.txt'), 'user\n');
    await g.checkpointUserEdits();
    writeFileSync(path.join(repo, 'proj/c.txt'), 'B\n');
    const B = (await g.commitAgentTurn('B'))!;
    const r = await g.revertTo(A);
    expect(r).toEqual({ ok: true, reverted: [B, A] });
    expect(existsSync(path.join(repo, 'proj/b.txt'))).toBe(false);
    expect(existsSync(path.join(repo, 'proj/c.txt'))).toBe(false);
    expect(existsSync(path.join(repo, 'proj/u.txt'))).toBe(true);
    expect(git('status', '--porcelain')).toBe('');
  });

  it('revertTo refuses to undo the same turn twice', async () => {
    const g = make();
    writeFileSync(path.join(repo, 'proj/b.txt'), 'A\n');
    const A = (await g.commitAgentTurn('A'))!;
    expect((await g.revertTo(A)).ok).toBe(true);
    const head = git('rev-parse', 'HEAD');
    expect(await g.revertTo(A)).toEqual({ ok: false, alreadyUndone: true });
    expect(git('rev-parse', 'HEAD')).toBe(head);
  });

  it('conflict: aborts, reports file, restores pre-call state, keeps user edits', async () => {
    const g = make();
    writeFileSync(file, 'l1\nagent\nl3\n');
    const A = (await g.commitAgentTurn('A'))!;
    writeFileSync(file, 'l1\nuser-edit\nl3\n'); // uncommitted hand-edit of same line
    writeFileSync(path.join(repo, 'outside.txt'), 'dev\n'); // unrelated dirty file
    const r = await g.revertTo(A);
    expect(r).toEqual({ ok: false, conflict: ['proj/a.txt'] });
    expect(existsSync(path.join(repo, '.git/REVERT_HEAD'))).toBe(false);
    expect(readFileSync(file, 'utf8')).toBe('l1\nuser-edit\nl3\n');
    expect(readFileSync(path.join(repo, 'outside.txt'), 'utf8')).toBe('dev\n');
    expect(git('status', '--porcelain')).toBe(' M outside.txt\n');
    expect(git('log', '-1', '--format=%s')).toBe('checkpoint: user edits\n');
  });

  it('conflict on later revert rolls back earlier successful ones', async () => {
    const g = make();
    writeFileSync(file, 'l1\nA\nl3\n');
    const A = (await g.commitAgentTurn('A'))!;
    writeFileSync(path.join(repo, 'proj/n.txt'), 'n\n');
    await g.commitAgentTurn('B'); // reverts cleanly first
    writeFileSync(file, 'l1\nuser\nl3\n');
    await g.checkpointUserEdits();
    const before = git('rev-parse', 'HEAD');
    const r = await g.revertTo(A);
    expect(r.ok).toBe(false);
    expect(git('rev-parse', 'HEAD')).toBe(before);
    expect(existsSync(path.join(repo, 'proj/n.txt'))).toBe(true);
    expect(git('status', '--porcelain')).toBe('');
  });
});

describe('GitUndo without LFS', () => {
  const media = () => {
    mkdirSync(path.join(repo, 'proj/public/audio'), { recursive: true });
    mkdirSync(path.join(repo, 'proj/public/images'), { recursive: true });
    writeFileSync(path.join(repo, 'proj/public/audio/a.mp3'), 'raw audio');
    writeFileSync(path.join(repo, 'proj/public/images/i.png'), 'raw image');
    writeFileSync(path.join(repo, 'proj/public/other.json'), '{}');
  };
  const committed = () => git('ls-files', 'proj/public').split('\n').filter(Boolean).sort();

  it('checkpoint and agent turns leave uncommitted audio/images alone when LFS is not ready', async () => {
    const g = new GitUndo(repo, path.join(repo, 'proj'), async () => false);
    media();
    expect(await g.checkpointUserEdits()).toMatch(/^[0-9a-f]{40}$/);
    expect(committed()).toEqual(['proj/public/other.json']);
    writeFileSync(file, 'agent\n');
    expect(await g.commitAgentTurn('A')).toMatch(/^[0-9a-f]{40}$/);
    expect(committed()).toEqual(['proj/public/other.json']);
    expect(git('status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean).sort())
      .toEqual(['?? proj/public/audio/a.mp3', '?? proj/public/images/i.png']);
    // Only media is dirty: nothing to commit.
    expect(await g.checkpointUserEdits()).toBeNull();
    expect(await g.commitAgentTurn('B')).toBeNull();
  });

  it('revertTo checkpoints without media and keeps it on disk when LFS is not ready', async () => {
    const g = new GitUndo(repo, path.join(repo, 'proj'), async () => false);
    writeFileSync(path.join(repo, 'proj/b.txt'), 'A\n');
    const A = (await g.commitAgentTurn('A'))!;
    media();
    expect(await g.revertTo(A)).toEqual({ ok: true, reverted: [A] });
    expect(committed()).toEqual(['proj/public/other.json']);
    expect(readFileSync(path.join(repo, 'proj/public/audio/a.mp3'), 'utf8')).toBe('raw audio');
  });

  it('commits audio/images once LFS is ready', async () => {
    let ready = false;
    const g = new GitUndo(repo, path.join(repo, 'proj'), async () => ready);
    media();
    await g.checkpointUserEdits();
    ready = true;
    expect(await g.checkpointUserEdits()).toMatch(/^[0-9a-f]{40}$/);
    expect(committed()).toEqual(['proj/public/audio/a.mp3', 'proj/public/images/i.png', 'proj/public/other.json']);
  });
});

describe('commitPaths', () => {
  it('commits only the listed paths (no trailer) and returns null when nothing changed', async () => {
    writeFileSync(file, 'changed\n');
    writeFileSync(path.join(repo, 'outside.txt'), 'dirty\n');
    const sha = await commitPaths(repo, ['proj'], 'studio: x');
    expect(sha).toBe(git('rev-parse', 'HEAD').trim());
    expect(git('log', '-1', '--format=%B')).not.toMatch(/Studio-Turn/);
    expect(git('status', '--porcelain').trim()).toBe('M outside.txt');
    expect(await commitPaths(repo, ['proj'], 'studio: y')).toBeNull();
  });
  it('drops pathspecs that are neither on disk nor tracked', async () => {
    writeFileSync(file, 'changed\n');
    const sha = await commitPaths(repo, ['proj', 'proj/missing.json'], 'studio: z');
    expect(sha).toBe(git('rev-parse', 'HEAD').trim());
    expect(await commitPaths(repo, ['nope.json'], 'studio: w')).toBeNull();
  });
});
