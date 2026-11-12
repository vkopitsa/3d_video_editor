import { mkdirSync, mkdtempSync, readdirSync, utimesSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AudioTrack } from '@studio/contract/src/audioTracks';
import {
  ExportManager, buildAudioMix, exportInfo, exportStamp, findFfmpeg, isRenderStale, musicTracksOf, planExport,
  videoMuxArgs, voiceArgs, voiceLangsOf, volumeFilter, type ExportMsg, type FfmpegRunner,
} from './export';

const clip = (id: string, src: string, from: number, duration: number, extra = {}) => ({ id, src, from, trimStart: 0, duration, volume: 1, ...extra });
const track = (id: string, clips: ReturnType<typeof clip>[], extra: Partial<AudioTrack> = {}): AudioTrack => ({ id, name: id, muted: false, volume: 1, clips, ...extra });

describe('pure helpers', () => {
  it('stamps local time', () => expect(exportStamp(new Date(2026, 10, 12, 9, 8, 7))).toBe('20261112-090807'));
  it('plans YouTube-friendly names, honouring the checkboxes', () => {
    const i = { captionLangs: ['en', 'uk'], voiceLangs: ['uk'] };
    expect(planExport(i, { captions: true, voice: true, video: true }).map((x) => x.to)).toEqual(['captions.en.srt', 'captions.uk.srt', 'voice.uk.mp3', 'video.mp4']);
    expect(planExport(i, { captions: false, voice: false, video: true }).map((x) => x.to)).toEqual(['video.mp4']);
    expect(planExport({ captionLangs: [], voiceLangs: [] }, { captions: true, voice: true, video: false })).toEqual([]);
  });
  it('detects a stale render', () => {
    expect(isRenderStale(100, [50, 100])).toBe(false);
    expect(isRenderStale(100, [50, 101])).toBe(true);
    expect(isRenderStale(100, [])).toBe(false);
  });
  it('splits voice from music tracks', () => {
    const data = { version: 1 as const, tracks: [track('voice-uk', [clip('a', 'audio/v.mp3', 0, 30)]), track('voice-en', []), track('m', [clip('b', 'audio/m.mp3', 0, 30)]), track('muted', [clip('c', 'audio/m.mp3', 0, 30)], { muted: true })] };
    expect(voiceLangsOf(data)).toEqual(['uk']);
    expect(musicTracksOf(data).map((t) => t.id)).toEqual(['m']);
  });
  it('builds volume filters: constant, and an envelope in clip-local seconds', () => {
    expect(volumeFilter({ volume: 0.5, volumeKeys: undefined }, { from: 0, volume: 0.5 }, 30)).toBe('volume=0.25');
    const f = volumeFilter({ volume: 1, volumeKeys: [{ frame: 30, volume: 1 }, { frame: 60, volume: 0 }] }, { from: 30, volume: 1 }, 30);
    expect(f).toContain('eval=frame');
    expect(f).toContain('if(lt(t,0),1,if(lt(t,1),1+(-1)*(t-0)/1,0))');
  });
  it('mixes clips with trim, delay and input offsets; clamps to the video length', () => {
    const t = track('m', [clip('a', 'audio/a.mp3', 30, 60, { trimStart: 15 }), clip('b', 'audio/b.mp3', 290, 60), clip('c', 'audio/c.mp3', 400, 10)]);
    const mix = buildAudioMix([t], 30, 300, (s) => `/p/${s}`, 1)!;
    expect(mix.inputs).toEqual(['/p/audio/a.mp3', '/p/audio/b.mp3']);
    expect(mix.filter).toContain('[1:a]atrim=start=0.5:duration=2');
    expect(mix.filter).toContain('adelay=1000:all=1[c0]');
    expect(mix.filter).toContain('[2:a]atrim=start=0:duration=0.3333');
    expect(mix.filter).toContain('[c0][c1]amix=inputs=2:normalize=0');
    expect(buildAudioMix([track('e', [])], 30, 300, (s) => s)).toBeNull();
  });
  it('builds ffmpeg args: no audio, mixed audio, voice', () => {
    expect(videoMuxArgs('/v.mp4', '/o.mp4', null, 30, 300)).toEqual(expect.arrayContaining(['-an', '-c:v', 'copy']));
    const mix = buildAudioMix([track('m', [clip('a', 'audio/a.mp3', 0, 30)])], 30, 300, (s) => `/p/${s}`, 1)!;
    const v = videoMuxArgs('/v.mp4', '/o.mp4', mix, 30, 300);
    expect(v).toEqual(expect.arrayContaining(['-c:v', 'copy', '-c:a', 'aac', '-t', '10']));
    expect(v.slice(v.indexOf('-i'), v.indexOf('-i') + 4)).toEqual(['-i', '/v.mp4', '-i', '/p/audio/a.mp3']);
    expect(v).not.toContain('-an');
    const a = voiceArgs({ ...mix, inputs: ['/p/audio/a.mp3'] }, '/o.mp3', 30, 300);
    expect(a).toEqual(expect.arrayContaining(['libmp3lame', '/o.mp3']));
  });
  it('prefers $FFMPEG', () => expect(findFfmpeg({ FFMPEG: '/x/ffmpeg' }).bin).toBe('/x/ffmpeg'));
});

