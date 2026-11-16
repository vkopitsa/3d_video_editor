import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { capLines, contextLabel, formatAudio, formatCamera, formatCaptions, formatOverview, formatParts, formatScenes, getContext, mmss, parseSrt, type Manifest } from './agentContext';

const m: Manifest = {
  title: 'T', compositionId: 'C', fps: 30, width: 1920, height: 1080, durationInFrames: 9000,
  captions: { languages: ['uk', 'en'], active: 'en' },
  scenes: [{ id: 'a', label: 'A', start: 0, end: 10 }, { id: 'b', label: 'B', start: 10, end: 300 }],
  parts: [{ id: 'p1', label: 'One', group: 'G' }, { id: 'p2', label: 'p2', group: 'G' }, { id: 'q', label: 'Quux', group: 'H' }],
  camera: { keys: [{ frame: 0, distance: 1 }, { frame: 300, distance: 0.5, fov: 40 }] },
};

describe('mmss', () => {
  it('formats frames', () => {
    expect(mmss(0, 30)).toBe('0:00');
    expect(mmss(1799, 30)).toBe('0:59');
    expect(mmss(9000, 30)).toBe('5:00');
  });
});

describe('parseSrt', () => {
  it('handles CRLF and multi-line cues', () => {
    const c = parseSrt('1\r\n00:00:01,000 --> 00:00:02,500\r\nHello\r\nworld\r\n\r\n2\r\n00:01:00,000 --> 00:01:01,000\r\nBye\r\n', 30);
    expect(c).toEqual([{ start: 30, end: 75, text: 'Hello world' }, { start: 1800, end: 1830, text: 'Bye' }]);
  });
});

describe('formatters', () => {
  it('overview is short', () => {
    const o = formatOverview(m, null);
    expect(o).toContain('9000 frames (5:00)');
    expect(o).toContain('no audio-tracks.json');
    expect(o.split('\n').length).toBeLessThan(15);
  });
  it('scenes show the story role, energy and purpose when set', () => {
    const withStory = { ...m, scenes: [{ id: 'a', label: 'A', start: 0, end: 10, role: 'hook', energy: 'peak', purpose: 'will it work?' }, { id: 'b', label: 'B', start: 10, end: 300, role: 'payoff' }] };
    expect(formatScenes(withStory, { topic: 'scenes' })).toBe('a f0-300 0:00-0:10 A [hook peak] why: will it work?\nb f300-9000 0:10-5:00 B [payoff]\nstory check:\n- "B" has no purpose (why the viewer cares).');
    withStory.scenes[1].purpose = 'it works';
    expect(formatScenes(withStory, { topic: 'scenes' })).toContain('\nstory check: ok');
  });
  it('scenes in frames and m:ss, with filter', () => {
    expect(formatScenes(m, { topic: 'scenes' })).toBe('a f0-300 0:00-0:10 A\nb f300-9000 0:10-5:00 B\nstory check:\n- No story roles yet. Give every scene a role: hook, setup, progress or payoff.');
    expect(formatScenes(m, { topic: 'scenes', from: 400 })).toBe('b f300-9000 0:10-5:00 B');
  });
  it('camera prints only present fields and a note', () => {
    const o = formatCamera(m, { topic: 'camera' });
    expect(o).toContain('f300 0:10 distance=0.5 fov=40');
    expect(o).not.toContain('heightOffset');
    expect(o).toContain('src/timeline.ts');
    expect(formatCamera(m, { topic: 'camera', from: 100 })).not.toContain('f0 ');
  });
  it('captions filter by range and query', () => {
    const cues = [{ start: 0, end: 100, text: 'Alpha' }, { start: 200, end: 300, text: 'Beta' }];
    expect(formatCaptions(cues, 30, { topic: 'captions', from: 150 })).toBe('f200-300 0:06 Beta');
    expect(formatCaptions(cues, 30, { topic: 'captions', query: 'ALP' })).toBe('f0-100 0:00 Alpha');
    expect(formatCaptions(cues, 30, { topic: 'captions', query: 'zzz' })).toBe('no captions match');
  });
  it('parts grouped, query on label', () => {
    expect(formatParts(m, { topic: 'parts' })).toBe('G: p1(One), p2\nH: q(Quux)');
    expect(formatParts(m, { topic: 'parts', query: 'quu' })).toBe('H: q(Quux)');
  });
  it('audio lists overlapping clips only', () => {
    const a = { tracks: [{ id: 't', name: 'Voice', volume: 1, muted: true, clips: [{ id: 'c1', src: 'x.mp3', from: 0, duration: 50 }, { id: 'c2', src: 'y.mp3', from: 500, duration: 50 }] }] };
    expect(formatAudio(a, 30, { topic: 'audio' })).toBe('t "Voice" vol 1 muted\nc1 0+50 0:00 x.mp3\nc2 500+50 0:16 y.mp3');
    expect(formatAudio(a, 30, { topic: 'audio', from: 400 })).toBe('t "Voice" vol 1 muted\nc2 500+50 0:16 y.mp3');
  });
  it('truncates with a hint', () => {
    const lines = Array.from({ length: 100 }, (_, i) => `line ${i} ${'x'.repeat(100)}`);
    const o = capLines(lines, 1000);
    expect(o.length).toBeLessThan(1100);
    expect(o).toMatch(/… \d+ more \(narrow with from\/to\/query\)$/);
    expect(capLines(['a', 'b'])).toBe('a\nb');
  });
  it('labels', () => {
    expect(contextLabel({ topic: 'captions', from: 300, to: 600 })).toBe('captions f300-600');
    expect(contextLabel({ topic: 'parts' })).toBe('parts');
  });
});

describe('getContext', () => {
  it('reads files and never throws on missing ones', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ctx-'));
    expect(await getContext(dir, { topic: 'overview' })).toBe('no studio.json');
    expect(await getContext(dir, { topic: 'audio' })).toBe('no audio-tracks.json');
    await writeFile(path.join(dir, 'studio.json'), JSON.stringify(m));
    await mkdir(path.join(dir, 'public/captions'), { recursive: true });
    await writeFile(path.join(dir, 'public/captions/en.srt'), '1\n00:00:01,000 --> 00:00:02,000\nHi\n');
    expect(await getContext(dir, { topic: 'captions' })).toBe('f30-60 0:01 Hi');
    expect(await getContext(dir, { topic: 'captions', lang: 'de' })).toBe('no captions/de.srt');
    expect(await getContext(dir, { topic: 'captions', lang: '../x' })).toBe('no captions');
    expect(await getContext(dir, { topic: 'settings' })).toContain('captions: languages uk,en, active en');
  });
});
