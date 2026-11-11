import { describe, expect, it } from 'vitest';
import { groupAssets } from './group';

describe('groupAssets', () => {
  it('groups by kind and sorts each group by path', () => {
    const g = groupAssets([
      { path: 'images/b.png', kind: 'image', size: 1 },
      { path: 'audio/z.mp3', kind: 'audio', size: 2 },
      { path: 'notes.txt', kind: 'other', size: 3 },
      { path: 'audio/a.wav', kind: 'audio', size: 4 },
      { path: 'images/a.png', kind: 'image', size: 5 },
    ]);
    expect(g.audio.map((a) => a.path)).toEqual(['audio/a.wav', 'audio/z.mp3']);
    expect(g.image.map((a) => a.path)).toEqual(['images/a.png', 'images/b.png']);
    expect(g.other.map((a) => a.path)).toEqual(['notes.txt']);
  });
  it('returns empty groups for an empty list', () => {
    expect(groupAssets([])).toEqual({ audio: [], image: [], other: [] });
  });
});
