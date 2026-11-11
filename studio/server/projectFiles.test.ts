import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { readManifestFile, readSubtitlesFile } from './projectFiles';

let proj: string;
const manifest = (over: Record<string, unknown> = {}) => ({
  id: 'p', title: 'P', compositionId: 'P', fps: 30, width: 10, height: 10, durationInFrames: 60,
  scenes: [{ id: 'a', label: 'A', start: 0, end: 2 }], parts: [], subtitles: 'x.srt',
  scripts: { render: 'render', still: 'still', typecheck: 'typecheck' }, ...over,
});
const write = (m: unknown) => writeFileSync(path.join(proj, 'studio.json'), JSON.stringify(m));

beforeEach(() => { proj = mkdtempSync(path.join(tmpdir(), 'pf-')); });

describe('readManifestFile', () => {
  it('reads studio.json as data and never evaluates project modules', async () => {
    mkdirSync(path.join(proj, 'src'));
    // A side-effecting module must stay untouched: only studio.json is read.
    writeFileSync(path.join(proj, 'src/studio-entry.ts'), `throw new Error('evaluated');`);
    write(manifest());
    expect((await readManifestFile(proj)).id).toBe('p');
  });
  it('rejects an invalid manifest with the validation errors', async () => {
    write(manifest({ scenes: [{ id: 'a', label: 'A', start: 0, end: 1 }] }));
    await expect(readManifestFile(proj)).rejects.toThrow(/last scene ends/);
  });
  it('rejects malformed json and wrong shapes', async () => {
    writeFileSync(path.join(proj, 'studio.json'), '{nope');
    await expect(readManifestFile(proj)).rejects.toThrow();
    write({ scenes: 3 });
    await expect(readManifestFile(proj)).rejects.toThrow(/studio\.json/);
  });
});

describe('readSubtitlesFile', () => {
  it('returns the SRT named by the manifest', async () => {
    write(manifest());
    writeFileSync(path.join(proj, 'x.srt'), '1\n');
    expect(await readSubtitlesFile(proj)).toBe('1\n');
  });
  it('returns null when absent, unnamed, outside the project or a symlink out', async () => {
    write(manifest({ subtitles: undefined }));
    expect(await readSubtitlesFile(proj)).toBeNull();
    write(manifest({ subtitles: '../secret.srt' }));
    writeFileSync(path.join(proj, '..', 'secret.srt'), 'S');
    expect(await readSubtitlesFile(proj)).toBeNull();
    write(manifest({ subtitles: 'link.srt' }));
    symlinkSync(path.join(proj, '..', 'secret.srt'), path.join(proj, 'link.srt'));
    expect(await readSubtitlesFile(proj)).toBeNull();
    write(manifest());
    expect(await readSubtitlesFile(proj)).toBeNull();
  });
});
