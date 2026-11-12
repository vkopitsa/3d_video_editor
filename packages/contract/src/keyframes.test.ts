import { describe, expect, it } from 'vitest';
import { valueAt } from './keyframes';

describe('valueAt', () => {
  const pts = [{ frame: 10, value: 0 }, { frame: 20, value: 1 }, { frame: 30, value: 0.5 }];
  it('falls back, holds and interpolates', () => {
    expect(valueAt([], 5, 0.7)).toBe(0.7);
    expect(valueAt(pts, 0, 9)).toBe(0);
    expect(valueAt(pts, 15, 9)).toBe(0.5);
    expect(valueAt(pts, 25, 9)).toBe(0.75);
    expect(valueAt(pts, 99, 9)).toBe(0.5);
  });
});
