import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setProjectCamera } from './camera';

let dir: string;
const base = { id: 'x', title: 'X', compositionId: 'x', fps: 30, width: 1920, height: 1080, durationInFrames: 300, extra: { keep: 1 },
  scenes: [{ id: 'a', label: 'A', start: 0, end: 10 }], parts: [], scripts: { render: 'render', still: 'still', typecheck: 'typecheck' } };
const read = () => JSON.parse(readFileSync(path.join(dir, 'studio.json'), 'utf8'));
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'cam-')); writeFileSync(path.join(dir, 'studio.json'), JSON.stringify(base)); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('setProjectCamera', () => {
  it('writes camera and preserves other fields', async () => {
    expect(await setProjectCamera(dir, { distance: 1.6, heightOffset: 0.5 })).toEqual({ ok: true, camera: { distance: 1.6, heightOffset: 0.5 } });
    expect(read()).toMatchObject({ camera: { distance: 1.6, heightOffset: 0.5 }, extra: { keep: 1 }, width: 1920 });
  });
  it('removes the key for null or empty (reset)', async () => {
    await setProjectCamera(dir, { distance: 2 });
    expect(await setProjectCamera(dir, null)).toEqual({ ok: true, camera: null });
    expect(read().camera).toBeUndefined();
    await setProjectCamera(dir, { distance: 2 });
    await setProjectCamera(dir, {});
    expect(read().camera).toBeUndefined();
  });
  it('rejects bad values without writing', async () => {
    for (const c of [{ distance: 9 }, { fov: 1 }, { distance: 'a' }, [], 5, { foo: 1 }]) expect((await setProjectCamera(dir, c)).ok).toBe(false);
    expect(read().camera).toBeUndefined();
  });
  it('saves keys, drops an empty list, and rejects bad keys', async () => {
    const keys = [{ frame: 0, distance: 1 }, { frame: 300, distance: 2 }];
    expect(await setProjectCamera(dir, { distance: 1, keys })).toEqual({ ok: true, camera: { distance: 1, keys } });
    expect(read().camera.keys).toEqual(keys);
    expect(await setProjectCamera(dir, { distance: 2, keys: [] })).toEqual({ ok: true, camera: { distance: 2 } });
    expect(await setProjectCamera(dir, { keys: [] })).toEqual({ ok: true, camera: null });
    for (const bad of [[{ frame: 301, distance: 1 }], [{ frame: 5 }, { frame: 5 }], [{ frame: 1, distance: 9 }]])
      expect((await setProjectCamera(dir, { keys: bad })).ok).toBe(false);
    expect(read().camera).toBeUndefined();
  });
  it('reports unreadable studio.json', async () => {
    writeFileSync(path.join(dir, 'studio.json'), '{nope');
    expect((await setProjectCamera(dir, { distance: 2 })).ok).toBe(false);
  });
});
