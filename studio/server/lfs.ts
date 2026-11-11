import { execFile } from 'node:child_process';

/** True when `git lfs version` succeeds in `repoDir`. */
export function hasGitLfs(repoDir: string): Promise<boolean> {
  return new Promise((resolve) => execFile('git', ['lfs', 'version'], { cwd: repoDir }, (err) => resolve(!err)));
}
