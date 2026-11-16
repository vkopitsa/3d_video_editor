import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { lfsReady } from './lfs';

const run = promisify(execFile);

/** Stage and commit only `paths` (pathspec commit, no trailer); null when they have no changes. */
export async function commitPaths(repoDir: string, allPaths: string[], message: string): Promise<string | null> {
  const git = async (...args: string[]) => (await run('git', args, { cwd: repoDir, maxBuffer: 64 * 1024 * 1024 })).stdout;
  // A pathspec that is neither on disk nor tracked makes git abort ("did not match any files"): drop it.
  const paths: string[] = [];
  for (const p of allPaths) {
    if (existsSync(path.resolve(repoDir, p)) || (await git('ls-files', '--', p)).trim() !== '') paths.push(p);
  }
  if (paths.length === 0) return null;
  if ((await git('status', '--porcelain', '--', ...paths)).trim() === '') return null;
  await git('add', '--', ...paths);
  await git('-c', 'commit.gpgsign=false', 'commit', '--no-verify', '-m', message, '--', ...paths);
  return (await git('rev-parse', 'HEAD')).trim();
}

/** Asset folders tracked by LFS (.gitattributes); never committed by turns/checkpoints until LFS is ready. */
const LFS_DIRS = ['public/audio', 'public/images'];

/**
 * Git-based checkpoints and undo for agent turns.
 * repoDir = git root; scopeDir = project folder whose changes are checkpointed
 * (only `git add -- scopeDir`, so dev files elsewhere are never swept in).
 * While LFS is not ready (`lfsReady`), `<scope>/public/audio` and `<scope>/public/images` are excluded, so raw
 * media never lands in history; they are saved on disk and committed once LFS is set up.
 */
export class GitUndo {
  constructor(
    private repoDir: string,
    private scopeDir: string,
    private lfsIsReady: () => Promise<boolean> = () => lfsReady(repoDir),
  ) {}

  private async git(...args: string[]): Promise<string> {
    const { stdout } = await run('git', args, { cwd: this.repoDir, maxBuffer: 64 * 1024 * 1024 });
    return stdout;
  }

  private async head(): Promise<string> {
    return (await this.git('rev-parse', 'HEAD')).trim();
  }

  /** Pathspecs of the scope to commit: all of it, minus the LFS asset folders while LFS is not ready. */
  private async commitPathspecs(): Promise<string[]> {
    if (await this.lfsIsReady()) return [this.scopeDir];
    const rel = path.relative(this.repoDir, this.scopeDir);
    return [this.scopeDir, ...LFS_DIRS.map((d) => `:(exclude)${rel ? `${rel}/` : ''}${d}`)];
  }

  /** Stage + commit everything in scope with the given message; null if nothing to commit. */
  private async commitScope(message: string): Promise<string | null> {
    const specs = await this.commitPathspecs();
    if ((await this.git('status', '--porcelain', '--', ...specs)).trim() === '') return null;
    await this.git('add', '--', ...specs);
    // pathspec commit: only scope paths, even if something else is staged.
    await this.git('-c', 'commit.gpgsign=false', 'commit', '--no-verify', '-m', message, '--', ...specs);
    return this.head();
  }

  async checkpointUserEdits(): Promise<string | null> {
    return this.commitScope('checkpoint: user edits');
  }

  async commitAgentTurn(request: string): Promise<string | null> {
    const first = request.split('\n')[0].trim() || 'agent turn';
    return this.commitScope(`studio: ${first}\n\nStudio-Turn: ${randomUUID()}`);
  }

  /** Newest Studio-Turn commit touching scope that no later commit has reverted; null when none. */
  async lastUndoableTurn(): Promise<string | null> {
    const reverts = await this.git('log', '--fixed-strings', '--grep=This reverts commit ', '--format=%B');
    const undone = new Set([...reverts.matchAll(/This reverts commit ([0-9a-f]{40})/g)].map((x) => x[1]));
    const log = await this.git('log', '--format=%H%x00%(trailers:key=Studio-Turn,valueonly)%x01', '--', this.scopeDir);
    for (const r of log.split('\x01')) {
      const [sha, trailer] = r.replace(/^\n/, '').split('\0');
      if (sha?.trim() && trailer?.trim() && !undone.has(sha.trim())) return sha.trim();
    }
    return null;
  }

  /**
   * Reverts `commit` and every later agent commit (those with a Studio-Turn trailer), newest first,
   * using `git revert` (history is preserved; user checkpoint commits in between are kept).
   *
   * Safety: scope edits are checkpointed first, so the pre-call HEAD contains all user work in scope.
   * On conflict the in-progress revert is aborted and earlier successful reverts are rolled back with
   * `git reset --keep <preCallHead>`. That never discards uncommitted changes (it refuses instead), and
   * everything in scope is already committed, so no user work is destroyed. (A hard reset is avoided
   * because dirty files outside scope could be lost.)
   */
  async revertTo(commit: string): Promise<{ ok: true; reverted: string[] } | { ok: false; conflict: string[] } | { ok: false; alreadyUndone: true } | { ok: false; notUndoable: true }> {
    const target = (await this.git('rev-parse', commit)).trim();
    // Only Studio-Turn commits that touch this project's folder may be undone.
    const meta = await this.git('show', '-s', '--format=%(trailers:key=Studio-Turn,valueonly)', target);
    const touched = await this.git('diff-tree', '--no-commit-id', '--name-only', '-r', target, '--', this.scopeDir);
    if (!meta.trim() || !touched.trim()) return { ok: false, notUndoable: true };
    // Never revert a revert: refuse when a later commit already reverted this one.
    const prior = await this.git('log', '--fixed-strings', `--grep=This reverts commit ${target}`, '--format=%H', `${target}..HEAD`);
    if (prior.trim()) return { ok: false, alreadyUndone: true };
    await this.checkpointUserEdits();
    const preHead = await this.head();

    const log = await this.git('log', '--format=%H%x00%(trailers:key=Studio-Turn,valueonly)%x01', `${target}..HEAD`, '--', this.scopeDir);
    const revertLog = await this.git('log', '--fixed-strings', '--grep=This reverts commit ', '--format=%B', `${target}..HEAD`);
    const undone = new Set([...revertLog.matchAll(/This reverts commit ([0-9a-f]{40})/g)].map((x) => x[1]));
    const later = log
      .split('\x01')
      .map((r) => r.replace(/^\n/, ''))
      .filter((r) => r.trim())
      .map((r) => r.split('\0'))
      .filter(([, trailer]) => trailer.trim() !== '')
      .map(([sha]) => sha)
      .filter((sha) => !undone.has(sha)); // already reverted: never revert twice
    const queue = [...later, target]; // newest first, target last

    const reverted: string[] = [];
    for (const sha of queue) {
      try {
        await this.git('revert', '--no-edit', sha);
        reverted.push(sha);
      } catch (err) {
        const conflict = (await this.git('diff', '--name-only', '--diff-filter=U')).split('\n').filter(Boolean);
        await this.git('revert', '--abort').catch(() => undefined);
        await this.git('reset', '--keep', preHead);
        if (conflict.length === 0) throw err;
        return { ok: false, conflict };
      }
    }
    return { ok: true, reverted };
  }
}
