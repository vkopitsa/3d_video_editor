import { describe, expect, it, vi } from 'vitest';
import { makeHoverHandler, makePickHandler, makeUnhoverHandler } from './pick';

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

describe('ghost click-through', () => {
  const ctx = (onPick = vi.fn()) => ({ editor: true, onPick, frame: 1 });
  const ev = (object: unknown) => ({ ...event(), object });
  it('ghosted (invisible / faint transparent / array) is not handled', () => {
    for (const object of [
      { material: { visible: false } },
      { material: { transparent: true, opacity: 0.1 } },
      { material: [{ transparent: true, opacity: 0 }, { visible: false }] },
    ]) {
      const onPick = vi.fn();
      const e = ev(object);
      makePickHandler('a', ctx(onPick))!(e);
      expect(e.stopPropagation).not.toHaveBeenCalled();
      expect(onPick).not.toHaveBeenCalled();
    }
  });
  it('opaque, semi-transparent and mixed arrays are handled', () => {
    for (const object of [
      { material: { transparent: false, opacity: 1 } },
      { material: { transparent: true, opacity: 0.5 } },
      { material: [{ visible: false }, { opacity: 1 }] },
    ]) {
      const onPick = vi.fn();
      const e = ev(object);
      makePickHandler('a', ctx(onPick))!(e);
      expect(e.stopPropagation).toHaveBeenCalledOnce();
      expect(onPick).toHaveBeenCalledOnce();
    }
  });
  it('userData.noPick is not handled', () => {
    const onPick = vi.fn();
    const e = ev({ userData: { noPick: true }, material: { opacity: 1 } });
    makePickHandler('a', ctx(onPick))!(e);
    expect(e.stopPropagation).not.toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('hover handlers', () => {
  it('over reports part+instance and stops propagation; ghost ignored; out reports null', () => {
    const onHover = vi.fn();
    const c = { editor: true, onHover, frame: 0 };
    const e = { ...event(), object: { material: { opacity: 1 } } };
    makeHoverHandler('p', c)!(e);
    expect(onHover).toHaveBeenCalledWith({ partId: 'p', instance: 3 });
    expect(e.stopPropagation).toHaveBeenCalledOnce();
    const g = { ...event(), object: { material: { visible: false } } };
    makeHoverHandler('p', c)!(g);
    expect(g.stopPropagation).not.toHaveBeenCalled();
    expect(onHover).toHaveBeenCalledTimes(1);
    makeUnhoverHandler(c)!();
    expect(onHover).toHaveBeenLastCalledWith(null);
  });
  it('undefined when editor is off', () => {
    expect(makeHoverHandler('p', { frame: 0 })).toBeUndefined();
    expect(makeUnhoverHandler({ frame: 0 })).toBeUndefined();
  });
});
