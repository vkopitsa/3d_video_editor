import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setProjectFormat } from './format';

let dir: string;
const base = { id: 'x', title: 'X', compositionId: 'x', fps: 30, width: 1920, height: 1080, durationInFrames: 300, extra: { keep: 1 },
  scenes: [{ id: 'a', label: 'A', start: 0, end: 10 }], parts: [], scripts: { render: 'render', still: 'still', typecheck: 'typecheck' } };
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'fmt-')); writeFileSync(path.join(dir, 'studio.json'), JSON.stringify(base)); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('setProjectFormat', () => {
  it('writes size and preserves other fields', async () => {
    expect(await setProjectFormat(dir, 1080, 1920)).toEqual({ ok: true, width: 1080, height: 1920 });
    const j = JSON.parse(readFileSync(path.join(dir, 'studio.json'), 'utf8'));
    expect(j).toMatchObject({ width: 1080, height: 1920, extra: { keep: 1 }, fps: 30 });
  });
  it('rejects odd, tiny, huge and non-integer sizes without writing', async () => {
    for (const [w, h] of [[1081, 1920], [8, 1920], [9000, 100], [100.5, 200], ['a', 200]]) {
      const r = await setProjectFormat(dir, w, h);
      expect(r.ok).toBe(false);
    }
    expect(JSON.parse(readFileSync(path.join(dir, 'studio.json'), 'utf8')).width).toBe(1920);
  });
  it('reports unreadable studio.json', async () => {
    writeFileSync(path.join(dir, 'studio.json'), '{nope');
    expect((await setProjectFormat(dir, 1080, 1080)).ok).toBe(false);
  });
});
