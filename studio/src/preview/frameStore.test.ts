import { describe, expect, it } from 'vitest';
import { loadFrame, saveFrame, type FrameStorage } from './frameStore';

const mem = (): FrameStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
};

describe('frame store keyed by project', () => {
  it('restores the frame saved for the same project (clamped)', () => {
    const s = mem();
    saveFrame(s, 'escalator', 1234);
    expect(loadFrame(s, 'escalator', 8999)).toBe(1234);
    expect(loadFrame(s, 'escalator', 100)).toBe(100);
  });
  it('loads 0 for another project, even when the old one saved last', () => {
    const s = mem();
    saveFrame(s, 'escalator', 1234);
    expect(loadFrame(s, 'menu-check', 299)).toBe(0);
  });
  it('loads 0 for missing, malformed or legacy (unkeyed) values', () => {
    const s = mem();
    expect(loadFrame(s, 'a1', 10)).toBe(0);
    s.data.set('studio.frame', 'garbage');
    expect(loadFrame(s, 'a1', 10)).toBe(0);
    s.data.set('studio.frame', '7');
    expect(loadFrame(s, 'a1', 10)).toBe(0);
    s.data.set('studio.frame', JSON.stringify({ project: 'a1', frame: 'x' }));
    expect(loadFrame(s, 'a1', 10)).toBe(0);
  });
  it('tolerates a throwing storage', () => {
    const bad: FrameStorage = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    expect(() => saveFrame(bad, 'a1', 3)).not.toThrow();
    expect(loadFrame(bad, 'a1', 10)).toBe(0);
  });
});
