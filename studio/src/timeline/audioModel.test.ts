import { describe, expect, it } from 'vitest';
import type { AudioClip, AudioTracksData } from '@studio/contract';
import { ensureVoiceTrack, addClip, addTrack, deleteClip, makeClip, moveClip, removeTrack, trimLeft, trimRight } from './audioModel';

const clip = (o: Partial<AudioClip> = {}): AudioClip => ({ id: 'c', src: 'audio/a.mp3', from: 100, trimStart: 20, duration: 50, volume: 1, ...o });
const data = (): AudioTracksData => addClip(addClip(addTrack(addTrack({ version: 1, tracks: [] }, 'a'), 'b'), 'a', clip()), 'b', clip({ id: 'd', from: 0 }));

describe('audio model', () => {
  it('adds and removes tracks', () => {
    expect(data().tracks.map((t) => t.id)).toEqual(['a', 'b']);
    expect(removeTrack(data(), 'a').tracks.map((t) => t.id)).toEqual(['b']);
  });
  it('makes clips clamped to the video', () => {
    expect(makeClip('audio/a.mp3', 90, 50, 100, 'x')).toMatchObject({ from: 90, duration: 10, trimStart: 0 });
    expect(makeClip('audio/a.mp3', 500, 50, 100, 'x')).toMatchObject({ from: 99, duration: 1 });
    expect(makeClip('audio/a.mp3', -5, 50, 100, 'x')?.from).toBe(0);
  });
  it('moves between tracks and clamps', () => {
    const d = moveClip(data(), 'c', 'b', 9999, 300);
    expect(d.tracks[0].clips).toEqual([]);
    expect(d.tracks[1].clips.find((c) => c.id === 'c')?.from).toBe(250);
    expect(moveClip(data(), 'c', 'zzz', 5, 300)).toEqual(data());
  });
  it('deletes a clip', () => { expect(deleteClip(data(), 'c').tracks[0].clips).toEqual([]); });
  it('trims the left edge keeping the end and the audio in place', () => {
    expect(trimLeft(clip(), 110)).toMatchObject({ from: 110, trimStart: 30, duration: 40 });
    expect(trimLeft(clip(), 0)).toMatchObject({ from: 80, trimStart: 0, duration: 70 }); // not before the file start
    expect(trimLeft(clip(), 9999)).toMatchObject({ from: 149, duration: 1 });
  });
  it('trims the right edge within video and file', () => {
    expect(trimRight(clip(), 120, 300)).toMatchObject({ duration: 20 });
    expect(trimRight(clip(), 0, 300).duration).toBe(1);
    expect(trimRight(clip(), 900, 200).duration).toBe(100);
    expect(trimRight(clip(), 900, 900, 100).duration).toBe(80); // file has 100 frames, 20 trimmed
  });
});

describe('ensureVoiceTrack', () => {
  it('adds the voice track once', () => {
    const d = ensureVoiceTrack({ version: 1, tracks: [] }, 'uk');
    expect(d.tracks.map((t) => t.id)).toEqual(['voice-uk']);
    expect(ensureVoiceTrack(d, 'uk')).toBe(d);
  });
});
