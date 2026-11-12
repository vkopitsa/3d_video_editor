import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { validateManifest, type StudioManifest } from '@studio/contract';
import { PROJECT_NAME, anyLiveRenderLock, createProject, listProjects } from './projects';

let root: string;
const lstatOrNull = (p: string) => { try { return lstatSync(p); } catch { return null; } };
const project = (name: string, studio?: unknown) => {
  mkdirSync(path.join(root, name), { recursive: true });
  if (studio !== undefined) writeFileSync(path.join(root, name, 'studio.json'), typeof studio === 'string' ? studio : JSON.stringify(studio));
};
const lock = (name: string, pid: number) => {
  mkdirSync(path.join(root, name, 'renders'), { recursive: true });
  writeFileSync(path.join(root, name, 'renders/.render.lock'), JSON.stringify({ pid, out: 'renders/x.mp4', startedAt: new Date().toISOString() }));
};

beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), 'projects-')); });

describe('PROJECT_NAME', () => {
  it('accepts lowercase names with digits and dashes', () => {
    for (const n of ['bridge-demo', 'a1', 'escalator']) expect(PROJECT_NAME.test(n)).toBe(true);
  });
  it('rejects uppercase, leading digits, too short/long names and path characters', () => {
    for (const n of ['A', '1abc', 'a', 'a/b', '..', 'a_b', 'a'.repeat(41), '']) expect(PROJECT_NAME.test(n)).toBe(false);
    expect(PROJECT_NAME.test('a'.repeat(40))).toBe(true);
  });
});

describe('listProjects', () => {
  it('lists only folders with a studio.json, sorted, with the manifest title and the open flag', async () => {
    project('zeta', { title: 'Zeta Film' });
    project('alpha', { id: 'alpha' }); // no title: falls back to the name
    project('empty'); // no studio.json
    project('broken', '{nope');
    project('Bad_Name', { title: 'x' }); // not a valid project name
    writeFileSync(path.join(root, 'loose.json'), '{}');
    expect(await listProjects(root, 'zeta')).toEqual([
      { name: 'alpha', title: 'alpha', open: false },
      { name: 'zeta', title: 'Zeta Film', open: true },
    ]);
  });
  it('returns [] for a missing projects folder', async () => {
    expect(await listProjects(path.join(root, 'nope'), null)).toEqual([]);
  });
});

describe('anyLiveRenderLock', () => {
  it('returns the project holding a live lock', async () => {
    project('aa', {});
    project('bb', {});
    lock('bb', process.pid);
    expect(await anyLiveRenderLock(root)).toBe('bb');
  });
  it('ignores a lock of a dead process, and no lock at all', async () => {
    project('aa', {});
    expect(await anyLiveRenderLock(root)).toBeNull();
    lock('aa', 2 ** 30);
    expect(await anyLiveRenderLock(root)).toBeNull();
  });
});

