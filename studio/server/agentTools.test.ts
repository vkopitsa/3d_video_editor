import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { compositionSize, readViewFile, viewScale } from './agentTools';

let proj: string;
beforeEach(() => {
  proj = mkdtempSync(path.join(tmpdir(), 'tools-'));
  mkdirSync(path.join(proj, 'out'));
});

describe('viewScale', () => {
  it('converts width to a clamped scale', () => {
    expect(viewScale(768, 1920)).toBe(0.4);
    expect(viewScale(1920, 1920)).toBe(1);
    expect(viewScale(1920, 1280)).toBe(1);
    expect(viewScale(256, 4000)).toBe(0.1);
  });
});

describe('compositionSize', () => {
  it('reads studio.json, else assumes 1920x1080', async () => {
    expect(await compositionSize(proj)).toEqual({ width: 1920, height: 1080 });
    writeFileSync(path.join(proj, 'studio.json'), JSON.stringify({ width: 1280, height: 720, durationInFrames: 90 }));
    expect(await compositionSize(proj)).toEqual({ width: 1280, height: 720, frames: 90 });
    writeFileSync(path.join(proj, 'studio.json'), '{bad');
    expect(await compositionSize(proj)).toEqual({ width: 1920, height: 1080 });
  });
});

describe('readViewFile', () => {
  it('reads a still inside out/', async () => {
    writeFileSync(path.join(proj, 'out/studio-view-3.jpg'), 'abc');
    expect(await readViewFile(proj, 'out/studio-view-3.jpg')).toEqual({ ok: true, data: Buffer.from('abc') });
  });
  it('rejects other paths, symlinks and missing files', async () => {
    writeFileSync(path.join(proj, 'secret.jpg'), 'x');
    symlinkSync(path.join(proj, 'secret.jpg'), path.join(proj, 'out/studio-view-4.jpg'));
    for (const bad of ['../secret.jpg', 'out/other.jpg', 'out/studio-view-4.jpg', 'out/studio-view-9.jpg', '/etc/passwd'])
      expect((await readViewFile(proj, bad)).ok).toBe(false);
  });
});
