import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AudioTracksData } from '@studio/contract/src/audioTracks';
import { readAudioTracks } from './audioTracks';
import { clearVoice, generateVoice, importVoice, removeVoiceClips, upsertVoiceClips } from './voice';
import { resetVoiceCache } from './tts';
import { wav } from './ttsTestUtil';

const empty: AudioTracksData = { version: 1, tracks: [] };
const item = (cueIndex: number, src: string, start: number, seconds: number) => ({ cueIndex, src, start, seconds });

describe('upsertVoiceClips', () => {
  it('creates the track and clips at the cue start, clamped to the video', () => {
    const r = upsertVoiceClips(empty, 'uk', [item(1, 'audio/b.wav', 2, 1), item(0, 'audio/a.wav', 0.5, 1)], 30, 70);
    expect(r.data.tracks).toHaveLength(1);
    expect(r.data.tracks[0]).toMatchObject({ id: 'voice-uk', name: 'Voice (uk)', volume: 1, muted: false });
    expect(r.data.tracks[0].clips.map((c) => [c.id, c.from, c.duration])).toEqual([['voice-uk-0', 15, 30], ['voice-uk-1', 60, 10]]);
    expect(empty.tracks).toHaveLength(0);
  });
  it('skips cues past the end and reports replaced sources', () => {
    const first = upsertVoiceClips(empty, 'uk', [item(0, 'audio/a.wav', 0, 1)], 30, 60).data;
    const r = upsertVoiceClips(first, 'uk', [item(0, 'audio/a2.wav', 0, 1), item(3, 'audio/x.wav', 2, 1)], 30, 60);
    expect(r.replaced).toEqual(['audio/a.wav']);
    expect(r.skipped).toEqual([3]);
    expect(r.data.tracks[0].clips).toHaveLength(1);
    expect(r.data.tracks[0].clips[0].src).toBe('audio/a2.wav');
  });
  it('replaces a clip in the track the user moved it to', () => {
    const d: AudioTracksData = { version: 1, tracks: [
      { id: 'voice-uk', name: 'V', muted: false, volume: 1, clips: [] },
      { id: 'other', name: 'O', muted: false, volume: 1, clips: [{ id: 'voice-uk-0', src: 'audio/a.wav', from: 5, trimStart: 0, duration: 5, volume: 1 }] }] };
    const r = upsertVoiceClips(d, 'uk', [item(0, 'audio/n.wav', 0, 1)], 30, 60);
    expect(r.data.tracks[0].clips).toHaveLength(0);
    expect(r.data.tracks[1].clips[0]).toMatchObject({ src: 'audio/n.wav', from: 0 });
  });
});

describe('removeVoiceClips', () => {
  it('removes only the voice clips of that language, from any track', () => {
    const clip = (id: string, src: string) => ({ id, src, from: 0, trimStart: 0, duration: 10, volume: 1 });
    const data: AudioTracksData = { version: 1, tracks: [
      { id: 'voice-en', name: 'Voice (en)', muted: false, volume: 1, clips: [clip('voice-en-0', 'audio/voice-en-0.mp3'), clip('voice-uk-1', 'audio/voice-uk-1.mp3')] },
      { id: 'music', name: 'Music', muted: false, volume: 1, clips: [clip('voice-en-3', 'audio/voice-en-3.mp3'), clip('m', 'audio/m.mp3')] },
    ] };
    const r = removeVoiceClips(data, 'en');
    expect(r.removed).toEqual(['audio/voice-en-0.mp3', 'audio/voice-en-3.mp3']);
    expect(r.data.tracks.map((t) => t.clips.map((c) => c.id))).toEqual([['voice-uk-1'], ['m']]);
  });
});

