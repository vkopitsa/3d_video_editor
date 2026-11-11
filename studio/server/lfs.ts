import { execFile } from 'node:child_process';

/** Runs `git <args>` in `cwd`; true when it exits 0. */
export type GitOk = (cwd: string, args: string[]) => Promise<boolean>;

const gitOk: GitOk = (cwd, args) => new Promise((resolve) => execFile('git', args, { cwd }, (err) => resolve(!err)));

/**
 * True when commits in `repoDir` would really store LFS pointers: the git-lfs binary works (`git lfs version`) AND
 * its filter driver is configured (`git lfs install` sets filter.lfs.clean / filter.lfs.process). Without the filter
 * driver, `filter=lfs` in .gitattributes is silently ignored and raw blobs land in history.
 */
export async function lfsReady(repoDir: string, git: GitOk = gitOk): Promise<boolean> {
  if (!(await git(repoDir, ['lfs', 'version']))) return false;
  return (await git(repoDir, ['config', '--get', 'filter.lfs.process'])) || git(repoDir, ['config', '--get', 'filter.lfs.clean']);
}
