import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { PROJECT_NAME, anyLiveRenderLock, listProjects } from './projects';

let root: string;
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
