import { describe, expect, it, vi } from 'vitest';
import { makePickHandler } from './pick';

const event = () => ({
  stopPropagation: vi.fn(),
  instanceId: 3,
  point: { x: 1, y: 2, z: 3 },
});

describe('makePickHandler', () => {
  it('calls onPick with part, instance, point, frame and stops propagation', () => {
    const onPick = vi.fn();
    const h = makePickHandler('sprocket-left', { editor: true, onPick, frame: 42 });
    const e = event();
    h!(e);
    expect(e.stopPropagation).toHaveBeenCalledOnce();
    expect(onPick).toHaveBeenCalledWith({ partId: 'sprocket-left', instance: 3, point: [1, 2, 3], frame: 42 });
  });
  it('returns undefined when editor is false', () => {
    expect(makePickHandler('a', { editor: false, onPick: vi.fn(), frame: 0 })).toBeUndefined();
    expect(makePickHandler('a', { frame: 0 })).toBeUndefined();
  });
  it('does not throw without onPick', () => {
    const h = makePickHandler('a', { editor: true, frame: 0 });
    expect(() => h!(event())).not.toThrow();
  });
});
