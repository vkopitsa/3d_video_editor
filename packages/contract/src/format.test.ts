import { describe, expect, it } from 'vitest';
import { FORMAT_PRESETS, formatOf, sizeForFormat, validateSize } from './format';

describe('format', () => {
  it('maps presets to even sizes', () => {
    expect(sizeForFormat('16:9')).toEqual({ width: 1920, height: 1080 });
    expect(sizeForFormat('4:3')).toEqual({ width: 1440, height: 1080 });
    expect(sizeForFormat('1:1')).toEqual({ width: 1080, height: 1080 });
    expect(sizeForFormat('3:4')).toEqual({ width: 1080, height: 1440 });
    expect(sizeForFormat('9:16')).toEqual({ width: 1080, height: 1920 });
    for (const p of FORMAT_PRESETS) expect(p.width % 2 + p.height % 2).toBe(0);
  });
  it('formatOf finds presets or free', () => {
    expect(formatOf(1080, 1920)).toBe('9:16');
    expect(formatOf(1920, 1080)).toBe('16:9');
    expect(formatOf(1000, 500)).toBe('free');
  });
  it('validates free sizes', () => {
    expect(validateSize(1000, 500)).toBeNull();
    expect(validateSize(1001, 500)).toMatch(/even/);
    expect(validateSize(10, 500)).toMatch(/between/);
    expect(validateSize(8000, 500)).toMatch(/between/);
    expect(validateSize(100.5, 500)).toMatch(/whole/);
    expect(validateSize('a', 500)).toMatch(/whole/);
  });
});