describe('createProject', () => {
  const templateDir = path.resolve(__dirname, '../templates/empty');
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]);
  let repo: string;
  const git = (...a: string[]) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' });
  beforeEach(() => {
    repo = mkdtempSync(path.join(tmpdir(), 'newproj-'));
    git('init', '-q', '-b', 'main'); git('config', 'user.name', 't'); git('config', 'user.email', 't@t');
    mkdirSync(path.join(repo, 'projects'));
    writeFileSync(path.join(repo, 'README.md'), 'x'); writeFileSync(path.join(repo, 'package-lock.json'), '{}');
    git('add', '.'); git('commit', '-qm', 'init');
  });
  const make = (name: string, install: (d: string) => Promise<void> = async () => {}) =>
    createProject({ repoDir: repo, projectsDir: path.join(repo, 'projects'), templateDir, name, title: 'Bridge Demo', install });

  it('copies the template, fills placeholders, installs and commits without a Studio-Turn trailer', async () => {
    let installed = '';
    const r = await make('bridge-demo', async (d) => { installed = d; writeFileSync(path.join(repo, 'package-lock.json'), '{"a":1}'); });
    expect(r.ok && r.commit).toBeTruthy();
    expect(installed).toBe(repo);
    const dir = path.join(repo, 'projects/bridge-demo');
    const m = JSON.parse(readFileSync(path.join(dir, 'studio.json'), 'utf8')) as StudioManifest;
    expect(validateManifest(m)).toEqual([]);
    expect(m).toMatchObject({ id: 'bridge-demo', title: 'Bridge Demo', compositionId: 'BridgeDemo', durationInFrames: 300, fps: 30, width: 1920, height: 1080 });
    expect(JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).name).toBe('bridge-demo');
    expect(existsSync(path.join(dir, 'src/Video.tsx'))).toBe(true);
    expect(existsSync(path.join(dir, 'public/.gitkeep'))).toBe(true);
    for (const f of walk(dir)) expect(readFileSync(f, 'utf8')).not.toMatch(/__NAME__|__TITLE__|__COMPOSITION_ID__/);
    expect(git('log', '-1', '--format=%B')).toMatch(/^studio: new project bridge-demo\s*$/);
    expect(git('status', '--porcelain').trim()).toBe('');
    expect(git('show', '--stat', '--format=', 'HEAD')).toMatch(/package-lock\.json/);
  });

  it('refuses an existing folder or a bad name and leaves the template untouched', async () => {
    mkdirSync(path.join(repo, 'projects/taken'));
    const before = walk(templateDir).map((f) => readFileSync(f, 'utf8'));
    expect((await make('taken')).ok).toBe(false);
    expect((await make('Bad Name')).ok).toBe(false);
    expect(existsSync(path.join(repo, 'projects/Bad Name'))).toBe(false);
    expect(walk(templateDir).map((f) => readFileSync(f, 'utf8'))).toEqual(before);
  });

  it('refuses names already used by a workspace package or folder, or an installed package', async () => {
    writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ workspaces: ['packages/*', 'projects/*', 'studio'] }));
    mkdirSync(path.join(repo, 'studio'));
    writeFileSync(path.join(repo, 'studio/package.json'), JSON.stringify({ name: '@studio/app' }));
    mkdirSync(path.join(repo, 'packages/lib'), { recursive: true });
    writeFileSync(path.join(repo, 'packages/lib/package.json'), JSON.stringify({ name: 'mylib' }));
    mkdirSync(path.join(repo, 'node_modules/react'), { recursive: true });
    let installs = 0;
    for (const name of ['studio', 'mylib', 'lib', 'app', 'react']) {
      expect(await make(name, async () => { installs++; })).toEqual({ ok: false, error: expect.stringMatching(new RegExp(`"${name}" is already used by a package`)) });
      expect(existsSync(path.join(repo, 'projects', name))).toBe(false);
    }
    expect(installs).toBe(0);
    expect((await make('fresh-name')).ok).toBe(true);
  });

  it('removes the folder and reports the error when install fails', async () => {
    const r = await make('bridge-demo', async () => { throw new Error('npm exploded'); });
    expect(r).toEqual({ ok: false, error: expect.stringContaining('npm exploded') });
    expect(existsSync(path.join(repo, 'projects/bridge-demo'))).toBe(false);
  });

  it('restores package-lock.json and removes the workspace link when install fails half-way', async () => {
    writeFileSync(path.join(repo, 'package-lock.json'), '{"user":"uncommitted"}');
    const r = await make('bridge-demo', async () => {
      writeFileSync(path.join(repo, 'package-lock.json'), '{"half":1}');
      mkdirSync(path.join(repo, 'node_modules'));
      symlinkSync('../projects/bridge-demo', path.join(repo, 'node_modules/bridge-demo'));
      throw new Error('npm exploded');
    });
    expect(r.ok).toBe(false);
    expect(readFileSync(path.join(repo, 'package-lock.json'), 'utf8')).toBe('{"user":"uncommitted"}');
    expect(lstatOrNull(path.join(repo, 'node_modules/bridge-demo'))).toBeNull();
  });
});
