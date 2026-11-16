import { describe, expect, it } from 'vitest';
import { cacheHitRate, contextRows, formatTokens, toCacheUsage, toContextUsage } from './contextUsage';

describe('formatTokens', () => {
  it('formats like Claude Code', () => {
    expect(formatTokens(0)).toBe('0');
    expect(formatTokens(950)).toBe('950');
    expect(formatTokens(53_300)).toBe('53.3k');
    expect(formatTokens(109_500)).toBe('109.5k');
    expect(formatTokens(200_000)).toBe('200k');
    expect(formatTokens(1_000_000)).toBe('1M');
  });
});

describe('contextRows', () => {
  const u = toContextUsage({
    totalTokens: 100_000, rawMaxTokens: 200_000, percentage: 50,
    categories: [
      { name: 'Messages', tokens: 50_000, color: '#abc', kind: 'used' },
      { name: 'Deferred', tokens: 9_000, kind: 'deferred' },
      { name: 'Empty', tokens: 0, kind: 'used' },
      { name: 'Free space', tokens: 100_000, kind: 'free' },
    ],
  });
  it('hides deferred and empty rows and computes percent of the window', () => {
    const rows = contextRows(u);
    expect(rows.map((r) => r.name)).toEqual(['Messages', 'Free space']);
    expect(rows.map((r) => r.percent)).toEqual([25, 50]);
    expect(rows[0].color).toBe('#abc');
  });
  it('keeps window and total', () => { expect(u.window).toBe(200_000); expect(u.total).toBe(100_000); });
});

describe('toCacheUsage', () => {
  it('reads the SDK usage fields', () => {
    expect(toCacheUsage({ input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 300, cache_creation_input_tokens: 40 }))
      .toEqual({ input: 10, cacheRead: 300, cacheWrite: 40, output: 20 });
  });
  it('treats missing or non-number fields as 0', () => {
    expect(toCacheUsage({ cache_read_input_tokens: 5, input_tokens: 'x', output_tokens: null }))
      .toEqual({ input: 0, cacheRead: 5, cacheWrite: 0, output: 0 });
  });
  it('returns undefined for non-objects and all-zero usage', () => {
    expect(toCacheUsage(undefined)).toBeUndefined();
    expect(toCacheUsage(null)).toBeUndefined();
    expect(toCacheUsage('x')).toBeUndefined();
    expect(toCacheUsage({})).toBeUndefined();
    expect(toCacheUsage({ input_tokens: 0, cache_read_input_tokens: 0 })).toBeUndefined();
  });
});

describe('cacheHitRate', () => {
  it('is cacheRead over all input tokens', () => {
    expect(cacheHitRate({ input: 100, cacheRead: 800, cacheWrite: 100, output: 5 })).toBeCloseTo(0.8);
  });
  it('is 0 when there is no input', () => {
    expect(cacheHitRate({ input: 0, cacheRead: 0, cacheWrite: 0, output: 9 })).toBe(0);
  });
});
