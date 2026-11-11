import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { readAudioTracks, saveAudioTracks } from './audioTracks';

let proj: string;
const tracks = (src = 'audio/a.mp3', from = 0) => ({ version: 1, tracks: [{ id: 't', name: 'M', muted: false, volume: 1, clips: [{ id: 'c', src, from, trimStart: 0, duration: 30, volume: 1 }] }] });

beforeEach(() => {
  proj = mkdtempSync(path.join(tmpdir(), 'at-'));
  writeFileSync(path.join(proj, 'studio.json'), JSON.stringify({
    id: 'p', title: 'P', compositionId: 'P', fps: 30, width: 10, height: 10, durationInFrames: 60,
    scenes: [{ id: 'a', label: 'A', start: 0, end: 2 }], parts: [], scripts: { render: 'r', still: 's', typecheck: 't' },
  }));
  mkdirSync(path.join(proj, 'public/audio'), { recursive: true });
  writeFileSync(path.join(proj, 'public/audio/a.mp3'), 'x');
});

describe('audio tracks file', () => {
  it('reads a missing file as no tracks', async () => {
    expect(await readAudioTracks(proj)).toEqual({ version: 1, tracks: [] });
  });
  it('saves valid data atomically and reads it back', async () => {
    expect(await saveAudioTracks(proj, tracks())).toEqual({ ok: true });
    expect(await readAudioTracks(proj)).toEqual(tracks());
    expect(readdirSync(proj).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
  it('refuses invalid data and leaves the file alone', async () => {
    await saveAudioTracks(proj, tracks());
    const before = readFileSync(path.join(proj, 'audio-tracks.json'), 'utf8');
    const r = await saveAudioTracks(proj, tracks('audio/a.mp3', 40));
    expect(r.ok).toBe(false);
    expect(readFileSync(path.join(proj, 'audio-tracks.json'), 'utf8')).toBe(before);
  });
  it('refuses a missing or escaping src', async () => {
    expect((await saveAudioTracks(proj, tracks('audio/none.mp3'))).ok).toBe(false);
    expect((await saveAudioTracks(proj, tracks('audio/../../x.mp3'))).ok).toBe(false);
  });
});
