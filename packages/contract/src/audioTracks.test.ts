import { describe, expect, it } from 'vitest';
import { validateAudioTracks, type AudioTracksData } from './audioTracks';

const clip = (o: Record<string, unknown> = {}) => ({ id: 'c1', src: 'audio/a.mp3', from: 0, trimStart: 0, duration: 30, volume: 1, ...o });
const data = (clips: unknown[] = [clip()], o: Record<string, unknown> = {}) =>
  ({ version: 1, tracks: [{ id: 't1', name: 'Music', muted: false, volume: 1, clips, ...o }] });

describe('validateAudioTracks', () => {
  it('accepts valid and empty data', () => {
    expect(validateAudioTracks(data(), 100)).toEqual([]);
    expect(validateAudioTracks({ version: 1, tracks: [] }, 100)).toEqual([]);
  });
  it('rejects bad shape and version', () => {
    expect(validateAudioTracks(null, 100)).not.toEqual([]);
    expect(validateAudioTracks({ version: 2, tracks: [] }, 100)).not.toEqual([]);
    expect(validateAudioTracks({ version: 1 }, 100)).not.toEqual([]);
  });
  it('rejects duplicate ids', () => {
    expect(validateAudioTracks(data([clip(), clip()]), 100).join()).toMatch(/duplicate/);
    const two = { version: 1, tracks: [data().tracks[0], data().tracks[0]] };
    expect(validateAudioTracks(two, 100).join()).toMatch(/duplicate/);
  });
  it('rejects unsafe src', () => {
    for (const src of ['a.mp3', 'audio/../x.mp3', '/audio/a.mp3', 'audio\\a.mp3', 'images/a.mp3', 'audio/', 'audio/a\0.mp3', 5])
      expect(validateAudioTracks(data([clip({ src })]), 100), String(src)).not.toEqual([]);
    expect(validateAudioTracks(data([clip({ src: 'audio/sub/a.mp3' })]), 100)).toEqual([]);
  });
  it('rejects bad numbers', () => {
    for (const o of [{ from: -1 }, { from: 1.5 }, { trimStart: -1 }, { duration: 0 }, { duration: 2.5 }, { volume: 1.1 }, { volume: -0.1 }, { volume: NaN }])
      expect(validateAudioTracks(data([clip(o)]), 100), JSON.stringify(o)).not.toEqual([]);
    expect(validateAudioTracks(data([clip()], { volume: 2 }), 100)).not.toEqual([]);
    expect(validateAudioTracks(data([clip()], { muted: 'no' }), 100)).not.toEqual([]);
  });
  it('rejects clips past the end', () => {
    expect(validateAudioTracks(data([clip({ from: 80, duration: 21 })]), 100)).not.toEqual([]);
    expect(validateAudioTracks(data([clip({ from: 80, duration: 20 })]), 100)).toEqual([]);
  });
  it('types', () => { const d: AudioTracksData = { version: 1, tracks: [] }; expect(d.tracks).toEqual([]); });
});
