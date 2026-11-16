export type ContextCategory = { id?: string; name: string; tokens: number; color?: string; kind: 'used' | 'free' | 'buffer' | 'deferred' };
/** Prompt-cache token counts for one turn (from the SDK result's `usage`). */
export type CacheUsage = { input: number; cacheRead: number; cacheWrite: number; output: number };
export type ContextUsage = { total: number; window: number; percentage: number; categories: ContextCategory[]; cache?: CacheUsage };

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** Reads the SDK result `usage` defensively; undefined when it is not an object or has no tokens. */
export function toCacheUsage(u: unknown): CacheUsage | undefined {
  if (!u || typeof u !== 'object') return undefined;
  const r = u as Record<string, unknown>;
  const c = { input: num(r.input_tokens), cacheRead: num(r.cache_read_input_tokens), cacheWrite: num(r.cache_creation_input_tokens), output: num(r.output_tokens) };
  return c.input || c.cacheRead || c.cacheWrite || c.output ? c : undefined;
}

/** Share of input tokens served from the cache, 0..1 (0 when there is no input). */
export function cacheHitRate(c: CacheUsage): number {
  const d = c.input + c.cacheRead + c.cacheWrite;
  return d > 0 ? c.cacheRead / d : 0;
}

/** Narrows the SDK `getContextUsage()` response to what Studio stores and shows. */
export function toContextUsage(r: { categories: ContextCategory[]; totalTokens: number; rawMaxTokens: number; maxTokens?: number; percentage: number }): ContextUsage {
  return {
    total: r.totalTokens,
    window: r.rawMaxTokens || r.maxTokens || 0,
    percentage: r.percentage,
    categories: r.categories.map(({ id, name, tokens, color, kind }) => ({ id, name, tokens, color, kind })),
  };
}

/** 109500 -> "109.5k", 53300 -> "53.3k", 950 -> "950", 1_000_000 -> "1M". */
export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${(Math.round(n / 100) / 10).toString()}k`;
  return `${(Math.round(n / 100_000) / 10).toString()}M`;
}

export type ContextRow = { name: string; color: string; tokens: number; percent: number; kind: ContextCategory['kind'] };

const FALLBACK = ['#4c8dff', '#b78cff', '#4cc9a0', '#f5a623', '#ff6b81', '#5fd0e0', '#9aa4b2'];

/** Visible rows (deferred and empty ones hidden) with their share of the window, in 0..100 with one decimal. */
export function contextRows(u: ContextUsage): ContextRow[] {
  const win = u.window > 0 ? u.window : 1;
  return u.categories
    .filter((c) => c.kind !== 'deferred' && c.tokens > 0)
    .map((c, i) => ({
      name: c.name,
      color: c.kind === 'free' ? '#2a2d33' : c.color && /^[#\w(),.% -]+$/.test(c.color) ? c.color : FALLBACK[i % FALLBACK.length],
      tokens: c.tokens,
      percent: Math.round((c.tokens / win) * 1000) / 10,
      kind: c.kind,
    }));
}
