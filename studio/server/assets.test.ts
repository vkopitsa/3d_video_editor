import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addAsset, classifyAsset, deleteAsset, listAssets, renameAsset, resolveAsset, sanitizeAssetName } from './assets';

let dir: string;
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'assets-')); mkdirSync(path.join(dir, 'public'), { recursive: true }); writeFileSync(path.join(dir, 'studio.json'), '{}'); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const body = (s: string) => Readable.from([Buffer.from(s)]);

describe('sanitizeAssetName', () => {
  it('keeps basename, lowercases, replaces odd chars, requires an allowed extension', () => {
    expect(sanitizeAssetName('../../x.mp3')).toBe('x.mp3');
    expect(sanitizeAssetName('.git/x.png')).toBe('x.png');
    expect(sanitizeAssetName('My Song (1).MP3')).toBe('my-song--1-.mp3');
    expect(sanitizeAssetName('ü.wav')).toBe('-.wav');
    expect(sanitizeAssetName('x.exe')).toBeNull();
  });
  it('classifies', () => {
    expect(classifyAsset('a.mp3')).toBe('audio');
    expect(classifyAsset('a.SVG')).toBe('image');
    expect(classifyAsset('a.txt')).toBe('other');
  });
});

describe('addAsset', () => {
  it('refuses empty uploads', async () => {
    const r = await addAsset(dir, 'song.mp3', Readable.from([]));
    expect(r.ok).toBe(false);
    expect(existsSync(path.join(dir, 'public/audio/song.mp3'))).toBe(false);
    expect(readdirSync(path.join(dir, 'public/audio'))).toEqual([]);
  });
  it('stores by kind and avoids collisions', async () => {
    expect(await addAsset(dir, 'song.mp3', body('a'))).toEqual({ ok: true, path: 'audio/song.mp3' });
    expect(await addAsset(dir, 'logo.png', body('a'))).toEqual({ ok: true, path: 'images/logo.png' });
    expect(await addAsset(dir, 'song.mp3', body('b'))).toEqual({ ok: true, path: 'audio/song-2.mp3' });
    expect(existsSync(path.join(dir, 'public/audio/song-2.mp3'))).toBe(true);
  });
  it('rejects bad extension', async () => {
    expect((await addAsset(dir, 'x.exe', body('a'))).ok).toBe(false);
  });
  it('refuses a symlinked destination folder and writes nothing outside', async () => {
    const outside = mkdtempSync(path.join(tmpdir(), 'outside-'));
    symlinkSync(outside, path.join(dir, 'public/audio'));
    const r = await addAsset(dir, 'song.mp3', body('a'));
    expect(r.ok).toBe(false);
    expect(readdirSync(outside)).toEqual([]);
    rmSync(outside, { recursive: true, force: true });
  });
  it('drains instead of destroying the stream when over the cap', async () => {
    const src = Readable.from([Buffer.from('0123456'), Buffer.from('789abcdef'), Buffer.from('more')]);
    const r = await addAsset(dir, 'big.mp3', src, 10);
    expect(r).toMatchObject({ ok: false, tooLarge: true });
    expect(src.destroyed && !src.readableEnded).toBe(false);
  });
  it('aborts past maxBytes and leaves nothing', async () => {
    const r = await addAsset(dir, 'big.mp3', body('0123456789abcdef'), 10);
    expect(r.ok).toBe(false);
    expect(readdirSync(path.join(dir, 'public/audio'))).toEqual([]);
  });
});

describe('resolveAsset', () => {
  it('stays inside public/', async () => {
    await addAsset(dir, 'song.mp3', body('a'));
    expect(await resolveAsset(dir, 'audio/song.mp3')).toBe(path.join(await import('node:fs/promises').then((f) => f.realpath(dir)), 'public/audio/song.mp3'));
    expect(await resolveAsset(dir, '../studio.json')).toBeNull();
    expect(await resolveAsset(dir, path.join(dir, 'studio.json'))).toBeNull();
    expect(await resolveAsset(dir, 42)).toBeNull();
    symlinkSync(path.join(dir, 'studio.json'), path.join(dir, 'public/evil.png'));
    expect(await resolveAsset(dir, 'evil.png')).toBeNull();
  });
});

describe('listAssets', () => {
  it('lists kinds and sizes, skipping dotfiles', async () => {
    await addAsset(dir, 'song.mp3', body('abc'));
    await addAsset(dir, 'logo.png', body('abcd'));
    writeFileSync(path.join(dir, 'public/audio/.gitkeep'), '');
    const l = await listAssets(dir);
    expect(l).toEqual(expect.arrayContaining([
      { path: 'audio/song.mp3', kind: 'audio', size: 3 },
      { path: 'images/logo.png', kind: 'image', size: 4 },
    ]));
    expect(l).toHaveLength(2);
  });
});

describe('renameAsset / deleteAsset', () => {
  it('renames within the folder and re-sanitises', async () => {
    await addAsset(dir, 'song.mp3', body('a'));
    expect(await renameAsset(dir, 'audio/song.mp3', 'New Name.MP3')).toEqual({ ok: true, path: 'audio/new-name.mp3' });
    expect(existsSync(path.join(dir, 'public/audio/new-name.mp3'))).toBe(true);
    expect((await renameAsset(dir, 'audio/new-name.mp3', 'x.exe')).ok).toBe(false);
  });
  it('case-only rename keeps the plain name (no -2 suffix)', async () => {
    await addAsset(dir, 'song.mp3', body('a'));
    const r = await renameAsset(dir, 'audio/song.mp3', 'song.mp3');
    expect(r).toEqual({ ok: true, path: 'audio/song.mp3' });
    expect(readdirSync(path.join(dir, 'public/audio'))).toEqual(['song.mp3']);
  });
  it('deletes', async () => {
    await addAsset(dir, 'song.mp3', body('a'));
    expect((await deleteAsset(dir, 'audio/song.mp3')).ok).toBe(true);
    expect(existsSync(path.join(dir, 'public/audio/song.mp3'))).toBe(false);
  });
  it('rejects outside public/', async () => {
    expect((await renameAsset(dir, '../studio.json', 'a.mp3')).ok).toBe(false);
    expect((await deleteAsset(dir, '../studio.json')).ok).toBe(false);
    expect(existsSync(path.join(dir, 'studio.json'))).toBe(true);
  });
});
