import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setSceneStory } from './story';

let dir: string;
const base = { id: 'x', title: 'X', compositionId: 'x', fps: 30, width: 1920, height: 1080, durationInFrames: 900, extra: { keep: 1 },
  scenes: [{ id: 'a', label: 'A', start: 0, end: 10 }, { id: 'b', label: 'B', start: 10, end: 30, custom: true }],
  parts: [], scripts: { render: 'render', still: 'still', typecheck: 'typecheck' } };
const read = () => JSON.parse(readFileSync(path.join(dir, 'studio.json'), 'utf8'));
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'story-')); writeFileSync(path.join(dir, 'studio.json'), JSON.stringify(base) + '\n'); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('setSceneStory', () => {
  it('writes role, purpose and energy and keeps every other field and the timing', async () => {
    const r = await setSceneStory(dir, [{ id: 'a', role: 'hook', purpose: '  why  ', energy: 'peak' }, { id: 'b', role: 'payoff', purpose: 'answer' }]);
    expect(r).toMatchObject({ ok: true, warnings: [] });
    expect(read()).toMatchObject({ extra: { keep: 1 }, scenes: [
      { id: 'a', label: 'A', start: 0, end: 10, role: 'hook', purpose: 'why', energy: 'peak' },
      { id: 'b', label: 'B', start: 10, end: 30, custom: true, role: 'payoff', purpose: 'answer' },
    ] });
    expect(readFileSync(path.join(dir, 'studio.json'), 'utf8').endsWith('}\n')).toBe(true);
  });
  it('keeps a field left out and removes one set to null or empty', async () => {
    await setSceneStory(dir, [{ id: 'a', role: 'hook', purpose: 'why', energy: 'peak' }]);
    await setSceneStory(dir, [{ id: 'a', role: null, energy: '' }]);
    expect(read().scenes[0]).toEqual({ id: 'a', label: 'A', start: 0, end: 10, purpose: 'why' });
  });
  it('ignores attempts to change id, label or timing', async () => {
    await setSceneStory(dir, [{ id: 'a', role: 'hook', label: 'Z', start: 5, end: 99 }]);
    expect(read().scenes[0]).toEqual({ id: 'a', label: 'A', start: 0, end: 10, role: 'hook' });
  });
  it('returns the structural warnings of the saved skeleton', async () => {
    const r = await setSceneStory(dir, [{ id: 'a', role: 'setup', purpose: 'p' }, { id: 'b', role: 'payoff', purpose: 'p' }]);
    expect(r).toMatchObject({ ok: true, warnings: ['The first scene should be the hook.'] });
  });
  it('rejects bad input without writing', async () => {
    for (const s of [null, {}, [5], [{ role: 'hook' }], [{ id: 'nope', role: 'hook' }], [{ id: 'a', role: 'intro' }], [{ id: 'a', energy: 'high' }],
      [{ id: 'a', purpose: 'x'.repeat(201) }], [{ id: 'a', role: 'hook' }, { id: 'a', role: 'setup' }]]) {
      expect((await setSceneStory(dir, s)).ok).toBe(false);
    }
    expect(read().scenes).toEqual(base.scenes);
  });
});