let proj: string;
const w = (rel: string, body = 'x') => { mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true }); writeFileSync(path.join(proj, rel), body); };
const age = (rel: string, secsAgo: number) => { const t = new Date(Date.now() - secsAgo * 1000); utimesSync(path.join(proj, rel), t, t); };

beforeEach(() => {
  proj = mkdtempSync(path.join(tmpdir(), 'exp-'));
  w('studio.json', JSON.stringify({ fps: 30, width: 1280, height: 720, durationInFrames: 300, scenes: [{ id: 's', label: 'S', from: 0, to: 300 }], parts: [] }));
  w('public/captions/en.srt'); w('public/captions/uk.srt'); w('public/captions/notes.txt'); w('public/captions/../audio/m.mp3'); w('public/audio/v.mp3');
  w('audio-tracks.json', JSON.stringify({ version: 1, tracks: [
    track('voice-uk', [clip('voice-uk-0', 'audio/v.mp3', 0, 30)]),
    track('m', [clip('m1', 'audio/m.mp3', 0, 60)]),
  ] }));
});

describe('exportInfo', () => {
  it('lists captions, voice, music; flags stale renders; ignores public/audio', async () => {
    w('src/Video.tsx'); age('src/Video.tsx', 100); age('studio.json', 100); age('public/captions/en.srt', 100); age('public/captions/uk.srt', 100); age('public/captions/notes.txt', 100);
    w('renders/studio-1.mp4'); age('renders/studio-1.mp4', 50);
    w('renders/studio-frames-0-9-1.mp4');
    let i = await exportInfo(proj);
    expect(i).toMatchObject({ captionLangs: ['en', 'uk'], voiceLangs: ['uk'], hasMusic: true, render: { file: 'renders/studio-1.mp4', stale: false } });
    w('public/audio/new.mp3'); // audio is mixed at export, so it does not stale the render
    expect((await exportInfo(proj)).render?.stale).toBe(false);
    w('src/Video.tsx', 'changed');
    i = await exportInfo(proj);
    expect(i.render?.stale).toBe(true);
  });
  it('has no render when none exists', async () => expect((await exportInfo(proj)).render).toBeNull());
});

