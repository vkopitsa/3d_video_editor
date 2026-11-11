import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lfsReady } from './lfs';

const repo = () => {
  const r = mkdtempSync(path.join(tmpdir(), 'lfs-'));
  execFileSync('git', ['init', '-q'], { cwd: r });
  return r;
};
/**
 * A git runner where `git lfs version` succeeds (or not) and every other command runs for real, isolated from the
 * user's global/system config (which may carry filter.lfs.*).
 */
const isolated = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const fakeLfs = (binary: boolean) => (cwd: string, args: string[]) =>
  args[0] === 'lfs' ? Promise.resolve(binary) : new Promise<boolean>((res) => {
    try { execFileSync('git', args, { cwd, stdio: 'ignore', env: isolated }); res(true); } catch { res(false); }
  });

describe('lfsReady', () => {
  it('is false when the git-lfs binary is missing, even with a filter configured', async () => {
    const r = repo();
    execFileSync('git', ['config', 'filter.lfs.clean', 'cat'], { cwd: r });
    expect(await lfsReady(r, fakeLfs(false))).toBe(false);
  });

  it('is false when git-lfs is installed but `git lfs install` never configured the filter', async () => {
    expect(await lfsReady(repo(), fakeLfs(true))).toBe(false);
  });

  it('is true when git-lfs is installed and the filter is configured (clean or process)', async () => {
    const a = repo();
    execFileSync('git', ['config', 'filter.lfs.clean', 'cat'], { cwd: a });
    expect(await lfsReady(a, fakeLfs(true))).toBe(true);
    const b = repo();
    execFileSync('git', ['config', 'filter.lfs.process', 'cat'], { cwd: b });
    expect(await lfsReady(b, fakeLfs(true))).toBe(true);
  });

  it('is false on this machine without git-lfs (real git)', async () => {
    let installed = true;
    try { execFileSync('git', ['lfs', 'version'], { stdio: 'ignore' }); } catch { installed = false; }
    if (!installed) expect(await lfsReady(repo())).toBe(false);
  });
});
