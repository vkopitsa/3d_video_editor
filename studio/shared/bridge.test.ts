import { describe, expect, it } from 'vitest';
import { parseFromPreview, parseToPreview, trustedParentOrigin, BRIDGE } from './bridge';

const lim = { durationInFrames: 100, partIds: new Set(['step', 'truss-far']) };
const m = (o: Record<string, unknown>) => ({ ns: BRIDGE, ...o });

describe('parseFromPreview (untrusted: the preview runs agent-written code)', () => {
  it('accepts well-formed messages', () => {
    expect(parseFromPreview(m({ type: 'ready' }), lim)).toEqual({ type: 'ready' });
    expect(parseFromPreview(m({ type: 'state', frame: 5, playing: true }), lim)).toEqual({ type: 'state', frame: 5, playing: true });
    expect(parseFromPreview(m({ type: 'pick', event: { partId: 'step', instance: 3, point: [1, 2, 3], frame: 9 } }), lim))
      .toEqual({ type: 'pick', event: { partId: 'step', instance: 3, point: [1, 2, 3], frame: 9 } });
    expect(parseFromPreview(m({ type: 'hover', event: { partId: 'truss-far' }, x: 10, y: 20 }), lim))
      .toEqual({ type: 'hover', event: { partId: 'truss-far' }, x: 10, y: 20 });
    expect(parseFromPreview(m({ type: 'hover', event: null }), lim)).toEqual({ type: 'hover', event: null, x: 0, y: 0 });    const key = { key: ' ', ctrlKey: false, altKey: false, shiftKey: true, metaKey: false };
    expect(parseFromPreview(m({ type: 'key', ...key }), lim)).toEqual({ type: 'key', ...key });
  });
  it('rejects malformed key messages', () => {
    expect(parseFromPreview(m({ type: 'key', key: 'x'.repeat(21), ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }), lim)).toBeNull();
    expect(parseFromPreview(m({ type: 'key', key: 'k', ctrlKey: 'yes', altKey: false, shiftKey: false, metaKey: false }), lim)).toBeNull();
    expect(parseFromPreview(m({ type: 'key', key: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }), lim)).toBeNull();
  });
  it.each([
    null, 'x', 5, {}, { type: 'ready' }, { ns: 'other', type: 'ready' },
    m({ type: 'nope' }),
    m({ type: 'state', frame: 1.5, playing: true }),
    m({ type: 'state', frame: 500, playing: true }),
    m({ type: 'state', frame: 1, playing: 'yes' }),
    m({ type: 'pick', event: { partId: 'unknown', point: [0, 0, 0], frame: 1 } }),
    m({ type: 'pick', event: { partId: 'step', point: [0, 0], frame: 1 } }),
    m({ type: 'pick', event: { partId: 'step', point: [0, 0, NaN], frame: 1 } }),
    m({ type: 'pick', event: { partId: 'step', instance: -1, point: [0, 0, 0], frame: 1 } }),
    m({ type: 'pick', event: { partId: 'step', point: [0, 0, 0], frame: 1000 } }),
    m({ type: 'hover', event: { partId: 'step' }, x: 'a', y: 0 }),
  ])('rejects %j', (bad) => {
    expect(parseFromPreview(bad, lim)).toBeNull();
  });
});

describe('parseToPreview', () => {
  it('accepts commands and rejects junk', () => {
    expect(parseToPreview(m({ type: 'init', frame: 4, rate: 1, loop: false, editor: true, quality: 'draft' })))
      .toEqual({ type: 'init', frame: 4, rate: 1, loop: false, editor: true, quality: 'draft' });
    expect(parseToPreview(m({ type: 'seek', frame: 7 }))).toEqual({ type: 'seek', frame: 7 });
    expect(parseToPreview(m({ type: 'play' }))).toEqual({ type: 'play' });
    expect(parseToPreview(m({ type: 'quality', quality: 'final' }))).toEqual({ type: 'quality', quality: 'final' });
    expect(parseToPreview(m({ type: 'files-changed' }))).toEqual({ type: 'files-changed' });
    expect(parseToPreview(m({ type: 'rate', rate: 3 }))).toBeNull();
    expect(parseToPreview(m({ type: 'seek', frame: -1 }))).toBeNull();
    expect(parseToPreview(m({ type: 'init', frame: 1, rate: 1, loop: false, editor: true, quality: 'ultra' }))).toBeNull();
    expect(parseToPreview({ type: 'play' })).toBeNull();
  });
});

describe('trustedParentOrigin', () => {
  it('only accepts a local http origin', () => {
    expect(trustedParentOrigin('?parent=http%3A%2F%2Flocalhost%3A5179')).toBe('http://localhost:5179');
    expect(trustedParentOrigin('?parent=http%3A%2F%2F127.0.0.1%3A5179')).toBe('http://127.0.0.1:5179');
    expect(trustedParentOrigin('?parent=https%3A%2F%2Fevil.example')).toBeNull();
    expect(trustedParentOrigin('')).toBeNull();
  });
});
