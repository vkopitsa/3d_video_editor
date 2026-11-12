import { describe, expect, it } from 'vitest';
import { contextRows, formatTokens, toContextUsage } from './contextUsage';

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