describe('generateVoice / importVoice', () => {
  let proj: string;
  const deps = { platform: 'linux' as const, exec: async (_f: string, args: string[]) => { writeFileSync(args[args.indexOf('-w') + 1], wav(1)); return { stdout: '' }; } };
  beforeEach(() => {
    resetVoiceCache();
    proj = mkdtempSync(path.join(tmpdir(), 'voice-'));
    writeFileSync(path.join(proj, 'studio.json'), JSON.stringify({
      id: 'p', title: 'P', compositionId: 'P', fps: 30, width: 10, height: 10, durationInFrames: 300,
      scenes: [{ id: 'a', label: 'A', start: 0, end: 10 }], parts: [], scripts: { render: 'r', still: 's', typecheck: 't' },
    }));
    mkdirSync(path.join(proj, 'public/captions'), { recursive: true });
    writeFileSync(path.join(proj, 'public/captions/uk.srt'), '1\n00:00:01,000 --> 00:00:02,000\nOne\n\n2\n00:00:03,000 --> 00:00:04,000\nTwo\n');
  });
  it('generates missing cues, then only regenerates on request, deleting the old file', async () => {
    const r = await generateVoice(proj, 'uk', 'missing', { provider: 'local' }, deps);
    expect(r).toMatchObject({ ok: true, generated: 2 });
    expect((await readAudioTracks(proj)).tracks[0].clips.map((c) => [c.id, c.from, c.duration])).toEqual([['voice-uk-0', 30, 30], ['voice-uk-1', 90, 30]]);
    expect(await generateVoice(proj, 'uk', 'missing', { provider: 'local' }, deps)).toMatchObject({ ok: true, generated: 0 });
    expect(await generateVoice(proj, 'uk', [1], { provider: 'local' }, deps)).toMatchObject({ ok: true, generated: 1 });
    expect(existsSync(path.join(proj, 'public/audio/voice-uk-1.wav'))).toBe(false);
    expect(existsSync(path.join(proj, 'public/audio/voice-uk-1-2.wav'))).toBe(true);
  });
  it('clears all voice clips of a language and deletes their files, keeping the track and other clips', async () => {
    await generateVoice(proj, 'uk', 'all', { provider: 'local' }, deps);
    expect(existsSync(path.join(proj, 'public/audio/voice-uk-0.wav'))).toBe(true);
    const r = await clearVoice(proj, 'uk');
    expect(r).toMatchObject({ ok: true, removed: 2 });
    const data = await readAudioTracks(proj);
    expect(data.tracks.map((t) => [t.id, t.clips.length])).toEqual([['voice-uk', 0]]);
    expect(existsSync(path.join(proj, 'public/audio/voice-uk-0.wav'))).toBe(false);
    expect(existsSync(path.join(proj, 'public/audio/voice-uk-1.wav'))).toBe(false);
    expect(await clearVoice(proj, 'uk')).toMatchObject({ ok: true, removed: 0 });
    expect(await clearVoice(proj, 'fr')).toMatchObject({ ok: false });
  });
  it('validates cue indexes and the language', async () => {
    expect(await generateVoice(proj, 'uk', [5], { provider: 'local' }, deps)).toMatchObject({ ok: false });
    expect(await generateVoice(proj, 'fr', 'all', { provider: 'local' }, deps)).toMatchObject({ ok: false });
  });
  it('imports a file for a cue', async () => {
    const r = await importVoice(proj, 'uk', 0, 'My Voice.MP3', 2, Readable.from([Buffer.from('mp3data')]));
    expect(r).toMatchObject({ ok: true, path: 'audio/voice-uk-0.mp3' });
    expect((await readAudioTracks(proj)).tracks[0].clips[0]).toMatchObject({ id: 'voice-uk-0', from: 30, duration: 60 });
    expect(await importVoice(proj, 'uk', 9, 'a.mp3', 1, Readable.from([Buffer.from('x')]))).toMatchObject({ ok: false });
    expect(await importVoice(proj, 'uk', 0, 'a.png', 1, Readable.from([Buffer.from('x')]))).toMatchObject({ ok: false });
    expect(await importVoice(proj, 'uk', 0, 'a.mp3', 0, Readable.from([Buffer.from('x')]))).toMatchObject({ ok: false });
  });
});
