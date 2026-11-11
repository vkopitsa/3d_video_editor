import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { addLanguage, getCaptions, readCaption, removeLanguage, setCaptionSettings, writeCaption } from './captions';

let root: string, proj: string;
const manifest = (extra: object = {}) => ({
  id: 'p', title: 'P', compositionId: 'P', fps: 30, width: 1920, height: 1080, durationInFrames: 300,
  scenes: [{ id: 'a', label: 'A', start: 0, end: 10 }], parts: [], scripts: { render: 'r', still: 's', typecheck: 't' }, ...extra,
});
const SRT = '1\n00:00:01,000 --> 00:00:02,000\nHello\n';
const cfg = () => JSON.parse(readFileSync(path.join(proj, 'studio.json'), 'utf8'));
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'cap-'));
  proj = path.join(root, 'proj'); mkdirSync(proj);
  writeFileSync(path.join(proj, 'studio.json'), JSON.stringify(manifest(), null, 2) + '\n');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('captions', () => {
  it('creates a language on write and registers it', async () => {
    const r = await writeCaption(proj, 'en', SRT);
    expect(r.ok).toBe(true);
    expect(cfg().captions).toEqual({ languages: ['en'], active: 'en', burnIn: false });
    expect(readFileSync(path.join(proj, 'public/captions/en.srt'), 'utf8')).toBe(SRT);
  });
  it('imports VTT as normalized SRT and exports VTT', async () => {
    await writeCaption(proj, 'uk', 'WEBVTT\n\n00:01.000 --> 00:02.000\nПривіт\n', 'vtt');
    const srt = await readCaption(proj, 'uk');
    expect(srt).toMatchObject({ ok: true, text: '1\n00:00:01,000 --> 00:00:02,000\nПривіт\n' });
    const vtt = await readCaption(proj, 'uk', 'vtt');
    expect(vtt.ok && vtt.text.startsWith('WEBVTT')).toBe(true);
  });
  it('rejects garbage, bad codes and bad times', async () => {
    expect((await writeCaption(proj, 'en', 'not captions')).ok).toBe(false);
    expect((await writeCaption(proj, '../x', SRT)).ok).toBe(false);
    expect((await writeCaption(proj, 'en', '1\n00:00:05,000 --> 00:00:02,000\nx\n')).ok).toBe(false);
    expect((await readCaption(proj, 'a/b')).ok).toBe(false);
    expect(existsSync(path.join(proj, 'public/captions'))).toBe(false);
  });
  it('adds a language by copying, refuses duplicates, removes', async () => {
    await writeCaption(proj, 'uk', SRT);
    const r = await addLanguage(proj, 'en', 'uk');
    expect(r.ok).toBe(true);
    expect(readFileSync(path.join(proj, 'public/captions/en.srt'), 'utf8')).toBe(SRT);
    expect((await addLanguage(proj, 'en')).ok).toBe(false);
    expect((await addLanguage(proj, 'de', 'zz')).ok).toBe(false);
    await setCaptionSettings(proj, { active: 'en', burnIn: true });
    expect(cfg().captions).toMatchObject({ active: 'en', burnIn: true });
    await removeLanguage(proj, 'en');
    expect(existsSync(path.join(proj, 'public/captions/en.srt'))).toBe(false);
    expect(cfg().captions).toEqual({ languages: ['uk'], active: 'uk', burnIn: true });
    expect((await removeLanguage(proj, 'en')).ok).toBe(false);
  });
  it('validates settings', async () => {
    await writeCaption(proj, 'uk', SRT);
    expect((await setCaptionSettings(proj, { active: 'fr' })).ok).toBe(false);
    expect((await setCaptionSettings(proj, { burnIn: 'yes' })).ok).toBe(false);
    expect((await getCaptions(proj)).ok).toBe(true);
  });
  it('refuses a symlinked caption folder', async () => {
    mkdirSync(path.join(proj, 'public'));
    mkdirSync(path.join(root, 'outside'));
    symlinkSync(path.join(root, 'outside'), path.join(proj, 'public/captions'));
    expect((await writeCaption(proj, 'en', SRT)).ok).toBe(false);
    expect(existsSync(path.join(root, 'outside/en.srt'))).toBe(false);
  });
});
