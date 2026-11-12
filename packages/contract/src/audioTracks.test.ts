import { describe, expect, it } from 'vitest';
import { clipVolumeAt, envelopeAt, validateAudioTracks, type AudioTracksData } from './audioTracks';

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

describe('volumeKeys', () => {
  const errs = (keys: unknown) => validateAudioTracks(data([clip()], { volumeKeys: keys }), 60);
  it('accepts sorted unique keys inside the video', () => {
    expect(errs([{ frame: 0, volume: 0 }, { frame: 60, volume: 1 }])).toEqual([]);
    expect(errs([])).toEqual([]);
  });
  it('rejects bad keys', () => {
    for (const k of ['x', [{ frame: 1.5, volume: 1 }], [{ frame: 61, volume: 1 }], [{ frame: 5, volume: 1 }, { frame: 5, volume: 1 }],
      [{ frame: 9, volume: 1 }, { frame: 3, volume: 1 }], [{ frame: 1, volume: 2 }], [{ frame: 1, volume: -0.1 }], [null]])
      expect(errs(k).length).toBeGreaterThan(0);
  });
  it('envelope is 1 without keys, interpolated with them', () => {
    expect(envelopeAt({}, 5)).toBe(1);
    const t = { volumeKeys: [{ frame: 10, volume: 0 }, { frame: 20, volume: 1 }] };
    expect(envelopeAt(t, 0)).toBe(0);
    expect(envelopeAt(t, 15)).toBe(0.5);
    expect(envelopeAt(t, 50)).toBe(1);
  });
  it('clip volume = track x envelope(absolute frame) x clip, converting clip-local frames', () => {
    const t = { volume: 0.5, volumeKeys: [{ frame: 100, volume: 0 }, { frame: 200, volume: 1 }] };
    const c = { from: 100, volume: 0.8 };
    expect(clipVolumeAt(t, c, 0)).toBe(0);
    expect(clipVolumeAt(t, c, 50)).toBeCloseTo(0.5 * 0.5 * 0.8);
    expect(clipVolumeAt({ volume: 0.5 }, c, 7)).toBeCloseTo(0.4);
  });
});