describe('ExportManager', () => {
  const setup = (over: { busy?: string | null; render?: 'ok' | 'fail' } = {}) => {
    const out: ExportMsg[] = [];
    const calls: string[][] = [];
    let renders = 0;
    const runner: FfmpegRunner = async (args) => { calls.push(args); writeFileSync(args[args.length - 1], 'data'); return { code: 0, stderr: '' }; };
    const render = {
      busyReason: () => null,
      cancel: () => {},
      startRender: async (_o: unknown, h: { onSettled?: (r: { done?: string; failed?: string; cancelled: boolean }) => void } = {}) => {
        renders++;
        setTimeout(() => {
          if (over.render === 'fail') h.onSettled?.({ failed: 'boom', cancelled: false });
          else { w('renders/studio-new.mp4'); h.onSettled?.({ done: 'renders/studio-new.mp4', cancelled: false }); }
        }, 5);
        return { ok: true as const };
      },
    };
    const m = new ExportManager({ projectDir: proj, render, send: (x) => out.push(x), externalBusy: () => over.busy ?? null, runner, now: () => new Date(2026, 10, 12, 1, 2, 3) });
    const finished = async () => { for (let i = 0; i < 300 && !out.some((x) => x.type === 'export-done' || x.type === 'export-failed'); i++) await new Promise((r) => setTimeout(r, 10)); };
    return { m, out, calls, finished, renders: () => renders };
  };
  const all = { captions: true, voice: true, video: true, includeAudio: true, rerender: false };

  it('exports everything, rendering first when no render exists', async () => {
    const { m, out, calls, finished, renders } = setup();
    expect(await m.start(all)).toEqual({ ok: true });
    expect(m.busyReason()).not.toBeNull();
    expect(await m.start(all)).toMatchObject({ ok: false });
    await finished();
    const done = out.find((x) => x.type === 'export-done') as Extract<ExportMsg, { type: 'export-done' }>;
    expect(done.dir).toBe('exports/20261112-010203');
    expect(done.files.map((f) => f.name)).toEqual(['captions.en.srt', 'captions.uk.srt', 'voice.uk.mp3', 'video.mp4']);
    expect(readdirSync(path.join(proj, done.dir)).sort()).toEqual(['captions.en.srt', 'captions.uk.srt', 'video.mp4', 'voice.uk.mp3']);
    expect(renders()).toBe(1);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain('aac'); // music mixed into the video
    expect(calls[1].join(' ')).not.toContain('v.mp3'); // never the caption voice
    await new Promise((r) => setTimeout(r, 10));
    expect(m.busyReason()).toBeNull();
  });
  it('reuses an up-to-date render, and strips audio when asked', async () => {
    w('renders/studio-old.mp4'); // newer than every source
    const future = new Date(Date.now() + 5000); utimesSync(path.join(proj, 'renders/studio-old.mp4'), future, future);
    const { m, calls, finished, renders } = setup();
    await m.start({ ...all, captions: false, voice: false, includeAudio: false });
    await finished();
    expect(renders()).toBe(0);
    expect(calls[0]).toContain('-an');
    expect(calls[0]).toContain(path.join(proj, 'renders/studio-old.mp4'));
  });
  it('re-renders on request', async () => {
    w('renders/studio-old.mp4'); const future = new Date(Date.now() + 5000); utimesSync(path.join(proj, 'renders/studio-old.mp4'), future, future);
    const { m, finished, renders } = setup();
    await m.start({ ...all, captions: false, voice: false, rerender: true });
    await finished();
    expect(renders()).toBe(1);
  });
  it('refuses when busy or when nothing is chosen', async () => {
    expect(await setup({ busy: 'Claude is working' }).m.start(all)).toEqual({ ok: false, busy: 'Claude is working' });
    expect(await setup().m.start({ ...all, captions: false, voice: false, video: false })).toMatchObject({ ok: false });
  });
  it('reports a failed render and frees the project', async () => {
    const { m, out, finished } = setup({ render: 'fail' });
    await m.start({ ...all, captions: false, voice: false });
    await finished();
    expect(out).toContainEqual({ type: 'export-failed', reason: 'boom' });
    await new Promise((r) => setTimeout(r, 10));
    expect(m.busyReason()).toBeNull();
    expect(existsSync(path.join(proj, 'exports'))).toBe(true);
  });
});
